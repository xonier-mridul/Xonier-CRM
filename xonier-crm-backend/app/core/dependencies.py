from fastapi import Request, status, Response
from typing import List
from app.core.exception_handler import AppException
from app.repositories.permissions_repository import PermissionRepository
from app.repositories.company_repository import CompanyRepository
from app.utils.manage_tokens import verify_access_token, verify_refresh_token
from app.repositories.user_repository import UserRepository
from app.core.enums import USER_STATUS
from beanie import PydanticObjectId
from app.core.constants import SUPER_ADMIN_CODE, COMPANY_ADMIN_CODE
from app.core.tenant import current_company, is_admin_context
from app.core.enums import COMPANY_STATUS
from app.core.tenant import system_query
from app.core.constants import JWT_OPTIONS




class Dependencies:
    def __init__(self):
        self.permissionRepo = PermissionRepository()
        self.userRepo = UserRepository()
        self.companyRepo = CompanyRepository()

    async def own_profile_or_user_read(self, request: Request):
        user = request.state.user
        target_id = request.path_params.get("id")
        if target_id and str(target_id) in {
            str(user.get("id", "")), str(user.get("_id", ""))
        }:
            return
        await self.permissions(["user:read"])(request)

    def permissions(self, permissions: List[str], *, active_only: bool = False):
        async def checking(request: Request):
            
            user = request.state.user

            if not user:
                raise AppException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    message="You are not authenticated, please login"
                )
            
            roles = user.get("userRole", [])

            if any(role.get("code") == "SUPER_ADMIN" for role in roles):
               return
            user_permissions_ids = []

            for item in user["userRole"]:
               for perm in item.get("permissions") or []:
                 if isinstance(perm, dict):
                   perm_id = perm.get("id") or perm.get("_id") or perm.get("$id")
                 else:
                   perm_id = getattr(perm, "id", None) or str(perm)
                 if perm_id and PydanticObjectId.is_valid(str(perm_id)):
                   user_permissions_ids.append(PydanticObjectId(str(perm_id)))

            permission_options = {"active_only": True} if active_only else {}
            user_permissions = await self.permissionRepo.get_permissions_code(
                ids=user_permissions_ids, **permission_options
            )

            user_permissions = set(user_permissions)
            required_permissions = set(permissions)

    

            if not user_permissions.intersection(required_permissions):
                raise AppException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    message=f"You do not have permission to perform this action: {required_permissions}"
                )

        return checking
    
    async def authorized(self, request: Request):
        token = None
        auth_header = request.headers.get("Authorization")
        if auth_header and auth_header.startswith("Bearer "):
            token = auth_header.split(" ")[1]
        if not token:
            token = request.cookies.get("accessToken")

        if not token:
            raise AppException(401, "You are logged out, please login again")

        payload = verify_access_token(token)
        if not payload:
            raise AppException(401, "Invalid or expired Tokens", clear_cookies=True)

        if payload.get("scope") == "partner":
            raise AppException(403, "Partner accounts cannot access internal CRM endpoints")

        with system_query():
            user = await self.userRepo.find_by_id(PydanticObjectId(payload["_id"]), populate=["userRole"])

        if not user:
            raise AppException(401, "User not found", clear_cookies=True)

        user = user.model_dump(mode="json")

        if user["status"] in (
            USER_STATUS.INACTIVE.value,
            USER_STATUS.SUSPENDED.value,
            USER_STATUS.DELETED.value,
        ):
            raise AppException(403, f"User status is {user['status']}", clear_cookies=True)

        return True
        


    async def validate_refreshToken(self, request: Request):
        try:
            token = None

            token = request.cookies.get("refreshToken")

            if not token:
                try:
                    body = await request.json()
                    token = body.get("refreshToken")
                except:
                    pass

            if not token:
                raise AppException(401, "Your session is expired, please login again")

            payload = verify_refresh_token(token)

            
            payload["raw_token"] = token

            return payload

        except AppException as e:
            raise e

        except Exception as e:
            raise AppException(500, f"Internal server error: {e}")

    async def onlyForAdmin(self, request:Request):
        try:
            
            user = request.state.user

            isAdmin = False
            
            for item in user["userRole"]:
                if item["code"] == SUPER_ADMIN_CODE:
                   isAdmin = True
                   break


            if not isAdmin:
                raise AppException(403, "Only admin can access this route")  

            return True


        except Exception as e:
            raise e

    async def onlyForCompanyAdmin(self, request: Request):
        user = request.state.user
        if any(
            role.get("code") in {SUPER_ADMIN_CODE, COMPANY_ADMIN_CODE, "ADMIN"}
            for role in user.get("userRole", [])
        ):
            return True
        raise AppException(403, "Only company admins can update company settings")

    async def company_context(self, request: Request):
        user = request.state.user
        roles = user.get("userRole", [])
        if any(role.get("code") == SUPER_ADMIN_CODE for role in roles):
            is_admin_context.set(True)
            company = getattr(request.state, "company", None)
            user_cid = str(company.id) if company else user.get("companyId")
            current_company.set(str(user_cid) if user_cid else None)
            return

        company = getattr(request.state, "company", None)
        if not company:
            raise AppException(403, "Company context missing")
        current_company.set(str(company.id))
        is_admin_context.set(False)


    async def company_active(self, request: Request):
        user = request.state.user
        roles = user.get("userRole", [])

        if any(role.get("code") == SUPER_ADMIN_CODE for role in roles):
            user_cid = user.get("companyId")
            if user_cid and PydanticObjectId.is_valid(str(user_cid)):
                with system_query():
                    company = await self.companyRepo.find_by_id(PydanticObjectId(user_cid))
                if company:
                    request.state.company = company
            return

        with system_query():
            company = await self.companyRepo.find_by_id(PydanticObjectId(user["companyId"]))

        if not company:
            raise AppException(403, "No company associated with this account", clear_cookies=True)

        blocked = {
            COMPANY_STATUS.DELETED: (410, "This company no longer exists"),
            COMPANY_STATUS.SUSPENDED: (403, "Your company has been suspended. Contact support."),
            COMPANY_STATUS.INACTIVE: (403, "Your company account is inactive."),
            COMPANY_STATUS.PENDING_VERIFICATION: (403, "Your company is pending verification."),
        }

        if company.status in blocked:
            code, msg = blocked[company.status]
            raise AppException(code, msg, clear_cookies=True)

        request.state.company = company

    async def resolve_company_feature(self, company_id: PydanticObjectId, feature_key: str):
        """Resolve feature entitlement: per-company override first, then active plan feature."""
        with system_query():
            full_company = await self.companyRepo.find_by_id_nested(
                company_id,
                populate=[
                    "subscription",
                    "subscription.planId",
                    "subscription.planId.features",
                    "subscription.planId.features.feature",
                ],
            )

        if not full_company:
            raise AppException(403, "Company not found")

        overrides = getattr(full_company, "featureOverrides", None) or {}
        override = overrides.get(feature_key)
        if override is not None:
            if not override.is_enabled:
                raise AppException(
                    403,
                    f"The '{feature_key}' feature is disabled for this company. Contact support.",
                )
            return override

        subscription = getattr(full_company, "subscription", None)
        if not subscription:
            raise AppException(
                402,
                "No active subscription found. Please subscribe to a plan.",
            )

        plan = getattr(subscription, "planId", None)
        if not plan:
            raise AppException(402, "No plan associated with your subscription.")

        features = getattr(plan, "features", []) or []
        matched = None
        for plan_feature in features:
            feature_doc = getattr(plan_feature, "feature", None)
            if feature_doc is None:
                continue
            key = getattr(feature_doc, "feature_key", None)
            if key == feature_key:
                matched = plan_feature
                break

        if not matched and feature_key == "referral:feature":
            for plan_feature in features:
                feature_doc = getattr(plan_feature, "feature", None)
                if feature_doc is not None and getattr(feature_doc, "feature_key", None) == "crm:feature":
                    matched = plan_feature
                    break

        if not matched:
            raise AppException(
                403,
                f"Your current plan does not include the '{feature_key}' feature, Please upgrade.",
            )

        if not matched.is_enabled:
            raise AppException(
                403,
                f"The '{feature_key}' feature is disabled on your plan. Contact support.",
            )

        return matched

    def feature_access(self, feature_key: str):
        async def checking(request: Request):
            user = request.state.user

            if any(
                role.get("code") == SUPER_ADMIN_CODE
                for role in user.get("userRole", [])
            ):
                return

            company = getattr(request.state, "company", None)
            if not company:
                raise AppException(403, "Company context missing")

            matched = await self.resolve_company_feature(company.id, feature_key)
            request.state.feature = matched

        return checking

    async def partner_authorized(self, request: Request):
        """Strict authentication guard for external Partner Portal routes (/api/partner/*)."""
        from app.core.enums import FEATURE, PARTNER_STATUS
        from app.db.models.referral_partner_model import ReferralPartnerModel

        token = None
        auth_header = request.headers.get("Authorization")
        if auth_header and auth_header.startswith("Bearer "):
            token = auth_header.split(" ", 1)[1].strip()
        if not token:
            token = request.cookies.get("partnerAccessToken")

        if not token:
            raise AppException(401, "Partner session missing, please login")

        payload = verify_access_token(token)
        if not payload or payload.get("scope") != "partner":
            raise AppException(401, "Invalid or expired partner session")

        partner_id = payload.get("_id")
        company_id = payload.get("companyId")
        if not partner_id or not company_id or not PydanticObjectId.is_valid(str(partner_id)) or not PydanticObjectId.is_valid(str(company_id)):
            raise AppException(401, "Malformed partner token")

        with system_query():
            company = await self.companyRepo.find_by_id(PydanticObjectId(company_id))
            partner = await ReferralPartnerModel.find_one({
                "_id": PydanticObjectId(partner_id),
                "companyId": PydanticObjectId(company_id),
                "deletedAt": None,
            })

        if not company:
            raise AppException(403, "Associated company no longer exists")

        blocked = {
            COMPANY_STATUS.DELETED: (410, "This company no longer exists"),
            COMPANY_STATUS.SUSPENDED: (403, "This company account is suspended"),
            COMPANY_STATUS.INACTIVE: (403, "This company account is inactive"),
            COMPANY_STATUS.PENDING_VERIFICATION: (403, "This company is pending verification"),
        }
        if company.status in blocked:
            code, msg = blocked[company.status]
            raise AppException(code, msg)

        if not partner:
            raise AppException(401, "Partner account not found")

        if partner.status != PARTNER_STATUS.ACTIVE:
            raise AppException(403, f"Partner account status is '{partner.status.value}'")

        feature = await self.resolve_company_feature(company.id, FEATURE.REFERRAL.value)

        current_company.set(str(company.id))
        is_admin_context.set(False)
        request.state.company = company
        request.state.partner = partner
        request.state.feature = feature
        return True

    def feature_access_with_limit(self, feature_key: str, get_current_count):
       
        async def checking(request: Request):
          
            await self.feature_access(feature_key)(request)

            feature = getattr(request.state, "feature", None)
            if not feature:
                return

            
            if feature.is_unlimited:
                return

            effective_limit = feature.limit_override or feature.limit
            if effective_limit is None:
                return

            current_count = await get_current_count(request)

            if current_count >= effective_limit:
                raise AppException(
                    403,
                    f"You have reached the limit of {effective_limit} for '{feature_key}'. "
                    f"Please upgrade your plan."
                )

        return checking
    

    
