import re
from typing import Dict, List, Optional

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator, model_validator

from app.core.enums import TICKET_PRIORITY, TICKET_STATUS
from app.db.models.ticket_settings_model import BusinessHours, SlaRule

_HHMM = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")


class PublicTicketCreateSchema(BaseModel):
    """Payload accepted from a client's website. Priority/assignee are never accepted here."""

    model_config = ConfigDict(extra="ignore", str_strip_whitespace=True)

    name: str = Field(min_length=2, max_length=100)
    email: EmailStr
    phone: Optional[str] = Field(default=None, max_length=20)
    subject: str = Field(min_length=3, max_length=200)
    description: str = Field(min_length=5, max_length=5000)
    category: Optional[str] = Field(default=None, max_length=60)
    pageUrl: Optional[str] = Field(default=None, max_length=500)
    hp: Optional[str] = Field(default=None, max_length=200)  # honeypot, must stay empty


class TicketCreateSchema(BaseModel):
    model_config = ConfigDict(extra="ignore", str_strip_whitespace=True)

    name: str = Field(min_length=2, max_length=100)
    email: EmailStr
    phone: Optional[str] = Field(default=None, max_length=20)
    subject: str = Field(min_length=3, max_length=200)
    description: str = Field(min_length=5, max_length=5000)
    category: Optional[str] = Field(default=None, max_length=60)
    priority: TICKET_PRIORITY = TICKET_PRIORITY.MEDIUM
    assignedTo: Optional[str] = None


class TicketUpdateSchema(BaseModel):
    model_config = ConfigDict(extra="ignore", str_strip_whitespace=True)

    status: Optional[TICKET_STATUS] = None
    priority: Optional[TICKET_PRIORITY] = None
    category: Optional[str] = Field(default=None, max_length=60)


class TicketAssignSchema(BaseModel):
    assignedTo: Optional[str] = None  # null/empty = unassign


class TicketCommentCreateSchema(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    message: str = Field(min_length=1, max_length=5000)
    isInternal: bool = False


class TicketSettingsUpdateSchema(BaseModel):
    model_config = ConfigDict(extra="ignore", str_strip_whitespace=True)

    enabled: Optional[bool] = None
    sla: Optional[Dict[TICKET_PRIORITY, SlaRule]] = None
    businessHours: Optional[BusinessHours] = None
    allowedOrigins: Optional[List[str]] = Field(default=None, max_length=20)
    categories: Optional[List[str]] = Field(default=None, max_length=30)
    defaultCategory: Optional[str] = Field(default=None, max_length=60)
    defaultAssigneeId: Optional[str] = None

    @field_validator("sla")
    @classmethod
    def validate_sla(cls, value):
        if value:
            for priority, rule in value.items():
                if rule.resolutionMinutes < rule.firstResponseMinutes:
                    raise ValueError(f"{priority.value}: resolution time must be >= first response time")
        return value

    @field_validator("businessHours")
    @classmethod
    def validate_hours(cls, value):
        if value is None:
            return value
        if not _HHMM.match(value.start) or not _HHMM.match(value.end):
            raise ValueError("Business hours must use HH:MM format")
        if value.end <= value.start:
            raise ValueError("Business hours end must be after start")
        if not value.days or any(d < 0 or d > 6 for d in value.days):
            raise ValueError("Business days must be 0 (Mon) to 6 (Sun)")
        value.days = sorted(set(value.days))
        return value

    @field_validator("allowedOrigins")
    @classmethod
    def validate_origins(cls, value):
        if value is None:
            return value
        cleaned = []
        for origin in value:
            origin = origin.strip().rstrip("/").lower()
            if not re.match(r"^https?://[a-z0-9.\-]+(:\d{1,5})?$", origin):
                raise ValueError(f"Invalid origin '{origin}'. Use e.g. https://www.example.com")
            if origin not in cleaned:
                cleaned.append(origin)
        return cleaned

    @field_validator("categories")
    @classmethod
    def validate_categories(cls, value):
        if value is None:
            return value
        cleaned = []
        for item in value:
            item = item.strip()[:60]
            if item and item not in cleaned:
                cleaned.append(item)
        return cleaned
