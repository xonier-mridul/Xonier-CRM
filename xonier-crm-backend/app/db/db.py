import asyncio
import logging
from pymongo import IndexModel
from pymongo.errors import AutoReconnect, ConnectionFailure, OperationFailure, ServerSelectionTimeoutError
from motor.motor_asyncio import AsyncIOMotorClient
from app.core.config import get_setting
from beanie.odm.utils.init import Initializer
from app.db.models.user_model import UserModel
from app.db.models.permissions_model import PermissionModel
from app.db.models.user_roles_model import UserRoleModel
from app.db.models.otp_model import OtpModel
from app.db.models.enquiry_management_model import EnquiryModel
from app.db.models.team_model import TeamModel
from app.db.models.team_category_model import TeamCategoryModel
from app.db.models.lead_model import LeadsModel
from app.db.models.form_field_model import CustomFieldModel
from app.db.models.user_form_model import UserFormModel
from app.db.models.deal_model import DealModel
from app.db.models.calender_event_model import CalenderEventModel
from app.db.models.quotation_model import QuotationModel
from app.db.models.quotation_history_model import QuotationHistoryModel
from app.db.models.invoice_model import InvoiceModel
from app.db.models.notes_model import NoteModel
from app.db.models.custom_form_field_model import UserCustomFieldModel
from app.db.models.activity_model import ActivityModel
from app.db.models.communications.telephone_numbers_model import TelephoneNumbersModel
from app.db.models.communications.sms_hostory import SMSHistory
from app.db.models.email_template_model import EmailTemplateModel

from app.db.models.communications.email_history_model import EmailHistoryModel
from app.db.models.task_category_model import TaskCategoryModel
from app.db.models.task_activity_model import TaskActivityModel
from app.db.models.task_status_model import TaskStatusModel
from app.db.models.task_model import TaskModel
from app.db.models.next_action_model import NextActionModel
from app.db.models.organization_model import OrganizationModel
from app.db.models.person_model import PersonModel
from app.db.models.task_remark_model import TaskRemarkModel
from app.db.models.task_report_model import TaskReportModel
from app.db.models.sub_task_model import SubTaskModel
from app.db.models.task_timelog_model import TaskTimeLogModel
from app.db.models.feature_model import FeatureModel
from app.db.models.plan_model import PlanModel
from app.db.models.company_model import CompanyModel
from app.db.models.subscription_model import SubscriptionModel
from app.db.models.query_model import QueryModel
from app.db.models.notification_model import NotificationModel
from app.db.models.payment_model import PaymentModel
from app.db.models.campaign_model import CampaignModel
from app.db.models.campaign_lead_model import CampaignLeadModel
from app.db.models.call_session_model import CallSessionModel
from app.db.models.google_calendar_connection_model import GoogleCalendarConnectionModel
from app.db.models.support_ticket_model import SupportTicketModel
from app.db.models.ticket_comment_model import TicketCommentModel
from app.db.models.ticket_settings_model import TicketSettingsModel
from app.db.models.referral_settings_model import ReferralSettingsModel
from app.db.models.commission_plan_model import CommissionPlanModel
from app.db.models.referral_partner_model import ReferralPartnerModel
from app.db.models.referral_conflict_model import ReferralConflictModel


settings = get_setting()
logger = logging.getLogger(__name__)

Client = AsyncIOMotorClient(settings.MONGO_URI) 

db = None


class ResilientInitializer(Initializer):
    """Beanie initializer where an index problem can never take the whole app down.

    Models, collections and fields are always initialized. If MongoDB refuses an index
    (same name with a different definition, or a unique index blocked by pre-existing
    duplicate data), it is logged and skipped instead of aborting startup.
    """

    async def init_indexes(self, cls, allow_index_dropping: bool = False):
        try:
            await super().init_indexes(cls, False)
            return
        except OperationFailure as exc:
            logger.warning("Index sync failed for %s (%s); retrying one by one", cls.__name__, exc)

        collection = cls.get_pymongo_collection()
        for index in list(cls.get_settings().indexes or []):
            try:
                await collection.create_indexes([index])
            except OperationFailure as exc:
                logger.error(
                    "Skipped index on %s (%s): %s. App continues; fix or rename this index.",
                    cls.__name__, getattr(index, "document", {}).get("name"), exc,
                )


async def safe_create_index(collection, keys, **kwargs):
    try:
        await collection.create_index(keys, **kwargs)
    except OperationFailure as exc:
        logger.error("Skipped index on %s: %s. App continues.", collection.name, exc)


async def safe_create_indexes(collection, indexes):
    for index in indexes:
        try:
            await collection.create_indexes([index])
        except OperationFailure as exc:
            logger.error("Skipped index on %s: %s. App continues.", collection.name, exc)


async def connect_db(max_attempts: int = 5):
    """Connect with retries for transient network errors; fail fast on anything else.

    A half-initialized server (every request 500 with no CORS headers) is worse than a
    process that refuses to start, so unrecoverable errors are raised to the orchestrator.
    """
    for attempt in range(1, max_attempts + 1):
        try:
            await _connect_once()
            return
        except (ServerSelectionTimeoutError, ConnectionFailure, AutoReconnect) as exc:
            if attempt == max_attempts:
                logger.critical("MongoDB unreachable after %s attempts: %s", attempt, exc)
                raise
            delay = min(2 ** attempt, 15)
            logger.warning("MongoDB connect attempt %s failed (%s); retrying in %ss", attempt, exc, delay)
            await asyncio.sleep(delay)


