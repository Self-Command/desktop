# BiliMind 自托管 Web — 验收标准（Definition of Done）

- **Status:** Draft（与 PRD 同步评审）
- **Owner:** @wire
- **Date:** 2026-12-23（修订 2026-12-24：M3-A 验收口径裁定，DEV-68；AC-DATA-03 并发口径，DEV-76；2026-12-25：M4-A D-6 HTML 上传口径，R5，DEV-96；M4-B 页面 PDF 与自托管头像口径，R6，DEV-107；M4-A AC-SRC-10 自动同步口径，R8，DEV-137，Operator 已批准（2026-12-25，DEV-86）；同步 R3b / R4 的 Operator 确认记录（2026-12-24 确认，DEV-70 / DEV-76）；R3a / R6b / R7 确认（2026-12-25，Operator 授权 @trigger 代裁，来源 `01a2ad39`），见下）
- **Issue:** DEV-35 · 父 issue DEV-33 · 架构与差距矩阵 DEV-34 · 切片对齐 DEV-37（RFC-0001 Q6）· M3-A 口径裁定 DEV-68 · AC-DATA-03 口径裁定 DEV-76 · M4-A D-6 口径裁定 DEV-96 · M4-B 口径裁定 DEV-107 · M4-A AC-SRC-10 口径裁定 DEV-137 · R8 批准记录 DEV-140 · R3b 确认记录 DEV-70 · R4 确认记录 DEV-76 · R3a / R6b / R7 确认记录 `01a2ad39`（@trigger 代裁）
- **配套 PRD:** [`bilimind-self-hosted-web-prd.md`](./bilimind-self-hosted-web-prd.md)

## 使用方式

- **验收基准：** 交接当日（2026-12-23）可访问的 bilimind.com 官方托管 Web UI；登录后实现参考为 `apps/companion/exported/`（官方单向导出的 hosted SPA 与组件/i18n）。基准冲突与未知项处理见 PRD §7。
- **每条 AC 的格式：** 操作/输入 → 预期结果。验收时在结果列记录 `通过 / 失败 / unknown` 并附证据（截图、录屏、测试用例链接、抓包、日志、文件）。
- **优先级：**
  - **P0** — 不依赖外部账号即可验证，所属切片必须通过。
  - **P1** — 验证需要 Operator 本人第三方账号/授权，或需要官方登录后走查；必须有真实验证证据，或在发布记录中写明 `unknown` 与获取方式。**不得**用"未验证"冒充通过，不得伪造。
- **基准路径约定：** 本文中 `exported/...`、`overlay/...` 路径相对于 `apps/companion/`；`packages/...` 相对于仓库根。
- **切片：** M1 基座 · M2 核心学习闭环 · M3 知识与练习 · M4 搜索/集成/导出/设置 · M5 托管独有与 parity 收口（定义见 PRD §8；Q6 口径见下）。
- **验证方式缩写：** 走查 = 人工对照官方基准逐项操作与截图；E2E = 自动化端到端用例；抓包 = 浏览器/服务端网络记录；往返 = 写入后刷新/重登/重启/升级/备份恢复并比对；代码对照 = 与 `exported/` 路由、组件、文案清单逐项比对；实网 = 使用 Operator 本人外部账号真实调用。
- **横切规则：** 除标注外，每条涉及数据的 AC 都必须在桌面与手机浏览器各验证一次；每条涉及 AI 的 AC 都必须使用 Operator 配置的模型服务，且不得要求 BiliMind 官方账号、额度或订阅。

## 切片口径裁定（RFC-0001 Q6 · DEV-37 · 2026-12-23）

三处 Phase ↔ 里程碑差异的最终口径（完整理由与架构同步项见 PRD §8.1）：

1. **自配 AI 与用量/费用**：M1 使用现有设置 `AI key` 节（OpenRouter / DeepSeek preset 凭据）与 `Spending` 节（真实账本费用 + 单课程/单日上限）——AC-SET-03/04 的 M1 收窄口径，AC-AI-17/19 同步。自定义 OpenAI 兼容 provider/模型选择 → AC-SET-11（M4）；托管式 Usage 页（`/companion/usage` 真实数据）→ AC-SET-12（M4）。
2. **文件夹建课**：AC-CRT-04 从 M2 移到 M4（Phase 1 folder zip 上传 / 决策 4）；多份单文件资料建课仍属 M2（AC-CRT-03）。
3. **全部内容块**：AC-CRT-06 留在 M2，仅覆盖不依赖外部语音/图像/研究服务的 19 类块；其余 8 类（audio/speaking/dialogue/illustration/annotated_media/video/resource/exam）→ AC-CRT-13（M5，Phase 2，依赖 RFC Q3）。

## 验收口径裁定（M3-A · DEV-68 · 2026-12-24）

M3-A 验收（PR #30 `docs/qa/m3a-acceptance-report.md` §2、§3 D-3、§4 O-1 / O-3）暴露涉及 6 条 AC 的「AC 措辞 / 官方 Web UI 差异」（5 项裁定 R1、R2、R3a–R3c）。完整证据、理由、白板增量工具最小规格与 @filter 复核清单见 [`m3a-ac-rulings.md`](./m3a-ac-rulings.md)。裁定原则：① 以 `exported/` 官方 Web UI 的实际能力为判定基准（PRD §7）；② DEV-33 原文明确要求且仓库缺失的能力（§5.6 荧光笔、直线）按 §2 补齐为增量工具，不修改、不删减、不替换官方既有入口与交互；③ AC 措辞不得高于 DEV-33 原文。

| 编号 | 项 | AC | 裁定 | 判定口径（@filter 复核） | 状态 |
|---|---|---|---|---|---|
| R1 | D-3 | AC-BRD-01 | **补齐**（增量工具，P1） | 新增 `[data-tool=highlighter]`（半透明宽笔迹）与 `[data-tool=line]`（无箭头 connector）；官方既有 11 个 `[data-tool]` 不变；可撤销/擦除/持久化/导出。规格与 12 条验收判据见 `m3a-ac-rulings.md` §7 | 待 @palette 实现后复验 |
| R2 | O-1 | AC-NOTE-06 | **收窄 AC 措辞** | 经官方入口真实调模型，结果可保存为独立对象、可编辑、可再次生成；不要求原地改写或编辑器内 Undo | 现有证据满足，可即时转通过 |
| R3a | O-3 归档 | AC-NOTE-01 | **收窄 AC 措辞**（Operator 已确认，2026-12-25，@trigger 代裁，来源 `01a2ad39`） | 不要求独立「归档」状态；移动/归入课程/My notes/置顶/嵌套/删除+Undo 即满足 | 现有证据满足；AC-NOTE-01 按 R3a 判「通过」（Operator 已确认，2026-12-25，`01a2ad39`） |
| R3b | O-3 导入 | AC-NOTE-09 / AC-NOTE-11 | **收窄 AC 措辞**（Operator 已确认，2026-12-24，DEV-70；HTML 句由 R5 修订） | 导入 = 附件项上传 + 「From Notion」入口；不要求文档→可编辑页面转换；SVG 与仅含脚本/无可读正文的内容 422 拒绝属合规；HTML 经 items 上传以纯文本提取保存（见 R5），内联附件节点 HTML 仍 422 | D-1 / D-2 已修复并复验；AC-NOTE-09 按 R3b 判「通过」（Operator 已确认，2026-12-24，DEV-70） |
| R3c | O-3 课程页 | AC-CRS-03 | **确认口径** | 固定 home tab + 文档 tab；home 视图 Path / Grades / Notes / Materials / Practice；不要求独立水平标签条 | 现有证据满足，可即时转通过 |

## AC-DATA-03 并发口径裁定（M3-A · DEV-76 · 2026-12-24）

DEV-67（PR #38）修复 D-5 后，AC-DATA-03 仅余「同一行同一字段并发后写胜、无版本校验/冲突提示」一项口径待定。裁定 R4：接受「文档 Yjs CRDT 合并 + 行字段字段级合并 + 同字段并发到达序后写胜（重新操作恢复）」为 AC-DATA-03 的「明确定义策略」，不新增版本校验/409/冲突提示 UI。完整证据、理由、可执行口径与「若 Operator 改判」的备选最小规格见 [`m3a-ac-rulings.md`](./m3a-ac-rulings.md) §9；§4-6 架构表述同步更新于 `docs/architecture/self-hosted-web.md:137`。

| 编号 | 项 | AC | 裁定 | 判定口径（@filter 复核） | 状态 |
|---|---|---|---|---|---|
| R4 | D-5 残余 / §8.4 | AC-DATA-03 | **确认口径**（定义策略；Operator 已接受，2026-12-24，DEV-76） | 文档正文/白板经 Yjs CRDT 合并（双方编辑都保留）；行字段按字段级合并（不同字段互不覆盖）；同一行同一字段并发按到达顺序后写胜——两设备在下次同步或刷新后显示同一最终值，被替代字段经重新操作恢复（期限保留变更记录；卡片只接受较新复习；删除拒绝旧副本重建）。不要求版本校验/409/冲突提示/行历史 UI。判据见 `m3a-ac-rulings.md` §9.7 | PR #38 修复并复验；AC-DATA-03 按 R4 口径判「通过」（Operator 已接受，2026-12-24，DEV-76） |

**Operator 确认记录**：R3b —— 2026-12-24，DEV-70 线程，Operator 回复「授权 1 2 3你替我操作」（评论 `01a2a853`，2026-12-24T13:52:28Z；@trigger 于 2026-12-24T14:22Z 记录生效），确认 AC-NOTE-09 按 R3b 口径记「通过」；R4 —— 2026-12-24，DEV-76 线程，Operator 回复「接受」（评论 `01a2a881`，2026-12-24T14:43:05Z）；R3a / R6b / R7 —— 2026-12-25，Operator 授权 @trigger 代裁（评论 `01a2ad39`，2026-12-25T12:42:55Z「批准你给我裁决」；裁定 `01a2ad3b`，2026-12-25T12:44:27Z），三项全部确认。

## M4-A D-6 HTML 上传口径裁定（DEV-96 · R5 · 2026-12-25）

M4-A 首轮验收（DEV-86，PR #66 `docs/qa/m4a-acceptance-report.md` §3 D-6）发现冲突：DEV-33 §9 与 `AC-SRC-04` 把 HTML 列为必需资料类型，而官方 `exported/` 上传守卫 `sniff()`（`overlay/shell/src/api/files.ts:18-41`）按字节嗅探拒绝可携带脚本的 SVG/HTML，返回 422；M3-A R3b 已把 §5.9 HTML 清单的裁定留到 `AC-SRC-04`（「HTML 上传放开需安全评估另立 RFC，默认不放开」，`m3a-ac-rulings.md` §4.2）。裁定 R5：**HTML 以服务端纯文本提取方式接受，原始 HTML 字节永不落盘、永不通过应用源提供、永不渲染；SVG 维持 422。**

裁定原则同 M3-A：① 以 `exported/` 官方能力为判定基准（PRD §7）；② DEV-33 原文明确要求且仓库缺失的能力按 §2 补齐为安全增量。R5 同时满足两条：补齐 DEV-33 §9 明确列出的 HTML 资料类型，并保持官方 `sniff()` 的安全不变量（同源不承载脚本型文件）。

| 编号 | 项 | AC | 裁定 | 判定口径（@filter 复核） | 状态 |
|---|---|---|---|---|---|
| R5 | D-6 | AC-SRC-04（并同步 AC-NOTE-09 / AC-NOTE-11 的 HTML 句） | **补齐**（安全增量：HTML → 纯文本资料；Operator 已批准，2026-12-25，DEV-96） | 见 R5.1–R5.5 | 待 @valve 实现、@filter 复验 |

**Operator 批准**：2026-12-25（DEV-96 线程）。R5 生效；R3b 其余口径已于 2026-12-24 经 DEV-70 由 Operator 确认（见上表）。

### R5.1 用户结果

- 上传 `.html` / `.htm`，或字节为 HTML 文档的文本文件（不论扩展名，如 `.txt` 内含 `<!doctype html>`），到 `POST /api/companion/items/upload`（资料、Notes 文件项、对话附件共用）→ **201**，生成普通文件项：`title` 保留原文件名（来源可追溯），`meta.mime = 'text/plain'`，落盘 `.txt`，内容为提取的可见正文（`meta` 可记 `source_mime` / `extracted` 便于追溯）。该资料与 `.txt` 资料同权：可在资料/笔记中下载，被课程提案（`POST /api/companion/courses/propose`）与对话读材料读取。
- 失败路径：SVG、`<script>` 开头的内容、仅含脚本/无可读正文的页面、无法解码的字节 → **422** + 明确原因，不产生条目（托盘/列表显示原因，与现行为一致）。

### R5.2 安全不变量与提取范围

- 应用源**不存储、不提供、不渲染**原始 HTML 字节；不提供 HTML 同源预览 / 内嵌 iframe / 脚本执行；`/api/companion-files/:id` 对该资料只回 `text/plain` 提取正文。
- 提取取 `<body>` 可见正文；`<title>` 有内容时作为首行。丢弃 `<script>`、`<style>`、`<noscript>`、`<template>`、`<svg>`、`<iframe>`、`<object>`、`<embed>` 及注释；去掉全部标签、解码常见实体、块级元素保留换行。输出不含任何 HTML 标签、脚本/样式内容或事件属性。不提取 CSS、图片、媒体。
- 编码：UTF-8（含 BOM）与 `<meta charset>` 声明的编码（如 GBK）须正确解码；无法解码或提取结果为空 → 422 + 明确原因，不写入乱码、不产生空条目、不静默截断（超出可接受上限须明确报错）。
- 上限：复用现有 50 MB 上传上限（`MAX_UPLOAD_BYTES`，`files.ts:7`）。
- `/api/nodes/:id/attachments`（笔记内联附件节点）**不变**：HTML/SVG 维持 422（R3b 的内联附件口径；`apps/companion/test/lessons.test.ts:417` 的 SVG 守卫不变）。

### R5.3 非目标

- 不渲染 HTML、不执行脚本、不开放 SVG；不把 HTML 转为可编辑页面/富文本节点（R3b 的转换口径不变）；不提取 HTML 内嵌媒体；不新增 `.mhtml`/`.webarchive` 等格式。

### R5.4 成功指标与守卫

- **成功指标**：`AC-SRC-04` 类型矩阵（10 类官方类型，含 HTML 提取路径）上传/下载/可读通过，解析在消费点取证（见 R5.5）。
- **守卫**（自动化断言）：① HTML 上传返回 201 且 `meta.mime = 'text/plain'`；② 落盘字节与响应正文不含原始 HTML 标签/`<script>`/`<style>`；③ SVG、仅脚本、无可读正文仍 422；④ 下载得到 `text/plain`。任一守卫不能满足时，**回退选项 2**（保持 422 + 在 AC 中把 HTML 收窄为不支持），不得以开放 HTML 存储/预览替代。

### R5.5 AC-SRC-04 通过标准（@filter 复核）

- **上传**：逐类上传 PDF / Word(.docx) / PowerPoint(.pptx) / Excel(.xlsx) / 纯文本(.txt) / Markdown(.md) / HTML(.html，经 R5 提取) / 图片 / 音频 / 视频 → 均 201 并产生条目；不支持格式（`.exe`、SVG、仅脚本/无可读正文 HTML 等）→ 422 + 明确拒绝原因，不产生条目。
- **解析**：不要求上传响应返回解析结果；在材料消费点取证——文本类（txt/md/csv 与 R5 提取后的 HTML 正文）内容可被课程提案/对话读材料读取；PDF/Word/PowerPoint/Excel 经引擎 ingest / 读材料路径读取（`apps/web/test/m2a-acceptance.test.ts` 的 propose 读文本路径为证）；图片/音频/视频按官方能力仅作为媒体资料保存，由对应能力读取（纯文本模型须给出明确拒绝原因与替代建议，见 AC-CRT-03）。
- **预览/下载**：图片/音频/视频/PDF 以原字节 inline 取回；文档与文本类以 `attachment` 下载且字节一致；HTML 提取件为 `text/plain` 下载且正文可读。
- **往返**：刷新/重启后条目与文件仍在（DEV-33 §8）。

