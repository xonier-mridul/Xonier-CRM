from collections import Counter, defaultdict
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta, timezone, tzinfo

from bson import DBRef, ObjectId

from app.core.tenant import current_company
from app.db.models.activity_model import ActivityModel
from app.db.models.deal_model import DealModel
from app.db.models.enquiry_management_model import EnquiryModel
from app.db.models.invoice_model import InvoiceModel
from app.db.models.lead_model import LeadsModel
from app.db.models.next_action_model import NextActionModel
from app.db.models.quotation_history_model import QuotationHistoryModel
from app.db.models.quotation_model import QuotationModel
from app.db.models.team_category_model import TeamCategoryModel
from app.db.models.team_model import TeamModel
from app.db.models.user_model import UserModel
from app.services.agent_service import AgentService
from app.services.deal_stage_service import DEFAULT_STAGES, DealStageService, resolve_stage_probability
from app.services.revenue_forecast_service import forecast_probability, weighted_value
from app.utils.custom_exception import AppException
from app.utils.record_visibility import live_deal_filter, live_lead_filter
from app.utils.timezone_utils import resolve_timezone
from app.utils.validate_admin import validate_admin, validate_admin_company_admin


LEAD_METRICS = {"calls", "connectedCalls", "newLeads", "importedLeads", "lostLeads"}
ACTION_METRICS = {"followUpsCompleted", "followUpsPending", "overdueFollowUps"}
INTERACTION_METRICS = {"demosScheduled", "demosConducted", "proposalsShared", "challenges"}
DEAL_METRICS = {
    "wonDeals", "bookedRevenue", "legacyWonValue", "unvaluedWins", "newCustomers", "unlinkedWins", "lostDeals",
    "openDeals", "openValue", "expectedClosures", "weightedValue", "unweightedDeals",
    "undatedDeals", "pastCloseDate",
}
METRICS = LEAD_METRICS | ACTION_METRICS | INTERACTION_METRICS | DEAL_METRICS | {"quotationsShared"}
MONEY_METRICS = {"bookedRevenue", "legacyWonValue", "openValue", "weightedValue"}
WON = {"won", "closed_won"}
LOST = {"lost", "closed_lost"}
LABEL_FIELDS = {"lead": "fullName", "deal": "dealName", "quotation": "title",
                "invoice": "invoiceId", "enquiry": "fullName"}


def ref(value):
    if isinstance(value, DBRef):
        value = value.id
    elif isinstance(value, dict):
        value = value.get("$id") or value.get("id") or value.get("_id")
    return ObjectId(str(value)) if ObjectId.is_valid(str(value)) else None


def utc(value):
    if isinstance(value, str):
        try:
            value = datetime.fromisoformat(value.replace("Z", "+00:00"))
        except ValueError:
            return None
    if isinstance(value, datetime):
        return value.replace(tzinfo=value.tzinfo or timezone.utc).astimezone(timezone.utc)
    return None


def activity_at(row):
    explicit = utc((row.get("metadata") or {}).get("callCompletedAt"))
    created = utc(row.get("createdAt"))
    if created and created.time() == time.min:
        return explicit or row["_id"].generation_time
    return explicit or created


def ref_filter(field, ids):
    return {"$or": [{f"{field}.$id": {"$in": list(ids)}}, {field: {"$in": list(ids)}}]}


def collection(model):
    return model.get_pymongo_collection()


@dataclass(frozen=True)
class ReportPeriod:
    start: date | None
    end: date | None
    zone: tzinfo
    now: datetime

    @property
    def all_time(self):
        return self.start is None

    @property
    def trend_interval(self):
        if self.start is None or self.end is None:
            return "month"
        return "week" if (self.end - self.start).days >= 45 else "day"

    @property
    def bounds(self):
        if self.start is None or self.end is None:
            return {"$type": "date"}
        start = datetime.combine(self.start, time.min, self.zone)
        end = datetime.combine(self.end + timedelta(days=1), time.min, self.zone)
        return {"$gte": start.astimezone(timezone.utc), "$lt": end.astimezone(timezone.utc)}

    def includes(self, at):
        if at is None:
            return False
        if self.start is None or self.end is None:
            return True
        local = at.astimezone(self.zone).date()
        return self.start <= local <= self.end


