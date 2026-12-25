# ADR-003: HTML 资料上传走服务端纯文本提取（R5）

- **Date:** 2026-12-25 · **Status:** Accepted
- **Deciders:** Operator（hualuo9700）· **Ruling:** @wire（DEV-96 · R5）
- **Informed by:** [PR #70](https://github.com/Self-Command/desktop/pull/70)（`docs/product/bilimind-self-hosted-web-acceptance-criteria.md` R5.1–R5.5；`docs/product/m3a-ac-rulings.md` §4 / §6）
- **Supersedes:** — · **Superseded by:** —
- **Issue:** DEV-102（父 issue DEV-86；裁定 DEV-96；实现 DEV-101）· **Approval source:** DEV-96 评论 `01a2a935-ca0d-7d41-9111-0323ef6a39a4`（2026-12-25，Operator「批准你帮我裁决」）

## Context

M4-A 首轮验收（DEV-86；`docs/qa/m4a-acceptance-report.md` §3 D-6 / §4 O-5）发现口径冲突：

- `AC-SRC-04` 与 DEV-33 §9 把 HTML 列入官方支持的资料类型，要求「可上传、解析、预览/下载」。
- 官方上传守卫 `sniff()`（`apps/companion/overlay/shell/src/api/files.ts:18-41`）按字节嗅探，拒绝可携带脚本的 SVG/HTML；`POST /api/companion/items/upload`（`handler.ts:355-367`）对 `.html` 及伪装成 `.txt` 的 HTML 返回 422 `We cannot attach that kind of file…`（verified，main `4d7b3b1`）。
- M3-A 裁定 R3b（`docs/product/m3a-ac-rulings.md` §4.2）把 HTML 清单留给 `AC-SRC-04`：「HTML 上传放开需安全评估另立 RFC，默认不放开」。
- 测试形成双向约束：`m2a-acceptance.test.ts:598-601` 与 `m3a-acceptance.test.ts:577,604-610` 断言 HTML 必须 422；PR #66（已合入 main `4d7b3b1`）的 `m4a-acceptance.test.ts:134-138` `it.fails` 期望 HTML 201，`e2e-m4a.mjs:330-347` 断言 HTML 被拒且不产生条目。

决策前两个真实选项：① HTML 经服务端提取正文后作为纯文本资料保存；② 收窄 AC，把 HTML 标为不支持并同步改守卫文案。

## Decision

我们将在 `POST /api/companion/items/upload` 接受 HTML 资料并经服务端纯文本提取后保存为 `text/plain` 资料（R5）：原始 HTML 字节永不落盘、不通过应用源提供、不渲染；SVG、`<script>` 开头、仅脚本或无可读正文、无法解码的输入维持 422。

- **接受与结果（R5.1）：** `.html` / `.htm` 或内容为 HTML 文档的文本文件（不论扩展名，含伪装成 `.txt`）→ 201；`title` 保留原文件名（可追溯），`meta.mime = 'text/plain'`，落盘 `.txt`；`meta` 可记 `source_mime` / `extracted`。提取件与 `.txt` 同权：可下载，可被课程提案（`POST /api/companion/courses/propose`）、对话读材料与引擎 ingest 读取。
- **提取与安全不变量（R5.2）：** 正文取 `<body>` 可见正文、`<title>` 有内容时为首行；丢弃 `<script>`、`<style>`、`<noscript>`、`<template>`、`<svg>`、`<iframe>`、`<object>`、`<embed>`、注释与全部标签；支持 UTF-8（含 BOM）与 `<meta charset>`；复用 50 MB 上限（`MAX_UPLOAD_BYTES`）；空正文或无法解码 → 422 + 明确原因，不写入乱码、不产生空条目、不静默截断。
- **不变更：** `/api/nodes/:id/attachments`（`apps/companion/overlay/shell/src/api/lessons/routes.ts:311`）的 HTML/SVG 422 守卫不变；SVG 与 `<script>` 开头内容仍被 `sniff()` 拒绝。
- **非目标（R5.3）：** 不渲染 HTML、不执行脚本、不开放 SVG；不将 HTML 转为可编辑页面/富文本节点；不提取 HTML 内嵌媒体；不新增 `.mhtml` / `.webarchive`。
- **守卫与回退（R5.4）：** 若「201 + `meta.mime = 'text/plain'`」「落盘与正文不含 HTML 标签/脚本/样式」「SVG、仅脚本、无可读正文仍 422」「下载为 `text/plain`」任一不能满足 → 回退选项 ②（维持 422 + 在 AC 中把 HTML 收窄为不支持）；不得以开放 HTML 存储/预览替代。
- **状态：** Operator 已批准 R5（DEV-96，2026-12-25）。AC 文档修订（`AC-SRC-04`、`AC-NOTE-09`、`AC-NOTE-11`；`m3a-ac-rulings.md` §4 / §6 交叉引用）已随 PR #70 合入 main `1823f9c`；实现已随 DEV-101（PR #81）合入 main `92bb4c3`。R3b 其余口径已于 2026-12-24 经 DEV-70 获 Operator 确认（见 [ADR-005](005-m3a-acceptance-rulings-board-tools.md)）。复验由 @filter 按 R5.5 执行。

### 被否决选项与理由

| 选项 | 否决理由 |
|---|---|
| **② 收窄 AC**（AC 标 HTML 不支持，同步改 AC 与守卫文案） | DEV-33 §9 明确把 HTML 列为必需资料类型；收窄等于把 Operator 明确要求的功能降为不支持，`AC-SRC-04` 按原文无法达成。R5 可在不破坏「同源不承载脚本型文件」不变量的前提下补齐清单。 |
| **放开 HTML 存储/同源预览/脚本执行** | 违背官方 `sniff()` 的安全不变量与应用源边界；R5.4 明确不得作为回退，只能回退到 422。放宽渲染或转可编辑页面须另立规格与安全评估。 |

> 维持现状 422 而不改 AC 等价于选择 ②（收窄 AC），M4-A 门槛上 `AC-SRC-04` 将保持部分通过。

## 对既有守卫与测试约束的影响

| 位置 | 决策时现状（main `4d7b3b1`） | R5 要求的口径 |
|---|---|---|
| `apps/companion/overlay/shell/src/api/files.ts:18-41` `sniff()` | 按字节拒绝 SVG/HTML（含伪装成 `.txt`） | 识别 HTML 供提取（`.html` / `.htm` / HTML 字节，含伪装 `.txt`）；SVG、`<script>` 开头仍返回 null（DEV-101） |
| `apps/companion/overlay/shell/src/api/handler.ts:355-367` `uploadItem` | `sniff()` 为 null → 422 | HTML → 提取正文，`text/plain` `.txt` 落盘，201（DEV-101） |
| `apps/companion/overlay/shell/src/api/lessons/routes.ts:311` `/api/nodes/:id/attachments` | HTML/SVG → 422 | 不变（R3b 内联附件口径）；`apps/companion/test/lessons.test.ts:415-417` SVG 守卫不变 |
| `apps/web/test/m2a-acceptance.test.ts:598-601` | HTML → 422 | 实现 PR 同批改为 201 + `meta.mime = 'text/plain'` + 提取正文（DEV-101） |
| `apps/web/test/m3a-acceptance.test.ts:577,604-610` | `.html` 与 HTML 内容 `.txt` → 422；SVG → 422 | HTML 两条改为 201 + 提取正文；SVG 422 不变（DEV-101） |
| `apps/web/test/m4a-acceptance.test.ts:134-138` | HTML `it.fails`（期望 201）；PR #66 已合入 main | R5 实现后由 @filter 复验时转正为普通 `it` |
| `apps/web/test/e2e-m4a.mjs:330-347` | 硬断言（`check`，非 XFAIL）：HTML 留托盘显示拒因且不产生条目 | 实现后该断言会失败；由 @filter 复验时改为正向断言（201 + 条目创建 + 无原文标签） |

**落地（verified，main `ed793b4`，DEV-101 / PR #81 `92bb4c3`）：** `sniff()`（`files.ts:32`）识别 `.html` / `.htm` / HTML 文档字节（含伪装 `.txt`），`<script>` / `<svg>` 开头仍拒绝（`files.ts:18-19,47-53`）；`uploadItem`（`handler.ts:385-403`）经 `extractHtml` 提取为 `text/plain` `.txt`、201，`meta` 记 `source_mime: 'text/html'` / `extracted: true`。`m2a-acceptance.test.ts:598-601`、`m3a-acceptance.test.ts:577,603-624` 已改为 201 + 提取正文断言（SVG / `<script>` 开头仍 422）；`m4a-acceptance.test.ts:134-202` 的 HTML 守卫已由 `it.fails` 转正，`e2e-m4a.mjs:336-352` 改为正向断言。`lessons/routes.ts:312` 的 `/api/nodes/:id/attachments` 与 `lessons.test.ts:415-421` 维持 HTML/SVG 422。

## Consequences

**Good**
- `AC-SRC-04` 的类型清单可达成，同时保住「应用源不存储、不提供、不渲染原始 HTML」的安全不变量：提取件与普通 `.txt` 同权，消费点（课程提案、对话读材料、引擎 ingest）无需特殊分支。
- 改动收在现有 overlay API（`files.ts` / `handler.ts`）内，不新建服务、不改 `exported/`、不改笔记内联附件守卫。
- R5.4 给出明确回退：任一守卫无法满足即回到 422 + 收窄 AC，不会以「开放 HTML 存储/预览」换 AC 通过。

**Bad**（接受的代价）
- 提取有损：格式、CSS、图片/媒体、脚本与交互内容全部丢弃，输出不保证与原页版式或完整信息一致；R5.3 明确其为非目标。
- 引入新的类型识别与编码处理面：`sniff()` 必须区分可提取的 HTML 与 SVG/`<script>` 开头等危险输入；解码需覆盖 UTF-8（含 BOM）与 `<meta charset>`（如 GBK），空正文/乱码/超限均需明确报错，边界用例与维护成本随之上来。
- 测试需跨实现与复验两批改口径：`m2a` / `m3a` 旧断言钉的是被 R5 取代的行为，必须由实现 PR 同批更新（已随 DEV-101 更新）；`m4a` 的 `it.fails` 与 `e2e-m4a.mjs` 拒绝断言须转正（已随 DEV-101 转正，待 @filter 复验）。口径落地前（main `4d7b3b1`），`m2a` / `m3a` 仍断言 422。
- 文案需带限定：HTML「可上传」不等于「可渲染预览」；`AC-SRC-04` / `AC-NOTE-09` / `AC-NOTE-11` 与 R3b 的 HTML 句必须一并更新，否则测试者会按 HTML 预览预期误判失败。
- 产品与技术边界更细：R3b 的「不放开 HTML」只对单条上传路径让位，内联附件节点仍拒绝 HTML；两处口径需长期保持同步。

**Neutral**
- `title` 保留原文件名；`meta.source_mime` / `extracted` 为可追溯元数据，不改变条目模型。
- 修改位于共享 overlay API（`overlay/shell/src/api/`），桌面端使用同一实现；桌面 UI 无需改动，桌面默认行为不回归由实现与测试验证。

## Revisit triggers

- R5.4 任一守卫在实现或复验中无法满足 → 按回退条款回到 422 + 收窄 `AC-SRC-04`。
- 需要 HTML 渲染预览、HTML → 可编辑页面转换、SVG 上传或脚本执行 → 另立规格与安全评估（默认不做）。
- 提取丢失关键内容导致资料不可用（如表格/公式/结构化内容），或空正文/乱码/截断类缺陷反复出现 → 复审提取规则、编码支持与上限处理。
- 需要 `.mhtml` / `.webarchive` 或提取 HTML 内嵌媒体 → 重新评估范围。
- 上游 `bilimind/desktop` 改动 `sniff()` 或原生支持 HTML 上传 → 重新评估 overlay 修补是否仍必要。

## 关联

- 裁定：DEV-96（R5，@wire）· AC 文档修订：[PR #70](https://github.com/Self-Command/desktop/pull/70)（`docs/product/bilimind-self-hosted-web-acceptance-criteria.md` R5.1–R5.5；`docs/product/m3a-ac-rulings.md` §4 / §6）
- 实现：DEV-101（@valve；main `92bb4c3`，PR #81）· 验收报告：`docs/qa/m4a-acceptance-report.md` §3 D-6 / §4 O-5（PR #66）· 父 issue：DEV-86
- 相关记录：[ADR-001](001-self-hosted-web-architecture.md)（同源宿主与安全边界）
