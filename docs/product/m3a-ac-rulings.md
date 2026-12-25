# M3-A 验收口径裁定与白板增量工具最小规格（DEV-68 · DEV-76）

**Status:** Draft（R1 已由 PR #44 实现并合入；R3a 已获 Operator 确认（2026-12-25，Operator 授权 @trigger 代裁，来源 `01a2ad39`），见 §6；R3b 已获 Operator 确认（2026-12-24，DEV-70）；R4 已获 Operator 接受（2026-12-24，DEV-76），见 §9）
**Owner:** @wire · **Date:** 2026-12-24（DEV-68；DEV-76 追加 2026-12-24）
**Issue:** DEV-68 · DEV-76（R4 / AC-DATA-03 口径） · **Parent:** DEV-53（M3 验收 A）· **需求来源:** DEV-33 §2、§5.2、§5.5、§5.6、§6、§8、§9
**依据:** PR #30（draft，分支 `agent/filter/dev-53-m3a-acceptance`，`36d8b42`；DEV-76 追加 §3 D-5、§8）`docs/qa/m3a-acceptance-report.md` §2、§3 D-3 / D-5、§4 O-1 / O-3、§8；截图 `docs/qa/m3a-evidence/defects/D-3-board-tools.png`；PR #38（`agent/palette/dev-67-stale-row-clobber`，`6dd30cc`，D-5 修复）
**关联 AC:** [`bilimind-self-hosted-web-acceptance-criteria.md`](./bilimind-self-hosted-web-acceptance-criteria.md) AC-BRD-01、AC-NOTE-01 / 06 / 09 / 11、AC-CRS-03、AC-DATA-03

---

## 0. 裁定总表

| 编号 | 项 | AC | 裁定 | 一句话 | @filter 复核结果 | 下一位 | 需 Operator 拍板 |
|---|---|---|---|---|---|---|---|
| **R1** | D-3 | AC-BRD-01 | **补齐**（增量工具，P1） | 白板新增荧光笔与直线两个增量工具；官方既有 11 个工具不改不删 | @palette 实现后复验 → AC-BRD-01 转「通过」 | @palette（由 @trigger 路由） | 否（满足 DEV-33 §5.6 原文，不改原文） |
| **R2** | O-1 | AC-NOTE-06 | **收窄 AC 措辞** | 以官方入口与结果形态为准；不要求原地改写或编辑器内 Undo | 现有证据已满足 → 可即时转「通过」 | @filter（更新 PR #30 矩阵） | 否（与 DEV-33 §5.5 / §6 原文一致） |
| **R3a** | O-3 归档 | AC-NOTE-01 | **收窄 AC 措辞**（Operator 已确认，2026-12-25，@trigger 代裁，来源 `01a2ad39`） | 官方笔记无独立归档态；归档语义由移动/归组/置顶/嵌套/删除+Undo 承接 | 现有证据已满足 → AC-NOTE-01 按 R3a 转「通过」（Operator 已确认，2026-12-25，`01a2ad39`） | @filter | **是**（已确认 2026-12-25，`01a2ad39`；涉及 DEV-33 §5.5「归档」） |
| **R3b** | O-3 导入 | AC-NOTE-09 / AC-NOTE-11 | **收窄 AC 措辞**（Operator 已确认，2026-12-24，DEV-70） | 导入 = 附件项上传 + 「From Notion」入口；无文档→可编辑页面转换；HTML/SVG 422 拒绝属合规 | D-1（DEV-66）、D-2（DEV-70）已修复并复验 → AC-NOTE-09 转「通过」（Operator 已确认，2026-12-24，DEV-70） | @filter | **是**（已确认 2026-12-24，DEV-70；涉及 DEV-33 §5.5「文档导入」、§5.9 HTML 列项） |
| **R3c** | O-3 课程页 | AC-CRS-03 | **确认口径**（AC 原文已写「以官方课程页实际标签为准」） | 课程页 = 固定 home tab + 文档 tab；home 内视图 Path / Grades / Notes / Materials / Practice | 现有证据已满足 → 可即时转「通过」 | @filter | 否 |
| **R4** | D-5 残余 / §8.4 | AC-DATA-03 | **确认口径**（定义策略；Operator 已接受，2026-12-24，DEV-76） | 文档 Yjs CRDT 合并 + 行字段字段级合并 + 同字段并发到达序后写胜（重新操作恢复）；不新增版本校验/409/冲突提示 UI；同步更新架构文档「行级后写胜」表述 | PR #38 修复并复验；按 §9.7 判「通过」（Operator 已接受，2026-12-24，DEV-76） | @filter（更新 PR #30 矩阵） | **是**（已接受 2026-12-24，DEV-76；收窄 AC 措辞「不静默覆盖」） |

**裁定原则：**

1. **基准优先**：以 `exported/` 官方 Web UI 的实际能力为判定基准（AC 文档「使用方式」、PRD §7）。
2. **原文不可静默降低**：DEV-33 原文明确要求、且仓库缺失的能力按 DEV-33 §2「仓库没有公开的官方能力必须补齐为真实可用的功能」补齐为增量，不改动、不删减、不替换官方既有页面/入口/流程/交互（§2）。
3. **AC 措辞不得高于 DEV-33 原文**：AC 中超出 DEV-33 原文与官方 UI 的措辞（原地改写、文档转换、独立归档态）收窄回原文与官方语义；收窄涉及 DEV-33 原文列项时，单列 Operator 确认（§6）。

---

## 1. Evidence

| 事实 | 标签 | 证据 |
|---|---|---|
| 白板工具条无荧光笔、无直线：桌面 `[data-tool]` = `select, sticky, shape, connector, pen, text, frame, page, mind, image, ai` | verified | `apps/companion/exported/app/components/board/Toolbar.vue:33-44`；QA 报告 §3 D-3、§4 |
| 白板形状仅 `rect / ellipse / diamond`；连接线工具标签为 `Arrow`，`drawConnector` 恒画箭头 | verified | `exported/app/companion/board/model.ts:24`、`exported/app/components/board/Toolbar.vue:37,80-81`、`exported/app/companion/board/draw.ts:128-140` |
| 官方导出白板无「荧光笔」「直线」的其他入口；官方笔迹层 `strokes` 为追加式 `Stroke`（`id, by, color, size, t0, pts, pen`），擦除走 `erased` tombstone，移动走 `moved` | verified | `exported/app/companion/board/model.ts:1-20,101-118`、`exported/app/companion/board/controller.ts:336-357` |
| 官方笔记 Draw 工具条有高亮笔（`MarkupToolbar` 默认 `tools` 含 `highlight`），注释写明白板无荧光笔 | verified | `exported/app/components/markup/MarkupToolbar.vue:49-62,422-425`；`exported/app/components/page/Workspace.vue:777` |
| 官方高亮语义先例：高亮黄 `#ffd447`、`HIGHLIGHT_OPACITY = 0.34`、`MARKER_OPACITY = 0.4`、marker 笔宽 14 / 24（pen 为 4 / 8） | verified | `exported/app/utils/markup.ts:21-27,38-52` |
| 官方白板令牌含 `INK.lime = '#ffe27a'`（注释标注为 Daylight 的 highlighter 色） | verified | `exported/app/companion/board/palette.ts:15-37` |
| 笔记数据模型无独立归档态：`Item` 只有 `subject_id / session_id / topic_id / parent_id / kind / title / preview / meta` + 保留的 `deleted_at`，无 `archived_at`；全仓 `archived_at` 仅课程（`subjects`）使用 | verified | `exported/app/companion/types.ts:113-207`、`:15-19`；`overlay/shell/src/api/` 全仓 grep（`rules.ts:85` 为课程规则） |
| 笔记行菜单仅有：Rename、Add page inside、Pin/Unpin、Move to…、Open in course、Copy link、Delete（删除带 Undo） | verified | `exported/app/companion/notes/actions.ts:254-260,568-598` |
| 笔记 AI 能力入口：助手快捷动作（Summarise / Turn this into flashcards / Continue writing）、选区 Ask、BubbleBar（B/I/code/link/highlight/Make a card/Ask）、缺口分析 Add callout、对话动作卡；编辑器无「改写选区/补全段落」原地入口 | verified | `exported/app/components/page/BubbleBar.vue:18-66,76-149`；`exported/app/companion/ai/suggest.ts:116-121`；QA 报告 §4 O-1 |
| 导入侧：`New note` 列表含 Upload files / Photo / Add a link / From Notion / Draft with AI，无「Word/Markdown/HTML → 可编辑页面」转换入口；`From Notion` 导航到 `/app/notion` | verified | `exported/app/companion/notes/new.ts:57-131,275-277`；`exported/app/components/companion/notes/NewList.vue:81-112` |
| 上传安全策略：`sniff()` 按字节识别类型，拒绝可携带脚本的 SVG/HTML；提示 `ACCEPTED`（PDF、图片、音视频、Office、文本、zip） | verified | `overlay/shell/src/api/files.ts:9,18-41` |
| 导出侧：笔记菜单提供 Word（.docx）/ Markdown / 纯文本 / Print；QA 已验证 docx、md、txt、print 内容与页面一致 | verified | QA 报告 §2 AC-NOTE-09、AC-NOTE-10；`exported/app/companion/export/{docx,formats,use-export}.ts` |
| 课程页结构：固定 home tab + 打开的文档 tab（lesson/note/board），可关闭/拖动；home 内视图 Path、Grades（有成绩/权重时）、Notes、Materials、Practice；截止日期在 home 内 | verified | `exported/app/components/companion/course/Tabs.vue:6-24,107-213`；`exported/app/components/companion/course/Home.vue:18-102` |
| 官方托管站点登录后是否另有上述能力（白板荧光笔/直线、笔记原地改写、笔记归档、文档转换） | **unknown** | 无 Operator 官方账号（PRD §7、QA 报告 §5）；不影响 R1：DEV-33 §2 明确「仓库没有公开的官方能力必须补齐」 |

