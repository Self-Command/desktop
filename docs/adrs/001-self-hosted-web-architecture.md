# ADR-001: 自托管 BiliMind Web 采用同源 Node 宿主（方案 A）

- **Date:** 2026-12-23 · **Status:** Accepted
- **Deciders:** Operator（hualuo9700）· **Informed by:** [RFC-0001](../rfcs/0001-self-hosted-web-architecture.md)
- **Supersedes:** — · **Superseded by:** —
- **Issue:** DEV-36（父 issue DEV-33）· **Approval source:** DEV-33 评论 `01a2a1ef-a474-7793-a1c7-775e29e31384`

## Context

Operator 要一个单人自托管的 BiliMind Web 版，完整还原官方托管 Web UI：数据与设置留在自己环境，电脑/平板/手机同源访问，AI 走自配模型服务，不依赖 BiliMind 官方账号/套餐/额度/业务服务，AGPL-3.0 且不宣称官方（DEV-33）。

仓库 `bilimind/desktop` 的 fork（`Self-Command/desktop` @ `02fb347`）现状：`apps/companion/exported/` 是官方 hosted SPA 的 companion 子集（20 个 `/app/*` 路由 + `/sandbox`，无登录/classes/billing/完整设置页）；`overlay/shell/src/api/` 已有与 Electron 无关的 `createApi()`（`handler.ts:153`，纯 `Request → Response`）；README `Not here` 列出 9 项托管独有能力不在仓库。DEV-34 给出三个架构选项与权衡（[`docs/architecture/self-hosted-web.md`](../architecture/self-hosted-web.md)），DEV-35 给出 PRD 与 190 条验收标准。决策前三个选项都真实可选：

- **A — 同源 Node「Companion Web」宿主**：把 `createApi()` 挂到 Node HTTP 服务器，用 `merged/` 构建的 SPA 通过相对 `/api` 访问；替换四块 Electron 专有实现（`protocol.handle`、`safeStorage`、`dialog + utilityProcess`、preload cookie）。
- **B — 独立重写后端**：新建 `apps/api`，从零设计会话、迁移、持久任务队列、FTS、备份，复刻 `exported/` 所需全部 `/api/*` 契约；桌面端保持不动。
- **C — Electron 桌面当服务端**：headless Electron + 远程桌面或浏览器串流，零 API 适配。

## Decision

我们将在同一个 Node 进程/容器中托管 `merged/` 构建出的官方 `exported/` SPA 与 `createApi()` API（方案 A）；不修改 `exported/`，Electron 专有四块以服务器实现替换：静态服务 + CSP、服务端 `Vault`、上传/服务端目录 + `child_process.fork` worker、单用户密码登录 + Bearer 会话。

### 被否决选项与理由

| 选项 | 否决理由 |
|---|---|
| **B 独立重写后端** | 必须逐条复刻已验证契约（`{data}` 包装与 422 `errors`、SSE 事件名与负载、`wireTime`、`rows` 同步游标、Yjs 更新日志、revision/blocks/attempts、writer 语义），偏差会让 UI 静默退化；上游 `exported/` 每次导出带来新端点时两套后端都要改，永久漂移；超出 DEV-33（不需要多用户 / 非 SQLite）。 |
| **C Electron 当服务端** | 手机浏览器体验差；HTTPS、多设备 cookie 与下载行为不成立；资源占用高；升级受 Electron 平台限制；与 DEV-33“Web 成品 + 手机浏览器完整使用”冲突。 |
| **A2 反代 Basic Auth**（决策 1 的备选） | 不选：认证与退出登录分离、SSE/长连接需反代调参、多一层配置；且 `useApi.ts:107` 生产构建 `secure` cookie 在纯 HTTP 局域网不生效，仍需 TLS 反代。 |

### 7 项已确认决策

批准日期：**2026-12-23** · 批准与来源：Operator 在 **DEV-33 评论 `01a2a1ef-a474-7793-a1c7-775e29e31384`** 回复“按照推荐”（决策清单由 @trigger 在 DEV-33 评论 `01a2a1ea-808b-749e-ba7b-64d902fc9346` 提出；`*` = 单向门）。

| # | 决策 | 结论 |
|---|---|---|
| 1* | 暴露与鉴权 | 只监听 `127.0.0.1` + HTTPS 反代（Caddy / Tailscale Serve / 内网自签 CA）+ 单用户密码登录 + Bearer 会话（A1；不选反代 Basic Auth A2） |
| 2* | 外部服务边界 | TTS/STT/图像/视觉/第三方 OAuth 一律走 Operator 自配的 OpenAI 兼容服务；设置中逐项开关、默认禁止出境；Edge TTS / Hugging Face 模型 / jsdelivr 运行时等免费外部依赖须显式同意后启用 |
| 3 | 数据根与主密钥 | 单一 `BILIMIND_DATA_DIR`；`BILIMIND_MASTER_KEY` 加密 `keys.json`；备份默认不含密钥 |
| 4 | Build from a folder 输入 | 浏览器上传 zip（≤50 MB，500 文件/深度 4）+ 可选服务端只读目录 `BILIMIND_IMPORT_ROOT` |
| 5 | 备份策略 | 升级前自动备份 + 每日保留 N 份到 `backups/`；恢复走停服 runbook |
| 6* | 验收基线 | 以仓库 `exported/` + README “Not here” 清单为基线；若 Operator 提供官方账号只读走查/截图，再逐页对账 bilimind.com |
| 7 | 单人自用口径 | 套餐/付款/Team/班级入口与页面保留；不真实扣费或多人协作；展示真实自托管状态，多人动作明确说明 |

