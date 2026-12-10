from datetime import datetime, timezone
from typing import Optional

from beanie import PydanticObjectId
from pydantic import Field
from pymongo import IndexModel

from app.db.models.base_model import BaseDocument


def _now():
    return datetime.now(timezone.utc)


class TicketCommentModel(BaseDocument):
    """kind='comment' is a human note/reply; kind='system' is an activity-log entry."""

    ticketId: PydanticObjectId
    userId: Optional[PydanticObjectId] = None
    authorName: Optional[str] = None
    kind: str = "comment"
    message: str
    isInternal: bool = False
    emailSent: bool = False
    emailError: Optional[str] = None
    createdAt: datetime = Field(default_factory=_now)

    class Settings:
        name = "support_ticket_comments"
        indexes = [
            IndexModel([("companyId", 1), ("ticketId", 1), ("createdAt", 1)], name="idx_comment_ticket"),
        ]