---

## 2. R2 — O-1：AC-NOTE-06 收窄（不改代码）

### 2.1 原文

> 对笔记执行 AI 生成、补全、改写、局部操作：真实调用自配模型，结果可保存、可撤回/再生成

### 2.2 问题

「可撤回」与「改写/补全」的措辞默认了「在原笔记正文内原地应用并可 Undo」的交互。官方编辑器没有这个入口；官方把 AI 结果落到新页面、卡片、批注或白板，再让用户编辑或再生成。按原文判定，AC-NOTE-06 只能「部分通过」（O-1），但缺口不是运行时故障，也不在 DEV-33 原文要求之内。

### 2.3 裁定

**收窄 AC-NOTE-06 措辞**，以官方入口与结果形态为通过标准；**不补齐**「原地改写/补全 → Undo」。

**理由：**

1. DEV-33 §5.5 只要求「AI 生成笔记、补全笔记和改写笔记」，未要求原地应用或 Undo；§6 要求 AI 结果「能够真实保存、重新打开、继续编辑、重新生成并参与后续学习流程」——官方路径已满足（Save note → 新页面可编辑；Ask again / Compare again → 再生成；卡片/批注/白板可继续使用）。
2. DEV-33 §2 禁止修改、删减、隐藏或替换官方 Web UI 的页面、入口、流程和交互；在官方编辑器选区气泡上新增「Rewrite」属于新增交互与入口，且与助手/选区 Ask 的既有路径重复。
3. §6 对「单个内容块」的改写/重写要求已由 M2 的 AC-CRT-07 / AC-CRT-08 覆盖，不落在笔记正文编辑器。

### 2.4 新措辞（已同步 AC 文档）

> 通过官方入口对笔记执行 AI 生成、补全、改写、局部操作（助手快捷动作 Summarise / Continue writing 等、选区 Ask、BubbleBar「Make a card」、缺口分析「Add callout」、对话动作卡）：真实调用自配模型；结果可保存为独立对象（新页面/卡片/批注/白板）、可编辑、可再次生成（Ask again / Compare again / 重新运行）；不要求在原笔记正文内原地应用或编辑器内 Undo。

### 2.5 @filter 判定口径

- **通过条件**：经官方入口真实调用自配模型（fake provider 可），生成/补全/改写/局部四类操作各有可复核证据；结果落盘为独立对象并可重开、编辑、再生成。
- **不要求**：编辑器内原地改写/补全按钮；对原笔记正文的 AI Undo。
- **当前证据**（PR #30 §2 AC-NOTE-06 行）已覆盖上述条件 → 可将 AC-NOTE-06 由「部分通过（O-1）」改为「通过」，备注「口径见 R2」。AC-NOTE-03 的备注「AI 生成落新页面，不原地写入（O-1）」改为「符合 R2 口径」，不再作为限制。
- **下一位**：@filter 更新 PR #30 报告矩阵；无实现工单。

---

## 3. R3a — O-3：AC-NOTE-01 归档口径（收窄，Operator 已确认，2026-12-25，@trigger 代裁，来源 `01a2ad39`）

### 3.1 原文

> 笔记列表、分组、搜索、新建、编辑、删除、移动、归档：每项真实生效并在刷新后保留

### 3.2 裁定

**收窄 AC-NOTE-01 的「归档」措辞**：官方笔记没有独立归档状态；**不新增**独立归档功能。AC-NOTE-01 的「归档」判定为官方既有组织语义：移入课程 / 移回 My notes、置顶、嵌套页面、删除 + Undo。

**理由：**

1. 官方 `Item` 模型无 `archived_at`（仅课程有），笔记行菜单无 Archive 项（§1 Evidence）。
2. 新增笔记归档态需要新数据字段、归档列表视图、恢复入口与行菜单项——这是新增非官方 UI 与交互，违背 DEV-33 §2「不能修改官方 Web UI 的页面、入口、流程和交互」与「完整还原官方 Web UI」的目标。
3. 归档在 DEV-33 §5.5 中列在笔记列表操作内，未定义独立状态；对自托管单用户，移动/归组/置顶/删除+Undo 已覆盖「从活跃视图移走并可找回」的用户意图。

### 3.3 新措辞（已同步 AC 文档）

> 笔记列表、分组（Recent/Pinned/My notes/课程）、搜索、新建、编辑、删除（含 Undo）、移动（归入课程或 My notes）、置顶、嵌套：每项真实生效并在刷新后保留。官方笔记无独立「归档」状态，归档语义由移动/归组/置顶/嵌套/删除+Undo 承接。

### 3.4 @filter 判定口径

- **通过条件**：列表/分组/搜索/新建/编辑/删除+Undo/移动/置顶/嵌套全部真实生效并在刷新与重启后保留（PR #30 §2 已逐项验证）。
- **不要求**：独立 Archive 控件、归档列表或恢复入口；不得把「无独立归档」记为缺陷。
- **Operator 已确认（2026-12-25，Operator 授权 @trigger 代裁，来源 `01a2ad39`）**：按上述口径将 AC-NOTE-01 记为「通过」，备注「归档口径见 R3a，Operator 已确认（2026-12-25，`01a2ad39`）」（§6）。
- **若 Operator 改判补齐**（最小规格，另立实现项，不在本 PR 范围）：`Item` 增 `archived_at`（expand 阶段，可空）；笔记列表提供 Archived 分组/筛选与 Unarchive；行菜单增 Archive/Unarchive；后端 `items` PATCH 支持该字段；@valve + @palette 各一实现项。

---

## 4. R3b — O-3：AC-NOTE-09 / AC-NOTE-11 导入口径（收窄，Operator 已确认，2026-12-24，DEV-70）

### 4.1 原文