async def _connect_once():
    global Client, db
    
    try:
        
        db = Client[settings.DATABASE_NAME]

        # Legacy migrations are idempotent and must never block startup.
        try:
            # Older installs used a unique index on userId alone, which prevents
            # one user from maintaining separate lead and deal form selections.
            existing_indexes = await db["user_form"].index_information()
            old_user_only_index = existing_indexes.get("user_id")
            if old_user_only_index and old_user_only_index.get("unique"):
                await db["user_form"].drop_index("user_id")

            # Legacy Draft campaigns now start Active.
            await db["campaigns"].update_many(
                {"status": "draft"},
                {"$set": {"status": "active"}},
            )
        except OperationFailure as exc:
            logger.error("Legacy migration skipped: %s", exc)

        await ResilientInitializer(
            database=db,
            document_models=[UserModel, PermissionModel, UserRoleModel, OtpModel, EnquiryModel, TeamModel, TeamCategoryModel, LeadsModel, OrganizationModel, PersonModel, CustomFieldModel, UserFormModel, DealModel, CalenderEventModel, QuotationModel, QuotationHistoryModel, NoteModel, UserCustomFieldModel, ActivityModel, TelephoneNumbersModel, SMSHistory, EmailTemplateModel, EmailHistoryModel, TaskCategoryModel, TaskActivityModel, TaskStatusModel, TaskModel, NextActionModel, TaskRemarkModel, TaskReportModel, SubTaskModel, InvoiceModel, TaskTimeLogModel, FeatureModel, PlanModel, CompanyModel, SubscriptionModel, QueryModel, NotificationModel, PaymentModel, CampaignModel, CampaignLeadModel, CallSessionModel, GoogleCalendarConnectionModel, SupportTicketModel, TicketCommentModel, TicketSettingsModel, ReferralSettingsModel, CommissionPlanModel, ReferralPartnerModel, ReferralConflictModel]
        )
        await safe_create_indexes(db["sales_lead_tasks"], [
            IndexModel([("companyId", 1), ("assigneeId", 1), ("status", 1), ("dueDate", 1)]),
            IndexModel([("companyId", 1), ("assigneeId", 1), ("status", 1), ("assignedAt", 1)]),
            IndexModel([("companyId", 1), ("leadId", 1), ("status", 1)]),
        ])
        # Create the receipt collection before it is used inside transactions.
        await safe_create_index(db["sales_lead_task_requests"], "createdAt")
        await safe_create_index(db["deals"], [("companyId", 1), ("dealStage", 1)], name="company_deal_stage")
        await safe_create_index(db["deals"], 
            [("companyId", 1), ("status", 1), ("closeDate", 1)], name="company_forecast_close_date"
        )
        await safe_create_index(db["deal_stage_settings"], "updatedAt", name="deal_stage_settings_updated_at")
        await safe_create_index(db["deal_stage_automation_rules"], 
            [("companyId", 1), ("id", 1)], unique=True, name="unique_company_automation_rule"
        )
        await safe_create_index(db["deal_stage_automation_rules"], 
            [("companyId", 1), ("stageKey", 1), ("enabled", 1)], name="active_stage_automation_rules"
        )
        await safe_create_index(db["mobile_push_tokens"], 
            [("companyId", 1), ("userId", 1)], unique=True, name="unique_user_device_token"
        )
        await safe_create_index(db["mobile_push_tokens"], 
            [("tokenHash", 1)], unique=True, name="unique_registration_token"
        )
        await safe_create_index(db["lead_follow_up_reminders"], 
            [("status", 1), ("nextAttemptAt", 1), ("scheduledAt", 1)],
            name="due_follow_up_pushes",
        )
        await safe_create_index(db["leads"], 
            [("followUpAt", 1)], name="follow_up_push_backfill"
        )
        await safe_create_index(
            db["leads"],
            [("companyId", 1), ("referral.originPartnerId", 1), ("createdAt", -1)],
            name="leads_referral_partner_idx",
        )
        await safe_create_index(
            db["leads"],
            [("companyId", 1), ("referral.lockStatus", 1), ("referral.lockExpiresAt", 1)],
            name="leads_referral_lock_idx",
        )
        await safe_create_index(db["gmail_connections"], 
            [("companyId", 1), ("userId", 1)], unique=True, name="gmail_user_connection"
        )
        await safe_create_index(db["gmail_oauth_states"], "expiresAt", expireAfterSeconds=0, name="gmail_oauth_expiry")
        await safe_create_index(db["email_history"], "gmailRequestKey", unique=True,
            partialFilterExpression={"gmailRequestKey": {"$type": "string"}}, name="gmail_send_request")
        await safe_create_index(db["email_history"], 
            [("companyId", 1), ("gmailUserId", 1), ("created_at", -1)], name="gmail_user_outbox"
        )
        await safe_create_index(db["notifications"], 
            "metadata.nextActionId", unique=True, name="unique_next_action_reminder",
            partialFilterExpression={"metadata.nextActionId": {"$type": "string"}},
        )
        from app.services.form_field_service import ensure_linkedin_form_field
        await ensure_linkedin_form_field()
        print("Successfully connected to MongoDB and initialized Beanie")
    except (ServerSelectionTimeoutError, ConnectionFailure, AutoReconnect):
        raise
    except Exception:
        logger.exception("Fatal: database initialization failed")
        raise



