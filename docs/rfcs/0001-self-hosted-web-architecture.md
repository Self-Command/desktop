# RFC-0001: 自托管 BiliMind Web 采用同源 Node 宿主（方案 A）

- **Status:** Decided → [ADR-001](../adrs/001-self-hosted-web-architecture.md)
- **Author:** @void（架构设计）· @index（记录）
- **Reviewers:** @wire（PRD / 验收口径）· @merge（CI / 合并门）· Operator
- **Class:** 3（单向门：鉴权与暴露、外部服务边界、验收基线）
- **Comment window closes:** 2026-12-23（随 DEV-33 决策线程结束）
- **Recorded:** 2026-12-23 · **Issue:** DEV-36（父 issue DEV-33）
- **Q6:** 已关闭（2026-12-23，DEV-37；裁定表见 PR #4，对齐表与 Decision log 已同步）

> 依据：[`docs/architecture/self-hosted-web.md`](../architecture/self-hosted-web.md)（DEV-34，PR #2）与 [`docs/product/bilimind-self-hosted-web-prd.md`](../product/bilimind-self-hosted-web-prd.md)、[验收标准](../product/bilimind-self-hosted-web-acceptance-criteria.md)（DEV-35，PR #1）。本文只记录决策级论证；路径证据、差距矩阵与实现细节见架构文档，不复述。可信度标签沿用：**verified**（读仓库文件证实）· **inferred**（由结构推断）· **assumed**（假设）。

## Problem

Operator 需要一份**单人自托管**的 BiliMind Web 版：界面与功能还原 bilimind.com 官方托管 Web UI，数据留在自己环境，电脑/平板/手机浏览器同源访问同一份数据，AI 只用自配模型服务，重启/升级不丢数据，且不依赖 BiliMind 官方账号、套餐、额度或任何官方业务服务（DEV-33）。

现状三处缺口，缺一不可：

1. **官方仓库是桌面应用。** `bilimind/desktop` 用 Electron 承载；`apps/companion/exported/` 是从 hosted app 单向导出的 companion SPA（21 个页面文件：20 个 `/app/*` 路由 + `/sandbox`；无登录/注册、营销页、classes、billing 与完整设置页）——verified（`apps/companion/README.md:25`、`exported/app/pages/`）。
2. **桌面专有耦合。** API 通过 Electron `protocol.handle` 进程内调用 `overlay/shell/src/api/` 的 `createApi()`（纯 `(Request) => Response`，`handler.ts:153`，`:508` 去 `/api` 前缀）；密钥用 `safeStorage`；文件夹输入用 `dialog` + `utilityProcess`；会话靠 preload 注入本地 cookie——verified（架构文档 §1、§4）。
3. **托管独有能力不在仓库。** README `Not here` 列出 9 项（跨设备同步、mobile、classes、Moodle、timetable links、朗读与口语、全站搜索、备份、零配置 AI）——verified（`README.md:30-32`）；`exported/` 调用的 `/search`、`/audio/*`、`/speech/*`、`/blocks/:id/illustration`、`/companion/feed`、`/companion/shares/*` 等端点在 overlay 中不存在（架构文档 §2）。

**固定约束**（DEV-33 与仓库，不是传统）：不改 `exported/`（单向导出，下次覆盖）；未授权不可访问；不调用 `bilimind.com` / `desktop-api.bilimind.com`；数据在刷新/重登/重启/升级后一致；耗时任务有真实进度与重试；AGPL-3.0 合规且不宣称官方；尽量可合并回上游。仓库现状缺口：`packages/core/src/blocks.ts:16` 禁用 5 类 block（`illustration`、`annotated_media`、`video`、`resource`、`exam`）；`useSpeech.ts:224-226` 在浏览器端硬禁用口语；`writer.ts:28` 排除 `audio`/`speaking`/`dialogue`——verified。

**为什么现在写：** M1 实现切片即将开始；下文的 1、2、6 三项是单向门，先落纸再动代码。

## Options considered

### 方案 A（选定）：同源 Node「Companion Web」宿主，直接复用 `createApi()`

