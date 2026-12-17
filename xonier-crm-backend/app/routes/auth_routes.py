from fastapi import APIRouter, Depends, File, Response, Request, Query, UploadFile
from fastapi.responses import StreamingResponse
import importlib
import time
from bson import ObjectId
from motor.motor_asyncio import AsyncIOMotorGridFSBucket


from app.middlewares.auth_middleware import AuthMiddleware
from app.schemas.user_schema import UserLoginSchema, PushTokenUpdateSchema, VerifyLoginOtpSchema, RegisterUserSchema, ResendOTPSchema, UpdateUserSchema, ResetPasswordSchema, UpdateUserStatusSchema, AssignUserDepartmentSchema, ResetPasswordByAdminSchema, AssignPhoneNumberSchema, BulkPermanentDeleteSchema, BulkRestoreUsersSchema, ForgotPasswordSchema, ForgotPassOtpSchema, AdminLoginSchema, ResendAdminOTPSchema,VerifyAdminLoginOtpSchema, FindMyCompanyId
from app.controllers.auth_controller import AuthController
from app.core.dependencies import Dependencies
from beanie import PydanticObjectId
from app.core.enums import DATE_FILTER, RATING_FILTER, ON_TIME_FILTER
from app.services.push_token_service import PushTokenService
from app.utils.custom_response import successResponse
from app.utils.custom_exception import AppException

router = APIRouter()

auth_controller = AuthController()
dependencies = Dependencies()

@router.post("/register", status_code=201, dependencies=[Depends(dependencies.authorized), Depends(dependencies.company_active), Depends(dependencies.company_context), Depends(dependencies.permissions(["user:create"]))])
async def create(request: Request, response: Response, data: RegisterUserSchema):
    return await auth_controller.create( request,response, data)


@router.get("/all", status_code=200, dependencies=[Depends(dependencies.authorized), Depends(dependencies.company_active), Depends(dependencies.company_context)])
async def getAll(request: Request, response: Response):
    return await auth_controller.getAll(request, response)


@router.get("/active/all-without-pagination", status_code=200, dependencies=[Depends(dependencies.authorized), Depends(dependencies.company_active), Depends(dependencies.company_context)])
async def getAllForFrontend(request: Request):
    return await auth_controller.get_all_active_without_pagination(request)
    
@router.get("/frontend", status_code=200, dependencies=[Depends(dependencies.authorized),Depends(dependencies.company_active),
Depends(dependencies.company_context)])
async def get_all_for_frontend(request: Request, response):
    return await auth_controller.get_all_for_frontend(request, response) 

@router.get("/by-team", status_code=200, dependencies=[Depends(dependencies.authorized),
Depends(dependencies.company_active), Depends(dependencies.company_context)])
async def get_user_by_teams(request: Request):
    return await auth_controller.get_user_by_teams(request)


@router.get("/all-deleted", status_code=200, dependencies=[Depends(dependencies.authorized), Depends(dependencies.company_active), Depends(dependencies.company_context),  Depends(dependencies.permissions(["user:readDeleted"]))])
async def get_all_deleted_users(request: Request):
    return await auth_controller.get_all_deleted_users(request=request)

@router.get("/user/{id}", status_code=200, dependencies=[Depends(dependencies.authorized), Depends(dependencies.company_active), Depends(dependencies.company_context), Depends(dependencies.own_profile_or_user_read)])
async def get_user_by_id(id: PydanticObjectId, request: Request):
    return await auth_controller.get_user_by_id(request, id)


@router.get(
    "/task-data/{id}",
    status_code=200,
    dependencies=[
        Depends(dependencies.authorized),
        Depends(dependencies.company_active),
        Depends(dependencies.company_context),
        Depends(dependencies.permissions(["user:read"]))
    ]
)
async def get_user_rating_data(
    id: str,
    request: Request,
    page: int = Query(default=1, ge=1, description="Page number"),
    limit: int = Query(default=20, ge=1, le=100, description="Items per page"),
    dateFilter: DATE_FILTER = Query(default=DATE_FILTER.ALL, description="Date range preset"),
    startDate: str = Query(default=None, description="Required if dateFilter=custom (YYYY-MM-DD)"),
    endDate: str = Query(default=None, description="Required if dateFilter=custom (YYYY-MM-DD)"),
    ratingFilter: RATING_FILTER = Query(default=RATING_FILTER.ALL, description="Filter by rating"),
    onTimeFilter: ON_TIME_FILTER = Query(default=ON_TIME_FILTER.ALL, description="Filter by timeliness"),
    trendMonths: int = Query(default=6, ge=3, le=12, description="Months for trend chart"),
):
    return await auth_controller.get_user_rating_data(
        request,
        id,
        page,
        limit,
        date_filter=dateFilter.value,
        start_date=startDate,
        end_date=endDate,
        rating_filter=ratingFilter.value,
        on_time_filter=onTimeFilter.value,
        trend_months=trendMonths,
    )