> **AC-NOTE-09**：导入 Word/Markdown/HTML 等官方支持文档；导出/打印/输出 PDF 与 docx：导出文件可打开，内容与当前页面一致
> **AC-NOTE-11**：在笔记中粘贴/拖拽图片、文件、链接：按官方行为处理并可保存；长文档（≥数万字/多节点）编辑、滚动与重开不丢内容、不卡死

### 4.2 裁定

**收窄两条 AC 的导入口径**，按官方实际行为判定：

1. **导入** = 「Upload files」把 md/docx/图片等保存为**附件项**（可在笔记中打开/下载，受 D-1 修复约束）+ 官方文档导入入口「From Notion」（受 D-2 修复约束，不落 404）。**不要求**「Word/Markdown/HTML → 可编辑页面」的转换。
2. **HTML/SVG 拒绝** = 现有上传安全策略（`sniff()` 按字节识别、拒绝可携带脚本的类型，返回 422 + 明确原因）属**合规行为**，不是缺陷；**不放开** HTML/SVG 上传。**（2026-12-25 修订，R5 · DEV-96，Operator 已批准：`AC-SRC-04` 裁定 HTML 经 items 上传以纯文本提取后保存，原始 HTML 不落盘、不渲染；SVG 与内联附件节点 `/api/nodes/:id/attachments` 的 HTML 维持 422。见 AC 文档 R5。）**
3. 粘贴/拖拽图片、文件按官方行为：上传为附件项并插入对应 image/file 节点；链接经 BubbleBar / 斜杠菜单施加。

**理由：**

1. 官方 `exported/` 没有文档转换导入器；`New note` 列表只有 Upload files / Photo / Add a link / From Notion / Draft with AI（§1 Evidence）。「From Notion」是唯一文档导入入口。
2. HTML/SVG 拒绝写在官方导出代码 `sniff()` 的安全注释中（`files.ts:18-21`），放开会引入同源脚本风险，违背「不能为方便实现而删改官方行为」与安全底线。
3. DEV-33 §5.5「文档导入」未指定转换器；§5.9 的上传类型清单属 M4 AC-SRC-04，且以「官方支持」为限。AC-NOTE-09 原文的「Word/Markdown/HTML 等官方支持文档」把「上传附件」误写成了「导入为文档页」。

### 4.3 新措辞（已同步 AC 文档）

> **AC-NOTE-09**：导入官方支持的文档：上传 md/docx/图片等作为附件项保存且可在笔记中打开/下载；官方文档导入入口「From Notion」可达并产生可打开的导入结果（不落 404/空白页）；HTML/SVG 按安全策略 422 拒绝并给出明确原因属合规，不要求 Word/Markdown/HTML → 可编辑页面的转换。导出 Word（.docx）/Markdown/纯文本与打印/输出 PDF：导出文件可打开，内容与当前页面一致。
>
> **AC-NOTE-11**：在笔记中粘贴/拖拽图片、文件、链接：按官方行为处理——图片/文件作为附件项上传并插入对应 image/file 节点（呈现与下载见 AC-NOTE-02/09），链接经 BubbleBar/斜杠菜单施加；HTML/SVG 按安全策略拒绝并给原因，不转为可编辑页面内容；长文档（≥数万字/多节点）编辑、滚动与重开不丢内容、不卡死。

> **2026-12-25 修订（R5 · DEV-96，Operator 已批准）**：上引 AC-NOTE-09 / AC-NOTE-11 的 HTML 句已随 `AC-SRC-04` R5 更新——HTML 经 `POST /api/companion/items/upload` 以纯文本提取后保存，SVG 与内联附件节点 HTML 维持 422 拒绝；「不要求文档→可编辑页面转换」的口径不变。当前措辞以 AC 文档为准。

### 4.4 @filter 判定口径

- **AC-NOTE-09 通过条件**：
  - 导出面：docx（解压校验正文与标题）、Markdown、纯文本、打印/PDF 均成功且内容与当前页面一致（PR #30 已验证）。
  - 导入面：上传 md/docx/图片成功并作为附件项保存，附件可在笔记中打开/下载（**D-1 / DEV-66 修复后复验**）；上传 SVG 返回 422 且提示明确原因，上传 HTML 经 items 上传以纯文本提取保存（R5）；「From Notion」入口可达且不落 404/空白页（**D-2 / DEV-70 修复后复验**）。
  - **不要求**：把 Word/Markdown/HTML 转成可编辑页面或富文本节点；不把 SVG/仅脚本内容的 422 拒绝记为缺陷（HTML 资料口径见 R5）。
- **AC-NOTE-11 通过条件**：
  - 粘贴/拖拽图片、文件 → 生成附件项并插入 image/file 节点，重开后仍在（U-2 在 D-1 修复后随本项复验）；
  - 链接经 BubbleBar/斜杠菜单施加并保存；
  - 长文档 600 段编辑/滚动/重开无丢失、无卡死（PR #30 已验证）；
  - SVG 与内联附件节点 HTML 被拒绝并给原因是合规；HTML 经 items 上传提取为纯文本（R5）；均不要求转为页面内容。
- **Operator 已确认（2026-12-24，DEV-70）**：D-1 / D-2 修复并复验通过后按 R3b 记「通过」，备注「导入口径见 R3b，Operator 已确认（2026-12-24，DEV-70）」。
- **若 Operator 改判补齐**：文档→可编辑页面转换属新能力（解析器 + 导入 UI），需另立规格并经 @void 评估，本期不做；HTML 上传放开需安全评估另立 RFC，默认不放开（HTML 资料上传已由 R5 / DEV-96 裁定为纯文本提取路径，不属本条）。

---

## 5. R3c — O-3：AC-CRS-03 课程页标签口径（确认，无需 Operator 拍板）

### 5.1 原文

> 逐一打开课程的全部官方标签页（内容/课时、练习、成绩、笔记、白板、日历等，以官方课程页实际标签为准）：每个标签存在、可切换，读取并写入真实数据，刷新后保留

### 5.2 裁定

**确认按官方实际结构判定**（AC 原文已写「以官方课程页实际标签为准」，本次固化为可执行口径）：

- 顶部标签条 = 固定 home tab（课程首页）+ 打开的文档 tab（lesson / note / board；可关闭、可拖动）。
- home 内视图 = Path、Grades（仅课程有成绩或权重时出现）、Notes、Materials、Practice（有卡片或主题时出现）。
- 截止日期/考试在课程 home 内；没有独立的水平「内容/练习/成绩/笔记/白板/日历」标签条。

### 5.3 @filter 判定口径

- **通过条件**：home tab 与文档 tab 均存在；从 home / 侧栏打开课时、笔记、白板成为文档 tab 并可切回 home；home 内每个实际出现的视图可切换、读取真实数据，写入后刷新保留；Grades 仅在课程有成绩/权重时出现；截止日期在 home 内可读写；刷新后标签与数据保留（PR #30 §2 AC-CRS-03 行已逐项验证）。
- **不要求**：独立的「内容/练习/成绩/笔记/白板/日历」水平标签条；不把缺少该标签条记为缺陷。
- **下一位**：@filter 可直接确认「通过」，备注「口径见 R3c」。

---

## 6. 需 Operator 拍板的事项