async def report_roster(company_id, user, department, member):
    user_id = ObjectId(user["_id"])
    admin = validate_admin_company_admin(user["userRole"])
    teams = await collection(TeamModel).find(
        {"companyId": company_id, "isActive": {"$ne": False}},
        {"category": 1, "manager": 1, "members": 1},
    ).to_list(length=None)
    categories = await collection(TeamCategoryModel).find(
        {"companyId": company_id, "isActive": {"$ne": False}}, {"name": 1},
    ).sort("name", 1).to_list(length=None)
    by_department = {row["_id"]: set() for row in categories}
    visible = {user_id}
    manages_team = False
    for team in teams:
        managers = {ref(item) for item in team.get("manager") or []} - {None}
        members = {ref(item) for item in team.get("members") or []} - {None}
        if user_id in managers:
            visible.update(members)
            manages_team = True
        category = ref(team.get("category"))
        if category in by_department:
            by_department[category].update(managers | members)
    user_query = {"companyId": company_id, "deletedAt": None, "status": {"$nin": ["delete", "deleted"]}}
    if not admin:
        user_query["_id"] = {"$in": list(visible)}
    users = await collection(UserModel).find(user_query, {"firstName": 1, "lastName": 1}).sort(
        [("firstName", 1), ("lastName", 1), ("_id", 1)]
    ).to_list(length=None)
    names = {
        row["_id"]: " ".join(filter(None, (row.get("firstName"), row.get("lastName")))) or "Team member"
        for row in users
    }
    visible &= names.keys()
    permitted = set(names)
    assigned = set().union(*by_department.values())
    options = [
        {"id": str(row["_id"]), "name": row["name"]}
        for row in categories if admin or by_department[row["_id"]] & permitted
    ]
    # Unowned records and records whose owner is unavailable are company-admin only.
    if admin or permitted - assigned:
        options.append({"id": "unassigned", "name": "Unassigned"})
    selected = permitted
    if department:
        if department not in {item["id"] for item in options}:
            raise AppException(422, "Select an available department")
        selected = permitted - assigned if department == "unassigned" else permitted & by_department[ObjectId(department)]
    member_options = [{"id": str(uid), "name": name} for uid, name in names.items() if uid in selected]
    if member:
        if member not in {item["id"] for item in member_options}:
            raise AppException(422, "Select an available team member")
        selected = {ObjectId(member)}
    include_unknown = admin and not member and department in (None, "unassigned")
    return admin, manages_team, visible, names, selected, include_unknown, options, member_options


