import unittest
from types import SimpleNamespace

from bson import ObjectId

from app.services.customer_success_service import CustomerSuccessService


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
            if isinstance(v, dict) and "$in" in v:
                if doc.get(k) not in v["$in"]:
                    return False
            elif doc.get(k) != v:
                return False
        return True

    def find(self, filt):
        return _Cursor([d for d in self.docs if self._matches(d, filt)])

    async def find_one(self, filt):
        for d in self.docs:
            if self._matches(d, filt):
                return d
        return None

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


class CustomerSuccessTests(unittest.IsolatedAsyncioTestCase):
    async def test_onboarding_health_score_and_churn_warnings(self):
        cid = ObjectId()
        db = _FakeDB({
            "cs_accounts": _Collection(),
            "client_subscriptions": _Collection(),
        })
        svc = CustomerSuccessService(db=db)
        actor = {"email": "csm@xonier.com"}

        acc = await svc.create_account(cid, {
            "clientName": "Acme Corp",
            "mrr": 2000,
            "tier": "enterprise",
            "sentiment": "promoter",
        }, actor)
        self.assertEqual(len(acc["onboardingChecklist"]), 6)
        self.assertEqual(acc["health"]["onboardingPct"], 0)

        # Complete half the onboarding checklist
        for item in acc["onboardingChecklist"][:3]:
            acc = await svc.toggle_checklist_item(cid, acc["id"], item["itemId"], True)
        self.assertEqual(acc["health"]["onboardingPct"], 50)

        # Log a detractor check-in with 2 open escalations -> triggers at_risk + churn warnings
        acc = await svc.log_checkin(cid, acc["id"], {
            "sentiment": "detractor",
            "summary": "Client unhappy with response SLA",
            "openEscalations": 2,
        }, actor)
        self.assertTrue(len(acc["health"]["warnings"]) >= 2)
        self.assertIn(acc["health"]["risk"], ("watch", "at_risk"))

        listing = await svc.list_accounts(cid)
        self.assertEqual(listing["summary"]["totalAccounts"], 1)


if __name__ == "__main__":
    unittest.main()
