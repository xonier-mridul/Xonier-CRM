from collections import Counter, defaultdict
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta, timezone, tzinfo

from bson import DBRef, ObjectId

from app.core.tenant import current_company
from app.db.models.activity_model import ActivityModel
from app.db.models.calender_event_model import CalenderEventModel
from app.db.models.call_session_model import CallSessionModel
from app.db.models.campaign_lead_model import CampaignLeadModel
from app.db.models.deal_model import DealModel
from app.db.models.enquiry_management_model import EnquiryModel
from app.db.models.invoice_model import InvoiceModel
from app.db.models.lead_model import LeadsModel
from app.db.models.next_action_model import NextActionModel
from app.db.models.quotation_history_model import QuotationHistoryModel
from app.db.models.quotation_model import QuotationModel
from app.db.models.team_category_model import TeamCategoryModel, infer_department_type
from app.db.models.team_model import TeamModel
from app.db.models.user_model import UserModel
from app.services.agent_service import AgentService
from app.services.deal_stage_service import DEFAULT_STAGES, DealStageService, resolve_stage_probability
from app.services.lead_status_service import DEFAULT_STATUSES as DEFAULT_LEAD_STAGES, LeadStatusService
from app.services.revenue_forecast_service import forecast_probability, weighted_value
from app.utils.custom_exception import AppException
from app.utils.lead_assignment_access import can_assign_leads, is_active_role
from app.utils.record_visibility import live_deal_filter, live_lead_filter
from app.utils.timezone_utils import resolve_timezone
from app.utils.validate_admin import validate_admin, validate_admin_company_admin


LEAD_METRICS = {"leadsAssigned", "calls", "connectedCalls", "talkTimeSeconds", "newLeads", "importedLeads", "lostLeads"}
ACTION_METRICS = {"meetingsScheduled", "followUpsCompleted", "followUpsPending", "overdueFollowUps"}
INTERACTION_METRICS = {"demosScheduled", "demosConducted", "proposalsShared", "challenges"}
DEAL_METRICS = {
    "wonDeals", "bookedRevenue", "legacyWonValue", "unvaluedWins", "newCustomers", "unlinkedWins", "lostDeals",
    "openDeals", "openValue", "expectedClosures", "weightedValue", "unweightedDeals",
    "undatedDeals", "pastCloseDate",
}
METRICS = LEAD_METRICS | ACTION_METRICS | INTERACTION_METRICS | DEAL_METRICS | {"quotationsShared"}
MONEY_METRICS = {"bookedRevenue", "legacyWonValue", "openValue", "weightedValue"}
SNAPSHOT_METRICS = {
    "openDeals", "openValue", "undatedDeals", "pastCloseDate",
    "expectedClosures", "weightedValue", "unweightedDeals",
    "followUpsPending", "overdueFollowUps",
}
FLOW_METRICS = METRICS - SNAPSHOT_METRICS
TIMELINE_METRICS = {
    "calls", "newLeads", "meetingsScheduled", "followUpsCompleted",
    "demosScheduled", "demosConducted", "proposalsShared", "quotationsShared",
    "wonDeals", "lostDeals", "lostLeads", "challenges",
}
WON = {"won", "closed_won"}
LOST = {"lost", "closed_lost"}
LABEL_FIELDS = {"lead": "fullName", "deal": "dealName", "quotation": "title",
                "invoice": "invoiceId", "enquiry": "fullName", "calendar": "title"}

ENGAGEMENT_STATUSES = (
    ("not_reached", "Not reached"),
    ("not_connected", "Not connected"),
    ("connected", "Connected"),
    ("interested", "Interested"),
    ("follow_up", "Follow-up"),
    ("call_back", "Call back"),
    ("meeting_scheduled", "Meeting scheduled"),
    ("meeting_completed", "Meeting completed"),
    ("not_interested", "Not interested"),
    ("wrong_number", "Wrong number"),
)
ENGAGEMENT_LABELS = dict(ENGAGEMENT_STATUSES)
COMMERCIAL_ARCHETYPES = {"sales", "marketing", "support", "other"}

ARCHETYPE_ALLOWED_METRICS = {
    "all_commercial": METRICS,
    "sales": METRICS,
    "other": METRICS,
    "marketing": LEAD_METRICS | ACTION_METRICS | {"demosScheduled", "demosConducted", "challenges"},
    "support": ACTION_METRICS | {"calls", "connectedCalls", "talkTimeSeconds", "challenges", "quotationsShared"},
    "hr": {"calls", "connectedCalls", "talkTimeSeconds", "meetingsScheduled", "followUpsCompleted", "followUpsPending", "overdueFollowUps"},
}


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


