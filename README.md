# rider-candidate-h5 — 骑手招聘 Agent 化信息收集平台（任务 2/5：求职者端 H5 / 小程序）

[![Contract](https://img.shields.io/badge/Contract-v1%20Aligned-0f4c81)](docs/openapi-contract-v1.json)
[![License](https://img.shields.io/badge/License-MIT-047857)](LICENSE)
[![Tests](https://img.shields.io/badge/Tests-26%2F26%20Passing-047857)](docs/VERIFICATION.md)
[![Gzip Bundle](https://img.shields.io/badge/Gzip%20Total-87.86%20KB-0f4c81)](docs/VERIFICATION.md)

面向即时配送骑手招聘场景的**求职者端移动 H5（含 Taro 4 微信小程序同源适配层）** + **共用接口契约 v1 本地 Mock 联调服务**。与全套 5 个并行子任务完全按「共用接口契约 v1」对齐，支持一键 `docker compose up` 本地全链路跑通，亦可通过环境变量无缝切换对接真实后端服务。

---

## 全套 5/5 契约互通矩阵（零集成风险）

| 任务编号 | 角色 | 仓库 | 契约对接关系 |
|---|---|---|---|
| 任务 1/5 | Agent 对话引擎 + 政策 RAG | `baijl9924/rider-recruiting-agent` | `POST /api/v1/agent/sessions*`、`GET /api/v1/agent/sessions/{id}` |
| **任务 2/5（本仓库）** | **求职者端 H5 / 小程序** | **`baijl9924/rider-candidate-h5`** | **移动端完整交互 + Taro 同源适配 + 契约 v1 本地 Mock** |
| 任务 3/5 | 招聘工作台 + 预约排班 | `baijl9924/rider-recruitment-workbench` | `/api/v1/stations/*`、`/api/v1/bookings*`、`/api/v1/handoffs` |
| 任务 4/5 | 管理驾驶舱 + 运营监控 | `baijl9924/rider-admin-cockpit` | 共享渠道 `source_channel` 漏斗与 HMAC-SHA256 Outbox 事件 |
| 任务 5/5 | 隐私保险箱 + 合规审计 | `baijl9924/rider-privacy-vault` | `/api/v1/consents*`、`/api/v1/dsar*`、`/api/v1/vault/*` |

---

## 核心功能清单（100% 覆盖任务 2/5 全部需求与 AC 0–7）

1. **渠道扫码入口（`?source_channel=poster_bj_01`）**：自动捕获并持久化 `source_channel` 与意向城市；顶部吸顶 AI 身份标识栏 **「本服务由 AI 提供 · 可随时转人工」在每一屏（告知同意 / 对话 / 预约结果 / 隐私自助）始终可见**。
2. **单屏告知同意页**：清晰列出最小必要收集的 7 项字段、明确**不收集**身份证号/银行卡/人脸等敏感信息、用途、保存期限（90 天 / 30 天 / 未成年人 24 小时自动清理）及四项权利；不勾选无法开始；拒绝同意弹出人工电话咨询出口（`400-800-9527` 合成专线，零数据采集）；勾选后按契约回传 `consent_version`（`v1.0`）与 ISO-8601 `consent_at`。
3. **AI 对话页与弱网容错**：
   - 气泡消息、可点击 `quick_replies[]`、实时 **`x/7` 进度条 + 已收集字段明细**；
   - **语音转文字按钮**（Web Speech API `SpeechRecognition` / `webkitSpeechRecognition`），浏览器不支持或拒绝权限时自动提示并优雅回退为文字输入；
   - 随时可点 **转人工** 按钮触发人工工单与专线卡片；
   - **断网重连与会话恢复**：本地持久化会话 + 离线消息暂存队列 + 自动重连同步服务端状态（Playwright 实测断网 10 秒恢复后进度与对话零丢失）；
   - **未满 18 周岁保护**：后端返回 `end_minor` 后前端礼貌终止卡片并锁定输入框，不再追问。
4. **富媒体交互卡片与预约结果页**：
   - **政策回答卡**：必带出处标签（`《文档名》版本 + 章节`）及非承诺免责声明；
   - **站点推荐卡**：展示距您距离、在招人数、实时余位可约时段，点击一键预约；
   - **预约结果页**：高德/地图坐标导航链接、站长隐私虚拟号拨打（`400-881-**** 转 601`）、在线改约时段、原生 `<dialog>` 取消确认弹窗、到站面试须知清单。
5. **个人信息自助中心（`/privacy`）**：完整支持 **查看脱敏信息 / 更正信息 / 生成并下载 JSON 副本 / 撤回授权并立即删除（销毁后端保险箱令牌 + 彻底清空 `localStorage` 与 `sessionStorage` 及内存会话）**，并提供一键联系人工入口。
6. **移动端适配、无障碍与极速首屏**：
   - 遵循 Modern Web Guidance：`<meta name="text-scale" content="scale" />`、纯 `rem`/弹性布局、动态视口 `dvh`、刘海屏 `safe-area-inset-*`、触控 `44px` 最小热区、原生 `<dialog>` `showModal()` 模态框；
   - Headless Chrome 实测 `360 / 375 / 390 / 414px` 及 **150% 系统字体放大（`24px` 根字号）全页零横向溢出、零裁切、0 控制台错误**；
   - 零重型 UI 框架，生产构建全量静态资源仅 **`87.86 KB gzip`**，保障 4G 网络首屏加载远低于 2 秒。
7. **Taro 4 微信小程序同源适配层（`h5/src/platform/taroAdapter.ts` + `h5/taro-adapter/`）**：将存储、网络监听、拨号、地图导航、导出抽离为 `PlatformAdapter` 接口，核心业务状态与契约 API 客户端 100% 同源复用。

---

## 一键启动

### 方式 A：Docker Compose 一键启动（干净机器推荐）

```bash
docker compose up --build
```

启动后访问：
- **求职者端 H5（带海报渠道参数示例）**：`http://localhost:8080/?source_channel=poster_bj_01`
- **契约 v1 Mock API OpenAPI 文档**：`http://localhost:8000/docs` 与 `http://localhost:8000/openapi.json`
- **健康检查**：`http://localhost:8080/healthz`

### 方式 B：对接真实后端微服务（任务 1 / 3 / 5）

复制 `.env.example` 为 `h5/.env` 并配置网关或各微服务地址：

```bash
# 统一 API 网关
VITE_API_BASE_URL=https://api.example.com

# 或按微服务分别指向任务 1 (#1808) / 任务 3 (#1806) / 任务 5 (#1804)
VITE_AGENT_API_URL=http://localhost:8001
VITE_BOOKING_API_URL=http://localhost:8003
VITE_PRIVACY_API_URL=http://localhost:8005
```

### 方式 C：本地开发与一条命令全量验收

```bash
# 1. 初始化依赖
python3 -m venv .venv && .venv/bin/pip install -r mock-server/requirements.txt
(cd h5 && npm install)

# 2. 一条命令跑完：契约 pytest + OpenAPI 导出 + Vitest 单元测试 + 生产构建体积检查 + Playwright E2E（含 10s 断网与 150% 字体截图）
./scripts/verify.sh
```

---

## 目录结构

```text
rider-candidate-h5/
├── docker-compose.yml              # 一键编排 mock-api (:8000) + h5-web nginx (:8080)
├── .env.example                    # 真实后端与 Mock 环境变量模板
├── scripts/verify.sh               # 一条命令全量自动化测试与构建验证脚本
├── docs/
│   ├── openapi-contract-v1.json    # 自动导出的共用接口契约 v1 OpenAPI 3.1 文档
│   ├── VERIFICATION.md             # 完整可复现验收记录（命令、输入、输出、截图、安全审计）
│   └── screenshots/                # 375/390/414px 与 150% 字体缩放实拍截图
├── mock-server/                    # Python 3.12 + FastAPI 契约 v1 本地联调 Mock 服务
│   ├── app/                        # main.py, schemas.py, store.py, engine.py
│   └── tests/test_contract_v1.py   # 7 项契约与安全集成测试
└── h5/                             # React 19 + TypeScript + Vite 移动优先 H5
    ├── src/api/                    # Contract v1 类型与韧性 HTTP 客户端
    ├── src/platform/               # Web H5 & Taro 小程序跨端适配层
    ├── src/state/                  # 会话持久化、断网自动重连与缓存清空
    ├── src/components/             # AIBanner, ProgressStrip, PolicyCard, StationCard, VoiceInputButton, ConfirmDialog, OfflineBanner
    ├── src/pages/                  # ConsentPage, ChatPage, BookingResultPage, PrivacyCenterPage
    ├── taro-adapter/               # Taro 4 微信小程序同源工程配置
    └── tests/                      # 15 项 Vitest 单元测试 + 4 大 Playwright 全链路 E2E 套件
```

---

## 许可与合规声明

- **开源协议**：本仓库采用 [MIT License](LICENSE)。所有生产与开发依赖（214 个 npm 包 + 26 个 Python 包）均经脚本核查，**0 GPL / AGPL / LGPL 依赖**，生产依赖 **0 已知高危漏洞（`npm audit --omit=dev` = 0）**。
- **合成数据承诺**：仓库内全部示例姓名（如 `王测试`）、手机号（如 `13800008000`）、专线（`400-800-9527`）与站点地址均为合成演示数据，不包含任何真实个人信息，且不会向任何境外大模型发送数据。

完整测试命令、验证输出、性能与截图证据请见 [docs/VERIFICATION.md](docs/VERIFICATION.md)。