| # | 事项 | 裁定建议 | 影响 | 未确认期间的执行口径 |
|---|---|---|---|---|
| 1 | **AC-NOTE-01「归档」** — DEV-33 §5.5 原文列「归档」，官方笔记无独立归档态 | 接受收窄（R3a）：归档语义 = 移动/归入课程/My notes/置顶/嵌套/删除+Undo，不新增独立归档态 | 若不接受，需改判补齐并另立实现项（`Item.archived_at` + 归档视图/恢复 + 菜单入口，@valve + @palette） | @filter 按 R3a 判「通过」，报告备注「Operator 已确认（2026-12-25，`01a2ad39`）」 |
| 2 | **AC-NOTE-09 / AC-NOTE-11 导入** — DEV-33 §5.5「文档导入」、§5.9 上传清单含 HTML | 接受收窄（R3b）：导入 = 附件项上传 + From Notion；无文档→页面转换；HTML 句由 R5 修订：HTML 提取为纯文本保存，SVG 422 拒绝合规 | 若不接受，文档转换需另立规格并过 @void；HTML 上传放开需安全评估另立 RFC（R5 仅存提取正文、不存原文 HTML） | D-1 / D-2 修复后 @filter 按 R3b 复验并判「通过」，备注「Operator 已确认（2026-12-24，DEV-70）」；HTML 资料按 AC-SRC-04 R5 执行与复验 |
| 3 | **DEV-33 §5.6 白板** | **无需改动原文**：R1 按原文补齐荧光笔、直线为增量工具，官方既有工具与交互不变 | 无 | @trigger 路由 @palette 实现，@filter 复验 |
| 4 | **DEV-33 §5.5 AI 笔记** | **无需改动原文**：R2 只收窄 AC 措辞到官方能力与 DEV-33 §5.5 / §6 的原文要求 | 无 | @filter 即时更新矩阵 |
| 5 | **AC-DATA-03 同字段并发** — AC 原文「冲突按明确定义策略处理且结果可见、可恢复，不静默覆盖」；DEV-33 §8 原文只要求「不出现数据分裂、重复、丢失或不同步」 | 接受 R4：定义策略 =「文档 CRDT 合并 + 行字段字段级合并 + 同字段到达序后写胜（重新操作恢复）」，同步修订 AC 措辞与架构文档 §4-6 | 若不接受：按 §9.9 最小规格另立实现项，@valve（字段级版本前置条件 → 409 + 冲突字段当前值）+ @palette（toast 冲突提示 + 保留/重发）；AC-DATA-03 保持「部分通过」 | @filter 按 R4 判「通过」，报告备注「R4 口径，Operator 已接受（2026-12-24，DEV-76）」 |

---

## 7. R1 — D-3：白板增量工具最小规格（补齐，P1）

### 7.1 Problem

白板是 DEV-33 §5.6 要求保留的核心功能，但白板工具条没有荧光笔与直线：用户无法用半透明宽笔迹标出白板上的重点，也无法画一条不带箭头的直线作为边线、分层线或对齐参考。AC-BRD-01 因此只能判「部分通过」，M3 的 P0 门槛不达标。该缺口不是运行时故障——官方导出仓库的白板本身没有这两个工具，而 DEV-33 §5.6 原文明确列出「荧光笔」「直线」，§2 要求「仓库没有公开的官方能力必须补齐为真实可用的功能」。

### 7.2 Evidence

- 白板工具条无荧光笔、无直线；形状仅 box/circle/diamond；连接线恒为箭头 → §1 Evidence 第 1–2 行（verified）。
- QA 缺陷：PR #30 `docs/qa/m3a-acceptance-report.md` §3 D-3；探针 `apps/web/test/e2e-m3a-defects.mjs` D-3（当前 DEFECT）；截图 `docs/qa/m3a-evidence/defects/D-3-board-tools.png`（verified）。
- 官方高亮语义先例（透明度、笔宽、高亮黄）与白板令牌 → §1 Evidence 第 4–6 行（verified）。
- 官方托管站点登录后白板是否另有同类工具：**unknown**（无 Operator 官方账号，PRD §7）；不影响裁定——仓库缺失即按 DEV-33 §2 补齐；若实站有同类工具，M5 走查时再对齐细节。

### 7.3 Users

单用户 Operator，桌面（≥1280px）、平板（768–1024px）、手机（≤430px）浏览器访问同一自托管实例。不服务多人协作（DEV-33 §5.6 单人状态）。

### 7.4 Success metric + guardrail

单人自用产品，不用增长指标；成功 = 行为可复现、可验收。

| 类型 | 指标 | 基线 | 目标 | 采集/验证 |
|---|---|---|---|---|
| Success S1 | AC-BRD-01 判定 | 部分通过（D-3） | 通过 | @filter 用扩展后的 `e2e-m3a.mjs` + `e2e-m3a-defects.mjs` D-3 探针复验 |
| Success S2 | 新工具可产生并持久化的对象/笔迹 | 0 | 2 类（高亮笔迹、直线对象）；刷新、重登、重启后保留；PNG/PDF 导出包含 | E2E + 导出文件检查 |
| Guardrail G1 | 官方既有工具回归 | 11 个 `[data-tool]` 行为正常 | 0 回归；`e2e-m3a` 既有 111 项 strict 全 PASS | `BILIMIND_E2E_STRICT=1 node apps/web/test/e2e-m3a.mjs` |
| Guardrail G2 | `exported/` 改动 | — | 0 文件改动（仅 `overlay/` 覆盖实现） | `git diff main -- apps/companion/exported` 为空 |
| Guardrail G3 | 旧白板文档兼容 | — | 不含新字段的既有白板打开/绘制/导出不报错、无迁移 | 既有 `e2e-m3a` 白板用例 + 旧文档样例 |
| Guardrail G4 | 新增外部请求 | 0 | 0 | 抓包（沿用 `e2e-m3a` 零出站断言） |

**Instrumentation plan（仅本地）：** 不新增遥测。验收由本地测试承担：扩展 `apps/web/test/e2e-m3a.mjs`（白板工具断言：新增 `highlighter` / `line` 两项，输出对象/笔迹计数与导出检查）并把 `apps/web/test/e2e-m3a-defects.mjs` 的 D-3 探针改为 FIXED 路径；无外部上报。

### 7.5 Non-goals

1. **荧光笔选项**：多颜色、多宽度、透明度/混合模式选项（首版固定高亮黄 + 固定宽档）——v2 candidate。
2. **直线样式**：虚线/点线、粗细、颜色选项、箭头样式选择、曲线/折线/直角连接线——v2 candidate。
3. **形状旋转与直线形状**：不新增 `ShapeKind`；直线复用无箭头 connector。
4. **改动官方既有工具**：不修改 Arrow / Shape / Pen / Eraser 等 11 个官方工具的行为、图标、标签、快捷键与相对顺序。
5. **手机工具条改版**：不改官方手机底部 5 工具布局；新工具只进 `More`。
6. **白板模板、AI 映射、导出格式变化**：不在本项；模板与 AI 仍按既有对象工作。
7. **多人协作相关能力**（协作光标、成员、邀请）：DEV-33 §5.6 单用户边界。

### 7.6 Thinnest slice（行为契约）

**共同约束**

- 仅增量：两个新工具按钮加入现有工具条；不替换、不隐藏、不重排官方 11 个工具的相对顺序；通过 `overlay/` 同名覆盖实现（`apps/companion/overlay/app/...`），**不修改** `apps/companion/exported/`。
- 复用官方工具条按钮、tooltip、图标线宽与设计令牌；新按钮带 `data-tool="highlighter"` 与 `data-tool="line"`。
- 桌面/平板：工具列中可见；手机：保留官方 `PHONE_BAR`（select、sticky、pen、text、mind），两个新工具放在 `More` 菜单内可选。
- 不占用官方既有快捷键（V/S/R/L/P/T/F/M/I）；新增快捷键非验收门槛。

**A. 荧光笔（Highlighter）**