**最强辩护：** 这是唯一让官方导出的 20 个路由与既有 API（约 2500+ 行）**零重写**的路径。`createApi()` 已与 Electron 无关：数据层只用 `node:sqlite` 与 `node:fs`，AI 层只用 `@bilimind/engine` 与全局 `fetch`。把它挂到 Node HTTP 服务器，用同一份 `merged/` SPA 通过相对 `/api` 访问；只替换四块 Electron 专有实现：`protocol.handle` → Node 静态服务（沿用 `protocol.ts` 的 CSP 与 `resolveInside` 穿越防护）、`safeStorage` → 服务端 `Vault`（AES-GCM + `BILIMIND_MASTER_KEY`）、`dialog + utilityProcess` → 上传/服务端目录 + `child_process.fork` worker、preload cookie → 单用户密码登录 + Bearer 会话。同源无 CORS，cookie/SSE/下载/打印路径最短；桌面端测试与 fake provider e2e 直接复用；新能力放 overlay 新文件或新包，上游可合并。

**代价与风险：** 构建耦合 `merged/` 顺序与相对导入（`handler.ts:6-8`），上游重排时 Web 入口需跟随；缺失的 hosted 端点仍要逐个实现，完整设置页与 classes/billing 等 UI 仍需前端补齐；单进程 SQLite 写入串行（`BEGIN IMMEDIATE`），不支持水平扩展（单用户足够）；必须硬守"不改 `exported/`"。

### 方案 B：独立重写后端（standalone API 服务）

**最强辩护：** 新建 `apps/api` 可从零设计会话、迁移、持久任务队列、FTS 与备份，不依赖 Nuxt/Electron 构建链，可独立测试与演进；若未来要做多用户或非 SQLite 存储，起点更干净。

**代价与风险：** 必须逐条复刻已验证契约——`{data}` 包装与 422 `errors`、SSE 事件名与负载、`wireTime`、`rows` 同步游标（`bootstrap`/`changes`）、Yjs 更新日志、revision/blocks/attempts、writer 补全语义；任何偏差都让 UI 静默退化。上游 `exported/` 每次导出带来新端点时两套后端都要改，**永久漂移**；超出 DEV-33（不需要多用户）。

### 方案 C：把 Electron 桌面当服务端（headless + 串流）

**最强辩护：** 零 API 适配，桌面端开箱即用，无需重写任何外壳。

**代价与风险：** 手机浏览器体验差；HTTPS、多设备 cookie 与下载行为不成立；资源占用高；升级受 Electron 平台限制；与 DEV-33“Web 成品 + 手机浏览器完整使用”直接冲突。

> 维持现状（仅桌面版）不满足 Web 与多设备要求，不作为选项保留。

## Trade-off summary

| | A 同源 Node 宿主 | B 独立重写后端 | C Electron 当服务端 |
|---|---|---|---|
| 交付成本 | 低–中：宿主/鉴权/Vault/folder ≈ 3–5 人日（inferred）+ 缺口逐项补齐 | 高：复刻全部契约 + 长期双端维护 | 低：几乎零适配 |
| 运行成本（凌晨两点的代价） | 低：单进程；需跟 `merged/` 构建顺序 | 中–高：两套 API 永续漂移 | 高：桌面环境常驻，移动端不可用 |
| 可逆性 | 中高：宿主在 overlay/新包，可退回桌面 | 中：弃代码改回 A | 中：改回 A 需补全部宿主 |
| 风险与爆炸半径 | 低–中：契约同源同码 | 高：UI 静默退化面大 | 高：不满足核心场景 |

## Recommendation → Decision

**选定方案 A。** 它是唯一同时满足“沿用官方 `exported/` UI”“不依赖官方服务”“单人可维护”的路径；核心能力仓库已有，缺的是服务器化外壳与 hosted 增强，A 让增强作为新模块长在既有 API 旁边。

**对 A 最强的反驳（仍然成立）：** 宿主绑定 `merged/` 的构建顺序与相对导入（`handler.ts:6-8`），上游每次重排都可能要动 Web 入口；且缺口列几乎全是 hosted 独有能力——A 不省掉补齐工作，只是不重写已验证的部分。缓解：不改 `exported/` 的规则 + CI 守卫；新端点对账脚本；缺失端点统一落 overlay API 内。

**决策记录：** 2026-12-23，Operator 在 DEV-33 评论 `01a2a1ef-a474-7793-a1c7-775e29e31384` 回复“按照推荐”，确认方案 A 及 7 项决策（暴露与鉴权、外部服务边界、数据根与主密钥、folder 输入、备份策略、验收基线、单人自用口径）。→ [ADR-001](../adrs/001-self-hosted-web-architecture.md)。

## 选定方案 A：组件与安全边界

架构细节见 [`docs/architecture/self-hosted-web.md`](../architecture/self-hosted-web.md) §4–§6；此处只固化决策级边界：

