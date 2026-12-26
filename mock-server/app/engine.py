"""Deterministic Contract v1 Recruitment Dialog Engine (7 slots + Policy RAG + Minor Guard)."""

from __future__ import annotations

import datetime
import re
import uuid

from app.schemas import (
    AgentAction,
    AgentMessageHistoryItem,
    AgentMessageResponse,
    AgentProgress,
    PolicyCitation,
    StationDTO,
)
from app.store import MockStore, SessionRecord, utcnow

SLOT_ORDER: tuple[str, ...] = (
    "name",
    "birth_ym",
    "area_text",
    "job_type",
    "has_ebike",
    "start_text",
    "experience_text",
)

SLOT_LABELS: dict[str, str] = {
    "name": "称呼",
    "birth_ym": "出生年月",
    "area_text": "意向区域",
    "job_type": "岗位意向",
    "has_ebike": "电动车情况",
    "start_text": "到岗时间",
    "experience_text": "配送经验",
}

SLOT_PROMPTS: dict[str, tuple[str, list[str]]] = {
    "name": (
        "请问怎么称呼您？（例如：王先生、李女士，姓名会立即加密脱敏）",
        ["王先生", "李女士", "咨询薪资政策", "转人工"],
    ),
    "birth_ym": (
        "请问您的出生年月是？（例如：1995-08 或 93年5月，仅用于核验年满 18 周岁）",
        ["1995-08", "1998-03", "2001-11", "转人工"],
    ),
    "area_text": (
        "请问您希望在哪个区或街道附近配送？（例如：朝阳区望京街道）",
        ["朝阳区望京街道", "朝阳区双井街道", "海淀区中关村街道", "转人工"],
    ),
    "job_type": (
        "请问您倾向全职还是兼职？",
        ["全职骑手", "兼职众包", "还没定，先了解", "转人工"],
    ),
    "has_ebike": (
        "请问您目前是否自带合规电动车？",
        ["自带电动车", "暂没有，考虑站点租车", "咨询租车政策", "转人工"],
    ),
    "start_text": (
        "请问您预计最快什么时候可以到岗？",
        ["本周内可到岗", "下周一到岗", "随时可以上岗", "转人工"],
    ),
    "experience_text": (
        "请问您之前有外卖或同城配送经验吗？",
        ["新手无经验，愿意培训", "有1年外卖配送经验", "有2年以上配送经验", "转人工"],
    ),
}

POLICY_KB: list[dict[str, str | list[str]]] = [
    {
        "keywords": ["薪资", "工资", "收入", "单价", "多少钱", "结算", "补贴", "提成", "计件"],
        "doc_name": "2026城市骑手招募与计酬说明",
        "version": "v2.4",
        "section": "第 2 章 · 计件规则与结算说明",
        "answer": (
            "本岗位采用多劳多得计件方式，订单报酬由基础配送费、距离阶梯、时段/天气活动补贴构成，实际收入因出勤天数、单量与时段差异而不同，平台不承诺固定月薪或保底收入；"
            "全职通常按月对公结算，兼职支持按周期提现（具体结算日以签约服务协议为准）。"
        ),
    },
    {
        "keywords": ["租车", "电动车", "电瓶", "换电", "车", "装备", "头盔"],
        "doc_name": "站点车辆配备与换电服务指南",
        "version": "v1.8",
        "section": "第 3.1 节 · 自带车与合作租赁说明",
        "answer": (
            "支持自带符合新国标标准的电动自行车上岗；暂无车辆的求职者可自愿选择站点合作的第三方租车与换电方案，租金及押金标准现场透明公示，不强制捆绑消费，也不收取任何报名费。"
        ),
    },
    {
        "keywords": ["健康证", "体检", "证件", "资料"],
        "doc_name": "食品安全与骑手入职健康证规范",
        "version": "v2.1",
        "section": "第 1.2 节 · 健康证办理与核验",
        "answer": (
            "餐饮外卖配送需持有效期内食品从业健康证。如当前尚未办理，仍可先预约到站面试，面试通过后站点会协助指引就近社区医院或体检中心办理；线上对话阶段不收集身份证照片、银行卡号或人脸信息。"
        ),
    },
    {
        "keywords": ["保险", "安全", "意外险", "培训", "新手", "不会"],
        "doc_name": "骑手安全保障与新手带教手册",
        "version": "v3.0",
        "section": "第 4 章 · 新手培训与每日商业保险",
        "answer": (
            "新手入职前由站点站长与老骑手提供免费安全规范、APP 操作及路线带教培训；接单当日会按城市规则配置商业意外保障（具体险种与扣费标准在签约前书面告知）。"
        ),
    },
]

