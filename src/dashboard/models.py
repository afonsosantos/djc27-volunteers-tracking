"""Shapes of the JSON files the dashboard writes. Saving checks them first, so a bug in the
page can't corrupt data/. Unknown fields are kept (Claude adds some, such as gmailDraftId)."""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, RootModel


class Loose(BaseModel):
    model_config = ConfigDict(extra="allow")


Role = Literal["member", "lead"]


# overrides.json: seat changes made in the dashboard
class Placement(Loose):
    id: str
    team: str
    role: Role = "member"


class Overrides(Loose):
    add: list[Placement] = Field(default_factory=list)
    remove: list[str] = Field(default_factory=list)  # "<person id>|<team id>"
    role: dict[str, Role] = Field(default_factory=dict)


# replies.json: one welcome email per person, keyed by person id
ReplyStatus = Literal["new", "queued", "drafted", "sent", "confirmed", "declined"]


class Reply(Loose):
    status: ReplyStatus
    name: str | None = None
    to: list[str] = Field(default_factory=list)
    cc: list[str] = Field(default_factory=list)
    subject: str | None = None
    body: str | None = None


class Replies(RootModel[dict[str, Reply]]):
    pass


# group.json: emails to many volunteers at once, sent as one Gmail draft with everyone in BCC
# "unseated" is the "not selected" email to applicants without a seat
Audience = Literal["all", "members", "leads", "unseated"]


class GroupDraft(Loose):
    audience: Audience = "all"
    teams: list[str] = Field(default_factory=list)
    subject: str = ""
    body: str = ""


class GroupEmail(Loose):
    id: str
    status: Literal["queued", "drafted", "sent"]
    audience: Audience
    teams: list[str]
    subject: str
    body: str
    to: list[str]
    bcc: list[str]


class Group(Loose):
    draft: GroupDraft | None = None
    emails: list[GroupEmail] = Field(default_factory=list)


# The files the page may overwrite with PUT /api/stores/<name>
STORES: dict[str, type[BaseModel]] = {
    "overrides": Overrides,
    "replies": Replies,
    "group": Group,
}
