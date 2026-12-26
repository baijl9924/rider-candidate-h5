"""FastAPI Contract v1 Local Mock Server unifying Task 1 (Agent), Task 3 (Booking), and Task 5 (Consent/DSAR/Vault)."""

from __future__ import annotations

import datetime
import secrets
import uuid
from typing import Any

from fastapi import FastAPI, Header, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.engine import SLOT_PROMPTS, process_candidate_message
from app.schemas import (
    AgentMessageHistoryItem,
    AgentMessageRequest,
    AgentMessageResponse,
    AgentProgress,
    AgentSessionCreateRequest,
    AgentSessionCreateResponse,
    AgentSessionDetailResponse,
    BookingCreateRequest,
    BookingDTO,
    BookingRescheduleRequest,
    CandidateContractDTO,
    ConsentRecordItem,
    ConsentRecordRequest,
    ConsentWithdrawRequest,
    ConsentWithdrawResponse,
    DSARCreateRequest,
    DSARItem,
    ErrorResponse,
    HandoffCreateRequest,
    HandoffDTO,
    OutboxEventDTO,
    SlotDTO,
    StationDTO,
    VaultDetokenizeRequest,
    VaultDetokenizeResponse,
    VaultMaskResponse,
    VaultTokenizeRequest,
    VaultTokenizeResponse,
)
from app.store import SessionRecord, store, utcnow


class AppError(Exception):
    def __init__(self, status_code: int, code: str, message: str) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message