class ReportResults:
    def __init__(self, period, names, selected, include_unknown, detail, detail_page):
        self.period = period
        self.names = names
        self.selected = selected
        self.include_unknown = include_unknown
        self.detail = detail
        self.detail_page = detail_page
        self.totals = Counter()
        self.by_member = {str(uid): Counter() for uid in names if uid in selected}
        self.money = defaultdict(Counter)
        self.member_money = defaultdict(lambda: defaultdict(Counter))
        self.trends = defaultdict(Counter)
        self.forecast = defaultdict(Counter)
        self.reasons = {"lostLeads": Counter(), "lostDeals": Counter(), "challenges": Counter()}
        self.details = []

    def accepts(self, owner):
        return owner in self.selected or (self.include_unknown and owner not in self.names)

    def add(self, metric, owner, at, kind, record, *, amount=1, reason=None, label=None, status=None, currency=None):
        if not self.accepts(owner):
            return
        member = str(owner) if owner in self.names else "unassigned"
        member_counts = self.by_member.setdefault(member, Counter())
        if metric in MONEY_METRICS:
            self.money[metric][currency] += amount
            self.member_money[member][metric][currency] += amount
        else:
            self.totals[metric] += amount
            member_counts[metric] += amount
        if metric in ("calls", "newLeads", "wonDeals") and at:
            local = at.astimezone(self.period.zone).date()
            bucket = local
            if self.period.trend_interval == "month":
                bucket = local.replace(day=1)
            elif self.period.trend_interval == "week":
                bucket = local - timedelta(days=local.weekday())
            self.trends[bucket.isoformat()][metric] += 1
        if metric in ("expectedClosures", "weightedValue") and at:
            self.forecast[at.astimezone(self.period.zone).strftime("%Y-%m")][metric] += amount
        if metric in self.reasons:
            self.reasons[metric][reason or "Reason not recorded"] += 1
        if metric == self.detail:
            self.details.append({
                "id": str(record["_id"]), "kind": kind,
                "title": record.get(LABEL_FIELDS[kind]) or record.get("lead_id") or kind.title(),
                "member": self.names.get(owner, "Unassigned"),
                "at": at.astimezone(self.period.zone).isoformat() if at else None,
                "amount": amount if metric in MONEY_METRICS else None,
                "reason": reason, "label": label, "status": status, "currency": currency,
            })

    def output(self, available):
        details = None
        if self.detail:
            self.details.sort(key=lambda row: (utc(row["at"]) or datetime.min.replace(tzinfo=timezone.utc), row["id"]), reverse=True)
            offset = (self.detail_page - 1) * 25
            details = {"rows": self.details[offset:offset + 25], "total": len(self.details), "page": self.detail_page}
        interval = self.period.trend_interval
        def trend_row(key):
            return {"date": key, **{metric: self.trends[key][metric]
                    for metric in ("calls", "newLeads", "wonDeals") if metric in available}}

        trend = []
        start, end = self.period.start, self.period.end
        if interval == "month" and self.trends:
            start = date.fromisoformat(min(self.trends))
            end = date.fromisoformat(max(self.trends))
        if start is not None and end is not None:
            day = start - timedelta(days=start.weekday()) if interval == "week" else start
            while day <= end:
                trend.append(trend_row(day.isoformat()))
                if interval == "month":
                    if day == end:
                        break
                    day = day.replace(year=day.year + (day.month == 12), month=day.month % 12 + 1)
                else:
                    day += timedelta(days=7 if interval == "week" else 1)
        return {
            "totals": {key: self.money[key] if key in MONEY_METRICS else self.totals[key] for key in sorted(available)},
            "members": [
                {"id": uid, "name": self.names.get(ref(uid), "Unassigned"),
                 "metrics": {key: self.member_money[uid][key] if key in MONEY_METRICS else counts[key] for key in sorted(available)}}
                for uid, counts in self.by_member.items()
            ],
            "trend": trend, "trendInterval": interval,
            "forecast": [{"month": month, **counts} for month, counts in sorted(self.forecast.items())],
            "reasons": {key: [{"name": label, "count": count} for label, count in counts.most_common()]
                        for key, counts in self.reasons.items() if key in available},
            "detail": details,
        }


def deal_owner(row):
    return ref(row.get("assignedTo")) or ref(row.get("createdBy"))


def reminder_owner(kind, row):
    owner = ref(row.get("followUpOwnerId"))
    if kind == "lead":
        return owner or next((uid for item in row.get("assignedTo") or [] if (uid := ref(item))), None) or ref(row.get("createdBy"))
    return owner or ref(row.get("assignTo")) or deal_owner(row)


async def lead_activity(company, leads, results):
    if not leads:
        return
    period = results.period
    # Legacy call timestamps can differ from ObjectId generation or completion.
    bounds = period.bounds
    call_types = {"$or": [{"action": "call_made"}, {"metadata.manual": True, "metadata.channel": "call"}]}
    query = {"companyId": company, "entityType": "lead", **call_types}
    if not period.all_time:
        date_filter = {"$or": [
            {"createdAt": {"$lt": bounds["$lt"] + timedelta(days=1), "$gte": bounds["$gte"] - timedelta(days=2)}},
            {"metadata.callCompletedAt": {"$exists": True}, "$expr": {"$let": {
                "vars": {"finishedAt": {"$convert": {"input": "$metadata.callCompletedAt", "to": "date",
                                                         "onError": None, "onNull": None}}},
                "in": {"$and": [{"$gte": ["$$finishedAt", bounds["$gte"]]},
                                {"$lt": ["$$finishedAt", bounds["$lt"]]}]},
            }}},
        ]}
        query = {"companyId": company, "entityType": "lead", "$and": [call_types, date_filter]}
    seen_sessions = set()
    async for row in collection(ActivityModel).find(query, {"entityId": 1, "userId": 1, "metadata": 1, "createdAt": 1, "action": 1}).sort([("createdAt", -1), ("_id", -1)]):
        lead = leads.get(ref(row.get("entityId")))
        at = activity_at(row)
        owner = ref(row.get("userId"))
        if not lead or not period.includes(at) or not results.accepts(owner):
            continue
        metadata = row.get("metadata") or {}
        session = ref(metadata.get("callSessionId"))
        if session:
            if session in seen_sessions:
                continue
            seen_sessions.add(session)
        outcome = str(metadata.get("connectStatus") or "").lower()
        try:
            duration = int(metadata.get("callDuration") or 0)
        except (TypeError, ValueError, OverflowError):
            duration = 0
        connected = duration > 0 or bool(outcome and outcome not in {"not_connected", "not_reached", "wrong_number"})
        results.add("calls", owner, at, "lead", lead, status=outcome or None)
        if connected:
            results.add("connectedCalls", owner, at, "lead", lead, status=outcome or "connected")


