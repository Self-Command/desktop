# ADR-007: M4-B 验收口径 — 页面 PDF 走浏览器打印；自托管头像为首字母 + 诚实说明，`avatar_url` 非空 422（R6）

- **Date:** 2026-12-25 · **Status:** Accepted（R6a / R6b / R6c 全部生效；R6b 2026-12-25 经 DEV-145 获 Operator 确认，授权 @trigger 代裁）
- **Deciders:** @wire（DEV-107 裁定 R6）；Operator（hualuo9700）：R6b 已确认（2026-12-25，DEV-145，授权 @trigger 代裁）
- **Informed by:** DEV-107、[`bilimind-self-hosted-web-acceptance-criteria.md`](../product/bilimind-self-hosted-web-acceptance-criteria.md) R6.1–R6.4（PR #75）
- **Supersedes:** — · **Superseded by:** —
- **Issue:** DEV-107（父 DEV-87）· **Implementation:** DEV-111（R6c，PR #83，merge `b666cf7`）；DEV-93（R6b 显示名 / 首字母 UI，PR #78，merge `46f5b8e`）· **Approval source:** DEV-145 评论 `01a2ad39-c9d3-75c1-96d4-395938540e91`（2026-12-25T12:42:55Z，Operator「批准你给我裁决」授权 @trigger 代裁；裁定记录 `01a2ad3b-32b2-7d6d-8791-02d57deeadd6`，12:44:27Z）

## Context

M4-B 验收（`docs/qa/m4b-acceptance-report.md` §5 O-4、§3 D-M4B-8，PR #69）暴露两条 AC 口径未定：

- **页面 PDF（AC-EXP-01）**：官方 Web 构建无 `printToPdf`（`exported/app/companion/platform/web.ts:145`）；页面菜单 `Print or save as PDF` 调 `window.print()` 打开浏览器打印对话框；白板 `Download as PDF` 产出应用内真实 PDF 文件（`boardToPdf`）。
- **自托管头像（AC-SET-01 / DEV-33 §5.11）**：官方 `exported/` 头像只渲染姓名首字母（`AccountMenu.vue:74-79,158-165`），`avatar_url` 在导出 UI 无任何读写，无头像上传端点。现状 `PATCH /api/auth/profile { avatar_url }` 返回 200 但静默忽略（虚假成功，违反 AC-DATA-08）。

## Decision

按 R6（`bilimind-self-hosted-web-acceptance-criteria.md` R6.1–R6.4，PR #75 merge `aa989a2`）：

1. **R6a · 页面 PDF**：Web 页面「PDF」= 官方 Web 行为——菜单 `Print or save as PDF` 打开浏览器打印对话框，用户经「另存为 PDF」得到文件；**不要求**页面生成应用内 PDF 文件，不新增客户端 PDF 生成器 / 服务端渲染端点；白板 `Download as PDF` 保持应用内真实 PDF 文件；桌面 `Save as PDF` 不回归。
2. **R6b · 头像（Operator 已确认，2026-12-25，DEV-145）**：自托管头像 = 姓名首字母 + 诚实说明（`selfhosted.m4.account.avatarNote` = "Avatar pictures aren't supported on this self-hosted instance; your initials are shown."）；不上传、不渲染头像图片，不新增非官方上传入口；显示名控件按 DEV-88 §5.2 补齐（已由 DEV-93 落地）。
3. **R6c · `avatar_url` 明确拒绝**：`PATCH /api/auth/profile` 收到非空 `avatar_url` → **422** `{message, errors}`，整请求原子拒绝（`name` / `locale` / `preferences` 均不写入）；`avatar_url: null` 或未携带 = 无操作、200；`GET /api/auth/me` 的 `avatar_url` 恒为 `null`，不回显提交值。已由 DEV-111 实现（PR #83）。

### 被否决选项与理由

| 选项 | 否决理由 |
|---|---|
| 应用内页面 PDF 生成 | 官方 Web 无此能力（`web.ts:145` 明示）；新增即非官方交互（DEV-33 §2），且需引入 PDF 渲染依赖。 |
| 头像走外部 URL 存储 | 官方 UI 不渲染（无效果），又引入外部图片出站与存储型输入风险，越过自托管数据边界。 |
| 头像本地上传端点 | 需图片校验、存储、鉴权、备份、删除全部数据、UI 与 7 locale，对单用户收益不成比例；若 Operator 改判，最小规格见 R6.2。 |
| 维持 `avatar_url` 200 静默忽略 | 虚假成功（违反 AC-DATA-08「不返回虚假成功」与 AC-UI-07 无假控件）；调用方无法知道头像未保存。 |

## Consequences

**Good**

- 不新增 PDF 生成器、头像上传端点与文件存储；`exported/` 不改；无新增出站。
- 头像界面诚实（首字母 + 说明，无死控件 / 假上传）；`avatar_url` 不再虚假成功。
- 页面打印保留 `@media print` 的正文克隆（textarea 当前值带入、隐藏应用外壳与交互控件）。

**Bad**（接受的代价）

- Web 页面不产出可下载 PDF 文件：用户须经浏览器打印对话框「另存为 PDF」；验收依赖浏览器打印行为（不同浏览器对话框有差异）。
- 自托管实例没有头像图片（仅首字母）；DEV-33 §5.11 的「头像」被收窄（R6b 于 2026-12-25 经 DEV-145 获 Operator 确认）；撤回或改判需另立 @valve + @palette 实现项（R6.2）。
- AC-EXP-01 / AC-SET-01 措辞被收窄。

**Neutral**

- `avatar_url` 保留在 `GET /api/auth/me` 响应形状中（恒 `null`），与 `AuthUser` 类型兼容。
- 仅 `avatar_url` 的显式拒绝在 R6c 范围；该端点其它未支持字段的校验不在本次变更面。

## Revisit triggers

- Operator 撤回 R6b 确认或改判「要真实头像图片」→ 按 AC 文档 R6.2 最小规格（本地上传、≤2 MB、服务端解码校验、鉴权访问、纳入备份与删除全部）另立实现项。
- 上游 Web 构建提供 `printToPdf` 或应用内页面 PDF → 重新评估 R6a。
- 需要外部头像 URL / 账号头像同步 / 裁剪多图 → 重新评估（当前明确不做）。
- 其它 profile 字段需要显式 422 校验 → 单独评估，不借 R6c 扩面。

## 关联

- 裁定全文：`docs/product/bilimind-self-hosted-web-acceptance-criteria.md` R6.1–R6.4 · 验收报告：`docs/qa/m4b-acceptance-report.md` O-4 / D-M4B-8
- DEV-107（PR #75 `aa989a2`）· DEV-111（PR #83 `b666cf7`）· DEV-93（PR #78 `46f5b8e`）· DEV-87（M4 验收 B）
- 确认记录：DEV-145 评论 `01a2ad39`（2026-12-25T12:42:55Z，Operator「批准你给我裁决」授权 @trigger 代裁）· 裁定 `01a2ad3b`（12:44:27Z）· 产品文档同步：PR #136（@wire，docs-only）
- 相关记录：[ADR-001](001-self-hosted-web-architecture.md)（出站最小化 / 数据边界）
