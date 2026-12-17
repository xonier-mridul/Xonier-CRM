"""Public chat commands; company/sender/room IDs always come from the server."""
from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator


class Command(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class ConversationCreate(Command):
    kind: Literal["dm", "group", "channel"]
    name: str = Field(default="", max_length=80)
    description: str = Field(default="", max_length=500)
    visibility: Literal["private", "public"] = "private"
    memberIds: list[str] = Field(default_factory=list, max_length=99)

    @model_validator(mode="after")
    def validate_kind(self):
        if self.kind != "channel" and self.visibility != "private":
            raise ValueError("Only channels can be public")
        if self.kind != "dm" and not self.name:
            raise ValueError("A group/channel name is required")
        return self


class MessageCreate(Command):
    clientId: UUID
    text: str = Field(default="", max_length=10000)
    attachmentIds: list[str] = Field(default_factory=list, max_length=10)
    parentId: str | None = None

    @model_validator(mode="after")
    def require_content(self):
        if not self.text and not self.attachmentIds:
            raise ValueError("Write a message or attach a file")
        return self


class MessageEdit(Command):
    text: str = Field(min_length=1, max_length=10000)
    version: int = Field(ge=1)


class ReadPosition(Command):
    seq: int = Field(ge=0)


class MemberAdd(Command):
    userIds: list[str] = Field(min_length=1, max_length=99)


class Reaction(Command):
    emoji: str = Field(min_length=1, max_length=16)


class FileUpload(Command):
    name: str = Field(min_length=1, max_length=180)
    contentType: str = Field(min_length=1, max_length=180)
    size: int = Field(gt=0)


class CallCreate(Command):
    kind: Literal["voice", "video"]


class ConversationUpdate(Command):
    name: str | None = Field(default=None, min_length=1, max_length=80)
    description: str | None = Field(default=None, max_length=500)
    archived: bool | None = None


class UserStatusUpdate(Command):
    emoji: str = Field(default="", max_length=16)
    text: str = Field(default="", max_length=80)


class ReminderCreate(Command):
    conversationId: str = Field(min_length=1, max_length=64)
    messageId: str = Field(min_length=1, max_length=64)
    remindAt: datetime
    note: str = Field(default="", max_length=280)


class ReminderUpdate(Command):
    status: Literal["pending", "completed", "dismissed"] | None = None
    remindAt: datetime | None = None
    note: str | None = Field(default=None, max_length=280)


class SlackPreviewRequest(Command):
    token: str = Field(min_length=10, max_length=300)


class SlackImportRequest(Command):
    token: str = Field(min_length=10, max_length=300)
    channelIds: list[str] = Field(min_length=1, max_length=50)
    includeFiles: bool = True
    maxMessagesPerChannel: int = Field(default=500, ge=10, le=2000)
