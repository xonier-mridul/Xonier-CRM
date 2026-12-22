import unittest
from datetime import date, datetime, timezone
from unittest.mock import AsyncMock, Mock, patch

from bson import DBRef, ObjectId

from app.services import sales_kpa_service as kpa


class _Cursor:
    def __init__(self, docs):
        self._docs = list(docs)

    def sort(self, *_):
        return self

    async def __aiter__(self):
        for d in self._docs:
            yield d


class SalesKpaTests(unittest.IsolatedAsyncioTestCase):
    def test_gaming_200_calls_with_zero_talk_time_is_still_lagging(self):
        scored = kpa.compute_kpa_score(
            actuals={
                "calls": 200,
                "connectedCalls": 0,
                "talkTimeSeconds": 0,
                "meaningfulCalls": 0,
                "followUps": 0,
            },
            targets=kpa.DEFAULT_DAILY_TARGETS,
            weights=kpa.DEFAULT_WEIGHTS,
        )
        # Calls pillar is capped at 100% * weight 15 = 15/100 overall -> lagging!
        self.assertEqual(scored["score"], 15)
        self.assertEqual(scored["status"], "lagging")
        self.assertEqual(scored["pillars"]["calls"]["cappedPct"], 100)
        self.assertEqual(scored["pillars"]["talkTime"]["pct"], 0)

    def test_full_target_achievement_scores_100(self):
        scored = kpa.compute_kpa_score(
            actuals={
                "calls": 65,
                "connectedCalls": 22,
                "talkTimeSeconds": 95 * 60,
                "meaningfulCalls": 7,
                "followUps": 12,
            },
            targets=kpa.DEFAULT_DAILY_TARGETS,
            weights=kpa.DEFAULT_WEIGHTS,
        )
        self.assertEqual(scored["score"], 100)
        self.assertEqual(scored["status"], "achieved")
        self.assertEqual(scored["gaps"], [])

    async def test_developers_and_hr_are_excluded_from_sales_kpa_roster(self):
        company = ObjectId()
        sales_dept, dev_dept, hr_dept = ObjectId(), ObjectId(), ObjectId()
        sales_user, dev_user, hr_user = ObjectId(), ObjectId(), ObjectId()

        cat_col = Mock()
        cat_col.find.return_value = _Cursor([
            {"_id": sales_dept, "name": "Revenue Outbound", "departmentType": "sales"},
            {"_id": dev_dept, "name": "Backend Engineering", "departmentType": "development"},
            {"_id": hr_dept, "name": "People Ops", "departmentType": "hr"},
        ])
        team_col = Mock()
        team_col.find.return_value = _Cursor([
            {"category": sales_dept, "members": [sales_user], "manager": []},
            {"category": dev_dept, "members": [dev_user], "manager": []},
            {"category": hr_dept, "members": [hr_user], "manager": []},
        ])
        user_col = Mock()
        user_col.find.side_effect = [
            _Cursor([]),  # direct department link
            _Cursor([{"_id": sales_user, "firstName": "Aarav", "lastName": "Sales"}]),
        ]
        cols = {kpa.TeamCategoryModel: cat_col, kpa.TeamModel: team_col, kpa.UserModel: user_col}

        with patch.object(kpa, "_collection", side_effect=cols.__getitem__):
            all_depts, eligible, names, _ = await kpa.resolve_sales_kpa_roster(company, [])

        self.assertEqual(len(all_depts), 3)
        self.assertEqual([d["id"] for d in eligible], [str(sales_dept)])
        self.assertEqual(list(names.keys()), [sales_user])
        self.assertNotIn(dev_user, names)
        self.assertNotIn(hr_user, names)

    async def test_get_my_kpa_returns_not_applicable_for_developer(self):
        company = ObjectId()
        sales_uid, dev_uid = ObjectId(), ObjectId()
        fake_dashboard = {
            "period": "daily",
            "start": "2026-12-22",
            "end": "2026-12-22",
            "workingDaysMultiplier": 1,
            "agents": [{"id": str(sales_uid), "name": "Sales Rep", "kpaScore": 80}],
        }
        with patch.object(kpa, "get_kpa_dashboard", AsyncMock(return_value=fake_dashboard)):
            dev_res = await kpa.get_my_kpa(company, {"_id": str(dev_uid)}, "Asia/Kolkata", "daily")
            sales_res = await kpa.get_my_kpa(company, {"_id": str(sales_uid)}, "Asia/Kolkata", "daily")

        self.assertFalse(dev_res["applicable"])
        self.assertIsNone(dev_res["agent"])
        self.assertTrue(sales_res["applicable"])
        self.assertEqual(sales_res["agent"]["id"], str(sales_uid))

    def test_monthly_kra_revenue_and_outcome_scoring(self):
        scored = kpa.compute_kra_score(
            actuals={
                "revenue": 250000,
                "wonDeals": 3,
                "demosConducted": 12,
                "proposalsShared": 15,
            },
            targets=kpa.DEFAULT_MONTHLY_KRA_TARGETS,
            weights=kpa.DEFAULT_KRA_WEIGHTS,
            currency="INR",
        )
        # 50% of 50 (25) + 60% of 25 (15) + 100% of 15 (15) + 100% of 10 (10) = 65 -> needs_push
        self.assertEqual(scored["score"], 65)
        self.assertEqual(scored["status"], "needs_push")
        self.assertEqual(scored["pillars"]["revenue"]["remaining"], 250000)
        self.assertIn("INR 250,000 revenue short", scored["gaps"][0])

    async def test_collect_agent_actuals_matches_dbref_and_string_user_ids(self):
        company, agent, lead = ObjectId(), ObjectId(), ObjectId()
        start = datetime(2026, 12, 1, 0, 0, tzinfo=timezone.utc)
        end = datetime(2026, 12, 23, 0, 0, tzinfo=timezone.utc)

        act_col = Mock()
        act_col.find.return_value = _Cursor([
            {
                "entityId": DBRef("leads", lead),
                "userId": DBRef("users", agent),
                "action": "call_made",
                "metadata": {"connectStatus": "connected", "callDuration": 180},
                "createdAt": datetime(2026, 12, 15, 10, 0, tzinfo=timezone.utc),
            }
        ])
        cs_col = Mock()
        cs_col.find.return_value = _Cursor([
            {
                "_id": ObjectId(),
                "agentId": str(agent),
                "leadId": lead,
                "disposition": "connected",
                "durationSec": 90,
                "endedAt": datetime(2026, 12, 16, 10, 0, tzinfo=timezone.utc),
            }
        ])
        na_col = Mock()
        na_col.find.return_value = _Cursor([{"ownerId": DBRef("users", agent)}])
        ev_col = Mock()
        ev_col.find.return_value = _Cursor([{"createdBy": DBRef("users", agent)}])

        cols = {
            kpa.ActivityModel: act_col,
            kpa.CallSessionModel: cs_col,
            kpa.NextActionModel: na_col,
            kpa.CalenderEventModel: ev_col,
        }
        with patch.object(kpa, "_collection", side_effect=cols.__getitem__):
            actuals = await kpa._collect_agent_actuals(company, {agent}, start, end)

        c = actuals[str(agent)]
        self.assertEqual(c["calls"], 2)
        self.assertEqual(c["connectedCalls"], 2)
        self.assertEqual(c["talkTimeSeconds"], 270)
        self.assertEqual(c["meaningfulCalls"], 1)
        self.assertEqual(c["followUps"], 2)


if __name__ == "__main__":
    unittest.main()
