from fastapi import FastAPI, HTTPException
from app.core.exception_handler import http_exception_handler, app_exception_handler
from app.utils.custom_exception import AppException
from fastapi.responses import JSONResponse
from dotenv import load_dotenv
load_dotenv()

from contextlib import asynccontextmanager
from app.db.db import connect_db
from app.utils.custom_response import ApiResponse
from fastapi.middleware.cors import CORSMiddleware
from slowapi.middleware import SlowAPIMiddleware
from slowapi.errors import RateLimitExceeded
from app.core.rate_limiter import limiter
from app.core.config import get_setting
from app.middlewares.auth_middleware import AuthMiddleware
from app.core.cache import init_cache
from app.middlewares.tanent_middleware import TenantMiddleware
from app.core.notification_scheduler import notification_scheduler
from app.jobs.event_reminder_job import send_event_reminders
from app.jobs.next_action_reminder_job import send_next_action_reminders
from app.services.follow_up_push_service import send_due_follow_up_pushes
from apscheduler.triggers.interval import IntervalTrigger

# Routes

from app.routes.user_role_route import router as user_role_router
from app.routes.auth_routes import router as auth_router
from app.routes.permission_route import router as permission_router
from app.routes.enquiry_route import router as enquiry_route
from app.routes.team_route import router as team_router
from app.routes.team_category_route import router as team_category_route
from app.routes.leads_route import router as lead_route
from app.routes.sales_task_route import router as sales_task_route
from app.routes.form_field_route import router as form_field_route
from app.routes.user_form_route import router as user_form_route
from app.routes.deal_route import router as deal_router
from app.routes.event_route import router as event_router
from app.routes.quotation_route import router as quote_router
from app.routes.quotation_history_route import router as quote_history_router
from app.routes.invoice_routes import router as invoice_router
from app.routes.notes_route import router as note_router
from app.routes.cusotm_form_field_route import router as custom_field_route
from app.routes.activity_router import router as activity_route
from app.routes.prospects_route import router as prospects_route
from app.routes.teliphone_route import router as telephone_route
from app.routes.communication.sms_route import router as sms_route
from app.routes.communication.sms_webhook_route import router as sms_webhook_route
from app.routes.email_template_route import router as email_template_route
from app.routes.communication.email_route import router as email_router
from app.routes.dashboard_router import router as dashboard_route
from app.routes.task_category_route import router as task_category_route
from app.routes.task_status_route import router as task_status_route
from app.routes.deal_stage_route import router as deal_stage_route
from app.routes.stage_automation_route import router as stage_automation_route
from app.routes.revenue_forecast_route import router as revenue_forecast_route
from app.routes.crm_reports_route import router as crm_reports_route
from app.routes.sales_kpa_route import router as sales_kpa_route
from app.routes.contract_route import router as contract_router, public_router as public_sign_router
from app.services.contract_service import check_contract_renewals
from app.routes.client_subscription_route import router as client_subscription_router
from app.services.client_subscription_service import check_subscription_renewals
from app.routes.project_route import router as project_router
from app.routes.customer_success_route import router as customer_success_router
from app.routes.lead_status_route import router as lead_status_route
from app.routes.task_route import router as task_route
from app.routes.next_action_route import router as next_action_route
from app.routes.otp_route import router as otp_route
from app.routes.task_report_route import router as task_report_route
from app.routes.sub_task_route import router as sub_task_route
from app.routes.task_timelog_route import router as task_timelog_route
from app.routes.plan_route import router as plan_route
from app.routes.feature_route import router as feature_route
from app.routes.company_route import router as company_route
from app.routes.subscription_route import router as subscription_route
from app.routes.query_route import router as query_route
from app.routes.payment_route import router as payment_router
from app.routes.notification_route import router as notification_router
from app.routes.campaign_route import router as campaign_router
from app.routes.mobile_route import router as mobile_router
from app.routes.call_route import web_router as call_web_router, mobile_router as call_mobile_router
from app.routes.chat_route import router as chat_router
from app.routes.whatsapp_route import router as whatsapp_router
from app.routes.linkedin_route import router as linkedin_router
from app.routes.gmail_route import router as gmail_router
from app.routes.mail_route import router as mail_router
from app.core.chat_runtime import chat_runtime
from app.routes.google_calendar_route import router as google_calendar_router
from app.routes.follow_up_route import router as follow_up_router
from app.routes.organization_route import organization_router, person_router
from app.routes.support_ticket_route import router as support_ticket_router, public_router as public_ticket_router
from app.routes.referral_route import (
    admin_router as referral_admin_router,
    partner_router as referral_partner_router,
    public_router as referral_public_router,
)
from app.middlewares.public_cors_middleware import PublicApiCORSMiddleware
from app.jobs.ticket_sla_job import check_ticket_sla
from app.jobs.referral_lock_job import process_expired_referral_locks