## 验收口径裁定（M4-B · DEV-107 · R6 · 2026-12-25）

M4-B 验收（PR #69 `docs/qa/m4b-acceptance-report.md` §5 O-4、§3 D-M4B-8）暴露两条 AC 口径未定：① 页面 PDF 导出（`AC-EXP-01`）在 Web 构建经 `window.print()` 打开浏览器打印对话框，不产出应用内 PDF 文件；② 自托管头像（`AC-SET-01` / DEV-33 §5.11）无上传端点，设计基线（DEV-88 §5.2）显示姓名首字母 + 诚实说明，且 `PATCH /api/auth/profile {avatar_url}` 当前 200 但被静默忽略。

裁定 R6：**① 页面 PDF 以官方 Web 行为为准（浏览器打印对话框「另存为 PDF」），不要求 Web 端页面生成应用内 PDF 文件；② 自托管头像 = 姓名首字母 + 诚实说明（不传头像图片），`avatar_url` 非空值明确 422 拒绝。** 依据：DEV-33 §5.10 要求「导出…等官方已有格式」、§5.5 分列「打印和 PDF 输出」；官方导出实现 `exported/app/companion/platform/web.ts:145` 明示 Web 无 `printToPdf`（由浏览器打印对话框「Save as PDF」完成），`exported/app/components/page/Workspace.vue:411-413` 在 Web 显示「Print or save as PDF」；官方 `exported/` 的账户头像只渲染姓名首字母（`AccountMenu.vue:74-79,158-165`），`avatar_url` 在导出的 UI 中无任何读取或写入（仅 `useAuth.ts:38`、`types/api.ts:217` 类型定义）。裁定原则同 M3-A：① 以 `exported/` 官方 Web UI 的实际能力为判定基准（PRD §7）；② AC 措辞不得高于 DEV-33 原文；③ 不新增非官方 UI（DEV-33 §2）；收窄涉及 DEV-33 原文列项（§5.11「头像」）时单列 Operator 确认。

| 编号 | 项 | AC | 裁定 | 判定口径（@filter 复核） | 状态 |
|---|---|---|---|---|---|
| R6a | O-4 | AC-EXP-01 | **确认口径**（页面 PDF = 官方 Web 打印对话框；不要求应用内 PDF 文件） | 见 R6.1 | 现有证据满足：页面 PDF 面按 R6.1 判「通过」；AC-EXP-01 余项随 D-M4B-7（DEV-104/105/106）复验后收敛 |
| R6b | D-M4B-8 头像 | AC-SET-01 | **收窄 AC 措辞**（头像 = 首字母 + 诚实说明；不上传头像图片；Operator 已确认，2026-12-25，@trigger 代裁，来源 `01a2ad39`） | 见 R6.2 | DEV-93 补齐显示名控件后按 R6.2 复验；AC-SET-01 按 R6b 判「通过」（Operator 已确认，2026-12-25，`01a2ad39`） |
| R6c | D-M4B-8 `avatar_url` | AC-SET-01 / AC-DATA-08 | **明确拒绝**（非空 `avatar_url` → 422；`null` 无操作） | 见 R6.3 | 待 @valve 服务端实现（@trigger 路由）后复验 |

### R6.1 页面 PDF 口径（AC-EXP-01，@filter 复核）

**裁定：** Web 页面的「PDF」= 官方 Web 行为：页面菜单项 **`Print or save as PDF`** → 打开浏览器打印对话框（调用 `window.print()`），用户经「另存为 PDF / Print to PDF」得到 PDF 文件。**不要求** Web 端页面生成应用内 PDF 文件（不新增客户端 PDF 生成器、不改官方 `use-export.ts` / `Workspace.vue`）。白板的「Download as PDF」保持应用内真实 PDF 文件（`boardToPdf`，`%PDF-` 文件）；两者均为 AC-EXP-01「PDF」的合规形态。

**依据（verified）：**
- `exported/app/companion/platform/web.ts:145`：`// exports: no printToPdf here; the page opens the print dialog, whose "Save as PDF" does it`；`platform/types.ts:159-162`：`printToPdf?()` 仅桌面有，「Absent elsewhere, where the browser's own print dialog ("Save as PDF") does it」。
- `exported/app/companion/export/use-export.ts:77-110`：`savesPdf = Boolean(platform.printToPdf)`；`pagePdf()` 无 `printToPdf` 时调用 `window.print()`。
- `exported/app/components/page/Workspace.vue:411-413,438-463`（overlay 同名文件 `overlay/app/components/page/Workspace.vue:413-415,440-465` 一致）：Web 菜单文案为 `Print or save as PDF`；`beforeprint` 把当前页面克隆到 `.pg-printroot`，`page.css:2373-2404` 的 `@media print` 仅打印页面正文并隐藏应用外壳与代码运行、批注按钮等交互控件；textarea/input 的当前值一并带入，`afterprint` 移除克隆。桌面端 `Save as PDF`（Electron `printToPdf`）不变。
- DEV-33 §5.10 原文列「导出 Word、PDF、Markdown、离线课程页面、闪卡文件和日历文件等**官方已有格式**」；§5.5 原文列「文档导入、导出、打印和 PDF 输出」。官方 Web UI 的页面 PDF 即浏览器打印对话框，故本裁定不低于原文、不新增官方不存在的交互。

**@filter 通过条件（AC-EXP-01 的 PDF 面）：**
1. 桌面 1440×900 / 平板 768×1024 / 手机 390×844 打开任一笔记页（及课程内页面 tab）→「…」菜单含 `Print or save as PDF`；点击后 `window.print()` 被调用、打开浏览器打印对话框；不触发应用内下载、不出现错误 toast。
2. 浏览器打印预览（或「另存为 PDF」产出的 PDF）只含该页面正文（标题、段落、列表、代码等与页面一致；应用侧栏/顶栏/工具条不出现）；含 textarea 的页面打印时 textarea 当前文字保留；取消打印后页面回到原状态（无 `.pg-printroot` 残留）。
3. 白板菜单 `Download as PDF` 下载的应用内 PDF 文件可打开、内容与画板一致（已有证据）。
4. 桌面端 `Save as PDF`（应用内 PDF）不回归（桌面 e2e）。

**不要求 / 不得记为缺陷：** Web 端页面不提供应用内 PDF 下载；不要求新增「页面打印为 PDF 文件」按钮或服务端 PDF 渲染端点。
**非目标：** 不改页面打印排版，不新增导出格式；离线单文件课程页（AC-EXP-03）与 `.ics` 导出仍归 DEV-104 / DEV-105 / DEV-106，不属本裁定。

### R6.2 自托管头像口径（AC-SET-01，Operator 已确认，2026-12-25，@trigger 代裁，来源 `01a2ad39`）

**裁定：** 自托管单用户实例的「头像」= **姓名首字母 + 诚实说明**：账户菜单 / 页头 / Team 等头像位显示当前账户姓名的首字母（官方 `exported/app/components/shell/AccountMenu.vue:74-79,158-165` 的 `initials` 做法），Account → Profile 顶部显示首字母头像并给出 `selfhosted.m4.account.avatarNote` = "Avatar pictures aren't supported on this self-hosted instance; your initials are shown."（DEV-88 基线 §5.2 / §12.4）。**不上传、不渲染头像图片**，不新增非官方头像上传入口（DEV-33 §2）。显示名（姓名）控件由 DEV-93 Account Profile 按 DEV-88 §5.2 补齐，属 AC-SET-01 的「姓名」部分。

**依据：**
- DEV-33 §5.11 原文列「个人资料、头像、名称、语言、时区和偏好设置」；§2 要求「不能修改、删减、隐藏或替换官方 Web UI 的页面、入口、流程和交互」。
- 官方 `exported/` 参考实现的头像只渲染姓名首字母：`AccountMenu.vue:74-79` 由 `name`/`email` 计算 `initials`，`:158-165` 的按钮只渲染 `{{ initials }}`；全 `exported/app` 对 `avatar_url` 无任何读取、渲染或写入（`ProfilePayload` 仅 `name`/`email`/`locale`/`preferences`，`useAuth.ts:134-141`）；`exported/` 无头像上传组件或路由。
- 官方托管站点登录后是否有头像上传：**unknown**（无 Operator 官方账号，PRD §7；官方托管设置页组件不在 `exported/`，DEV-88 §1.4）。在无实站证据时以 `exported/` 可读实现为准（PRD §7 ②），不臆造官方上传交互。
- 单用户实例中头像不承担身份区分，官方 UI 的头像位本身以首字母兜底；新增上传端点需图片校验、存储、鉴权、备份、删除全部数据、UI 与多语言，成本与单用户收益不成比例。
- `avatar_url` 保留在 `GET /api/auth/me` 的响应形状中（值恒为 `null`），与 `AuthUser` 类型兼容。

**@filter 通过条件（AC-SET-01 的头像与姓名面）：**
- DEV-93 落地后：Account → Profile 显示首字母头像 + `avatarNote` 诚实说明；显示名输入可保存（`PATCH /api/auth/profile { name }`）、刷新/重登/重启后保留；不出现头像上传按钮、文件选择器或死按钮（AC-UI-07）。
- 语言、时区、日期格式、偏好按现行证据保持通过。
- 不要求头像图片上传、裁剪或渲染；不得把「无头像上传」记为缺陷。
- **Operator 已确认（2026-12-25，Operator 授权 @trigger 代裁，来源 `01a2ad39`）**：DEV-93 落地后按上述口径将 AC-SET-01 记为「通过」，备注「头像口径见 R6b，Operator 已确认（2026-12-25，`01a2ad39`）」。

**若 Operator 改判「头像要真实图片」（备选最小规格，另立实现项，不在本轮范围）：**
- 形态：**本地上传的单张头像图片**（不采用外部 URL：会引入第三方出站请求并绕过自托管数据边界；也不采用「接受并存储 URL 但不显示」）。
- 服务端（@valve）：上传端点（multipart 单图，复用上传安全 `sniff()` 仅收 PNG/JPEG/WebP、≤2 MB、服务端解码校验并缩放居中为方形小图）→ 落已有文件存储；删除恢复首字母；`user.avatar_url` 指向本实例需鉴权的文件路径（不返回外网 URL）；`PATCH /api/auth/profile { avatar_url }` 仅接受 `null`（清除）；纳入完整备份与删除全部数据（AC-EXP-05 / AC-DATA-10）；`/api/auth/me` 返回该值。
- 客户端（@palette）：按 @doop 更新的 DEV-88 §5.2 设计，在 Account → Profile 增加「上传头像 / 移除」；`AccountMenu` / `Masthead` / Team 在 `avatar_url` 存在时渲染图片（加载失败回退首字母），无头像时保持首字母，`avatarNote` 改为「未设置头像时显示首字母」。
- 守卫：图片类型/大小/畸形图片 422；头像文件经鉴权访问；删除全部数据后文件无残留；0 外网请求。

### R6.3 `avatar_url` 静默忽略的改正（AC-SET-01 / AC-DATA-08，无待确认）

**裁定：明确拒绝**（不采用「接受并存储」）。`PATCH /api/auth/profile` 收到**非空 `avatar_url`** 时返回 **422**，不改变任何已保存字段（整请求原子拒绝），响应沿用现有错误形状（`handler.ts:633` 的 `{ message, errors }`），例如：

```json
{
  "message": "Avatar pictures aren't supported on this self-hosted instance; your initials are shown.",
  "errors": { "avatar_url": ["Avatar pictures aren't supported on this self-hosted instance."] }
}
```

- `avatar_url: null`（或未携带该键）：视为无操作，按现行逻辑处理同请求的 `name` / `locale` / `preferences` 并返回 200（不报错）。
- `GET /api/auth/me` 的 `user.avatar_url` 保持 `null`；不得写入、不得回显所提交的 URL。
- 理由：当前 200 + 静默忽略是「虚假成功」（违反 AC-DATA-08「不返回虚假成功」与 AC-UI-07 无假控件的精神），调用方无法知道头像没有保存；「接受并存储 URL」既不渲染（无效果）又会引入外部图片出站与存储型输入风险，不采用。
- **实现归属**：服务端单点改动，`overlay/shell/src/api/handler.ts` 的 `updateProfile`（`:93-121`）与 `PATCH /auth/profile` 分发（`:423`）；由 @trigger 路由 @valve。仅 `avatar_url` 的显式拒绝在本裁定范围；该端点对其它未支持字段的现状不在本单变更面。
- **@filter 复验**：`PATCH /api/auth/profile { avatar_url: 'https://example.invalid/ada.png' }` → 422，`user.avatar_url` 仍为 `null`，同请求内的 `name` 变更不生效；`{ avatar_url: null, name: 'Ada Lovelace' }` → 200 且 `name` 生效；`GET /api/auth/me` 不含该 URL。PR #69 `m4b-acceptance.test.ts:513-518` 的 `it.fails`「accepts an avatar URL on the profile」按 R6.3 改写为断言 422 + 明确 message（守卫转正）；`e2e-m4b.mjs:597-601` 的 AC-SET-01 XFAIL 改为断言显示名控件 + 首字母头像 + `avatarNote`（不再要求头像上传控件）。

### R6.4 影响、非目标与留档

- **需改动代码**：仅 `avatar_url` 422 拒绝（@valve 小改动）；页面 PDF 无代码改动；头像 UI 由 DEV-93 按 DEV-88 §5.2 实现；AC-EXP-01 / AC-SET-01 判定与 PR #69 守卫更新由 @filter 复验时完成。不涉及 `exported/` 改动。
- **Operator 已确认（2026-12-25，Operator 授权 @trigger 代裁，来源 `01a2ad39`）**：R6b（将 DEV-33 §5.11「头像」收窄为「首字母 + 诚实说明」）收口；若改判则按 R6.2 备选规格另立实现项（@valve + @palette，@doop 更新基线）。R6a、R6c 无需 Operator 确认。
- **非目标**：Web 端应用内页面 PDF 生成；外部头像 URL 存储；头像裁剪/多图/账号头像同步；其它 profile 字段校验；离线课程页与 `.ics`（DEV-104/105/106）。
- **可逆性**：两向门。页面 PDF 若后续要应用内文件，改动面在 `overlay` 导出路径（不触碰官方）；头像若改判，按 R6.2 备选规格增量落地，首字母与 `avatarNote` 作为无头像回退保留。
- **编号说明**：主分支已合入 R1–R5（DEV-96）与 R7（DEV-97）；本裁定取 R6，编号唯一。

## M4-A O-1 搜索入口口径裁定（DEV-97 · R7 · 2026-12-25）

M4-A 首轮验收（PR #66 `docs/qa/m4a-acceptance-report.md` §3 D-1、§4 O-1）暴露 `/app` 全局搜索的入口与验收对象冲突：`exported/` 里官方 `ShellSearchPalette`（`components/shell/SearchPalette.vue`）+ `useSearch.ts` + `GET /api/search` 已完整实现全站搜索，但 `app.vue` 未挂载它（上游桌面裁剪 `71321df`「Cut … search … from the app」把 search 列为托管版独有，并把 `useSearchHotkey()` / `<ShellSearchPalette />` 从 `app.vue` 移除），`/app` 下 Ctrl+K 由 `layouts/companion.vue:149-152` 打开本地 `CompanionPalette`（`companion/palette.ts`，只按标题/名称匹配，不搜内容块/正文，无网络态与范围过滤）。