async def lead_losses(company, leads, results):
    outcomes = {}
    query = {"companyId": company, "entityType": "lead", "action": "updated",
             "createdAt": results.period.bounds, "$or": [
                 {"title": "disqualified lead"},
                 {"title": {"$in": ["update lead status", "update lead"]}, "metadata.status": {"$in": list(LOST)}},
             ]}
    async for row in collection(ActivityModel).find(query, {"entityId": 1, "userId": 1, "metadata": 1,
                                                             "createdAt": 1, "title": 1}).sort([("createdAt", -1), ("_id", -1)]):
        record_id = ref(row.get("entityId"))
        if record_id in leads:
            outcomes.setdefault(record_id, (utc(row.get("createdAt")), ref(row.get("userId")),
                                             (row.get("metadata") or {}).get("reason"), row["title"] == "disqualified lead"))
    for lead in leads.values():
        at = utc(lead.get("disqualifiedAt"))
        if results.period.includes(at) and (lead["_id"] not in outcomes or at > outcomes[lead["_id"]][0]):
            outcomes[lead["_id"]] = (at, ref(lead.get("disqualifiedBy")), lead.get("disqualifiedReason"), True)
    for record_id, (at, owner, reason, disqualified) in outcomes.items():
        lead = leads[record_id]
        results.add("lostLeads", owner or reminder_owner("lead", lead), at, "lead", lead,
                    reason=reason, status="Disqualified" if disqualified else "Lost")


async def follow_ups_and_demos(company, records, results):
    period = results.period
    bounds = period.bounds
    reminders = set()
    query = {"companyId": company, "entityType": {"$in": list(records.keys() & {"lead", "deal"})}, "$or": [
        {"dueAt": bounds}, {"completedAt": bounds},
    ]}
    async for row in collection(NextActionModel).find(query, {"entityType": 1, "entityId": 1, "ownerId": 1, "kind": 1,
                                                             "title": 1, "dueAt": 1, "completedAt": 1, "demoOutcome": 1}):
        kind = row["entityType"]
        record = records[kind].get(ref(row.get("entityId")))
        if not record:
            continue
        owner = ref(row.get("ownerId"))
        due, completed = utc(row.get("dueAt")), utc(row.get("completedAt"))
        label = row.get("title")
        if row["kind"] == "demo":
            outcome = row.get("demoOutcome")
            if period.includes(due) and outcome != "cancelled":
                results.add("demosScheduled", owner, due, kind, record, label=label, status=outcome)
            if period.includes(completed) and outcome == "conducted":
                results.add("demosConducted", owner, completed, kind, record, label=label, status=outcome)
            continue
        reminders.add((kind, record["_id"], owner, due))
        if period.includes(completed):
            results.add("followUpsCompleted", owner, completed, kind, record, label=label)
        elif completed is None and period.includes(due):
            add_open_follow_up(results, owner, due, kind, record, label)

    for kind, rows in records.items():
        for record in rows.values():
            due = utc(record.get("followUpAt"))
            if not period.includes(due):
                continue
            owner = reminder_owner(kind, record)
            if (kind, record["_id"], owner, due) not in reminders:
                add_open_follow_up(results, owner, due, kind, record, "Saved reminder")


def add_open_follow_up(results, owner, due, kind, record, label):
    overdue = due < results.period.now
    results.add("followUpsPending", owner, due, kind, record, label=label, status="overdue" if overdue else "pending")
    if overdue:
        results.add("overdueFollowUps", owner, due, kind, record, label=label, status="overdue")