| 项 | 最小规格 |
|---|---|
| 入口 | 桌面工具列位于 Pen 相邻位置（Pen 之后）；标签/提示 "Highlighter"（i18n 7 locale 补齐，不得出现原始 key）；可选快捷键 `H`（与官方笔记 Draw 高亮一致；不冲突即加） |
| 行为 | 按下并拖拽、抬起生成一条连续手写笔迹；交互与 Pen 相同（鼠标/触摸/触控笔；触摸与触控笔不冲突已有规则）；不要求压力感应 |
| 外观 | 半透明宽笔迹：透明度约 0.34–0.4（对齐官方笔记 `HIGHLIGHT_OPACITY = 0.34` / `MARKER_OPACITY = 0.4`）；宽度显著大于同缩放下的 Pen「Marker」笔迹（约 2–3 倍，固定宽档，随缩放）；默认高亮黄（官方笔记托盘 `#ffd447` 或白板令牌 `INK.lime #ffe27a`，实现择一并在 PR 说明；亮/暗主题下均可读、半透明可见下方网格/对象） |
| 存储与能力 | 与 Pen 同走 Y.Doc `strokes` 层（追加式 `Stroke`；可加可选字段标记高亮，旧文档缺省视为普通笔迹——无需迁移）；Undo/Redo 按 1 笔回退/恢复；Eraser 可擦除（`erased` tombstone）；Select 可选中/移动（同 ink）；刷新、重登、重启完整恢复；PNG/PDF 导出包含；多设备 Yjs 合并同 ink |
| 选项 | 首版无选项面板（固定颜色与宽度） |

**B. 直线（Line）**

| 项 | 最小规格 |
|---|---|
| 入口 | 桌面工具列位于 Arrow 相邻位置（connector 之后）；标签/提示 "Line"（i18n 7 locale 补齐）；无独立快捷键要求 |
| 行为 | 按下拖拽 A→B 生成一条直线段，**末端无箭头**；起点/终点落在对象上时吸附到该对象（与 Arrow 同规则），否则为自由点；随附着对象移动而跟随（沿用 connector 现有行为） |
| 存储与能力 | 复用 `ConnectorObj`（`kind: 'connector'` + 可选无箭头标记，缺省为箭头以兼容旧文档）；选中高亮、删除、复制、Undo/Redo、刷新/重登/重启恢复、PNG/PDF 导出、多设备合并与 Arrow 相同 |
| 选项 | 首版无选项面板（颜色/线宽同 Arrow） |

**实现落点（inferred，供 @palette 参考，不约束实现方式）：** `overlay/app/components/board/Toolbar.vue`（新工具入口，经 overlay 覆盖）、`overlay/app/companion/board/controller.ts`（工具枚举、`pointer` 处理与光标）、`overlay/app/companion/board/model.ts`（`Stroke` 可选标记、`ConnectorObj` 可选无箭头标记）、`overlay/app/companion/board/draw.ts`（高亮半透明绘制、`drawConnector` 按标记跳过箭头）；导出路径 `companion/export/board.ts` 复用 `drawConnector` 需同步。

### 7.7 验收判据（@filter 可直接复核）

**入口**

1. 桌面 1280×800 打开任一白板：`[role=toolbar] [data-tool]` 含原有 11 个（`select, sticky, shape, connector, pen, text, frame, page, mind, image, ai`）+ `highlighter` + `line`；原有 11 个的标签、快捷键与相对顺序不变。
2. 手机 390×844 打开同一白板：底部工具条仍为官方 5 个（`select, sticky, pen, text, mind`）；经 `More` 可选中并使用 `highlighter` 与 `line`。

**荧光笔**

3. 选 `highlighter` → 画布拖拽 → `strokes` 数 +1，画布出现新笔迹；与无笔迹截图对照，笔迹下方网格/对象仍可见（半透明），笔迹宽度明显大于同缩放下的 Pen「Marker」笔迹。
4. 一次 Undo 撤销该笔迹，Redo 恢复；Eraser 擦过该笔迹后其消失（`strokes` 数不变，`erased` tombstone +1）。
5. 刷新页面、退出重登、重启自托管服务后笔迹仍在（位置、颜色、宽度不变）；导出 PNG 与 PDF 均包含该笔迹。
6. Select 工具可点选/框选并移动该笔迹；移动后刷新仍在。

**直线**

7. 选 `line` → 从空白处 A 拖到 B → 画布出现 A→B 直线段，末端无箭头；对照 Arrow 连接线：Arrow 有箭头、Line 无箭头。
8. 从对象 A 拖到对象 B 时两端吸附到对象；移动对象 A，直线跟随（与 Arrow 相同）。
9. 选中 Line 可删除、复制；Undo/Redo 生效；刷新与重启后仍在；PNG/PDF 导出包含该直线。
10. 既有 Arrow 连接线仍绘制箭头；`BILIMIND_E2E_STRICT=1 node apps/web/test/e2e-m3a.mjs` 既有 111 项全 PASS（含「toolbar exposes official tools」「shape tool offers box/circle/diamond」「every tool produced real object or stroke」）；扩展后的用例覆盖第 1–9 条。
11. `git diff main -- apps/companion/exported` 为空；`e2e-m3a` 零外部请求断言保持通过。
12. `e2e-m3a-defects.mjs` 的 D-3 探针由 DEFECT 转 FIXED。

**判定：** 第 1–12 条全部满足后，AC-BRD-01 由「部分通过（D-3）」改为「通过」；在此之前保持「部分通过」。

### 7.8 优先级与路由

- **优先级：P1**（沿用 D-3 的 Severity P1；阻塞 AC-BRD-01 的 P0 判定，属 M3 门槛项）。
- **单一实现项**：由 @trigger 路由 **@palette** 实现（前端白板；不改后端 API、不动 `exported/`）。
- **设计基线**：不需要新设计基线——复用官方工具条按钮、既有笔迹样式与令牌；若 @palette 判断需要新的视觉规格（如高亮色板），在回报中说明，由 @trigger 路由 @doop。
- **复验**：实现回报后由 @trigger 路由 @filter 按 §7.7 复核，并更新 PR #30 报告矩阵与 `e2e-m3a` 用例。

### 7.9 Open questions

| # | 问题 | 影响 | Owner | Resolve by |
|---|---|---|---|---|
| Q1 | 官方托管站点登录后的白板是否已有荧光笔/直线或同类工具 | 仅影响视觉细节对齐，不影响本裁定与实现 | @wire | M5 走查前（需 Operator 官方账号只读走查） |

### 7.10 Kill criteria

- 若无法在不修改 `exported/` 官方工具的前提下增量加入两个工具（例如 overlay 无法覆盖 board 模块、或必须改官方工具顺序/行为）：停止实现，回报 @trigger 交 @void 评估；不得以修改官方工具或删减 AC 代替。
- 若 @filter 复验发现官方既有 11 个工具任一回归、`e2e-m3a` 既有 111 项任一项失败、或旧白板文档打开异常：回滚该实现项，修复后再进。
- 若实现引入任何外部网络请求或遥测：拒绝合入。

---

## 8. 交付与下一步

- 本裁定已同步进 [`bilimind-self-hosted-web-acceptance-criteria.md`](./bilimind-self-hosted-web-acceptance-criteria.md)：新增「验收口径裁定（M3-A · DEV-68 · 2026-12-24）」一节，并修订 AC-NOTE-01 / 06 / 09 / 11、AC-BRD-01、AC-CRS-03 的措辞。
- **@filter**：按 §2.5、§3.4、§4.4、§5.3 更新 PR #30 报告矩阵；R2 / R3a / R3c 对应 AC 可即时收敛，R3b 待 D-1 / D-2 修复后复验，R1 待实现后复验。
- **@trigger**：R1 路由 @palette 按 §7 实现；§6 待确认项已全部收口：#1（R3a）已确认（2026-12-25，Operator 授权 @trigger 代裁，来源 `01a2ad39`），#2（R3b）已确认（2026-12-24，DEV-70）；DEV-76 追加的 R4 已接受（2026-12-24，DEV-76），见 §9（§6 #5）。

---

## 9. R4 — D-5 残余：AC-DATA-03 并发口径（DEV-76，确认策略，Operator 已接受，2026-12-24）

**Status:** Ruling（工作口径已生效；Operator 已接受，2026-12-24，DEV-76，见 §9.8）

### 9.1 原文与问题

**AC-DATA-03 原文**（[`bilimind-self-hosted-web-acceptance-criteria.md`](./bilimind-self-hosted-web-acceptance-criteria.md)）：