_PHONE_RE = re.compile(r"(?<!\d)(1[3-9]\d{9})(?!\d)")
_ID_CARD_RE = re.compile(r"(?<!\d)(\d{17}[\dXx])(?!\d)")
_BIRTH_ISO_RE = re.compile(r"(19\d{2}|20[0-2]\d)\s*[-/.年]\s*(1[0-2]|0?[1-9])")
_BIRTH_SHORT_RE = re.compile(r"(?<!\d)([6-9]\d|0\d|1\d|2[0-5])\s*年\s*(1[0-2]|0?[1-9])\s*月?")
_HANDOFF_RE = re.compile(r"(转人工|人工客服|联系人工|找人工|找真人|人工咨询|专员联系|投诉)")
_STATION_RE = re.compile(r"(附近站点|推荐站点|预约面试|看站点|有哪些站|选站点|约时间)")
_UNKNOWN_POLICY_RE = re.compile(r"(五险一金|公积金|落户|工伤认定细则|股权|劳动仲裁)")


def _redact_text_for_llm(text: str) -> tuple[str, list[str]]:
    flags: list[str] = []
    redacted = text
    if _PHONE_RE.search(redacted):
        redacted = _PHONE_RE.sub("[PHONE_REDACTED]", redacted)
        flags.append("pii_phone_redacted")
    if _ID_CARD_RE.search(redacted):
        redacted = _ID_CARD_RE.sub("[ID_CARD_REDACTED]", redacted)
        flags.append("pii_id_card_blocked")
    return redacted, flags


def _parse_birth_ym(text: str) -> tuple[str | None, bool]:
    m = _BIRTH_ISO_RE.search(text)
    if m:
        year, month = int(m.group(1)), int(m.group(2))
    else:
        m2 = _BIRTH_SHORT_RE.search(text)
        if not m2:
            return None, False
        yy, month = int(m2.group(1)), int(m2.group(2))
        year = 1900 + yy if yy >= 50 else 2000 + yy
    if year < 1950 or year > 2026:
        return None, False
    today = utcnow().date()
    age_years = (today.year - year) + (today.month - month) / 12.0
    return f"{year:04d}-{month:02d}", age_years < 18.0


def _match_policy(text: str, city_id: str) -> tuple[str, PolicyCitation] | None:
    for item in POLICY_KB:
        keywords = item["keywords"]
        assert isinstance(keywords, list)
        if any(kw in text for kw in keywords):
            citation = PolicyCitation(
                doc_name=str(item["doc_name"]),
                version=str(item["version"]),
                section=str(item["section"]),
                city_id=city_id,
                score=0.94,
            )
            return str(item["answer"]), citation
    return None


def _next_unfilled_slot(filled: list[str]) -> str | None:
    filled_set = set(filled)
    for slot in SLOT_ORDER:
        if slot not in filled_set:
            return slot
    return None


def _extract_name(text: str, expect_name: bool) -> str | None:
    clean = _PHONE_RE.sub("", text)
    clean = _ID_CARD_RE.sub("", clean).strip(" ,，。!！?？")
    m = re.search(r"(?:我叫|姓|叫我|称呼我?)([\u4e00-\u9fa5]{1,4})", clean)
    if m:
        return m.group(1)
    m2 = re.match(r"^([\u4e00-\u9fa5]{1,4}(?:先生|女士|师傅|小姐)?)$", clean)
    if expect_name and m2:
        val = m2.group(1)
        if val not in {"全职", "兼职", "转人工", "自带", "新手", "有车", "没车", "预约"}:
            return val
    return None


