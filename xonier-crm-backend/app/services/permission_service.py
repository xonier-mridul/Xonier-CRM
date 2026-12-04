
from app.utils.custom_exception import AppException
from app.repositories.permissions_repository import PermissionRepository
from app.core.permissions import PERMISSIONS as DEFINED_PERMISSIONS
from app.db.models.permissions_model import PermissionModel
from fastapi.encoders import jsonable_encoder


class PermissionService:
    def __init__(self):
        self.repo = PermissionRepository()

    async def _sync_missing_permissions(self, existing: list) -> bool:
        existing_codes = {getattr(item, "code", None) for item in (existing or [])}
        missing = [p for p in DEFINED_PERMISSIONS if p["code"] not in existing_codes]
        if not missing:
            return False
        col = PermissionModel.get_pymongo_collection()
        for perm in missing:
            await col.update_one(
                {"code": perm["code"]},
                {"$setOnInsert": perm},
                upsert=True,
            )
        return True

    async def get_all(self):
        try:
            result = await self.repo.get_all_without_pagination()
            if await self._sync_missing_permissions(result or []):
                result = await self.repo.get_all_without_pagination()

            if not result:
                raise AppException(404, "Permissions data not found")

            encoded = jsonable_encoder(result)
            encoded.sort(
                key=lambda item: (
                    str(item.get("module") or "general").lower(),
                    str(item.get("title") or "").lower(),
                )
            )
            return encoded

        except AppException:
            raise

        except Exception as e:
            raise AppException(status_code=500, message="internal server error")