app = FastAPI(
    title="Rider Candidate H5 — Contract v1 Mock API",
    version="1.0.0",
    description=(
        "Local mock service aligned 100% with Shared Interface Contract v1 across "
        "Task 1 (Agent Sessions), Task 3 (Stations, Bookings, Handoffs), and "
        "Task 5 (Consent, DSAR, PII Vault)."
    ),
    responses={
        400: {"model": ErrorResponse},
        401: {"model": ErrorResponse},
        403: {"model": ErrorResponse},
        404: {"model": ErrorResponse},
        409: {"model": ErrorResponse},
    },
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(AppError)
async def app_error_handler(_request: Request, exc: AppError) -> JSONResponse:
    return JSONResponse(status_code=exc.status_code, content={"code": exc.code, "message": exc.message})


def _validate_session_token(session_id: str, x_session_token: str | None) -> SessionRecord:
    sess = store.sessions.get(session_id)
    if sess is None or sess.revoked:
        raise AppError(404, "SESSION_NOT_FOUND", f"Session '{session_id}' not found or has been revoked.")
    if x_session_token and x_session_token != sess.session_token:
        raise AppError(403, "SESSION_MISMATCH", "Provided X-Session-Token does not match this session.")
    return sess


def _require_candidate_ownership(candidate_id: str, x_session_token: str | None) -> CandidateContractDTO:
    cand = store.candidates.get(candidate_id)
    if cand is None:
        raise AppError(404, "CANDIDATE_NOT_FOUND", f"Candidate '{candidate_id}' not found.")
    if x_session_token:
        sid = store.token_to_session.get(x_session_token)
        sess = store.sessions.get(sid) if sid else None
        if sess is None or sess.revoked or sess.candidate_id != candidate_id:
            raise AppError(403, "FORBIDDEN_CANDIDATE_SCOPE", "Session token may only access its own candidate data.")
    return cand


def _format_virtual_phone_display(raw_phone: str) -> str:
    if "," in raw_phone:
        base, ext = raw_phone.split(",", 1)
        return f"{base[:8]}**** 转 {ext}"
    return raw_phone


# --- System ---
@app.get("/healthz", tags=["System"])
async def healthz() -> dict[str, Any]:
    return {"status": "ok", "service": "rider-candidate-h5-mock-api", "contract_version": "v1"}


# --- Task 1: Agent Sessions & Messaging ---
@app.post("/api/v1/agent/sessions", response_model=AgentSessionCreateResponse, tags=["Task 1 · Agent Session (Contract v1)"])
async def create_agent_session(body: AgentSessionCreateRequest) -> AgentSessionCreateResponse:
    now = utcnow()
    consent_at = body.consent_at or now
    candidate_id = f"cand-{uuid.uuid4().hex[:12]}"
    session_id = f"sess-{uuid.uuid4().hex[:12]}"
    session_token = f"cstok_{secrets.token_hex(16)}"

    cand = CandidateContractDTO(
        id=candidate_id,
        source_channel=body.source_channel,
        city_id=body.city_id,
        status="new",
        consent_version=body.consent_version,
        consent_at=consent_at,
        retention_until=now + datetime.timedelta(days=90),
        created_at=now,
        updated_at=now,
    )
    store.candidates[candidate_id] = cand

    consent_rec = ConsentRecordItem(
        id=f"cons-{uuid.uuid4().hex[:10]}",
        candidate_id=candidate_id,
        consent_version=body.consent_version,
        channel=body.channel,
        purpose="rider_recruitment_info_collection",
        status="active",
        consented_at=consent_at,
    )
    store.consents[candidate_id] = [consent_rec]

    welcome_prompt, quick_replies = SLOT_PROMPTS["name"]
    welcome_reply = (
        f"您好！欢迎通过「{body.source_channel}」报名骑手岗位（本服务由 AI 提供，您可随时点击顶部转人工）。\n"
        f"接下来我将用约 2 分钟协助您完成 7 项基础报名信息，并为您推荐附近可预约站点。\n\n第 1/7 项（称呼）：{welcome_prompt}"
    )

    sess = SessionRecord(
        session_id=session_id,
        candidate_id=candidate_id,
        session_token=session_token,
        city_id=body.city_id,
        source_channel=body.source_channel,
        state="collecting",
        filled_slots=[],
        messages=[
            AgentMessageHistoryItem(
                id=f"msg-{uuid.uuid4().hex[:10]}",
                role="assistant",
                text=welcome_reply,
                quick_replies=quick_replies,
                created_at=now,
            )
        ],
    )
    store.sessions[session_id] = sess
    store.token_to_session[session_token] = session_id

    store.emit_event(
        "candidate.created",
        {
            "candidate_id": candidate_id,
            "source_channel": body.source_channel,
            "consent_version": body.consent_version,
            "consent_at": consent_at.isoformat(),
        },
    )

    return AgentSessionCreateResponse(
        session_id=session_id,
        candidate_id=candidate_id,
        session_token=session_token,
        city_id=body.city_id,
        source_channel=body.source_channel,
        consent_version=body.consent_version,
        consent_at=consent_at,
        welcome_reply=welcome_reply,
        quick_replies=quick_replies,
        progress=AgentProgress(done=0, total=7, fields=[]),
        candidate=cand,
    )


@app.get(
    "/api/v1/agent/sessions/{session_id}",
    response_model=AgentSessionDetailResponse,
    tags=["Task 1 · Agent Session (Contract v1)"],
)
async def get_agent_session(
    session_id: str,
    x_session_token: str | None = Header(default=None),
) -> AgentSessionDetailResponse:
    sess = _validate_session_token(session_id, x_session_token)
    cand = store.candidates[sess.candidate_id]
    return AgentSessionDetailResponse(
        session_id=sess.session_id,
        candidate_id=sess.candidate_id,
        city_id=sess.city_id,
        source_channel=sess.source_channel,
        state=sess.state,
        progress=AgentProgress(done=len(sess.filled_slots), total=7, fields=list(sess.filled_slots)),
        candidate=cand,
        active_booking=store.get_active_booking_for_candidate(cand.id),
        messages=sess.messages,
    )


@app.post(
    "/api/v1/agent/sessions/{session_id}/messages",
    response_model=AgentMessageResponse,
    tags=["Task 1 · Agent Session (Contract v1)"],
)
async def send_agent_message(
    session_id: str,
    body: AgentMessageRequest,
    x_session_token: str | None = Header(default=None),
) -> AgentMessageResponse:
    sess = _validate_session_token(session_id, x_session_token)
    return process_candidate_message(store, sess, body.text)


# --- Task 3: Stations, Bookings & Handoffs ---
@app.get("/api/v1/stations/nearby", response_model=list[StationDTO], tags=["Task 3 · Stations & Bookings (Contract v1)"])
async def get_nearby_stations(
    city_id: str = Query(default="beijing"),
    area_text: str | None = Query(default=None),
    limit: int = Query(default=3, ge=1, le=20),
) -> list[StationDTO]:
    return store.list_nearby_stations(city_id=city_id, area_text=area_text, limit=limit)


@app.get("/api/v1/stations/{station_id}/slots", response_model=list[SlotDTO], tags=["Task 3 · Stations & Bookings (Contract v1)"])
async def get_station_slots(station_id: str) -> list[SlotDTO]:
    station = store.stations.get(station_id)
    if station is None:
        raise AppError(404, "STATION_NOT_FOUND", f"Station '{station_id}' not found.")
    return station.slots


@app.post("/api/v1/bookings", response_model=BookingDTO, tags=["Task 3 · Stations & Bookings (Contract v1)"])
async def create_booking(
    body: BookingCreateRequest,
    x_session_token: str | None = Header(default=None),
) -> BookingDTO:
    cand = _require_candidate_ownership(body.candidate_id, x_session_token)
    station = store.stations.get(body.station_id)
    if station is None:
        raise AppError(404, "STATION_NOT_FOUND", f"Station '{body.station_id}' not found.")

    slot = next((s for s in station.slots if s.slot_start == body.slot_start), None)
    if slot is None:
        raise AppError(404, "SLOT_NOT_FOUND", f"Slot '{body.slot_start}' not available at station '{station.id}'.")
    if slot.remaining_seats <= 0:
        raise AppError(409, "SLOT_FULL", "该时段名额已满，请选择其他时段。")

    # Cancel any existing active booking for this candidate cleanly before creating a new one
    for existing in store.bookings.values():
        if existing.candidate_id == cand.id and existing.status == "booked":
            existing.status = "cancelled"
            existing.updated_at = utcnow()
            old_st = store.stations.get(existing.station_id)
            if old_st:
                for s in old_st.slots:
                    if s.slot_start == existing.slot_start:
                        s.remaining_seats += 1

    slot.remaining_seats -= 1
    now = utcnow()
    booking = BookingDTO(
        id=f"bk-{uuid.uuid4().hex[:10]}",
        candidate_id=cand.id,
        station_id=station.id,
        slot_start=slot.slot_start,
        slot_label=slot.slot_label,
        status="booked",
        station_name=station.name,
        station_address=station.address,
        lat=station.lat,
        lng=station.lng,
        manager_name_masked=station.manager_name_masked,
        manager_virtual_phone=station.manager_virtual_phone,
        manager_virtual_phone_display=_format_virtual_phone_display(station.manager_virtual_phone),
        arrival_checklist=list(station.arrival_checklist),
        created_at=now,
        updated_at=now,
    )
    store.bookings[booking.id] = booking
    cand.station_id = station.id
    cand.status = "booked"
    cand.updated_at = now

    for sess in store.sessions.values():
        if sess.candidate_id == cand.id and not sess.revoked:
            sess.state = "booked"
            sess.messages.append(
                AgentMessageHistoryItem(
                    id=f"msg-{uuid.uuid4().hex[:10]}",
                    role="assistant",
                    text=f"预约成功！已为您预约「{station.name}」{slot.slot_label} 到站面试，您可随时在预约结果页查看导航、改约或取消。",
                    actions=["booking_confirmed"],
                    created_at=now,
                )
            )

    store.emit_event(
        "booking.created",
        {
            "booking_id": booking.id,
            "candidate_id": cand.id,
            "station_id": station.id,
            "slot_start": booking.slot_start,
        },
    )
    return booking


@app.get("/api/v1/bookings/{booking_id}", response_model=BookingDTO, tags=["Task 3 · Stations & Bookings (Contract v1)"])
async def get_booking(booking_id: str, x_session_token: str | None = Header(default=None)) -> BookingDTO:
    booking = store.bookings.get(booking_id)
    if booking is None:
        raise AppError(404, "BOOKING_NOT_FOUND", f"Booking '{booking_id}' not found.")
    _require_candidate_ownership(booking.candidate_id, x_session_token)
    return booking


@app.post(
    "/api/v1/bookings/{booking_id}/reschedule",
    response_model=BookingDTO,
    tags=["Task 3 · Stations & Bookings (Contract v1)"],
)
async def reschedule_booking(
    booking_id: str,
    body: BookingRescheduleRequest,
    x_session_token: str | None = Header(default=None),
) -> BookingDTO:
    booking = store.bookings.get(booking_id)
    if booking is None:
        raise AppError(404, "BOOKING_NOT_FOUND", f"Booking '{booking_id}' not found.")
    _require_candidate_ownership(booking.candidate_id, x_session_token)
    if booking.status != "booked":
        raise AppError(409, "BOOKING_NOT_ACTIVE", "仅可改约当前有效的预约记录。")

    target_station_id = body.station_id or booking.station_id
    target_station = store.stations.get(target_station_id)
    if target_station is None:
        raise AppError(404, "STATION_NOT_FOUND", f"Station '{target_station_id}' not found.")
    new_slot = next((s for s in target_station.slots if s.slot_start == body.slot_start), None)
    if new_slot is None:
        raise AppError(404, "SLOT_NOT_FOUND", f"Slot '{body.slot_start}' not found.")
    if new_slot.remaining_seats <= 0:
        raise AppError(409, "SLOT_FULL", "新时段名额已满。")

    # Restore previous seat
    old_station = store.stations.get(booking.station_id)
    if old_station:
        for s in old_station.slots:
            if s.slot_start == booking.slot_start:
                s.remaining_seats += 1

    new_slot.remaining_seats -= 1
    booking.station_id = target_station.id
    booking.station_name = target_station.name
    booking.station_address = target_station.address
    booking.lat = target_station.lat
    booking.lng = target_station.lng
    booking.manager_name_masked = target_station.manager_name_masked
    booking.manager_virtual_phone = target_station.manager_virtual_phone
    booking.manager_virtual_phone_display = _format_virtual_phone_display(target_station.manager_virtual_phone)
    booking.slot_start = new_slot.slot_start
    booking.slot_label = new_slot.slot_label
    booking.updated_at = utcnow()

    cand = store.candidates.get(booking.candidate_id)
    if cand:
        cand.station_id = target_station.id
        cand.updated_at = booking.updated_at

    return booking


@app.post("/api/v1/bookings/{booking_id}/cancel", response_model=BookingDTO, tags=["Task 3 · Stations & Bookings (Contract v1)"])
async def cancel_booking(
    booking_id: str,
    x_session_token: str | None = Header(default=None),
) -> BookingDTO:
    booking = store.bookings.get(booking_id)
    if booking is None:
        raise AppError(404, "BOOKING_NOT_FOUND", f"Booking '{booking_id}' not found.")
    cand = _require_candidate_ownership(booking.candidate_id, x_session_token)
    if booking.status == "booked":
        old_station = store.stations.get(booking.station_id)
        if old_station:
            for s in old_station.slots:
                if s.slot_start == booking.slot_start:
                    s.remaining_seats += 1
        booking.status = "cancelled"
        booking.updated_at = utcnow()
        cand.status = "complete"
        cand.updated_at = booking.updated_at
        store.emit_event(
            "booking.cancelled",
            {"booking_id": booking.id, "candidate_id": cand.id, "station_id": booking.station_id},
        )
    return booking


@app.post("/api/v1/handoffs", response_model=HandoffDTO, tags=["Task 3 · Stations & Bookings (Contract v1)"])
async def create_handoff(
    body: HandoffCreateRequest,
    x_session_token: str | None = Header(default=None),
) -> HandoffDTO:
    cand = _require_candidate_ownership(body.candidate_id, x_session_token)
    now = utcnow()
    handoff = HandoffDTO(
        id=f"ho-{uuid.uuid4().hex[:10]}",
        session_id=body.session_id,
        candidate_id=cand.id,
        city_id=body.city_id,
        reason=body.reason,
        summary=body.summary or "求职者主动发起转人工咨询",
        status="queued",
        created_at=now,
    )
    store.handoffs[handoff.id] = handoff
    cand.status = "handoff"
    cand.updated_at = now
    store.emit_event(
        "handoff.requested",
        {
            "handoff_id": handoff.id,
            "session_id": body.session_id,
            "candidate_id": cand.id,
            "reason": body.reason,
        },
    )
    return handoff


# --- Task 5: Consent, DSAR & PII Vault ---
@app.post("/api/v1/consents", response_model=ConsentRecordItem, tags=["Task 5 · Consent & DSAR (Contract v1)"])
async def record_consent(
    body: ConsentRecordRequest,
    x_session_token: str | None = Header(default=None),
) -> ConsentRecordItem:
    cand = _require_candidate_ownership(body.candidate_id, x_session_token)
    ts = body.consented_at or utcnow()
    rec = ConsentRecordItem(
        id=f"cons-{uuid.uuid4().hex[:10]}",
        candidate_id=cand.id,
        consent_version=body.consent_version,
        channel=body.channel,
        purpose=body.purpose,
        status="active",
        consented_at=ts,
    )
    store.consents.setdefault(cand.id, []).insert(0, rec)
    cand.consent_version = body.consent_version
    cand.consent_at = ts
    cand.updated_at = utcnow()
    return rec


@app.get("/api/v1/consents/{candidate_id}", response_model=list[ConsentRecordItem], tags=["Task 5 · Consent & DSAR (Contract v1)"])
async def list_consents(
    candidate_id: str,
    x_session_token: str | None = Header(default=None),
) -> list[ConsentRecordItem]:
    _require_candidate_ownership(candidate_id, x_session_token)
    return store.consents.get(candidate_id, [])


@app.post("/api/v1/consents/withdraw", response_model=ConsentWithdrawResponse, tags=["Task 5 · Consent & DSAR (Contract v1)"])
async def withdraw_consent(
    body: ConsentWithdrawRequest,
    x_session_token: str | None = Header(default=None),
) -> ConsentWithdrawResponse:
    cand = _require_candidate_ownership(body.candidate_id, x_session_token)
    now = utcnow()

    for rec in store.consents.get(cand.id, []):
        if rec.status == "active":
            rec.status = "withdrawn"
            rec.withdrawn_at = now

    shredded = store.shred_candidate_tokens(cand.id)

    deleted_msgs = 0
    for sess in store.sessions.values():
        if sess.candidate_id == cand.id:
            deleted_msgs += len(sess.messages)
            sess.messages.clear()
            sess.filled_slots.clear()
            sess.state = "revoked"
            sess.revoked = True

    cancelled_bookings = 0
    for bk in store.bookings.values():
        if bk.candidate_id == cand.id and bk.status == "booked":
            bk.status = "cancelled"
            bk.updated_at = now
            cancelled_bookings += 1

    # Remove candidate profile after withdrawal
    store.candidates.pop(cand.id, None)

    receipt_id = f"rcpt-{uuid.uuid4().hex[:12]}"
    return ConsentWithdrawResponse(
        receipt_id=receipt_id,
        candidate_id=cand.id,
        status="deleted",
        shredded_tokens_count=shredded,
        deleted_messages_count=deleted_msgs,
        cancelled_bookings_count=cancelled_bookings,
        executed_at=now,
        message="已撤回全部授权并立即销毁加密保险箱令牌与个人报名档案，本地缓存与会话将同步清空。",
    )


@app.post("/api/v1/dsar", response_model=DSARItem, tags=["Task 5 · Consent & DSAR (Contract v1)"])
async def create_dsar(
    body: DSARCreateRequest,
    x_session_token: str | None = Header(default=None),
) -> DSARItem:
    _require_candidate_ownership(body.candidate_id, x_session_token)
    now = utcnow()
    item = DSARItem(
        id=f"dsar-{uuid.uuid4().hex[:10]}",
        candidate_id=body.candidate_id,
        request_type=body.request_type,
        channel=body.channel,
        status="pending",
        due_at=now + datetime.timedelta(days=15),
        sla_status="on_track",
        result=body.payload if body.payload else None,
        created_at=now,
    )
    store.dsar_requests[item.id] = item
    return item


@app.post("/api/v1/dsar/{request_id}/process", response_model=DSARItem, tags=["Task 5 · Consent & DSAR (Contract v1)"])
async def process_dsar(
    request_id: str,
    x_session_token: str | None = Header(default=None),
) -> DSARItem:
    item = store.dsar_requests.get(request_id)
    if item is None:
        raise AppError(404, "DSAR_NOT_FOUND", f"DSAR request '{request_id}' not found.")
    cand = _require_candidate_ownership(item.candidate_id, x_session_token)
    now = utcnow()

    if item.request_type == "view":
        item.result = {
            "candidate": cand.model_dump(mode="json"),
            "consents": [c.model_dump(mode="json") for c in store.consents.get(cand.id, [])],
            "active_booking": (
                store.get_active_booking_for_candidate(cand.id).model_dump(mode="json")
                if store.get_active_booking_for_candidate(cand.id)
                else None
            ),
        }
    elif item.request_type == "rectify":
        updates = item.result or {}
        allowed = {"area_text", "job_type", "has_ebike", "start_text", "experience_text", "health_cert", "birth_ym"}
        applied: dict[str, Any] = {}
        for k, v in updates.items():
            if k in allowed and v is not None:
                setattr(cand, k, v)
                applied[k] = v
        if "name" in updates and isinstance(updates["name"], str) and updates["name"].strip():
            entry = store.tokenize("name", updates["name"].strip(), owner_candidate_id=cand.id)
            cand.name_token = entry.token
            cand.name_masked = entry.masked
            applied["name_masked"] = entry.masked
        cand.updated_at = now
        store.emit_event("candidate.updated", {"candidate_id": cand.id, "rectified_fields": list(applied.keys())})
        item.result = {"updated_fields": applied, "candidate": cand.model_dump(mode="json")}
    elif item.request_type == "export_copy":
        item.result = {
            "export_schema": "rider-recruitment-dsar-copy-v1",
            "exported_at": now.isoformat(),
            "candidate": cand.model_dump(mode="json"),
            "consents": [c.model_dump(mode="json") for c in store.consents.get(cand.id, [])],
            "bookings": [b.model_dump(mode="json") for b in store.bookings.values() if b.candidate_id == cand.id],
        }
    elif item.request_type == "delete":
        withdraw_res = await withdraw_consent(
            ConsentWithdrawRequest(candidate_id=cand.id, reason="DSAR delete request"),
            x_session_token=x_session_token,
        )
        item.result = withdraw_res.model_dump(mode="json")

    item.status = "completed"
    item.sla_status = "completed"
    item.completed_at = now
    return item


@app.get("/api/v1/dsar", response_model=list[DSARItem], tags=["Task 5 · Consent & DSAR (Contract v1)"])
async def list_dsar(candidate_id: str | None = Query(default=None)) -> list[DSARItem]:
    items = list(store.dsar_requests.values())
    if candidate_id:
        items = [i for i in items if i.candidate_id == candidate_id]
    return items


@app.post("/api/v1/vault/tokenize", response_model=VaultTokenizeResponse, tags=["Task 5 · PII Vault (Contract v1)"])
async def vault_tokenize(body: VaultTokenizeRequest) -> VaultTokenizeResponse:
    entry = store.tokenize(body.type, body.value, owner_candidate_id=body.owner_candidate_id)
    return VaultTokenizeResponse(token=entry.token, type=entry.type, masked=entry.masked)


@app.post("/api/v1/vault/detokenize", response_model=VaultDetokenizeResponse, tags=["Task 5 · PII Vault (Contract v1)"])
async def vault_detokenize(body: VaultDetokenizeRequest) -> VaultDetokenizeResponse:
    entry = store.vault.get(body.token)
    if entry is None or entry.shredded:
        raise AppError(404, "TOKEN_NOT_FOUND", "Vault token does not exist or has been shredded.")
    return VaultDetokenizeResponse(token=entry.token, type=entry.type, value=entry.value, masked=entry.masked)


@app.get("/api/v1/vault/mask/{token}", response_model=VaultMaskResponse, tags=["Task 5 · PII Vault (Contract v1)"])
async def vault_mask(token: str) -> VaultMaskResponse:
    entry = store.vault.get(token)
    if entry is None:
        raise AppError(404, "TOKEN_NOT_FOUND", "Vault token not found.")
    return VaultMaskResponse(token=entry.token, type=entry.type, masked=entry.masked, shredded=entry.shredded)


@app.get("/api/v1/outbox", response_model=list[OutboxEventDTO], tags=["Contract v1 · Outbox Events"])
async def list_outbox_events() -> list[OutboxEventDTO]:
    return store.outbox
