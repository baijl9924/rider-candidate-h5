"""Pydantic v2 schemas strictly aligned with Shared Interface Contract v1."""

from __future__ import annotations

import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field


class ErrorResponse(BaseModel):
    code: str
    message: str


JobType = Literal["fulltime", "parttime", "undecided"]
HealthCertStatus = Literal["none", "holding", "processing", "unknown"]
CandidateStatus = Literal[
    "new",
    "collecting",
    "complete",
    "booked",
    "interviewed",
    "hired",
    "rejected",
    "handoff",
]
BookingStatus = Literal["booked", "cancelled", "done", "no_show"]
AgentAction = Literal["show_stations", "booking_confirmed", "handoff", "end_minor"]
ConsentChannel = Literal["wechat_h5", "miniprogram", "web", "qr_scan"]
DSARType = Literal["view", "rectify", "delete", "export_copy"]


class CandidateContractDTO(BaseModel):
    id: str
    name_token: str | None = None
    phone_token: str | None = None
    name_masked: str | None = None
    phone_masked: str | None = None
    birth_ym: str | None = None
    area_text: str | None = None
    job_type: JobType = "undecided"
    has_ebike: bool | None = None
    start_text: str | None = None
    experience_text: str | None = None
    health_cert: HealthCertStatus = "unknown"
    source_channel: str = "qr_scan"
    city_id: str = "beijing"
    station_id: str | None = None
    status: CandidateStatus = "new"
    consent_version: str | None = None
    consent_at: datetime.datetime | None = None
    retention_until: datetime.datetime | None = None
    created_at: datetime.datetime
    updated_at: datetime.datetime


class SlotDTO(BaseModel):
    station_id: str
    slot_start: str
    slot_label: str
    remaining_seats: int


class StationDTO(BaseModel):
    id: str
    name: str
    city_id: str
    district: str
    address: str
    lat: float
    lng: float
    open_quota: int
    distance_km: float
    manager_name_masked: str
    manager_virtual_phone: str
    arrival_checklist: list[str] = Field(default_factory=list)
    slots: list[SlotDTO] = Field(default_factory=list)


class BookingCreateRequest(BaseModel):
    candidate_id: str = Field(..., min_length=1, max_length=64)
    station_id: str = Field(..., min_length=1, max_length=64)
    slot_start: str = Field(..., min_length=1, max_length=64)


class BookingRescheduleRequest(BaseModel):
    station_id: str | None = None
    slot_start: str = Field(..., min_length=1, max_length=64)


class BookingDTO(BaseModel):
    id: str
    candidate_id: str
    station_id: str
    slot_start: str
    slot_label: str = ""
    status: BookingStatus
    station_name: str = ""
    station_address: str = ""
    lat: float = 39.9929
    lng: float = 116.4732
    manager_name_masked: str = "赵站长"
    manager_virtual_phone: str = "400-881-0101,601"
    manager_virtual_phone_display: str = "400-881-**** 转 601"
    arrival_checklist: list[str] = Field(default_factory=list)
    created_at: datetime.datetime
    updated_at: datetime.datetime


class HandoffCreateRequest(BaseModel):
    session_id: str
    candidate_id: str
    city_id: str = "beijing"
    reason: str = "user_requested"
    summary: str = ""


class HandoffDTO(BaseModel):
    id: str
    session_id: str
    candidate_id: str
    city_id: str
    reason: str
    summary: str
    status: str
    hotline: str = "400-800-9527"
    estimated_wait_minutes: int = 3
    created_at: datetime.datetime


class AgentProgress(BaseModel):
    done: int
    total: int = 7
    fields: list[str]


class PolicyCitation(BaseModel):
    doc_name: str
    version: str
    section: str
    city_id: str
    score: float
    disclaimer: str = "以上政策摘自公开招聘说明文档，仅供参考，不构成收入或录用承诺，具体以签约协议及站点实际规定为准。"


class AgentSessionCreateRequest(BaseModel):
    city_id: str = Field(default="beijing", min_length=1, max_length=64)
    source_channel: str = Field(default="qr_scan", min_length=1, max_length=64)
    consent_version: str = Field(..., min_length=1, max_length=32)
    consent_at: datetime.datetime | None = None
    channel: ConsentChannel = "wechat_h5"


