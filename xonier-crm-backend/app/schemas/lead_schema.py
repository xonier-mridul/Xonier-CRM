from pydantic import BaseModel, field_validator, Field, EmailStr, model_validator
from typing import Optional, List
import phonenumbers
from app.core.enums import (
    PROJECT_TYPES,
    SALES_STATUS,
    PRIORITY,
    SOURCE,
    LANGUAGE_CODE,
    COUNTRY_CODE,
    INDUSTRIES,
    EMPLOYEE_SENIORITY, CONTACT_STATUS, MEETING_SCHEDULED
)
from app.utils.custom_exception import AppException
from datetime import datetime

class LeadBaseSchema(BaseModel):
    fullName: Optional[str] = None
    email: Optional[EmailStr] = None
    phone: Optional[str] = None
    linkedin: Optional[str] = None

    priority: Optional[PRIORITY] = PRIORITY.MEDIUM.value
    source: Optional[str] = SOURCE.OTHER.value 
    projectType: Optional[str] = None
    status: Optional[str] = None

    companyName: Optional[str] = None
    organizationId: Optional[str] = None
    personId: Optional[str] = None
    cnpj: Optional[str] = None
    city: Optional[str] = None
    country: Optional[str] = None
    postalCode: Optional[int] = None
    language: Optional[LANGUAGE_CODE] = None
    dataTag: Optional[str] = None

    #meeting
    meetingScheduled: Optional[MEETING_SCHEDULED] = MEETING_SCHEDULED.NO.value
    meetingTitle: Optional[str] = None
    meetingDescription: Optional[str] = None
    meetingStart: Optional[datetime] = None
    meetingEnd: Optional[datetime] = None
    meetingLink: Optional[str] = None
    meetingPriority: Optional[PRIORITY] = None

    industry: Optional[str] = None
    employeeRole: Optional[str] = None
    employeeSeniority: Optional[EMPLOYEE_SENIORITY] = None
    extraFields: Optional[dict[str, str | int | float | bool | None]] = Field(default=None)
    message: Optional[str] = None
    membershipNotes: Optional[str] = None

    @field_validator("fullName", mode="before")
    @classmethod
    def name_min_length(cls, v: Optional[str]):
        if v is None:
            return None
        if isinstance(v, str):
            v = v.strip()
            return v if v else None
        return v

    @field_validator("email", mode="before")
    @classmethod
    def empty_email_to_none(cls, v):
        if v is None:
            return None
        if isinstance(v, str):
            v = v.strip()
            return v if v else None
        return v

    # @field_validator("phone")
    # @classmethod
    # def validate_phone(cls, v: Optional[str]):
    #     if not v:
    #         return v
    #     try:
    #         phone_number = phonenumbers.parse(v, None)
    #         if not phonenumbers.is_valid_number(phone_number):
    #             raise AppException(422, "Invalid phone number format. Use country code, e.g. +919876543210")
    #     except Exception:
    #         raise AppException(422,
    #             "Invalid phone number format. Use country code, e.g. +919876543210"
    #         )
    #     return v
    
    @field_validator("postalCode", mode="before")
    @classmethod
    def validate_zip(cls, v):
        if v is None or v == "":
            return None
        v = int(v)
        if (v < 1000) or (v > 999999):
            raise AppException(422, "Postal code must be between 4 and 6 digits (e.g., 1234–123456)")
        
        return v

    @model_validator(mode="before")
    @classmethod
    def validate_meeting(cls, value):
        if not isinstance(value, dict):
            return value

        nullable_fields = [
            "fullName",
            "email",
            "phone",
            "linkedin",
            "projectType",
            "companyName",
            "organizationId",
            "personId",
            "cnpj",
            "city",
            "country",
            "postalCode",
            "language",
            "dataTag",
            "meetingTitle",
            "meetingDescription",
            "meetingStart",
            "meetingEnd",
            "meetingLink",
            "meetingPriority",
            "industry",
            "employeeRole",
            "employeeSeniority",
            "message",
            "membershipNotes",
            "status",
        ]
        for field_key in nullable_fields:
            if field_key in value and isinstance(value[field_key], str) and not value[field_key].strip():
                value[field_key] = None

        priority = value.get("priority")
        valid_priorities = [p.value for p in PRIORITY]
        if not priority:
            value["priority"] = PRIORITY.MEDIUM.value
        elif priority not in valid_priorities:
            raise AppException(422, "Priority should be low, medium or high")

        if not value.get("source"):
            value["source"] = SOURCE.OTHER.value

        if not value.get("meetingScheduled"):
            value["meetingScheduled"] = MEETING_SCHEDULED.NO.value

        isMeetingScheduled = value.get("meetingScheduled")

        if isMeetingScheduled != MEETING_SCHEDULED.YES.value:
            return value

        meetingTitle = value.get("meetingTitle")
        meetingDescription = value.get("meetingDescription")
        meetingStart = value.get("meetingStart")
        meetingEnd = value.get("meetingEnd")
        meetingLink = value.get("meetingLink")
        meetingPriority = value.get("meetingPriority")

        if not meetingTitle or not meetingStart or not meetingEnd or not meetingLink or not meetingPriority:
            raise AppException(422, f"{'Meeting Title' if not meetingTitle else 'Meeting Start Date' if not meetingStart else 'Meeting End Date' if not meetingEnd else 'Meeting Link' if not meetingLink else 'Meeting Priority' if not meetingPriority else 'unknown'} field is required" )

        return value


class LeadCreateSchema(LeadBaseSchema):
    assigneeId: Optional[str] = None


