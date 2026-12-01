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
