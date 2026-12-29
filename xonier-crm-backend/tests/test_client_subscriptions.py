import unittest
from types import SimpleNamespace

from bson import ObjectId

from app.services.client_subscription_service import ClientSubscriptionService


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


class ClientSubscriptionTests(unittest.IsolatedAsyncioTestCase):
    async def test_multi_year_subscription_billing_renewal_and_churn_metrics(self):
        cid = ObjectId()
        db = _FakeDB({
            "client_subscriptions": _Collection(),
            "contracts": _Collection(),
            "invoices": _Collection(),
        })
        svc = ClientSubscriptionService(db=db)
        actor = {"email": "finance@xonier.com"}

        # 1. Create a 5-year (60-month) annual-billed contract: $12,000/yr => MRR $1,000, ARR $12,000, TCV $60,000
        sub1 = await svc.create_subscription(cid, {
            "clientName": "Acme Corp",
            "clientEmail": "billing@acme.com",
            "planName": "Enterprise 5-Year Pod",
            "billingCycle": "multi_year",
            "recurringAmount": 12000,
            "termMonths": 60,
            "startDate": "2026-01-01",
            "autoRenew": True,
        }, actor)
        self.assertEqual(sub1["mrr"], 1000.0)
        self.assertEqual(sub1["arr"], 12000.0)
        self.assertEqual(sub1["tcv"], 60000.0)

        # 2. Record billing cycle -> advances nextBillingDate by 12 months
        billed = await svc.record_billing_cycle(cid, sub1["id"], {"status": "paid"}, actor)
        self.assertEqual(len(billed["billingHistory"]), 1)
        self.assertEqual(billed["billingHistory"][0]["status"], "paid")

        # 3. Create second monthly subscription ($500/mo) and cancel (churn) it
        sub2 = await svc.create_subscription(cid, {
            "clientName": "Beta Labs",
            "planName": "Starter Monthly",
            "billingCycle": "monthly",
            "recurringAmount": 500,
            "termMonths": 12,
        }, actor)
        await svc.update_status(cid, sub2["id"], "cancelled", "Budget cut", actor)

        # 4. Upgrade plan -> tracks expansion MRR & NRR
        upgraded = await svc.change_plan(cid, sub1["id"], {"planName": "Enterprise 5-Year Pod Plus", "recurringAmount": 15000, "note": "Added 2 devs"}, actor)
        self.assertEqual(upgraded["mrr"], 1250.0)
        self.assertEqual(upgraded["expansionMrr"], 250.0)
        self.assertEqual(len(upgraded["billingSchedule"]), 5)  # 5 annual cycles for 60m term

        # 5. Add renewal note & export CSV
        noted = await svc.add_note(cid, sub1["id"], "Client happy with pod velocity", actor)
        self.assertTrue(any("Client happy" in e["event"] for e in noted["events"]))
        csv_out = await svc.export_csv(cid)
        self.assertIn("Enterprise 5-Year Pod Plus", csv_out)

        # 6. Investor metrics check
        listing = await svc.list_subscriptions(cid)
        m = listing["metrics"]
        self.assertEqual(m["activeCount"], 1)
        self.assertEqual(m["churnedCount"], 1)
        self.assertEqual(m["multiYearCount"], 1)
        self.assertEqual(m["mrr"], 1250.0)
        self.assertEqual(m["arr"], 15000.0)
        self.assertEqual(m["tcv"], 75000.0)
        self.assertEqual(m["logoChurnRate"], 50.0)
        self.assertEqual(len(m["monthlyForecast"]), 12)
        self.assertEqual(len(db["invoices"].docs), 1)


if __name__ == "__main__":
    unittest.main()
