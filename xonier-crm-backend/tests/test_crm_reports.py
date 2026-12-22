import unittest
from datetime import date, datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch
from uuid import uuid4
from zoneinfo import ZoneInfo

from bson import DBRef, ObjectId
from pydantic import ValidationError
from pymongo.errors import DuplicateKeyError

from app.core.tenant import current_company
from app.routes import next_action_route
from app.services import crm_reports_service as reports
from app.utils.custom_exception import AppException


class Cursor:
    def __init__(self, documents):
        self.documents = documents

    def sort(self, *_):
        return self

    async def to_list(self, length=None):
        return self.documents

    async def __aiter__(self):
        for document in self.documents:
            yield document


def result_for(owners, selected=None, metric=None):
    now = datetime(2026, 12, 15, tzinfo=timezone.utc)
    period = reports.ReportPeriod(date(2026, 12, 1), date(2026, 12, 31), ZoneInfo("Asia/Kolkata"), now)
    return reports.ReportResults(period, owners, set(owners) if selected is None else selected, False, metric, 1)


class ReportTests(unittest.IsolatedAsyncioTestCase):
    async def test_manager_department_uses_only_its_members_and_rejects_other_member_ids(self):
        company, manager, employee, unrelated, shared_category, other_category = (ObjectId() for _ in range(6))
        team_model = Mock()
        team_model.find.return_value = Cursor([
            {"manager": [DBRef("users", manager)], "members": [employee], "category": shared_category},
            {"manager": [manager], "members": [employee], "category": shared_category},
            {"manager": [unrelated], "members": [], "category": other_category},
        ])
        category_model = Mock()
        category_model.find.return_value = Cursor([
            {"_id": shared_category, "name": "Sales"}, {"_id": other_category, "name": "Operations"},
        ])
        user_model = Mock()
        user_model.find.return_value = Cursor([
            {"_id": manager, "firstName": "Manager"}, {"_id": employee, "firstName": "Employee"},
        ])
        collections = {reports.TeamModel: team_model, reports.TeamCategoryModel: category_model,
                       reports.UserModel: user_model}
        user = {"_id": str(manager), "userRole": []}
        with patch.object(reports, "collection", side_effect=collections.__getitem__):
            roster = await reports.report_roster(company, user, str(shared_category), None)
            self.assertEqual(roster[4], {manager, employee})
            self.assertEqual(roster[6], [{"id": str(shared_category), "name": "Sales"}])
            with self.assertRaises(AppException) as error:
                await reports.report_roster(company, user, str(shared_category), str(unrelated))
            self.assertEqual(error.exception.status_code, 422)
        self.assertEqual(set(user_model.find.call_args.args[0]["_id"]["$in"]), {manager, employee})
        self.assertEqual(user_model.find.call_args.args[0]["companyId"], company)

    async def test_first_customer_win_checks_company_history_and_currency_is_separate(self):
        company, employee, other_employee, account = (ObjectId() for _ in range(4))
        older, repeat, new_account_first, new_account = (ObjectId() for _ in range(4))
        visible = {
            repeat: {"_id": repeat, "createdBy": employee, "amount": 300, "dealStage": "won"},
            new_account_first: {"_id": new_account_first, "createdBy": employee, "amount": 999, "dealStage": "won"},
        }
        deal_collection = Mock()
        deal_collection.find.return_value = Cursor([
            {"_id": older, "organizationId": account},
            {"_id": repeat, "organizationId": account},
            {"_id": new_account_first, "organizationId": new_account},
        ])
        activity_collection = Mock()
        activity_collection.find.return_value = Cursor([
            {"entityId": older, "createdAt": datetime(2026, 11, 10, tzinfo=timezone.utc),
             "action": "closed_won", "metadata": {"ownerId": str(other_employee)}},
            {"entityId": repeat, "createdAt": datetime(2026, 12, 1, tzinfo=timezone.utc),
             "action": "closed_won", "metadata": {"ownerId": str(employee), "amount": 200, "currency": "BRL"}},
            {"entityId": new_account_first, "createdAt": datetime(2026, 12, 5, tzinfo=timezone.utc),
             "action": "closed_won", "metadata": {"ownerId": str(employee), "amount": 100, "currency": "USD"}},
        ])
        stages = SimpleNamespace(collection=SimpleNamespace(find_one=AsyncMock(return_value=None)))
        results = result_for({employee: "Employee"}, metric="newCustomers")
        collections = {reports.DealModel: deal_collection, reports.ActivityModel: activity_collection}
        with patch.object(reports, "collection", side_effect=collections.__getitem__), patch.object(reports, "DealStageService", return_value=stages):
            await reports.deal_metrics(company, visible, results, "BRL")
        output = results.output(reports.DEAL_METRICS)
        self.assertEqual(output["totals"]["wonDeals"], 2)
        self.assertEqual(output["totals"]["bookedRevenue"], {"BRL": 200, "USD": 100})
        self.assertEqual(output["totals"]["newCustomers"], 1)
        self.assertEqual(output["detail"]["rows"][0]["id"], str(new_account_first))

    async def test_demo_outcomes_and_pending_reminders_use_their_own_dates(self):
        company, owner, lead_id = (ObjectId() for _ in range(3))
        result = result_for({owner: "Employee"})
        due = datetime(2026, 12, 5, 10, tzinfo=timezone.utc)
        done = datetime(2026, 12, 6, 9, tzinfo=timezone.utc)
        base = {"entityType": "lead", "entityId": lead_id, "ownerId": owner, "dueAt": due}
        collection = Mock()
        collection.find.return_value = Cursor([
            {**base, "kind": "demo", "demoOutcome": "conducted", "completedAt": done},
            {**base, "kind": "demo", "demoOutcome": "cancelled", "completedAt": done},
            {**base, "kind": "demo", "demoOutcome": "no_show", "completedAt": done},
            {**base, "kind": "call", "completedAt": done},
        ])
        records = {"lead": {lead_id: {"_id": lead_id, "followUpAt": due, "followUpOwnerId": owner}}}
        with patch.object(reports, "collection", return_value=collection):
            await reports.follow_ups_and_demos(company, records, result)
        totals = result.output(reports.ACTION_METRICS | reports.INTERACTION_METRICS)["totals"]
        self.assertEqual(totals["demosScheduled"], 2)
        self.assertEqual(totals["demosConducted"], 1)
        self.assertEqual(totals["followUpsCompleted"], 1)
        self.assertEqual(totals["followUpsPending"], 0)

    def test_all_time_includes_previous_years_and_groups_trend_by_month(self):
        owner = ObjectId()
        zone = ZoneInfo("Asia/Kolkata")
        period = reports.ReportPeriod(None, None, zone, datetime(2026, 12, 15, tzinfo=timezone.utc))
        record = {"_id": ObjectId(), "fullName": "Lead"}
        result = reports.ReportResults(period, {owner: "Employee"}, {owner}, False, "calls", 1)
        october = datetime(2025, 10, 5, tzinfo=timezone.utc)
        december = datetime(2025, 11, 30, 18, 30, tzinfo=timezone.utc)
        self.assertTrue(period.includes(october))
        self.assertTrue(period.includes(december))
        self.assertFalse(period.includes(None))
        result.add("calls", owner, october, "lead", record)
        result.add("calls", owner, december, "lead", record)
        output = result.output({"calls"})
        self.assertEqual(output["totals"]["calls"], 2)
        self.assertEqual(output["detail"]["total"], 2)
        self.assertEqual(output["trendInterval"], "month")
        self.assertEqual(output["trend"], [
            {"date": "2025-10-01", "calls": 1},
            {"date": "2025-11-01", "calls": 0},
            {"date": "2025-12-01", "calls": 1},
        ])

    def test_period_uses_company_midnight(self):
        period = result_for({}).period
        self.assertFalse(period.includes(datetime(2026, 11, 30, 18, 29, tzinfo=timezone.utc)))
        self.assertTrue(period.includes(datetime(2026, 11, 30, 18, 30, tzinfo=timezone.utc)))
        self.assertEqual(period.bounds["$gte"], datetime(2026, 11, 30, 18, 30, tzinfo=timezone.utc))

    async def test_development_department_excluded_and_hr_kept_separate_from_commercial_default(self):
        company, admin_id, sales_rep, dev_rep, hr_rep = (ObjectId() for _ in range(5))
        sales_cat, dev_cat, hr_cat = (ObjectId() for _ in range(3))
        team_model = Mock()
        team_model.find.return_value = Cursor([
            {"manager": [admin_id], "members": [sales_rep], "category": sales_cat},
            {"manager": [], "members": [dev_rep], "category": dev_cat},
            {"manager": [], "members": [hr_rep], "category": hr_cat},
        ])
        category_model = Mock()
        category_model.find.return_value = Cursor([
            {"_id": sales_cat, "name": "Revenue Squad", "departmentType": "sales"},
            {"_id": dev_cat, "name": "Core Tech Builders", "departmentType": "development"},
            {"_id": hr_cat, "name": "People Culture", "departmentType": "hr"},
        ])
        user_model = Mock()
        user_model.find.return_value = Cursor([
            {"_id": admin_id, "firstName": "Admin"},
            {"_id": sales_rep, "firstName": "Sales"},
            {"_id": dev_rep, "firstName": "Dev"},
            {"_id": hr_rep, "firstName": "HR"},
        ])
        collections = {
            reports.TeamModel: team_model,
            reports.TeamCategoryModel: category_model,
            reports.UserModel: user_model,
        }
        admin_user = {"_id": str(admin_id), "userRole": [{"code": "admin"}]}
        with patch.object(reports, "collection", side_effect=collections.__getitem__), patch.object(
            reports, "validate_admin_company_admin", return_value=True
        ):
            roster, meta = await reports._roster_bundle(company, admin_user, None, None)
            option_ids = {item["id"] for item in roster[6]}
            self.assertNotIn(str(dev_cat), option_ids)
            self.assertIn(str(sales_cat), option_ids)
            self.assertIn(str(hr_cat), option_ids)
            self.assertEqual(roster[4], {admin_id, sales_rep})
            self.assertEqual(meta["activeArchetype"], "all_commercial")

            hr_roster, hr_meta = await reports._roster_bundle(company, admin_user, str(hr_cat), None)
            self.assertEqual(hr_roster[4], {hr_rep})
            self.assertEqual(hr_meta["activeArchetype"], "hr")

            with self.assertRaises(AppException) as err:
                await reports._roster_bundle(company, admin_user, str(dev_cat), None)
            self.assertEqual(err.exception.status_code, 422)

    async def test_lead_assignments_and_engagement_breakdown_with_filtered_drilldown(self):
        company, rep = ObjectId(), ObjectId()
        lead_a, lead_b = ObjectId(), ObjectId()
        leads = {
            lead_a: {
                "_id": lead_a,
                "fullName": "Interested Prospect",
                "assignedTo": [rep],
                "assignedAt": datetime(2026, 12, 3, 10, tzinfo=timezone.utc),
                "connectStatus": "interested",
                "status": "qualified",
            },
            lead_b: {
                "_id": lead_b,
                "fullName": "Unreached Prospect",
                "assignedTo": [rep],
                "assignedAt": datetime(2026, 12, 4, 10, tzinfo=timezone.utc),
                "connectStatus": "not_reached",
                "status": "new",
            },
        }
        campaign_lead_collection = Mock()
        campaign_lead_collection.find.return_value = Cursor([])
        now = datetime(2026, 12, 15, tzinfo=timezone.utc)
        period = reports.ReportPeriod(date(2026, 12, 1), date(2026, 12, 31), ZoneInfo("Asia/Kolkata"), now)
        res = reports.ReportResults(
            period, {rep: "Rep"}, {rep}, False, "leadsAssigned", 1, engagement_filter="interested"
        )
        lead_stages = SimpleNamespace(collection=SimpleNamespace(find_one=AsyncMock(return_value=None)))
        with patch.object(reports, "collection", return_value=campaign_lead_collection), patch.object(
            reports, "LeadStatusService", return_value=lead_stages
        ):
            await reports.lead_assignments_and_engagement(company, leads, res)
        output = res.output({"leadsAssigned"})
        self.assertEqual(output["totals"]["leadsAssigned"], 2)
        eng_map = {item["key"]: item["count"] for item in output["engagement"]}
        self.assertEqual(eng_map["interested"], 1)
        self.assertEqual(eng_map["not_reached"], 1)
        self.assertEqual(output["detail"]["total"], 1)
        self.assertEqual(output["detail"]["rows"][0]["id"], str(lead_a))

    async def test_direct_user_department_links_user_without_team(self):
        company, admin_id, solo_rep, sales_cat = (ObjectId() for _ in range(4))
        team_model = Mock()
        team_model.find.return_value = Cursor([])
        category_model = Mock()
        category_model.find.return_value = Cursor([
            {"_id": sales_cat, "name": "Sales", "departmentType": "sales"},
        ])
        user_model = Mock()
        user_model.find.return_value = Cursor([
            {"_id": admin_id, "firstName": "Admin", "department": None},
            {"_id": solo_rep, "firstName": "Solo", "department": sales_cat},
        ])
        collections = {
            reports.TeamModel: team_model,
            reports.TeamCategoryModel: category_model,
            reports.UserModel: user_model,
        }
        admin_user = {"_id": str(admin_id), "userRole": [{"code": "admin"}]}
        with patch.object(reports, "collection", side_effect=collections.__getitem__), patch.object(
            reports, "validate_admin_company_admin", return_value=True
        ):
            roster, meta = await reports._roster_bundle(company, admin_user, str(sales_cat), None)
            self.assertEqual(roster[4], {solo_rep})
            self.assertEqual(len(meta["unassignedMembers"]), 1)
            self.assertEqual(meta["unassignedMembers"][0]["id"], str(admin_id))

    async def test_call_sessions_merged_and_deduplicated_with_talk_time(self):
        company, rep, lead_id = (ObjectId() for _ in range(3))
        session_logged, session_only = ObjectId(), ObjectId()
        leads = {lead_id: {"_id": lead_id, "fullName": "Acme Lead"}}
        activity_col = Mock()
        activity_col.find.return_value = Cursor([
            {
                "_id": ObjectId(),
                "entityId": lead_id,
                "userId": rep,
                "action": "call_made",
                "createdAt": datetime(2026, 12, 4, 10, 0, tzinfo=timezone.utc),
                "metadata": {"callSessionId": str(session_logged), "callDuration": 120, "connectStatus": "connected"},
            }
        ])
        call_session_col = Mock()
        call_session_col.find.return_value = Cursor([
            # Duplicate of the already logged activity -> must NOT double-count
            {
                "_id": session_logged,
                "leadId": lead_id,
                "agentId": rep,
                "status": "ended",
                "durationSec": 120,
                "disposition": "connected",
                "endedAt": datetime(2026, 12, 4, 10, 0, tzinfo=timezone.utc),
            },
            # Session with no ActivityModel entry -> MUST be counted!
            {
                "_id": session_only,
                "leadId": lead_id,
                "agentId": rep,
                "status": "ended",
                "durationSec": 180,
                "disposition": "connected",
                "endedAt": datetime(2026, 12, 4, 11, 30, tzinfo=timezone.utc),
            },
        ])
        results = result_for({rep: "Rep"})
        collections = {reports.ActivityModel: activity_col, reports.CallSessionModel: call_session_col}
        with patch.object(reports, "collection", side_effect=collections.__getitem__):
            await reports.lead_activity(company, leads, results)
        out = results.output({"calls", "connectedCalls", "talkTimeSeconds"})
        totals = out["totals"]
        self.assertEqual(totals["calls"], 2)
        self.assertEqual(totals["connectedCalls"], 2)
        self.assertEqual(totals["talkTimeSeconds"], 300)
        self.assertEqual(len(out["members"][0]["recentActivity"]), 2)
        self.assertEqual(out["members"][0]["recentActivity"][0]["metric"], "calls")

    async def test_booked_revenue_fallback_for_legacy_won_deal(self):
        company, rep, won_legacy, won_zero = (ObjectId() for _ in range(4))
        visible = {
            won_legacy: {"_id": won_legacy, "createdBy": rep, "amount": 5000, "dealStage": "won"},
            won_zero: {"_id": won_zero, "createdBy": rep, "amount": 0, "dealStage": "won"},
        }
        deal_col = Mock()
        deal_col.find.return_value = Cursor([
            {"_id": won_legacy, "dealStage": "won", "stageEnteredAt": datetime(2026, 12, 5, tzinfo=timezone.utc)},
            {"_id": won_zero, "dealStage": "won", "stageEnteredAt": datetime(2026, 12, 6, tzinfo=timezone.utc)},
        ])
        activity_col = Mock()
        activity_col.find.return_value = Cursor([])
        stages = SimpleNamespace(collection=SimpleNamespace(find_one=AsyncMock(return_value=None)))
        results = result_for({rep: "Rep"})
        collections = {reports.DealModel: deal_col, reports.ActivityModel: activity_col}
        with patch.object(reports, "collection", side_effect=collections.__getitem__), patch.object(
            reports, "DealStageService", return_value=stages
        ):
            await reports.deal_metrics(company, visible, results, "INR")
        totals = results.output(reports.DEAL_METRICS)["totals"]
        self.assertEqual(totals["wonDeals"], 2)
        self.assertEqual(totals["bookedRevenue"], {"INR": 5000})
        self.assertEqual(totals["legacyWonValue"], {"INR": 5000})
        self.assertEqual(totals["unvaluedWins"], 1)

    async def test_calendar_meetings_and_crm_reminders_unified(self):
        company, rep, lead_id, linked_ev, standalone_ev, rem_ev = (ObjectId() for _ in range(6))
        next_action_col = Mock()
        next_action_col.find.return_value = Cursor([])
        cal_col = Mock()
        cal_col.find.return_value = Cursor([
            # Already linked to lead.meetingEventId -> must NOT double-count
            {
                "_id": linked_ev,
                "title": "Lead Demo Call",
                "eventType": "meeting",
                "start": datetime(2026, 12, 7, 10, 0, tzinfo=timezone.utc),
                "createdBy": rep,
                "entityType": "lead",
                "entityId": lead_id,
            },
            # Standalone calendar meeting -> MUST count
            {
                "_id": standalone_ev,
                "title": "Partner Sync",
                "eventType": "meeting",
                "start": datetime(2026, 12, 8, 11, 0, tzinfo=timezone.utc),
                "createdBy": rep,
            },
            # CRM-linked calendar reminder -> MUST count as pending/overdue follow-up
            {
                "_id": rem_ev,
                "title": "Check proposal feedback",
                "eventType": "reminder",
                "start": datetime(2026, 12, 10, 9, 0, tzinfo=timezone.utc),
                "createdBy": rep,
                "entityType": "lead",
                "entityId": lead_id,
            },
        ])
        records = {
            "lead": {
                lead_id: {
                    "_id": lead_id,
                    "fullName": "Lead One",
                    "assignedTo": [rep],
                    "meetingScheduled": "yes",
                    "meetingStart": datetime(2026, 12, 7, 10, 0, tzinfo=timezone.utc),
                    "meetingEventId": linked_ev,
                }
            }
        }
        results = result_for({rep: "Rep"})
        collections = {reports.NextActionModel: next_action_col, reports.CalenderEventModel: cal_col}
        with patch.object(reports, "collection", side_effect=collections.__getitem__):
            await reports.follow_ups_and_demos(company, records, results)
        totals = results.output(reports.ACTION_METRICS)["totals"]
        self.assertEqual(totals["meetingsScheduled"], 2)
        self.assertEqual(totals["followUpsPending"], 1)
        self.assertEqual(totals["overdueFollowUps"], 1)

    def test_period_over_period_deltas(self):
        deltas = reports._compute_deltas(
            {"calls": 30, "lostLeads": 2, "bookedRevenue": {"INR": 15000}},
            {"calls": 20, "lostLeads": 4, "bookedRevenue": {"INR": 10000}},
            {"calls", "lostLeads", "bookedRevenue"},
            "INR",
        )
        self.assertEqual(deltas["calls"]["pct"], 50)
        self.assertEqual(deltas["calls"]["direction"], "up")
        self.assertEqual(deltas["lostLeads"]["pct"], -50)
        self.assertEqual(deltas["lostLeads"]["direction"], "down")
        self.assertEqual(deltas["bookedRevenue"]["pct"], 50)
        self.assertEqual(deltas["bookedRevenue"]["diff"], 5000.0)