async def captured_interactions(company, records, results):
    query = {"companyId": company, "entityType": {"$in": list(records.keys() & {"lead", "deal"})}, "createdAt": results.period.bounds,
             "action": "updated", "metadata.reportEvent": {"$in": ["proposal_shared", "challenge"]}}
    seen_proposals = set()
    async for row in collection(ActivityModel).find(query, {"entityType": 1, "entityId": 1, "userId": 1, "metadata": 1,
                                                             "createdAt": 1, "description": 1}).sort([("createdAt", 1), ("_id", 1)]):
        kind = row["entityType"]
        record = records[kind].get(ref(row.get("entityId")))
        owner = ref(row.get("userId"))
        if not record or not results.accepts(owner):
            continue
        meta = row["metadata"]
        at = utc(row["createdAt"])
        if meta["reportEvent"] == "challenge":
            results.add("challenges", owner, at, kind, record, reason=meta.get("category"), label=row.get("description"))
            continue
        key = (kind, record["_id"], (meta.get("document") or "").strip().casefold())
        if key not in seen_proposals:
            seen_proposals.add(key)
            results.add("proposalsShared", owner, at, kind, record, label=meta.get("document"), status=meta.get("channel"))


async def quotation_shares(company, quotes, results):
    if not quotes:
        return
    shares = {}
    for quote in quotes.values():
        at = utc(quote.get("firstSentAt"))
        owner = ref(quote.get("createdBy"))
        if results.period.includes(at) and results.accepts(owner):
            shares[quote["_id"]] = (at, owner, "Initial send")
    query = {"companyId": company, "eventType": {"$in": ["email_sent", "resend"]}, "createdAt": results.period.bounds}
    async for event in collection(QuotationHistoryModel).find(query, {"quotation": 1, "createdAt": 1, "performedBy": 1, "eventType": 1}).sort(
        [("createdAt", 1), ("_id", 1)]
    ):
        quote_id = ref(event.get("quotation"))
        owner = ref(event.get("performedBy"))
        if quote_id in quotes and quote_id not in shares and results.accepts(owner):
            status = "Resent" if event["eventType"] == "resend" else "Recorded send"
            shares[quote_id] = (utc(event["createdAt"]), owner, status)
    for quote_id, quote in quotes.items():
        at = utc(quote.get("sentAt"))
        # A legacy resend without a history entry has a timestamp but no reliable sender.
        if quote_id not in shares and results.period.includes(at) and results.include_unknown:
            shares[quote_id] = (at, None, "Recorded send")
    for quote_id, (at, owner, label) in shares.items():
        results.add("quotationsShared", owner, at, "quotation", quotes[quote_id], status=label)