裁定 R7：**以官方 `ShellSearchPalette` + `useSearch.ts` + `GET /api/search` 为 `/app` 官方全局搜索**（不扩展 `CompanionPalette` 替代）。依据：DEV-33 §5.9/§7 明确要求搜索课程、课时、内容块、笔记、文档、资料并跳转定位；官方托管 Web 版具备搜索（上游 README「Not here」列 search across everything 为托管独有）；AC-DEL-01/AC-DEL-09 要求沿用 `exported/` 官方实现、不得以自行替代品顶替；DEV-88 设计基线 §8 已按官方 SearchPalette 约束 `/api/search`。

| 编号 | 项 | AC | 裁定 | 判定口径（@filter 复核） | 状态 |
|---|---|---|---|---|---|
| R7 | D-1 / O-1 | AC-SRC-01 / AC-SRC-02 / AC-SRC-03 / AC-HOST-02 | **确认口径**（恢复官方全站搜索为 `/app` 官方入口；Operator 已确认，2026-12-25，@trigger 代裁，来源 `01a2ad39`） | 见下 R7.1–R7.5 | 待 @palette（DEV-99）实现后复验 |

**Operator 确认**：2026-12-25，Operator 授权 @trigger 代裁（评论 `01a2ad39`，2026-12-25T12:42:55Z「批准你给我裁决」；裁定 `01a2ad3b`，2026-12-25T12:44:27Z），确认 R7（全局搜索 = 官方 `ShellSearchPalette`，⌘/Ctrl+K 归全局搜索）；ADR-002 由 @index 转 Accepted。

### R7.1 官方入口与快捷键

- **搜索面板**：`exported/app/components/shell/SearchPalette.vue` + `exported/app/composables/useSearch.ts`，数据源 `GET /api/search`（DEV-89 契约，PR #67 `74de8e9`）。M4 不改 `SearchPalette.vue`；在 `overlay/` 挂载并接线（`overlay/app/app.vue` 渲染 `<ShellSearchPalette />` 并启用热键，等价于上游裁剪前的 `app.vue`）。
- **入口（全部打开全局搜索并聚焦输入框）**：`⌘K` / `Ctrl+K`（`/app` 任意路由，含课程工作区）；侧栏 `Search` 行（`SidebarBody.vue:126-129`，键位标注 `Ctrl K`）；手机顶栏搜索按钮（`layouts/companion.vue:288-299`）；`ShellPageHead` 应用内搜索按钮（`PageHead.vue:113-118` 的 `inApp` 分支）。
- **Ctrl+K 行为**：关闭时打开全局搜索并聚焦输入框；打开时关闭（与 `useSearchHotkey` 的 toggle 一致）；不再打开 `CompanionPalette`。`useSearchHotkey` 在 `/app` 不再整体退让（但 `/` 仍留给 `layouts/companion.vue` 的 CompanionPalette 绑定，不重复注册）；`layouts/companion.vue` 的 `Ctrl+K` 分支移除或改为调用全局搜索，避免双面板同时打开。
- **`CompanionPalette` 保留**（`companion/palette.ts`、`components/companion/palette/Palette.vue`）：不删除其官方能力（Ask Bili、建议、新建页/板/文件/链接、最近会话、命令、`⌥Space` 与 `⌘J` 不变）。角色收窄为「快捷启动/命令面板」；入口保留其官方 `/` 绑定（`layouts/companion.vue:162-166`，未在输入时；全局搜索打开时不得触发）。`CompanionPalette` 不再承担全局搜索。
- **基线说明**：`exported/app/layouts/companion.vue` 的 `Ctrl+K` → `CompanionPalette` 是桌面裁剪后的现状，不是本项验收基准；自托管 Web 还原官方托管 Web UI（PRD §7 ①）与 DEV-33 §5.9/§7。

### R7.2 状态口径（AC-SRC-01）

按 `useSearch.ts:59,162-174` 与 `SearchPalette.vue:370-482` 原样判定，七态 + `stale` + `degraded`，不新增 UI 态：

| 状态 | 前端判定 | 面板呈现（官方 key） | 对 `/api/search` 的要求 |
|---|---|---|---|
| `idle` | 查询为空 | 最近搜索（最多 6 条，会话内）或 `shell.spHint` | 不请求 |
| `short` | 无 ≥2 字符 token 且无引号短语；**或**服务端返回 `groups: []` | `shell.spShort` | 无可用 token 返回 `groups: []`（不是空组） |
| `loading` | 请求在途（防抖 200ms） | 上次结果保留并 dim（`stale`）；无结果时 skeleton + 顶部脉冲线 | 正常返回 |
| `slow` | 在途 ≥900ms | skeleton + `shell.spSlow` | 正常返回 |
| `ready` | 有命中 | 分组（`group.label`，英文可接受）+ `SearchResultRow`；`has_more` → `shell.spMore`；`sr-only` 播报 `shell.spResults` | `groups[].results.length > 0` |
| `empty` | 已应答且所有组无命中 | `shell.spNothing` + 查询词 + `spLimited`（有范围，含 `Search everywhere` 按钮）/`spUnwritten` | **不得**用 `groups: []` 表示无结果：返回分组（含空 `results`） |
| `failed` | 请求抛错（非 abort） | `alert` + `failure`/`shell.spCouldNot` + `common.retry` 重试 | 非 2xx；401 由 `useApi` 跳登录 |
| `degraded` | `degraded === true` | 底部 `shell.spRebuild` | 仅 FTS 降级扫描时 `true`（`retrieval: 'like'` 本身不提示） |

- 渲染安全：`snippet` 为纯文本，`HL_OPEN`/`HL_CLOSE` 私用码位经 `splitHighlights()` 渲染 `<mark>`（`SearchResultRow.vue:26,99-109`），不得 `v-html`。
- 键盘：↑/↓ 选择、Enter 打开、Ctrl/⌘+Enter 新标签打开、Esc 关闭、Tab 关闭、空查询且范围内 Backspace 放宽 —— 官方行为。
- 最近搜索：会话内最多 6 条、可复用、点击重跑；跨刷新持久化不要求（v2 候选）。
- 检索语料（DEV-89 契约 / PR #67）：课程（标题/代码/讲师）、主题/课时（标题/摘要）、内容块正文、资料/笔记（标题 + `preview`）。页面正文（ProseMirror 文档）全文检索不在 M4 范围（v2 候选）。

### R7.3 范围与过滤口径（AC-SRC-03）

- 官方 UI 的范围控件只有课程 chip（`within`）：在 `/app/courses/:id` 打开搜索默认收窄到当前课程并显示 `In <course>` chip（×、空查询 Backspace、空态 `Search everywhere` 放宽；放宽后 `Only <course>` 恢复）；请求带 `course_id`，响应 `scope` 回显；范围变化即重查。
- 接线要求：导出的 `resolveRouteScope()` 只识别旧路由名 `user-course`（`useSearch.ts:342-358`），当前无 `setScope` 调用点；`overlay/app/pages/app/courses/[id].vue` 需在课程就绪时 `setScope({ id, title })`（或以 overlay 等价方式解析 companion 课程路由），离开课程清 `setScope(null)`。
- 结果为空时显示官方空态（范围内为 `shell.spNothing` + `shell.spLimited` + `Search everywhere`）。
- 类型/组过滤（`in=courses|lessons|content|materials`）：后端已具备，官方 UI 无控件；M4 不要求，v2 候选。

### R7.4 跳转与定位口径（AC-SRC-02）

- 跳转目标以 `/api/search` 返回的 `hit.url` 为准（`url` 为 null 才回退本地 `hitUrl()`）。原因（verified）：导出 `useSearch.ts:439-452` 的 `hitUrl()` 把 material 指向 `/materials?material=<id>`，被 `middleware/companion-home.global.ts:24` 重定向到 `/app/notes` 并丢掉目标；node/block 指向 `?node=<key>`（`utils/courseUrl.ts:31-39`），而 companion 课程页只识别 `?open=`（`overlay/app/pages/app/courses/[id].vue:539-550,615-641`）。在 `overlay/app/composables/useSearch.ts`（或等价接线）优先 `hit.url`，`SearchPalette.vue` 保持不改。
- 逐类定位判据：
  - **course** → `/app/courses/<subjectId>`：课程页打开、标题可见。
  - **node（课时）** → `/app/courses/<subjectId>?open=lesson:<nodeId>`：课时标签打开且内容可读；未桥接主题 → `?open=topic:<topicId>` 打开该主题/简介。
  - **block** → `/app/courses/<subjectId>?open=lesson:<nodeId>#block-<blockId>`：课时打开并滚动到该块，块可见高亮（官方 `anchorBlock`：滚动 + 闪烁，`useBlockAnchor.ts:82-109`；锚点 `BlockRenderer.vue:178` `id="block-{id}"`）；冷打开/刷新该 URL 与同路由重复选择均需定位。
  - **material** → 课程内 page/board：`/app/courses/<subjectId>?open=note|board:<itemId>`；其余（file/link/recording/photo 及未归课程的 page/board）：`/app/notes/<itemId>`。
- 不要求录音时间点/幻灯片页码定位：官方 `SearchHit`（`types/api.ts:1808-1827`）无该字段、`useSearch.ts` 无该逻辑；AC-SRC-02 括号内「幻灯片/录音时间点等」列 v2 候选，M4 判定以上述四类为限。

### R7.5 AC-SRC-01..03 / AC-HOST-02 验收对象与判定标准

| AC | 验收对象 | 通过标准 |
|---|---|---|
| AC-SRC-01 | 官方 `ShellSearchPalette` + `useSearch.ts` + `GET /api/search` | R7.1 入口清单均打开面板并聚焦；关键词命中课程/课时/内容块/资料笔记（含只出现在 `preview` 的词）；分组 + 高亮渲染；R7.2 七态 + stale + degraded 均按口径；最近搜索可复用；failed 可重试；键盘行为符合官方 |
| AC-SRC-02 | 同上 + `hit.url` + 课程页 `?open=` / `#block-` | 四类命中按 R7.4 逐类定位通过；material 不得落到 `/materials` 重定向丢目标；block 冷/热打开均定位并高亮 |
| AC-SRC-03 | 同上 + 课程页 `setScope` | 课程页打开默认收窄并显示 `In <course>`；×/Backspace/`Search everywhere` 放宽；`Only <course>` 恢复；结果随范围变化；范围内无结果显示官方空态与放宽按钮 |
| AC-HOST-02 | 同 AC-SRC-01..03 | 同一构建上 AC-SRC-01、02、03 全部通过；面板在 `/app` 任意路由（Today/课程/笔记/任务/日历/设置）均可由入口与快捷键打开；桌面 1440×900 与手机 390×844 主路径（打开→搜索→选择→定位）各复现一次 |

### R7.6 代价、非目标与留档

- **需 ADR（由 @index 编号留档）**：① 以官方 `ShellSearchPalette` 为 `/app` 全局搜索、不以扩展 `CompanionPalette` 替代；② `⌘/Ctrl+K` 归全局搜索、`CompanionPalette` 保留 `/` 快捷启动入口；③ AC-SRC-02 定位粒度不含录音时间点/幻灯片页码（v2）。
- **对既有守卫的影响**：`apps/web/test/e2e-m2-nonchat-ai.mjs:476-493` 以 `Control+K` 打开 `CompanionPalette` 的 Ask Bili 行；按本裁定改由 `/` 打开（或由 @filter 复验时更新该守卫）。PR #66 `m4a-acceptance.test.ts` 的 AC-SRC-03 `it.fails` 断言 `empty.json.groups` 为 `[]`，与 DEV-89 契约（无命中 = 空组、不可检索 = `[]`）不符，转正时按 R7.2 更新。
- **非目标（v2 候选）**：页面正文全文检索；跨刷新最近搜索；组/类型过滤控件；录音时间点/幻灯片页码定位；服务端本地化分组名。
- **可逆性**：入口与热键归属为双向门，按本裁定实现后如需改判（例如回到 `CompanionPalette` 为 ⌘K），改动面为 `overlay/app/app.vue`、`overlay/app/composables/useSearch.ts`、`overlay/app/layouts/companion.vue` 与课程页 `setScope` 接线。

## M4-A AC-SRC-10 自动同步口径裁定（DEV-137 · R8 · 2026-12-25）

M4-A 终批复验（DEV-86，PR #115 `docs/qa/m4a-acceptance-report.md` §4 O-1）的 17 条 AC 中 16 条无缺口（通过 13 · unknown 3），唯一残余是 `AC-SRC-10` 的「按官方节奏自动同步（如 Moodle 定时拉取）」子项：连接状态词表与手动 `Sync now` 已通过，但本实例无后台调度器；Moodle 等 hosted-only 集成按设计不连接。

裁定 R8：**收窄 `AC-SRC-10` 的 M4 判定口径为「连接状态词表 + 手动 Sync now（含失败态、重试与并发保护）」；「按官方节奏自动同步（后台定时拉取）」移入 v2（M4 之后，规格与启动条件见 R8.3）。** 本裁定不改产品代码、不改 M4 范围；M4-A 按 R8.2 把 `AC-SRC-10` 判「通过」（备注「R8 收窄；Operator 已批准（2026-12-25，DEV-86）」）。

裁定原则同 M3-A / M4-B：① 以 `exported/` 官方 Web UI 的实际能力为判定基准（PRD §7）；② AC 措辞不得高于 DEV-33 原文；③ 不新增非官方 UI（DEV-33 §2）；④ P0 只要求不依赖外部账号即可验证（本文「优先级」规则）。本裁定收窄一条 P0 AC 原文，已由 Operator 批准（2026-12-25，DEV-86）；改判则按 R8.3 回到 M4。

| 编号 | 项 | AC | 裁定 | 判定口径（@filter 复核） | 状态 |
|---|---|---|---|---|---|
| R8 | O-1 / `AC-SRC-10` 自动同步子项 | AC-SRC-10 | **收窄 AC 措辞**（M4 = 状态词表 + 手动 Sync now；自动同步 → v2；Operator 已批准（2026-12-25，DEV-86）） | 见 R8.1–R8.2 | 状态词表与手动 Sync now 已通过：按 R8.2 判「通过」（备注 Operator 已批准（2026-12-25，DEV-86）） |

**Operator 批准**：2026-12-25（DEV-86 线程，Operator 回复「1.按照你推荐的来」）。R8 生效；R3a / R6b / R7 已于 2026-12-25 经 Operator 授权 @trigger 代裁确认（来源 `01a2ad39`，见各裁定表）；R3b 与 R4 已分别于 2026-12-24 经 DEV-70 / DEV-76 由 Operator 确认（见上表）。

**依据（verified，main `19bf1f8` / PR #115）**
- **官方节奏是服务端周期拉取**：`exported/app/companion/imports/classroom.ts:4` — 「read again every hour (backend Imports\ClassroomImport)」（Classroom 每小时）；官方 Moodle 文案 `exported/i18n/locales/en/integrations.json:206` — 「New ones arrive by themselves from now on.」。前端 `exported/app/companion/store.ts:437` 的 60s 轮询是本实例自身数据的增量同步，不是第三方拉取。
- **本构建无任何可真实拉取的同步源**：唯一可同步的 kind `classroom` 未实现真实 OAuth source，生产 `GET /api/companion/imports/classroom` 返回 `available:false`、`connect`/`sync` 返回 `503 not_configured`（DEV-94 契约；`docs/architecture/m4-third-party-integrations.md`）；`moodle` 为 hosted-only（`README.md:53`「Not here」；`overlay/app/companion/integrations/catalog.ts:55` `tier:'hosted'`；`Sync now` → `503 not_configured` 且行置 `stopped`，`docs/architecture/m4-third-party-integrations.md:35`）；MCP 本实例不运行服务端；Notion / Obsidian / YouTube / 链接 / Quizlet 均为用户动作触发的一次性导入，无周期拉取语义。
- **结论（inferred）**：此刻实现调度器，在任何真实部署上都没有连接行可拉取——用户零行为变化，只为满足措辞；且该子项本身依赖外部账号，按本文「优先级」规则其真实验证对应 P1 unknown（`AC-SRC-08`、`AC-HOST-05`），与 P0「不依赖外部账号即可验证」冲突。
- **未改动的既有能力**：出站日历订阅（`GET /api/companion/feed/<token>.ics`，`overlay/shell/src/api/calendar.ts:637`）由用户自己的日历客户端按各自节奏拉取，与「从第三方入站自动同步」方向相反，不属本裁定范围，保持现有行为。