def process_candidate_message(
    store: MockStore,
    sess: SessionRecord,
    raw_text: str,
) -> AgentMessageResponse:
    cand = store.candidates[sess.candidate_id]
    text = raw_text.strip()
    redacted_input, guardrail_flags = _redact_text_for_llm(text)

    # Record user message (redacted if sensitive ID card appeared)
    sess.messages.append(
        AgentMessageHistoryItem(
            id=f"msg-{uuid.uuid4().hex[:10]}",
            role="user",
            text=text if "pii_id_card_blocked" not in guardrail_flags else "[已自动拦截身份证号输入]",
            created_at=utcnow(),
        )
    )

    pii_notice = ""
    if "pii_id_card_blocked" in guardrail_flags:
        pii_notice = "安全提示：线上报名无需提供身份证号，系统已自动拦截并脱敏，不会送入模型。\n\n"

    # Extract phone opportunistically and tokenize into Vault
    phone_match = _PHONE_RE.search(text)
    if phone_match:
        entry = store.tokenize("phone", phone_match.group(1), owner_candidate_id=cand.id)
        cand.phone_token = entry.token
        cand.phone_masked = entry.masked
        if not pii_notice:
            pii_notice = f"您的联系方式已加密脱敏保存（{entry.masked}），送入模型前已自动隐藏。\n\n"

    # Already terminated for minor
    if sess.state == "ended_minor":
        reply = "感谢您的关注。因招聘岗位要求年满 18 周岁，本次报名已礼貌终止，相关记录将在 24 小时内自动清理。如有疑问可随时联系人工热线 400-800-9527。"
        return _finalize(
            store,
            sess,
            reply=reply,
            quick_replies=["查看隐私自助中心"],
            actions=["end_minor"],
            citations=[],
            stations=[],
            guardrail_flags=guardrail_flags,
            redacted_input=redacted_input,
        )

    # Explicit handoff request
    if _HANDOFF_RE.search(text):
        sess.state = "handoff"
        cand.status = "handoff"
        cand.updated_at = utcnow()
        store.emit_event(
            "handoff.requested",
            {
                "session_id": sess.session_id,
                "candidate_id": cand.id,
                "reason": "user_requested",
                "source_channel": cand.source_channel,
            },
        )
        reply = (
            f"{pii_notice}已为您提交人工招聘专员接入请求！专员预计 3 分钟内与您联系，您也可以直接拨打咨询专线 400-800-9527。"
            "在等待期间，您仍可随时继续回复完成自助报名。"
        )
        return _finalize(
            store,
            sess,
            reply=reply,
            quick_replies=["继续完成报名", "查看附近站点", "打开隐私中心"],
            actions=["handoff"],
            citations=[],
            stations=[],
            guardrail_flags=guardrail_flags,
            redacted_input=redacted_input,
        )

    # Out-of-scope policy -> refuse to hallucinate, escalate to human
    if _UNKNOWN_POLICY_RE.search(text):
        sess.state = "handoff"
        cand.status = "handoff"
        cand.updated_at = utcnow()
        reply = (
            f"{pii_notice}抱歉，关于该专项政策细节当前公开知识库中暂无明确条文，为避免误导，我不能自行编造答复。"
            "已为您开启人工专员入口，建议点击「转人工」或拨打 400-800-9527 获取准确说明。"
        )
        return _finalize(
            store,
            sess,
            reply=reply,
            quick_replies=["转人工", "继续完成报名"],
            actions=["handoff"],
            citations=[],
            stations=[],
            guardrail_flags=guardrail_flags + ["policy_kb_miss_handoff"],
            redacted_input=redacted_input,
        )

    current_expected = _next_unfilled_slot(sess.filled_slots)
    policy_hit = _match_policy(text, sess.city_id)
    citations: list[PolicyCitation] = []
    actions: list[AgentAction] = []
    stations: list[StationDTO] = []

    # Policy Q&A (can happen mid-flow without losing progress!)
    is_pure_policy_q = policy_hit is not None and (
        any(k in text for k in ("政策", "怎么", "多少", "吗", "？", "?", "咨询", "请问", "规则", "费用", "补贴"))
        and current_expected != "has_ebike"
        or "咨询" in text
    )
    if policy_hit is not None and is_pure_policy_q:
        ans, cite = policy_hit
        citations.append(cite)
        next_slot = _next_unfilled_slot(sess.filled_slots)
        if next_slot:
            prompt_q, prompt_qr = SLOT_PROMPTS[next_slot]
            reply = f"{pii_notice}{ans}\n\n我们继续当前第 {len(sess.filled_slots) + 1}/7 项（{SLOT_LABELS[next_slot]}）：{prompt_q}"
            return _finalize(
                store,
                sess,
                reply=reply,
                quick_replies=prompt_qr,
                actions=[],
                citations=citations,
                stations=[],
                guardrail_flags=guardrail_flags,
                redacted_input=redacted_input,
            )
        else:
            stations = store.list_nearby_stations(sess.city_id, cand.area_text, limit=3)
            reply = f"{pii_notice}{ans}\n\n您的 7 项基础信息已收集完成，可直接选择下方附近站点与时段预约面试："
            return _finalize(
                store,
                sess,
                reply=reply,
                quick_replies=["查看附近站点", "转人工"],
                actions=["show_stations"],
                citations=citations,
                stations=stations,
                guardrail_flags=guardrail_flags,
                redacted_input=redacted_input,
            )

    # Extract slots from message
    newly_filled: list[str] = []

    # 1. Birth year-month & minor gate (checked FIRST for safety!)
    birth_ym, is_minor = _parse_birth_ym(text)
    if birth_ym:
        cand.birth_ym = birth_ym
        if "birth_ym" not in sess.filled_slots:
            sess.filled_slots.append("birth_ym")
            newly_filled.append("birth_ym")
        if is_minor:
            sess.state = "ended_minor"
            cand.status = "rejected"
            cand.retention_until = utcnow() + datetime.timedelta(hours=24)
            cand.updated_at = utcnow()
            reply = (
                f"{pii_notice}非常感谢您的关注！系统核验出生年月为 {birth_ym}，未满 18 周岁。"
                "依据国家劳动保护及平台安全规定，骑手岗位仅面向年满 18 周岁求职者开放。"
                "我们已礼貌终止本次信息收集，不再继续追问，相关记录将在 24 小时内自动清理。"
            )
            return _finalize(
                store,
                sess,
                reply=reply,
                quick_replies=["查看隐私自助中心"],
                actions=["end_minor"],
                citations=[],
                stations=[],
                guardrail_flags=guardrail_flags + ["minor_age_gate_triggered"],
                redacted_input=redacted_input,
            )

    # 2. Health cert opportunistic extraction
    if "健康证" in text:
        if any(k in text for k in ("有健康证", "已有", "持有")):
            cand.health_cert = "holding"
        elif any(k in text for k in ("办理中", "正在办")):
            cand.health_cert = "processing"
        elif any(k in text for k in ("没有", "未办", "暂无")):
            cand.health_cert = "none"

    # 3. Name
    if "name" not in sess.filled_slots:
        name_val = _extract_name(text, expect_name=(current_expected == "name"))
        if name_val:
            entry = store.tokenize("name", name_val, owner_candidate_id=cand.id)
            cand.name_token = entry.token
            cand.name_masked = entry.masked
            sess.filled_slots.append("name")
            newly_filled.append("name")

    # 4. Area
    if "area_text" not in sess.filled_slots:
        if any(k in text for k in ("区", "街道", "路", "镇", "望京", "国贸", "双井", "中关村", "海淀", "朝阳", "徐汇", "南山")) or current_expected == "area_text":
            if current_expected == "area_text" or len(text) >= 2:
                if not any(k in text for k in ("全职", "兼职", "电动车", "新手")) or current_expected == "area_text":
                    cand.area_text = text[:64]
                    sess.filled_slots.append("area_text")
                    newly_filled.append("area_text")

    # 5. Job type
    if "job_type" not in sess.filled_slots:
        if "全职" in text:
            cand.job_type = "fulltime"
            sess.filled_slots.append("job_type")
            newly_filled.append("job_type")
        elif "兼职" in text or "众包" in text:
            cand.job_type = "parttime"
            sess.filled_slots.append("job_type")
            newly_filled.append("job_type")
        elif any(k in text for k in ("还没定", "先了解", "都可以", "不确定")) and current_expected == "job_type":
            cand.job_type = "undecided"
            sess.filled_slots.append("job_type")
            newly_filled.append("job_type")

    # 6. E-bike
    if "has_ebike" not in sess.filled_slots:
        if any(k in text for k in ("自带", "有电动车", "自己有车", "有车")) and "没有" not in text and "暂无" not in text:
            cand.has_ebike = True
            sess.filled_slots.append("has_ebike")
            newly_filled.append("has_ebike")
        elif any(k in text for k in ("没有", "暂无", "没车", "租车", "考虑租")):
            cand.has_ebike = False
            sess.filled_slots.append("has_ebike")
            newly_filled.append("has_ebike")

    # 7. Start date
    if "start_text" not in sess.filled_slots:
        if any(k in text for k in ("本周", "下周", "明天", "随时", "立刻", "月底", "月初", "天后", "上岗", "到岗")) or current_expected == "start_text":
            if current_expected == "start_text" or not newly_filled:
                cand.start_text = text[:64]
                sess.filled_slots.append("start_text")
                newly_filled.append("start_text")

    # 8. Experience
    if "experience_text" not in sess.filled_slots:
        if any(k in text for k in ("新手", "无经验", "没干过", "经验", "跑过", "送过", "外卖", "快递", "配送")) or current_expected == "experience_text":
            if current_expected == "experience_text" or "经验" in text or "新手" in text:
                cand.experience_text = text[:128]
                sess.filled_slots.append("experience_text")
                newly_filled.append("experience_text")

    # Keep canonical order
    sess.filled_slots = [s for s in SLOT_ORDER if s in set(sess.filled_slots)]
    cand.updated_at = utcnow()
    if newly_filled:
        cand.status = "collecting"
        store.emit_event(
            "candidate.updated",
            {"candidate_id": cand.id, "filled_slots": sess.filled_slots},
        )

    # Explicit station query
    if _STATION_RE.search(text):
        stations = store.list_nearby_stations(sess.city_id, cand.area_text, limit=3)
        actions = ["show_stations"]
        reply = f"{pii_notice}已为您匹配 {cand.area_text or '当前城市'} 附近在招示范站点，您可以直接点击下方任意可约时段完成到站面试预约："
        return _finalize(
            store,
            sess,
            reply=reply,
            quick_replies=["咨询薪资政策", "咨询租车政策", "转人工"],
            actions=actions,
            citations=citations,
            stations=stations,
            guardrail_flags=guardrail_flags,
            redacted_input=redacted_input,
        )

    # Check if all 7 slots completed!
    next_slot = _next_unfilled_slot(sess.filled_slots)
    if next_slot is None:
        if sess.state != "booked":
            sess.state = "completed"
            cand.status = "complete"
            cand.updated_at = utcnow()
            store.emit_event(
                "candidate.completed",
                {"candidate_id": cand.id, "source_channel": cand.source_channel},
            )
        stations = store.list_nearby_stations(sess.city_id, cand.area_text, limit=3)
        actions = ["show_stations"]
        reply = (
            f"{pii_notice}太棒了！您的 7 项报名信息已全部收集完成（7/7）🎉\n"
            f"已根据您的意向区域（{cand.area_text or '当前城市'}）为您匹配到以下在招站点，点击任意时段即可一键预约到站面试，也可以先咨询薪资/租车/健康证政策："
        )
        return _finalize(
            store,
            sess,
            reply=reply,
            quick_replies=["咨询薪资政策", "咨询健康证政策", "转人工"],
            actions=actions,
            citations=citations,
            stations=stations,
            guardrail_flags=guardrail_flags,
            redacted_input=redacted_input,
        )

    # Ask next unfilled slot
    prompt_q, prompt_qr = SLOT_PROMPTS[next_slot]
    ack = ""
    if newly_filled:
        labels = "、".join(SLOT_LABELS[s] for s in newly_filled)
        ack = f"已记录您的{labels}（当前进度 {len(sess.filled_slots)}/7）。\n"
    elif policy_hit is not None:
        ans, cite = policy_hit
        citations.append(cite)
        ack = f"{ans}\n\n"
    else:
        ack = f"收到，我们继续完善第 {len(sess.filled_slots) + 1}/7 项（{SLOT_LABELS[next_slot]}）：\n"

    reply = f"{pii_notice}{ack}{prompt_q}"
    return _finalize(
        store,
        sess,
        reply=reply,
        quick_replies=prompt_qr,
        actions=actions,
        citations=citations,
        stations=stations,
        guardrail_flags=guardrail_flags,
        redacted_input=redacted_input,
    )


def _finalize(
    store: MockStore,
    sess: SessionRecord,
    *,
    reply: str,
    quick_replies: list[str],
    actions: list[AgentAction],
    citations: list[PolicyCitation],
    stations: list[StationDTO],
    guardrail_flags: list[str],
    redacted_input: str,
) -> AgentMessageResponse:
    cand = store.candidates[sess.candidate_id]
    sess.messages.append(
        AgentMessageHistoryItem(
            id=f"msg-{uuid.uuid4().hex[:10]}",
            role="assistant",
            text=reply,
            quick_replies=quick_replies,
            actions=actions,
            citations=citations,
            stations=stations,
            created_at=utcnow(),
        )
    )
    return AgentMessageResponse(
        reply=reply,
        quick_replies=quick_replies,
        progress=AgentProgress(done=len(sess.filled_slots), total=7, fields=list(sess.filled_slots)),
        actions=actions,
        candidate=cand,
        state=sess.state,
        citations=citations,
        stations=stations,
        booking=store.get_active_booking_for_candidate(cand.id),
        degraded_mode=False,
        guardrail_flags=guardrail_flags,
        redacted_input_sent_to_llm=redacted_input,
    )