| 组件 / 边界 | 决策与约束 |
|---|---|
| `apps/web`（Node 24 单进程，建议新包） | 静态服务 `merged/` SPA（`200.html` 回退、CSP、缓存头）+ `/api/*` 适配 `createApi()`；`nuxt.config.ts:33` 的 `apiBase` 改为可经环境变量覆盖 `/api`，桌面默认 `app://bilimind/api` 不变 |
| 暴露与鉴权（决策 1，Class 3） | 默认只监听 `127.0.0.1`；前置 HTTPS 反代（Caddy / Tailscale Serve / 内网自签 CA）；应用内单用户密码登录 + Bearer 会话（A1）。不选反代 Basic Auth（A2） |
| 会话与接口保护 | `POST /api/auth/login` 校验单密码哈希（scrypt/argon2，`auth.json` 0600 或 `BILIMIND_PASSWORD_HASH`）；256-bit 随机会话 token，`sessions` 表存哈希，30 天过期可吊销；除 `/auth/login`、`/api/health` 外全部 `/api/*` 需 Bearer，未认证 401；登录失败退避限速。HTTPS 是硬约束：生产构建 cookie `secure`（`useApi.ts:107`），纯 HTTP 局域网不生效 |
| 外部服务边界（决策 2，Class 3） | TTS/STT/图像/视觉/第三方 OAuth 一律走 Operator 自配的 OpenAI 兼容服务；设置中逐项开关、默认禁止出境。Edge TTS、Hugging Face 模型、jsdelivr 运行时等免费外部依赖须显式同意后启用；禁止 `bilimind` free provider 与 `desktop-api.bilimind.com`；不可用时显示“未配置 + 原因 + 重试”，不得假按钮 |
| 数据根与主密钥（决策 3） | 单一 `BILIMIND_DATA_DIR`（`companion.db`、`files/`、`keys.json`、`config/`、`backups/`）；`BILIMIND_MASTER_KEY` 以 AES-256-GCM 加密 `keys.json`；无主密钥退化为 0600 明文并在界面提示；备份默认不含密钥 |
| 上传与导入（决策 4） | 浏览器上传 zip（≤50 MB；500 文件、深度 4）并保留可选服务端只读目录 `BILIMIND_IMPORT_ROOT`；解包防路径穿越 / zip bomb；上传按字节嗅探并拒绝 HTML/SVG；链接抓取沿用 SSRF 防护 |
| 备份与恢复（决策 5） | 升级前自动备份 + 每日保留 N 份到 `backups/`；`VACUUM INTO` 一致快照 + 打包 `files/`/`config/`；恢复走停服 runbook；客户端 `bundle()` 保留为课程/笔记导出，完整备份以服务端为准 |
| 数据与升级 | SQLite WAL + `BEGIN IMMEDIATE` 事务；V1 加 `PRAGMA user_version` 顺序迁移，迁移前备份；升级 = 备份 → 合并/构建 → 重启 |
| 许可与“非官方”合规 | 保留 `LICENSE`（AGPL-3.0）与上游来源/版权（`package.json:7` `AGPL-3.0-only`）；不部署 `site/`、`server/free-proxy`；界面与站点不宣称官方，设置/关于页提供源码链接与“非官方自托管”说明 |

## Phase 0–3 ↔ PRD M1–M5 对齐（Q6 已关闭，2026-12-23）

架构文档 §8 的 Phase 与 PRD §8 的里程碑**不是 1:1**：Phase 是工程实施顺序，M 是按用户可见行为切片、可独立验收。Q6 的三处差异已由 DEV-37 裁定（@wire 裁定表，PR #4；本表与架构文档 §8 同步）；口径如下：