async def _roster_bundle(company_id, user, department, member):
    user_id = ObjectId(user["_id"])
    admin = validate_admin_company_admin(user["userRole"])
    teams = await collection(TeamModel).find(
        {"companyId": company_id, "isActive": {"$ne": False}},
        {"name": 1, "category": 1, "manager": 1, "members": 1},
    ).to_list(length=None)
    categories = await collection(TeamCategoryModel).find(
        {"companyId": company_id, "isActive": {"$ne": False}}, {"name": 1, "departmentType": 1},
    ).sort("name", 1).to_list(length=None)
    by_department = {row["_id"]: set() for row in categories}
    cat_types = {
        row["_id"]: infer_department_type(row.get("name"), row.get("departmentType"))
        for row in categories
    }
    cat_names = {row["_id"]: row["name"] for row in categories}
    visible = {user_id}
    manages_team = False
    team_options = []
    for team in teams:
        managers = {ref(item) for item in team.get("manager") or []} - {None}
        members = {ref(item) for item in team.get("members") or []} - {None}
        if user_id in managers:
            visible.update(members)
            manages_team = True
        category = ref(team.get("category"))
        if category in by_department:
            by_department[category].update(managers | members)
            if team.get("_id"):
                team_options.append({
                    "id": str(team["_id"]),
                    "name": team.get("name") or "Team",
                    "departmentId": str(category),
                })
    user_query = {"companyId": company_id, "deletedAt": None, "status": {"$nin": ["delete", "deleted"]}}
    if not admin:
        user_query["_id"] = {"$in": list(visible)}
    users = await collection(UserModel).find(user_query, {"firstName": 1, "lastName": 1, "department": 1}).sort(
        [("firstName", 1), ("lastName", 1), ("_id", 1)]
    ).to_list(length=None)
    names = {
        row["_id"]: " ".join(filter(None, (row.get("firstName"), row.get("lastName")))) or "Team member"
        for row in users
    }
    # Direct UserModel.department link ensures newly created users immediately belong to their department
    # even before being added to a sub-team.
    for row in users:
        direct_dept = ref(row.get("department"))
        if direct_dept and direct_dept in by_department:
            by_department[direct_dept].add(row["_id"])
    visible &= names.keys()
    permitted = set(names)
    assigned = set().union(*by_department.values()) if by_department else set()
    commercial_users = set().union(
        *(by_department[cid] for cid, dtype in cat_types.items() if dtype in COMMERCIAL_ARCHETYPES)
    ) if cat_types else set()
    non_commercial_users = set().union(
        *(by_department[cid] for cid, dtype in cat_types.items() if dtype in {"development", "hr"})
    ) if cat_types else set()
    excluded_from_default = non_commercial_users - commercial_users

    # Exclude development teams from CRM Reports; keep commercial & HR options distinct.
    options = [
        {"id": str(row["_id"]), "name": row["name"]}
        for row in categories
        if cat_types[row["_id"]] != "development" and (admin or by_department[row["_id"]] & permitted)
    ]
    department_types = {
        str(row["_id"]): cat_types[row["_id"]]
        for row in categories
        if cat_types[row["_id"]] != "development" and (admin or by_department[row["_id"]] & permitted)
    }
    # Unowned records and records whose owner is unavailable are company-admin only.
    if admin or permitted - assigned:
        options.append({"id": "unassigned", "name": "Unassigned"})
        department_types["unassigned"] = "other"

    selected = permitted - excluded_from_default
    if department:
        if department not in {item["id"] for item in options}:
            raise AppException(422, "Select an available department")
        selected = permitted - assigned if department == "unassigned" else permitted & by_department[ObjectId(department)]
    member_options = [{"id": str(uid), "name": name} for uid, name in names.items() if uid in selected]
    if member:
        if member not in {item["id"] for item in member_options}:
            raise AppException(422, "Select an available team member")
        selected = {ObjectId(member)}

    member_departments = defaultdict(list)
    for row in categories:
        cid = row["_id"]
        dtype = cat_types[cid]
        if dtype == "development":
            continue
        for uid in by_department[cid] & permitted:
            member_departments[str(uid)].append({
                "id": str(cid),
                "name": cat_names[cid],
                "departmentType": dtype,
            })

    if department and department != "unassigned":
        active_archetype = cat_types[ObjectId(department)]
    elif department == "unassigned":
        active_archetype = "other"
    elif member:
        m_types = {item["departmentType"] for item in member_departments.get(member, [])}
        if "sales" in m_types:
            active_archetype = "sales"
        elif len(m_types) == 1:
            active_archetype = next(iter(m_types))
        else:
            active_archetype = "all_commercial"
    else:
        active_archetype = "all_commercial"

    include_unknown = admin and not member and department in (None, "unassigned")
    unassigned_members = [
        {"id": str(uid), "name": names[uid]}
        for uid in names
        if uid in (permitted - assigned)
    ]
    dept_member_sets = {
        str(row["_id"]): {str(uid) for uid in (by_department[row["_id"]] & permitted)}
        for row in categories
        if cat_types[row["_id"]] != "development" and (admin or by_department[row["_id"]] & permitted)
    }
    if unassigned_members:
        dept_member_sets["unassigned"] = {item["id"] for item in unassigned_members}
    meta = {
        "departmentTypes": department_types,
        "memberDepartments": dict(member_departments),
        "activeArchetype": active_archetype,
        "unassignedMembers": unassigned_members if admin else [],
        "teamOptions": team_options if admin else [],
        "deptMemberSets": dept_member_sets,
        "excludedNonCommercialCount": len(excluded_from_default & permitted),
    }
    return (admin, manages_team, visible, names, selected, include_unknown, options, member_options), meta


async def report_roster(company_id, user, department, member):
    roster, _ = await _roster_bundle(company_id, user, department, member)
    return roster


