"""In-memory synthetic Contract v1 data store with Vault tokenization & HMAC-SHA256 outbox."""

from __future__ import annotations

import datetime
import hashlib
import hmac
import json
import os
import secrets
import uuid
from dataclasses import dataclass, field
from typing import Any

from app.schemas import (
    AgentMessageHistoryItem,
    BookingDTO,
    CandidateContractDTO,
    ConsentRecordItem,
    DSARItem,
    HandoffDTO,
    OutboxEventDTO,
    SlotDTO,
    StationDTO,
)

UTC = datetime.timezone.utc
WEBHOOK_SECRET = os.getenv("WEBHOOK_HMAC_SECRET", "dev-contract-v1-hmac-secret-change-in-prod")


def utcnow() -> datetime.datetime:
    return datetime.datetime.now(UTC)


def mask_value(pii_type: str, raw: str) -> str:
    text = raw.strip()
    if pii_type == "phone":
        digits = "".join(ch for ch in text if ch.isdigit())
        if len(digits) >= 7:
            return f"{digits[:3]}****{digits[-4:]}"
        return "***"
    if pii_type == "name":
        if len(text) <= 1:
            return "*"
        return f"{text[0]}{'*' * max(2, len(text) - 1)}"
    if pii_type == "id_card":
        if len(text) >= 8:
            return f"{text[:3]}***********{text[-4:]}"
        return "****"
    return "***"


@dataclass
class VaultEntry:
    token: str
    type: str
    value: str
    masked: str
    owner_candidate_id: str | None = None
    shredded: bool = False


@dataclass
class SessionRecord:
    session_id: str
    candidate_id: str
    session_token: str
    city_id: str
    source_channel: str
    state: str = "collecting"  # collecting | completed | booked | handoff | ended_minor | revoked
    filled_slots: list[str] = field(default_factory=list)
    messages: list[AgentMessageHistoryItem] = field(default_factory=list)
    revoked: bool = False


def _default_slots_for(station_id: str) -> list[SlotDTO]:
    tomorrow = (utcnow() + datetime.timedelta(days=1)).date()
    day2 = (utcnow() + datetime.timedelta(days=2)).date()
    return [
        SlotDTO(
            station_id=station_id,
            slot_start=f"{tomorrow.isoformat()}T10:00:00+08:00",
            slot_label=f"明天 ({tomorrow.month}月{tomorrow.day}日) 10:00-11:00",
            remaining_seats=4,
        ),
        SlotDTO(
            station_id=station_id,
            slot_start=f"{tomorrow.isoformat()}T14:30:00+08:00",
            slot_label=f"明天 ({tomorrow.month}月{tomorrow.day}日) 14:30-15:30",
            remaining_seats=6,
        ),
        SlotDTO(
            station_id=station_id,
            slot_start=f"{day2.isoformat()}T10:00:00+08:00",
            slot_label=f"后天 ({day2.month}月{day2.day}日) 10:00-11:00",
            remaining_seats=5,
        ),
    ]


def _seed_stations() -> dict[str, StationDTO]:
    checklist = [
        "携带本人有效身份证件（仅用于现场实名核验，线上不收集）",
        "如已有有效食品健康证可一并携带，未办理站点可指导就近预约",
        "穿着便于骑行试驾的平底鞋，现场提供试骑车辆与安全头盔",
        "提前 10 分钟到达站点前台，报姓名与预约手机号后四位签到",
    ]
    raw = [
        StationDTO(
            id="st-bj-wangjing",
            name="北京望京示范配送站",
            city_id="beijing",
            district="朝阳区",
            address="北京市朝阳区望京街道阜通东大街12号院东门一层（合成演示地址）",
            lat=39.9929,
            lng=116.4732,
            open_quota=12,
            distance_km=1.2,
            manager_name_masked="赵**（站长）",
            manager_virtual_phone="400-881-0101,601",
            arrival_checklist=checklist,
            slots=_default_slots_for("st-bj-wangjing"),
        ),
        StationDTO(
            id="st-bj-guomao",
            name="北京国贸双井配送站",
            city_id="beijing",
            district="朝阳区",
            address="北京市朝阳区双井街道广渠门外大街8号底商（合成演示地址）",
            lat=39.8937,
            lng=116.4618,
            open_quota=8,
            distance_km=2.8,
            manager_name_masked="钱**（站长）",
            manager_virtual_phone="400-881-0101,602",
            arrival_checklist=checklist,
            slots=_default_slots_for("st-bj-guomao"),
        ),
        StationDTO(
            id="st-bj-zhongguancun",
            name="北京中关村海淀配送站",
            city_id="beijing",
            district="海淀区",
            address="北京市海淀区中关村街道海淀大街27号南侧（合成演示地址）",
            lat=39.9809,
            lng=116.3168,
            open_quota=15,
            distance_km=4.1,
            manager_name_masked="孙**（站长）",
            manager_virtual_phone="400-881-0101,603",
            arrival_checklist=checklist,
            slots=_default_slots_for("st-bj-zhongguancun"),
        ),
        StationDTO(
            id="st-sh-xuhui",
            name="上海徐家汇示范配送站",
            city_id="shanghai",
            district="徐汇区",
            address="上海市徐汇区漕溪北路88号配楼（合成演示地址）",
            lat=31.1932,
            lng=121.4375,
            open_quota=10,
            distance_km=1.5,
            manager_name_masked="周**（站长）",
            manager_virtual_phone="400-881-0201,611",
            arrival_checklist=checklist,
            slots=_default_slots_for("st-sh-xuhui"),
        ),
        StationDTO(
            id="st-sz-nanshan",
            name="深圳南山科技园配送站",
            city_id="shenzhen",
            district="南山区",
            address="深圳市南山区粤海街道科苑路15号一层（合成演示地址）",
            lat=22.5405,
            lng=113.9431,
            open_quota=14,
            distance_km=1.8,
            manager_name_masked="吴**（站长）",
            manager_virtual_phone="400-881-0301,621",
            arrival_checklist=checklist,
            slots=_default_slots_for("st-sz-nanshan"),
        ),
    ]
    return {s.id: s for s in raw}


