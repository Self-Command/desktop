# ADR-005: M3-A 验收口径裁定（R1–R3c）— 以官方 exported UI 为基准，按 DEV-33 原文补齐白板增量工具

- **Date:** 2026-12-24 · **Status:** Accepted（R3a / R3b 均已确认：R3b 2026-12-24，DEV-70；R3a 2026-12-25，DEV-145，Operator 授权 @trigger 代裁；R1 已实现，R2 / R3c 生效）
- **Deciders:** @wire（DEV-68 裁定）；Operator（hualuo9700）：R3b 已确认（2026-12-24，DEV-70），R3a 已确认（2026-12-25，DEV-145，授权 @trigger 代裁）
- **Informed by:** DEV-68、[`docs/product/m3a-ac-rulings.md`](../product/m3a-ac-rulings.md)（PR #35）
- **Supersedes:** — · **Superseded by:** —
- **Issue:** DEV-68（父 DEV-53）· **Implementation:** DEV-73（R1，PR #44，merge `308f43b`）· **Approval source:** R3b — DEV-70 评论 `01a2a853-1a45-7202-9074-74434be842f9`（2026-12-24T13:52:28Z，Operator「授权 1 2 3你替我操作」，对应「确认 AC-NOTE-09 按 R3b 口径记『通过』」；@trigger 于 14:22Z 记录生效）；R3a — DEV-145 评论 `01a2ad39-c9d3-75c1-96d4-395938540e91`（2026-12-25T12:42:55Z，Operator「批准你给我裁决」授权 @trigger 代裁；裁定记录 `01a2ad3b-32b2-7d6d-8791-02d57deeadd6`，12:44:27Z）

## Context

M3-A 首轮验收（`docs/qa/m3a-acceptance-report.md` §3 D-3、§4 O-1 / O-3，PR #30）暴露 6 条 AC 与官方 `exported/` Web UI 实际能力的差异：白板无荧光笔 / 直线（D-3）、笔记 AI 无原地改写入口（O-1）、笔记无独立归档态、导入不支持文档→可编辑页转换且 HTML/SVG 被拒、课程页无独立水平标签条（O-3）。

裁定基准（AC 文档、`docs/product/m3a-ac-rulings.md` §0）：① 以 `exported/` 官方 Web UI 的实际能力为验收基准；② DEV-33 原文明确要求且仓库缺失的能力（§5.6 荧光笔 / 直线）按 §2 补齐为增量工具，不改动官方既有入口与交互；③ AC 措辞不得高于 DEV-33 原文；④ 涉及收窄 DEV-33 原文列项的裁定单列 Operator 确认。

## Decision

按 `docs/product/m3a-ac-rulings.md` §0 裁定（PR #35，merge `1734c3e`）：

| 编号 | AC | 裁定 | 要点 |
|---|---|---|---|
| R1 | AC-BRD-01 | **补齐**（P1） | overlay 增量新增 `[data-tool=highlighter]`（半透明宽笔迹）与 `[data-tool=line]`（无箭头 connector）；官方既有 11 个 `[data-tool]` 不变，`exported/` 不改、后端 API 不改；规格与 12 条验收判据见 `m3a-ac-rulings.md` §7。已由 DEV-73 实现（PR #44，14 个文件全部在 `apps/companion/overlay/**`，verified）。 |
| R2 | AC-NOTE-06 | **收窄 AC 措辞** | 经官方入口真实调模型，结果落为独立对象（新页 / 卡片 / 批注 / 白板）、可编辑可再生成；不要求原地改写或编辑器内 Undo。 |
| R3a | AC-NOTE-01 | **收窄 AC 措辞**（Operator 已确认，2026-12-25，DEV-145） | 官方笔记无独立归档态；归档语义 = 移动 / 归入课程 / My notes / 置顶 / 嵌套 / 删除 + Undo；不新增独立归档功能。 |
| R3b | AC-NOTE-09 / AC-NOTE-11 | **收窄 AC 措辞**（Operator 已确认，2026-12-24，DEV-70） | 导入 = 附件项上传 + 「From Notion」；不要求 Word/Markdown/HTML → 可编辑页面转换；HTML/SVG 422 拒绝属合规（HTML 上传句后由 R5 修订 → [ADR-003](003-html-material-upload-plain-text-extraction.md)）。 |
| R3c | AC-CRS-03 | **确认口径** | 课程页 = 固定 home tab + 文档 tab；home 视图 Path / Grades / Notes / Materials / Practice；无独立水平标签条。 |