| 架构 Phase | 范围（架构 §8） | PRD 里程碑 | 对齐备注（DEV-37 裁定） |
|---|---|---|---|
| — | 规格与架构结论 | **M0** 定义 | 已完成：DEV-34、DEV-35、本 RFC / ADR-001 |
| **Phase 0** Web 宿主 MVP | `apps/web`、静态 SPA、登录/会话、Vault、health、Docker/Caddy、备份 runbook、CI 冒烟；现有桌面能力三端可用（不含 Build from a folder）；AI 仅 preset 凭据（`AI key`：OpenRouter / DeepSeek）+ `Spending` 真实账本/上限，不启用 `ApiOptions.baseUrl`（`handler.ts:40-41`，测试专用） | **M1** 自托管单用户基座 | M1 是 Phase 0 的**最薄可测切片**（PRD §9）：登录 + SPA 外壳 + Today + 持久化 + 一次真实 AI 调用 + 跨设备 + 0 官方出站。**①** `AC-SET-03/04` 收窄保留：preset 凭据 + 真实账本/上限；`custom` provider → `AC-SET-11`（M4），`/companion/usage` 真实数据 → `AC-SET-12`（M4）。**②** `FolderDeps` 移 Phase 1；Phase 0 验收不含 Build from a folder，入口保留并显示明确状态（`folder.ts:217`，不得死按钮/静默失败）。Phase 0 其余范围不变，涵盖仓库已有的课程/对话/笔记/白板/练习/计划能力，PRD 把这些按 AC 归入 M2/M3 验证 |
| **Phase 1** 高频缺口与设置完整化 | `/api/search`（FTS）、服务端备份/恢复、设置页重组（含 `custom` provider `AC-SET-11`、真实用量 `AC-SET-12`）、`FolderDeps`（服务端只读目录 `BILIMIND_IMPORT_ROOT` / 浏览器 zip 上传；Node `child_process.fork` worker 替换桌面 `dialog + utilityProcess`）、离线 HTML 导出 | **M4** 为主；部分属 **M1** | **①** M1 只用现有 `Spending` 真实账本/上限；`custom` provider → `AC-SET-11`（M4）、`/companion/usage` 真实数据 → `AC-SET-12`（M4）。**②** `AC-CRT-04`（folder zip 建课）由 M2 移到 M4，与 `AC-SRC-06` 同片；`FolderDeps` 并入 Phase 1，与 folder zip 上传同批。Phase 1 其余范围不变 |
| **Phase 2** 语音、图像与外部集成 | `/audio/*`、`/speech/*`、8 类分阶段启用块（见下表）、链接/YouTube 导入、日历 feed/ICS、Google/Notion/Moodle 集成 | **M5**（语音/图像/视觉 + `AC-CRT-13` 8 类块）+ **M4**（集成/导入/feed） | 取决于决策 2 / Q3（Operator 自配服务能力）。**③** `AC-CRT-06` 留 M2，仅覆盖不依赖外部语音/图像/研究服务的 **19 类**（`ENABLED_TYPES` 22 − `NEEDS_VOICE` 3）；其余 **8 类** → `AC-CRT-13`（M5，P1），按 Phase 2 启用，逐类条件见下表 |
| **Phase 3** 单用户表面与打磨 | 只读分享/公开页、logo 上传、通知已读、MCP/Assistants、classes/billing/plan 单用户状态页、持久 `jobs` 表 | **M5** + **M4**（通知、MCP/集成） | 不做多用户真实协作或真实付款（DEV-33 明确不要求） |

**Phase 2 的 8 类块与启用条件**（5 类禁用块在 `packages/engine/src/prompts/php.ts` 原始 prompt 目录中有条目，但被 `DISABLED_TYPES` 剥离 `expand.ts:36`；core 无 payload schema，normaliser 丢弃 `normalise/lesson.ts:95`、校验拒绝 `rules.ts:66`）：