## 合规约束

- **AGPL-3.0**：仓库 `LICENSE` 为 AGPL-3.0，`package.json:7` 为 `AGPL-3.0-only`。保留 `LICENSE`、上游版权与来源说明（`bilimind/desktop` fork）；分发自托管成品时按 AGPL-3.0 提供对应源码；不得修改或移除许可证与来源标识。
- **不宣称官方**：界面、站点与文档不得表述为 BiliMind 官方产品或官方托管服务；提供“非官方自托管版本”说明与源码链接（AC-UI-06、AC-SU-13）。
- **不依赖官方服务**：不调用 `bilimind.com`、`desktop-api.bilimind.com`（`server/free-proxy`）及官方账号/套餐/额度；不部署 `site/` 与 `server/free-proxy`。
- **出站最小化**：默认无外部请求；仅 Operator 自配模型服务、主动使用的第三方集成/链接，以及显式同意的免费外部依赖（Edge TTS、Hugging Face 模型、jsdelivr 运行时）；无非必要统计/遥测。

## Consequences

**Good**
- 官方 UI（`exported/` 20 个 `/app/*` 路由 + 组件）与官方 API（`createApi()` 等约 2500+ 行）零重写；两端同源同码，既有测试与 fake provider e2e 直接复用。
- 同源部署简单：单进程/容器即服务；无 CORS，cookie、SSE、下载、打印路径最短。
- 新能力以 overlay 新文件/新包出现，`exported/` 不动，上游可合并。
- 单人 + 单进程 SQLite 足够；缺失能力按 Phase 0–3 分阶段补齐，每阶段可部署验收。

**Bad**（接受的代价）
- Web 宿主耦合 `merged/` 构建顺序与相对导入（`handler.ts:6-8`）；上游重排 overlay 时 Web 入口需跟随维护。
- 缺口不会因选 A 消失：搜索、语音/图像/视觉、第三方集成、完整设置页、classes/billing 等 hosted 独有项仍需逐个实现，只是落在同一 handler 与新 overlay UI 内。
- 单进程 SQLite 写事务串行（`BEGIN IMMEDIATE`），不支持多进程水平扩展。
- 强制 HTTPS 反代意味着部署需要域名/证书或 Tailscale；纯 HTTP 局域网下 `secure` cookie 不生效。
- 单密码公网暴露风险客观存在，依赖强密码、登录限速与会话管理。
- 验收基线以 `exported/` 为准，与 bilimind.com 登录后实站仍可能不一致，且无账号时无法核对。

**Neutral**
- 新端点加在共享 overlay API 内，桌面端也会拥有这些端点（无副作用，除非桌面 UI 未暴露）。
- 上游同步（合并 `bilimind/desktop` 新提交）需重跑基线测试与新端点对账。

## Revisit triggers

- 上游同步导致 Web 宿主适配成本连续两个上游版本超过约 1 人周/版本，或 `createApi()` 引入无法在 Node 中运行的 Electron 依赖 → 重新评估方案 B。
- 需求扩展到真实多用户、真实付款、非 SQLite 存储或水平扩展 → 重新评估方案 B。
- 部署环境无法提供 HTTPS 反代/域名/Tailscale，必须支持纯 HTTP 局域网 → 复审决策 1（A1 vs A2 或 overlay 改 cookie 选项）。
- Operator 的自配模型服务不具备 TTS/STT/图像/视觉能力，且不接受“未配置 + 原因”的终态 → 复审决策 2 与 M5 的“真实可用”口径。
- 需要不停机的在线应用内恢复 → 复审决策 5 与停服 runbook。
- Operator 提供官方账号走查/截图，且与 `exported/` 基线差异足以改变页面范围 → 复审决策 6 与 M1–M5 范围。
- 发生任何未授权访问或会话泄露事件 → 立即复审决策 1 的鉴权与暴露配置。
- 分发范围超出 Operator 个人自用 → 重新核对 AGPL-3.0 源码提供义务与非官方标识。

## 关联

- RFC：[RFC-0001](../rfcs/0001-self-hosted-web-architecture.md)
- 架构与差距分析：[`docs/architecture/self-hosted-web.md`](../architecture/self-hosted-web.md)（DEV-34，PR #2）
- PRD 与验收标准：[`docs/product/bilimind-self-hosted-web-prd.md`](../product/bilimind-self-hosted-web-prd.md)、[`bilimind-self-hosted-web-acceptance-criteria.md`](../product/bilimind-self-hosted-web-acceptance-criteria.md)（DEV-35，PR #1）
- Issue：DEV-36（归档）· DEV-33（父 issue / 批准来源）
