# ADR-010: AC-SRC-10 口径收窄 — M4 判定 = 连接状态词表 + 手动 Sync now，后台自动同步移入 v2（R8）

- **Date:** 2026-12-25 · **Status:** Accepted
- **Deciders:** Operator（hualuo9700）· **Ruling:** @wire（DEV-137 · R8）
- **Informed by:** DEV-137 裁定评论 `01a2ac5f-6415-7250-9f5a-2f94ba671a8a`（@wire）· `docs/qa/m4a-acceptance-report.md` §4 O-1（PR #115）· AC 文档 R8（PR #116）
- **Supersedes:** — · **Superseded by:** —
- **Issue:** DEV-137（父 DEV-86；DEV-33）· **Implementation:** 无（纯口径裁定，不改代码、路由、数据模型或 UI）· **Approval source:** DEV-86 评论 `01a2ac90-d57e-7d49-ac49-04a61ceb6862`（2026-12-25，Operator「按照你推荐的来」）

## Context

M4-A 终批复验（DEV-86，main `19bf1f8`，PR #115）的 17 条 AC：通过 13 · 部分通过 1（`AC-SRC-10`）· 失败 0 · unknown 3（P1：`AC-SRC-08`、`AC-SRC-13`、`AC-HOST-05`）。`AC-SRC-10` 原文为「查看集成连接状态（未连接、已连接、工作中、已检查时间、等待首次检查、停止工作等）并可手动 "Sync now"；**按官方节奏自动同步（如 Moodle 定时拉取）**」。

- **通过部分（verified，PR #115 报告 §2 / §4 O-1）：** 连接 `state` 词表对齐 `integrations.json`（`notConnected` / `connected` / `linkMade` / `workingChecked` / `waiting` / `stopped` / `notSetUp`，`working` / `checking` 仅请求在途）；手动 `Sync now`（timetable 走 `/api/companion/ingest/ics`；Classroom 走 `/api/companion/imports/classroom/sync` 或 `/api/companion/connections/:id/sync`；分派与 `unsupported` / `not_configured`、`409 sync_in_progress` 并发保护、失败转 `stopped` + 可读原因、可重试均已验证）。
- **未通过部分：** 本实例无后台调度器，不会按周期自动拉取。官方节奏是**服务端周期拉取**——Classroom 每小时（`apps/companion/exported/app/companion/imports/classroom.ts:4`）；官方 Moodle 文案「New ones arrive by themselves from now on.」（`apps/companion/exported/i18n/locales/en/integrations.json:206`）。前端 `store.ts` 的 60s 轮询是本实例数据增量同步，不是第三方拉取。
- **本构建没有可真实拉取的源（verified，`docs/architecture/m4-third-party-integrations.md`）：** 唯一可同步 kind `classroom` 无真实 OAuth source（生产 `available:false`，`connect` / `sync` → `503 not_configured`）；`moodle` 为 hosted-only（`apps/companion/overlay/app/companion/integrations/catalog.ts` `tier:'hosted'`，`Sync now` → `503 not_configured` 且行置 `stopped`）；其余集成（Notion / Obsidian / YouTube / 链接 / Quizlet / MCP）均为用户动作触发的一次性导入，无周期拉取语义。

裁定前两个真实选项：① 收窄 `AC-SRC-10` 的 M4 判定口径，自动同步移入 v2；② 现在补后台定时同步调度器（另拆 @valve 实现 + @filter 复验）。

## Decision

我们将在 M4 按 R8 收窄 `AC-SRC-10` 判定口径：**M4 判定 = 连接状态词表 + 手动 `Sync now`（含失败态、重试与并发保护）；「按官方节奏自动同步（后台定时拉取）」移入 v2**，附规格与启动条件（AC 文档 R8.1–R8.4，PR #116）。

1. **M4 判定（R8.2）**：满足以下四行即 `AC-SRC-10` 判「通过」（备注「R8 收窄；自动同步见 v2；Operator 已批准（2026-12-25，DEV-86）」）：
   - 连接状态词表对齐官方 `integrations.json` key；`working` / `checking` 仅请求在途、不落库；「已检查时间」取 `last_synced_at`。
   - 手动 `Sync now`（Timetable link / Classroom 配置 source 时）成功 → `workingChecked` + 新 `last_synced_at`；失败 → `stopped` + 可读 `error`、保留入口可重试；并发 → `409 sync_in_progress`；未配置 source → `503 not_configured` + 行 `stopped`（不伪造成功）。
   - 不支持 / hosted-only 分派：`409 unsupported` 或 `503 not_configured`，入口保留、不静默失败；hosted-only（Moodle 等）如实显示不可用与说明，不提供假连接或假同步。
   - 后台调度器、按小时自动拉取、失败退避、`last_synced_at` 自动刷新**不在 M4 判定范围**。
