from beanie import Document, Indexed, Link, before_event, Insert, Save, Replace
from pydantic import Field, StringConstraints
from typing import Optional, Annotated
from datetime import datetime, timezone
from app.db.models.user_model import UserModel
from app.db.models.base_model import BaseDocument
from app.core.enums import DEPARTMENT_TYPE
import re


SLUG = Annotated[
    str,
    StringConstraints(
        pattern=r"^[A-Za-z0-9 _@#$%&*()\-+.,!]+$",
        min_length=2,
        max_length=50
    )
]

_DEV_KEYWORDS = re.compile(
    r"\b(dev|devs|developer|developers|development|engineering|engineer|engineers|qa|testing|tester|devops|frontend|backend|fullstack|full[\s_-]*stack|tech[\s_-]*team|ui[\s_-]*ux|product[\s_-]*delivery)\b",
    re.IGNORECASE,
)
_HR_KEYWORDS = re.compile(
    r"\b(hr|human[\s_-]*resource|human[\s_-]*resources|recruitment|recruiting|talent|people[\s_-]*ops|hiring|staffing)\b",
    re.IGNORECASE,
)
_MARKETING_KEYWORDS = re.compile(
    r"\b(marketing|pre[\s_-]*sales|presales|sdr|lead[\s_-]*gen|lead[\s_-]*generation|growth|seo|digital[\s_-]*marketing|demand[\s_-]*gen)\b",
    re.IGNORECASE,
)
_SUPPORT_KEYWORDS = re.compile(
    r"\b(support|customer[\s_-]*success|helpdesk|service[\s_-]*desk|account[\s_-]*management|onboarding)\b",
    re.IGNORECASE,
)


def infer_department_type(name: Optional[str] = None, explicit: Optional[str] = None) -> str:
    valid = {item.value for item in DEPARTMENT_TYPE}
    if explicit and str(explicit).strip().lower() in valid:
        return str(explicit).strip().lower()
    probe = (name or "").strip()
    if not probe:
        return DEPARTMENT_TYPE.SALES.value
    if _DEV_KEYWORDS.search(probe):
        return DEPARTMENT_TYPE.DEVELOPMENT.value
    if _HR_KEYWORDS.search(probe):
        return DEPARTMENT_TYPE.HR.value
    if _MARKETING_KEYWORDS.search(probe):
        return DEPARTMENT_TYPE.MARKETING.value
    if _SUPPORT_KEYWORDS.search(probe):
        return DEPARTMENT_TYPE.SUPPORT.value
    return DEPARTMENT_TYPE.SALES.value


class TeamCategoryModel(BaseDocument):
    name: str = Field(..., min_length=2, max_length=100)
    slug: SLUG = Indexed(unique=True)
    description: Optional[str] = None
    departmentType: Optional[DEPARTMENT_TYPE] = None

    isActive: bool = True
    isDefault: bool = False

    createdBy: Link[UserModel]
    createdAt: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

    updatedBy: Optional[Link[UserModel]] = None
    updatedAt: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

    class Settings:
        name = "team_categories"

    @before_event(Insert, Save, Replace)
    def update_timestamp(self):
        self.updatedAt = datetime.now(timezone.utc)