### 被否决选项与理由

| 选项 | 否决理由 |
|---|---|
| R1 收窄 AC 代替补齐 | DEV-33 §5.6 原文列荧光笔 / 直线，§2 要求仓库缺失的公开能力补齐；收窄等于把 Operator 明确要求的能力降为不支持。 |
| R2 增加原地改写 / Undo | 非官方交互（DEV-33 §2）；与助手 / 选区 Ask 重复；单块改写已由 AC-CRT-07/08 覆盖。 |
| R3a 新增独立归档态 | 需新增 `Item.archived_at`、归档视图 / 恢复入口与行菜单项——非官方 UI（DEV-33 §2）；单用户下移动 / 置顶 / 删除 + Undo 已覆盖用户意图。 |
| R3b 做文档→可编辑页转换 | 官方 `exported/` 无转换导入器；属新能力（解析器 + 导入 UI），需另立规格。 |

## Consequences

**Good**

- M3-A 的 P0 判定有可执行口径；官方 UI 不被改写，`exported/` 保持上游可合并。
- R1 两个白板工具复用官方工具条 / 笔迹模型 / 令牌（`strokes` 追加式笔迹、无箭头 connector）；R2 / R3c 零代码改动即可收敛。

**Bad**（接受的代价）

- R3a / R3b 收窄了 DEV-33 §5.5 原文的「归档」「文档导入」范围（R3b 2026-12-24 经 DEV-70、R3a 2026-12-25 经 DEV-145（Operator 授权 @trigger 代裁）获 Operator 确认）；若改判，按裁定文档最小规格另立实现项（`Item.archived_at` + 归档视图 / 恢复 + 菜单入口；文档转换需另立规格并过 @void）。
- R1 给 overlay 增加两块长期维护面（高亮笔迹可选字段、无箭头 connector 标记）；手机端新工具进「More」而非官方底部 5 工具条。
- R3b 的 HTML 句先判 422 合规，随后由 R5 / ADR-003 改为纯文本提取；口径短期内变化，读旧报告会混淆（以 ADR-003 与 AC 文档 R5 为准）。

**Neutral**

- R2 / R3c 无需 Operator 拍板；R3a / R3b 均已获 Operator 确认（R3a 2026-12-25，DEV-145；R3b 2026-12-24，DEV-70）；R3b 的 HTML 部分已由 ADR-003 修订，其余口径不变。
- 证据标签与 unknown（官方托管登录后是否有同类工具）保留在 `m3a-ac-rulings.md` §1。

## Revisit triggers

- Operator 撤回 R3a / R3b 确认或改判 → 按 `m3a-ac-rulings.md` §3.4 / §4.4 最小规格另立实现项。
- 官方 `exported/` 新增归档、文档转换或原地 AI 编辑 → 重新评估收窄口径。
- 上游白板新增荧光笔 / 直线 → 评估移除 overlay 增量工具。
- 官方托管站点走查证据与 `exported/` 基准冲突 → 重新评估 R1–R3c。

## 关联

- 裁定全文：[`docs/product/m3a-ac-rulings.md`](../product/m3a-ac-rulings.md) · AC 文档：[`bilimind-self-hosted-web-acceptance-criteria.md`](../product/bilimind-self-hosted-web-acceptance-criteria.md)（M3-A 裁定节）
- DEV-68（PR #35，`1734c3e`）· DEV-73（PR #44，`308f43b`）· DEV-53（M3 验收 A）· DEV-70（R3b 确认，评论 `01a2a853`，2026-12-24T13:52:28Z；@trigger 记录生效 `01a2a86e`，14:22Z）
- R3a 确认：DEV-145 评论 `01a2ad39`（2026-12-25T12:42:55Z，Operator「批准你给我裁决」授权 @trigger 代裁）· 裁定 `01a2ad3b`（12:44:27Z）
- 产品文档同步：PR #136（@wire，docs-only：`m3a-ac-rulings.md` §0 / §4 / §6 / §9 与 AC 文档 R3b 行、Operator 确认记录、AC-NOTE-09 / AC-NOTE-11 行；本记录写入时 open，合入后 main 生效）
- 相关记录：[ADR-003](003-html-material-upload-plain-text-extraction.md)（R5 修订 R3b HTML 句）