class MockStore:
    def __init__(self) -> None:
        self.reset()

    def reset(self) -> None:
        self.stations: dict[str, StationDTO] = _seed_stations()
        self.candidates: dict[str, CandidateContractDTO] = {}
        self.sessions: dict[str, SessionRecord] = {}
        self.token_to_session: dict[str, str] = {}
        self.vault: dict[str, VaultEntry] = {}
        self.consents: dict[str, list[ConsentRecordItem]] = {}
        self.bookings: dict[str, BookingDTO] = {}
        self.handoffs: dict[str, HandoffDTO] = {}
        self.dsar_requests: dict[str, DSARItem] = {}
        self.outbox: list[OutboxEventDTO] = []

    def emit_event(self, event_type: str, payload: dict[str, Any]) -> OutboxEventDTO:
        body = json.dumps(
            {"event_type": event_type, "payload": payload},
            ensure_ascii=False,
            sort_keys=True,
            default=str,
        )
        sig = hmac.new(WEBHOOK_SECRET.encode("utf-8"), body.encode("utf-8"), hashlib.sha256).hexdigest()
        evt = OutboxEventDTO(
            id=f"evt-{uuid.uuid4().hex[:12]}",
            event_type=event_type,
            payload=payload,
            signature_hex=sig,
            created_at=utcnow(),
        )
        self.outbox.append(evt)
        return evt

    def tokenize(self, pii_type: str, value: str, owner_candidate_id: str | None = None) -> VaultEntry:
        token = f"vtok_{pii_type}_{secrets.token_hex(8)}"
        entry = VaultEntry(
            token=token,
            type=pii_type,
            value=value.strip(),
            masked=mask_value(pii_type, value),
            owner_candidate_id=owner_candidate_id,
            shredded=False,
        )
        self.vault[token] = entry
        return entry

    def shred_candidate_tokens(self, candidate_id: str) -> int:
        count = 0
        for entry in self.vault.values():
            if entry.owner_candidate_id == candidate_id and not entry.shredded:
                entry.value = ""
                entry.masked = "[已删除]"
                entry.shredded = True
                count += 1
        return count

    def get_active_booking_for_candidate(self, candidate_id: str) -> BookingDTO | None:
        matched = [b for b in self.bookings.values() if b.candidate_id == candidate_id]
        if not matched:
            return None
        matched.sort(key=lambda b: b.updated_at, reverse=True)
        for b in matched:
            if b.status == "booked":
                return b
        return matched[0]

    def list_nearby_stations(
        self, city_id: str = "beijing", area_text: str | None = None, limit: int = 3
    ) -> list[StationDTO]:
        candidates = [s for s in self.stations.values() if s.city_id == city_id]
        if not candidates:
            candidates = list(self.stations.values())
        if area_text:
            def _score(st: StationDTO) -> tuple[int, float]:
                hit = 0 if (st.district in area_text or any(k in area_text for k in (st.name[2:4], "望京", "双井", "中关村") if k in st.name or k in st.address)) else 1
                return (hit, st.distance_km)

            candidates.sort(key=_score)
        else:
            candidates.sort(key=lambda s: s.distance_km)
        return candidates[:limit]


store = MockStore()
