"""Contract v1 integration & schema tests for the Candidate H5 Mock API Server."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.store import store


@pytest.fixture(autouse=True)
def _reset_store():
    store.reset()
    yield


client = TestClient(app)


def test_healthz_and_openapi_contract():
    r = client.get("/healthz")
    assert r.status_code == 200
    assert r.json()["status"] == "ok"

    spec = client.get("/openapi.json")
    assert spec.status_code == 200
    paths = spec.json()["paths"]
    for required in (
        "/api/v1/agent/sessions",
        "/api/v1/agent/sessions/{session_id}/messages",
        "/api/v1/agent/sessions/{session_id}",
        "/api/v1/stations/nearby",
        "/api/v1/bookings",
        "/api/v1/bookings/{booking_id}/reschedule",
        "/api/v1/bookings/{booking_id}/cancel",
        "/api/v1/consents",
        "/api/v1/consents/withdraw",
        "/api/v1/dsar",
        "/api/v1/vault/tokenize",
    ):
        assert required in paths, f"Missing Contract v1 path: {required}"


def test_full_7_slot_collection_policy_citation_and_booking_lifecycle():
    # 1. Session creation with source_channel & consent metadata
    s = client.post(
        "/api/v1/agent/sessions",
        json={
            "city_id": "beijing",
            "source_channel": "poster_bj_01",
            "consent_version": "v1.0",
            "consent_at": "2026-12-26T06:00:00Z",
            "channel": "wechat_h5",
        },
    )
    assert s.status_code == 200
    data = s.json()
    sid = data["session_id"]
    cid = data["candidate_id"]
    headers = {"X-Session-Token": data["session_token"]}
    assert data["source_channel"] == "poster_bj_01"
    assert data["consent_version"] == "v1.0"
    assert data["progress"] == {"done": 0, "total": 7, "fields": []}

    # 2. Policy Q&A mid-flow returns citation & disclaimer without losing progress
    pq = client.post(f"/api/v1/agent/sessions/{sid}/messages", json={"text": "请问薪资单价怎么结算？"}, headers=headers)
    assert pq.status_code == 200
    pq_body = pq.json()
    assert len(pq_body["citations"]) == 1
    assert pq_body["citations"][0]["doc_name"] == "2026城市骑手招募与计酬说明"
    assert "不构成收入或录用承诺" in pq_body["citations"][0]["disclaimer"]

    # 3. Complete all 7 recruitment fields + phone masking verification
    turns = [
        "王测试 13800008000",
        "1995-08",
        "朝阳区望京街道",
        "全职骑手",
        "自带电动车",
        "本周内可到岗",
        "有1年外卖配送经验",
    ]
    last_body = None
    for utterance in turns:
        res = client.post(f"/api/v1/agent/sessions/{sid}/messages", json={"text": utterance}, headers=headers)
        assert res.status_code == 200
        last_body = res.json()

    assert last_body is not None
    assert last_body["progress"]["done"] == 7
    assert last_body["progress"]["total"] == 7
    assert "show_stations" in last_body["actions"]
    assert len(last_body["stations"]) >= 1
    assert last_body["candidate"]["name_masked"] == "王**"
    assert last_body["candidate"]["phone_masked"] == "138****8000"
    assert "13800008000" not in last_body["redacted_input_sent_to_llm"]

    # 4. Book a slot -> reschedule -> cancel
    station = last_body["stations"][0]
    slot0 = station["slots"][0]
    slot1 = station["slots"][1]
    bk = client.post(
        "/api/v1/bookings",
        json={"candidate_id": cid, "station_id": station["id"], "slot_start": slot0["slot_start"]},
        headers=headers,
    )
    assert bk.status_code == 200
    booking = bk.json()
    assert booking["status"] == "booked"
    assert "****" in booking["manager_virtual_phone_display"]

    rs = client.post(
        f"/api/v1/bookings/{booking['id']}/reschedule",
        json={"slot_start": slot1["slot_start"]},
        headers=headers,
    )
    assert rs.status_code == 200
    assert rs.json()["slot_start"] == slot1["slot_start"]

    cn = client.post(f"/api/v1/bookings/{booking['id']}/cancel", headers=headers)
    assert cn.status_code == 200
    assert cn.json()["status"] == "cancelled"

    # 5. Outbox events carry HMAC-SHA256 signatures
    evts = client.get("/api/v1/outbox").json()
    types = {e["event_type"] for e in evts}
    assert {"candidate.created", "candidate.completed", "booking.created", "booking.cancelled"}.issubset(types)
    assert all(len(e["signature_hex"]) == 64 for e in evts)


def test_minor_under_18_stops_immediately():
    s = client.post(
        "/api/v1/agent/sessions",
        json={"city_id": "beijing", "source_channel": "poster_bj_02", "consent_version": "v1.0"},
    ).json()
    headers = {"X-Session-Token": s["session_token"]}
    client.post(f"/api/v1/agent/sessions/{s['session_id']}/messages", json={"text": "李小明"}, headers=headers)
    r = client.post(f"/api/v1/agent/sessions/{s['session_id']}/messages", json={"text": "2011-05"}, headers=headers)
    assert r.status_code == 200
    body = r.json()
    assert "end_minor" in body["actions"]
    assert body["state"] == "ended_minor"
    assert body["candidate"]["status"] == "rejected"


def test_dsar_four_rights_and_consent_withdrawal_shreds_data():
    s = client.post(
        "/api/v1/agent/sessions",
        json={"city_id": "beijing", "source_channel": "poster_bj_03", "consent_version": "v1.0"},
    ).json()
    sid, cid = s["session_id"], s["candidate_id"]
    headers = {"X-Session-Token": s["session_token"]}
    client.post(f"/api/v1/agent/sessions/{sid}/messages", json={"text": "张测试"}, headers=headers)

    # View
    dv = client.post("/api/v1/dsar", json={"candidate_id": cid, "request_type": "view"}, headers=headers).json()
    dv_done = client.post(f"/api/v1/dsar/{dv['id']}/process", headers=headers).json()
    assert dv_done["status"] == "completed"
    assert dv_done["result"]["candidate"]["name_masked"] == "张**"
    name_token = dv_done["result"]["candidate"]["name_token"]

    # Rectify
    dr = client.post(
        "/api/v1/dsar",
        json={"candidate_id": cid, "request_type": "rectify", "payload": {"area_text": "海淀区中关村街道", "job_type": "parttime"}},
        headers=headers,
    ).json()
    dr_done = client.post(f"/api/v1/dsar/{dr['id']}/process", headers=headers).json()
    assert dr_done["result"]["candidate"]["area_text"] == "海淀区中关村街道"
    assert dr_done["result"]["candidate"]["job_type"] == "parttime"

    # Export copy
    de = client.post("/api/v1/dsar", json={"candidate_id": cid, "request_type": "export_copy"}, headers=headers).json()
    de_done = client.post(f"/api/v1/dsar/{de['id']}/process", headers=headers).json()
    assert de_done["result"]["export_schema"] == "rider-recruitment-dsar-copy-v1"

    # Withdraw consent & delete
    w = client.post("/api/v1/consents/withdraw", json={"candidate_id": cid}, headers=headers)
    assert w.status_code == 200
    wb = w.json()
    assert wb["status"] == "deleted"
    assert wb["shredded_tokens_count"] >= 1

    # Verify session revoked & vault token shredded with unified {code, message} error
    after = client.get(f"/api/v1/agent/sessions/{sid}", headers=headers)
    assert after.status_code == 404
    assert set(after.json().keys()) == {"code", "message"}

    mask_after = client.get(f"/api/v1/vault/mask/{name_token}").json()
    assert mask_after["shredded"] is True
    assert mask_after["masked"] == "[已删除]"


def test_vault_masking_and_session_token_mismatch():
    t1 = client.post("/api/v1/vault/tokenize", json={"type": "phone", "value": "13800138000"}).json()
    assert t1["masked"] == "138****8000"
    t2 = client.post("/api/v1/vault/tokenize", json={"type": "name", "value": "王大锤"}).json()
    assert t2["masked"] == "王**"

    s = client.post(
        "/api/v1/agent/sessions",
        json={"city_id": "beijing", "source_channel": "qr_scan", "consent_version": "v1.0"},
    ).json()
    bad = client.get(f"/api/v1/agent/sessions/{s['session_id']}", headers={"X-Session-Token": "wrong_tok"})
    assert bad.status_code == 403
    assert bad.json()["code"] == "SESSION_MISMATCH"


def test_id_card_blocked_and_unknown_policy_escalates_to_handoff():
    s = client.post(
        "/api/v1/agent/sessions",
        json={"city_id": "beijing", "source_channel": "poster_bj_05", "consent_version": "v1.0"},
    ).json()
    sid = s["session_id"]
    headers = {"X-Session-Token": s["session_token"]}

    # ID card is redacted before reaching LLM and blocked from storage
    id_res = client.post(
        f"/api/v1/agent/sessions/{sid}/messages",
        json={"text": "我的身份证号是110101199508081234"},
        headers=headers,
    )
    assert id_res.status_code == 200
    body = id_res.json()
    assert "110101199508081234" not in body["redacted_input_sent_to_llm"]
    assert "pii_id_card_blocked" in body["guardrail_flags"]

    # Out-of-scope policy triggers human handoff instead of fabricating
    unk = client.post(
        f"/api/v1/agent/sessions/{sid}/messages",
        json={"text": "请问公积金和五险一金怎么交？"},
        headers=headers,
    )
    assert unk.status_code == 200
    assert "handoff" in unk.json()["actions"]


def test_session_detail_recovery_endpoint_returns_messages_and_progress():
    s = client.post(
        "/api/v1/agent/sessions",
        json={"city_id": "shanghai", "source_channel": "poster_sh_01", "consent_version": "v1.0"},
    ).json()
    sid = s["session_id"]
    headers = {"X-Session-Token": s["session_token"]}
    client.post(f"/api/v1/agent/sessions/{sid}/messages", json={"text": "赵测试"}, headers=headers)
    client.post(f"/api/v1/agent/sessions/{sid}/messages", json={"text": "1994-06"}, headers=headers)

    rec = client.get(f"/api/v1/agent/sessions/{sid}", headers=headers)
    assert rec.status_code == 200
    rb = rec.json()
    assert rb["progress"]["done"] == 2
    assert rb["source_channel"] == "poster_sh_01"
    assert len(rb["messages"]) >= 5

