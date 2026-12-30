"""Tenant-scoped per-project dynamic lead field configuration (rename, hide/remove, add new fields)."""
from __future__ import annotations

import re
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from bson import ObjectId

from app.core.config import get_setting
from app.utils.custom_exception import AppException

COLLECTION = "company_project_field_headers"
VALID_EXTRA_TYPES = {"text", "number", "email", "phone", "date", "textarea"}


def _get_db():
    from app.db.db import Client

    return Client[get_setting().DATABASE_NAME]


def _oid(val: Any) -> Optional[ObjectId]:
    if isinstance(val, ObjectId):
        return val
    if val and ObjectId.is_valid(str(val)):
        return ObjectId(str(val))
    return None


def _slug_key(raw: str) -> str:
    s = re.sub(r"[^a-zA-Z0-9]+", "_", str(raw or "").strip().lower()).strip("_")
    return s[:60]


def _sanitize_configs(
    raw_configs: Optional[Dict[str, Any]],
    legacy_headers: Optional[Dict[str, Dict[str, str]]] = None,
) -> Dict[str, Dict[str, Any]]:
    cleaned: Dict[str, Dict[str, Any]] = {}
    source: Dict[str, Any] = dict(raw_configs or {})

    # Merge legacy projectFieldHeaders if provided without projectFieldConfigs
    for pk, label_map in (legacy_headers or {}).items():
        if pk not in source and isinstance(label_map, dict):
            source[pk] = {"labels": label_map, "hiddenFields": [], "extraFields": []}

    for proj_key, cfg in source.items():
        pk = str(proj_key or "").strip()
        if not pk or not isinstance(cfg, dict):
            continue

        labels: Dict[str, str] = {}
        for fk, lbl in (cfg.get("labels") or {}).items():
            fk_s = str(fk or "").strip()
            lbl_s = str(lbl or "").strip()
            if fk_s and lbl_s:
                labels[fk_s] = lbl_s[:120]

        hidden_fields: List[str] = []
        seen_hidden = set()
        for fk in (cfg.get("hiddenFields") or []):
            fk_s = str(fk or "").strip()
            if fk_s and fk_s != "projectType" and fk_s not in seen_hidden:
                hidden_fields.append(fk_s)
                seen_hidden.add(fk_s)

        extra_fields: List[Dict[str, str]] = []
        seen_extra = set()
        for ef in (cfg.get("extraFields") or []):
            if not isinstance(ef, dict):
                continue
            label = str(ef.get("label") or "").strip()[:120]
            key = _slug_key(ef.get("key") or label)
            ftype = str(ef.get("type") or "text").strip().lower()
            if ftype not in VALID_EXTRA_TYPES:
                ftype = "text"
            if key and label and key != "projectType" and key not in seen_extra:
                extra_fields.append({"key": key, "label": label, "type": ftype})
                seen_extra.add(key)

        if labels or hidden_fields or extra_fields:
            cleaned[pk] = {
                "labels": labels,
                "hiddenFields": hidden_fields,
                "extraFields": extra_fields,
            }
    return cleaned


def _sanitize_project_types(raw: Optional[List[str]]) -> List[str]:
    out: List[str] = []
    seen = set()
    for item in (raw or []):
        k = _slug_key(item)
        if k and k not in seen:
            out.append(k)
            seen.add(k)
    return out


class ProjectFieldHeadersService:
    def __init__(self, db=None):
        self._db = db

    @property
    def db(self):
        return self._db if self._db is not None else _get_db()

    async def get_headers(self, company_id: Any) -> Dict[str, Any]:
        cid = _oid(company_id)
        if not cid:
            raise AppException(403, "Company context required")
        doc = await self.db[COLLECTION].find_one({"companyId": cid})
        configs = _sanitize_configs(
            (doc or {}).get("projectFieldConfigs"),
            (doc or {}).get("projectFieldHeaders"),
        )
        custom_types = _sanitize_project_types((doc or {}).get("customProjectTypes"))
        for pk in configs.keys():
            if pk not in custom_types:
                custom_types.append(pk)
        legacy_headers = {pk: cfg["labels"] for pk, cfg in configs.items() if cfg.get("labels")}
        return {
            "projectFieldConfigs": configs,
            "projectFieldHeaders": legacy_headers,
            "customProjectTypes": custom_types,
            "updatedAt": doc["updatedAt"].isoformat() if doc and isinstance(doc.get("updatedAt"), datetime) else None,
        }

    async def update_headers(
        self,
        company_id: Any,
        project_field_headers: Optional[Dict[str, Dict[str, str]]] = None,
        project_field_configs: Optional[Dict[str, Any]] = None,
        custom_project_types: Optional[List[str]] = None,
    ) -> Dict[str, Any]:
        cid = _oid(company_id)
        if not cid:
            raise AppException(403, "Company context required")
        configs = _sanitize_configs(project_field_configs, project_field_headers)
        custom_types = _sanitize_project_types(custom_project_types)
        for pk in configs.keys():
            if pk not in custom_types:
                custom_types.append(pk)
        legacy_headers = {pk: cfg["labels"] for pk, cfg in configs.items() if cfg.get("labels")}
        now = datetime.now(timezone.utc)
        await self.db[COLLECTION].update_one(
            {"companyId": cid},
            {
                "$set": {
                    "companyId": cid,
                    "projectFieldConfigs": configs,
                    "projectFieldHeaders": legacy_headers,
                    "customProjectTypes": custom_types,
                    "updatedAt": now,
                }
            },
            upsert=True,
        )
        return {
            "projectFieldConfigs": configs,
            "projectFieldHeaders": legacy_headers,
            "customProjectTypes": custom_types,
            "updatedAt": now.isoformat(),
        }