> 两台设备先后/并发编辑同一对象（如任务、笔记、白板、进度）：不出现分裂副本、重复记录或丢失；冲突按明确定义策略处理且结果可见、可恢复，不静默覆盖

**来源**：DEV-33 §8「多设备访问时不能出现数据分裂、重复、丢失或不同步」；PRD §8 横切门槛「跨设备一致性」。「冲突按明确定义策略处理且结果可见、可恢复，不静默覆盖」是 DEV-35 为便于验收写的展开，不是 DEV-33 §8 的原文要求。

**现状（DEV-67 / PR #38 修复并复验后）**：

- **文档正文与白板**：Yjs CRDT 合并，两设备并发编辑不丢任何一方（PR #30 §2 AC-DATA-03 文档面通过）。
- **行（row）字段**：`store.upsert` 对已存在行只发与本地副本不同的字段（字段级 PATCH，`editFields`），服务端 `updateRow` 按字段覆盖合并 → **不同字段的并发编辑互不覆盖**。D-5 已消除（A 置顶 + B 持旧行移动 → `{subject_id=课程, pinned=true}`；PR #38 / DEV-67）。
- **残余**：**同一行、同一字段**的并发写入仍为到达顺序后写胜（`updateRow` `{...row, ...fields}`）；无版本校验/ETag、无 409、无冲突提示或行历史 UI。

**需要裁定**：是否接受「文档 CRDT 合并 + 行字段字段级合并 + 同字段并发到达序后写胜（可重做恢复）」为 AC-DATA-03 所称的「明确定义策略」。接受 → 更新 `docs/architecture/self-hosted-web.md:137` 的「行级后写胜」表述，@filter 据此收敛判定；不接受 → 按 §9.9 最小规格另立 @valve + @palette 实现项。

### 9.2 裁定

**接受**上述策略为 AC-DATA-03 的「明确定义策略」；**不新增**版本校验/409/冲突提示/合并 UI。同步三处：

1. 修订 AC-DATA-03 措辞（§9.6，已同步 AC 文档），把策略、结果可见方式与恢复路径写进口径；
2. 更新 `docs/architecture/self-hosted-web.md:137`（§4-6「多设备同源」）：由「行级后写胜」改为「文档 Yjs CRDT 合并 + 行字段字段级合并 + 同字段到达序后写胜」；
3. @filter 按 §9.7 复核后，AC-DATA-03 可由「部分通过」转「通过」（备注「口径见 R4，Operator 已接受（2026-12-24，DEV-76）」）。

### 9.3 Evidence

> 行号按 `origin/main`（`30eb58e`）核对；`exported/`、`overlay/` 路径前缀 `apps/companion/`。标签：**verified** = 本轮读码/读报告证实；**inferred** = 由代码结构推断；**unknown** = 需额外证据。

| 事实 | 标签 | 证据 |
|---|---|---|
| 行更新按字段合并：服务端 `PATCH` 对现有行做 `{...row, ...fields}`，只覆盖请求携带的字段；同一字段后到者覆盖先到者，无版本比较 | verified | `overlay/shell/src/api/rows.ts:209-231`（`updateRow`；`const next: Row = { ...row, ...fields }` 在 `:228`） |
| 行表无版本列/ETag：`store.put` 每次写入刷新 `updated_at`（`wireTime`，秒级）与 `updated_ms`（毫秒，供 `/changes` 游标），二者不参与写入校验 | verified | `overlay/shell/src/api/store.ts:16-17,114-119` |
| 同步：`GET /companion/changes?since=` 返回 `since − 5000ms` 之后变更的行（含 tombstone）；客户端在 `focus`、`online` 与每 60 秒（页面可见时）拉取并整行并入本地表 | verified | `overlay/shell/src/api/handler.ts:30,164-170`；`exported/app/companion/store.ts:207-216,412-440` |
| 客户端写入：乐观改本地行 → PATCH；离线入 outbox，恢复后重放；非离线的服务端拒绝会回滚本地行并 toast 错误 | verified | `exported/app/companion/store.ts:442-494`；`overlay/app/companion/repo.http.ts:52-67` |
| D-5 修复（PR #38，待 Operator 合并）：已存在行只发变更字段（`editFields(before, patch)`），离线 outbox 也存字段级 payload；不同字段并发互不覆盖 | verified | `origin/agent/palette/dev-67-stale-row-clobber`：`overlay/app/companion/row-patch.ts:7`、`overlay/app/companion/store.ts:480,487`；QA 报告 §8.2–8.4 |
| 同字段并发的实际结果：最后到达的 PATCH 写入该字段；另一设备在下次 `sync`（focus / online / ≤60s）或刷新 bootstrap 后显示胜出值，两设备收敛为同一行、无副本/重复 | verified（行为由代码推出；`api-m3a` 保留的原始整行 PATCH 用例演示服务端无版本保护） | `rows.ts:228`；`handler.ts:539-565`；`exported/app/companion/store.ts:412-440`；QA 报告 §8.4 |
| 文档（笔记正文/白板）：Yjs CRDT；服务端存 compact 后快照 + 追加式 `item_updates` 日志（按 update id 幂等），客户端应用全部 update（顺序无关、重复无害）并推本地差集；并发编辑零丢失 | verified | `exported/app/companion/doc/persistence.ts:9-24,67-68,125,170`；`board/persistence.ts:1-16`；`handler.ts:589-608` |
| 卡片复习：服务端写 `card_reviews` 日志（按请求 id 幂等），且只有 `reviewed_at` 不早于 `last_review_at` 才更新卡片——旧复习不会覆盖新复习 | verified | `handler.ts:568-586` |
| 删除 vs 旧副本编辑：对已 tombstone 的行 `PATCH` 返回 404；客户端 repo 回退为 `POST` 同 id → 服务端见 `existing.deleted_at` 返回 409 `This was deleted.`；客户端回滚本地行并 toast——删除胜出，不复活 | verified | `handler.ts:227-230,547-553`；`repo.http.ts:52-67`；`exported/app/companion/store.ts:482-493` |
| 期限（deadlines）人工修改保留变更记录：`updateDeadline` 把每个被改的 `TRACKED` 字段以 `{from, to}` 追加进 `sources`；同字段连续两次修改两条记录都保留 | verified | `rows.ts:18,157-175` |
| 课时进度：`time_spent_seconds` 服务端累加（两设备学习时长相加）；`state` 为显式标记（完成/跳过/进行中），到达序后写胜 | verified | `overlay/shell/src/api/lessons/attempts.ts:14-41`；`lessons/routes.ts:229-233`；`exported/app/composables/useNodePlayer.ts:286,316` |
| 任务完成 `done_at` 为 `plan-tasks` 行字段、单字段写入；计划重建从不改动已完成任务 | verified | `exported/app/companion/tasks.ts:305`；`overlay/shell/src/api/planner.ts:14-15` |
| 可写行字段全是离散元数据（`items`：title / pinned / subject_id / session_id / topic_id / parent_id / position / meta …；`subjects` / `topics` / `plan-tasks` / `deadlines` / `cards` / `sessions` / `slots` / `goals` / `signals` / `checks`）；正文与白板内容不在 `rows` 表 | verified | `overlay/shell/src/api/rules.ts:58-217`（`items` `:116`、`cards` `:165`、`plan-tasks` `:178`） |
| 已有更强保护：检查题一旦标记（`result` 置位）后续作答请求直接返回原结果；标注按 uuid 逐条 upsert，不整表替换；课时块保存有 `base_revision_id` 版本校验先例（409 Reload） | verified | `overlay/shell/src/api/proof/checks.ts:494-496`；`lessons/routes.ts:258-264,210-212` |
| 冲突提示 / 版本校验 / 行历史：行路径不存在（无版本前置条件、`If-Match`/ETag 分支、冲突 UI、行历史表） | verified | `rows.ts:209-231`、`handler.ts:539-565`；`git grep -n -iE "if-match|etag|base_version|precondition|version" origin/main -- apps/companion/overlay/shell/src/api/ apps/companion/overlay/app/companion/` 无行版本校验命中（仅白板 UI `version` 计数器、课时 `base_revision_id`） |
| 单用户真实使用中同字段并发的频率 | **unknown**（设计上无遥测；窗口 = 同步间隔 ≤60s 或设备离线） | 需 Operator 实际多设备使用观察；不影响本裁定 |
| 官方托管版登录后对同字段并发的行为 | **unknown**（无官方账号；官方 SPA 自身也是乐观写 + 轮询模型） | M5 走查（只读），不影响本裁定 |
| 严格冲突方案成本 | **inferred** | 波及全部行写路径 + outbox 重放交互 + 新增非官方提示交互（DEV-33 §2）；详见 §9.9 |

