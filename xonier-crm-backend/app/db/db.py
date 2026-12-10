from pymongo import IndexModel
from motor.motor_asyncio import AsyncIOMotorClient
from app.core.config import get_setting
from beanie import init_beanie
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


settings = get_setting()

Client = AsyncIOMotorClient(settings.MONGO_URI) 

db = None


async def connect_db():
    global Client, db
    
    try:
        
        db = Client[settings.DATABASE_NAME]

        # Older installs used a unique index on userId alone, which prevents
        # one user from maintaining separate lead and deal form selections.
        existing_indexes = await db["user_form"].index_information()
        old_user_only_index = existing_indexes.get("user_id")
        if old_user_only_index and old_user_only_index.get("unique"):
            await db["user_form"].drop_index("user_id")
        
        # Idempotent migration: legacy Draft campaigns now start Active.
        # Run before serving requests so raw mobile filters and counts agree.
        await db["campaigns"].update_many(
            {"status": "draft"},
            {"$set": {"status": "active"}},
        )

        await init_beanie(
            database=db,
            document_models=[UserModel, PermissionModel, UserRoleModel, OtpModel, EnquiryModel, TeamModel, TeamCategoryModel, LeadsModel, OrganizationModel, PersonModel, CustomFieldModel, UserFormModel, DealModel, CalenderEventModel, QuotationModel, QuotationHistoryModel, NoteModel, UserCustomFieldModel, ActivityModel, TelephoneNumbersModel, SMSHistory, EmailTemplateModel, EmailHistoryModel, TaskCategoryModel, TaskActivityModel, TaskStatusModel, TaskModel, NextActionModel, TaskRemarkModel, TaskReportModel, SubTaskModel, InvoiceModel, TaskTimeLogModel, FeatureModel, PlanModel, CompanyModel, SubscriptionModel, QueryModel, NotificationModel, PaymentModel, CampaignModel, CampaignLeadModel, CallSessionModel, GoogleCalendarConnectionModel, SupportTicketModel, TicketCommentModel, TicketSettingsModel]
        )
        await db["sales_lead_tasks"].create_indexes([
            IndexModel([("companyId", 1), ("assigneeId", 1), ("status", 1), ("dueDate", 1)]),
            IndexModel([("companyId", 1), ("assigneeId", 1), ("status", 1), ("assignedAt", 1)]),
            IndexModel([("companyId", 1), ("leadId", 1), ("status", 1)]),
        ])
        # Create the receipt collection before it is used inside transactions.
        await db["sales_lead_task_requests"].create_index("createdAt")
        await db["deals"].create_index([("companyId", 1), ("dealStage", 1)], name="company_deal_stage")
        await db["deals"].create_index(
            [("companyId", 1), ("status", 1), ("closeDate", 1)], name="company_forecast_close_date"
        )
        await db["deal_stage_settings"].create_index("updatedAt", name="deal_stage_settings_updated_at")
        await db["deal_stage_automation_rules"].create_index(
            [("companyId", 1), ("id", 1)], unique=True, name="unique_company_automation_rule"
        )
        await db["deal_stage_automation_rules"].create_index(
            [("companyId", 1), ("stageKey", 1), ("enabled", 1)], name="active_stage_automation_rules"
        )
        await db["mobile_push_tokens"].create_index(
            [("companyId", 1), ("userId", 1)], unique=True, name="unique_user_device_token"
        )
        await db["mobile_push_tokens"].create_index(
            [("tokenHash", 1)], unique=True, name="unique_registration_token"
        )
        await db["lead_follow_up_reminders"].create_index(
            [("status", 1), ("nextAttemptAt", 1), ("scheduledAt", 1)],
            name="due_follow_up_pushes",
        )
        await db["leads"].create_index(
            [("followUpAt", 1)], name="follow_up_push_backfill"
        )
        await db["gmail_connections"].create_index(
            [("companyId", 1), ("userId", 1)], unique=True, name="gmail_user_connection"
        )
        await db["gmail_oauth_states"].create_index("expiresAt", expireAfterSeconds=0, name="gmail_oauth_expiry")
        await db["email_history"].create_index("gmailRequestKey", unique=True,
            partialFilterExpression={"gmailRequestKey": {"$type": "string"}}, name="gmail_send_request")
        await db["email_history"].create_index(
            [("companyId", 1), ("gmailUserId", 1), ("created_at", -1)], name="gmail_user_outbox"
        )
        await db["notifications"].create_index(
            "metadata.nextActionId", unique=True, name="unique_next_action_reminder",
            partialFilterExpression={"metadata.nextActionId": {"$type": "string"}},
        )
        from app.services.form_field_service import ensure_linkedin_form_field
        await ensure_linkedin_form_field()
        print("Successfully connected to MongoDB and initialized Beanie")
    except Exception as e:
        print(f"failed to connect with mongodb: {e} ")