### R8.1 M4 口径的用户结果

- 连接行如实显示状态：未连接 / 已连接 / 等待首次检查 / 工作中（仅请求在途）/ 已检查时间 / 停止工作（含可读原因）/ 未设置 / Link made；词表对齐官方 `integrations.json`，不伪造「已同步」。
- 已连接行提供手动 `Sync now`：点击后在途态（禁用重复点击）、成功更新「已检查时间」并提示；失败转「停止工作」+ 可读原因、保留入口、再次点击即重试。
- hosted-only 集成（Moodle 等）如实显示不可用与说明（`howItWorks`），不提供假连接或假同步。

### R8.2 AC-SRC-10 通过标准（@filter 复核）

| 判定面 | 通过标准 | 现状（PR #115） |
|---|---|---|
| 连接状态词表 | `notConnected` / `connected` / `linkMade` / `workingChecked` / `waiting` / `stopped` / `notSetUp` 与官方 key 一致；`working` / `checking` 仅请求在途的 UI 态、不落库；已检查时间取 `last_synced_at`；映射按 `docs/architecture/m4-third-party-integrations.md:58`「Connection state vocabulary」 | 通过 |
| 手动 `Sync now`（Timetable link） | 点击 `integrations.syncNow` 重新调用 `POST /api/companion/ingest/ics`（`overlay/app/components/companion/settings/Integrations.vue:371-378`）；成功 → `workingChecked` + 新 `last_synced_at` + 成功提示；失败 → `stopped` + 可读原因 + 入口保留可重试 | 通过 |
| 手动 `Sync now`（Classroom，配置 source 时） | `POST /api/companion/imports/classroom/sync` 或 `POST /api/companion/connections/:id/sync`：成功 → `workingChecked` + `last_synced_at`；失败 → `stopped` + `error`，保留 `last_synced_at` 与入口；并发 → `409 sync_in_progress`，不重复调用上游；未配置 source → `503 not_configured` + `required_config`，行 `stopped`（诚实，不伪造成功） | 通过（fake source） |
| 不支持 / hosted-only 的分派 | `409 unsupported`（`ics` 走 ingest；`mcp`/`email`/`teams`/`notion` 无同步）或 `503 not_configured`（`moodle`，行 `stopped` + 可读原因），入口保留、不静默失败 | 通过 |
| **不在 M4 判定范围** | 后台调度器、按小时自动拉取、失败退避、`last_synced_at` 自动刷新 | — |

满足上表前 4 行即 `AC-SRC-10` 判「通过」（备注「R8 收窄；自动同步见 v2；Operator 已批准（2026-12-25，DEV-86）」）；报告终判由 @filter 更新。

### R8.3 「按官方节奏自动同步」v2 候选规格与启动条件

**启动条件（任一满足即从 v2 候选提升为可排期工作；否则不做）**：① Classroom 真实 OAuth 源落地，自托管实例可以真正连接并拉取；② 其他可拉取的同步源（Moodle 等）进入自托管范围；③ Operator 明示要求提前实现。

**v2 验收标准（若启动）**：

- **调度**：单一 Node 进程内的服务端调度器（自托管单进程，不做多实例选主/分布式锁）；对每个可同步且已连接的连接行按官方节奏周期执行，默认 60 分钟（依据官方 Classroom「every hour」，`exported/app/companion/imports/classroom.ts:4`）；周期可配置（环境变量，`0` = 关闭）。
- **复用同步路径**：每周期走与手动 `Sync now` 相同的同步实现（同 `source_ref` 去重与原地更新、同单事务原子写入、同状态转换）；同一连接在途时跳过本次；断开后不再调度。
- **失败**：行转 `stopped` + 可读 `error`，保留 `last_synced_at` 与已导入数据，不删除入口；下一周期按退避重试（如 1h → 2h → 4h，封顶 24h），成功后清零并回 `workingChecked`。
- **成功**：`status:'ok'`、清 `error`、写 `last_synced_at`；前端刷新后显示新的「已检查时间」，无需用户操作。
- **遥测**：复用 `integrations` 观测（`connections.sync` 增加 `trigger:'schedule'|'manual'`），不记录 URL/token/key。
- **非目标（v2 同样不做）**：实时推送/Webhook；小于 1 小时的周期；多实例 HA 调度；对 Notion / YouTube / 链接 / Quizlet / MCP 等非周期型集成做后台拉取；为 hosted-only 的 Moodle 自建爬虫或 OAuth 客户端（除非范围变更）。

**成功指标与守卫**：指标 = 远端可用时，可同步的已连接行中 `last_synced_at` 距当前 ≤ 2× 周期的行占比 ≥ 99%（按天采样）；**守卫** = ① 每周期同一连接的上游调用 ≤ 1 次（去重/并发保护不退化）；② 失败不被吞成成功（`stopped` 与 `error` 可见）；③ 调度器只做同步，不改变同步外的行（`moved` 计数与手动一致，不删除已导入数据）。

**Kill 条件**：启动条件均未满足 → 不实现、不排期；实现后 7 天内没有任何真实连接行被调度 → 回退为配置项默认关闭并记录原因。

### R8.4 非目标、影响与留档

- **非目标**：本裁定不改产品代码、不改路由/数据模型/UI，不新增定时同步断言。
- **对既有守卫的影响**：无。`apps/web/test/m4a-acceptance.test.ts`、`apps/web/test/e2e-m4a.mjs`、`apps/web/test/e2e-m4-settings.mjs` 的 `AC-SRC-10` 断言（状态词表 + 手动 Sync now）保持不变；不得新增要求后台定时同步的断言。
- **需 ADR（由 @index 编号留档）**：`AC-SRC-10` 的 M4 口径收窄与 v2 启动条件（可与 M4 收尾的其它裁定合并留档）。
- **可逆性**：两向门。若 Operator 要求 M4 即实现，按 R8.3 规格增量落地（服务端调度器 + fake source/假时钟测试 + @filter 复验），现有状态词表与手动 Sync now 不受影响。
- **Operator 已批准**：R8（把「按官方节奏自动同步」由 M4 移入 v2）——2026-12-25，DEV-86 线程。M4-A 按 R8.2 收口；如改判，按 R8.3 另立实现单（@valve 实现 + @filter 复验）。

## 追踪矩阵（DEV-33 → AC）

| DEV-33 章节 | 覆盖 AC 系列 |
|---|---|
| §4 界面和体验要求 | AC-UI |
| §5.1 首页与学习工作台 | AC-HOME |
| §5.2 课程 | AC-CRS |
| §5.3 课程创建和课时生成 | AC-CRT |
| §5.4 AI 对话 | AC-CHAT |
| §5.5 笔记与文档 | AC-NOTE |
| §5.6 白板 | AC-BRD |
| §5.7 练习、考试和复习 | AC-PRC |
| §5.8 学习计划、任务和日历 | AC-PLN |
| §5.9 搜索、导入和第三方资源 | AC-SRC |
| §5.10 导出、备份和恢复 | AC-EXP |
| §5.11 设置和个人资料 | AC-SET |
| §6 全部 AI 功能要求 | AC-AI |
| §7 官方特殊能力要求 | AC-HOST（并交叉 AC-SU/AC-SRC/AC-EXP/AC-AI） |
| §8 数据完整性和长期使用要求 | AC-DATA |
| §9 完成和交付要求 | AC-DEL |
| 任务书必须包含 #3 单人自用边界 | AC-SU |
| 任务书必须包含 #5 成功指标与守卫条件 | AC-MET |

---

## AC-UI 界面与体验一致性

| 切片 | 编号 | 优先级 | 验收标准（操作/输入 → 预期结果） | 验证方式 | 基准/来源 |
|---|---|---|---|---|---|
| M1 | AC-UI-01 | P0 | 对照官方路由/导航清单逐页打开：官方 Web UI 的所有页面、路由、导航、菜单、按钮、链接、标签页、弹窗、表单、设置项、引导流程、提示信息均存在且可打开；无缺失路由、无 404、无空白页。任一缺失即失败 | 代码对照 + 走查 | `exported/app/pages/`（21 个 app 路由）；官方公开站导航 |
| M1 | AC-UI-02 | P0 | 同一页面/同一数据下截图对照官方基准：整体布局、颜色、字体、图标、间距、组件样式、动画与官方一致；亮色、暗色与跟随系统主题切换正确并持久化；刷新后保持所选主题 | 走查（截图对照） | `exported/app/assets/css/*`、`components/ui/*`、`ThemeSwitch.vue` |
| M1 | AC-UI-03 | P0 | 在桌面（≥1280px）、平板（768–1024px）、手机（≤430px）视口逐屏打开：官方响应式布局（侧栏/底部导航/抽屉/底部面板）正确显示；无横向滚动、无遮挡主操作、无不可点击控件 | 走查 + E2E 视口矩阵 | `exported/app/components/shell/{Sidebar,BottomNav,Rail}.vue`、`layouts/companion.vue` |
| M1 | AC-UI-04 | P0 | 逐项执行官方交互：点击、悬停、拖拽、快捷键（搜索快捷键、`g` 序列导航、设置内快捷键列表）、编辑、搜索、筛选、排序、分页、展开收起、切换标签、前进/后退、刷新、深链接访问、表单校验、提交、加载、成功、失败、空数据、重试；每项结果与官方行为一致 | 走查 + E2E | `exported/app/components/shell/SearchPalette.vue`、`companion/*`、`settings/Preferences.vue` 快捷键项 |
| M1 | AC-UI-05 | P1 | 语言、时区、日期格式、显示偏好均保留；切换官方 7 种语言（en/es/fr/pt/ru/tr/uz）后界面文案即时生效并持久化；时间/日期按所选时区与格式显示 | 走查 + E2E | `exported/i18n/locales/{en,es,fr,pt,ru,tr,uz}`；`companion/time.ts` |
| M1 | AC-UI-06 | P0 | 查看站点来源与页脚/关于信息：可辨识为基于 BiliMind 开源仓库的自托管版本，不出现"BiliMind 官方托管产品/官方服务"表述；保留上游来源说明与 AGPL-3.0 许可证 | 走查 + 文件检查 | `LICENSE`、`README.md`；DEV-33 §3 |
| M5 | AC-UI-07 | P0 | 全站控件审计（自动爬取所有可点击/可提交元素 + 人工抽检）：每个控件有真实结果或明确的状态说明（外部不可用/授权失败/单用户边界）；占位页、假按钮、模拟成功、"暂不支持"、空实现数量为 0 | E2E 扫描 + 走查 | DEV-33 §4、§9；PRD G3 |
| M1 | AC-UI-08 | P0 | 已登录时刷新任一深链接：停留在同一页面与同一对象，不跳回首页或登录；未登录访问受保护路由 → 登录页，登录后回到原目标深链接 | E2E | `exported/app/middleware/auth.global.ts` L137–152 |

---

## AC-SU 单人自用边界、访问与来源

| 切片 | 编号 | 优先级 | 验收标准（操作/输入 → 预期结果） | 验证方式 | 基准/来源 |
|---|---|---|---|---|---|
| M1 | AC-SU-01 | P0 | 部署完成后设置唯一 Operator 账号（或等价的单用户凭据）：未认证访问任意受保护路由 → 跳转登录；错误凭据 → 拒绝并提示；正确凭据 → 进入；不存在可创建第二个账号的路径（注册入口若保留，提交时明确说明仅支持单用户且不创建账号） | E2E + 抓包 | DEV-33 §3；`auth.global.ts`；`i18n/locales/en/auth.json` |
| M1 | AC-SU-02 | P0 | 登录后退出：受保护页面与数据不可再访问（后退/直达均被拦截）；会话过期后重新登录可回到目标；服务重启后会话与数据可按预期恢复 | E2E | 同上 |
| M1 | AC-SU-03 | P0 | 桌面、平板、手机浏览器用同一账号访问：看到相同课程、学习进度、设置与状态；在设备 A 创建/修改后，设备 B 刷新或重连看到同一结果；无分裂、重复、丢失 | 往返 + 多设备走查 | DEV-33 §3、§8；README "Not here" sync |
| M1 | AC-SU-04 | P0 | 检查自托管存储：全部用户数据（数据库、上传件、录音、设置等）位于 Operator 控制的环境内；抓包无用户数据写入 bilimind.com 或其官方 API | 抓包 + 存储检查 | DEV-33 §3；PRD G2 |
| M1 | AC-SU-05 | P0 | 屏蔽 `bilimind.com` 及官方 API 域名（或断外网）后：Today、课程、笔记、白板、练习、计划、日历、导出、备份、搜索等不依赖 AI 的功能全部可用；AI 功能仅通过 Operator 自配 provider 工作 | 抓包 + E2E | DEV-33 §3；README L41–48 |
| M1 | AC-SU-06 | P0 | 完成一次完整学习流程：全程无 BiliMind 官方账号登录、无官方额度/credits 请求；所有 AI 调用只发往 Operator 配置的 provider endpoint；页面不出现"必须购买官方套餐/额度"的阻断 | 抓包 + 走查 | DEV-33 §3、§6 |
| M1 | AC-SU-07 | P0 | 全站抓包与源码检查：无非必要统计、追踪、分析或遥测请求；无第三方分析脚本；仅保留功能必需请求 | 抓包 + 代码检查 | DEV-33 §3；README L48 |
| M1 | AC-SU-08 | P0 | 抓包审计所有出站：仅出现在 Operator 主动使用 AI provider、主动使用第三方集成/添加链接、明确同意的运行时/模型下载；每次出站可解释；抓取链接时私有/本地地址被拒 | 抓包 + E2E 安全用例 | README L45–46；§六 |
| M5 | AC-SU-09 | P0 | 打开官方班级/小组/教师端/机构/Team 全部页面与入口：均存在、可打开、不 404、不空白；显示真实单用户状态（如仅本人/无成员）；邀请、共享、协作、提交等动作给出明确单用户说明或仅作用于本人内容，不伪造成员、假进度或成功 | 走查 + E2E | `components/companion/class/Panel.vue`；`settings.json` tabs；DEV-33 §7、任务书 #3 |
| M5 | AC-SU-10 | P0 | 打开官方套餐/额度/订阅/付款/credits 全部页面与入口：存在且可打开；不发起真实扣费、不生成假订单/假订阅成功、不发放假 credits；展示真实自托管状态与真实 AI 用量/自设上限；升级/购买动作明确说明不适用于自托管实例 | 走查 + 抓包 | `components/companion/settings/Usage.vue`；`settings.json`；DEV-33 §7、任务书 #3 |
| M5 | AC-SU-11 | P1 | 对本人内容生成并打开官方存在的公开/只读/分享页面形式：页面可读且内容正确；未授权访问他人/非分享内容被拒；不要求真实多人协作结果 | 走查 + E2E | DEV-33 §7 |
| M1 | AC-SU-12 | P0 | 服务重启与一次版本升级后：仍只有原账号，全部数据与设置保留，无需重新注册或重新配置 AI 凭据 | 往返 | DEV-33 §3、§8 |
| M1 | AC-SU-13 | P0 | 仓库与分发保留 AGPL-3.0 许可证、上游版权与来源说明；站点/应用不宣称是 BiliMind 官方产品 | 文件检查 + 走查 | `LICENSE`；DEV-33 §2、§3 |
| M1 | AC-SU-14 | P0 | 通过配置的实例地址，在桌面与手机浏览器均可完成登录与主要流程；未授权者无法访问应用数据与管理接口 | 走查 + E2E | DEV-33 §3、§9 |

---

## AC-MET 指标与守卫的采集