### 9.4 理由

1. **DEV-33 §8 原文目标已满足**。原文要求「多设备访问时不能出现数据分裂、重复、丢失或不同步」：文档内容零丢失（CRDT）；行数据不分叉、不重复；两设备最终收敛为同一行同一值；删除不被旧副本复活；不同字段并发互不覆盖（D-5）。
2. **剩余面是低价值、高可恢复的离散元数据**。同字段并发只发生在同一行同一标量字段（标题、置顶、归入课程、截止日期、任务完成、课时状态标记），需要同一个用户在同步窗口（≤60s 或离线）内从两台设备改同一字段——单人场景下这通常意味着「改了主意」，最后到达的意图就是他的意图；恢复 = 重做一次原操作，且期限保留变更记录、卡片按时间序、课时时长累加等既有保护兜底。
3. **「结果可见」成立**。胜出值落盘后，所有设备在下一次同步（focus / online / ≤60s）或刷新时显示同一最终值；持有被替代值的设备自动更新为胜出值。缺的只是「上次修改被替代」这条通知，不是状态不可见或设备不一致。
4. **严格方案代价不成比例**。版本前置条件 → 409 + 冲突提示/恢复 UI 是一个新同步协议：触及全部行写路径、离线 outbox 重放（单人离线重连恰恰最易触发冲突，届时弹窗最扰人）、每个官方写交互（置顶/移动/拖拽任务/删除+Undo）的失败分支；并在官方 UI 上新增非官方交互（DEV-33 §2 禁止改官方交互）；要真正恢复被覆盖值还需保留行历史。对单用户自托管实例，这是用一大块复杂度换一个几乎不会发生的场景。
5. **与既有裁定原则一致**。AC 措辞不得高于 DEV-33 原文（§0 原则 3）；本裁定把 AC 的「不静默覆盖」收窄回 DEV-33 §8 语义（不分叉/不重复/不丢/不失同步）。收窄涉及 P0 AC 措辞，单列 Operator 确认（§9.8）。

**这不是「没有策略」**：策略 =「文档 CRDT + 行字段字段级合并 + 同字段到达序后写胜 + 重新操作恢复」；§9.5 按对象给出可执行口径，§9.7 给出 @filter 可复现判据。

### 9.5 定义策略（可执行口径）

| 对象 / 数据 | 合并与冲突规则 | 结果可见 | 恢复路径 |
|---|---|---|---|
| 笔记正文、白板文档 | Yjs CRDT：服务端 `items.snapshot` + `item_updates` 追加日志；客户端 Yjs 合并（顺序无关、重复无害） | 两设备编辑全部保留并收敛 | 无需恢复；编辑器/白板自身 Undo 照常 |
| 行字段（笔记/白板/课程/主题/任务/期限/日程/目标/信号/检查的元数据）— **不同字段** | 字段级 PATCH 合并（`editFields`；服务端按字段覆盖） | 两处修改都在，所有设备同步后一致 | 无需恢复 |
| 行字段 — **同一行同一字段并发** | **到达顺序后写胜**（`updateRow` `{...row, ...fields}`）；无版本校验、无 409 | 所有设备在下次同步（focus / online / ≤60s）或刷新后显示胜出值；不产生副本/重复 | 重新执行一次原操作（重命名/置顶/移动/改期等）；期限 `TRACKED` 字段另有 `sources` 变更记录（含 `from`/`to`） |
| 任务完成状态（`plan-tasks.done_at`） | 行字段规则（同字段后写胜） | 同上；计划重建不改动已完成任务 | 重新勾选 / 取消勾选 |
| 课时进度 | `time_spent_seconds` 服务端累加；`state` 为显式标记（同字段后写胜） | 刷新/同步后一致 | 重新标记状态 |
| 卡片复习（`cards.fsrs` / `due_at`） | 按 `reviewed_at` 时间序：只有不早于 `last_review_at` 的复习才写入；`card_reviews` 按 id 幂等 | 较新的复习结果保留 | 重新复习一次 |
| 删除 vs 并发编辑 | 删除（tombstone）胜出；旧副本 `PATCH` → 404 → `POST` → 409 `This was deleted.` | 发起编辑的设备看到错误 toast 并回滚该行；同步后行消失 | 删除侧可用官方删除 Undo 或重新创建 |

### 9.6 修订后的 AC-DATA-03 措辞（已同步 AC 文档）

> 两台设备先后/并发编辑同一对象（如任务、笔记、白板、进度）：不出现分裂副本、重复记录或丢失。并发写按定义策略处理（口径见 R4）：文档正文与白板经 Yjs CRDT 合并（双方编辑都保留）；行字段按字段级合并（不同字段互不覆盖）；同一行同一字段并发按到达顺序后写胜——两设备在下次同步（focus / online / ≤60s）或刷新后显示同一最终值，被替代的单字段值由用户重新操作恢复（期限类人工修改保留变更记录；卡片复习只接受较新复习；删除拒绝旧副本重建）。不要求版本校验/409、冲突提示或行级历史 UI。

### 9.7 成功指标、守卫与 @filter 判定口径

单人自用产品，不用增长指标；成功 = 并发行为可复现、可验收。

| 类型 | 指标 | 基线 | 目标 | 采集/验证 |
|---|---|---|---|---|
| Success S1 | AC-DATA-03 判定 | 部分通过（D-5 残余） | 通过（备注「口径见 R4，Operator 已接受（2026-12-24，DEV-76）」） | @filter 按 §9.7 复核并更新 PR #30 矩阵 |
| Success S2 | 文档面并发编辑保留 | 已通过 | 零回归：两设备并发笔记/白板编辑双方都保留 | PR #30 `e2e-m3a` AC-DATA-03 段 + `m3a-acceptance.test.ts` Yjs 用例 |
| Success S3 | 行面不同字段并发 | D-5 已修复（PR #38） | 零回归：A 置顶 + B 旧行移动 → 两改都在 | `m3a-acceptance.test.ts` DATA-03 守卫；`e2e-m3a` 双设备行检查 |
| Guardrail G1 | 同字段并发可观察到的一致结果 | — | 100% 收敛：最终一行、最后一笔写入值、两设备一致，无重复/分裂 | §9.7 判据 3（新增 API/e2e 断言） |
| Guardrail G2 | 删除不被旧副本复活 | — | 100%：旧副本 `PATCH`/`POST` 收到 404→409 `This was deleted.` 并回滚 | §9.7 判据 4 |
| Guardrail G3 | 卡片时间序与课时时长累加 | 现有行为 | 旧复习不覆盖新复习；两设备学习时长相加 | 现有卡片/进度用例 + §9.7 判据 5–6 |
| Guardrail G4 | 新增外部请求 / 遥测 | 0 | 0 | 沿用 `e2e-m3a` 零出站断言 |

**Instrumentation plan（仅本地）**：不新增遥测；由 API/E2E 断言承担。无外部上报。

**@filter 通过条件**（全部满足）：