class LeadsCreateSchema(LeadBaseSchema):
    fullName: Optional[str] = None
    email: Optional[str] = None
    phone: Optional[str] = None
    linkedin: Optional[str] = None

    priority: Optional[str] = PRIORITY.MEDIUM.value
    source: Optional[str] = SOURCE.OTHER.value
    projectType: Optional[str] = None
    dataTag: Optional[str] = None

    companyName: Optional[str] = None
    organizationId: Optional[str] = None
    personId: Optional[str] = None
    cnpj: Optional[str] = None
    city: Optional[str] = None
    country: Optional[str] = None
    postalCode: Optional[int] = None
    language: Optional[str] = None

    industry: Optional[str] = None
    employeeRole: Optional[str] = None
    employeeSeniority: Optional[str] = None
    extraFields: Optional[dict[str, str | int | float | bool | None]] = Field(default=None)

    message: Optional[str] = None
    membershipNotes: Optional[str] = None

    @field_validator("postalCode", mode="before")
    @classmethod
    def validate_zip(cls, v):
        if v is None or v == "":
            return None
        try:
            n = int(str(v).strip())
            return n if 1000 < n < 999999 else None
        except (ValueError, TypeError):
            return None

    @model_validator(mode="before")
    @classmethod
    def validate_meeting(cls, value):
        if not isinstance(value, dict):
            return value

        for k, v in list(value.items()):
            if isinstance(v, str) and not v.strip():
                value[k] = None

        priority = value.get("priority")
        valid_priorities = {p.value for p in PRIORITY}
        if not priority or str(priority).strip().lower() not in valid_priorities:
            value["priority"] = PRIORITY.MEDIUM.value
        else:
            value["priority"] = str(priority).strip().lower()

        if not value.get("source"):
            value["source"] = SOURCE.OTHER.value

        ms = value.get("meetingScheduled")
        if not ms or str(ms).strip().lower() not in {m.value for m in MEETING_SCHEDULED}:
            value["meetingScheduled"] = MEETING_SCHEDULED.NO.value
        else:
            value["meetingScheduled"] = str(ms).strip().lower()

        mp = value.get("meetingPriority")
        if mp and str(mp).strip().lower() in valid_priorities:
            value["meetingPriority"] = str(mp).strip().lower()
        else:
            value["meetingPriority"] = None

        valid_langs = {l.value for l in LANGUAGE_CODE}
        lang = value.get("language")
        if lang and str(lang).strip().lower() in valid_langs:
            value["language"] = str(lang).strip().lower()
        else:
            value["language"] = None

        valid_seniorities = {e.value for e in EMPLOYEE_SENIORITY}
        sen = value.get("employeeSeniority")
        if sen and str(sen).strip().lower() in valid_seniorities:
            value["employeeSeniority"] = str(sen).strip().lower()
        else:
            value["employeeSeniority"] = None

        for dt_key in ("meetingStart", "meetingEnd"):
            raw_dt = value.get(dt_key)
            if raw_dt is None or isinstance(raw_dt, datetime):
                continue
            try:
                datetime.fromisoformat(str(raw_dt).strip().replace("Z", "+00:00"))
            except ValueError:
                value[dt_key] = None

        return value


class CreateBulkLeadSchema(BaseModel):
    
    leads: List[LeadsCreateSchema]
    dataTag: Optional[str] = None

    @model_validator(mode="before")
    @classmethod
    def data_tag_lowercase(cls, value):
        tag = value.get("dataTag")
        
        if tag:
            value["dataTag"] = tag.strip().lower()

        return value


class BulkAssignLeadSchema(BaseModel):
    userId: str
    leadsId: List[str] 

    
class LeadUpdateSchema(LeadBaseSchema):
    status: Optional[str] = None

class LeadStatusUpdateSchema(BaseModel):
    status: str = Field(min_length=1, max_length=64)


class LeadDisqualifySchema(BaseModel):
    reason: str = Field(min_length=2, max_length=2000)

    @field_validator("reason")
    @classmethod
    def validate_reason(cls, value: str) -> str:
        value = value.strip()
        if len(value) < 2:
            raise AppException(422, "A disqualification reason is required")
        return value

class LeadConnectStatusUpdateSchema(BaseModel):
    status: CONTACT_STATUS
    # Mobile and web clients send the same presets (1h, 6h, 1d) or an ISO datetime.
    followUpIn: Optional[str] = None

    @field_validator("status", mode="before")
    @classmethod
    def validate_status(cls, v):
        try:
            return CONTACT_STATUS(v)
        except ValueError:
            raise AppException(
                422,
                "Invalid status. Use: connected, not_connected, interested, not_interested, not_reached"
            )


class BulkReassignLeadSchema(BaseModel):
    userId: str
    leadsId: List[str]

    @field_validator("userId")
    @classmethod
    def validate_user_id(cls, v: str) -> str:
        if not v or not v.strip():
            raise ValueError("userId cannot be empty")
        return v.strip()

    @field_validator("leadsId")
    @classmethod
    def validate_leads_id(cls, v: List[str]) -> List[str]:
        if not v:
            raise ValueError("leadsId cannot be empty")
        return v
    
class BulkDeleteSchema(BaseModel):
    leadsIds: List[str]

    @field_validator("leadsIds")
    @classmethod
    def validate_leads_id(cls, v: List[str]) -> List[str]:
        if not v:
            raise ValueError("leadsIda cannot be empty")
        return v
    

class BulkClearAssignSchema(BaseModel):
    leadsIds: List[str]

    @field_validator("leadsIds")
    @classmethod
    def validate_leads_id(cls, v: List[str]) -> List[str]:
        if not v:
            raise ValueError("leadsIda cannot be empty")
        return v