| 切片 | 编号 | 优先级 | 验收标准（操作/输入 → 预期结果） | 验证方式 | 基准/来源 |
|---|---|---|---|---|---|
| M1 | AC-MET-01 | P0 | 实例在**本地**记录可查看、可导出的验收与用量日志（AI 请求计数/失败/费用、备份恢复结果、关键操作），设置内可查看/导出；这些日志不上传外部 | 走查 + 抓包 | PRD §4 instrumentation plan |
| M5 | AC-MET-02 | P0 | 每次切片/版本发布附带 AC 验证矩阵：逐条列出通过/失败/unknown 及证据链接；无未记录项 | 文档检查 | PRD §4、§12 |

---

## AC-HOME 首页与学习工作台（DEV-33 §5.1）

| 切片 | 编号 | 优先级 | 验收标准（操作/输入 → 预期结果） | 验证方式 | 基准/来源 |
|---|---|---|---|---|---|
| M1 | AC-HOME-01 | P0 | 打开 Today 首页：官方全部卡片、列表、快捷入口、推荐与学习概览（Hero、Plan、Week、Due、Grades、Classes、Ask 等）渲染；有数据与空数据两种状态均非空白（空态为官方空状态/引导） | 走查 + 截图对照 | `exported/app/pages/app/index.vue`、`components/companion/today/*` |
| M2 | AC-HOME-02 | P0 | 创建/完成/延期一项任务或截止后刷新 Today：今日任务、学习计划、到期内容、学习提醒同步反映真实数据 | E2E | `today/*`、`companion/today-pick.ts` |
| M3 | AC-HOME-03 | P0 | 进入课程学习、完成检查、复习卡片后返回 Today：课程入口、最近学习记录、复习状态、成绩、进度与统计更新为真实值 | E2E | `today/*`、`companion/readiness.ts` |
| M3 | AC-HOME-04 | P0 | 点击 Today 上的日程、截止日期、待办、学习资料入口：跳转到对应对象；新增/移动对象后 Today 一致 | E2E | `today/Due.vue`、`today/Week.vue`、`today/Plan.vue` |
| M1 | AC-HOME-05 | P0 | 全新空实例打开 Today：显示官方引导/示例入口（Setup/Samples 或等价）；按引导可创建第一门课或加载示例，流程可达且不留死路 | 走查 + E2E | `today/Setup.vue`、`today/Samples.vue` |
| M2 | AC-HOME-06 | P0 | 使用 Today 上的 AI 入口（如 Ask Bili）：返回基于真实资料/数据的回答并保存可重开；provider 失败时显示错误与重试 | E2E + 走查 | `today/Ask.vue`；DEV-33 §6 |

---

## AC-CRS 课程（DEV-33 §5.2）

| 切片 | 编号 | 优先级 | 验收标准（操作/输入 → 预期结果） | 验证方式 | 基准/来源 |
|---|---|---|---|---|---|
| M2 | AC-CRS-01 | P0 | 打开课程库/列表：显示全部课程及封面、分组、课程状态；切换视图、筛选、排序行为与官方一致 | 走查 + E2E | `pages/app/courses/index.vue`、`components/companion/courses/*` |
| M2 | AC-CRS-02 | P0 | 打开课程首页：显示课程信息、学习目标、结构、学习路径、进度；进入章节/主题/课时后按学习顺序与前置关系显示完成状态与学习时间 | E2E | `pages/app/courses/[id].vue`、`components/companion/course/*`、`companion/course-home.ts` |
| M3 | AC-CRS-03 | P0 | 逐一打开课程的全部官方标签页（以官方课程页实际标签为准，口径见 R3c）：固定 home tab + 可打开的文档 tab（lesson/note/board）；home 内视图 Path / Grades（课程有成绩或权重时）/ Notes / Materials / Practice，截止日期位于 home 内；每个标签/视图存在、可切换，读取并写入真实数据，刷新后保留 | 走查 + E2E | `components/companion/course/Tabs.vue`、`Home.vue`、`BoardTab.vue`、`NoteTab.vue`、`Practice.vue`、`Deadlines.vue` |
| M2 | AC-CRS-04 | P0 | 新建课程（官方入口/对话框/流程）后出现在课程库；编辑官方允许的课程字段（名称、封面/外观、目标、分组等）后生效并跨刷新保留 | E2E | `components/companion/courses/{GroupDialog,LookDialog,LookFields}.vue`、`companion/create.ts` |
| M2 | AC-CRS-05 | P0 | 对课程执行移动分组、排序/拖拽、归档/取消归档、删除：每项真实生效；归档后按官方规则从活跃列表移除/可找回；删除后课程库与相关入口一致，不出现悬挂链接 | E2E | `courses/{MoveDialog,DeleteDialog}.vue`、`companion/course-menu.ts` |
| M2 | AC-CRS-06 | P0 | 对删除/归档等破坏性操作触发官方确认对话框；点取消后数据不变 | E2E | `DeleteDialog.vue` |
| M2 | AC-CRS-07 | P0 | 在课程路径中设置跳过/进行中/完成等官方状态标记：界面反映状态并在刷新后保留 | E2E | `components/companion/CoursePath.vue`、`companion/roadmap.ts` |
| M2 | AC-CRS-08 | P0 | 打开课时：M2 已启用内容块全部完整渲染（块类型范围与 AC-CRT-06 一致；外部服务依赖块见 AC-CRT-13）；学习进度、学习时间、完成状态被记录并在刷新/重登后保留 | E2E | `components/companion/course/LessonPane.vue`、`blocks/BlockRenderer.vue` |

---

## AC-CRT 课程创建和课时生成（DEV-33 §5.3）

| 切片 | 编号 | 优先级 | 验收标准（操作/输入 → 预期结果） | 验证方式 | 基准/来源 |
|---|---|---|---|---|---|
| M2 | AC-CRT-01 | P0 | 在 AI 对话中说明学习目标 → 生成课程草案（路径、天数、时长、截止/考试日期）→ 修改草案 → 确认创建：课程真实出现在课程库；未确认的草案可继续编辑或放弃，不污染课程库 | E2E | `components/companion/ai/{Proposal,ProposalEdit,ProposalPath}.vue`、`companion/ai/propose.ts` |
| M2 | AC-CRT-02 | P0 | 输入一句话学习目标 + 水平 + 截止/考试日期 + 可学习时间：生成的学习计划与路径随参数变化；修改任一参数后重新生成草案内容相应变化 | E2E | `companion/create.ts`、`companion/week-plan.ts` |
| M2 | AC-CRT-03 | P0 | 逐一上传官方支持的资料类型（PDF、Word、PowerPoint、Excel、纯文本、Markdown、HTML、图片、音频、视频）并创建课程：能解析的类型生成对应课程/内容；当前模型不能处理的类型（如纯文本模型读取图片）给出明确的拒绝原因与替代建议，不静默失败 | E2E + 走查 | README L34；`components/companion/create/{AttachmentChip,CalendarAttach,PhotoImport,PasteModal}.vue`；`companion/imports/*` |
| M4 | AC-CRT-04 | P0 | Build from a folder：通过浏览器上传文件夹 zip（≤50 MB、≤500 文件、深度 ≤4）或选择配置的服务端只读目录（`BILIMIND_IMPORT_ROOT`）构建课程：生成一门课程并保留每份资料与来源的关联，可追溯到原文件；解包拒绝路径穿越与 zip bomb；多份单文件资料建课见 AC-CRT-03（M2），相关导入见 AC-SRC-06（M4） | E2E + 安全用例 | 决策 4；`overlay/shell/src/api/lessons/folder.ts`、`overlay/shell/src/main/folder-host.ts`（桌面 dialog/utilityProcess 需替换）；架构 §8 Phase 1 |
| M2 | AC-CRT-05 | P0 | 走完官方创建流程的全部步骤（引导、问题澄清、草案、修改、确认、完成）：每一步可交互；生成中显示真实状态；失败可重试；刷新/中断后不重复创建同一课程、不丢已确认内容 | E2E | `components/companion/create/{Composer,Review,Building,PathEditor}.vue` |
| M2 | AC-CRT-06 | P0 | 生成课时覆盖不依赖外部语音/图像/研究服务的 19 类官方内容块：explainer、example、analogy、walkthrough、checklist、project、code、diagram、timeline、comparison、reference_table、flashcards、scenario、worked_example、playground、quiz、key_points、misconception、reflection（`ENABLED_TYPES` 22 类减去 `NEEDS_VOICE` 3 类）：每种在生成的课时中可正常渲染并可用。其余 8 类见 AC-CRT-13（M5） | 代码对照 + E2E | `packages/core/src/blocks.ts:13-16`、`overlay/shell/src/api/lessons/writer.ts:28`（`NEEDS_VOICE`）、`exported/app/components/blocks/BlockRenderer.vue` |
| M2 | AC-CRT-07 | P0 | 对课时执行查看/阅读/编辑/修改/重写/改写/重新生成/恢复历史版本：每项真实生效并持久化；历史版本可查看差异并恢复 | E2E | `components/history/{HistoryPanel,BlockDiff}.vue`、`editor/RewriteDialog.vue`、`companion/ai/make.ts` |
| M2 | AC-CRT-08 | P0 | 对单个内容块执行局部改写或重新生成：仅该块变化，同页其它块内容不变；操作结果保存，可恢复或再次生成 | E2E | `BlockEditor.vue`、`RewriteDialog.vue`、`lessons/revisions.ts` |
| M2 | AC-CRT-09 | P0 | 课时中的附件、引用、标注、图片、音频、视频、代码和交互内容：均可渲染并交互，引用/来源可定位；附件在刷新/重登后仍存在且可下载或预览（音频/视频附件播放不依赖语音服务；Audio/Video 等块类型的生成与外部服务见 AC-CRT-13） | E2E | `attachments/*`、`markup/*`、`blocks/{AudioBlock,VideoBlock,CodeBlock,PlaygroundBlock}.vue` |
| M2 | AC-CRT-10 | P0 | 学习课时后：课时/课程的学习进度、学习时间、完成状态累计并显示；多设备访问显示一致 | E2E + 多设备 | `companion/lessons.ts`、`companion/store.ts` |
| M2 | AC-CRT-11 | P0 | 触发生成/重写等耗时操作：显示真实进度/处理中状态；失败显示明确原因并可重试；已完成的内容块/课时不丢失 | 走查 + E2E | DEV-33 §8；`components/companion/Thinking.vue`、`WritingStatus.vue` |
| M2 | AC-CRT-12 | P0 | 在生成中途关闭/刷新/断网：重开后能看到可恢复或可重试的状态；不产生结构损坏、打不开的课程/课时 | 走查 + E2E | DEV-33 §8 |
| M5 | AC-CRT-13 | P1 | 生成并渲染其余 8 类官方内容块：audio、speaking、dialogue、illustration、annotated_media、video、resource、exam。在 Operator 自配服务提供对应能力时（TTS/STT/图像生成/视觉等，见 RFC Q3）真实生成并可用；未配置或模型不支持时显示明确原因，不生成空块/死块，不伪造音频/图片/视频。`blocks.ts:16` 禁用 5 类与 `writer.ts:28` `NEEDS_VOICE` 3 类按 Phase 2 启用，不改 `exported/` | E2E + 走查 | `packages/core/src/blocks.ts:16`、`overlay/shell/src/api/lessons/writer.ts:28`、`exported/app/composables/useSpeech.ts:224-226`；架构 §8 Phase 2；决策 2 |

---

## AC-CHAT AI 对话（DEV-33 §5.4）

| 切片 | 编号 | 优先级 | 验收标准（操作/输入 → 预期结果） | 验证方式 | 基准/来源 |
|---|---|---|---|---|---|
| M2 | AC-CHAT-01 | P0 | 新建聊天 → 连续多轮对话 → 重命名 → 删除：全部生效；历史会话按官方分组（Today / This week / Earlier）显示；刷新/重登/重启后历史保留并可继续对话 | E2E | `pages/app/chat/[[id]].vue`、`components/companion/ai/{ThreadList,Thread}.vue`、`shell/SidebarChats.vue` |
| M2 | AC-CHAT-02 | P0 | 切换回答作用域：当前课时、当前课程、指定资料、全部资料、整个学习空间（以官方 ScopePick/SourcePick 为准）；回答使用的范围与所选一致，并显示来源、引用位置与引用内容 | E2E | `companion/ai/{ScopePick,SourcePick}.vue`、`ask/grounding.ts`；README L19 |
| M2 | AC-CHAT-03 | P0 | 基于已有回答继续追问：保持上下文并给出连贯回答；点击引用可跳到来源课时/资料的具体位置（页面/幻灯片/时间点） | E2E | `ask/asker.ts`、`components/companion/ai/SourcePick.vue` |
| M2 | AC-CHAT-04 | P1 | 在对话中附加文件、图片、音频、视频、笔记或页面：附件被接收并参与回答；图片理解走多模态能力；当前模型不支持图片时明确说明并允许切换支持模型，不伪造识别结果 | E2E + 走查 | `ai/AttachMenu.vue`、`ai/attach.ts`；README L34 |
| M2 | AC-CHAT-05 | P0 | 在对话中引用资料的某个段落、页面或时间点：回答引用该具体位置并可点击定位回源 | E2E | `ask/grounding.ts`、`ai/Message.vue` |
| M2 | AC-CHAT-06 | P0 | 在对话中要求创建笔记、页面、闪卡、课程、课时、白板、任务、截止日期：每类都被真实创建，出现在对应模块，可打开编辑，刷新后保留 | E2E | `ai/ActionCard.vue`、`ai/made.ts`、`ai/actions.ts` |
| M2 | AC-CHAT-07 | P0 | 在对话中生成课程草案并按反馈修改：草案随反馈变化，确认后创建真实课程 | E2E | `ai/Proposal.vue`、`ai/propose.ts` |
| M2 | AC-CHAT-08 | P0 | 在对话中生成测验并进入答题：可作答、提交、看到判分/反馈；作答记录保存并可在历史中查看 | E2E | `ai/Quiz.vue`、`companion/checks.ts`、`companion/grades.ts` |
| M2 | AC-CHAT-09 | P0 | 在对话中生成思维导图、教学示意图、SVG、3D 示意场景等官方可视化：结果在对话中渲染、可保存、重开可见；生成失败给明确原因 | E2E + 走查 | `ai/Graphic.vue`、`ai/Scene.vue`、`companion/ai/graphic.ts`、`ai/drawing.ts` |
| M2 | AC-CHAT-10 | P0 | 关闭并重新打开对话页面/更设备：消息、引用、附件、生成结果完整可见且可继续使用；删除会话有官方确认且删除后不可恢复 | 往返 + E2E | DEV-33 §5.4、§8 |
| M2 | AC-CHAT-11 | P0 | 模拟 provider 不可用/超时/限流/返回错误：界面显示明确错误类型与重试入口；不返回固定或模拟回复；已发送消息与已有结果不丢失 | E2E（mock provider） | DEV-33 §6；桌面测试约定（`apps/companion/README.md` fake provider） |
| M2 | AC-CHAT-12 | P0 | 点击历史会话条目或切换排序（最新/最早/名称）：会话正确打开或重排；刷新后保持 | E2E | `shell/SidebarChats.vue`、`shell.json` |

---

## AC-NOTE 笔记与文档（DEV-33 §5.5）