class ReportResults:
    def __init__(
        self, period, names, selected, include_unknown, detail, detail_page,
        *, engagement_filter=None, stage_filter=None, member_departments=None,
    ):
        self.period = period
        self.names = names
        self.selected = selected
        self.include_unknown = include_unknown
        self.detail = detail
        self.detail_page = detail_page
        self.engagement_filter = (engagement_filter or "").strip().lower() or None
        self.stage_filter = (stage_filter or "").strip().lower() or None
        self.member_departments = member_departments or {}
        self.totals = Counter()
        self.by_member = {str(uid): Counter() for uid in names if uid in selected}
        self.money = defaultdict(Counter)
        self.member_money = defaultdict(lambda: defaultdict(Counter))
        self.trends = defaultdict(Counter)
        self.forecast = defaultdict(Counter)
        self.reasons = {"lostLeads": Counter(), "lostDeals": Counter(), "challenges": Counter()}
        self.member_reasons = defaultdict(
            lambda: {"lostLeads": Counter(), "lostDeals": Counter(), "challenges": Counter()}
        )
        self.engagement_totals = Counter()
        self.member_engagement = defaultdict(Counter)
        self.stage_totals = Counter()
        self.member_stages = defaultdict(Counter)
        self.stage_defs = list(DEFAULT_LEAD_STAGES)
        self.member_recent = defaultdict(list)
        self.call_quality_totals = Counter()
        self.member_call_quality = defaultdict(Counter)
        self.longest_call_total = 0
        self.member_longest_call = defaultdict(int)
        self.details = []

    def accepts(self, owner):
        return owner in self.selected or (self.include_unknown and owner not in self.names)

    def add_lead_assignment(self, owner, at, lead, *, engagement: str, stage: str, stage_label: str | None = None):
        if not self.accepts(owner):
            return
        member = str(owner) if owner in self.names else "unassigned"
        member_counts = self.by_member.setdefault(member, Counter())
        self.totals["leadsAssigned"] += 1
        member_counts["leadsAssigned"] += 1
        self.engagement_totals[engagement] += 1
        self.member_engagement[member][engagement] += 1
        self.stage_totals[stage] += 1
        self.member_stages[member][stage] += 1
        if self.detail == "leadsAssigned":
            if self.engagement_filter and engagement != self.engagement_filter:
                return
            if self.stage_filter and stage != self.stage_filter:
                return
            self.details.append({
                "id": str(lead["_id"]),
                "kind": "lead",
                "title": lead.get("fullName") or lead.get("lead_id") or "Lead",
                "member": self.names.get(owner, "Unassigned"),
                "at": at.astimezone(self.period.zone).isoformat() if at else None,
                "amount": None,
                "reason": None,
                "label": f"Stage: {stage_label or stage.replace('_', ' ').title()}",
                "status": engagement,
                "currency": None,
            })

    def add(
        self, metric, owner, at, kind, record, *,
        amount=1, reason=None, label=None, status=None, currency=None,
        duration_sec=None, follow_up_at=None, connected=None,
    ):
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
        if metric == "calls":
            dur = max(0, int(duration_sec or 0))
            if dur > 0:
                self.call_quality_totals["verifiedTalkCalls"] += 1
                self.member_call_quality[member]["verifiedTalkCalls"] += 1
                if dur < 30:
                    self.call_quality_totals["shortCalls"] += 1
                    self.member_call_quality[member]["shortCalls"] += 1
                if dur >= 120:
                    self.call_quality_totals["meaningfulCalls"] += 1
                    self.member_call_quality[member]["meaningfulCalls"] += 1
                if dur > self.longest_call_total:
                    self.longest_call_total = dur
                if dur > self.member_longest_call[member]:
                    self.member_longest_call[member] = dur
            else:
                self.call_quality_totals["zeroDurationCalls"] += 1
                self.member_call_quality[member]["zeroDurationCalls"] += 1
        if metric in ("calls", "talkTimeSeconds", "newLeads", "wonDeals") and at:
            local = at.astimezone(self.period.zone).date()
            bucket = local
            if self.period.trend_interval == "month":
                bucket = local.replace(day=1)
            elif self.period.trend_interval == "week":
                bucket = local - timedelta(days=local.weekday())
            self.trends[bucket.isoformat()][metric] += amount if metric == "talkTimeSeconds" else 1
        if metric in ("expectedClosures", "weightedValue") and at:
            self.forecast[at.astimezone(self.period.zone).strftime("%Y-%m")][metric] += amount
        if metric in self.reasons:
            reason_label = reason or "Reason not recorded"
            self.reasons[metric][reason_label] += 1
            self.member_reasons[member][metric][reason_label] += 1
        follow_up_iso = follow_up_at.astimezone(self.period.zone).isoformat() if follow_up_at else None
        if metric in TIMELINE_METRICS and at and record and record.get("_id"):
            self.member_recent[member].append((
                at,
                {
                    "id": str(record["_id"]),
                    "kind": kind,
                    "metric": metric,
                    "title": record.get(LABEL_FIELDS[kind]) or record.get("lead_id") or kind.title(),
                    "at": at.astimezone(self.period.zone).isoformat(),
                    "label": label,
                    "status": status,
                    "reason": reason,
                    "durationSec": duration_sec,
                    "followUpAt": follow_up_iso,
                    "connected": connected,
                },
            ))
        if metric == self.detail:
            self.details.append({
                "id": str(record["_id"]), "kind": kind,
                "title": record.get(LABEL_FIELDS[kind]) or record.get("lead_id") or kind.title(),
                "member": self.names.get(owner, "Unassigned"),
                "at": at.astimezone(self.period.zone).isoformat() if at else None,
                "amount": amount if metric in MONEY_METRICS else None,
                "reason": reason, "label": label, "status": status, "currency": currency,
                "durationSec": duration_sec,
                "followUpAt": follow_up_iso,
                "connected": connected,
            })

    def _build_engagement_list(self, counter: Counter):
        known_keys = {key for key, _ in ENGAGEMENT_STATUSES}
        rows = [
            {"key": key, "name": label, "count": counter[key]}
            for key, label in ENGAGEMENT_STATUSES
        ]
        for extra_key in sorted(set(counter.keys()) - known_keys):
            if counter[extra_key] > 0:
                rows.append({
                    "key": extra_key,
                    "name": extra_key.replace("_", " ").capitalize(),
                    "count": counter[extra_key],
                })
        return rows

    def _build_stage_list(self, counter: Counter):
        known_keys = {item["key"] for item in self.stage_defs}
        rows = [
            {
                "key": item["key"],
                "name": item["name"],
                "color": item.get("color"),
                "count": counter[item["key"]],
            }
            for item in self.stage_defs
        ]
        for extra_key in sorted(set(counter.keys()) - known_keys):
            if counter[extra_key] > 0:
                rows.append({
                    "key": extra_key,
                    "name": extra_key.replace("_", " ").title(),
                    "color": None,
                    "count": counter[extra_key],
                })
        return rows

    def output(self, available):
        details = None
        if self.detail:
            self.details.sort(key=lambda row: (utc(row["at"]) or datetime.min.replace(tzinfo=timezone.utc), row["id"]), reverse=True)
            offset = (self.detail_page - 1) * 25
            details = {"rows": self.details[offset:offset + 25], "total": len(self.details), "page": self.detail_page}
        interval = self.period.trend_interval
        def trend_row(key):
            return {"date": key, **{metric: self.trends[key][metric]
                    for metric in ("calls", "talkTimeSeconds", "newLeads", "wonDeals") if metric in available}}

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
        include_lead_breakdowns = "leadsAssigned" in available
        return {
            "totals": {key: self.money[key] if key in MONEY_METRICS else self.totals[key] for key in sorted(available)},
            "engagement": self._build_engagement_list(self.engagement_totals) if include_lead_breakdowns else [],
            "stages": self._build_stage_list(self.stage_totals) if include_lead_breakdowns else [],
            "members": [
                {
                    "id": uid,
                    "name": self.names.get(ref(uid), "Unassigned"),
                    "departments": self.member_departments.get(uid, []),
                    "metrics": {key: self.member_money[uid][key] if key in MONEY_METRICS else counts[key] for key in sorted(available)},
                    "engagement": self._build_engagement_list(self.member_engagement[uid]) if include_lead_breakdowns else [],
                    "stages": self._build_stage_list(self.member_stages[uid]) if include_lead_breakdowns else [],
                    "reasons": {
                        key: [{"name": label, "count": count} for label, count in r_counts.most_common(6)]
                        for key, r_counts in self.member_reasons[uid].items() if key in available and r_counts
                    },
                    "recentActivity": [
                        item for _, item in sorted(
                            (pair for pair in self.member_recent[uid] if pair[1]["metric"] in available),
                            key=lambda pair: (pair[0], pair[1]["id"]),
                            reverse=True,
                        )[:12]
                    ],
                }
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
    seen_call_buckets = set()
    async for row in collection(ActivityModel).find(query, {"entityId": 1, "userId": 1, "metadata": 1, "createdAt": 1, "action": 1}).sort([("createdAt", -1), ("_id", -1)]):
        lead_oid = ref(row.get("entityId"))
        lead = leads.get(lead_oid)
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
        if at and owner and lead_oid:
            seen_call_buckets.add((lead_oid, owner, int(at.timestamp() // 90)))
        outcome = str(metadata.get("connectStatus") or "").lower()
        try:
            duration = max(0, int(metadata.get("callDuration") or 0))
        except (TypeError, ValueError, OverflowError):
            duration = 0
        connected = duration > 0 or bool(outcome and outcome not in {"not_connected", "not_reached", "wrong_number"})
        call_follow_up = utc(metadata.get("followUpAt")) or utc(lead.get("followUpAt"))
        call_feedback = (metadata.get("feedback") or "").strip() or None
        results.add(
            "calls", owner, at, "lead", lead,
            label=call_feedback, status=outcome or None,
            duration_sec=duration, follow_up_at=call_follow_up, connected=connected,
        )
        if connected:
            results.add(
                "connectedCalls", owner, at, "lead", lead,
                label=call_feedback, status=outcome or "connected",
                duration_sec=duration, follow_up_at=call_follow_up, connected=True,
            )
        if duration > 0:
            results.add(
                "talkTimeSeconds", owner, at, "lead", lead,
                amount=duration, label=call_feedback, status=outcome or "connected",
                duration_sec=duration, follow_up_at=call_follow_up, connected=True,
            )

    # Also aggregate click-to-call sessions stored in CallSessionModel so calls
    # completed via web->mobile dialer are never dropped when no ActivityModel
    # call_made row was written separately.
    cs_query = {
        "companyId": company,
        "$or": [
            {"status": {"$in": ["ended", "dialing"]}},
            {"disposition": {"$ne": None}},
        ],
    }
    if not period.all_time:
        cs_date = {"$or": [
            {"endedAt": bounds},
            {"dialedAt": bounds},
            {"requestedAt": bounds},
        ]}
        cs_query = {"companyId": company, "$and": [
            {"$or": [{"status": {"$in": ["ended", "dialing"]}}, {"disposition": {"$ne": None}}]},
            cs_date,
        ]}
    async for cs in collection(CallSessionModel).find(
        cs_query,
        {"agentId": 1, "leadId": 1, "status": 1, "durationSec": 1, "disposition": 1, "endedAt": 1, "dialedAt": 1, "requestedAt": 1},
    ):
        if cs["_id"] in seen_sessions:
            continue
        lead_oid = ref(cs.get("leadId"))
        lead = leads.get(lead_oid)
        owner = ref(cs.get("agentId"))
        at = utc(cs.get("endedAt")) or utc(cs.get("dialedAt")) or utc(cs.get("requestedAt"))
        if not lead or not period.includes(at) or not results.accepts(owner):
            continue
        if at and owner and lead_oid:
            bucket = int(at.timestamp() // 90)
            if (lead_oid, owner, bucket) in seen_call_buckets or (lead_oid, owner, bucket - 1) in seen_call_buckets or (lead_oid, owner, bucket + 1) in seen_call_buckets:
                continue
            seen_call_buckets.add((lead_oid, owner, bucket))
        disposition = str(cs.get("disposition") or "").lower()
        try:
            duration = max(0, int(cs.get("durationSec") or 0))
        except (TypeError, ValueError, OverflowError):
            duration = 0
        connected = duration > 0 or disposition == "connected"
        cs_follow_up = utc(lead.get("followUpAt"))
        results.add(
            "calls", owner, at, "lead", lead,
            status=disposition or cs.get("status"),
            duration_sec=duration, follow_up_at=cs_follow_up, connected=connected,
        )
        if connected:
            results.add(
                "connectedCalls", owner, at, "lead", lead,
                status=disposition or "connected",
                duration_sec=duration, follow_up_at=cs_follow_up, connected=True,
            )
        if duration > 0:
            results.add(
                "talkTimeSeconds", owner, at, "lead", lead,
                amount=duration, status=disposition or "connected",
                duration_sec=duration, follow_up_at=cs_follow_up, connected=True,
            )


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


async def lead_assignments_and_engagement(company, leads, results):
    if not leads:
        return
    try:
        stage_doc = await LeadStatusService().collection.find_one({"_id": company}, {"statuses": 1})
        if stage_doc and stage_doc.get("statuses"):
            results.stage_defs = sorted(
                stage_doc["statuses"],
                key=lambda item: (item.get("type") == "final", item.get("order", 0), item.get("key", "")),
            )
    except Exception:
        results.stage_defs = list(DEFAULT_LEAD_STAGES)

    stage_labels = {item["key"]: item["name"] for item in results.stage_defs}
    assignments: dict[tuple[ObjectId, ObjectId], datetime] = {}

    for lead_id, lead in leads.items():
        fallback_at = utc(lead.get("assignedAt")) or utc(lead.get("createdAt")) or lead_id.generation_time
        for item in lead.get("assignedTo") or []:
            uid = ref(item)
            if uid:
                assignments[(lead_id, uid)] = fallback_at

    cl_query = {"companyId": company, "deletedAt": None, "assignedTo": {"$ne": None}}
    async for cl in collection(CampaignLeadModel).find(
        cl_query, {"leadId": 1, "assignedTo": 1, "assignedAt": 1, "claimedAt": 1, "createdAt": 1},
    ):
        lead_id = ref(cl.get("leadId"))
        uid = ref(cl.get("assignedTo"))
        if not lead_id or lead_id not in leads or not uid:
            continue
        at = utc(cl.get("assignedAt")) or utc(cl.get("claimedAt")) or utc(cl.get("createdAt")) or lead_id.generation_time
        existing = assignments.get((lead_id, uid))
        if existing is None or (at and at < existing):
            assignments[(lead_id, uid)] = at

    for (lead_id, uid), at in assignments.items():
        if not results.period.includes(at) or not results.accepts(uid):
            continue
        lead = leads[lead_id]
        engagement = str(lead.get("connectStatus") or "not_reached").strip().lower() or "not_reached"
        stage = str(lead.get("status") or "new").strip().lower() or "new"
        results.add_lead_assignment(
            uid, at, lead, engagement=engagement, stage=stage, stage_label=stage_labels.get(stage),
        )


async def follow_ups_and_demos(company, records, results):
    period = results.period
    bounds = period.bounds
    reminders = set()
    seen_meetings = set()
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
        if row["kind"] == "meeting" and period.includes(due):
            seen_meetings.add((kind, record["_id"], owner))
            results.add("meetingsScheduled", owner, due, kind, record, label=label,
                        status="completed" if completed else "scheduled")
        reminders.add((kind, record["_id"], owner, due))
        if period.includes(completed):
            results.add("followUpsCompleted", owner, completed, kind, record, label=label)
        elif completed is None and period.includes(due):
            add_open_follow_up(results, owner, due, kind, record, label)

    seen_meeting_event_ids = set()
    for lead in (records.get("lead") or {}).values():
        connect_state = str(lead.get("connectStatus") or "").strip().lower()
        event_oid = ref(lead.get("meetingEventId"))
        if lead.get("meetingScheduled") == "yes" or connect_state in {"meeting_scheduled", "meeting_completed"}:
            m_at = utc(lead.get("meetingStart")) or utc(lead.get("updatedAt")) or utc(lead.get("createdAt"))
            m_owner = reminder_owner("lead", lead)
            if period.includes(m_at) and ("lead", lead["_id"], m_owner) not in seen_meetings:
                seen_meetings.add(("lead", lead["_id"], m_owner))
                if event_oid:
                    seen_meeting_event_ids.add(event_oid)
                results.add(
                    "meetingsScheduled",
                    m_owner,
                    m_at,
                    "lead",
                    lead,
                    label=lead.get("meetingTitle") or "Scheduled meeting",
                    status=connect_state or "meeting_scheduled",
                )

    # Unify Calendar meetings and CRM-linked reminders so meetings booked directly
    # on the Calendar page also count toward member activity without double-counting.
    cal_query = {"companyId": company, "eventType": {"$in": ["meeting", "reminder"]}, "start": bounds}
    async for ev in collection(CalenderEventModel).find(
        cal_query,
        {"title": 1, "eventType": 1, "start": 1, "end": 1, "createdBy": 1, "entityType": 1, "entityId": 1},
    ):
        ev_type = ev.get("eventType")
        if ev_type not in ("meeting", "reminder"):
            continue
        ev_id = ev.get("_id")
        if not ev_id or ev_id in seen_meeting_event_ids:
            continue
        start_at = utc(ev.get("start"))
        owner = ref(ev.get("createdBy"))
        if not period.includes(start_at) or not results.accepts(owner):
            continue
        e_kind = str(ev.get("entityType") or "").lower()
        e_oid = ref(ev.get("entityId"))
        linked_record = (records.get(e_kind) or {}).get(e_oid) if e_kind and e_oid else None
        if ev_type == "meeting":
            if linked_record and (e_kind, linked_record["_id"], owner) in seen_meetings:
                continue
            if linked_record:
                seen_meetings.add((e_kind, linked_record["_id"], owner))
                results.add(
                    "meetingsScheduled",
                    owner,
                    start_at,
                    e_kind,
                    linked_record,
                    label=ev.get("title") or "Calendar meeting",
                    status="completed" if (utc(ev.get("end")) or start_at) < period.now else "scheduled",
                )
            else:
                results.add(
                    "meetingsScheduled",
                    owner,
                    start_at,
                    "calendar",
                    ev,
                    label=ev.get("title") or "Calendar meeting",
                    status="completed" if (utc(ev.get("end")) or start_at) < period.now else "scheduled",
                )
        elif ev_type == "reminder" and linked_record:
            if (e_kind, linked_record["_id"], owner, start_at) not in reminders:
                reminders.add((e_kind, linked_record["_id"], owner, start_at))
                add_open_follow_up(results, owner, start_at, e_kind, linked_record, ev.get("title") or "Calendar reminder")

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
        elif isinstance(deal.get("amount"), (int, float)) and deal["amount"] > 0:
            results.add("legacyWonValue", owner, at, "deal", deal, amount=deal["amount"],
                        currency=currency, status="Current value on the historical won deal")
            results.add("bookedRevenue", owner, at, "deal", deal, amount=deal["amount"],
                        currency=currency, status="Fallback from won deal value")
        else:
            results.add("unvaluedWins", owner, at, "deal", deal, status=status)
        if not key:
            results.add("unlinkedWins", owner, at, "deal", deal)
        elif first_customer_wins[key] == record_id:
            results.add("newCustomers", owner, at, "deal", deal)

    for record_id, (at, meta) in lost_period.items():
        deal = visible_deals[record_id]
        results.add("lostDeals", ref(meta.get("ownerId")) or deal_owner(deal), at, "deal", deal,
                    reason=meta.get("reason") or deal.get("closedLostReason"),
                    status="Legacy close date" if meta.get("legacy") else "Closed Lost")


async def _run_period_aggregations(company, records, results, available, currency):
    period = results.period
    leads = records.get("lead") or {}
    deals = records.get("deal") or {}
    quotes = records.get("quotation") or {}

    if leads:
        if "newLeads" in available or "importedLeads" in available:
            for lead in leads.values():
                created = utc(lead.get("createdAt"))
                author = ref(lead.get("createdBy"))
                if period.includes(created):
                    source = lead.get("leadSource")
                    metric = "importedLeads" if source == "bulk_imported" else "newLeads"
                    if metric in available:
                        results.add(metric, author, created, "lead", lead, status=source)
        if "leadsAssigned" in available:
            await lead_assignments_and_engagement(company, leads, results)
        if "calls" in available:
            await lead_activity(company, leads, results)
        if "lostLeads" in available:
            await lead_losses(company, leads, results)
    if deals and (available & DEAL_METRICS):
        await deal_metrics(company, deals, results, currency)
    if quotes and "quotationsShared" in available:
        await quotation_shares(company, quotes, results)
    if available & (ACTION_METRICS | {"demosScheduled", "demosConducted"}):
        await follow_ups_and_demos(company, records, results)
    if available & {"proposalsShared", "challenges"}:
        await captured_interactions(company, records, results)


def _metric_scalar(val, currency: str) -> float:
    if isinstance(val, dict):
        if currency in val and isinstance(val[currency], (int, float)):
            return float(val[currency])
        return float(sum(v for v in val.values() if isinstance(v, (int, float))))
    return float(val) if isinstance(val, (int, float)) else 0.0


def _compute_deltas(current_totals: dict, previous_totals: dict, flow_metrics: set, currency: str) -> dict:
    deltas = {}
    for metric in sorted(flow_metrics):
        cur = _metric_scalar(current_totals.get(metric), currency)
        prev = _metric_scalar(previous_totals.get(metric), currency)
        diff = cur - prev
        if prev > 0:
            pct = round((diff / prev) * 100)
        elif cur > 0:
            pct = 100
        else:
            pct = 0
        deltas[metric] = {
            "current": cur,
            "previous": prev,
            "diff": diff,
            "pct": pct,
            "direction": "up" if diff > 0 else "down" if diff < 0 else "flat",
        }
    return deltas


def _productivity_flag(calls: int, talk_sec: int, meaningful_calls: int, avg_conn_sec: int) -> str:
    if calls <= 0:
        return "no_calls"
    avg_all = talk_sec / calls
    if calls >= 10 and (talk_sec < 1800 or avg_all < 20):
        return "low_talk"
    if talk_sec >= 3600 or (meaningful_calls >= 3 and avg_conn_sec >= 90):
        return "healthy"
    return "moderate"


def _empty_window_bucket() -> dict:
    return {
        "calls": 0,
        "connectedCalls": 0,
        "talkTimeSeconds": 0,
        "zeroDurationCalls": 0,
        "meaningfulCalls": 0,
    }


def _bump_window(bucket: dict, duration: int, connected: bool) -> None:
    bucket["calls"] += 1
    if connected:
        bucket["connectedCalls"] += 1
    if duration > 0:
        bucket["talkTimeSeconds"] += duration
        if duration >= 120:
            bucket["meaningfulCalls"] += 1
    else:
        bucket["zeroDurationCalls"] += 1


async def build_call_productivity(
    company, leads, results, roster_meta, today_local: date, zone, now: datetime
) -> dict:
    """Compute per-agent & team Daily / Weekly / Monthly talk-time and selected-period call quality."""
    week_start = today_local - timedelta(days=today_local.weekday())
    month_start = today_local.replace(day=1)
    earliest = min(week_start, month_start)
    window_period = ReportPeriod(earliest, today_local, zone, now)
    bounds = window_period.bounds

    member_windows: dict[str, dict[str, dict]] = {}
    for uid in results.by_member.keys():
        member_windows[uid] = {
            "daily": _empty_window_bucket(),
            "weekly": _empty_window_bucket(),
            "monthly": _empty_window_bucket(),
        }
    total_windows = {
        "daily": _empty_window_bucket(),
        "weekly": _empty_window_bucket(),
        "monthly": _empty_window_bucket(),
    }

    def _record_window(owner, at, duration: int, connected: bool):
        if not at or not results.accepts(owner):
            return
        local_day = at.astimezone(zone).date()
        if local_day > today_local or local_day < earliest:
            return
        uid = str(owner) if owner in results.names else "unassigned"
        if uid not in member_windows:
            member_windows[uid] = {
                "daily": _empty_window_bucket(),
                "weekly": _empty_window_bucket(),
                "monthly": _empty_window_bucket(),
            }
        if local_day == today_local:
            _bump_window(member_windows[uid]["daily"], duration, connected)
            _bump_window(total_windows["daily"], duration, connected)
        if local_day >= week_start:
            _bump_window(member_windows[uid]["weekly"], duration, connected)
            _bump_window(total_windows["weekly"], duration, connected)
        if local_day >= month_start:
            _bump_window(member_windows[uid]["monthly"], duration, connected)
            _bump_window(total_windows["monthly"], duration, connected)

    if leads:
        call_types = {"$or": [
            {"action": "call_made"},
            {"action": "updated", "metadata.connectStatus": {"$exists": True, "$ne": None}},
        ]}
        date_filter = {"$or": [
            {"createdAt": {"$lt": bounds["$lt"] + timedelta(days=1), "$gte": bounds["$gte"] - timedelta(days=2)}},
            {"metadata.callCompletedAt": {"$exists": True}, "$expr": {"$let": {
                "vars": {"finishedAt": {"$convert": {"input": "$metadata.callCompletedAt", "to": "date",
                                                         "onError": None, "onNull": None}}},
                "in": {"$and": [{"$gte": ["$$finishedAt", bounds["$gte"]]},
                                {"$lt": ["$$finishedAt", bounds["$lt"]]}]},
            }}},
        ]}
        act_query = {"companyId": company, "entityType": "lead", "$and": [call_types, date_filter]}
        seen_sessions = set()
        seen_buckets = set()
        async for row in collection(ActivityModel).find(
            act_query, {"entityId": 1, "userId": 1, "metadata": 1, "createdAt": 1, "action": 1}
        ).sort([("createdAt", -1), ("_id", -1)]):
            lead_oid = ref(row.get("entityId"))
            if lead_oid not in leads:
                continue
            at = activity_at(row)
            owner = ref(row.get("userId"))
            if not window_period.includes(at) or not results.accepts(owner):
                continue
            metadata = row.get("metadata") or {}
            session = ref(metadata.get("callSessionId"))
            if session:
                if session in seen_sessions:
                    continue
                seen_sessions.add(session)
            if at and owner and lead_oid:
                seen_buckets.add((lead_oid, owner, int(at.timestamp() // 90)))
            outcome = str(metadata.get("connectStatus") or "").lower()
            try:
                duration = max(0, int(metadata.get("callDuration") or 0))
            except (TypeError, ValueError, OverflowError):
                duration = 0
            connected = duration > 0 or bool(outcome and outcome not in {"not_connected", "not_reached", "wrong_number"})
            _record_window(owner, at, duration, connected)

        cs_query = {"companyId": company, "$and": [
            {"$or": [{"status": {"$in": ["ended", "dialing"]}}, {"disposition": {"$ne": None}}]},
            {"$or": [{"endedAt": bounds}, {"dialedAt": bounds}, {"requestedAt": bounds}]},
        ]}
        async for cs in collection(CallSessionModel).find(
            cs_query,
            {"agentId": 1, "leadId": 1, "status": 1, "durationSec": 1, "disposition": 1, "endedAt": 1, "dialedAt": 1, "requestedAt": 1},
        ):
            if cs["_id"] in seen_sessions:
                continue
            lead_oid = ref(cs.get("leadId"))
            if lead_oid not in leads:
                continue
            owner = ref(cs.get("agentId"))
            at = utc(cs.get("endedAt")) or utc(cs.get("dialedAt")) or utc(cs.get("requestedAt"))
            if not window_period.includes(at) or not results.accepts(owner):
                continue
            if at and owner and lead_oid:
                bucket = int(at.timestamp() // 90)
                if (lead_oid, owner, bucket) in seen_buckets or (lead_oid, owner, bucket - 1) in seen_buckets or (lead_oid, owner, bucket + 1) in seen_buckets:
                    continue
                seen_buckets.add((lead_oid, owner, bucket))
            disposition = str(cs.get("disposition") or "").lower()
            try:
                duration = max(0, int(cs.get("durationSec") or 0))
            except (TypeError, ValueError, OverflowError):
                duration = 0
            connected = duration > 0 or disposition == "connected"
            _record_window(owner, at, duration, connected)

    def _selected_summary(calls: int, connected: int, talk_sec: int, q: Counter, longest: int) -> dict:
        verified = q["verifiedTalkCalls"]
        zero_dur = q["zeroDurationCalls"]
        short_c = q["shortCalls"]
        meaningful = q["meaningfulCalls"]
        avg_all = round(talk_sec / calls) if calls > 0 else 0
        avg_conn_base = verified if verified > 0 else connected
        avg_conn = round(talk_sec / avg_conn_base) if avg_conn_base > 0 else 0
        return {
            "calls": calls,
            "connectedCalls": connected,
            "talkTimeSeconds": talk_sec,
            "verifiedTalkCalls": verified,
            "zeroDurationCalls": zero_dur,
            "shortCalls": short_c,
            "meaningfulCalls": meaningful,
            "longestCallSec": longest,
            "avgDurationAllSec": avg_all,
            "avgDurationConnectedSec": avg_conn,
            "productivityFlag": _productivity_flag(calls, talk_sec, meaningful, avg_conn),
        }

    member_depts = roster_meta.get("memberDepartments") or {}
    agents_out = []
    low_talk_count = 0
    for uid, counts in results.by_member.items():
        if uid == "unassigned" and counts["calls"] == 0 and member_windows.get(uid, {}).get("monthly", {}).get("calls", 0) == 0:
            continue
        sel = _selected_summary(
            counts["calls"],
            counts["connectedCalls"],
            counts["talkTimeSeconds"],
            results.member_call_quality[uid],
            results.member_longest_call[uid],
        )
        if sel["productivityFlag"] == "low_talk":
            low_talk_count += 1
        win = member_windows.get(uid) or {
            "daily": _empty_window_bucket(),
            "weekly": _empty_window_bucket(),
            "monthly": _empty_window_bucket(),
        }
        agents_out.append({
            "id": uid,
            "name": results.names.get(ref(uid), "Unassigned"),
            "departments": member_depts.get(uid, []),
            "daily": win["daily"],
            "weekly": win["weekly"],
            "monthly": win["monthly"],
            "selected": sel,
        })

    agents_out.sort(key=lambda a: (a["selected"]["talkTimeSeconds"], a["daily"]["talkTimeSeconds"], a["name"]), reverse=True)

    total_sel = _selected_summary(
        results.totals["calls"],
        results.totals["connectedCalls"],
        results.totals["talkTimeSeconds"],
        results.call_quality_totals,
        results.longest_call_total,
    )

    return {
        "windows": {
            "daily": {"start": today_local.isoformat(), "end": today_local.isoformat()},
            "weekly": {"start": week_start.isoformat(), "end": today_local.isoformat()},
            "monthly": {"start": month_start.isoformat(), "end": today_local.isoformat()},
        },
        "totals": {
            "daily": total_windows["daily"],
            "weekly": total_windows["weekly"],
            "monthly": total_windows["monthly"],
            "selected": total_sel,
        },
        "lowTalkAgentCount": low_talk_count,
        "agents": agents_out,
    }


def can_access_reports(roles) -> bool:
    if can_assign_leads(roles or []):
        return True
    for r in (roles or []):
        if not is_active_role(r):
            continue
        perms = r.get("permissions") or []
        if any((p.get("code") if isinstance(p, dict) else getattr(p, "code", p)) == "report:read" for p in perms):
            return True
    return False


async def crm_report(
    user, access, timezone_name, currency, start, end, department, member,
    detail, detail_page, campaign, unassigned_owner, *, engagement_status=None, lead_stage=None,
):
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
    (admin, manages_team, visible, names, selected, include_unknown, departments, members), roster_meta = await _roster_bundle(
        company, user, department, member,
    )
    if not (admin or manages_team or can_access_reports(user.get("userRole") or [])):
        raise AppException(403, "Reports are available to admins, managers, and higher-authority roles only")
    active_archetype = roster_meta["activeArchetype"]
    if unassigned_owner:
        if not include_unknown or member or department not in (None, "unassigned") or not detail:
            raise AppException(422, "Select an available report owner")
        selected = set()
    base = {
        "departments": departments,
        "departmentTypes": roster_meta["departmentTypes"],
        "activeArchetype": active_archetype,
        "memberOptions": members,
        "unassignedMembers": roster_meta["unassignedMembers"],
        "teamOptions": roster_meta["teamOptions"],
        "excludedNonCommercialCount": roster_meta["excludedNonCommercialCount"],
        "start": start, "end": end,
        "today": today, "timezone": str(zone), "currency": currency,
        "campaignAvailable": access["lead"] and access["user"] and active_archetype != "hr",
    }
    if campaign:
        if not (access["lead"] and access["user"]):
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
    available &= ARCHETYPE_ALLOWED_METRICS.get(active_archetype, METRICS)
    if detail and detail not in available:
        raise AppException(403, "This metric is unavailable for the selected department or permissions")
    results = ReportResults(
        period, names, selected, include_unknown, detail, detail_page,
        engagement_filter=engagement_status,
        stage_filter=lead_stage,
        member_departments=roster_meta["memberDepartments"],
    )
    tenant = {"companyId": company}
    records = {}
    if access["lead"] and (available & (LEAD_METRICS | ACTION_METRICS | INTERACTION_METRICS)):
        lead_query = live_lead_filter(tenant)
        if not admin:
            campaign_lead_ids = {
                lid async for cl in collection(CampaignLeadModel).find(
                    {"companyId": company, "deletedAt": None, **ref_filter("assignedTo", visible)},
                    {"leadId": 1},
                )
                if (lid := ref(cl.get("leadId")))
            }
            # Lead detail grants managers read access; reporting restricts
            # their records and attributed actors to their permitted teams.
            or_clauses = [
                ref_filter("assignedTo", visible),
                *([ref_filter("createdBy", visible)] if manages_team else []),
                *([{"_id": {"$in": list(campaign_lead_ids)}}] if campaign_lead_ids else []),
            ]
            lead_query.update({"$or": or_clauses})
            if not manages_team and not campaign_lead_ids:
                lead_query["isAssigned"] = True
        leads = {row["_id"]: row async for row in collection(LeadsModel).find(
            lead_query, {
                "fullName": 1, "lead_id": 1, "createdAt": 1, "updatedAt": 1, "createdBy": 1, "leadSource": 1,
                "assignedTo": 1, "assignedAt": 1, "connectStatus": 1,
                "meetingScheduled": 1, "meetingTitle": 1, "meetingStart": 1, "meetingEventId": 1,
                "followUpAt": 1, "followUpOwnerId": 1,
                "disqualifiedAt": 1, "disqualifiedBy": 1, "disqualifiedReason": 1, "status": 1,
            },
        )}
        records["lead"] = leads
    if access["deal"] and (available & (DEAL_METRICS | ACTION_METRICS | INTERACTION_METRICS)):
        deal_scope = {} if admin else {"$or": [ref_filter("createdBy", visible), ref_filter("assignedTo", visible)]}
        deals = {row["_id"]: row async for row in collection(DealModel).find(
            live_deal_filter({**tenant, **deal_scope}), {
                "dealName": 1, "createdBy": 1, "assignedTo": 1, "status": 1, "dealStage": 1,
                "amount": 1, "closeDate": 1, "forecastProbability": 1, "dealProbability": 1,
                "followUpAt": 1, "followUpOwnerId": 1, "closedLostReason": 1,
            },
        )}
        records["deal"] = deals
    if access["quote"] and (available & {"followUpsPending", "overdueFollowUps", "quotationsShared"}):
        visible_deal_ids = list((records.get("deal") or {}).keys())
        quote_scope = {} if admin else {
            "$or": [
                ref_filter("createdBy", visible),
                ref_filter("followUpOwnerId", visible),
                *([ref_filter("deal", visible_deal_ids)] if visible_deal_ids else []),
            ]
        }
        quotes = {row["_id"]: row async for row in collection(QuotationModel).find(
            {**tenant, **quote_scope, "deletedAt": None, "quotationStatus": {"$nin": ["delete", "deleted"]}},
            {"title": 1, "createdBy": 1, "firstSentAt": 1, "sentAt": 1, "followUpAt": 1, "followUpOwnerId": 1},
        )}
        records["quotation"] = quotes
    for kind, model in (("invoice", InvoiceModel), ("enquiry", EnquiryModel)):
        if not access[kind] or not (available & {"followUpsPending", "overdueFollowUps"}):
            continue
        # Enquiry detail grants global reads only to super admins; keep the
        # report consistent with what a drill-down can actually open.
        if admin:
            scope = {}
        elif kind == "enquiry":
            scope_users = visible if (validate_admin(user["userRole"]) or manages_team) else {ObjectId(user["_id"])}
            scope = {"$or": [
                ref_filter("createdBy", scope_users),
                ref_filter("assignTo", scope_users),
                ref_filter("followUpOwnerId", scope_users),
            ]}
        else:
            scope = {"$or": [ref_filter("createdBy", visible), ref_filter("followUpOwnerId", visible)]}
        match = {**tenant, **scope, "deletedAt": None, "status": {"$nin": ["delete", "deleted"]},
                 "followUpAt": period.bounds}
        records[kind] = {row["_id"]: row async for row in collection(model).find(
            match, {LABEL_FIELDS[kind]: 1, "createdBy": 1, "assignTo": 1, "followUpAt": 1, "followUpOwnerId": 1},
        )}

    await _run_period_aggregations(company, records, results, available, currency)
    output_payload = results.output(available)

    # Period-over-Period comparison (runs only for bounded date ranges when not fetching drill-down rows)
    previous_period_meta = None
    previous_totals = None
    deltas = None
    if start is not None and end is not None and not detail:
        span_days = (end - start).days + 1
        prev_end = start - timedelta(days=1)
        prev_start = prev_end - timedelta(days=span_days - 1)
        if prev_start.year >= 1970:
            prev_period = ReportPeriod(prev_start, prev_end, zone, now)
            flow_available = available & FLOW_METRICS
            prev_results = ReportResults(
                prev_period, names, selected, include_unknown, None, 1,
                member_departments=roster_meta["memberDepartments"],
            )
            await _run_period_aggregations(company, records, prev_results, flow_available, currency)
            prev_out = prev_results.output(flow_available)
            previous_period_meta = {"start": prev_start, "end": prev_end, "days": span_days}
            previous_totals = prev_out["totals"]
            deltas = _compute_deltas(output_payload["totals"], previous_totals, flow_available, currency)

    call_productivity = None
    if not detail and "calls" in available:
        call_productivity = await build_call_productivity(
            company, records.get("lead") or {}, results, roster_meta, today, zone, now
        )

    # Build per-department rollup summary with derived conversion & efficiency KPIs.
    dept_member_sets = roster_meta.get("deptMemberSets") or {}
    dept_types_map = roster_meta.get("departmentTypes") or {}
    member_by_id = {m["id"]: m for m in output_payload["members"]}
    department_summary = []
    for dept_opt in departments:
        did = dept_opt["id"]
        d_members = dept_member_sets.get(did) or set()
        if did == "unassigned" and "unassigned" in member_by_id:
            d_members = d_members | {"unassigned"}
        agg_counts = Counter()
        agg_money = defaultdict(Counter)
        active_members = 0
        for uid in d_members:
            m_row = member_by_id.get(uid)
            if not m_row:
                continue
            has_any = False
            for k, val in m_row["metrics"].items():
                if isinstance(val, dict):
                    for cur, amt in val.items():
                        if amt:
                            agg_money[k][cur] += amt
                            has_any = True
                elif isinstance(val, (int, float)) and val:
                    agg_counts[k] += val
                    has_any = True
            if has_any:
                active_members += 1
        d_calls = agg_counts["calls"]
        d_conn = agg_counts["connectedCalls"]
        d_assigned = agg_counts["leadsAssigned"]
        d_won = agg_counts["wonDeals"]
        d_demo_sched = agg_counts["demosScheduled"]
        d_demo_done = agg_counts["demosConducted"]
        d_fu_pending = agg_counts["followUpsPending"]
        d_fu_overdue = agg_counts["overdueFollowUps"]
        department_summary.append({
            "id": did,
            "name": dept_opt["name"],
            "departmentType": dept_types_map.get(did, "other"),
            "memberCount": len(d_members - {"unassigned"}),
            "activeMemberCount": active_members,
            "rates": {
                "connectRatePct": round((d_conn / d_calls) * 100) if d_calls > 0 else 0,
                "conversionRatePct": round((d_won / d_assigned) * 100) if d_assigned > 0 else 0,
                "demoShowRatePct": round((d_demo_done / d_demo_sched) * 100) if d_demo_sched > 0 else 0,
                "avgCallsPerActiveMember": round(d_calls / active_members, 1) if active_members > 0 else 0,
                "overdueRatePct": round((d_fu_overdue / d_fu_pending) * 100) if d_fu_pending > 0 else 0,
            },
            "metrics": {
                key: dict(agg_money[key]) if key in MONEY_METRICS else agg_counts[key]
                for key in sorted(available)
            },
        })

    return {
        **base,
        **output_payload,
        "previousPeriod": previous_period_meta,
        "previousTotals": previous_totals,
        "deltas": deltas,
        "departmentSummary": department_summary,
        "callProductivity": call_productivity,
    }