settings = get_setting()


@asynccontextmanager
async def lifespan(app: FastAPI):
    await connect_db()
    await init_cache()
    await chat_runtime.start()

    notification_scheduler.add_job(
        send_event_reminders,
        trigger=IntervalTrigger(minutes=5),
        id="event_reminder_job",
        replace_existing=True,
    )
    notification_scheduler.add_job(
        send_due_follow_up_pushes,
        trigger=IntervalTrigger(seconds=15),
        id="lead_follow_up_push_job",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
    )
    notification_scheduler.add_job(
        send_next_action_reminders,
        trigger=IntervalTrigger(minutes=1),
        id="next_action_reminder_job",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
    )
    notification_scheduler.add_job(
        check_ticket_sla,
        trigger=IntervalTrigger(minutes=2),
        id="ticket_sla_job",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
    )
    notification_scheduler.add_job(
        process_expired_referral_locks,
        trigger=IntervalTrigger(hours=1),
        id="referral_lock_expiry_job",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
    )
    notification_scheduler.add_job(
        check_contract_renewals,
        trigger=IntervalTrigger(hours=6),
        id="contract_renewal_job",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
    )
    notification_scheduler.add_job(
        check_subscription_renewals,
        trigger=IntervalTrigger(hours=6),
        id="subscription_renewal_job",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
    )
    notification_scheduler.start()

    try:
        yield
    finally:
        await chat_runtime.stop()
        notification_scheduler.shutdown()

app = FastAPI(lifespan=lifespan)



origins = [
    settings.CLIENT_URL.rstrip("/"),
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://localhost:3001",
    "http://127.0.0.1:3001",
    "http://localhost:5173",
    "http://127.0.0.1:5173",
]



app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_origin_regex=r"^https?://(localhost|127\.0\.0\.1)(:\d+)?$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.add_middleware(TenantMiddleware)


app.state.limiter = limiter


app.add_middleware(SlowAPIMiddleware)

@app.exception_handler(RateLimitExceeded)
async def rate_limit_handler(request, exc):
    return JSONResponse(
    status_code=429,
    content={
        "success": False,
        "error": {
            "code": "RATE_LIMIT_EXCEEDED",
            "message": "Too many requests"
        }
    }
)
    

app.add_middleware(AuthMiddleware)

# Outermost: public (customer-website) endpoints bypass the CRM-only CORS policy.
app.add_middleware(PublicApiCORSMiddleware)