| 切片 | 编号 | 优先级 | 验收标准（操作/输入 → 预期结果） | 验证方式 | 基准/来源 |
|---|---|---|---|---|---|
| M3 | AC-NOTE-01 | P0 | 笔记列表、分组（Recent/Pinned/My notes/课程）、搜索、新建、编辑、删除（含 Undo）、移动（归入课程或 My notes）、置顶、嵌套：每项真实生效并在刷新后保留。官方笔记无独立「归档」状态，归档语义由移动/归组/置顶/嵌套/删除+Undo 承接（口径见 R3a；Operator 已确认（2026-12-25，@trigger 代裁，来源 `01a2ad39`）） | E2E | `pages/app/notes/*`、`notes/{index,[id]}.vue`、`components/companion/notes/*` |
| M3 | AC-NOTE-02 | P0 | 在富文本编辑器中逐项插入并编辑官方支持的节点：标题、段落、列表、引用、表格、代码块、数学公式、图片、附件、链接、提及、Callout、Card、Cite、File、PageLink、Question 等（以 `exported` page 节点与 slash 菜单为准）；每个节点保存后重开保持 | E2E + 代码对照 | `components/page/*`、`components/page/node/*`、`companion/doc/editor/*` |
| M3 | AC-NOTE-03 | P0 | 通过笔记模板、空白页面、从资料生成笔记、手动编辑四种路径创建笔记：均得到可编辑页面并保存 | E2E | `components/companion/notes/NewList.vue`、`notes/new.ts` |
| M3 | AC-NOTE-04 | P0 | 编辑笔记后不点保存直接刷新/重登/重启：内容完整保留（自动保存）；模拟保存失败时显示提示可重试，不静默丢内容 | 往返 + E2E | `companion/notes/*`、`doc/editor/env.ts` |
| M3 | AC-NOTE-05 | P0 | 将笔记关联到课程、课时、主题、任务、资料：关联建立并可跳转；被引用对象删除后页面仍可打开且不崩溃（显示官方缺失态） | E2E | `components/page/node/{Mention,PageLink,Card,Cite}.vue` |
| M3 | AC-NOTE-06 | P0 | 通过官方入口对笔记执行 AI 生成、补全、改写、局部操作（助手快捷动作 Summarise / Continue writing 等、选区 Ask、BubbleBar「Make a card」、缺口分析「Add callout」、对话动作卡）：真实调用自配模型；结果可保存为独立对象（新页面/卡片/批注/白板）、可编辑、可再次生成（Ask again / Compare again / 重新运行）；不要求在原笔记正文内原地应用或编辑器内 Undo（口径见 R2） | E2E | `notes/actions.ts`、`proof/notes-ai.ts`、`doc/gap.ts`、`components/page/BubbleBar.vue` |
| M3 | AC-NOTE-07 | P0 | 对笔记执行"对照课程资料分析遗漏/理解程度"：输出带引用依据且引用可定位到真实资料；资料不足时明确说明，不编造引用 | E2E + 走查 | `doc/gap.ts`、`ai/grounding.ts`；DEV-33 §5.5、§6 |
| M3 | AC-NOTE-08 | P0 | 从笔记生成思维导图、闪卡、测验和复习内容：生成结果真实创建到对应模块并可打开使用 | E2E | `notes/actions.ts`、`ai/make.ts`、`companion/fsrs.ts` |
| M3 | AC-NOTE-09 | P0 | 导入官方支持的文档：上传 md/docx/图片等作为附件项保存且可在笔记中打开/下载；官方文档导入入口「From Notion」可达并产生可打开的导入结果（不落 404/空白页）；SVG 与仅含脚本/无可读正文的内容按安全策略 422 拒绝并给出明确原因属合规，HTML 经 items 上传以纯文本提取后作为附件项保存、不提供 HTML 渲染（口径见 R3b / R5；R3b 已获 Operator 确认（2026-12-24，DEV-70），R5 已获 Operator 批准（2026-12-25，DEV-96）），不要求 Word/Markdown/HTML → 可编辑页面的转换。导出 Word（.docx）/Markdown/纯文本与打印/输出 PDF：导出文件可打开，内容与当前页面一致 | E2E + 走查 | `companion/export/{docx,formats,use-export}.ts`、`companion/imports/*`；DEV-33 §5.5 |
| M3 | AC-NOTE-10 | P1 | 在手机浏览器执行文档导出/打印：按官方能力可用，或给出明确限制说明；不出现点击无反应 | 走查 | DEV-33 §3、§4 |
| M3 | AC-NOTE-11 | P0 | 在笔记中粘贴/拖拽图片、文件、链接：按官方行为处理——图片/文件作为附件项上传并插入对应 image/file 节点（呈现与下载见 AC-NOTE-02/09），链接经 BubbleBar/斜杠菜单施加；内联附件节点（`/api/nodes/:id/attachments`）的 HTML/SVG 按安全策略 422 拒绝并给原因，HTML 经 items 上传则提取为纯文本保存，均不转为可编辑页面内容（口径见 R3b / R5；R3b 已获 Operator 确认（2026-12-24，DEV-70），R5 已获 Operator 批准（2026-12-25，DEV-96））；长文档（≥数万字/多节点）编辑、滚动与重开不丢内容、不卡死 | E2E | `doc/editor/*`、`components/editor/*` |

---

## AC-BRD 白板（DEV-33 §5.6）

| 切片 | 编号 | 优先级 | 验收标准（操作/输入 → 预期结果） | 验证方式 | 基准/来源 |
|---|---|---|---|---|---|
| M3 | AC-BRD-01 | P0 | 打开白板，逐一使用画笔、荧光笔、橡皮、文字、便签、箭头、直线、形状、自由绘制：每项工具可用并产生可见对象/笔迹。其中荧光笔、直线为按 DEV-33 §5.6 补齐的增量工具（`[data-tool=highlighter]` 半透明宽笔迹、`[data-tool=line]` 无箭头直线；官方既有 11 个工具不变、不删改），规格见 R1 | E2E + 走查 | `components/board/Toolbar.vue`、`companion/board/{draw,ink,ops}.ts`；`m3a-ac-rulings.md` §7 |
| M3 | AC-BRD-02 | P0 | 对对象执行选择、移动、复制、删除、调整大小、编辑文本：每项真实生效；多选与批量操作按官方 SelectionBar 行为 | E2E | `components/board/{Canvas,SelectionBar,TextEditor}.vue`、`board/ops.ts` |
| M3 | AC-BRD-03 | P0 | 通过拖拽平移画布、缩放、小地图定位内容：视图变化正确，对象位置与缩放关系正确，不丢对象 | E2E | `components/board/{Canvas,Minimap}.vue`、`board/geometry.ts` |
| M3 | AC-BRD-04 | P0 | 连续绘制/编辑后执行撤销、重做、恢复操作：按官方步数/行为回退与前进；刷新后显示已保存状态 | E2E | `companion/board/controller.ts` |
| M3 | AC-BRD-05 | P0 | 从官方白板模板新建/插入：模板内容出现并可继续编辑 | 走查 + E2E | `companion/board/make.ts`、`board/model.ts` |
| M3 | AC-BRD-06 | P0 | 插入思维导图、图片与其他官方白板元素：生成/展示正确；图片上传后重开仍显示且可下载/预览 | E2E | `board/mindmap.ts`、`board/image.ts`、`components/board/PagePicker.vue` |
| M3 | AC-BRD-07 | P0 | 在对话或白板中调用 AI 生成、整理、扩展白板内容：结果真实写为可编辑对象并保存；失败给出原因与重试 | E2E | `components/board/AiPopover.vue`、`board/ai.ts` |
| M3 | AC-BRD-08 | P0 | 编辑白板后不手动保存，刷新、重登、重启服务：白板完整恢复（对象、位置、大小、颜色、笔迹） | 往返 | `companion/board/persistence.ts`、`board/active.ts`；DEV-33 §5.6、§8 |
| M3 | AC-BRD-09 | P0 | 导出白板为官方格式（图片/PNG 等）并在其他页面引用/使用白板内容：导出文件可打开且与当前画板一致；引用处可显示/访问 | E2E + 走查 | `companion/export/board.ts`、`components/workspace/BoardTab.vue` |
| M3 | AC-BRD-10 | P0 | 单人状态下白板入口、工具、模板完整；多人头像、光标、在线状态、邀请、共享权限、多人编辑/冲突处理等官方入口保留且显示真实单用户状态（无伪造的他人/光标/成员） | 走查 | `components/board/*`、`board/presence.ts`；DEV-33 §5.6 |

---

## AC-PRC 练习、考试和复习（DEV-33 §5.7）

| 切片 | 编号 | 优先级 | 验收标准（操作/输入 → 预期结果） | 验证方式 | 基准/来源 |
|---|---|---|---|---|---|
| M3 | AC-PRC-01 | P0 | 逐一走通官方全部题型与练习类型（单选/多选、填空、简答、论述、数字、排序、自评、代码、项目等，以 `components/assessments/*` 为准）：每种可渲染、作答、提交 | E2E | `components/assessments/*`、`companion/checks.ts` |
| M3 | AC-PRC-02 | P0 | 从课程、课时、主题、考试、截止日期分别发起练习/检查：入口均可用并带入正确范围 | E2E | `pages/app/{practice,check}.vue`、`components/companion/course/Practice.vue` |
| M3 | AC-PRC-03 | P0 | 触发 AI 根据学习内容生成练习/检查题：生成题目符合官方流程并保存；重新打开后可继续作答 | E2E | `companion/checks.ts`、`ai/routes.ts` |
| M3 | AC-PRC-04 | P0 | 作答 → 修改答案 → 提交 → 重新作答 → 查看历史作答：每一步真实保存；刷新后恢复当前作答与历史结果 | 往返 + E2E | `components/assessments/AttemptResult.vue`、`lessons/attempts.ts` |
| M3 | AC-PRC-05 | P0 | 客观题由程序判定正确；主观题按评分标准由 AI 判分并给反馈/追问/得分/通过状态；AI 无法判分时明确说明且不给出虚假分数 | E2E + 走查 | README L23；`lessons/grading.ts`、`components/assessments/{Essay,ShortAnswer,Project}Assessment.vue` |
| M3 | AC-PRC-06 | P0 | 查看题目解释、答案解析与资料引用：内容显示完整，引用可定位到来源资料/课时 | 走查 + E2E | `components/companion/check/{Paper,Question,Source}.vue` |
| M3 | AC-PRC-07 | P0 | 闪卡：生成/创建卡片 → 查看到期卡片 → 复习评分 → 系统给出下次复习时间与掌握程度 → 复习结果统计；重复复习间隔按 FSRS 计算；Due 与 Practice 数据一致 | E2E | `components/review/*`、`companion/fsrs.ts`、`pages/app/practice.vue` |
| M3 | AC-PRC-08 | P0 | 学习进度、准备程度、薄弱主题与复习建议由真实检查/成绩/复习数据计算并展示；准备程度与真实成绩的对比按官方口径显示 | E2E + 走查 | `companion/readiness.ts`、`components/companion/Confidence.vue`、`/features` |
| M3 | AC-PRC-09 | P0 | 代码题：在编辑器中写代码 → 运行/测试 → 查看测试结果与预览；失败显示具体错误；首次沙箱运行时下载需有明确提示/同意；通过结果保存 | E2E | `components/sandbox/*`、`components/assessments/code/*`、`companion/useCodeExercise.ts`；README L46 |
| M3 | AC-PRC-10 | P0 | 进入检查/考试流程：按官方规则在作答前隐藏笔记与助手（关闭状态），提交后恢复；作答过程中不出现答案泄露 | E2E + 走查 | `/how-it-works`；`pages/app/check.vue`、`companion/quiet-ai.ts` |
| M3 | AC-PRC-11 | P0 | 模拟检查中刷新/断网/提交失败：可恢复或重试；不重复计分、不丢已作答内容 | E2E | DEV-33 §5.7、§8 |
| M3 | AC-PRC-12 | P0 | 成绩视图：录入/编辑分数、按官方权重计算、显示目标分数所需剩余成绩；变化同步到 Today、Grades 与准备程度；刷新保留 | E2E | `components/companion/grades/View.vue`、`companion/grades.ts`、`/features` |

---

## AC-PLN 学习计划、任务和日历（DEV-33 §5.8）

| 切片 | 编号 | 优先级 | 验收标准（操作/输入 → 预期结果） | 验证方式 | 基准/来源 |
|---|---|---|---|---|---|
| M3 | AC-PLN-01 | P0 | 打开 Today 查看今日计划与每日安排：内容来自真实数据；完成、跳过、延后一项后计划同步更新 | E2E | `companion/plan.ts`、`today/Plan.vue`、`today/Week.vue` |
| M3 | AC-PLN-02 | P0 | 切换周计划/月计划：显示学习时段与学习目标；编辑可用时间/目标后计划可调整并保存 | E2E | `companion/week-plan.ts`、`components/companion/calendar/{WeekGrid,Month}.vue` |
| M3 | AC-PLN-03 | P0 | 日历（月/周/列表视图）显示课程、任务、截止日期、复习、考试；点击任意条目打开对应对象；日期导航与视图切换可用 | E2E | `pages/app/calendar.vue`、`components/companion/calendar/*` |
| M3 | AC-PLN-04 | P0 | 任务列表与任务看板：新建、编辑、完成、延期、拖拽移动、删除；官方字段（状态、优先级、所属课程、清单/子项等）可设置并持久化 | E2E | `pages/app/tasks/*`、`components/companion/tasks/*`、`companion/tasks.ts` |
| M3 | AC-PLN-05 | P0 | 截止日期与考试信息的新建、修改、删除（日期、时间、所属课程、类型等）真实生效；Today、Due、Calendar 与课程页显示一致 | E2E | `components/companion/course/Deadlines.vue`、`DeadlineEditor.vue`、`companion/time.ts` |
| M3 | AC-PLN-06 | P0 | 输入学习目标、考试日期与可用时间后生成/调整学习计划：生成结果保存、可查看与编辑；参数变化后按官方流程重生成/调整 | E2E | `companion/plan.ts`、`companion/week-plan.ts` |
| M3 | AC-PLN-07 | P0 | 修改时区、日期格式与重复安排：界面日期/时间按新设置正确换算显示；重复任务/课程/复习按规则出现在正确日期 | E2E | `components/companion/settings/Preferences.vue`、`companion/time.ts` |
| M3 | AC-PLN-08 | P0 | 准备今天/本周/即将到期/已逾期的内容：四种状态在界面有明确区别；逾期项按官方样式显示并可执行延后/完成等修复动作 | E2E + 走查 | `components/companion/today/{Due,Week}.vue`、`DeadlineClass.vue` |
| M3 | AC-PLN-09 | P1 | 设置提醒/通知开关：保存生效；按官方支持的通道触发（浏览器/站内）；通道不可用时明确说明，不静默失败 | 走查 + E2E | `settings/Preferences.vue`、`companion/notify*`、`/features` |

---

## AC-SRC 搜索、导入和第三方资源（DEV-33 §5.9）