@router.get("/profile", status_code=200, dependencies=[Depends(dependencies.authorized),Depends(dependencies.company_active), Depends(dependencies.company_context), Depends(dependencies.permissions(["user:read"]))])
async def get_user_profiles( request: Request):
    return await auth_controller.get_user_profile(request)

@router.post("/admin-login", status_code=200)
async def admin_login( request:Request, data: AdminLoginSchema):
    return await auth_controller.admin_login( request,  data.model_dump())

@router.post("/login", status_code=200)
async def user_login( request:Request, data: UserLoginSchema):
    return await auth_controller.login( request,  data.model_dump())

@router.post("/resend-login-otp", status_code=200)
async def resend_login_otp(data: ResendOTPSchema):
    return await auth_controller.resend_verification_otp(data.model_dump())

@router.post("/resend-admin-login-otp", status_code=200)
async def resend_login_otp(data: ResendAdminOTPSchema):
    return await auth_controller.resend_admin_verification_otp(data.model_dump())

@router.post("/verify-admin-login-otp", status_code=200)
async def verify_admin_login_otp(request: Request, response: Response, data: VerifyAdminLoginOtpSchema):
    return await auth_controller.verify_admin_login_otp(request, response, data.model_dump())

@router.post("/verify-login-otp", status_code=200)
async def verify_login_otp(request: Request, response: Response, data: VerifyLoginOtpSchema):
    return await auth_controller.verify_login_otp(request, response, data.model_dump())


@router.put("/push-token", status_code=200, dependencies=[Depends(dependencies.authorized), Depends(dependencies.company_active), Depends(dependencies.company_context)])
async def update_push_token(request: Request, payload: PushTokenUpdateSchema):
    """Authenticated FCM rotation while the mobile session remains open."""
    user = request.state.user
    if not user.get("companyId"):
        raise AppException(403, "Company context required")
    await PushTokenService().bind(user["_id"], user["companyId"], payload.fcm)
    return successResponse(200, "Push token updated")

@router.get("/me", status_code=200, dependencies=[Depends(dependencies.authorized), Depends(dependencies.company_active), Depends(dependencies.company_context)])
async def getMe(request: Request, response: Response):
    return await auth_controller.getMe(request=request, response=response)

@router.put("/update/{id}", status_code=200, dependencies=[Depends(dependencies.authorized), Depends(dependencies.company_active), Depends(dependencies.company_context), Depends(dependencies.permissions(["user:update"]))])
async def update(request: Request,id: str, payload: UpdateUserSchema ):
    return await auth_controller.update(request, id, payload)

@router.patch("/update-status/{id}", status_code=200, dependencies=[Depends(dependencies.authorized),Depends(dependencies.company_active),
Depends(dependencies.company_context), Depends(dependencies.permissions(["user:update"]))])
async def update_status(request: Request, id: str, payload: UpdateUserStatusSchema):
    return await auth_controller.update_status(request, id, payload.model_dump())

@router.patch("/user/{id}/department", status_code=200, dependencies=[Depends(dependencies.authorized), Depends(dependencies.company_active), Depends(dependencies.company_context), Depends(dependencies.permissions(["user:update"]))])
async def assign_user_department(request: Request, id: str, payload: AssignUserDepartmentSchema):
    return await auth_controller.assign_department(request, id, payload.model_dump())

@router.post("/logout", status_code=200, dependencies=[Depends(dependencies.authorized),Depends(dependencies.company_active),
Depends(dependencies.company_context)])
async def logout(request: Request, response: Response):
    return await auth_controller.logout(request, response)

@router.patch("/user/{id}/soft-delete", status_code=200, dependencies=[Depends(dependencies.authorized), Depends(dependencies.company_active),
Depends(dependencies.company_context)])
async def soft_delete(request: Request, id: PydanticObjectId):
    return await auth_controller.soft_delete(request, id)

@router.patch("/assign-phone-number/{id}", status_code=200, dependencies=[Depends(dependencies.authorized),Depends(dependencies.company_active),
Depends(dependencies.company_context)])
async def assign_phone_number(request: Request, id:str, payload: AssignPhoneNumberSchema):
    return await auth_controller.assign_phone_number(request, id, payload.model_dump(exclude_unset=True))

