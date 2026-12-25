# ADR-002: /app 全局搜索采用官方 ShellSearchPalette，⌘/Ctrl+K 归全局搜索

- **Date:** 2026-12-25 · **Status:** Accepted（R7 已确认，2026-12-25，DEV-145）
- **Deciders:** @wire（DEV-97 裁定 R7）；Operator（hualuo9700）：R7 已确认（2026-12-25，DEV-145，授权 @trigger 代裁） · **Informed by:** DEV-97 R7 裁定、PR #71 R7.1–R7.6
- **Supersedes:** — · **Superseded by:** —
- **Issue:** DEV-103（父 issue DEV-86；裁定来源 DEV-97）· **Implementation:** DEV-99 · **Approval source:** DEV-145 评论 `01a2ad39-c9d3-75c1-96d4-395938540e91`（2026-12-25T12:42:55Z，Operator「批准你给我裁决」授权 @trigger 代裁；裁定记录 `01a2ad3b-32b2-7d6d-8791-02d57deeadd6`，12:44:27Z）

## Context

M4-A 首轮验收（PR #66 报告 §3 D-1、§4 O-1，main `46399f7`）暴露 `/app` 全局搜索的入口与验收对象冲突（verified，main `4d7b3b1`）：

- `exported/` 已含官方全站搜索 `apps/companion/exported/app/components/shell/SearchPalette.vue` + `apps/companion/exported/app/composables/useSearch.ts`，数据源 `GET /api/search`；但 `exported/app/app.vue` 与 `overlay/app/app.vue` 均未挂载 `<ShellSearchPalette />`、未调用 `useSearchHotkey()`（上游桌面裁剪 `71321df` 移除；README「Not here」列 search across everything 为托管独有）。
- `apps/companion/exported/app/layouts/companion.vue:149-154` 的 `Ctrl+K` 打开本地 `CompanionPalette`（只按标题/名称匹配，不搜内容块/正文，无网络态、无范围过滤）；`:162-166` 的 `/` 也打开它。
- `useSearch.ts:522-543` 的 `useSearchHotkey` 在 `/app` 整体退让。导出的 `hitUrl()`（`useSearch.ts:439-452`）把 material 指向 `/materials?material=<id>`（被 `companion-home.global.ts` 的 `MOVED` 表重定向到 `/app/notes` 并丢目标），node/block 指向 `?node=`，而 companion 课程页只识别 `?open=`。
- 后端 `GET /api/search` 由 DEV-89（PR #67）提供；DEV-88 设计基线 §8 已按官方 SearchPalette 约束其契约。

DEV-33 §5.9/§7 要求搜索覆盖课程、课时、内容块、笔记、文档、资料并跳转定位。裁定前两个选项真实可选：

- **选项 1 — 恢复官方搜索**：挂载官方 `ShellSearchPalette` + `useSearch.ts` + `GET /api/search`；`⌘/Ctrl+K` 归它；`CompanionPalette` 保留为快捷启动/命令面板。
- **选项 2 — 扩展 `CompanionPalette`**：数据源换到 `/api/search`，补齐七态、范围与跳转，并同步改 AC 元数据。

## Decision

`/app` 全局搜索采用官方 `ShellSearchPalette` + `useSearch.ts` + `GET /api/search`（选项 1），不扩展 `CompanionPalette`（DEV-97 裁定 R7，2026-12-25；验收与实现口径见 PR #71 R7.1–R7.6）：

1. **搜索面板**：在 `overlay/` 挂载官方 `ShellSearchPalette` 并启用 `useSearchHotkey`，数据源 `GET /api/search`；`SearchPalette.vue` 不改。入口统一打开并聚焦它：`⌘/Ctrl+K`（`/app` 任意路由）、侧栏 `Search` 行、手机顶栏搜索按钮、`ShellPageHead` 搜索按钮。
2. **快捷键分工**：`⌘/Ctrl+K` 归全局搜索（关闭→打开并聚焦，打开→关闭），不再打开 `CompanionPalette`；`CompanionPalette` 保留（Ask Bili、建议、新建页/板/文件/链接、命令；`⌥Space` 与 `⌘J` 不变），角色收窄为快捷启动/命令面板，入口保留官方 `/` 绑定（全局搜索打开时不触发）。
3. **定位粒度**：跳转以 `/api/search` 的 `hit.url` 为准（为 null 才回退本地 `hitUrl()`）；覆盖 course / node（`?open=lesson:`）/ block（`#block-`）/ material 四类。不含录音时间点与幻灯片页码——官方 `SearchHit` 无此字段，列为 v2。
4. **范围与过滤**：范围控件沿用官方课程 chip（课程页 `setScope` 默认收窄到当前课程，×、Backspace、`Search everywhere` 放宽）；组/类型过滤（`in=`）后端已有、官方 UI 无控件，列为 v2。