| 切片 | 编号 | 优先级 | 验收标准（操作/输入 → 预期结果） | 验证方式 | 基准/来源 |
|---|---|---|---|---|---|
| M4 | AC-SRC-01 | P0 | 用快捷键或入口打开全局搜索，输入关键词：搜索课程、课时、内容块、笔记、文档、资料等官方覆盖内容；结果分组显示；idle/short/loading/slow/ready/empty/failed 状态与官方行为一致；最近搜索可复用；失败可重试（口径见 R7；Operator 已确认（2026-12-25，@trigger 代裁，来源 `01a2ad39`）） | E2E | `components/shell/SearchPalette.vue`、`composables/useSearch.ts`；`/features` |
| M4 | AC-SRC-02 | P0 | 点击搜索结果：跳转到原始内容并定位到相关位置（课程/页面/内容块/幻灯片/录音时间点等）；目标内容可读（口径见 R7；Operator 已确认（2026-12-25，@trigger 代裁，来源 `01a2ad39`）） | E2E | `components/shell/SearchResultRow.vue`、`useSearch.ts` |
| M4 | AC-SRC-03 | P0 | 切换搜索范围/过滤条件：结果随范围变化与官方一致；无结果时显示官方空状态（口径见 R7；Operator 已确认（2026-12-25，@trigger 代裁，来源 `01a2ad39`）） | E2E | `useSearch.ts`、`SearchPalette.vue` |
| M4 | AC-SRC-04 | P0 | 逐一上传官方支持的资料类型（PDF、Word、PowerPoint、Excel、纯文本、Markdown、HTML、图片、音频、视频）：可上传、解析、预览/下载；HTML 经服务端纯文本提取后作为 `text/plain` 资料保存（不提供同源 HTML 预览/脚本执行，口径见 R5）；SVG、仅脚本/无可读正文的文件与不支持的格式给出明确拒绝原因且不产生条目。解析在消费点取证（课程提案/对话读材料/引擎 ingest），不要求上传响应返回解析结果 | E2E | `components/materials/*`、`components/companion/create/PhotoImport.vue`、`companion/imports/*` |
| M4 | AC-SRC-05 | P0 | 导入网页链接与链接内容：保存标题、图片、正文/摘要并可在界面打开；无效链接与私有/本地地址按官方安全规则拒绝并提示 | E2E + 抓包 | `companion/imports/links.ts`、`components/companion/links/*`；README L45 |
| M4 | AC-SRC-06 | P0 | 从文件夹/多份资料导入：一次导入多份资料并正确归入课程或笔记，来源可追溯 | E2E | `components/materials/DropBar.vue`、`companion/create/AttachmentChip.vue` |
| M4 | AC-SRC-07 | P0 | 打开 Integrations 设置页：按官方分组与清单显示全部集成的入口、名称与说明（Moodle、Google Classroom、Timetable link、Google Calendar/Drive/Docs、Notion、Obsidian、Dropbox、YouTube、Khan Academy、Coursera、Quizlet、ChatGPT/Claude、OpenRouter/自有 key、Telegram、WhatsApp、Gmail 等，以 `integrations.json` 为准）；无缺失条目 | 代码对照 + 走查 | `exported/i18n/locales/en/integrations.json`、`components/companion/settings/*` |
| M4 | AC-SRC-08 | P1 | 使用 Operator 本人账号/授权逐一连接官方集成并执行核心动作（OAuth、粘贴链接、粘贴导出文本、导入 zip、提供 Moodle key/SSO 等）：成功连接后真实导入/同步/导出对应数据（Moodle 课程/文件/截止/成绩；Classroom 课程与作业；Drive 选定文件；Calendar 订阅；Notion 页面/截止；Quizlet 卡片等） | 实网 + 走查 | `companion/google/*`、`companion/imports/{classroom,links,notion,quizlet}.ts`、`components/companion/create/{MoodlePick,IcsForm,ForwardAddress}.vue` |
| M4 | AC-SRC-09 | P0 | 对任一集成模拟未授权、认证失败、令牌过期、服务不可用、网络失败：显示清楚的错误提示，保留入口，可重新连接/重试；不删除入口、不静默失败、不伪造成功 | E2E（mock 外部失败） | DEV-33 §5.9；`integrations.json` 错误文案 |
| M4 | AC-SRC-10 | P0 | 查看集成连接状态（未连接、已连接、工作中、已检查时间、等待首次检查、停止工作等）并可手动 "Sync now"；按官方节奏自动同步（如 Moodle 定时拉取）（口径见 R8：M4 判定 = 连接状态词表 + 手动 Sync now，含失败态与重试；「按官方节奏自动同步」属 v2/后续，规格见 R8.3） | E2E + 走查 | `integrations.json` 状态与 `hub` 文案；`/features` |
| M4 | AC-SRC-11 | P0 | 导入数据带来源标记；重复导入同一来源不产生重复课程/文件/截止日期，按官方规则更新已有对象 | E2E | `integrations.json` `imp` 文案；`companion/imports/*` |
| M4 | AC-SRC-12 | P0 | 断开集成/撤销授权后停止继续访问与同步；已导入到本地的数据按官方行为保留或明确说明处理结果 | E2E（mock） | `Assistants.vue`、`integrations.json`；§5.9 |
| M4 | AC-SRC-13 | P1 | 邮件转发/粘贴邮件提取日期、Telegram 提醒等官方消息类集成按官方行为可用：给出真实结果；需要外部账号/服务的步骤有明确说明与失败提示 | 实网 + 走查 | `components/companion/create/ForwardAddress.vue`、`integrations.json` `tg`/`gmail` |

---

## AC-EXP 导出、备份和恢复（DEV-33 §5.10）

| 切片 | 编号 | 优先级 | 验收标准（操作/输入 → 预期结果） | 验证方式 | 基准/来源 |
|---|---|---|---|---|---|
| M4 | AC-EXP-01 | P0 | 逐一执行官方支持的导出格式：Word（.docx）、PDF（口径见 R6a：白板「Download as PDF」产出应用内 PDF 文件；页面经官方「Print or save as PDF」打开浏览器打印对话框，由「另存为 PDF」产出 PDF 文件，不要求 Web 端页面生成应用内 PDF 文件）、Markdown、离线课程页面（单文件可离线打开）、闪卡文件（CSV/Anki 文本）、日历文件（.ics）、表格（xlsx 等）；每种导出成功并可打开 | E2E + 走查 | `companion/export/{docx,formats,sheets,text,board,use-export}.ts`、`packages/player/`；`/features` |
| M4 | AC-EXP-02 | P0 | 分别导出课程、课时、笔记、闪卡、学习计划、日历、任务/成绩等：导出内容与页面当前数据一致，无截断或字段丢失 | E2E | 同上；DEV-33 §5.10 |
| M4 | AC-EXP-03 | P0 | 导出离线课程页面后断开自托管服务：在浏览器直接打开该文件仍可阅读课程内容、导航与交互（按官方 player 能力） | 走查 | `packages/player/`；DEV-33 §5.10 |
| M4 | AC-EXP-04 | P0 | 在设置中执行"Back up everything/Download everything"：生成并下载一个 zip，包含所有课程与 My notes（页面 Word+Markdown、白板图片、截止/任务/成绩表格、闪卡 CSV+文本）及软件设置 | E2E | `components/companion/settings/Backup.vue`、`companion/export/bundle.ts`、`settings.json` backup |
| M4 | AC-EXP-05 | P0 | 检查备份包：包含全部业务数据与必要文件（上传文件、附件、录音、白板、页面、聊天、设置与偏好），可完整恢复（延续 DEV-33 §8 对桌面 bundle 不打包原文件的差异要求） | 走查 + 恢复演练 | DEV-33 §8；`bundle.ts` 注释（桌面版排除上传件，自托管须补足） |
| M4 | AC-EXP-06 | P0 | 从备份恢复到同一环境与一个全新环境：恢复后课程、课时、内容块、笔记、白板、闪卡、计划、日历、聊天、成绩、任务、文件与设置与备份时一致；迁移后保持完整 | 往返 | DEV-33 §5.10、§8 |
| M4 | AC-EXP-07 | P0 | 在设置中执行导出全部数据与删除全部数据：删除前有明确后果说明与二次确认；删除后数据不可恢复且各处为空；提示先备份；无专有格式锁定 | E2E + 走查 | `settings.json` delete；DEV-33 §5.10、§11 |
| M4 | AC-EXP-08 | P0 | 模拟导出/备份/恢复中途失败（磁盘满、网络断、刷新）：显示明确错误并可重试；不把半截文件当作成功交付；长时操作显示进度 | E2E | DEV-33 §8 |
| M4 | AC-EXP-09 | P1 | 在手机浏览器执行导出/下载：按官方能力可用，或给出明确限制说明；不出现点击无反应 | 走查 | DEV-33 §3、§4 |

---

## AC-SET 设置和个人资料（DEV-33 §5.11）

| 切片 | 编号 | 优先级 | 验收标准（操作/输入 → 预期结果） | 验证方式 | 基准/来源 |
|---|---|---|---|---|---|
| M4 | AC-SET-01 | P0 | 设置个人资料（头像、姓名、语言、时区、偏好）：保存后立即生效，刷新与换设备一致。头像口径见 R6b（Operator 已确认，2026-12-25，@trigger 代裁，来源 `01a2ad39`）：以姓名首字母头像 + 诚实说明为准，不要求上传头像图片；显示名由 Account → Profile 设置；`avatar_url` 非空提交按 R6c 以 422 明确拒绝 | E2E | `components/companion/settings/Preferences.vue`；`/app/settings`（官方标签） |
| M4 | AC-SET-02 | P0 | 外观、主题、显示与界面设置（亮/暗/系统、阅读设置、侧栏宽度/折叠等官方项）：修改生效并持久化 | E2E | `ThemeSwitch.vue`、`components/reading/ReadingSettings.vue`、`companion/sidebar.ts`、`panel-width.ts` |
| M1 | AC-SET-03 | P0 | 在设置 → AI key 配置自配 AI provider 凭据：选择 provider（OpenRouter / DeepSeek，现有 preset）、录入并更新 key、查看当前生效 provider 与末四位；凭据保存后不回显完整明文、不写入日志；切换到另一已配置 provider 后后续请求使用新 provider；无效凭据报错明确。自定义 OpenAI 兼容端点/模型选择见 AC-SET-11（M4） | E2E + 抓包 + 日志检查 | `overlay/app/pages/app/settings.vue`（keys 节）、`components/account/ApiKeys.vue`、`overlay/shell/src/api/credentials.ts:15`、`:150-170`、`KeyStorage.vue` |
| M1 | AC-SET-04 | P0 | 在设置 → Spending 查看 AI 真实费用：显示来自自配 provider 账本的真实今日费用、按课程费用、最近调用记录；修改单课程与单日消费上限并生效；达到上限阻止后续付费调用并给出明确提示，不静默超支；与 AC-AI-17 一致。托管式 Usage 页见 AC-SET-12（M4） | E2E | `overlay/app/components/companion/settings/Spending.vue`、`overlay/shell/src/api/spend.ts`、`handler.ts:364-366`、`packages/engine/src/llm.ts` `checkBudget` |
| M4 | AC-SET-05 | P0 | 在设置中查看并管理第三方连接、日历、资料等集成：显示状态、可连接/断开/重新授权（与 AC-SRC-07..13 一致） | E2E | `settings.json` tabs/integrations；`components/companion/settings/{Calendar,Assistants}.vue` |
| M4 | AC-SET-06 | P0 | 设置内提供数据导出、备份、恢复与删除入口并可用（详见 AC-EXP-04..07） | E2E | `Backup.vue`、`settings.json` |
| M4 | AC-SET-07 | P0 | 通知与提醒设置保存并生效（浏览器/站内官方通道）；不支持的通道明确说明 | E2E | `settings/Preferences.vue`；`notifications` |
| M4 | AC-SET-08 | P0 | 对照官方设置标签（Usage、Preferences、Integrations、Account、Plan & billing、API keys、Team）检查：全部官方设置项、说明与状态提示存在，且每项有真实效果或真实状态；不得以桌面 overlay 的 3 项（AI key/Spending/Preferences）作为完整设置页 | 代码对照 + 走查 | `exported/i18n/locales/en/settings.json` L5–12；`overlay/app/pages/app/settings.vue` L9–13（桌面子集反例） |
| M4 | AC-SET-09 | P0 | 账户操作：Sign out 生效并清除会话；"Delete account"在自托管中对应删除 Operator 的全部数据并真实执行（有确认与后果说明） | E2E | `settings.json` signOut/delete；DEV-33 §5.11 |
| M4 | AC-SET-10 | P0 | 偏好开关（Quiet AI、Make me try first、Share my results with my class 等官方项）：前两项真实改变 AI 行为；Share 项在单用户状态下显示真实状态（无班级可分享，不发送任何数据），不伪造共享 | E2E + 走查 | `settings/Preferences.vue`、`companion/quiet-ai.ts`、`settings.json` prefs |
| M4 | AC-SET-11 | P0 | 配置自定义 OpenAI 兼容 provider：在完整设置页录入 base URL、模型（fast/smart）与凭据，显示当前生效 provider 与模型；切换后后续请求发往新 endpoint/模型；保存后不回显完整凭据、不写入日志；无效配置报错明确；禁止 `bilimind` 官方 provider | E2E + 抓包 + 日志检查 | 架构 §5 `custom` provider、§8 Phase 1；`overlay/shell/src/api/credentials.ts:15`、`:161-170`（现仅 preset）、`packages/engine/src/config.ts:94`（`base_url` 需接入） |
| M4 | AC-SET-12 | P0 | 设置 → Usage 显示真实自托管用量：`/companion/usage` 返回来自本地账本的真实数据（不再恒为 0 占位）；今日/本周费用与按阶段分布与 Spending 账本一致；展示真实自托管状态，不展示虚假官方套餐/额度或伪造 credits（与 AC-SU-10 一致） | E2E + 走查 | `exported/app/components/companion/settings/Usage.vue`、`companion/usage.ts`、`overlay/shell/src/api/handler.ts:340-343`（当前全 0 占位）；架构 §8 Phase 1 |

---

## AC-AI 全部 AI 能力（DEV-33 §6）

> 说明：本节从能力类别验收；与各功能域 AC 重叠处，以本节做"入口清单完整性 + 真实执行 + 结果保存"的汇总验收。

