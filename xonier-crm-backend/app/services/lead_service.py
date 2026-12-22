import asyncio
import hashlib
import logging
from app.utils.record_visibility import DELETED_STATUSES, live_lead_filter
from app.utils.transaction_retry import retry_transaction
from typing import Dict, Any, List
import re
from beanie import PydanticObjectId, BeanieObjectId
from app.core.security import hash_value
from pymongo.errors import DuplicateKeyError
from app.utils.enquiry_id_generator import generate_enquiry_id, generate_lead_id, generate_lead_ids
from app.utils.custom_exception import AppException
from app.repositories.lead_repository import LeadRepository
from fastapi.encoders import jsonable_encoder
from bson import DBRef, ObjectId
from bson.errors import InvalidId
from pydantic import ValidationError
from datetime import datetime, timezone, timedelta
from app.core.crypto import encryptor
from app.core.constants import (
    SUPER_ADMIN_CODE,
    LEAD_CACHE_NAMESPACE,
    DEAL_CACHE_NAMESPACE,
    USER_LEAD_CACHE_NAMESPACE,
    
)
from app.db.models.lead_model import LeadsModel
from app.db.models.user_roles_model import UserRoleModel
from app.db.models.campaign_lead_model import CampaignLeadModel
from app.db.models.campaign_model import CampaignModel
from app.core.enums import SALES_STATUS, ACTIVITY_ENTITY_TYPE, ACTIVITY_ACTION, LEAD_SOURCE_TYPE, MEETING_SCHEDULED, USER_STATUS
from app.core.tenant import current_company
from app.utils.cache_key_generator import (
    cache_key_generator,
    cache_key_generator_with_id
)
from fastapi_cache import FastAPICache
import json
from app.utils.get_team_members import GetTeamMembers
from app.core.crypto import Encryption
from app.repositories.activity_repository import ActivityRepository
from app.db.models.activity_model import ActivityModel
from app.db.db import Client
from app.utils.activity_payload import activity_payload
from app.utils.validate_admin import validate_admin, validate_admin_company_admin
from app.repositories.user_repository import UserRepository
from app.repositories.permissions_repository import PermissionRepository
from app.repositories.event_repository import EventRepository
from app.utils.event_payload_generator import EventPayloadGenerator


from app.services.lead_status_service import LeadStatusService
from app.services.commercial_relationship_service import (
    CommercialRelationshipService,
    decrypt_safe,
    encrypt_safe,
    serialize_organization,
    serialize_person,
)
from app.db.models.organization_model import OrganizationModel
from app.db.models.person_model import PersonModel
from app.utils.lead_assignment_access import (
    can_assign_leads, is_active_role, require_lead_assigner, require_lower_assignee,
)
from app.services.sales_task_service import (
    cancel_pending_tasks, sales_company_id, task_requests_collection, tasks_collection,
)


_POPULATED_USER_FIELDS = {"createdBy", "updatedBy", "assignedTo", "deletedBy", "disqualifiedBy"}
_SAFE_LEAD_USER_FIELDS = {"id", "firstName", "lastName"}
_SENSITIVE_RESPONSE_FIELDS = {"password", "refreshToken", "hashedEmail", "hashedPhone"}


def _sanitize_lead_response(value: Any, field_name: str | None = None) -> Any:
    """Keep populated user references minimal and strip secrets from all nested data."""
    if field_name in _POPULATED_USER_FIELDS:
        if isinstance(value, list):
            return [_sanitize_lead_response(item, field_name) for item in value]
        if isinstance(value, dict):
            return {
                key: value[key]
                for key in _SAFE_LEAD_USER_FIELDS
                if key in value
            }
        return value

    if isinstance(value, dict):
        return {
            key: _sanitize_lead_response(item, key)
            for key, item in value.items()
            if key not in _SENSITIVE_RESPONSE_FIELDS
        }
    if isinstance(value, list):
        return [_sanitize_lead_response(item) for item in value]
    return value