@router.patch("/clear-phone-number/{id}", status_code=200, dependencies=[Depends(dependencies.authorized),Depends(dependencies.company_active),
Depends(dependencies.company_context)])
async def clear_phone_number(request: Request, id:str):
    return await auth_controller.clear_phone_number(request, id)

@router.patch("/reset-password", status_code=200, dependencies=[Depends(dependencies.authorized),  Depends(dependencies.company_active), Depends(dependencies.company_context)])
async def reset_password(request: Request, data: ResetPasswordSchema):
    return await auth_controller.reset_password(request, data.model_dump(exclude_unset=True))


@router.post("/forgot-password", status_code=200, dependencies=[])
async def forgot_password(request: Request, data: ForgotPasswordSchema):
    return await auth_controller.forgot_password(request, data.model_dump(exclude_unset=True))


@router.post("/verify-forgot-pass-otp", status_code=200, dependencies=[])
async def verify_forgot_pass_otp(request: Request, data: ForgotPassOtpSchema):
    return await auth_controller.verify_forgot_pass_otp(request, data.model_dump(exclude_unset=True))


@router.patch("/reset-user-password/{id}", status_code=200, dependencies=[Depends(dependencies.authorized), Depends(dependencies.company_active), Depends(dependencies.company_context), Depends(dependencies.permissions(["user:update"]))])
async def reset_user_password(request:Request, id:str, payload: ResetPasswordByAdminSchema):
    return await auth_controller.reset_user_password(request, id, payload.model_dump())

@router.delete("/permanent-delete/{userId}", status_code=200, dependencies=[Depends(dependencies.authorized), Depends(dependencies.company_active), Depends(dependencies.company_context), Depends(dependencies.permissions(["user:delete"]))])
async def permanent_delete_user(request: Request, userId: str):
    return await auth_controller.permanent_delete(request=request, userId=userId)

@router.delete("/bulk-permanent-delete", status_code=200, dependencies=[Depends(dependencies.authorized), Depends(dependencies.company_active),
Depends(dependencies.company_context), Depends(dependencies.permissions(["user:delete"]))])
async def bulk_permanent_delete_users(request: Request, payload: BulkPermanentDeleteSchema):
    return await auth_controller.bulk_permanent_delete(request=request, payload=payload.model_dump(mode="json"))

@router.patch("/restore/{userId}", status_code=200, dependencies=[Depends(dependencies.authorized), Depends(dependencies.company_active),
Depends(dependencies.company_context), Depends(dependencies.permissions(["user:update"]))])
async def restore_user(request: Request, userId: str):
    return await auth_controller.restore_user(request=request, userId=userId)
 
@router.patch("/bulk-restore", status_code=200, dependencies=[Depends(dependencies.authorized), Depends(dependencies.company_active),
Depends(dependencies.company_context), Depends(dependencies.permissions(["user:update"]))])
async def bulk_restore_users(request: Request, payload: BulkRestoreUsersSchema):
    return await auth_controller.bulk_restore_users(request=request, payload=payload.model_dump(mode="json"))

@router.post("/find-company-id", status_code=200)
async def find_my_company_id(request: Request, payload: FindMyCompanyId):
    return await auth_controller.find_my_company_id(request, payload.model_dump(mode="json"))

@router.post("/refresh", status_code=200)
async def refresh_access_token(
    request: Request,
    response: Response,                                  
    payload=Depends(dependencies.validate_refreshToken)
):
    return await auth_controller.verify_refresh_token(request, response, payload)


AVATAR_BUCKET = "user_avatars"
AVATAR_MAX_BYTES = 5 * 1024 * 1024
AVATAR_MIME_MAP = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
    ".gif": "image/gif",
}
AVATAR_ALLOWED_TYPES = set(AVATAR_MIME_MAP.values())


def _can_edit_avatar(caller: dict, target_user_id: str, target_company_id) -> bool:
    caller_id = str(caller.get("id") or caller.get("_id") or "")
    if caller_id == target_user_id:
        return True
    roles = caller.get("userRole") or []
    role_codes = {r.get("code") for r in roles if isinstance(r, dict)}
    if "SUPER_ADMIN" in role_codes:
        return True
    if "COMPANY_ADMIN" in role_codes:
        caller_company = caller.get("companyId")
        if isinstance(caller_company, dict):
            caller_company = caller_company.get("id") or caller_company.get("_id")
        return str(caller_company or "") == str(target_company_id or "")
    return False


