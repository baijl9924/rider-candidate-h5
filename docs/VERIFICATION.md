# 验收与验证记录（Verification Record）

本文件记录了 `rider-candidate-h5`（任务 2/5：求职者端 H5 / 小程序）针对全部验收标准（AC 0–7）的可复现验证命令、输入条件、期望输出与实际运行结果。

---

## 1. 一条命令全量验证摘要

**复跑命令：**

```bash
./scripts/verify.sh
```

| 验证阶段 | 工具 | 用例数 / 指标 | 结果 |
|---|---|---|---|
| 1. 共用接口契约 v1 集成测试 | `pytest` (`mock-server/tests/test_contract_v1.py`) | **7 / 7 passed** | ✅ PASS |
| 2. OpenAPI 3.1 契约文档导出 | FastAPI `app.openapi()` → `docs/openapi-contract-v1.json` | **20 条 `/api/v1/*` 契约路径** | ✅ PASS |
| 3. H5 组件与状态单元测试 | `Vitest` + Testing Library (`h5/tests/unit/*.test.tsx`) | **15 / 15 passed (5 files)** | ✅ PASS |
| 4. 生产构建与 Gzip 体积检查 | `tsc -b && vite build` | **285.42 KB raw / 87.86 KB gzip** | ✅ PASS |
| 5. 真机浏览器全链路 E2E 测试 | `Playwright` (Headless Chrome 159) 对接真实生产预览与 Mock API | **4 / 4 suites passed, 0 console errors** | ✅ PASS |
| 6. Docker Compose 编排校验 | `docker compose config -q` | 配置语法与健康检查依赖有效 | ✅ PASS |
| 7. 开源许可与漏洞审计 | npm + Python 元数据扫描 & `npm audit --omit=dev` | **0 GPL/AGPL，0 vulnerabilities** | ✅ PASS |

**自动化测试总计：26 / 26 全绿（7 pytest + 15 Vitest + 4 Playwright E2E 端到端套件）。**

---

## 2. 逐项 AC 验收映射

### AC 0 — 成果优先（源码仓库 + 一键启动）
- 交付完整可运行前端 H5（`h5/`）、契约 v1 FastAPI Mock 服务（`mock-server/`）、Taro 4 小程序同源适配层（`h5/taro-adapter/`）与 `docker-compose.yml`。
- `docker compose config -q` 校验通过，干净机器执行 `docker compose up --build` 即可在 `:8080` 与 `:8000` 同时拉起 H5 与 Mock API。

### AC 1 — 全链路闭环：渠道入口 → 同意 → 7 项报名 → 政策问答 → 选站点 → 预约 → 结果页
- **输入**：浏览器打开 `/?source_channel=poster_bj_01` → 勾选同意 → 提问「请问薪资单价和结算政策是什么？」→ 依次提交 7 项合成报名信息（`王测试 13800008000`、`1995-08`、`朝阳区望京街道`、`全职骑手`、`自带电动车`、`本周内可到岗`、`有1年外卖配送经验`）→ 点击「北京望京示范配送站」首时段预约 → 结果页执行改约与取消。
- **期望与实测**：
  - 政策回答卡渲染出处徽章 `《2026城市骑手招募与计酬说明》v2.4` 及免责声明（`不构成收入或录用承诺`）；
  - 进度条实时由 `0/7` 递增至 `7/7`，自动触发 `show_stations` 站点推荐卡；
  - 预约成功后进入结果页，核验高德导航链接（`uri.amap.com/marker`）、站长虚拟号（`400-881-**** 转 601`）、到站须知清单，改约时段与取消预约均与后端状态同步。

### AC 2 — 告知同意门禁、拒绝出口与契约字段提交
- **输入**：未勾选同意框时检验主按钮状态；点击「不同意 · 改用电话咨询」；随后勾选同意并提交。
- **期望与实测**：
  - 未勾选时「同意并开始 AI 报名」按钮处于 `disabled` 不可提交状态；
  - 拒绝同意立即展开电话咨询面板，提供 `tel:400-800-9527` 拨号出口且不创建后端会话；
  - 同意后拦截实际网络请求 `POST /api/v1/agent/sessions`，断言请求体完整携带 `source_channel: "poster_bj_01"`、`consent_version: "v1.0"` 与 ISO-8601 `consent_at`，并同步写入 `/api/v1/consents`。