async def deal_metrics(company, visible_deals, results, currency):
    if not visible_deals:
        return
    settings = await DealStageService().collection.find_one({"_id": company}, {"statuses": 1})
    stages = (settings or {}).get("statuses") or DEFAULT_STAGES
    probabilities = {item["key"]: resolve_stage_probability(item) for item in stages}
    final_stages = WON | LOST | {item["key"] for item in stages if item.get("type") == "final"}
    period = results.period
    for deal in visible_deals.values():
        if deal.get("dealStage") not in final_stages and deal.get("status") == "active":
            owner = deal_owner(deal)
            at = utc(deal.get("closeDate"))
            amount = deal.get("amount") or 0
            stage = deal.get("dealStage")
            results.add("openDeals", owner, at, "deal", deal, status=stage)
            results.add("openValue", owner, at, "deal", deal, amount=amount, currency=currency, status=stage)
            if at is None:
                results.add("undatedDeals", owner, at, "deal", deal, status=stage)
                continue
            if at.astimezone(period.zone).date() < period.now.astimezone(period.zone).date():
                results.add("pastCloseDate", owner, at, "deal", deal, status=stage)
            if period.includes(at):
                results.add("expectedClosures", owner, at, "deal", deal, status=stage)
                probability = forecast_probability(deal, probabilities)
                if probability is None:
                    results.add("unweightedDeals", owner, at, "deal", deal, status=stage)
                else:
                    results.add("weightedValue", owner, at, "deal", deal,
                                amount=weighted_value(amount, probability), currency=currency, status=stage)

    # Determine the first win company-wide. Only visible records and selected
    # owners can contribute to the response, even when earlier wins hide a repeat.
    identities = {}
    async for item in collection(DealModel).find(
        {"companyId": company}, {"organizationId": 1, "personId": 1, "dealStage": 1, "stageEnteredAt": 1, "closeDate": 1},
    ):
        identities[item["_id"]] = item
    first_wins, lost_period, recorded_losses = {}, {}, set()
    query = {"companyId": company, "entityType": "deal", "action": {"$in": ["closed_won", "closed_lost"]},
             "createdAt": period.bounds if period.all_time else {"$lt": period.bounds["$lt"]}}
    async for event in collection(ActivityModel).find(query, {"entityId": 1, "createdAt": 1, "metadata": 1, "action": 1}).sort(
        [("createdAt", 1), ("_id", 1)]
    ):
        record_id = ref(event.get("entityId"))
        if record_id not in identities:
            continue
        at = utc(event["createdAt"])
        meta = event.get("metadata") or {}
        if event["action"] == "closed_won":
            first_wins.setdefault(record_id, (at, meta))
        elif record_id in visible_deals:
            recorded_losses.add(record_id)
            if period.includes(at):
                lost_period[record_id] = (at, meta)

    for record_id, item in identities.items():
        at = utc(item.get("stageEnteredAt")) or utc(item.get("closeDate"))
        if at is None:
            continue
        stage = item.get("dealStage")
        if stage in WON and (period.all_time or at < period.bounds["$lt"]):
            first_wins.setdefault(record_id, (at, {"legacy": True}))
        if record_id in visible_deals and record_id not in recorded_losses and stage in LOST and period.includes(at):
            lost_period[record_id] = (at, {"legacy": True})

    def customer_key(record_id, meta):
        # New closure events retain the identity at close. Older events can use
        # existing CRM links. Keep organization and person namespaces distinct.
        item = meta if "organizationId" in meta else identities[record_id]
        org, person = ref(item.get("organizationId")), ref(item.get("personId"))
        return ("organization", org) if org else ("person", person) if person else None

    first_customer_wins = {}
    for record_id, (at, meta) in sorted(first_wins.items(), key=lambda item: (item[1][0], item[0])):
        key = customer_key(record_id, meta)
        if key:
            first_customer_wins.setdefault(key, record_id)
        deal = visible_deals.get(record_id)
        if not deal or not period.includes(at):
            continue
        owner = ref(meta.get("ownerId")) or deal_owner(deal)
        status = "Legacy close date" if meta.get("legacy") else "Closed Won"
        results.add("wonDeals", owner, at, "deal", deal, status=status)
        if isinstance(meta.get("amount"), (int, float)) and meta.get("currency"):
            results.add("bookedRevenue", owner, at, "deal", deal, amount=meta["amount"], currency=meta["currency"])
        else:
            results.add("unvaluedWins", owner, at, "deal", deal, status=status)
            if isinstance(deal.get("amount"), (int, float)):
                results.add("legacyWonValue", owner, at, "deal", deal, amount=deal["amount"],
                            currency=currency, status="Current value on the historical won deal")
        if not key:
            results.add("unlinkedWins", owner, at, "deal", deal)
        elif first_customer_wins[key] == record_id:
            results.add("newCustomers", owner, at, "deal", deal)

    for record_id, (at, meta) in lost_period.items():
        deal = visible_deals[record_id]
        results.add("lostDeals", ref(meta.get("ownerId")) or deal_owner(deal), at, "deal", deal,
                    reason=meta.get("reason") or deal.get("closedLostReason"),
                    status="Legacy close date" if meta.get("legacy") else "Closed Lost")