| 块类型 | 现有状态（verified） | 启用条件（Phase 2） |
|---|---|---|
| `audio` | 在 `ENABLED_TYPES`（Tier B），schema 与 prompt 目录已有；被 `writer.ts:28` `NEEDS_VOICE` 排除（`folder.ts:97` 同） | `/audio/tts`、`/audio/voices`（Operator 自配 TTS，或显式同意 Edge TTS）+ 从 `NEEDS_VOICE` 放开 |
| `speaking` | 在 `ENABLED_TYPES`（Tier A），`NEEDS_VOICE` 排除；`useSpeech.ts:224-226` 硬 abort | TTS（同上）+ STT（`/speech/transcribe`：自配转写或经同意启用浏览器 Whisper）+ 放开 `useSpeech.ts:224-226` + 从 `NEEDS_VOICE` 放开 |
| `dialogue` | 在 `ENABLED_TYPES`（Tier A），`NEEDS_VOICE` 排除；`DialogueBlock.vue:66` 调 `/speech/dialogue` | TTS + `/speech/dialogue`（文本模型即可）+ 可选 STT；从 `NEEDS_VOICE` 放开 |
| `illustration` | 在 `DISABLED_TYPES`；前端 `IllustrationBlock.vue` + `useIllustration.ts` → `/blocks/:id/illustration` 已就位 | Web 构建启用该类型（schema / 目录 / 校验按构建或配置开关放开，桌面默认不变）+ 生成队列与 `/blocks/:id/illustration` + Operator 自配图像服务 + 图落 `files/`、成本入账（每张约 $0.0387，`useIllustration.ts:11`）；无图时以 `alt_text` 完整教学 |
| `annotated_media` | 在 `DISABLED_TYPES`；payload `AnnotatedMediaPayload`（`media: ResearchedResource` + `alt_text` + `hotspots`）；仓库无研究阶段（`expand.ts:78-79`、`archetypes.ts:56-59`） | 启用类型 + 媒体来源：实现研究阶段（外部检索/抓取校验与许可署名；官方来源为 Wikimedia Commons），或由 Operator 图像服务/本人资料生成带 `hotspots` 的图片；无来源时保持降级为 `walkthrough`（`archetypes.ts:58-59`），不出空块 |
| `video` | 在 `DISABLED_TYPES`；payload `VideoPayload`（`items: ResearchedResource[]`，含 `provider_id` = YouTube videoId、`embeddable`、`start_seconds`）；仓库无研究阶段 | 启用类型 + 研究阶段（YouTube Data API 检索并校验 `status.embeddable`，需外部网络与 Operator 授权/API key）或本人提供可嵌入视频；未授权时入口保留并显示原因（决策 2 / DEV-33 §9） |
| `resource` | 在 `DISABLED_TYPES`；payload `ResourcePayload`（`items: ResearchedResource[]` + `note`），依赖研究阶段搜索 + 抓取只保留有应答地址 | 启用类型 + 研究阶段（SSRF 防护沿用 `publicFetch`）或本人提供链接；与 `video` 同批 |
| `exam` | 在 `DISABLED_TYPES`，但 `CARRIES_ASSESSMENTS`、`ExamBlock.vue`、`lessons/grading.ts`、`plannedBlockTypes` 已就位；缺 payload schema / normaliser / 目录条目 | **不依赖外部服务**：补 `exam` payload schema（`intro` / `time_limit_minutes` / `assessment_ids`）、normaliser、prompt 目录条目与 Web 启用开关；验收统一归 `AC-CRT-13`（M5） |

**切片门槛不变**（PRD §8 / §11）：任一里程碑未过门槛不进入下一片；横切门槛（跨设备一致、持久化、无官方依赖）每片都验。

## 风险与 kill criteria

**主要风险**（完整表见架构 §10 与 PRD §4 / §11）：

| 风险 | 缓解 |
|---|---|
| R4 单密码暴露公网 / 未授权访问 | 强制 HTTPS 反代、强密码、登录限速、会话过期与吊销、最小监听地址 |
| R1 上游同步覆盖或漂移 | 不改 `exported/`，只 overlay；CI 守卫；新端点对账脚本 |
| R3 长任务重启中断 | 既有复位逻辑保留已保存内容；V1.1 加 `jobs` 表；升级前备份 |
| R5 外部服务条款/可用性 | 决策 2 逐项开关；失败给原因与重试；不进主路径依赖 |
| R7 AGPL / 商标合规 | 保留 LICENSE 与来源；明确非官方；不部署 `site/`、`server/free-proxy` |
| R8 尚未跑基线构建 | **assumed**：DEV-34 仅静态阅读；首日先跑 `pnpm install && pnpm test` 与 companion SPA 构建 |

**Kill criteria**（触发即停、上报 Operator、不硬推；全文见 PRD §11）：

- **K1** 官方 `exported/` UI 无法在自托管 HTTP 后端上不改 UI 运行，必须重写或重新设计界面才能继续 → 停后续切片，@void 给替代方案与代价交 Operator；不得以“重写相似页面”绕过 DEV-33。
- **K2** M2 结束时核心闭环仍不能在 Operator 自配 AI + 本地数据上运行，或仍有官方业务依赖 → 回架构 / 契约层修正。
- **K3** 任一范围内 AC 只能靠伪造数据、假按钮、模拟成功或未经授权的付费外部服务“通过” → 按真实阻塞状态呈现，不得标记通过；托管独有 9 项任一无法真实实现 → 暂停“完整还原”声明并与 Operator 重定范围。
- **K4** 任何往返测试出现数据丢失、跨设备分裂/重复、备份恢复不一致 → 冻结新功能，作 stop-ship 缺陷修复并回归。
- **K5** 连续使用验证（S2）期间数据丢失、不可用或 AI 超支超出 Operator 上限 → 该版本不算完成，修复或回滚。
- **K6** 任何“为方便实现而删改官方页面/入口/流程”的提案 → 直接否决；确需偏差须 Operator 书面批准并记 ADR。

