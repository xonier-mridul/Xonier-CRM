import unittest
from types import SimpleNamespace

from bson import ObjectId

from app.services.project_service import ProjectService


class _Cursor:
    def __init__(self, docs):
        self._docs = list(docs)

    def sort(self, *_):
        return self

    async def __aiter__(self):
        for d in self._docs:
            yield d


class _Collection:
    def __init__(self, docs=None):
        self.docs = list(docs or [])

    def _matches(self, doc, filt):
        for k, v in filt.items():
            if doc.get(k) != v:
                return False
        return True

    def find(self, filt):
        return _Cursor([d for d in self.docs if self._matches(d, filt)])

    async def find_one(self, filt):
        for d in self.docs:
            if self._matches(d, filt):
                return d
        return None

    async def count_documents(self, filt):
        return sum(1 for d in self.docs if self._matches(d, filt))

    async def insert_one(self, doc):
        if "_id" not in doc:
            doc["_id"] = ObjectId()
        self.docs.append(doc)
        return SimpleNamespace(inserted_id=doc["_id"])

    async def update_one(self, filt, update):
        for d in self.docs:
            if self._matches(d, filt):
                for k, v in (update.get("$set") or {}).items():
                    d[k] = v
                for k, v in (update.get("$push") or {}).items():
                    d.setdefault(k, []).append(v)
                return SimpleNamespace(matched_count=1)
        return SimpleNamespace(matched_count=0)


class _FakeDB:
    def __init__(self, cols):
        self._cols = cols

    def __getitem__(self, name):
        return self._cols[name]


class ProjectTimesheetTests(unittest.IsolatedAsyncioTestCase):
    async def test_project_milestones_resources_timesheets_and_profit(self):
        cid = ObjectId()
        db = _FakeDB({
            "projects": _Collection(),
            "project_timesheets": _Collection(),
            "contracts": _Collection(),
        })
        svc = ProjectService(db=db)
        actor = {"email": "pm@xonier.com"}

        # 1. Fixed-price project: $10,000 budget
        prj = await svc.create_project(cid, {
            "name": "Acme Developer Pod",
            "clientName": "Acme Corp",
            "billingModel": "fixed_price",
            "currency": "USD",
            "budget": 10000,
            "plannedHours": 200,
            "defaultCostRate": 25,
            "defaultBillableRate": 75,
        }, actor)

        # 2. Add milestone & mark completed
        prj = await svc.add_milestone(cid, prj["id"], {"title": "MVP Launch", "dueDate": "2027-02-01", "amount": 5000})
        mid = prj["milestones"][0]["milestoneId"]
        prj = await svc.update_milestone_status(cid, prj["id"], mid, "completed")
        self.assertEqual(prj["milestonesCompleted"], 1)

        # 3. Assign developer with custom cost rate ($30/hr) & 45h/wk (overallocated)
        prj = await svc.add_resource(cid, prj["id"], {
            "name": "Rahul Dev",
            "email": "rahul@xonier.com",
            "role": "Senior Engineer",
            "weeklyHours": 45,
            "costRate": 30,
            "billableRate": 80,
        })

        # 4. Log 10 billable hours + 5 non-billable hours => 15h * $30 = $450 cost => Profit = $10,000 - $450 = $9,550 (95.5%)
        await svc.log_timesheet(cid, prj["id"], {"memberName": "Rahul Dev", "memberEmail": "rahul@xonier.com", "hours": 10, "billable": True, "description": "API build"}, actor)
        await svc.log_timesheet(cid, prj["id"], {"memberName": "Rahul Dev", "memberEmail": "rahul@xonier.com", "hours": 5, "billable": False, "description": "Internal sync"}, actor)

        detail = await svc.get_project(cid, prj["id"])
        fin = detail["financials"]
        self.assertEqual(fin["totalHours"], 15.0)
        self.assertEqual(fin["billableHours"], 10.0)
        self.assertEqual(fin["deliveryCost"], 450.0)
        self.assertEqual(fin["profit"], 9550.0)
        self.assertEqual(fin["marginPct"], 95.5)

        listing = await svc.list_projects(cid)
        self.assertEqual(listing["summary"]["overallocatedMembers"], 1)


if __name__ == "__main__":
    unittest.main()