class CaptureTests(unittest.IsolatedAsyncioTestCase):
    async def test_proposal_retry_returns_same_event_without_writing_twice(self):
        company, actor, record = (ObjectId() for _ in range(3))
        token = current_company.set(str(company))
        self.addCleanup(current_company.reset, token)
        request = SimpleNamespace(state=SimpleNamespace(user={"_id": str(actor)}))
        payload = next_action_route.ProposalShareInput(type="proposal_shared", requestId=uuid4(),
                                                       document="  Proposal A  ", channel="email")
        access = AsyncMock(return_value=record)
        activity = Mock()
        activity.return_value.insert = AsyncMock(side_effect=[None, DuplicateKeyError("duplicate")])
        activity.get_pymongo_collection.return_value.find_one = AsyncMock(return_value={
            "metadata": {"reportEvent": "proposal_shared", "document": "Proposal A", "channel": "email"},
            "description": "Proposal A",
        })
        with patch.object(next_action_route, "require_record", access), patch.object(next_action_route, "ActivityModel", activity):
            first = await next_action_route.record_sales_event(request, "deal", str(record), payload)
            second = await next_action_route.record_sales_event(request, "deal", str(record), payload)
        self.assertEqual(first, second)
        access.assert_awaited_with(request, "deal", str(record), write=True, company_id=company)
        self.assertEqual(activity.call_args.kwargs["companyId"], company)
        self.assertEqual(activity.call_args.kwargs["userId"], actor)

    async def test_demo_outcome_update_is_atomic_and_rejects_a_conflicting_retry(self):
        company, actor, record, action_id = (ObjectId() for _ in range(4))
        token = current_company.set(str(company))
        self.addCleanup(current_company.reset, token)
        request = SimpleNamespace(state=SimpleNamespace(user={"_id": str(actor)}))
        action = SimpleNamespace(kind="demo", dueAt=datetime(2026, 1, 1, tzinfo=timezone.utc), demoOutcome="conducted")
        model = Mock()
        model.find_one = AsyncMock(return_value=action)
        raw = model.get_pymongo_collection.return_value
        raw.find_one_and_update = AsyncMock(return_value=None)
        with patch.object(next_action_route, "require_record", AsyncMock(return_value=record)), patch.object(next_action_route, "NextActionModel", model):
            with self.assertRaises(AppException) as error:
                await next_action_route.complete_action(request, "deal", str(record), str(action_id), "no_show")
        self.assertEqual(error.exception.status_code, 409)
        self.assertEqual(raw.find_one_and_update.call_args.args[0]["companyId"], company)
        self.assertIsNone(raw.find_one_and_update.call_args.args[0]["completedAt"])

    def test_capture_rejects_whitespace_only_challenge(self):
        with self.assertRaises(ValidationError):
            next_action_route.SalesChallengeInput(type="challenge", requestId=uuid4(), category="Budget", summary="  ")