2. **v2 启动条件（R8.3）**：任一满足才从 v2 候选提升为可排期工作，否则不实现、不排期——① Classroom 真实 OAuth 源落地；② 其他可拉取同步源（Moodle 等）进入自托管范围；③ Operator 明示要求提前实现。
3. **v2 规格要点（R8.3，若启动）**：单一 Node 进程内服务端调度器；默认周期 60 分钟（依据官方 Classroom「every hour」；环境变量可配，`0` = 关闭）；复用与手动 `Sync now` 相同的同步实现与状态转换；同一连接在途时跳过；失败转 `stopped` + 可读 `error` 并保留 `last_synced_at`，按退避重试（1h → 2h → 4h，封顶 24h）；成功清 `error`、写 `last_synced_at`；遥测 `connections.sync` 增加 `trigger:'schedule'|'manual'`，不记 URL / token / key。非目标：Webhook / 实时推送、<1h 周期、多实例 HA、对非周期型集成做后台拉取、为 hosted-only Moodle 自建爬虫或 OAuth 客户端。
4. **终判口径**：`AC-SRC-10` 改判通过后，M4-A 17 条 → **14 通过 · 0 部分 · 3 unknown（P1）**；报告终判由 @filter 按 R8.2 更新（`docs/qa/m4a-acceptance-report.md`）。
5. **不变更**：不改产品代码、路由、数据模型、UI；`m4a-acceptance` / `e2e-m4a` / `e2e-m4-settings` 的 `AC-SRC-10` 断言保持状态词表 + 手动 `Sync now`，不得新增要求后台定时同步的断言。
6. **Operator 批准（2026-12-25）**：本裁定属降范围；Operator 已在 DEV-86 确认（「按照你推荐的来」，评论 `01a2ac90-d57e-7d49-ac49-04a61ceb6862`），M4-A 按 R8.2 收口；改判则按 R8.3 另立 @valve 实现单 + @filter 复验。

### 被否决选项与理由

| 选项 | 否决理由 |
|---|---|
| **② 现在补后台定时同步** | 此刻实现调度器没有任何真实部署可拉到数据：`classroom` 无真实 OAuth source（`available:false`），`moodle` hosted-only，其余集成是动作触发导入——用户零行为变化，只为满足措辞。该子项依赖外部账号，按 AC「优先级」规则真实验证对应 P1 unknown，与 `AC-SRC-10` 的 P0「不依赖外部账号即可验证」冲突。 |
| 维持「部分通过」不裁定 | M4-A 17 条终判无法收口（`AC-SRC-10` 是唯一残余）；且该缺口是口径问题，不是缺陷。 |
| 不实现却把自动同步判通过 | 伪造通过，违反 Truth protocol 与 AC P1 规则（「不得用『未验证』冒充通过，不得伪造」）。 |

## Consequences

**Good**
- M4-A 终判可收口为 14 通过 · 0 部分 · 3 unknown（P1）；唯一残余是口径而非功能缺口。
- 不新增调度器、轮询入站与出站调用；状态词表、手动 `Sync now`、失败/重试/并发保护与既有守卫全部保持可用，无代码与测试口径改动。
- hosted-only 集成（Moodle 等）与未配置 source 的诚实状态不被假同步掩盖；v2 规格与启动条件已写死，将来无需重新争论。

**Bad**（接受的代价）
- `AC-SRC-10` 原文措辞被收窄；「按官方节奏自动同步」在 v2 启动前不可用——即使将来出现可同步源，用户也须手动点 `Sync now`，`last_synced_at` 不会自动刷新。
- 降范围已获 Operator 批准（2026-12-25，DEV-86）；若改判，需按 R8.3 另立实现项（调度器 + fake source / 假时钟测试 + @filter 复验），M4-A 须保持未收口直至复验通过。
- 读旧报告（PR #115 终批复验原文）会看到 `AC-SRC-10` 为「部分通过」；以 R8 / 本 ADR 与更新后的报告为准。

**Neutral**
- 出站日历订阅（`GET /api/companion/feed/<token>.ics`）由用户自己的日历客户端按各自节奏拉取，方向与「从第三方入站自动同步」相反，不在本裁定范围，保持现有行为。
- v2 kill 条件写明：启动后 7 天内无任何真实连接行被调度 → 回退为配置项默认关闭并记录原因。

## Revisit triggers

- R8.3 启动条件任一满足（Classroom 真实 OAuth 源落地 / 其他可拉取源进入自托管范围 / Operator 明示提前实现）→ 按 R8.3 规格排期实现与复验。
- Operator 对 R8 改判「M4 即实现」→ 按 R8.3 另立 @valve 实现单 + @filter 复验，`AC-SRC-10` 保持未通过直至复验。
- 上游 `bilimind/desktop` 新增可同步源或改变官方同步节奏（如非 1 小时）→ 重新评估 v2 调度周期与范围。
- v2 实现后 7 天内无真实连接行被调度 → 按 R8.3 kill 条件默认关闭并记录原因。

## 关联

- 裁定全文：[`bilimind-self-hosted-web-acceptance-criteria.md`](../product/bilimind-self-hosted-web-acceptance-criteria.md) R8（R8.1–R8.4，PR #116）· 架构说明：[`m4-third-party-integrations.md`](../architecture/m4-third-party-integrations.md)
- 验收报告：[`m4a-acceptance-report.md`](../qa/m4a-acceptance-report.md) §2、§4 O-1（PR #115，main `19bf1f8`）
- Issue：DEV-137（本裁定）· DEV-86（M4 验收 A，父 issue）· DEV-33（M4 需求来源）
- 相关记录：[ADR-001](001-self-hosted-web-architecture.md)（自托管边界与外部服务最小化）· [ADR-007](007-m4b-page-pdf-and-avatar-rulings.md)（同批 M4-B 验收口径裁定）
