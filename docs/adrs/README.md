# Architecture Decision Records

Append-only history of consequential decisions. Filing rules live in the `adr` skill; the short version: within a day of the decision, good AND bad consequences, supersede instead of edit.

| # | Title | Date | Status | Tags |
|---|---|---|---|---|
| [ADR-001](001-self-hosted-web-architecture.md) | 自托管 BiliMind Web 采用同源 Node 宿主（方案 A） | 2026-12-23 | Accepted | architecture, self-hosted, auth, external-services |
| [ADR-002](002-global-search-entry-shell-search-palette.md) | /app 全局搜索采用官方 ShellSearchPalette，⌘/Ctrl+K 归全局搜索 | 2026-12-25 | Accepted | search, frontend, ux, ac-ruling |
| [ADR-003](003-html-material-upload-plain-text-extraction.md) | HTML 资料上传走服务端纯文本提取（R5） | 2026-12-25 | Accepted | security, upload, materials, product |
| [ADR-004](004-operator-pr-merge-delegation.md) | Operator 将 PR 审批与合并执行授予 NIGHTSHIFT（长期授权） | 2026-12-24 | Accepted | process, governance, ci |
| [ADR-005](005-m3a-acceptance-rulings-board-tools.md) | M3-A 验收口径裁定（R1–R3c）：官方 exported UI 为基准，补齐白板增量工具 | 2026-12-24 | Accepted | product, ac-ruling, board, notes |
| [ADR-006](006-concurrent-write-row-merge-policy.md) | 跨设备并发写策略：文档 CRDT 合并、行字段级合并、同字段后写胜（R4） | 2026-12-24 | Accepted | data, concurrency, sync, ac-ruling |
| [ADR-007](007-m4b-page-pdf-and-avatar-rulings.md) | M4-B 页面 PDF 走浏览器打印；头像首字母 + 诚实说明，`avatar_url` 非空 422（R6） | 2026-12-25 | Accepted | product, export, avatar, ac-ruling |
| [ADR-008](008-m5-model-capability-boundary.md) | M5 能力边界：仅读图 + 语言模型；TTS / STT / 图像生成按未配置态验收（Q3） | 2026-12-25 | Superseded（by ADR-009） | ai, capabilities, m5, ac-ruling |
| [ADR-009](009-q3-capability-boundary-m5-acceptance.md) | Q3 能力边界：仅语言模型 + 读图；TTS / STT / 图像生成按未配置态验收（M5 P1） | 2026-12-25 | Accepted | ai, capabilities, acceptance, external-services |
| [ADR-010](010-ac-src-10-auto-sync-v2-ruling.md) | AC-SRC-10 口径收窄：M4 = 状态词表 + 手动 Sync now，后台自动同步移入 v2（R8） | 2026-12-25 | Accepted | product, integrations, ac-ruling, sync |
| [ADR-011](011-b1-exported-zero-modification-overlay-migration.md) | B-1 裁定：`exported/` 零改动 — 5 个官方文件迁入 `overlay/`，`exported/` 还原上游 `5899658`（方案 A） | 2026-12-25 | Accepted | architecture, compliance, exported, ac-ruling |