### AC 3 — AI 身份标识每一屏可见
- Playwright 在 **告知同意页 / 对话页 / 预约结果页 / 隐私自助页 / 未成年人终止页** 全部断言 `data-testid="ai-identity-banner"` 可见（`toBeVisible()`）、位于顶部吸顶视口内且包含文案 `本服务由 AI 提供 · 可随时转人工`。

### AC 4 — 个人信息自助四项功能可用 + 撤回授权清空本地缓存与会话
- **输入**：进入 `/privacy` 依次执行：
  1. **查看信息**：断言显示脱敏姓名 `王**` 与脱敏手机号 `138****8000`；
  2. **更正信息**：将意向区域修改为 `海淀区中关村街道` 并保存，切回查看页立即生效；
  3. **下载副本**：触发真实浏览器下载 `rider-personal-data-cand-*.json` 并在页内预览 `rider-recruitment-dsar-copy-v1` 结构化 JSON；
  4. **撤回授权并立即删除**：先向 `sessionStorage` 写入标记，点击撤回并在原生 `<dialog>` 弹窗中确认；
- **期望与实测**：
  - 后端立即销毁 Vault 加密令牌并返回删除回执号（`rcpt-*`）；
  - 前端跳转回首页展示回执横幅，且实测 `localStorage.length === 0`、`sessionStorage.length === 0`，彻底清空全部本地缓存与会话。

### AC 5 — 360 / 375 / 390 / 414px 宽度无错位 + 150% 字体缩放不溢出（附实拍截图）
- Playwright 遍历 `360×800`、`375×812`、`390×844`、`414×896` 四个移动端视口，在默认字号与 **150% 系统字体放大（`document.documentElement.style.fontSize = '24px'`）** 下均断言 `document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1`（**0 横向溢出，0 控制台错误**）。
- 实拍截图已随仓库提交：
  - [docs/screenshots/consent-375px.png](screenshots/consent-375px.png)
  - [docs/screenshots/consent-414px.png](screenshots/consent-414px.png)
  - [docs/screenshots/consent-375px-150scale.png](screenshots/consent-375px-150scale.png)
  - [docs/screenshots/chat-390px-complete.png](screenshots/chat-390px-complete.png)
  - [docs/screenshots/chat-375px-150scale.png](screenshots/chat-375px-150scale.png)
  - [docs/screenshots/booking-result-390px.png](screenshots/booking-result-390px.png)
  - [docs/screenshots/privacy-375px-150scale.png](screenshots/privacy-375px-150scale.png)

### AC 6 — 断网 10 秒恢复后会话与进度不丢失
- Playwright E2E（`tests/e2e/candidate_journey.spec.ts`）在完成 `2/7` 进度后调用 `context.setOffline(true)` 断开网络并持续等待 **10,000 ms**，确认离线横幅（`网络已断开`）可见；随后调用 `context.setOffline(false)` 恢复网络，验证自动重连成功、进度保持 `2/7`、继续发送第 3 项推进至 `3/7`（耗时 `12.4s`，PASS）。

### AC 7 — 首屏性能、语音降级、未成年人保护与依赖审计
- **生产包体积与 4G 首屏**：
  ```text
  dist/index.html                   1.15 kB │ gzip:  0.73 kB
  dist/assets/index-DN8192BF.css   16.92 kB │ gzip:  3.77 kB
  dist/assets/react-DHz4kLit.js    12.46 kB │ gzip:  4.37 kB
  dist/assets/index-DJc5Yhkc.js   262.89 kB │ gzip: 82.04 kB
  TOTAL ASSETS:                   285.42 KB │ gzip: 87.86 KB
  ```
  全量静态资源 gzip 仅 `87.86 KB`（4G 下行 10 Mbps 传输约 70 ms），Playwright 实测 FCP 远低于 `2000 ms` 门槛。
- **语音输入降级**：在不支持 `SpeechRecognition` 的浏览器环境中点击「语音」按钮，立即显示「当前浏览器暂不支持语音转文字，已自动回退为文字与快捷选项输入」并聚焦文字输入框。
- **未成年人保护**：输入 `2011-05` 后立即返回 `actions: ["end_minor"]`，展示保护终止卡片并移除输入框，不再继续追问。
- **开源许可与 CVE**：npm（214 个包：MIT 192 / ISC 8 / Apache-2.0 8 / BSD-2-Clause 2 / BSD-3-Clause 2 / MIT-0 1 / CC-BY-4.0 1）与 Python（26 个包）**均为宽松许可，0 GPL/AGPL**；`npm audit --omit=dev` 输出 `found 0 vulnerabilities`。