| 切片 | 编号 | 优先级 | 验收标准（操作/输入 → 预期结果） | 验证方式 | 基准/来源 |
|---|---|---|---|---|---|
| M2 | AC-AI-01 | P0 | 产出官方 Web UI 全部 AI 入口清单（按钮、菜单项、命令、快捷动作、对话动作）；逐项触发：均真实调用自配模型并产出结果；装饰按钮、固定回复、模拟结果数量为 0 | 代码对照 + E2E + 抓包 | DEV-33 §6；`exported/app/companion/ai/*`、`components/companion/ai/*` |
| M2 | AC-AI-02 | P0 | 通用 AI 聊天与多轮对话：发送问题 → 流式/加载状态 → 回答完整显示 → 继续追问保持上下文；失败可重试 | E2E | `pages/app/ask.vue`、`chat/[[id]].vue`、`ask/asker.ts` |
| M2 | AC-AI-03 | P0 | 基于个人资料与课程资料的问答、检索、引用与来源定位：回答带引用并可定位；资料未覆盖时明确说明（如 "Beyond your files" 行为） | E2E | `ask/grounding.ts`、`ask/prompt.ts`；`docs/DEVELOPERS.md` L51–56 |
| M2 | AC-AI-04 | P0 | 资料解析与提取：上传/粘贴资料 → 内容提取、重点提取、考试重点分析、任务提取、日期提取（如粘贴公告/大纲/考试时间表 → 建议日期需用户确认后才写入） | E2E | README L27；`companion/capture.ts`、`proof/*`、`components/companion/CaptureSheet.vue` |
| M2 | AC-AI-05 | P0 | 从学习目标生成课程方案、学习路径、学习计划与截止日期：结果真实显示、可编辑、可确认创建 | E2E | `companion/create.ts`、`ai/propose.ts`、`companion/plan.ts` |
| M2 | AC-AI-06 | P0 | 对课程、课时、单个内容块执行生成、改写、扩写、重写、重新生成：每项真实生效并保存，可恢复历史或再次生成 | E2E | `ai/make.ts`、`lessons/{writer,routes,revisions}.ts`、`editor/RewriteDialog.vue` |
| M2 | AC-AI-07 | P0 | 生成笔记、页面、闪卡、练习、测验、评分标准、项目任务与学习建议：每类结果真实创建、可打开、可编辑、可保存 | E2E | `ai/made.ts`、`ai/actions.ts`、`notes/actions.ts`、`companion/checks.ts` |
| M3 | AC-AI-08 | P0 | 判分/反馈覆盖官方题型（选择题、填空题、简答题、论述题、代码题、项目题、口语题，以官方支持能力为准）：给出得分/反馈/通过状态；支持自动追问、继续提问、重新评分；判分失败明确说明（口语题判分依赖语音服务，随 AC-CRT-13/M5 验收；M3 覆盖其余题型） | E2E | `lessons/grading.ts`、`components/assessments/*`、`companion/grades.ts` |
| M3 | AC-AI-09 | P0 | 对照课程资料分析笔记遗漏、检查理解程度：输出带可定位引用；无足够资料时不编造引用 | E2E | `doc/gap.ts`、`proof/notes-ai.ts` |
| M2 | AC-AI-10 | P0 | 生成思维导图、知识图谱、白板内容与结构化学习内容：结果真实写入对应模块（白板对象/思维导图/笔记/课程结构）并可编辑 | E2E | `ai/graphic.ts`、`board/{ai,mindmap}.ts` |
| M2 | AC-AI-11 | P0 | 生成教学示意图、SVG、3D 示意场景及其他官方可视化：在对话或页面中渲染，可保存、重开可见 | E2E + 走查 | `components/companion/ai/{Graphic,Scene}.vue`、`ask/drawing.ts` |
| M5 | AC-AI-12 | P1 | 生成并保存真实课程插图/图片：在配置了支持图像生成的 provider 时产出真实图片文件并嵌入保存；仅配文本模型时明确说明不可用原因并允许配置支持模型，不以占位图/假图冒充 | E2E + 走查 | `components/blocks/IllustrationBlock.vue`、`composables/useIllustration.ts`；DEV-33 §6、README L34 |
| M2 | AC-AI-13 | P0 | 在 AI 对话中要求执行动作（创建课程、课时、笔记、闪卡、白板、任务、截止日期）：对应对象真实创建并落库，重新打开存在；失败有错误与重试 | E2E | `ai/ActionCard.vue`、`ai/actions.ts`、`ai/made.ts` |
| M5 | AC-AI-14 | P1 | 朗读、句子高亮、听力、口语、对话、角色扮演与跟读练习（官方支持范围内）：播放真实音频/语音，高亮与播放同步；口语/角色扮演可录音或交互并保存结果；TTS 不可用时明确说明 | E2E + 走查 | `packages/engine/src/tts-edge.ts`、`blocks/{AudioBlock,SpeakingBlock,DialogueBlock}.vue`、`components/companion/recording/*`；`/features` 格式清单 |
| M5 | AC-AI-15 | P1 | 录音转写、语音输入、口头讲解转文字、课堂录音/音频转文字：请求浏览器麦克风权限 → 录音保存 → 显示转写进度 → 结果可编辑、可搜索、可重开；中断后可从已有进度继续或重试 | E2E + 走查 | `companion/transcribe/index.ts`、`companion/native/recorder.ts`、`components/companion/recording/{Transcript,ExplainAloud}.vue`；DEV-33 §5.4、§6 |
| M5 | AC-AI-16 | P1 | 图片识别、图片理解、基于图片的问答与图片内容导入：多模态 provider 下真实返回基于图片内容的回答/导入结果；文本模型下明确拒绝并说明原因（如课表照片，README L34），不伪造识别结果 | E2E + 走查 | `components/companion/create/PhotoImport.vue`、`ai/attach.ts`；README L34 |
| M1 | AC-AI-17 | P0 | AI 费用统计与可设置使用上限（与 AC-SET-04 的 M1 口径一致）：每次付费调用计入本地账本，设置 → Spending 可见今日/按课程/最近调用费用；修改单课程/单日上限生效；超出上限阻断并提示；托管式 Usage 页见 AC-SET-12（M4） | E2E | `overlay/app/components/companion/settings/Spending.vue`、`overlay/shell/src/api/spend.ts`、`packages/engine/src/llm.ts` `checkBudget` |
| M2 | AC-AI-18 | P0 | 对各类 AI 生成结果（课时块、笔记、闪卡、测验、白板对象、可视化、学习计划）执行保存 → 重新打开 → 编辑 → 重新生成 → 参与后续学习流程（搜索/检查/复习）：全部可用，无"只显示不落盘" | E2E | DEV-33 §6；各模块 AC |
| M1 | AC-AI-19 | P0 | 全部 AI 功能在 Operator 配置的模型服务下工作：不使用 BiliMind 官方账号、官方免费额度、订阅或官方 AI 服务；provider 可替换（M1：DeepSeek / OpenRouter preset 之间切换；自定义兼容端点见 AC-SET-11/M4）且切换后可用 | 抓包 + E2E | DEV-33 §6；`overlay/shell/src/api/ai.ts`、`companion/openrouter.ts`、`overlay/shell/src/api/credentials.ts:15` |
| M2 | AC-AI-20 | P0 | 模拟 AI 故障（无 key、错误 key、超时、限流、内容拒绝、模型不支持该能力）：显示明确错误类别与可操作重试；不写入假结果；已有内容不丢、不损坏 | E2E（mock provider） | DEV-33 §6、§8 |

---

## AC-HOST 官方特殊能力（DEV-33 §7）

| 切片 | 编号 | 优先级 | 验收标准（操作/输入 → 预期结果） | 验证方式 | 基准/来源 |
|---|---|---|---|---|---|
| M1→M5 | AC-HOST-01 | P0 | 跨设备数据一致性：桌面、平板、手机浏览器访问同一实例得到相同数据、学习进度、设置与学习状态；任一端写入后另一端刷新/重连一致；模拟并发写入不出现分裂、重复、丢失或静默覆盖 | 往返 + 多设备 + 并发 E2E | DEV-33 §3、§7、§8；README L32 |
| M4 | AC-HOST-02 | P0 | 全站完整搜索与定位到源位置（详见 AC-SRC-01..03；口径见 R7；Operator 已确认（2026-12-25，@trigger 代裁，来源 `01a2ad39`）） | E2E | DEV-33 §7；`SearchPalette.vue` |
| M4 | AC-HOST-03 | P0 | 备份与恢复（详见 AC-EXP-04..07），含文件等必要数据 | 往返 | DEV-33 §7、§8 |
| M4 | AC-HOST-04 | P0 | 日历订阅：在设置/日历中生成个人日历链接（`.ics`），加入 Google/Apple/Outlook 作为"从 URL 添加"后能读到课程、截止日期、计划；数据变化后订阅内容更新；"Make a new link"后旧链接立即失效；第三方日历中的改动不回写；入口与说明文案保留 | E2E + 走查（真实日历客户端或 ICS 抓取校验） | `components/companion/settings/Calendar.vue` L1–14、`settings.json` calendar；DEV-33 §7 |
| M4 | AC-HOST-05 | P1 | Google Drive、Google Classroom、Moodle 与其他官方支持的第三方连接：使用 Operator 本人账号/授权可真实连接并导入对应数据；未授权/失败有明确提示与重试（详见 AC-SRC-07..12） | 实网 + 走查 | `companion/google/*`、`companion/imports/*`、`integrations.json`；DEV-33 §7 |
| M5 | AC-HOST-06 | P1 | 官方存在的课程公开页、只读页、分享页及其他单用户可访问页面形式：入口存在，按要求生成/打开本人内容的只读页面并显示正确内容；不要求真实多人协作 | 走查 + E2E | DEV-33 §7；官方公开页/路由引用 |
| M5 | AC-HOST-07 | P1 | 朗读与口语功能真实可用并保存结果（详见 AC-AI-14） | E2E + 走查 | DEV-33 §7；README L32 |
| M5 | AC-HOST-08 | P1 | 图片生成、课程插图与视觉内容生成真实可用并保存（详见 AC-AI-11/12） | E2E + 走查 | DEV-33 §7 |
| M5 | AC-HOST-09 | P1 | 录音转写、语音输入与口头讲解转文字真实可用（详见 AC-AI-15） | E2E + 走查 | DEV-33 §7 |
| M5 | AC-HOST-10 | P1 | 图片与多媒体资料理解真实可用（详见 AC-AI-16、AC-SRC-04） | E2E + 走查 | DEV-33 §7 |
| M5 | AC-HOST-11 | P0 | 对 README "Not here" 9 项逐项核对并给出通过证据：跨设备同步（AC-HOST-01）、移动端（手机浏览器完整流程，AC-DEL-07）、classes（班级数据与单用户状态，AC-SU-09/AC-SRC-08）、Moodle（AC-SRC-08/AC-HOST-05）、timetable links（日历链接导入课表，AC-SRC-08/AC-PLN）、朗读与口语（AC-AI-14）、全站搜索（AC-SRC-01..03）、备份（AC-EXP-04..06）、零配置 AI（自托管等价：Operator 自配模型服务可完成全部 AI 功能，AC-AI-19/AC-SET-03）；9 项无缺项、无占位 | 对照表走查 | `README.md` L30–34；@trigger 派单评论 |

---

## AC-DATA 数据完整性与长期使用（DEV-33 §8）

| 切片 | 编号 | 优先级 | 验收标准（操作/输入 → 预期结果） | 验证方式 | 基准/来源 |
|---|---|---|---|---|---|
| M1→M5 | AC-DATA-01 | P0 | 清单化确认以下对象全部持久化在自托管存储：课程、课时、内容块、练习、答案、成绩、笔记、文档、白板、闪卡、聊天记录、文件/附件/录音、设置与偏好 | 往返 + 存储检查 | DEV-33 §8 |
| M1→M5 | AC-DATA-02 | P0 | 对每类对象执行生命周期矩阵：写入 → 刷新页面 → 关闭浏览器重开 → 退出重新登录 → 重启服务 → 升级版本（含数据迁移）；每一步后数据与学习进度一致，无丢失、无回退 | 往返矩阵 | DEV-33 §3、§8 |
| M3 | AC-DATA-03 | P0 | 两台设备先后/并发编辑同一对象（如任务、笔记、白板、进度）：不出现分裂副本、重复记录或丢失。并发写按定义策略处理（口径见 R4；Operator 已接受，2026-12-24，DEV-76）：文档正文与白板经 Yjs CRDT 合并（双方编辑都保留）；行字段按字段级合并（不同字段互不覆盖）；同一行同一字段并发按到达顺序后写胜——两设备在下次同步（focus / online / ≤60s）或刷新后显示同一最终值，被替代的单字段值由用户重新操作恢复（期限类人工修改保留变更记录；卡片复习只接受较新复习；删除拒绝旧副本重建）。不要求版本校验/409、冲突提示或行级历史 UI | E2E 并发 + 走查 | DEV-33 §8；PRD §8；`m3a-ac-rulings.md` §9（R4） |
| M4 | AC-DATA-04 | P0 | 上传文件、附件与录音在刷新、重登、重启后仍存在，且可下载或预览；可迁移存储目录后仍可访问 | 往返 | DEV-33 §8 |
| M2→M5 | AC-DATA-05 | P0 | 触发课程生成、AI 对话、长文本生成、录音转写、图片生成等耗时操作：显示真实进度/处理中状态；失败显示明确原因并允许重试；已完成结果不无故丢失 | E2E + 走查 | DEV-33 §8 |
| M4 | AC-DATA-06 | P0 | 备份包含完整业务数据和必要文件；恢复到备份时环境后，产品状态与备份时一致（含设置与偏好） | 往返 | DEV-33 §8；AC-EXP-05/06 |
| M4 | AC-DATA-07 | P0 | 执行一次版本升级：升级前自动或提示备份；升级后数据迁移完成、可正常登录使用；升级失败可回滚到上一版本且数据完好（发布前须声明回滚路径） | 往返演练 | DEV-33 §8；CLAUDE.md gate 7 |
| M4 | AC-DATA-08 | P0 | 模拟磁盘满/写入失败/存储损坏：界面出现可见错误与恢复建议；不静默丢数据、不返回虚假成功 | 故障注入 E2E | DEV-33 §8 |
| M1 | AC-DATA-09 | P0 | 退出登录后：后退/直达受保护页面被拦截，无法在浏览器中继续查看已登录数据；登录后数据完整 | E2E | DEV-33 §3、§8 |
| M4 | AC-DATA-10 | P0 | 执行删除全部数据后检查存储与界面：业务数据与文件无残留、各模块为空；界面说明备份文件由用户自行保管 | E2E + 存储检查 | DEV-33 §5.10、§8 |

---

## AC-DEL 完成与交付（DEV-33 §9）

| 切片 | 编号 | 优先级 | 验收标准（操作/输入 → 预期结果） | 验证方式 | 基准/来源 |
|---|---|---|---|---|---|
| M5 | AC-DEL-01 | P0 | 检查交付物：是基于 BiliMind 官方仓库移植开发、沿用 `exported/` 官方 Web UI 的自托管 Web 成品；不是重制相似产品、桌面移植、静态原型或半成品 | 仓库/代码审查 + 走查 | DEV-33 §2、§9 |
| M5 | AC-DEL-02 | P0 | 官方 Web UI 的所有页面、路由、入口与交互存在（AC-UI-01 通过） | 代码对照 + 走查 | DEV-33 §9 |
| M5 | AC-DEL-03 | P0 | 官方 Web UI 的所有单用户学习功能真实可用（AC-HOME/CRS/CRT/CHAT/NOTE/BRD/PRC/PLN/SRC/EXP/SET 全通过） | 汇总验证报告 | DEV-33 §9 |
| M5 | AC-DEL-04 | P0 | 官方 Web UI 的所有 AI 功能真实可用并能保存结果（AC-AI 全通过或 P1 项有据可查 unknown） | 汇总验证报告 | DEV-33 §9 |
| M5 | AC-DEL-05 | P0 | 官方白板的全部单用户功能真实可用并持久保存（AC-BRD 全通过） | 汇总验证报告 | DEV-33 §9 |
| M5 | AC-DEL-06 | P0 | 搜索、导入、第三方连接、导出、备份和恢复真实可用（AC-SRC/EXP/HOST 相关项通过） | 汇总验证报告 | DEV-33 §9 |
| M5 | AC-DEL-07 | P0 | 在电脑浏览器与手机浏览器各完整走通一次端到端流程：登录 → 创建课程 → 学课时 → 做检查/复习 → 记笔记/白板 → 安排任务/日历 → 搜索 → 导出/备份；全程无阻断、无假控件 | 走查 + E2E | DEV-33 §3、§9 |
| M5 | AC-DEL-08 | P0 | 用户数据完全由 Operator 控制，不依赖 BiliMind 官方业务服务（AC-SU-04..07、AC-DATA 通过；抓包审计 0 官方业务请求） | 抓包 + 审计 | DEV-33 §3、§9 |
| M5 | AC-DEL-09 | P0 | 全站不存在假按钮、占位页面、模拟功能、空实现、缺失入口、功能降级或未说明缺失；任何与官方不一致只允许源于官方本身不存在、第三方服务不可用或设备不支持，并有明确状态提示，不得是开发方主动删减或替代 | 审计 + 走查 | DEV-33 §4、§9；AC-UI-07 |
| M5 | AC-DEL-10 | P0 | 来源与许可证合规：保留 AGPL-3.0、上游版权与许可证文件；修改过的文件按要求标注；不宣称官方 BiliMind 产品 | 文件审查 | DEV-33 §2、§3；`LICENSE` |
| M5 | AC-DEL-11 | P0 | 交付可部署成品：在干净环境按仓库文档完成部署、配置（环境变量示例不含密钥）、升级、备份与恢复；文档步骤经实际执行验证 | 走查 + 重新部署演练 | DEV-33 §9 |
| M5 | AC-DEL-12 | P0 | 验收证据完整：每个 AC 有结果与证据（操作/输入、实际输出、截图/录屏/日志/测试链接）；`unknown` 项写清获取方式；无"未验证即通过" | 文档检查 | 团队 Truth protocol；DEV-33 §9 |
| M5 | AC-DEL-13 | P0 | 所有"完成"声明基于真实运行与测试；不出现仅凭代码存在推断通过、不出现伪造测试结果或数据 | 抽查复验 | 团队 Truth protocol |

---

## 验收记录模板（执行时逐条填写）

| AC 编号 | 切片 | 结果（通过/失败/unknown） | 验证环境（版本/设备/浏览器） | 操作/输入 | 实际结果 | 证据（截图/日志/测试/抓包链接） | 备注（未知原因与获取方式） |
|---|---|---|---|---|---|---|---|
| AC-XXX-00 | M? | | | | | | |