class AgentSessionCreateResponse(BaseModel):
    session_id: str
    candidate_id: str
    session_token: str
    city_id: str
    source_channel: str
    consent_version: str
    consent_at: datetime.datetime
    welcome_reply: str
    quick_replies: list[str]
    progress: AgentProgress
    candidate: CandidateContractDTO


class AgentMessageRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=4000)


class AgentMessageResponse(BaseModel):
    reply: str
    quick_replies: list[str]
    progress: AgentProgress
    actions: list[AgentAction]
    candidate: CandidateContractDTO
    state: str
    citations: list[PolicyCitation] = Field(default_factory=list)
    stations: list[StationDTO] = Field(default_factory=list)
    booking: BookingDTO | None = None
    degraded_mode: bool = False
    guardrail_flags: list[str] = Field(default_factory=list)
    redacted_input_sent_to_llm: str


class AgentMessageHistoryItem(BaseModel):
    id: str
    role: Literal["assistant", "user", "system"]
    text: str
    quick_replies: list[str] = Field(default_factory=list)
    actions: list[AgentAction] = Field(default_factory=list)
    citations: list[PolicyCitation] = Field(default_factory=list)
    stations: list[StationDTO] = Field(default_factory=list)
    created_at: datetime.datetime


class AgentSessionDetailResponse(BaseModel):
    session_id: str
    candidate_id: str
    city_id: str
    source_channel: str
    state: str
    progress: AgentProgress
    candidate: CandidateContractDTO
    active_booking: BookingDTO | None = None
    messages: list[AgentMessageHistoryItem]


# --- Task 5: Vault, Consent & DSAR ---
class VaultTokenizeRequest(BaseModel):
    type: Literal["name", "phone", "id_card", "bank_card", "address", "other"]
    value: str = Field(..., min_length=1, max_length=512)
    owner_candidate_id: str | None = None


class VaultTokenizeResponse(BaseModel):
    token: str
    type: str
    masked: str


class VaultDetokenizeRequest(BaseModel):
    token: str = Field(..., min_length=4, max_length=128)
    reason: str = Field(..., min_length=2, max_length=256)


class VaultDetokenizeResponse(BaseModel):
    token: str
    type: str
    value: str
    masked: str


class VaultMaskResponse(BaseModel):
    token: str
    type: str
    masked: str
    shredded: bool


class ConsentRecordRequest(BaseModel):
    candidate_id: str
    consent_version: str = Field(..., min_length=1, max_length=32)
    channel: ConsentChannel = "wechat_h5"
    purpose: str = "rider_recruitment_info_collection"
    consented_at: datetime.datetime | None = None


class ConsentRecordItem(BaseModel):
    id: str
    candidate_id: str
    consent_version: str
    channel: str
    purpose: str
    status: Literal["active", "withdrawn"]
    consented_at: datetime.datetime
    withdrawn_at: datetime.datetime | None = None


class ConsentWithdrawRequest(BaseModel):
    candidate_id: str
    reason: str = Field(default="求职者自助撤回授权并要求删除信息", max_length=500)


class ConsentWithdrawResponse(BaseModel):
    receipt_id: str
    candidate_id: str
    status: Literal["deleted"]
    shredded_tokens_count: int
    deleted_messages_count: int
    cancelled_bookings_count: int
    executed_at: datetime.datetime
    message: str


class DSARCreateRequest(BaseModel):
    candidate_id: str
    request_type: DSARType
    channel: ConsentChannel = "wechat_h5"
    payload: dict[str, Any] = Field(default_factory=dict)


class DSARItem(BaseModel):
    id: str
    candidate_id: str
    request_type: DSARType
    channel: str
    status: Literal["pending", "completed"]
    due_at: datetime.datetime
    sla_status: Literal["on_track", "completed"]
    completed_at: datetime.datetime | None = None
    result: dict[str, Any] | None = None
    created_at: datetime.datetime


class OutboxEventDTO(BaseModel):
    id: str
    event_type: str
    payload: dict[str, Any]
    signature_hex: str
    created_at: datetime.datetime