async def crm_report(user, access, timezone_name, currency, start, end, department, member, detail, detail_page, campaign, unassigned_owner):
    company = ref(current_company.get())
    if company is None:
        raise AppException(403, "Select a company to view CRM Reports")
    zone = resolve_timezone(timezone_name)
    now = datetime.now(timezone.utc)
    today = now.astimezone(zone).date()
    if (start is None) != (end is None):
        raise AppException(422, "Select both dates or use All time")
    if start is not None and end is not None and (
        end < start or (end - start).days > 365 or start.year < 1970 or end.year > 9998
    ):
        raise AppException(422, "Select a date range of up to 366 days")
    period = ReportPeriod(start, end, zone, now)
    admin, manages_team, visible, names, selected, include_unknown, departments, members = await report_roster(
        company, user, department, member,
    )
    if unassigned_owner:
        if not include_unknown or member or department not in (None, "unassigned") or not detail:
            raise AppException(422, "Select an available report owner")
        selected = set()
    base = {
        "departments": departments, "memberOptions": members, "start": start, "end": end,
        "today": today, "timezone": str(zone), "currency": currency,
        "campaignAvailable": access["lead"] and access["user"],
    }
    if campaign:
        if not base["campaignAvailable"]:
            raise AppException(403, "Campaign activity requires lead and user read access")
        return {**base, **await AgentService().get_breakdown(user, selected_users=selected, company_id=company)}
    available = set()
    if access["lead"]:
        available.update(LEAD_METRICS)
    if access["deal"]:
        available.update(DEAL_METRICS)
    if access["lead"] or access["deal"]:
        available.update(ACTION_METRICS | INTERACTION_METRICS)
    if access["quote"]:
        available.update({"followUpsPending", "overdueFollowUps", "quotationsShared"})
    if access["invoice"] or access["enquiry"]:
        available.update({"followUpsPending", "overdueFollowUps"})
    if detail and detail not in available:
        raise AppException(403, "This metric is unavailable with your CRM permissions")
    results = ReportResults(period, names, selected, include_unknown, detail, detail_page)
    tenant = {"companyId": company}
    creator_scope = {} if admin else ref_filter("createdBy", visible)
    records = {}
    if access["lead"]:
        lead_query = live_lead_filter(tenant)
        if not admin:
            # Lead detail grants managers read access; reporting restricts
            # their records and attributed actors to their permitted teams.
            lead_query.update({"$or": [
                ref_filter("assignedTo", visible),
                *([ref_filter("createdBy", visible)] if manages_team else []),
            ]})
            if not manages_team:
                lead_query["isAssigned"] = True
        leads = {row["_id"]: row async for row in collection(LeadsModel).find(
            lead_query, {"fullName": 1, "lead_id": 1, "createdAt": 1, "createdBy": 1, "leadSource": 1,
                         "assignedTo": 1, "followUpAt": 1, "followUpOwnerId": 1,
                         "disqualifiedAt": 1, "disqualifiedBy": 1, "disqualifiedReason": 1, "status": 1},
        )}
        records["lead"] = leads
        for lead in leads.values():
            created = utc(lead.get("createdAt"))
            author = ref(lead.get("createdBy"))
            if period.includes(created):
                source = lead.get("leadSource")
                metric = "importedLeads" if source == "bulk_imported" else "newLeads"
                results.add(metric, author, created, "lead", lead, status=source)
        await lead_activity(company, leads, results)
        await lead_losses(company, leads, results)
    if access["deal"]:
        deals = {row["_id"]: row async for row in collection(DealModel).find(
            live_deal_filter({**tenant, **creator_scope}), {
                "dealName": 1, "createdBy": 1, "assignedTo": 1, "status": 1, "dealStage": 1,
                "amount": 1, "closeDate": 1, "forecastProbability": 1, "dealProbability": 1,
                "followUpAt": 1, "followUpOwnerId": 1, "closedLostReason": 1,
            },
        )}
        records["deal"] = deals
        await deal_metrics(company, deals, results, currency)
    if access["quote"]:
        quotes = {row["_id"]: row async for row in collection(QuotationModel).find(
            {**tenant, **creator_scope, "deletedAt": None, "quotationStatus": {"$nin": ["delete", "deleted"]}},
            {"title": 1, "createdBy": 1, "firstSentAt": 1, "sentAt": 1, "followUpAt": 1, "followUpOwnerId": 1},
        )}
        await quotation_shares(company, quotes, results)
        records["quotation"] = quotes
    for kind, model in (("invoice", InvoiceModel), ("enquiry", EnquiryModel)):
        if not access[kind]:
            continue
        # Enquiry detail grants global reads only to super admins; keep the
        # report consistent with what a drill-down can actually open.
        scope = creator_scope
        if kind == "enquiry" and not validate_admin(user["userRole"]) and not manages_team:
            scope = ref_filter("createdBy", {ObjectId(user["_id"])})
        match = {**tenant, **scope, "deletedAt": None, "status": {"$nin": ["delete", "deleted"]},
                 "followUpAt": period.bounds}
        records[kind] = {row["_id"]: row async for row in collection(model).find(
            match, {LABEL_FIELDS[kind]: 1, "createdBy": 1, "assignTo": 1, "followUpAt": 1, "followUpOwnerId": 1},
        )}
    await follow_ups_and_demos(company, records, results)
    await captured_interactions(company, records, results)
    return {**base, **results.output(available)}