@router.post("/avatar/{user_id}", status_code=200, dependencies=[Depends(dependencies.authorized)])
async def upload_user_avatar(request: Request, user_id: str, file: UploadFile = File(...)):
    db = importlib.import_module("app.db.db").db
    if db is None:
        raise AppException(503, "Database unavailable")
    try:
        target_oid = ObjectId(user_id)
    except Exception:
        raise AppException(400, "Invalid user ID")
    target = await db.users.find_one({"_id": target_oid, "deletedAt": None}, {"companyId": 1, "avatarGridfsId": 1})
    if not target:
        raise AppException(404, "User not found")
    if not _can_edit_avatar(request.state.user, user_id, target.get("companyId")):
        raise AppException(403, "You can only update your own profile picture")

    raw_ct = (file.content_type or "").split(";")[0].strip().lower()
    fname = (file.filename or "avatar.jpg").lower()
    ext = "." + fname.rsplit(".", 1)[-1] if "." in fname else ""
    content_type = raw_ct if raw_ct in AVATAR_ALLOWED_TYPES else AVATAR_MIME_MAP.get(ext, "")
    if content_type not in AVATAR_ALLOWED_TYPES:
        raise AppException(400, "Only JPG, PNG, WebP, or GIF images are allowed")

    data = await file.read(AVATAR_MAX_BYTES + 1)
    await file.close()
    if not data:
        raise AppException(400, "Uploaded image is empty")
    if len(data) > AVATAR_MAX_BYTES:
        raise AppException(400, "Profile picture must be 5 MB or smaller")

    bucket = AsyncIOMotorGridFSBucket(db, bucket_name=AVATAR_BUCKET)
    old_grid_id = target.get("avatarGridfsId")
    grid_id = await bucket.upload_from_stream(
        f"avatar-{user_id}",
        data,
        metadata={"userId": user_id, "contentType": content_type},
    )
    if old_grid_id:
        try:
            await bucket.delete(ObjectId(old_grid_id))
        except Exception:
            pass

    avatar_url = f"/auth/avatar/{user_id}?v={int(time.time())}"
    await db.users.update_one(
        {"_id": target_oid},
        {"$set": {"profilePicture": avatar_url, "avatarGridfsId": str(grid_id)}},
    )
    return successResponse(200, "Profile picture updated successfully", {"profilePicture": avatar_url})


@router.delete("/avatar/{user_id}", status_code=200, dependencies=[Depends(dependencies.authorized)])
async def delete_user_avatar(request: Request, user_id: str):
    db = importlib.import_module("app.db.db").db
    if db is None:
        raise AppException(503, "Database unavailable")
    try:
        target_oid = ObjectId(user_id)
    except Exception:
        raise AppException(400, "Invalid user ID")
    target = await db.users.find_one({"_id": target_oid, "deletedAt": None}, {"companyId": 1, "avatarGridfsId": 1})
    if not target:
        raise AppException(404, "User not found")
    if not _can_edit_avatar(request.state.user, user_id, target.get("companyId")):
        raise AppException(403, "You can only remove your own profile picture")

    old_grid_id = target.get("avatarGridfsId")
    if old_grid_id:
        bucket = AsyncIOMotorGridFSBucket(db, bucket_name=AVATAR_BUCKET)
        try:
            await bucket.delete(ObjectId(old_grid_id))
        except Exception:
            pass

    await db.users.update_one(
        {"_id": target_oid},
        {"$set": {"profilePicture": None, "avatarGridfsId": None}},
    )
    return successResponse(200, "Profile picture removed", {"profilePicture": None})


@router.get("/avatar/{user_id}")
async def get_user_avatar(user_id: str):
    db = importlib.import_module("app.db.db").db
    if db is None:
        raise AppException(503, "Database unavailable")
    try:
        target_oid = ObjectId(user_id)
    except Exception:
        raise AppException(404, "Avatar not found")
    target = await db.users.find_one({"_id": target_oid}, {"avatarGridfsId": 1})
    if not target or not target.get("avatarGridfsId"):
        raise AppException(404, "Avatar not found")
    bucket = AsyncIOMotorGridFSBucket(db, bucket_name=AVATAR_BUCKET)
    try:
        grid_out = await bucket.open_download_stream(ObjectId(target["avatarGridfsId"]))
    except Exception:
        raise AppException(404, "Avatar not found")

    content_type = (grid_out.metadata or {}).get("contentType", "image/jpeg")

    async def iterator():
        while True:
            chunk = await grid_out.read(65536)
            if not chunk:
                break
            yield chunk

    return StreamingResponse(
        iterator(),
        media_type=content_type,
        headers={
            "Cache-Control": "public, max-age=3600",
            "X-Content-Type-Options": "nosniff",
        },
    )
   