## Open questions

| # | 未决 / unknown | 影响 | Owner | Resolve by |
|---|---|---|---|---|
| Q1 | **bilimind.com 登录后 UI 对账**：无 Operator 官方账号时无法核对登录后逐屏行为；仓库 `exported/` 只是 companion 子集 | “官方一致”的可验证程度与缺失页面的还原依据 | Operator / @wire | M2 开始前（不阻塞 M1） |
| Q2 | hosted 独有端点的精确契约（`SearchResponse` 的 scoring/retrieval、classes/billing 页面结构、托管端点在线上是否存在）——仓库不含源码（**assumed / unknown**） | 补齐实现与验收基准 | @void / @wire | 逐端点对照时；有官方走查则并入 Q1 |
| Q3 | Operator 自配模型服务是否具备 TTS、STT、图像生成、视觉能力（决策 2 的执行前提） | 决定 M5 哪些能力算“真实可用”，哪些显示“未配置 + 原因” | Operator | M5 / Phase 2 开始前 |
| Q4 | 第三方集成验证所需的 Operator 本人账号与范围（Google、Moodle、Notion、Telegram 等） | M4 集成实网验收 | Operator | M4 开始前（PRD Q4） |
| Q5 | 备份目标位置与保留份数 N（决策 5 的参数） | 备份验收与恢复演练 | Operator | M4 开始前（PRD Q5） |
| Q7 | 基线构建与测试未运行（DEV-34 仅静态阅读，**assumed**） | 复用结论的置信度 | @valve / 首个实现切片 | 首日 |

> **已关闭** — **Q6（Phase ↔ 里程碑三处差异）**：2026-12-23 由 DEV-37 裁定（@wire 裁定表，PR #4）。三处口径已并入上文「Phase 0–3 ↔ PRD M1–M5 对齐」与架构文档 §8：① M1 自配 AI 收窄为 preset 凭据 + `Spending` 真实账本/上限，`custom` provider → `AC-SET-11`（M4）、`/companion/usage` 真实数据 → `AC-SET-12`（M4）；② `FolderDeps` 移 Phase 1、`AC-CRT-04` 移 M4；③ `AC-CRT-06` 拆分 M2 19 类 / M5 8 类（`AC-CRT-13`）。

## Decision log

- **2026-12-23** — Operator（DEV-33 评论 `01a2a1ef-a474-7793-a1c7-775e29e31384`，回复“按照推荐”）决定：选定方案 A 及 7 项决策（完整清单、否决项与后果见 [ADR-001](../adrs/001-self-hosted-web-architecture.md)）。理由：唯一同时满足沿用 `exported/` 官方 UI、不依赖官方服务、单人可维护；代价与风险见上文并已接受。
  - 注：本 RFC 于决策当日与 ADR 同批落盘；评审窗口即 DEV-33 的 Stage 1 决策线程（架构文档与 PRD 先作为提案，@merge 给出合并门 verdict，Operator 决定，再由 @index 归档）。无独立的事前 RFC 窗口——这是流程事实，记录在案。
- **2026-12-23** — **Q6 关闭（DEV-37）**：@wire 裁定（PR #4）并同步本 RFC 对齐表与架构文档 §8——① M1 的「自配 AI」= 现有 `AI key` preset 凭据（OpenRouter / DeepSeek）+ `Spending` 真实账本/上限；`AC-SET-03/04` 收窄保留，`custom` provider → `AC-SET-11`（M4），`/companion/usage` 真实数据 → `AC-SET-12`（M4）；Phase 0 不启用 `ApiOptions.baseUrl`（`handler.ts:40-41`，保持测试专用）。② `FolderDeps`（服务端目录 / zip 上传）由 Phase 0 移入 Phase 1，与 folder zip 上传同批；`AC-CRT-04` 由 M2 移到 M4；Phase 0 验收不含 Build from a folder（入口保留、显示明确状态 `folder.ts:217`）。③ `AC-CRT-06` 拆分：M2 仅 19 类（`ENABLED_TYPES` 22 − `NEEDS_VOICE` 3）；其余 8 类（audio、speaking、dialogue、illustration、annotated_media、video、resource、exam）→ `AC-CRT-13`（M5，P1），Phase 2 按类启用（条件见上表）。本次为切片口径同步，不改变方案 A 与 7 项决策，不新增范围。