1. **文档面**：两设备并发编辑同一笔记/白板，双方编辑均保留、刷新后一致、无重复对象（PR #30 §2 AC-DATA-03 已证）。
2. **行面（不同字段）**：设备 A 置顶 + 设备 B 持旧行移动 → 最终 `{subject_id=课程, pinned=true}`（PR #38 修复；`m3a-acceptance.test.ts` DATA-03 守卫；`e2e-m3a` 双设备行检查已证）。
3. **行面（同字段）**：两设备先后对同一行同一字段写入不同值 → 服务端仅一行（无副本/重复），该字段等于最后到达写入值；两设备同步/刷新后显示同一值。
4. **删除 vs 旧副本编辑**：A 删除后 B 持旧行改标题 → B 收到 409 `This was deleted.` 并回滚 + toast；最终行保持删除（tombstone，不复活）。
5. **卡片时间序**：乱序/重放较旧 `reviewed_at` 不覆盖较新复习（`card_reviews` 幂等）。
6. **课时学习时长**：两设备各自计时 → 服务端 `time_spent_seconds` 为两者之和。

**若 PR #30 尚未覆盖第 3–6 条**：建议 @filter 在 `m3a-acceptance.test.ts`（API 级，确定性最强）各补 1 条断言——用现有 `start()`/`api()` 直接对同一字段做两次 `PATCH`（第 3 条）、`DELETE` 后 `PATCH`/`POST`（第 4 条）。仅测试，不阻塞本口径。

**不要求**：版本校验/409 冲突协议（删除场景的 409 除外）、冲突提示/合并 UI、行历史/版本时间线、同一时刻并发结果的确定性胜者（只要求必然收敛到「最后到达者」且无副本）。

**Operator 已接受（2026-12-24，DEV-76）**：@filter 按 R4 把 AC-DATA-03 由「部分通过（D-5 残余）」改为「通过」，备注「口径见 R4，Operator 已接受（2026-12-24，DEV-76）」，并在 PR #30 §8.4 保留残余事实、指向本 §9。**下一位**：@filter 更新 PR #30 报告矩阵；无实现工单（仅当 Operator 改判时按 §9.9 路由 @valve / @palette）。

### 9.8 需 Operator 拍板（已列入 §6 #5）

**Operator 回复「接受」（2026-12-24，DEV-76，评论 `01a2a881`）**：R4 生效；AC-DATA-03 按 §9.7 判「通过」，备注「R4 口径，Operator 已接受（2026-12-24，DEV-76）」。

| # | 事项 | 裁定建议 | 若不接受（改判） |
|---|---|---|---|
| 5 | **AC-DATA-03 同字段并发**：是否接受「文档 CRDT + 行字段字段级合并 + 同字段到达序后写胜（重新操作恢复）」为定义策略，并据此修订 AC 措辞（去掉字面「不静默覆盖」对同字段行元数据的要求） | **接受 R4**。DEV-33 §8 原文只要求不分叉/不重复/不丢/不失同步；同字段并发是低价值离散元数据，恢复 = 重做一次；严格协议引入非官方交互与全写路径复杂度 | 按 §9.9 路由 @valve + @palette 另立实现项；AC-DATA-03 保持「部分通过」直到实现并复验 |

### 9.9 备选最小规格（仅当 Operator 改判「严格冲突可见、可恢复」；不在本期范围）

目标：同字段并发时**不静默覆盖**——用户能看到冲突并在「保留我的值 / 采用另一台值」间选择；不同字段并发仍自动合并（不得回归 D-5）。

**服务端（@valve）**

- 为行写增加版本前提条件：`PATCH /companion/{collection}/{id}` 接受可选 `base_version`（可用 `rows.updated_ms` 暴露的整数版本，或新增 `rev` 列；`updated_at` 是秒级 `wireTime`，同秒并发不可判）。
- 只在「请求要改的字段自重载基线后被其他设备改过」时返回 `409` + 冲突载荷（`{ field, base_value, current_value }[]`）——按字段比较而非整行版本不符就拒绝，否则普通的不同字段并发会被误报为冲突；未冲突字段照常写入。
- 幂等：同一写请求的重试不报冲突；删除行仍按 409 `This was deleted.`。

**客户端提示形态（@palette）**

- 冲突时**保留本地输入不丢弃**、不强行覆盖；在对象所在页面用官方 `useToast`（或行内提示条）提示，例如：「另一台设备刚把这条笔记的标题改成了「…」。你这次的修改没有保存。」两个动作：**「改用我的版本」**（以刚取得的当前版本为基线重发本次字段修改）与**「保留另一台设备的值」**（放弃本次输入）。非阻塞，不阻断其它字段与其它操作；文案补齐 7 个 locale，组件/令牌复用官方（视觉由 @doop 确认，不引入新设计语言）。
- 离线 outbox 重放遇冲突：重连后按行汇总一条提示、逐条选择（最多一屏），不逐条弹窗轰炸。

**恢复路径**

- 待提交的本地值与服务端当前值同时保留在冲突提示里：选「改用我的版本」即写回并恢复；选「保留另一台设备的值」则放弃本地值。被覆盖的历史值不另做时间线（v2 candidate）。

**非目标**：字段级三方合并、行版本时间线、CRDT 化行、多用户实时协作。
**成本（inferred）**：@valve 契约/存储/测试 + @palette store/repo 409 路径/outbox 交互/toast/7 locale/e2e；中–大改动，波及全部行写路径与官方写交互，风险落在 M3 门槛期。

### 9.10 Non-goals 与 v2 candidates

1. **v2 candidate — 被替代提示（本期不做）**：若 Operator 真实多设备使用中觉得「标题/状态被另一台设备改回去」意外，最小增强是 overlay 客户端在同步合并时，对本设备近 N 分钟内改过、且被远端值替换的字段弹一条官方 toast「已更新为另一台设备的修改」（无按钮、无合并）。是否提出只看真实使用证据，不预先造。
2. **冲突合并 UI / 版本前置条件 409 / 行历史**：不做（仅 §9.9 备选，需 Operator 改判）。
3. **多用户实时协作冲突**：不做（DEV-33 单用户边界）。
4. **修改官方页面/交互以适配冲突提示**：不做（DEV-33 §2）。
5. **遥测**：不新增（本裁定靠本地 API/E2E 验证）。

### 9.11 Kill criteria

- 若任何证据显示**文档正文或白板**在两设备并发编辑后丢失内容、出现**分裂副本 / 重复记录**，或**删除被旧副本复活**：本裁定对该情形作废，立即由 @trigger 路由 @valve / @palette 定位修复；修复前 AC-DATA-03 不得判通过。
- 若 @filter 按 §9.7 第 3–6 条复现出与 §9.5 口径不符的行为（两设备最终值不一致、出现重复行、旧复习覆盖新复习、课时时长丢失）：本裁定不成立，按缺陷流程另立子项。
- 若 Operator 不接受 R4：按 §9.9 另立实现项，AC-DATA-03 保持「部分通过」直到实现并复验。

### 9.12 交付与下一步（DEV-76）

- 本裁定同步进 3 处：`docs/product/m3a-ac-rulings.md` 本节（R4）；[`bilimind-self-hosted-web-acceptance-criteria.md`](./bilimind-self-hosted-web-acceptance-criteria.md)（AC-DATA-03 措辞 + M3-A 追加裁定表）；`docs/architecture/self-hosted-web.md:137`（§4-6「多设备同源」并发写表述）。
- **@filter**：按 §9.7 复核并更新 PR #30 报告矩阵（AC-DATA-03 → 通过，备注 R4 / Operator 已接受（2026-12-24，DEV-76））；建议补齐 §9.7 第 3–6 条断言（仅测试）。
- **@trigger**：将 §6 #5 / §9.8 交 Operator 确认；接受则收口，改判则按 §9.9 路由 @valve + @palette。
- **@index**（可选）：本策略属跨设备写入语义的架构约定，评估是否并入 ADR-001 或另立 ADR。