class LeadService:
    def __init__(self):
        self.repo = LeadRepository()
        self.getTeamMem = GetTeamMembers()
        self.encryption = Encryption()
        self.activityRepo = ActivityRepository()
        self.client = Client
        self.userRepo = UserRepository()
        self.calenderRepo = EventRepository()

    async def _is_admin_or_manager(self, user: Dict[str, Any]) -> bool:
        if can_assign_leads(user.get("userRole", [])):
            return True
        return await self.getTeamMem.validate_manager(user["_id"])

    async def assignable_agents(self, user: Dict[str, Any]):
        require_lead_assigner(user)
        company_id = current_company.get()
        if not company_id:
            raise AppException(403, "Company context missing")
        candidates = await self.userRepo.get_all_without_pagination(
            filters={
                "companyId": PydanticObjectId(company_id),
                "status": USER_STATUS.ACTIVE.value,
                "deletedAt": None,
            },
            populate=["userRole"],
        )
        agents = []
        for candidate in candidates:
            try:
                require_lower_assignee(user, candidate)
            except AppException:
                continue
            agents.append({
                "id": candidate["id"],
                "firstName": candidate["firstName"],
                "lastName": candidate.get("lastName"),
            })
        return sorted(agents, key=lambda agent: (agent["firstName"], agent["lastName"] or ""))

    @retry_transaction
    async def create(self, payload: Dict[str, Any], user: Dict[str, Any]):
        payload = payload.copy()
        assignee_id = payload.pop("assigneeId", None)
        cnpj = payload.pop("cnpj", None)
        for rel_key in ("organizationId", "personId"):
            raw_rel = payload.get(rel_key)
            if raw_rel and ObjectId.is_valid(str(raw_rel)):
                payload[rel_key] = PydanticObjectId(str(raw_rel))
            else:
                payload[rel_key] = None
        async with await self.client.start_session() as session:
            async with session.start_transaction():
                try:
                    
                    is_admin_or_manager = await self._is_admin_or_manager(user)
                    if assignee_id:
                        require_lead_assigner(user)
                        if not PydanticObjectId.is_valid(assignee_id):
                            raise AppException(400, "Invalid assignee ID")
                        company_id = current_company.get()
                        if not company_id:
                            raise AppException(403, "Company context missing")
                        assignee = await self.userRepo.find_one({
                            "_id": PydanticObjectId(assignee_id),
                            "companyId": PydanticObjectId(company_id),
                            "status": USER_STATUS.ACTIVE.value,
                            "deletedAt": None,
                        }, populate=["userRole"], session=session)
                        if not assignee:
                            raise AppException(404, "Agent not found or inactive")
                        require_lower_assignee(user, jsonable_encoder(assignee))
                    hashed_mail = hash_value(payload["email"].lower()) if payload.get("email") else None
                    hashed_phone = hash_value(payload["phone"]) if payload.get("phone") else None

                    if hashed_mail or hashed_phone:
                        is_exist = await self.repo.find_one(
                            {
                                "fullName": payload.get("fullName"),
                                "hashedEmail": hashed_mail,
                                "projectType": payload.get("projectType"),
                                "hashedPhone": hashed_phone,
                            }
                        )

                        if is_exist:
                            raise AppException(
                                400,
                                "The query already exist with same name, email, phone or project type",
                            )

                    lead_id = await generate_lead_id(session=session)

                    payload["status"] = await LeadStatusService().resolve(payload.get("status"), session=session)

                    new_payload = {
                        **payload,
                        "lead_id": lead_id,
                        "createdBy": PydanticObjectId(user["_id"]),
                        "leadSource": LEAD_SOURCE_TYPE.ADMIN_CREATED.value if is_admin_or_manager else LEAD_SOURCE_TYPE.SELF_CREATED.value
                    }

                    # Agent-created leads are assigned to their creator. An admin
                    # can choose an agent during creation; otherwise the lead stays unassigned.
                    if assignee_id or not is_admin_or_manager:
                        creator_id = PydanticObjectId(user["_id"])
                        target_id = PydanticObjectId(assignee_id) if assignee_id else creator_id
                        now = datetime.now(timezone.utc)
                        new_payload.update({
                            "assignedTo": [target_id],
                            "assignedBy": creator_id,
                            "assignedAt": now,
                            "isAssigned": True,
                        })
                    

                    new_lead = await self.repo.create(data=new_payload, session=session)

                    if not new_lead:
                        raise AppException(400, "Lead creation failed, please try again")

                    organization, person = await CommercialRelationshipService().ensure_for_lead(
                        new_lead, user["_id"], session=session, cnpj=cnpj
                    )
                    if organization or person:
                        org_id = organization.id if organization else new_lead.organizationId
                        pers_id = person.id if person else new_lead.personId
                        await self.repo.update(
                            id=PydanticObjectId(new_lead.id),
                            data={
                                "organizationId": org_id,
                                "personId": pers_id,
                            },
                            session=session,
                        )
                        new_lead.organizationId = org_id
                        new_lead.personId = pers_id
               
                    if (payload.get("meetingScheduled") or "").strip() == MEETING_SCHEDULED.YES.value:
                        meeting_payload = EventPayloadGenerator(title=payload.get("meetingTitle"), description=payload.get("meetingDescription", None), start=payload.get("meetingStart"), end=payload.get("meetingEnd"), meetingLink=payload.get("meetingLink"), priority=payload.get("meetingPriority"), createdBy=user["_id"], entityId=new_lead.id).to_json()
                        
                        isEventCreated = await self.calenderRepo.create(data=meeting_payload, session=session)
                        if not isEventCreated:
                            raise AppException(400, "Meeting event creation failed")
                 
                    activity = activity_payload(userId=PydanticObjectId(user["_id"]), entityType=ACTIVITY_ENTITY_TYPE.LEAD, entityId=PydanticObjectId(new_lead.id), action=ACTIVITY_ACTION.CREATED, title="create lead", metadata={"leadId": new_lead.lead_id, "leadName": new_lead.fullName or new_lead.lead_id})

                    
                    
                    is_activity = await self.activityRepo.create(data=activity, session=session)

                    if not is_activity:
                        raise AppException(400, "Activity creation failed")

                    await FastAPICache.get_backend().clear(namespace=LEAD_CACHE_NAMESPACE)
                    await FastAPICache.get_backend().clear(namespace=USER_LEAD_CACHE_NAMESPACE)

                    return new_lead.model_dump(mode="json")

                except AppException:
                    raise

                except DuplicateKeyError:
                    raise AppException(status_code=409, message="Lead ID already exist")

                except Exception as e:
                    raise AppException(status_code=500, message=f"Internal server error: {e}")
                


    @retry_transaction
    async def bulk_create(self, payload: Dict[str, Any], user: Dict[str, Any]):
        async with await self.client.start_session() as session:
            async with session.start_transaction():
                try:

                    is_admin_or_manager = await self._is_admin_or_manager(user)
                
                    leads_data = payload.get("leads", [])
                    data_tag = payload.get("dataTag", None)
                    
                    if not leads_data:
                        raise AppException(400, "Leads payload cannot be empty")

                    created_by = PydanticObjectId(user["_id"])
                    leads_to_insert: List[LeadsModel] = []
                    skipped: List[Dict[str, Any]] = []

                    hash_filters = []
                    for lead in leads_data:
                        try:
                            email = lead.get("email", "").lower()

                            if not email:
                                skipped.append({
                                    "email": lead.get("email", "N/A"),
                                    "reason": "Missing required field: email"
                                })
                                continue

                            phone = lead.get("phone", "")
                            hash_filters.append({"hashedEmail": hash_value(email)})
                            if phone:
                                hash_filters.append({"hashedPhone": hash_value(phone)})

                        except Exception as e:
                            skipped.append({
                                "email": lead.get("email", "N/A"),
                                "reason": f"Error processing: {str(e)}"
                            })

                    existing_set = set()
                    if hash_filters:
                        print(f"Checking for {len(hash_filters)} potential duplicates...")

                        existing_leads = await LeadsModel.find(
                            {"$or": hash_filters}
                        ).to_list()

                        print(f"Found {len(existing_leads)} existing leads")

                        existing_emails = {l.hashedEmail for l in existing_leads if l.hashedEmail}
                        existing_phones = {l.hashedPhone for l in existing_leads if getattr(l, "hashedPhone", None)}
                    else:
                        existing_emails, existing_phones = set(), set()

                    batch_emails, batch_phones = set(), set()

                    for lead in leads_data:
                        try:
                            email = lead.get("email", "").lower()
                            phone = lead.get("phone", "") or ""
                            project_type = lead.get("projectType", "") or ""

                            if any(s.get("email") == lead.get("email") for s in skipped):
                                continue

                            hashed_email = hash_value(email)
                            hashed_phone = hash_value(phone) if phone else None
                            
                            encrypt_email = self.encryption.encrypt_data(email)
                            encrypt_phone = self.encryption.encrypt_data(phone) if phone else None

                            duplicate = (
                                hashed_email in existing_emails
                                or hashed_email in batch_emails
                                or (hashed_phone and (hashed_phone in existing_phones or hashed_phone in batch_phones))
                            )
                            if duplicate:
                                skipped.append({
                                    "email": lead.get("email"),
                                    "phone": phone or "N/A",
                                    "projectType": project_type or "N/A",
                                    "reason": "Duplicate lead (matching email or phone)"
                                })
                                continue

                            batch_emails.add(hashed_email)
                            if hashed_phone:
                                batch_phones.add(hashed_phone)

                            lead_source = LEAD_SOURCE_TYPE.ADMIN_CREATED if is_admin_or_manager else LEAD_SOURCE_TYPE.SELF_CREATED

                            lead_data = {
                                "fullName": lead.get("fullName"),
                                "email": encrypt_email,
                                "hashedEmail": hashed_email,
                                "priority": lead.get("priority"),
                                "source": lead.get("source"),
                                "status": await LeadStatusService().resolve(lead.get("status"), session=session),
                                "lead_id": "PENDING",
                                "createdBy": created_by,
                                "leadSource": lead_source,
                            }

                            if not is_admin_or_manager:
                                now = datetime.now(timezone.utc)
                                lead_data.update({
                                    "assignedTo": [created_by],
                                    "assignedBy": created_by,
                                    "assignedAt": now,
                                    "isAssigned": True,
                                })

                            if encrypt_phone:
                                lead_data["phone"] = encrypt_phone
                            if hashed_phone:
                                lead_data["hashedPhone"] = hashed_phone
                            if project_type:
                                lead_data["projectType"] = project_type

                           
                            optional_fields = {
                                "linkedin": lead.get("linkedin"),
                                "companyName": lead.get("companyName"),
                                "city": lead.get("city"),
                                "country": lead.get("country"),
                                "postalCode": lead.get("postalCode"),
                                "language": lead.get("language"),
                                "industry": lead.get("industry"),
                                "employeeRole": lead.get("employeeRole"),
                                "employeeSeniority": lead.get("employeeSeniority"),
                                "message": lead.get("message"),
                                "membershipNotes": lead.get("membershipNotes"),
                                "dataTag": data_tag
                            }

                            for field_name, field_value in optional_fields.items():
                                if field_value is not None and field_value != "":
                                    lead_data[field_name] = field_value

                           
                            extra_fields = lead.get("extraFields")
                            if extra_fields and isinstance(extra_fields, dict) and len(extra_fields) > 0:
                                lead_data["extraFields"] = extra_fields

                            lead_doc = LeadsModel(**lead_data)
                            leads_to_insert.append(lead_doc)

                        except Exception as e:
                            print(f"Error creating lead: {str(e)}")
                            import traceback
                            traceback.print_exc()
                            skipped.append({
                                "email": lead.get("email", "N/A"),
                                "reason": f"Validation error: {str(e)}"
                            })
                            continue

                    if not leads_to_insert:
                        return {
                            "inserted": 0,
                            "skipped": len(skipped),
                            "skippedRecords": skipped,
                        }

                    generated_ids = await generate_lead_ids(count=len(leads_to_insert), session=session)
                    for doc, gen_id in zip(leads_to_insert, generated_ids):
                        doc.lead_id = gen_id

                    try:
                        await LeadsModel.insert_many(documents=leads_to_insert, session=session)
                        inserted_count = len(leads_to_insert)

                      

                        activity = activity_payload(userId=PydanticObjectId(user["_id"]), entityType=ACTIVITY_ENTITY_TYPE.LEAD, action=ACTIVITY_ACTION.CREATED, title="create bulk lead", perform=int(inserted_count))

                        is_activity = await self.activityRepo.create(data=activity, session=session)
                        if not is_activity:
                            raise AppException(400, "Activity creation failed")
                        backend = FastAPICache.get_backend()
                        await backend.clear(namespace=LEAD_CACHE_NAMESPACE)
                        await backend.clear(namespace=USER_LEAD_CACHE_NAMESPACE)

                    except Exception as e:
                        print(f"Error during bulk insert: {str(e)}")
                        import traceback
                        traceback.print_exc()
                        raise AppException(500, f"Database insertion failed: {str(e)}")

                    return {
                        "inserted": inserted_count,
                        "skipped": len(skipped),
                        "skippedRecords": skipped,
                    }

                except AppException:
                    raise

                except DuplicateKeyError as e:
                    print(f"Duplicate key error during insertion: {str(e)}")
                    raise AppException(409, "Duplicate lead detected during insertion")

                except Exception as e:
                    print(f"Unexpected error in bulk_create: {str(e)}")
                    import traceback
                    traceback.print_exc()
                    raise AppException(500, f"Internal server error: {str(e)}")

    async def bulk_lead_assign(self, payload: Dict[str, Any], user: Dict[str, Any]):
        return await self._assign_leads(payload, user, reassign=False)

    async def bulk_lead_reassign(self, payload: Dict[str, Any], user: Dict[str, Any]):
        return await self._assign_leads(payload, user, reassign=True)

    async def preview_sales_task(self, payload, user):
        require_lead_assigner(user)
        company_id = sales_company_id(user)
        assignee_id = ObjectId(payload.userId)
        assignee = await self._assignment_target(user, company_id, assignee_id, active_only=True)
        leads = await self._assignment_candidates(
            company_id, list(map(ObjectId, payload.leadIds))
        )
        return {
            "assigneeName": " ".join(filter(None, [assignee.firstName, assignee.lastName])),
            "leads": [
                {"id": str(lead["_id"]), "code": lead.get("lead_id"), "name": lead.get("fullName")}
                for lead in leads
            ],
        }

    async def assign_with_sales_tasks(self, task, user):
        payload = {"userId": task.userId, "leadsId": task.leadIds}
        try:
            return await self._assign_leads(payload, user, reassign=task.mode == "reassign", task=task)
        except DuplicateKeyError:
            # A concurrent request with this key may have committed its receipt first.
            return await self._assign_leads(payload, user, reassign=task.mode == "reassign", task=task)

    async def _assignment_target(self, user, company_id, assignee_id, *, active_only=False, session=None):
        query = {"_id": assignee_id, "deletedAt": None, "companyId": company_id}
        if active_only:
            query["status"] = USER_STATUS.ACTIVE.value
        target = await self.userRepo.find_one(query, session=session)
        if not target:
            raise AppException(404, "User not found or inactive")
        role_ids = {role.id if isinstance(role, UserRoleModel) else role.ref.id for role in target.userRole}
        roles = await UserRoleModel.get_pymongo_collection().find(
            {"_id": {"$in": list(role_ids)}, "companyId": {"$in": [company_id, None]}},
            {"code": 1, "power": 1, "status": 1, "deletedAt": 1, "permissions": 1},
            session=session,
        ).to_list(length=len(role_ids)) if role_ids else []
        if len(roles) != len(role_ids):
            raise AppException(403, "Assignee role could not be verified")
        require_lower_assignee(user, {"_id": target.id, "userRole": roles})
        if active_only:
            permission_ids = []
            for role in roles:
                if not is_active_role(role):
                    continue
                for ref in role.get("permissions") or []:
                    ref_id = str(ref.id if isinstance(ref, DBRef) else ref)
                    if ObjectId.is_valid(ref_id):
                        permission_ids.append(ObjectId(ref_id))
            permission_codes = await PermissionRepository().get_permissions_code(
                permission_ids, session=session, active_only=True
            )
            if "lead:read" not in permission_codes:
                raise AppException(403, "The selected user needs permission to view leads before they can receive Sales tasks")
        return target

    async def _assignment_candidates(self, company_id, ids, session=None):
        return await LeadsModel.get_pymongo_collection().find(
            live_lead_filter({"_id": {"$in": ids}, "companyId": company_id}),
            {"lead_id": 1, "fullName": 1, "assignedTo": 1, "isAssigned": 1},
            session=session,
        ).to_list(length=len(ids))

    @retry_transaction
    async def _assign_leads(self, payload, user, *, reassign, task=None):
        require_lead_assigner(user)
        if not payload.get("userId") or not payload.get("leadsId"):
            raise AppException(400, "An assignee and at least one lead are required")

        try:
            assignee_id = ObjectId(payload["userId"])
            lead_ids = list(dict.fromkeys(ObjectId(value) for value in payload["leadsId"]))
        except (InvalidId, TypeError):
            raise AppException(400, "Invalid assignee or lead ID")

        company_id = sales_company_id(user) if task else ObjectId(user["companyId"])
        actor_id = ObjectId(user["_id"])
        operation = "reassigned" if reassign else "assigned"
        receipt_id = None
        fingerprint = None
        if task:
            receipt_id = f"{company_id}:{actor_id}:{task.requestId}"
            selection = task.model_dump(mode="json", exclude={"requestId"})
            selection["leadIds"] = sorted(map(str, lead_ids))
            fingerprint = hashlib.sha256(json.dumps(selection, sort_keys=True).encode()).hexdigest()

        async with await self.client.start_session() as session:
            async with session.start_transaction():
                if receipt_id:
                    receipt = await task_requests_collection().find_one({"_id": receipt_id}, session=session)
                    if receipt:
                        if receipt["selection"] != fingerprint:
                            raise AppException(409, "This task request was already submitted with different details")
                        return receipt["result"]

                await self._assignment_target(
                    user, company_id, assignee_id, active_only=task is not None, session=session
                )
                leads = {
                    lead["_id"]: lead for lead in await self._assignment_candidates(company_id, lead_ids, session)
                }
                valid_ids, skipped = [], []
                for lead_id in lead_ids:
                    lead = leads.get(lead_id)
                    reason = self._assignment_skip_reason(lead, assignee_id, reassign)
                    if reason:
                        skipped.append({
                            "leadId": str(lead_id), "lead_id": lead.get("lead_id", "N/A") if lead else "N/A",
                            "reason": reason,
                        })
                    else:
                        valid_ids.append(lead_id)

                result = {operation: len(valid_ids), "skipped": len(skipped), "skippedRecords": skipped}
                now = datetime.now(timezone.utc)
                if valid_ids:
                    await self._write_assignment(
                        company_id, actor_id, assignee_id, valid_ids, now, reassign, session
                    )
                    if task:
                        await tasks_collection().insert_many([
                            {
                                "companyId": company_id, "leadId": lead_id, "assigneeId": assignee_id,
                                "createdBy": actor_id, "title": task.title, "instructions": task.instructions,
                                "dueDate": task.dueDate.isoformat(), "assignedAt": now, "updatedAt": now,
                                "status": "pending",
                            }
                            for lead_id in valid_ids
                        ], session=session)
                if task:
                    result["tasksCreated"] = len(valid_ids)
                    await task_requests_collection().insert_one({
                        "_id": receipt_id, "selection": fingerprint, "result": result, "createdAt": now,
                    }, session=session)

        if valid_ids:
            try:
                backend = FastAPICache.get_backend()
                await backend.clear(namespace=LEAD_CACHE_NAMESPACE)
                await backend.clear(namespace=USER_LEAD_CACHE_NAMESPACE)
            except Exception:
                logging.getLogger(__name__).warning("Could not invalidate lead assignment caches", exc_info=True)
        return result

    @staticmethod
    def _assignment_skip_reason(lead, assignee_id, reassign):
        if not lead:
            return "Lead not found or deleted"
        assigned = lead.get("assignedTo") or []
        if reassign and (not lead.get("isAssigned") or not assigned):
            return "Lead is not assigned yet — use bulk assign instead"
        for ref in assigned:
            ref_id = ref.get("$id") if isinstance(ref, dict) else getattr(ref, "id", ref)
            if str(ref_id) == str(assignee_id):
                return "Lead is already assigned to this user" if reassign else "User already assigned to this lead"
        return None

    async def _write_assignment(self, company_id, actor_id, assignee_id, ids, now, reassign, session):
        assignee = DBRef("users", assignee_id)
        fields = {
            "assignedBy": DBRef("users", actor_id), "assignedAt": now, "isAssigned": True, "updatedAt": now,
        }
        update = {"$set": fields}
        if reassign:
            fields["assignedTo"] = [assignee]
        else:
            update["$addToSet"] = {"assignedTo": assignee}

        updated = await LeadsModel.get_pymongo_collection().update_many(
            live_lead_filter({"_id": {"$in": ids}, "companyId": company_id}), update, session=session
        )
        if updated.matched_count != len(ids):
            raise AppException(409, "Lead assignments changed. Refresh and try again.")
        if reassign:
            await cancel_pending_tasks(company_id, ids, now, session, keep_assignee=assignee_id)

        operation = "reassign" if reassign else "assign"
        activity = activity_payload(
            userId=actor_id, entityType=ACTIVITY_ENTITY_TYPE.LEAD, action=ACTIVITY_ACTION.UPDATED,
            title=f"bulk {operation} leads", perform=len(ids),
            metadata={f"{operation}edTo": str(assignee_id), f"{operation}edLeads": list(map(str, ids))},
        )
        if not await self.activityRepo.create(data=activity, session=session):
            raise AppException(400, "Activity creation failed")

    async def bulk_clear_assign(self, payload: Dict[str, Any], user: Dict[str, Any]):
        require_lead_assigner(user)
        async with await self.client.start_session() as session:
            async with session.start_transaction():
                try:

                    lead_ids_str = payload.get("leadsIds", [])

                    if not lead_ids_str:
                        raise AppException(400, "leadsId cannot be empty")

                    try:
                        lead_object_ids = [PydanticObjectId(lid) for lid in lead_ids_str]
                    except Exception:
                        raise AppException(400, "One or more leadIds are invalid")

                    admin_object_id = PydanticObjectId(user["_id"])

                    collection = LeadsModel.get_pymongo_collection()

                    existing_leads = await collection.find(
                        {
                            "_id": {"$in": lead_object_ids},
                            "companyId": PydanticObjectId(user["companyId"]),
                            **live_lead_filter(),
                        },
                        {"_id": 1, "lead_id": 1, "isAssigned": 1, "assignedTo": 1},
                        session=session
                    ).to_list(length=None)

                    found_ids = {doc["_id"] for doc in existing_leads}
                    not_found_ids = [
                        str(lid) for lid in lead_object_ids if lid not in found_ids
                    ]

                    skipped: List[Dict[str, Any]] = []
                    valid_lead_ids: List[PydanticObjectId] = []

                    for lead in existing_leads:
                        lead_str_id = str(lead["_id"])
                        lead_display_id = lead.get("lead_id", "N/A")

                        is_assigned = lead.get("isAssigned", False)
                        assigned_to_list = lead.get("assignedTo") or []

                        if not is_assigned or not assigned_to_list:
                            skipped.append({
                                "leadId": lead_str_id,
                                "lead_id": lead_display_id,
                                "reason": "Lead is not assigned to any user"
                            })
                            continue

                        valid_lead_ids.append(lead["_id"])

                    for lid in not_found_ids:
                        skipped.append({
                            "leadId": lid,
                            "lead_id": "N/A",
                            "reason": "Lead not found or deleted"
                        })

                    if not valid_lead_ids:
                        return {
                            "cleared": 0,
                            "skipped": len(skipped),
                            "skippedRecords": skipped
                        }

                    await collection.update_many(
                        live_lead_filter({"_id": {"$in": valid_lead_ids}, "companyId": ObjectId(user["companyId"])}),
                        {
                            "$set": {
                                "assignedTo": [],
                                "assignedBy": None,
                                "assignedAt": None,
                                "isAssigned": False,
                                "updatedAt": datetime.now(timezone.utc)
                            }
                        },
                        session=session
                    )

                    await cancel_pending_tasks(
                        ObjectId(user["companyId"]), valid_lead_ids, datetime.now(timezone.utc), session
                    )
                    cleared_count = len(valid_lead_ids)

                    activity = activity_payload(
                        userId=admin_object_id,
                        entityType=ACTIVITY_ENTITY_TYPE.LEAD,
                        action=ACTIVITY_ACTION.UPDATED,
                        title="bulk clear assign leads",
                        perform=cleared_count,
                        metadata={
                            "clearedLeads": [str(lid) for lid in valid_lead_ids]
                        }
                    )
                    is_activity = await self.activityRepo.create(data=activity, session=session)
                    if not is_activity:
                        raise AppException(400, "Activity creation failed")

                    backend = FastAPICache.get_backend()
                    await backend.clear(namespace=LEAD_CACHE_NAMESPACE)
                    await backend.clear(namespace=USER_LEAD_CACHE_NAMESPACE)

                    return {
                        "cleared": cleared_count,
                        "skipped": len(skipped),
                        "skippedRecords": skipped
                    }

                except AppException:
                    raise

                except Exception as e:
                    import traceback
                    traceback.print_exc()
                    raise AppException(status_code=500, message=f"Internal server error: {e}")           

    async def get_all(self, filters: Dict[str, Any], user: Dict[str, Any]):
        try:
            is_admin_or_manager = await self._is_admin_or_manager(user)
            user_object_id = PydanticObjectId(user["_id"])

            query: Dict[str, Any] = {}
            and_conditions: List[Dict[str, Any]] = []

            # Normal users/agents can ONLY see leads assigned to them.
            # Managers and Admins see all leads in the company.
            if not is_admin_or_manager:
                query["isAssigned"] = True
                and_conditions.append({
                    "$or": [
                        {"assignedTo.$id": user_object_id},
                        {"assignedTo": user_object_id},
                    ]
                })

            page = filters.get("page") or 1
            limit = filters.get("limit") or 10

            if "status" in filters:
                query.update({"status": filters["status"]})

            if "connectStatus" in filters:
                query.update({"connectStatus": filters["connectStatus"]})

            if "engagementStatus" in filters:
                query.update({"connectStatus": filters["engagementStatus"]})

            # Pre-sales pipeline: only fetch active leads so closed / converted /
            # disqualified leads are never downloaded (subset of the UI's own filter).
            if filters.get("pipeline") == "active":
                pipeline_statuses = await LeadStatusService().statuses()
                excluded_status_keys = {
                    SALES_STATUS.DELETE.value,
                    "won", "closed_won", "lost", "closed_lost",
                }
                excluded_status_keys.update(
                    s["key"] for s in pipeline_statuses if s.get("type") == "final"
                )
                query["status"] = {"$nin": sorted(excluded_status_keys)}
                query["inDeal"] = {"$ne": True}
                query["disqualifiedAt"] = None

            if "leadid" in filters:
                query.update({"lead_id": {"$regex": re.escape(filters["leadid"]), "$options": "i"}})

            if "tag" in filters:
                query.update({"dataTag": {"$regex": filters["tag"], "$options": "i"}})

            if "name" in filters:
                query.update({"fullName": {"$regex": filters["name"], "$options": "i"}})

            if "priority" in filters:
                query.update({"priority": filters["priority"]})

            if "source" in filters and filters["source"] != "all":
                query.update({"source": {"$regex": filters["source"], "$options": "i"}})

            if "type" in filters:
                query.update({"projectType": {"$regex": filters["type"], "$options": "i"}})

            if is_admin_or_manager and "assignee" in filters and ObjectId.is_valid(str(filters["assignee"])):
                assignee_oid = PydanticObjectId(filters["assignee"])
                and_conditions.append({
                    "$or": [
                        {"assignedTo.$id": assignee_oid},
                        {"assignedTo": assignee_oid},
                    ]
                })

            if "search" in filters and filters["search"]:
                regex = {"$regex": re.escape(filters["search"]), "$options": "i"}

                search_query = {"$or" : [
                    {"fullName" : regex},
                    {"lead_id": regex},
                    {"source": regex},
                    {"tag": regex},
                    {"dataTag": regex},
                    {"companyName": regex},
                    {"city": regex},
                    {"type": regex}]}

                and_conditions.append(search_query)

         
            if "fromDate" in filters or "toDate" in filters:
                date_filter = {}
                if "fromDate" in filters:
                    try:
                        from_dt = datetime.fromisoformat(str(filters["fromDate"]))
                        from_dt = from_dt.replace(hour=0, minute=0, second=0, microsecond=0, tzinfo=timezone.utc)
                        date_filter["$gte"] = from_dt
                    except (ValueError, TypeError):
                        raise AppException(400, "Invalid fromDate format. Use ISO format: YYYY-MM-DD")

                if "toDate" in filters:
                    try:
                        to_dt = datetime.fromisoformat(str(filters["toDate"]))
                        to_dt = to_dt.replace(hour=23, minute=59, second=59, microsecond=999999, tzinfo=timezone.utc)
                        date_filter["$lte"] = to_dt
                    except (ValueError, TypeError):
                        raise AppException(400, "Invalid toDate format. Use ISO format: YYYY-MM-DD")

                if date_filter:
                    query.update({"createdAt": date_filter})
    
            if is_admin_or_manager:
                creator_filter_id = filters.get("userid") or filters.get("createdBy")
                if creator_filter_id:
                    if not ObjectId.is_valid(str(creator_filter_id)):
                        raise AppException(400, "Invalid userId")
                    creator_oid = PydanticObjectId(creator_filter_id)
                    and_conditions.append({
                        "$or": [
                            {"createdBy.$id": creator_oid},
                            {"createdBy": creator_oid},
                        ]
                    })
            
            if "isAssigned" in filters:
                is_assigned_val = filters["isAssigned"]

                if is_assigned_val is True or str(is_assigned_val).lower() == "true":
                    query.update({
                        "isAssigned": True,
                        "assignedTo": {"$exists": True, "$ne": []}
                    })

            if and_conditions:
                query["$and"] = and_conditions

            query = live_lead_filter(query)

            from enum import Enum
            def serialize_for_cache(v):
                if isinstance(v, PydanticObjectId):
                    return str(v)
                elif isinstance(v, datetime):
                    return v.isoformat()
                elif isinstance(v, Enum):
                    return v.value
                elif isinstance(v, list):
                    return [serialize_for_cache(i) for i in v]
                elif isinstance(v, dict):
                    return {nk: serialize_for_cache(nv) for nk, nv in v.items()}
                return v

            cache_query = {k: serialize_for_cache(v) for k, v in query.items()}
            # Bump the list-cache shape after updating visibility rules, so older
            # cached lead values cannot survive.
            cache_query["callTimelineFollowUpVersion"] = 7
            cache_query["listOrderVersion"] = 2

            key = cache_key_generator_with_id(
                prefix=LEAD_CACHE_NAMESPACE,
                filters=cache_query,
                page=int(page),
                limit=int(limit),
                userId=user["_id"],
            )

            cache = await FastAPICache.get_backend().get(key)

            if cache:
                cached_data = json.loads(cache)
                # Invalidate old cached responses that don't have the 'campaign' field
                first_lead = (cached_data.get("data") or [None])[0]
                if first_lead is not None and "campaign" not in first_lead:
                    # Stale cache — fall through to re-fetch
                    pass
                else:
                    return _sanitize_lead_response(cached_data)

           
         
            result = await self.repo.get_all(
                page=int(page),
                limit=int(limit),
                filters=query,
                populate=["createdBy", "updatedBy", "assignedTo"],
                sort=["-updatedAt", "-createdAt", "-_id"]
            )

            if not result:
                raise AppException(404, "Leads data not found")

            # Fast-path when there are 0 matching leads: skip status, count,
            # decryption, activity, and campaign lookups so empty views return immediately.
            if not result.get("data") and int(result.get("total") or 0) == 0:
                result["finalCount"] = 0
                result["ongoingCount"] = 0
                result = _sanitize_lead_response(
                    jsonable_encoder(result, exclude={"hashedEmail", "hashedPhone"})
                )
                await FastAPICache.get_backend().set(
                    key=key, value=json.dumps(result), expire=300
                )
                return result

            statuses = await LeadStatusService().statuses()
            final_keys = [s["key"] for s in statuses if s["type"] == "final"]
            ongoing_keys = [s["key"] for s in statuses if s["type"] == "ongoing"]
            final_count, ongoing_count = await asyncio.gather(
                LeadsModel.find({"$and": [query, {"status": {"$in": final_keys}}]}).count(),
                LeadsModel.find({"$and": [query, {"status": {"$in": ongoing_keys}}]}).count(),
            )
            result["finalCount"] = final_count
            result["ongoingCount"] = ongoing_count

           

            result = _sanitize_lead_response(
                jsonable_encoder(result, exclude={"hashedEmail", "hashedPhone"})
            )

            for item in result["data"]:
                if item.get("email"):
                    item["email"] = encryptor.decrypt_data(item["email"])
                if item.get("phone"):
                    item["phone"] = encryptor.decrypt_data(item["phone"])

            # The latest call or engagement update is the canonical source for
            # status and follow-up time. Include web engagement updates so an
            # older call cannot overwrite a newer status change in the table.
            try:
                lead_oids = [ObjectId(item["id"]) for item in result["data"] if item.get("id")]
                if lead_oids:
                    call_activities = await ActivityModel.get_pymongo_collection().find(
                        {
                            "companyId": PydanticObjectId(user["companyId"]),
                            "entityType": ACTIVITY_ENTITY_TYPE.LEAD.value,
                            "entityId": {"$in": lead_oids},
                            "action": {"$in": [
                                ACTIVITY_ACTION.CALL_MADE.value,
                                ACTIVITY_ACTION.UPDATE_LEAD_CONNECTION_STATUS.value,
                            ]},
                        },
                        {"entityId": 1, "metadata": 1},
                        sort=[("createdAt", -1), ("_id", -1)],
                    ).to_list(length=len(lead_oids) * 20)

                    latest_call_by_lead: Dict[str, Dict[str, Any]] = {}
                    for activity in call_activities:
                        lead_key = str(activity.get("entityId") or "")
                        if lead_key and lead_key not in latest_call_by_lead:
                            latest_call_by_lead[lead_key] = activity.get("metadata") or {}

                    for item in result["data"]:
                        metadata = latest_call_by_lead.get(item.get("id", ""))
                        if not metadata:
                            continue
                        connect_status = metadata.get("connectStatus")
                        if connect_status:
                            item["connectStatus"] = connect_status
                            item["followUpAt"] = (
                                metadata.get("followUpAt")
                                if connect_status == "follow_up"
                                else None
                            )
            except Exception as call_enrich_err:
                print(f"[Call follow-up enrich warning] {call_enrich_err}")

            # ── Enrich leads with campaign name ──────────────────────────────
            try:
                def _ref_id(ref):
                    if ref is None:
                        return None
                    if isinstance(ref, dict):
                        return ref.get("$id") or ref.get("id")
                    return getattr(ref, "id", ref)

                lead_oids = [ObjectId(item["id"]) for item in result["data"] if item.get("id")]
                lead_campaign_map: Dict[str, str] = {}
                if lead_oids:
                    cl_col = CampaignLeadModel.get_pymongo_collection()
                    cl_docs = await cl_col.find(
                        {"leadId.$id": {"$in": lead_oids}},
                        {"leadId": 1, "campaignId": 1},
                    ).to_list(length=None)

                    campaign_oids = list({
                        _ref_id(d.get("campaignId")) for d in cl_docs if _ref_id(d.get("campaignId"))
                    })
                    camp_names: Dict[str, str] = {}
                    if campaign_oids:
                        camp_docs = await CampaignModel.get_pymongo_collection().find(
                            {
                                "_id": {"$in": campaign_oids}, "deletedAt": None,
                                "status": {"$ne": "deleted"},
                            }, {"name": 1}
                        ).to_list(length=None)
                        camp_names = {str(c["_id"]): c.get("name") for c in camp_docs}

                    for d in cl_docs:
                        lid = _ref_id(d.get("leadId"))
                        cid = _ref_id(d.get("campaignId"))
                        cname = camp_names.get(str(cid)) if cid else None
                        if lid and cname and str(lid) not in lead_campaign_map:
                            lead_campaign_map[str(lid)] = cname

                for item in result["data"]:
                    item["campaign"] = lead_campaign_map.get(item.get("id", ""), None)
            except Exception as enrich_err:
                print(f"[Campaign Enrich Warning] {enrich_err}")
                for item in result["data"]:
                    item.setdefault("campaign", None)
            # ─────────────────────────────────────────────────────────────────

            # ── Enrich each lead with call count & talk-time summary ──────────
            try:
                from app.services.call_summary_service import empty_call_summary, get_call_summaries_for_leads
                call_map = await get_call_summaries_for_leads([item.get("id") for item in result["data"]])
                for item in result["data"]:
                    item["callSummary"] = call_map.get(str(item.get("id", "")), empty_call_summary())
            except Exception as call_err:
                print(f"[Call Summary Enrich Warning] {call_err}")
                for item in result["data"]:
                    item.setdefault("callSummary", None)
            # ─────────────────────────────────────────────────────────────────

            await FastAPICache.get_backend().set(
                key=key, value=json.dumps(result), expire=300
            )

            return result

        except AppException as e:
            raise e

        except Exception as e:
            raise AppException(status_code=500, message=f"Internal server error: {e}")



    async def get_all_by_user(self, filters: Dict[str, Any], user: Dict[str, Any]):
        try:

            page = filters.get("page") or 1
            limit = filters.get("limit") or 10

            query = {}

            query.update({"createdBy.$id": PydanticObjectId(user["_id"])})

            if "status" in filters:
                query.update({"status": filters["status"]})

            if "leadid" in filters:
                query.update({"lead_id": filters["leadid"]})

            if "priority" in filters:
                query.update({"priority": filters["priority"]})

            if "source" in filters:
                query.update({"source": filters["source"]})

            if "type" in filters:
                query.update({"projectType": filters["type"]})

            query = live_lead_filter(query)
            cache_query = {
                k: str(v) if isinstance(v, PydanticObjectId) else v
                for k, v in query.items()
            }

            cache_query["listOrderVersion"] = 2
            key = cache_key_generator_with_id(
                prefix=USER_LEAD_CACHE_NAMESPACE,
                filters=cache_query,
                page=int(page),
                limit=int(limit),
                userId=user["_id"],
            )

            cache = await FastAPICache.get_backend().get(key)

            if cache:
                return json.loads(cache)

            result = await self.repo.get_all(
                page=int(page), limit=int(limit), filters=query, sort=["-updatedAt", "-createdAt", "-_id"]
            )

            if not result:
                raise AppException(404, "Leads data not found")

            result = _sanitize_lead_response(
                jsonable_encoder(result, exclude={"hashedEmail", "hashedPhone"})
            )

            for item in result["data"]:
                if item.get("email"):
                    item["email"] = encryptor.decrypt_data(item["email"])
                phone = item.get("phone")
                if phone:
                    item["phone"] = encryptor.decrypt_data(item["phone"])

            await FastAPICache.get_backend().set(
                key=key, value=json.dumps(result), expire=300
            )

            return result

        except AppException:
            raise

        except Exception as e:
            raise AppException(status_code=500, message=f"Internal server error: {e}")

    async def get_won_leads(self, filters: Dict[str, Any], user: Dict[str, Any]):
        try:

            is_admin = validate_admin_company_admin(user["userRole"])

            if not is_admin:
                raise AppException(403, "Unauthorized, only super admin can access")

            page = filters.get("page") or 1
            limit = filters.get("limit") or 10

            query = live_lead_filter({"status": {"$in": await LeadStatusService().keys("final")}})

            if "leadid" in filters:
                query.update({"lead_id": filters["leadid"]})

            if "priority" in filters:
                query.update({"priority": filters["priority"]})

            if "source" in filters:
                query.update({"source": filters["source"]})

            if "type" in filters:
                query.update({"projectType": filters["type"]})

            result = await self.repo.get_all(
                page=int(page),
                limit=int(limit),
                filters=query,
                populate=["createdBy", "updatedBy"],
                sort=["-updatedAt", "-createdAt", "-_id"],
            )

            if not result:
                raise AppException(404, "Leads data not found")

            result = _sanitize_lead_response(
                jsonable_encoder(result, exclude={"hashedEmail", "hashedPhone"})
            )

            for item in result["data"]:
                if item.get("email"):
                    item["email"] = encryptor.decrypt_data(item["email"])
                if item.get("phone"):
                    item["phone"] = encryptor.decrypt_data(item["phone"])

            try:
                from app.services.call_summary_service import empty_call_summary, get_call_summaries_for_leads
                call_map = await get_call_summaries_for_leads([item.get("id") for item in result["data"]])
                for item in result["data"]:
                    item["callSummary"] = call_map.get(str(item.get("id", "")), empty_call_summary())
            except Exception:
                for item in result["data"]:
                    item.setdefault("callSummary", None)

            return result

        except AppException:
            raise

        except Exception as e:
            raise AppException(status_code=500, message=f"Internal server error: {e}")

    async def get_by_id(self, id: str, user: Dict[str, Any]):
        try:
            
            if not ObjectId.is_valid(id):
                raise AppException(400, "Invalid lead object id")
           
            result = await self.repo.find_one(
                live_lead_filter({"_id": PydanticObjectId(id)}),
                populate=["createdBy", "updatedBy", "assignedTo"],
            )

            if not result:
                raise AppException(404, "Lead data not found")
            

            is_admin_or_manager = await self._is_admin_or_manager(user)
            is_assigner = False

            result = result.model_dump(
                mode="json", exclude={"hashedEmail"}
            )
            result = _sanitize_lead_response(result)

            for item in result.get("assignedTo") or []:
                if str(item.get("id")) == str(user["_id"]):
                    is_assigner = True

            if not is_admin_or_manager and not (result.get("isAssigned") and is_assigner):
                raise AppException(
                    403, "Unauthorized, only admin, manager, or assigned user can access lead data"
                )

            if result.get("email"):
                result["email"] = decrypt_safe(result["email"])
            phone = result.get("phone")
            
            if phone:
                result["phone"] = decrypt_safe(result["phone"])
            organization_id = result.get("organizationId")
            person_id = result.get("personId")
            organization = (
                await OrganizationModel.find_one({"_id": PydanticObjectId(organization_id), "deletedAt": None})
                if organization_id and ObjectId.is_valid(str(organization_id))
                else None
            )
            person = (
                await PersonModel.find_one({"_id": PydanticObjectId(person_id), "deletedAt": None})
                if person_id and ObjectId.is_valid(str(person_id))
                else None
            )
            result["organization"] = serialize_organization(organization)
            result["person"] = serialize_person(person, organization)

            try:
                from app.services.call_summary_service import empty_call_summary, get_call_summaries_for_leads
                call_map = await get_call_summaries_for_leads([result.get("id")])
                result["callSummary"] = call_map.get(str(result.get("id", "")), empty_call_summary())
            except Exception:
                result["callSummary"] = None

            return result

        except AppException:
            raise

        except Exception as e:
            raise AppException(status_code=500, message=f"Internal server error: {e}")

    @retry_transaction
    async def update(
        self, leadId: str, payload: Dict[str, Any], user: Dict[str, Any]
    ) -> bool:
        async with await self.client.start_session() as session:
            async with session.start_transaction():
                try:
                    if not ObjectId.is_valid(leadId):
                        raise AppException(400, "Invalid lead id")

                    is_admin_or_manager = await self._is_admin_or_manager(user)
                    is_assigner = False

                    if not payload:
                        raise AppException(400, "Updated data not found")

                    lead = await self.repo.find_by_id(
                        PydanticObjectId(leadId), populate=["createdBy", "assignedTo"], session=session
                    )

                    if not lead:
                        raise AppException(404, "Lead not found")
                    
                    previous_status = lead.status
                    new_status = payload.get("status")
                    if new_status:
                        payload["status"] = await LeadStatusService().resolve(new_status, session=session)
                    if new_status in DELETED_STATUSES:
                        raise AppException(400, "Action denied, can not set status delete")
                    
                    
                    if lead.status in DELETED_STATUSES or getattr(lead, "deletedAt", None) is not None:
                        raise AppException(400, "Action denied, Lead is deleted")

                    for item in lead.assignedTo or []:
                        if str(item.id) == str(user["_id"]):
                            is_assigner = True

                    if not is_admin_or_manager and not (lead.isAssigned and is_assigner):
                        raise AppException(
                            403, "Unauthorized, only admin, manager, or assigned user can access this"
                        )

                    payload = payload.copy()
                    cnpj = payload.pop("cnpj", None)
                    for rel_key in ("organizationId", "personId"):
                        if rel_key in payload:
                            raw_rel = payload[rel_key]
                            if raw_rel and ObjectId.is_valid(str(raw_rel)):
                                payload[rel_key] = PydanticObjectId(str(raw_rel))
                            else:
                                payload[rel_key] = None

                    for key, val in payload.items():
                        if key == "status" and not val:
                            continue
                        if key == "email":
                            if val:
                                normalized_email = str(val).strip().lower()
                                # The LeadsModel save hook encrypts this field.
                                lead.email = normalized_email
                                lead.hashedEmail = hash_value(normalized_email)
                            else:
                                lead.email = None
                                lead.hashedEmail = None
                            continue
                        if key == "phone":
                            if val:
                                normalized_phone = str(val).strip()
                                # The LeadsModel save hook encrypts this field.
                                lead.phone = normalized_phone
                                lead.hashedPhone = hash_value(normalized_phone)
                            else:
                                lead.phone = None
                                lead.hashedPhone = None
                            continue
                        setattr(lead, key, val)

                    organization, person = await CommercialRelationshipService().ensure_for_lead(
                        lead, user["_id"], session=session, cnpj=cnpj
                    )
                    if person:
                        person_dirty = False
                        if "email" in payload:
                            person.email = encrypt_safe(lead.email.lower()) if lead.email else None
                            person.hashedEmail = lead.hashedEmail
                            person_dirty = True
                        if "phone" in payload:
                            person.phone = encrypt_safe(lead.phone) if lead.phone else None
                            person.hashedPhone = lead.hashedPhone
                            person_dirty = True
                        if person_dirty:
                            person.updatedAt = datetime.now(timezone.utc)
                            await person.save(session=session)
                    if organization:
                        lead.organizationId = organization.id
                    if person:
                        lead.personId = person.id

                    # lead.updatedBy = ObjectId(user["_id"])
                    lead.updatedAt = datetime.now(timezone.utc)

                    await lead.save(session=session)

                    activity = activity_payload(userId=PydanticObjectId(user["_id"]), entityType=ACTIVITY_ENTITY_TYPE.LEAD, entityId=PydanticObjectId(lead.id), action=ACTIVITY_ACTION.UPDATED, title="update lead", metadata={"leadId": lead.lead_id, "leadName": lead.fullName or lead.lead_id, **({"status": lead.status} if lead.status != previous_status else {})})

                    is_activity = await self.activityRepo.create(data=activity, session=session)

                    if not is_activity:
                        raise AppException(400, "Activity log failed")

                except AppException:
                    raise

                except Exception as e:
                    raise AppException(status_code=500, message=f"Internal server error: {e}")

        await FastAPICache.get_backend().clear(namespace=LEAD_CACHE_NAMESPACE)
        await FastAPICache.get_backend().clear(namespace=USER_LEAD_CACHE_NAMESPACE)
        return True

    @retry_transaction
    async def update_status(self, leadId:str, user:Dict[str, Any], payload: Dict[str, Any]):
        async with await self.client.start_session() as session:
            async with session.start_transaction():
        
                try:
                    if not ObjectId.is_valid(leadId):
                        raise AppException(400, "Invalid lead object id")
                    
                    is_admin_or_manager = await self._is_admin_or_manager(user)
                    is_assigner = False
                   
                    lead = await self.repo.find_by_id(
                        PydanticObjectId(leadId), session=session
                    )

                    if not lead:
                        raise AppException(404, "Lead data not found")
                    
                    if payload["status"] in DELETED_STATUSES:
                        raise AppException(400, "Action denied, can not set status delete")
                    
                    
                    if lead.status in DELETED_STATUSES or getattr(lead, "deletedAt", None) is not None:
                        raise AppException(400, "Action denied, Lead is deleted")
                    if lead.status == "disqualified":
                        raise AppException(400, "Disqualified leads cannot be moved through the pipeline")

                    for item in lead.assignedTo or []:
                        assigned_id = getattr(getattr(item, "ref", None), "id", None) or getattr(item, "id", None)
                        if str(assigned_id) == str(user["_id"]):
                            is_assigner = True

                    if not is_admin_or_manager and not (lead.isAssigned and is_assigner):
                        raise AppException(403, "Permission denied, only admin, manager, or assigned person can access it")
                    

                    
                    resolved_status = await LeadStatusService().resolve(payload["status"], session=session)
                    now = datetime.now(timezone.utc)

                    updated = await self.repo.update(
                        id=PydanticObjectId(leadId),
                        data={"status": resolved_status, "updatedAt": now},
                        session=session,
                    )
                    if not updated:
                        raise AppException(400, "Failed to update lead status")

                    lead.status = resolved_status
                    lead.updatedAt = now

                    activity = activity_payload(userId=PydanticObjectId(user["_id"]), entityType=ACTIVITY_ENTITY_TYPE.LEAD.value, entityId=PydanticObjectId(lead.id), action=ACTIVITY_ACTION.UPDATED.value, title="update lead status", metadata={"leadId": lead.lead_id, "leadName": lead.fullName, "status": lead.status})

                    is_activity = await self.activityRepo.create(data=activity, session=session)

                    if not is_activity:
                        raise AppException(400, "Activity log failed")

                    result = {"status": resolved_status, "fullName": lead.fullName, "lead_id": lead.lead_id}

                except AppException as e:
                    raise e

                except Exception as e:
                    raise AppException(status_code=500, message=f"Internal server error: {e}")

        for namespace in (LEAD_CACHE_NAMESPACE, USER_LEAD_CACHE_NAMESPACE):
            try:
                await FastAPICache.get_backend().clear(namespace=namespace)
            except Exception:
                logging.getLogger(__name__).warning("Could not invalidate lead cache: %s", namespace)
        return result

    @retry_transaction
    async def disqualify(self, leadId: str, reason: str, user: Dict[str, Any]):
        async with await self.client.start_session() as session:
            async with session.start_transaction():
                if not ObjectId.is_valid(leadId):
                    raise AppException(400, "Invalid lead object id")
                lead = await self.repo.find_by_id(PydanticObjectId(leadId), populate=["assignedTo"])
                if not lead:
                    raise AppException(404, "Lead data not found")
                if lead.status in DELETED_STATUSES or getattr(lead, "deletedAt", None) is not None:
                    raise AppException(400, "Action denied, Lead is deleted")
                if lead.inDeal:
                    raise AppException(400, "A lead already converted to a deal cannot be disqualified")
                is_admin_or_manager = await self._is_admin_or_manager(user)
                is_assignee = any(str(item.id) == str(user["_id"]) for item in lead.assignedTo or [])
                if not is_admin_or_manager and not (lead.isAssigned and is_assignee):
                    raise AppException(403, "Permission denied, only admin, manager, or assigned person can access it")
                now = datetime.now(timezone.utc)
                data = {"status": "disqualified", "disqualifiedReason": reason.strip(), "disqualifiedAt": now, "disqualifiedBy": PydanticObjectId(user["_id"]), "updatedAt": now}
                updated = await self.repo.update(id=PydanticObjectId(leadId), data=data, session=session)
                if not updated:
                    raise AppException(400, "Failed to disqualify lead")
                lead.status = "disqualified"
                lead.disqualifiedReason = reason.strip()
                lead.disqualifiedAt = now
                activity = activity_payload(userId=PydanticObjectId(user["_id"]), entityType=ACTIVITY_ENTITY_TYPE.LEAD.value, entityId=PydanticObjectId(lead.id), action=ACTIVITY_ACTION.UPDATED.value, title="disqualified lead", metadata={"leadId": lead.lead_id, "leadName": lead.fullName, "reason": reason.strip()})
                if not await self.activityRepo.create(data=activity, session=session):
                    raise AppException(400, "Activity log failed")
                await FastAPICache.get_backend().clear(namespace=LEAD_CACHE_NAMESPACE)
                await FastAPICache.get_backend().clear(namespace=USER_LEAD_CACHE_NAMESPACE)
                return _sanitize_lead_response(lead.model_dump(mode="json"))


    async def update_connect_status(self, leadId:str, user:Dict[str, Any], payload: Dict[str, Any]):
        async with await self.client.start_session() as session:
            async with session.start_transaction():
        
                try:
                    if not ObjectId.is_valid(leadId):
                        raise AppException(400, "Invalid lead object id")
                    
                    
                    is_admin_or_manager = await self._is_admin_or_manager(user)
                    is_assigner = False

                    lead = await self.repo.find_by_id(
                        PydanticObjectId(leadId), populate=["createdBy", "assignedTo"], session=session
                    )

                    if not lead:
                        raise AppException(404, "Lead data not found")
                    
                    if payload["status"] in DELETED_STATUSES:
                        raise AppException(400, "Action denied, can not set status delete")
                    
                    
                    if lead.status in DELETED_STATUSES or getattr(lead, "deletedAt", None) is not None:
                        raise AppException(400, "Action denied, Lead is deleted")

                    for item in lead.assignedTo or []:
                        assigned_id = getattr(getattr(item, "ref", None), "id", None) or getattr(item, "id", None)
                        if str(assigned_id) == str(user["_id"]):
                            is_assigner = True

                    if not is_admin_or_manager and not (lead.isAssigned and is_assigner):
                        raise AppException(403, "Permission denied, only admin, manager, or assigned person can access it")
                    
                    
                    connect_status = payload["status"]
                    previous_follow_up_owner_id = lead.followUpOwnerId
                    follow_up_at = None
                    follow_up_in = payload.get("followUpIn")
                    scheduled_statuses = ("follow_up", "meeting_scheduled")
                    if connect_status in scheduled_statuses and follow_up_in:
                        from zoneinfo import ZoneInfo

                        ist = ZoneInfo("Asia/Kolkata")
                        preset_durations = {
                            "1h": timedelta(hours=1),
                            "6h": timedelta(hours=6),
                            "1d": timedelta(days=1),
                        }
                        now_ist = datetime.now(ist)
                        if follow_up_in in preset_durations:
                            follow_up_at = now_ist + preset_durations[follow_up_in]
                        else:
                            try:
                                follow_up_at = datetime.fromisoformat(follow_up_in)
                            except ValueError:
                                raise AppException(400, "Invalid scheduled time. Use 1h, 6h, 1d, or a valid ISO date and time")
                            if follow_up_at.tzinfo is None:
                                # datetime-local values follow the mobile app convention and are interpreted as IST.
                                follow_up_at = follow_up_at.replace(tzinfo=ist)
                            if follow_up_at <= now_ist:
                                raise AppException(400, "Scheduled time must be in the future")

                    lead.connectStatus = connect_status
                    if follow_up_at is not None:
                        lead.followUpAt = follow_up_at.astimezone(timezone.utc)
                        lead.followUpOwnerId = PydanticObjectId(user["_id"])
                    elif connect_status not in scheduled_statuses:
                        lead.followUpAt = None
                        lead.followUpOwnerId = None
                    lead.updatedAt = datetime.now(timezone.utc)

                    updated = await self.repo.update(
                        id=lead.id,
                        data={
                            "connectStatus": lead.connectStatus,
                            "followUpAt": lead.followUpAt,
                            "followUpOwnerId": lead.followUpOwnerId,
                            "updatedAt": lead.updatedAt,
                        },
                        session=session,
                    )
                    if not updated:
                        raise AppException(409, "The lead changed. Refresh and try again.")
                    if follow_up_at is not None or (connect_status not in scheduled_statuses and previous_follow_up_owner_id):
                        from app.services.follow_up_push_service import FollowUpPushService

                        await FollowUpPushService().sync(
                            lead_id=lead.id,
                            company_id=user["companyId"],
                            owner_id=lead.followUpOwnerId,
                            follow_up_at=lead.followUpAt,
                            session=session,
                        )
                    

                    activity = activity_payload(userId=PydanticObjectId(user["_id"]), entityType=ACTIVITY_ENTITY_TYPE.LEAD.value, entityId=PydanticObjectId(lead.id), action=ACTIVITY_ACTION.UPDATE_LEAD_CONNECTION_STATUS, title="update lead connect status", metadata={"leadId": lead.lead_id, "companyName":  lead.companyName or "", "leadName": lead.fullName, "status": lead.status, "connectStatus": lead.connectStatus, "followUpAt": lead.followUpAt.isoformat() if lead.followUpAt else None, "email": lead.email or "N/A", "phone": lead.phone or "N/A"})

                    is_activity = await self.activityRepo.create(data=activity, session=session)

                    if not is_activity:
                        raise AppException(400, "Activity log failed")

                    if connect_status == "follow_up" or previous_follow_up_owner_id:
                        from app.services.google_calendar_service import GoogleCalendarService

                        await GoogleCalendarService().sync_followup(
                            company_id=PydanticObjectId(user["companyId"]),
                            lead_id=str(lead.id),
                            lead_name=lead.fullName or "Lead follow-up",
                            owner_id=lead.followUpOwnerId,
                            previous_owner_id=previous_follow_up_owner_id,
                            follow_up_at=lead.followUpAt,
                            owner_name=" ".join(filter(None, [user.get("firstName"), user.get("lastName")])),
                        )

                    result = _sanitize_lead_response(lead.model_dump(mode="json"))


                except AppException as e:
                    raise e

                except Exception as e:
                    raise AppException(status_code=500, message=f"Internal server error: {e}")

        # Invalidate only once the updated engagement is visible to Leads reads.
        for namespace in (LEAD_CACHE_NAMESPACE, USER_LEAD_CACHE_NAMESPACE):
            try:
                await FastAPICache.get_backend().clear(namespace=namespace)
            except Exception:
                logging.getLogger(__name__).warning("Could not invalidate lead cache: %s", namespace)

        # Broadcast to the agent's open Web CRM sockets so Campaign Auto-Dial advances immediately
        try:
            from app.core.ws_manager import manager
            await manager.send(
                str(user["_id"]),
                {
                    "event": "lead_followup_saved",
                    "leadId": str(leadId),
                    "connectStatus": result.get("connectStatus"),
                    "followUpAt": result.get("followUpAt"),
                },
            )
        except Exception:
            pass
        return result


    def _is_only_admin(self, user: Dict[str, Any]) -> bool:
        return any(
            role.get("code") in {"SUPER_ADMIN", "COMPANY_ADMIN", "ADMIN"}
            for role in user.get("userRole", [])
        )

    async def delete(self, leadId: str, user: Dict[str, Any]) -> bool:
        async with await self.client.start_session() as session:
            async with session.start_transaction():
                try:
                    if not ObjectId.is_valid(leadId):
                        raise AppException(400, "Invalid lead id")

                    if not self._is_only_admin(user):
                        raise AppException(
                            403, "Unauthorized, only admin can delete leads"
                        )

                    result = await self.repo.find_by_id(
                        id=PydanticObjectId(leadId), populate=["createdBy", "updatedBy"]
                    )

                    if not result:
                        raise AppException(404, "Lead data not found")
                    
                    if result.status in DELETED_STATUSES or result.deletedAt is not None:
                        raise AppException(400, "Action denied, Lead is already deleted")
                    
                    if result.inDeal:
                        raise AppException(400, "Lead is in deal, so please delete from the deal")

                    result = result.model_dump(
                        mode="json", exclude={"hashedEmail", "hashedPhone"}
                    )

                    payload = {
                        "status": SALES_STATUS.DELETE,
                        "deletedBy": user["_id"],
                        "deletedAt": datetime.now(timezone.utc)
                    }
                    deleted = await self.repo.update(id=PydanticObjectId(leadId), data=payload, session=session)

                    if not deleted:
                        raise AppException(404, "Lead not found for this Id")
                    
                    if result.get("companyId"):
                        await cancel_pending_tasks(
                            ObjectId(result["companyId"]), [ObjectId(leadId)], payload["deletedAt"], session
                        )
                    activity = activity_payload(userId=PydanticObjectId(user["_id"]), entityType=ACTIVITY_ENTITY_TYPE.LEAD, entityId=PydanticObjectId(result["id"]), action=ACTIVITY_ACTION.DELETE, title="delete lead", metadata={"leadId": result["lead_id"], "leadName": result["fullName"]})

                    is_activity = await self.activityRepo.create(data=activity, session=session)

                    if not is_activity:
                        raise AppException(400, "Activity log failed")

                except AppException:
                    raise

                except Exception as e:
                    raise AppException(status_code=500, message=f"Internal server error: {e}")

        await FastAPICache.get_backend().clear(namespace=LEAD_CACHE_NAMESPACE)
        await FastAPICache.get_backend().clear(namespace=USER_LEAD_CACHE_NAMESPACE)
        await FastAPICache.get_backend().clear(namespace=DEAL_CACHE_NAMESPACE)
        return True

    async def bulkDelete(self, payload: Dict[str, Any], user: Dict[str, Any]):
        async with await self.client.start_session() as session:
            async with session.start_transaction():
                try:
                    if not self._is_only_admin(user):
                        raise AppException(
                            403, "Unauthorized, only admin can delete leads"
                        )

                    leadsIds = payload.get("leadsIds")
 
                    if not leadsIds:
                        raise AppException(400, "Leads ids not found")
 
                    for id in leadsIds:
                        if not ObjectId.is_valid(id):
                            raise AppException(400, f"Invalid Object id: {id}")
 
                    user_object_id = PydanticObjectId(user["_id"])
 
                    leads = await self.repo.find_many(
                        filters={"_id": {"$in": [PydanticObjectId(id) for id in leadsIds]}},
                        populate=["createdBy"]
                    )
 
                    found_ids = {str(lead.id) for lead in leads} if leads else set()
                    missing_ids = [id for id in leadsIds if id not in found_ids]
 
                    failed_leads = []
 
                    for id in missing_ids:
                        failed_leads.append({
                            "id": id,
                            "lead_id": None,
                            "reason": "Lead not found"
                        })
 
                    eligible_leads = []
 
                    for lead in (leads or []):
                        if lead.status in DELETED_STATUSES or getattr(lead, "deletedAt", None) is not None:
                            failed_leads.append({
                                "id": str(lead.id),
                                "lead_id": lead.lead_id,
                                "reason": "Lead is already deleted"
                            })
                            continue
 
                        if lead.inDeal:
                            failed_leads.append({
                                "id": str(lead.id),
                                "lead_id": lead.lead_id,
                                "reason": "Lead is in a deal, remove from deal first"
                            })
                            continue
 
                        eligible_leads.append(lead)
 
                    deleted_count = 0
 
                    if eligible_leads:
                        eligible_ids = [PydanticObjectId(lead.id) for lead in eligible_leads]
 
                        delete_payload = {
                            "status": SALES_STATUS.DELETE,
                            "deletedBy": user["_id"],
                            "deletedAt": datetime.now(timezone.utc)
                        }
 
                        deleted = await self.repo.bulk_update(
                            filters={"_id": {"$in": eligible_ids}},
                            data=delete_payload,
                            session=session
                        )
 
                        if not deleted:
                            raise AppException(400, "Bulk delete operation failed")
 
                        for company_id in {lead.companyId for lead in eligible_leads if lead.companyId}:
                            await cancel_pending_tasks(
                                ObjectId(company_id),
                                [ObjectId(lead.id) for lead in eligible_leads if lead.companyId == company_id],
                                delete_payload["deletedAt"], session,
                            )

                        activities = [
                            activity_payload(
                                userId=user_object_id,
                                entityType=ACTIVITY_ENTITY_TYPE.LEAD,
                                entityId=PydanticObjectId(lead.id),
                                action=ACTIVITY_ACTION.DELETE,
                                title="bulk delete lead",
                                metadata={"leadId": lead.lead_id, "leadName": lead.fullName}
                            )
                            for lead in eligible_leads
                        ]
 
                        is_activity = await self.activityRepo.bulk_create(data=activities, session=session)
 
                        if not is_activity:
                            raise AppException(400, "Activity log failed")
 
                        deleted_count = len(eligible_leads)
 
                    result = {
                        "totalRequested": len(leadsIds),
                        "deletedCount": deleted_count,
                        "failedCount": len(failed_leads),
                        "failedLeads": failed_leads
                    }
 
                except AppException as e:
                    raise e
 
                except Exception as e:
                    raise AppException(status_code=500, message=f"Internal server error: {e}")

        if result["deletedCount"]:
            await FastAPICache.get_backend().clear(namespace=LEAD_CACHE_NAMESPACE)
            await FastAPICache.get_backend().clear(namespace=USER_LEAD_CACHE_NAMESPACE)
            await FastAPICache.get_backend().clear(namespace=DEAL_CACHE_NAMESPACE)
        return result

    async def get_all_deleted_leads(self, filters: Dict[str, Any], user: Dict[str, Any]):
        try:
            page = filters.get("page") or 1
            limit = filters.get("limit") or 10
            skip = (page - 1) * limit

            query = {"$or": [
                {"deletedAt": {"$ne": None}},
                {"status": {"$in": list(DELETED_STATUSES)}},
            ]}

            is_admin = validate_admin(user["userRole"])

            if not is_admin:
                members = await self.getTeamMem.get_team_members(userId=user["_id"])
                obj_members = [PydanticObjectId(item) for item in members]

                if obj_members:
                    query = {"$and": [query, {
                        "$or": [
                            {"createdBy.$id": {"$in": obj_members}},
                            {"assignedTo.$id": {"$in": obj_members}}
                        ]
                    }]}

            collection = LeadsModel.get_pymongo_collection()

            query = LeadsModel._inject_scope(query)
            total = await collection.count_documents(query)

            cursor = collection.find(query).sort([("deletedAt", -1), ("_id", -1)]).skip(skip).limit(limit)
            leads = await cursor.to_list(length=limit)

            for lead in leads:
                lead["_id"] = str(lead["_id"])
                if lead.get("createdBy"):
                    lead["createdBy"] = str(lead["createdBy"].id) if hasattr(lead["createdBy"], "id") else str(lead["createdBy"])
                if lead.get("deletedBy"):
                    lead["deletedBy"] = str(lead["deletedBy"].id) if hasattr(lead["deletedBy"], "id") else str(lead["deletedBy"])
                if lead.get("assignedBy"):
                    lead["assignedBy"] = str(lead["assignedBy"].id) if hasattr(lead["assignedBy"], "id") else str(lead["assignedBy"])
                if lead.get("assignedTo"):
                    lead["assignedTo"] = [
                        str(ref.id) if hasattr(ref, "id") else str(ref)
                        for ref in lead["assignedTo"]
                    ]

            total_pages = (total + limit - 1) // limit

            return {
                "data": leads,
                "pagination": {
                    "page": page,
                    "limit": limit,
                    "total": total,
                    "totalPages": total_pages,
                    "hasNextPage": page < total_pages,
                    "hasPrevPage": page > 1
                }
            }

        except AppException as e:
            raise e

        except Exception as e:
            raise AppException(status_code=500, message=f"Internal server error: {e}")