class CallProductivityTests(unittest.IsolatedAsyncioTestCase):
    async def test_call_productivity_daily_weekly_monthly_and_low_talk_flag(self):
        company, agent_low, agent_good, lead_id = (ObjectId() for _ in range(4))
        zone = ZoneInfo("Asia/Kolkata")
        now = datetime(2026, 12, 22, 10, 0, tzinfo=timezone.utc)  # Tue Dec 22, 2026 (15:30 IST)
        today_local = date(2026, 12, 22)
        leads = {lead_id: {"_id": lead_id, "fullName": "Acme Lead"}}
        results = reports.ReportResults(
            reports.ReportPeriod(date(2026, 12, 1), date(2026, 12, 31), zone, now),
            {agent_low: "Low Talk Rep", agent_good: "Strong Rep"},
            {agent_low, agent_good},
            False, None, 1,
        )

        # Agent Low: 12 calls today with 0s duration -> flagged low_talk
        low_activities = [
            {
                "entityId": lead_id,
                "userId": agent_low,
                "action": "call_made",
                "metadata": {"connectStatus": "not_connected", "callDuration": 0},
                "createdAt": datetime(2026, 12, 22, 6, i, tzinfo=timezone.utc),
            }
            for i in range(12)
        ]
        # Agent Good: 1 call today (1800s), 1 call yesterday Mon (1200s), 1 call earlier this month Dec 5 (900s) -> 3900s (>1h) healthy
        good_activities = [
            {
                "entityId": lead_id,
                "userId": agent_good,
                "action": "call_made",
                "metadata": {"connectStatus": "connected", "callDuration": 1800},
                "createdAt": datetime(2026, 12, 22, 7, 0, tzinfo=timezone.utc),
            },
            {
                "entityId": lead_id,
                "userId": agent_good,
                "action": "call_made",
                "metadata": {"connectStatus": "connected", "callDuration": 1200},
                "createdAt": datetime(2026, 12, 21, 7, 0, tzinfo=timezone.utc),
            },
            {
                "entityId": lead_id,
                "userId": agent_good,
                "action": "call_made",
                "metadata": {"connectStatus": "connected", "callDuration": 900},
                "createdAt": datetime(2026, 12, 5, 7, 0, tzinfo=timezone.utc),
            },
        ]
        all_activities = low_activities + good_activities

        act_col = Mock()
        act_col.find.side_effect = lambda *a, **kw: Cursor(all_activities)
        cs_col = Mock()
        cs_col.find.side_effect = lambda *a, **kw: Cursor([])
        collections = {reports.ActivityModel: act_col, reports.CallSessionModel: cs_col}

        with patch.object(reports, "collection", side_effect=collections.__getitem__):
            await reports.lead_activity(company, leads, results)
            prod = await reports.build_call_productivity(
                company, leads, results, {"memberDepartments": {}}, today_local, zone, now
            )

        self.assertEqual(prod["lowTalkAgentCount"], 1)
        by_id = {a["id"]: a for a in prod["agents"]}

        low = by_id[str(agent_low)]
        self.assertEqual(low["selected"]["calls"], 12)
        self.assertEqual(low["selected"]["zeroDurationCalls"], 12)
        self.assertEqual(low["selected"]["talkTimeSeconds"], 0)
        self.assertEqual(low["selected"]["productivityFlag"], "low_talk")
        self.assertEqual(low["daily"]["calls"], 12)

        good = by_id[str(agent_good)]
        self.assertEqual(good["daily"]["talkTimeSeconds"], 1800)
        self.assertEqual(good["weekly"]["talkTimeSeconds"], 3000)
        self.assertEqual(good["monthly"]["talkTimeSeconds"], 3900)
        self.assertEqual(good["selected"]["meaningfulCalls"], 3)
        self.assertEqual(good["selected"]["longestCallSec"], 1800)
        self.assertEqual(good["selected"]["productivityFlag"], "healthy")