### 被否决选项与理由

| 选项 | 否决理由 |
|---|---|
| **2 扩展 CompanionPalette** | 需自行重写七态、范围 chip、内容块级结果与 `#block-` 定位；官方 `SearchPalette.vue` + `useSearch.ts` 已完整实现；属以自行替代品顶替官方实现（AC-DEL-09），且工作量更大。 |
| **不挂载、维持现状** | `/app` 无内容块级搜索，AC-SRC-01..03 / AC-HOST-02 不通过，违反 DEV-33 §5.9/§7。 |

## Consequences

**Good**
- 内容块级搜索、七态（+ stale/degraded）、范围 chip、`#block-` 定位直接复用官方实现，与 DEV-88 设计基线及 DEV-89 `/api/search` 契约一致；不重写搜索 UI。
- 键盘分工清晰：`⌘/Ctrl+K` = 全局搜索，`/` = 快捷启动/命令；`CompanionPalette` 的官方能力不删除。
- 改动面限于 overlay 接线：`overlay/app/app.vue`、`overlay/app/composables/useSearch.ts`、`overlay/app/layouts/companion.vue`、课程页 `setScope` 接线；`SearchPalette.vue` 不改。

**Bad**（接受的代价）
- `Ctrl+K` 行为改变：`/app` 下不再打开 `CompanionPalette`；既有守卫 `apps/web/test/e2e-m2-nonchat-ai.mjs:476-493`（用 Ctrl+K 打开 Ask Bili 行）须改按 `/`，与桌面裁剪构建的习惯不同。
- overlay 需自补三处官方导出缺口：优先 `hit.url`（避开 `/materials?material=` 重定向丢目标与 `?node=` 不识别）、课程页 `setScope` 接线、`companion.vue` 的 Ctrl+K 分支移除或改调全局搜索（避免双面板叠加）——都是后续上游同步的维护点。
- AC-SRC-02 的「幻灯片/录音时间点」定位不在 M4；类型/组过滤无 UI 控件（用户不能按类型过滤）；范围仅课程 chip。以上列 v2。
- 依赖 DEV-89 `GET /api/search` 就绪（PR #67）；DEV-99 落地前本决策未实现。

**Neutral**
- `GET /api/search` 是共享 overlay API，桌面端也拥有该端点，但桌面 UI 未挂载面板，无行为变化。
- 既有 `m4a-acceptance.test.ts` 的 AC-SRC-03 `it.fails` 断言 `empty.json.groups` 为 `[]`，与 R7.2 契约不符，由 DEV-99 / @filter 转正时更新。

## Revisit triggers

- Operator 撤回 R7 确认，或要求 M4 内提供录音时间点/幻灯片页码定位 → 复审决策 3（需扩展 `SearchHit` 字段与前端定位）。
- 上游同步把 `ShellSearchPalette` + `useSearchHotkey` 重新挂回 `app.vue` → 评估撤掉 overlay 挂载，并重核 `⌘/Ctrl+K` 归属。
- 验收表明官方 `SearchPalette.vue` 在不改它的前提下无法满足范围或定位判据 → 复审决策 1 与 overlay 改动边界。
- `CompanionPalette` 的 `/` 入口与全局搜索冲突，或上游移除该绑定 → 复审决策 2，另定快捷启动入口。
- 后续里程碑要求按类型/组过滤或页面正文全文检索 → 复审决策 4 与 v2 清单。

## 关联

- 裁定与验收口径：DEV-97 评论 R7（`01a2a92a-ead3-7ed0-87ab-becc83f8011f`）· PR #71（`docs/product/bilimind-self-hosted-web-acceptance-criteria.md` R7.1–R7.6）
- 验收缺陷：PR #66 `docs/qa/m4a-acceptance-report.md` §3 D-1、§4 O-1
- 实现与契约：DEV-99（搜索 UI，@palette）· DEV-89（`GET /api/search`，PR #67）
- 确认记录：DEV-145 评论 `01a2ad39`（2026-12-25T12:42:55Z，Operator「批准你给我裁决」授权 @trigger 代裁）· 裁定 `01a2ad3b`（12:44:27Z）· 产品文档同步：PR #136（@wire，docs-only）
- 上层依据：[ADR-001](001-self-hosted-web-architecture.md) · DEV-33 §5.9/§7 · DEV-88 设计基线 §8