app.include_router(user_role_router, prefix="/api/user-role")
app.include_router(auth_router, prefix="/api/auth")
app.include_router(permission_router, prefix="/api/permission")
app.include_router(enquiry_route, prefix="/api/enquiry")
app.include_router(team_router, prefix="/api/team")
app.include_router(team_category_route, prefix="/api/team-category")
app.include_router(lead_route, prefix="/api/lead")
app.include_router(sales_task_route, prefix="/api/sales-tasks")
app.include_router(form_field_route, prefix="/api/form")
app.include_router(user_form_route, prefix="/api/user-form")
app.include_router(deal_router, prefix="/api/deal")
app.include_router(event_router, prefix="/api/event")
app.include_router(quote_router, prefix="/api/quote")
app.include_router(quote_history_router, prefix="/api/quote-history")
app.include_router(invoice_router, prefix="/api/invoice")
app.include_router(note_router, prefix="/api/note")
app.include_router(custom_field_route, prefix="/api/custom-field")
app.include_router(activity_route, prefix="/api/activity")
app.include_router(prospects_route, prefix="/api/prospect")
app.include_router(telephone_route, prefix="/api/telephone")
app.include_router(sms_route, prefix="/api/communication/sms")
app.include_router(sms_webhook_route, prefix="/api/webhook/sms")
app.include_router(email_template_route, prefix="/api/email-template")
app.include_router(email_router)
app.include_router(dashboard_route)
app.include_router(task_category_route, prefix="/api/task-category")
app.include_router(task_status_route, prefix="/api/task-status")
app.include_router(deal_stage_route, prefix="/api/deal-stage")
app.include_router(stage_automation_route, prefix="/api/stage-automation")
app.include_router(revenue_forecast_route, prefix="/api/revenue-forecast")
app.include_router(crm_reports_route, prefix="/api/crm-reports")
app.include_router(sales_kpa_route, prefix="/api/sales-kpa", tags=["Sales KPA"])
app.include_router(contract_router, prefix="/api/contracts", tags=["Contracts"])
app.include_router(public_sign_router, prefix="/api/public/sign", tags=["Public E-Signature"])
app.include_router(lead_status_route, prefix="/api/lead-status")
app.include_router(task_route, prefix="/api/task")
app.include_router(next_action_route, prefix="/api/next-action")
app.include_router(otp_route, prefix="/api/otp")
app.include_router(task_report_route, prefix="/api/task-reports")
app.include_router(sub_task_route, prefix="/api/sub-task")
app.include_router(task_timelog_route, prefix="/api/task")
app.include_router(plan_route, prefix="/api/plan")
app.include_router(feature_route, prefix="/api/feature")
app.include_router(company_route, prefix="/api/companies")
app.include_router(subscription_route, prefix="/api/subscription")
app.include_router(query_route, prefix="/api/query")
# app.include_router(rating_router, prefix="/api/rating", tags=["rating"])
app.include_router(
    payment_router,
    prefix="/api/v1/payments",
    tags=["Payments"]
)
app.include_router(notification_router, prefix="/api/v1/notifications", tags=["Notifications"])
app.include_router(campaign_router, prefix="/api/campaign", tags=["Campaign"])
app.include_router(mobile_router, prefix="/api/mobile", tags=["Mobile"])
app.include_router(call_mobile_router, prefix="/api/mobile", tags=["Mobile Calls"])
app.include_router(google_calendar_router, prefix="/api/google-calendar", tags=["Google Calendar"])
app.include_router(follow_up_router, prefix="/api/follow-up", tags=["Follow-ups"])
app.include_router(call_web_router, prefix="/api/call", tags=["Calls"])
app.include_router(chat_router)
app.include_router(whatsapp_router)
app.include_router(linkedin_router)
app.include_router(gmail_router)
app.include_router(mail_router)
app.include_router(organization_router, prefix="/api/organizations", tags=["Organizations"])
app.include_router(organization_router, prefix="/api/organization", tags=["Organizations"])
app.include_router(person_router, prefix="/api/people", tags=["People"])
app.include_router(person_router, prefix="/api/person", tags=["People"])
app.include_router(support_ticket_router, prefix="/api/support-ticket", tags=["Support Tickets"])
app.include_router(public_ticket_router, prefix="/api/public/tickets", tags=["Public Support Tickets"])
app.include_router(referral_admin_router, prefix="/api/referral", tags=["Referral Program"])
app.include_router(referral_partner_router, prefix="/api/partner", tags=["Partner Portal"])
app.include_router(referral_public_router, prefix="/api/public/referral", tags=["Public Referral"])
app.include_router(client_subscription_router, prefix="/api/client-subscriptions", tags=["Client Subscriptions & Renewals"])
app.include_router(project_router, prefix="/api/projects", tags=["Projects & Timesheets"])
app.include_router(customer_success_router, prefix="/api/customer-success", tags=["Customer Success"])

app.add_exception_handler(HTTPException, http_exception_handler)
app.add_exception_handler(AppException, app_exception_handler)


@app.get("/")
def welcome():
    return {"message": "Mridul Singh Saklani, naam to suna hi hoga!"}


@app.get("/health")
def health():
    return {"success": True}
