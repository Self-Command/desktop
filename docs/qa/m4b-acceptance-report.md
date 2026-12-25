# M4 验收报告 B — 导出/备份/恢复、设置与数据可靠性（DEV-87）

- **日期**：2026-12-25
- **验收人**：@filter（独立验收，未参与实现）
- **验收范围**：`docs/product/bilimind-self-hosted-web-acceptance-criteria.md` 中 M4 标签的 25 条 AC：`AC-EXP-01..09`（`AC-EXP-09` 为 P1，单列）、`AC-SET-01/02/06/07/08/09/10/11/12`、`AC-HOST-03/04`、`AC-DATA-04/06/07/08/10`。不含 DEV-86（搜索/导入/集成/文件夹建课）。
- **验收对象**：main `fd57b85c`（在 `6ba65493` 之上含 DEV-99 `fd57b85` 的 M4-A 搜索守卫翻转；本包全部修复：DEV-89 服务端、DEV-90 数据管理 `01194cf`、DEV-92 runbook `4300b61`、DEV-93 M4 UI `46f5b8e`、DEV-94 集成后端、DEV-95 文件夹建课、DEV-101 HTML 提取、**DEV-104 离线课程页导出 `51587b3`、DEV-105 `.ics` 导出 `2eb853a`、DEV-106 导出菜单 UI `6ba6549`、DEV-108 存储失败文案 `02e5ac3`、DEV-111 `avatar_url` 422 `b666cf7`、DEV-107 裁定 `aa989a2`**）+ 本 PR 更新的报告与证据（**不改产品代码、不改测试断言**）。
- **验证阶段**：**M4-B 终验（round 5 / final）**。在 main `fd57b85c` 上整包复跑并收口导出面（DEV-104/105/106）、存储失败文案（DEV-108）与头像/PDF 口径（DEV-107 R6a/R6b/R6c）；前一阶段在 PR #98 上完成的 DEV-106 复验证据保留并已在本轮独立复跑确认。
- **状态声明**：本报告与证据在新 PR 分支 `agent/filter/dev-87-m4b-final-r5` 提交；全部结论基于本机运行（真实 web host + 真实 Chromium + 本地种子/fake provider，无 AI 调用、零花费、零外网）；**无 CI 证据**（未查询也未等待 GitHub Actions；桌面 e2e 以 CI `test (ubuntu-latest)` 为准）。

| 项 | 值 |
|---|---|
| 验证基线（main） | `fd57b85ce16ee4363f15d3c271ded065042cf805`（`test(qa): flip M4-A search guards to the official global search (DEV-99) (#99)`；父 `6ba65493`） |
| 验证分支 | `agent/filter/dev-87-m4b-final-r5`（本 PR，base `main` `fd57b85c`） |
| 构建对象 | `apps/web/dist/main.cjs`（5106 KB）+ `dist/folder-worker.cjs`（5462 KB）+ `pnpm --filter @bilimind/web spa` 生成的 SPA（`apiBase=/api`） |
| API 级回归 | `apps/web/test/m4b-acceptance.test.ts`：**20 passed · 0 expected fail**（无 `it.fails` 残留）；`apps/companion/test/server-export-ui.test.ts`：**10 passed**；`offline-export.test.ts` / `calendar-export.test.ts` 在全 web 套件内通过 |
| 浏览器 E2E | `apps/web/test/e2e-m4b.mjs`：**113 PASS · 0 FAIL · 0 XFAIL**；`apps/web/test/m4b-export-ui-probe.mjs`：**77 PASS · 0 FAIL**；`apps/web/test/e2e-m4b-storage-paths.mjs`：**19 PASS · 0 FAIL**；`apps/web/test/offline-open.mjs`：**13 PASS**；输出见 §7 |
| 全 web 套件 | `pnpm --filter @bilimind/web test`：**16 files · 232 passed + 1 expected fail**（该 expected fail 不属本包：`m3b-acceptance.test.ts` D-15 guard ×1；`m4a-acceptance.test.ts` 原 2 个 expected fail 已由 DEV-99 `fd57b85` 转正）；`pnpm --filter @bilimind/companion test`：**19 files · 307 passed**；`pnpm typecheck` 全工作区（6 个项目）通过 |
| 环境 | Windows 11 Pro for Workstations 10.0.26200 · Node v24.22.2 · pnpm 10.18.1 · Chrome（playwright-core 1.64.1，headless，`channel: chrome`）· 本地种子数据与 fake provider（零花费、零外网）· Docker daemon 不可用 · 无 Operator 真实 provider key |
| 外网核对 | 浏览器仅访问实例源（E2E / 独立探针 / storage-paths 断言 0 次外部请求；离线页 `file://` 打开 0 网络请求）；host 验收日志无 `bilimind.com` / `egress_blocked`；API 套件仅访问 `127.0.0.1` |

## 结论

**本包 M4 门槛：达成。25 条 AC：通过 25 · 部分 0 · 失败 0 · unknown 0**（其中 P1 1 条 `AC-EXP-09` 通过）。全部 10 个缺陷（D-M4B-1..10）均已复验关闭；无新增阻断缺陷。

**终验（round 5 / final，main `fd57b85c`）收口项**：
- `AC-EXP-01/02/03`：导出面 0 缺口。课程页/书架/手机与平板 sheet 提供 `Download offline course page` 与 `Download calendar (.ics)`；截止日期页脚提供单课程 `Calendar (.ics)`；任务视图提供全量 `.ics`。离线页（1,386,423 B 单文件）停服后 `file://` 可打开、可导航、可判分、进度持久化、0 网络/0 控制台错误；`.ics` 与实时数据逐事件一致（单课程 4/4、全量 6/6）；失败（真实 422 `course_empty`/`invalid_request`、404、503 `export_unavailable`、401 重定向）可见错误、无半截文件、可重试。`e2e-m4b` 两条原 XFAIL 已转正为真实下载断言（**0 XFAIL**）。
- `AC-DATA-08`：DEV-108（`02e5ac3`）已入基线。真实上传故障注入返回 DEV-90 `storage_io` 信封 `{code, message, hint, retryable}`，toast 显示 `m4-fault.png didn't upload` + 服务端 `message` + `hint`（`Check the disk and the data directory, then try again.`），无行、无假成功，恢复后重试 201；非存储类 500 保留原有回退文案。次级写路径 19/19 通过（见下）。
- `AC-SET-01`：按 DEV-107 最终口径——页面 PDF 采用浏览器打印对话框即通过（R6a）；头像为首字母 + 诚实说明（R6b，**Operator 待确认**）；非空 `avatar_url` PATCH → 422 且不写入任何字段，`null` 为无操作（R6c）。

**工作正常且证据充分的部分**：页面导出 Word/Markdown/纯文本、白板 PNG/PDF、页面打印 PDF（R6a）、课程 zip（页面 docx+md、xlsx、闪卡 CSV+Anki 文本）、截止日期与任务 CSV/xlsx、官方阅读 archive、离线单文件课程页、单课程与全量 `.ics`，内容与页面/实时数据逐项一致；Full backup → Restore → Delete-all 真实往返（zip 含 manifest/DB/files/config/logs、默认无密钥、永无 master.key；同环境/全新环境恢复；删除后无残留）；`/api/data/*` 规则（401、422 confirm、status、409 并发、迁移与 pre-migration 快照/回滚）；设置 9 标签/深链/诚实单用户态；Usage 真实账本页与 Spending 一致；API keys 自定义 provider 真实保存/校验/不回显；Integrations 20 项 7 组、真实日历订阅生成/轮换/旧链失效；Account 资料（R6b/R6c）、archive、Full backup/Restore/Delete；偏好开关/主题/语言/时区/日期格式/阅读设置/侧栏/提醒/Quiet AI/try-first/Share；Sign out；上传持久化、数据根迁移、写入失败可见且可重试；三个视口导出与布局无阻塞。

## 1. 验证环境与命令（可复现）

```sh
pnpm install --frozen-lockfile
pnpm --filter @bilimind/web spa            # Nuxt 静态构建 -> apps/companion/spa
pnpm --filter @bilimind/web build          # dist/main.cjs (5106 KB) + folder-worker.cjs (5462 KB)
pnpm typecheck                             # 全工作区 6 个项目通过（含 web 与 companion）
pnpm --filter @bilimind/web test           # 16 files, 232 passed + 1 expected fail
pnpm --filter @bilimind/companion test     # 19 files, 307 passed
pnpm --filter @bilimind/web exec vitest run test/m4b-acceptance.test.ts --reporter=verbose   # 20 passed
pnpm --filter @bilimind/companion exec vitest run test/server-export-ui.test.ts --reporter=verbose   # 10 passed
node apps/web/test/e2e-m4b.mjs             # 113 PASS · 0 FAIL · 0 XFAIL；输出与截图写入 docs/qa/m4-b-evidence/
node apps/web/test/m4b-export-ui-probe.mjs # 77 PASS · 0 FAIL（DEV-106 独立探针）
M4B_STORAGE_EVIDENCE_DIR=docs/qa/m4-b-evidence node apps/web/test/e2e-m4b-storage-paths.mjs   # 19 PASS · 0 FAIL（DEV-108 次级写路径）
node apps/web/test/offline-open.mjs        # 13 PASS（断服 file:// 守卫）
```

- **E2E 架构**：`e2e-m4b.mjs` 启动真实 `apps/web/dist/main.cjs`（默认种子样例课程/页面/白板；数据播种全部走真实 API：凭据、spending caps、截止日期、任务、卡片、课程内页面；数据上传走课程 UI），真实 Chromium 驱动桌面 1440×900、平板 768×1024、手机 390×844；下载文件存入 `docs/qa/m4-b-evidence/exports/`。无 AI 调用、零花费、零外网。
- **独立探针（DEV-106）**：`m4b-export-ui-probe.mjs` 另起两个真实 host（常规宿主 + `BILIMIND_TEMPLATE` 缺失的 503 宿主），通过真实 UI 菜单触发离线页/`.ics` 下载：核对实际请求（Bearer、路径、scope）、响应头/`Content-Length`/字节哈希、`filename*` 优先与路径清洗、与 `/api/courses`/`/api/nodes`/`/api/companion/bootstrap` 的逐项内容比对、RFC 5545 解析、真实 422/404/503 与 401 重定向、三端视口，并停服后以 `file://` 打开 UI 下载的离线 HTML。
- **存储失败次级路径（DEV-108）**：`e2e-m4b-storage-paths.mjs` 拦截写接口并以 DEV-90 合同体 `{code, message, hint, retryable}` 响应：API keys 保存/激活/删除、页面自动保存（`storage_full` 可重试恢复 / `storage_corrupt` 只尝试 1 次并停写 / 普通 500 保留离线文案）、白板自动保存与恢复、Account 显示名。
- **XFAIL 约定**：原“缺口守卫”在缺口存在时打印 `XFAIL`、修复后打印 `XPASS` 并失败。两条导出 XFAIL（`.ics` 文件导出、离线课程页）已由 DEV-106 转正为真实下载断言，`xfail()` 辅助函数已移除；本轮确认 `e2e-m4b.mjs` **0 XFAIL**、`m4b-acceptance.test.ts` **0 `it.fails`**。
- **API 套件内容（20 个用例）**：Usage 与账本一致；自定义 provider 契约与密钥卫生；日历 feed 签发/读取/变化/轮换；`/api/data/*` 规则（401、`confirm_required` 422、status、并发 `data_op_in_progress` 409）；真实 delete-all（各模块为空、文件/配置/密钥/备份无残留、日志重置、重启不重新种子、会话保留）；上传持久化与数据根迁移；`/api/data/backup` → job → 下载 zip（manifest/companion.db/files/config/logs、默认无密钥、`include_secrets` 只多 auth/keys、永无 master.key）；同环境 `backup_id` 恢复 + 全新环境 raw zip 恢复；非 zip（`invalid_archive`）与哈希不符（`integrity_failed`）失败路径；备份写入失败 `storage_*` 归因与重试；上传写入失败 `storage_*` 信封；profile/偏好跨重启；非空 `avatar_url` 422（R6b/R6c，DEV-111）；try-first grounding；运维脚本 `backup.sh`/`restore.sh` 往返（shell 可用时）；重启 + 旧 `finish_kind:'none'` 归一化；unversioned → v1 迁移（pre-migration 快照/事件）+ 失败 v2 迁移回滚 + 旧版本可再启动。
- **新增 UI 守卫（10 个用例）**：`apps/companion/test/server-export-ui.test.ts` 覆盖导出路径与 `subject_id` 编码、期望 Content-Type、`filename*` 解码/ASCII 回退/清洗（含 `../` 与控制字符）、服务端错误形状、七个 locale 的 `selfhosted.m4.export.*` 键，以及课程菜单/截止日期/任务页面的入口接线。

## 2. 25 条 AC 判定矩阵

证据约定：`e2e` = `apps/web/test/e2e-m4b.mjs`；`api` = `apps/web/test/m4b-acceptance.test.ts`；`probe` = `apps/web/test/m4b-export-ui-probe.mjs`；`storage` = `apps/web/test/e2e-m4b-storage-paths.mjs`；`offline-open` = `apps/web/test/offline-open.mjs`；截图/导出件位于 `docs/qa/m4-b-evidence/`。判定：通过 / 部分 / 失败。

| AC | 优先级 | 判定 | 证据 | 备注 |
|---|---|---|---|---|
| AC-EXP-01 | P0 | 通过 | `e2e`（✅ final 113 PASS：页面菜单 Word / Markdown / plain text / Print or save as PDF（R6a）；白板菜单 PNG / PDF；课程菜单 `Download this course` + `Download offline course page` + `Download calendar (.ics)`；截止日期 Spreadsheet/CSV/`Calendar (.ics)`；任务 Spreadsheet/CSV/`Calendar (.ics)`；官方 archive zip）；`probe`（77 PASS：课程页/书架卡片与列表/手机与平板 sheet 均提供离线页与 `.ics`；Bearer `fetch` → Blob → `<a download>`；响应头 `text/html; charset=utf-8` / `text/calendar; charset=utf-8`、`attachment` + `filename*`、`no-store`、`nosniff`、`Content-Length` == 下载字节；`filename*` 优先与清洗/回退；截图 29–31、38）；`api`（Full backup zip 含页面/白板/卡片/上传件） | 已覆盖：`.docx`、Markdown、纯文本、页面打印 PDF（R6a）、白板 PNG/PDF、闪卡 CSV+Anki 文本、`.xlsx`、CSV、课程 zip、archive zip、Full backup、**离线单文件课程页**、**`.ics` 日历文件**（单课程与全量）。页面 PDF 按 R6a 以浏览器打印对话框为通过口径；白板 PDF 为应用内真实文件（O-4）。D-M4B-7 关闭 |
| AC-EXP-02 | P0 | 通过 | `e2e`（页面标题+正文与 md/docx/txt 比对；课程 zip 页面 md 含 preview；Cards.csv 含 front/back；Anki txt 含表头与卡片；xlsx 含 `M4 Quiz`；截止日期 CSV/xlsx 含 `M4 Quiz`；任务 CSV 含 `M4 task`；archive zip 含页面/表格/闪卡；`Learning how to learn – calendar.ics` 1,413 B 含 `M4 Quiz`/`M4 task`；全量 `BiliMind – calendar.ics`；离线页 1,386,423 B）；`probe`（`.ics` 逐事件与 `/api/companion/bootstrap` 实时行比对 — 单课程 4/4、全量 6/6，SUMMARY/CATEGORIES/UID 一致，全量含未归属任务与第二课程且单课程不含；离线页 `course.json` 对照 `/api/courses/:id` 与 `/api/nodes/:id`：2/2 lessons、块类型与 payload 逐行一致、quiz prompt 一致、卡片 10/10、9 个 `#bm-assets` 解码字节与源 webp 同 sha256）；`api`（Full backup 恢复后行集、文档、文件一致） | 全部导出格式内容与页面当前数据一致、无截断；课时内容随离线课程页导出（官方 UI 无独立课时导出入口）；日历文件已补齐 |
| AC-EXP-03 | P0 | 通过 | `e2e`（✅ final：课程菜单 `Download offline course page` 真实下载 `Learning how to learn – offline.html` 1,386,423 B — `#bm-assets` data URI、无外链、无 `__BM_COURSE__`）；`probe`（UI 下载的同一 HTML 在 host 停止后经 `file://` 打开：标题/2 topics/内联 hero 图/课时 7 blocks/无预渲染 SVG 的 diagram 走 `Text version`/选择题判 `Correct`/localStorage 进度与刷新保持；0 网络请求、0 控制台/页面错误；截图 37）；`offline-open`（13 PASS，独立 API 导出 → 停服 → `file://`） | 断服务后可读、可导航、可交互，0 外网；D-M4B-7 关闭 |
| AC-EXP-04 | P0 | 通过 | `api`（`POST /api/data/backup {}` → 202 job → 轮询 `ready`/`phase:'done'`/`progress.percent:100`；`result.backup_id` 匹配 `bilimind-backup-<UTC>.zip`、`sha256` 64 hex、`manifest.format='bilimind-backup/1'`/`secrets_included:false`；`GET /api/data/backups` 列出；`GET /api/data/backups/:id/download` → 200 `application/zip`、`Content-Disposition: attachment; filename="<id>"`、sha256 与 job 一致）；`e2e`（Settings → Account `Download full backup` 真实下载 `bilimind-backup-<UTC>.zip`：含 `manifest.json`（format `bilimind-backup/1`、`secrets_included:false`、`sqlite_user_version:1`）、`companion.db`、`files/**.png`、`config/config.json`、`logs/acceptance.jsonl`；不含 `auth.json`/`keys.json`/`master.key`；`/api/data/status` schema 1 / backups 1 / active_job null；官方 archive 另行下载含页面/表格/闪卡；截图 25） | 按 O-11 口径：官方 `Download everything` 是阅读/交换 archive（不含上传件/聊天/设置，文案已明示）；含软件设置的完整备份由 `Full backup` 承接并已实测（D-M4B-4/5 关闭） |
| AC-EXP-05 | P0 | 通过 | `api`（下载 zip 含 `manifest.json` + `companion.db`（integrity_check ok、user_version 1）+ `files/<uploaded>` + `config/config.json` + `logs/acceptance.jsonl`；默认无 `keys.json`/`auth.json`/`master.key`；`include_secrets:true` 才含 `auth.json`/`keys.json` 且永不含 `master.key`；`manifest.stats.files≥1`）；`e2e`（真实 UI Full backup zip 含已上传 PNG、config、日志；同环境/新环境恢复后文件字节一致） | 业务数据与必要文件齐全，可完整恢复；密钥策略符合文档（O-2） |
| AC-EXP-06 | P0 | 通过 | `api`（同环境：`POST /api/data/restore {backup_id}` → job `done`，`source:'backup_id'`/`schema_version:1`/`migrated_from:null`/`pre_restore_snapshot`；变更（改名/新增课程/新增上传）被回滚、原上传字节一致、caps 与凭据恢复、预恢复快照存在、日志 `backup:full:ok`+`restore:full:ok`；全新环境：raw zip body → `source:'upload'`，数据/文件/姓名恢复且本机 `auth.json` 保留；`e2e`（UI 下载的备份包上传 → 改名/新增课程被回滚为备份点，`pre-restore-*` 快照存在，页面重载后仍保持登录；损坏 zip 触发可见失败提示并保留现场，再用真实包重试成功） | 同环境/全新环境/迁移后数据一致；in-app 恢复保持发起会话有效（运维脚本与 `--restore` 仍回滚 sessions，runbook 已注明，O-1） |
| AC-EXP-07 | P0 | 通过 | `api`（`POST /api/data/delete` 缺/错 confirm → 422 `{code:'confirm_required',retryable:false,errors.confirm}`；`{confirm:'delete-all'}` → 202 job → `done`，`result.irreversible:true`/`kept:['auth.json','master.key']`；业务表/凭据/备份/文件/配置/密钥全部清空，`auth.json` 与审计日志保留并重置；重启不重新种子）；`e2e`（Account `Delete my account` 对话框 8 项后果、`This can't be undone…`、`DELETE` 二次确认；真实执行后 toast、`/app` 空态（`Get set up`，无样例课程），各模块空、`files/` 空、`config/config.json`/`keys.json`/`backups/` 清空、`auth.json` 保留、日志仅 `delete-all ok`；截图 09/28） | 导出全部（archive + Full backup）与删除全部均实测；无专有格式锁定（开放 zip/Word/Markdown/CSV/Anki/xlsx）；D-M4B-4 关闭 |
| AC-EXP-08 | P0 | 通过 | `e2e`（延迟 `/items/*/doc`→`Getting … ready…` 进度 toast；注入 `URL.createObjectURL` 抛错→`Couldn't make Welcome to BiliMind.md` 错误 toast、无下载事件、重试成功；课程菜单离线页 422 `course_empty` 注入 → toast 显示服务端 `message`+`hint`、无下载事件、解除后重试成功；损坏 zip 恢复 → `The backup couldn't be restored. Nothing was changed.`，对话框保留、活数据未变、换真实 zip 重试成功）；`probe`（真实 422 `course_empty`（空课程）、真实 404（删除课程后）、真实 503 `export_unavailable`（`BILIMIND_TEMPLATE` 缺失宿主）、422 `invalid_request` 均显示服务端 `message`（有 `hint` 时一并显示）、无下载/半截文件；`invalid_request` 解除后重试成功；慢导出显示进度并在成功后消失；401 清会话跳 `/login?next=/app/courses/<id>`；`filename*` 清洗/回退；截图 32–36）；`api`（备份写入失败 job `error:{code:'storage_io',message,hint,retryable:true}`、无 `.partial`/临时残留、重试 `ready`；恢复非 zip → `invalid_archive`、哈希不符 → `integrity_failed`、活数据不变；上传写入失败 500 storage 信封无行、重试 201；缺失 blob 404） | 导出/备份/恢复/上传的失败路径、重试、进度与不把半截当成功均验证；轮询进度字段（percent/phase）由 job 契约断言；真实 ENOSPC 未注入（U-3） |
| AC-EXP-09 | P1 | 通过 | `e2e`（390×844：笔记页 `More for this page` → `Download as Markdown` 真实下载 `Welcome to BiliMind.md`；课程 actions sheet → `Download calendar (.ics)` 真实下载 `Learning how to learn – calendar.ics`；设置 Usage/Preferences 在 390×844 与 768×1024 无横向溢出；截图 21–24）；`probe`（390×844 course sheet 展示并可下载 `Download offline course page`；手机/平板/桌面三端课程菜单、截止日期页脚、任务页脚均展示 `Calendar (.ics)`，无横向溢出，手机无未捕获错误；截图 38） | 三端导出入口与手机下载已补验；其余格式在手机视口未逐一代入执行（共用 `downloadFile`，U-4） |
| AC-SET-01 | P0 | 通过 | `e2e`（Account → Profile 显示首字母 `O` 与 `Avatar pictures aren't supported on this self-hosted instance; your initials are shown.`；`Display name` 改为 `Ada Lovelace` → Save → 刷新后保持、首字母变 `AL`、`GET /auth/me` 一致；语言 es 即时生效并保持；时区 `Europe/Rome` 保存并保持；日期格式 `mdy` 保存并保持）；`api`（name/locale/companion/reading 跨重启持久；非空 `avatar_url`（字符串/空串/数字）PATCH → 422 `The avatar_url field is invalid.` 且 `name`/`locale`/`preferences` 不写入，`avatar_url` 保持 `null`；`{avatar_url:null, name:…}` → 200；DEV-111，main `b666cf7`） | 按 DEV-107 R6b/R6c 口径：头像＝首字母 + 诚实说明（**R6b Operator 待确认**）；`avatar_url` 非空 422 已实现并断言。D-M4B-8 关闭 |
| AC-SET-02 | P0 | 通过 | `e2e`（主题 Light/Dark/System 切换并刷新保持；阅读设置 Text size/Typeface/Width/Background → Larger → `Set as default` → 刷新后 105%；课程侧栏折叠 `bm:course-sidebar=closed` 刷新保持；截图 16/17） | 侧栏拖拽宽度未逐一操作（走查 `panel-width.ts` localStorage `bm:panel:*`） |
| AC-SET-06 | P0 | 通过 | `e2e`（Settings → Account：`Download everything`（archive 真实下载）、`Download full backup`（真实 job + zip 下载）、`Restore from a backup…`（真实上传恢复 + 失败可见可重试）、`Delete my account`（真实删除全部数据）全部可用；截图 25–28）；`api`（`/api/data/*` 全链路断言） | D-M4B-4 关闭（DEV-90 + DEV-93） |
| AC-SET-07 | P0 | 通过 | `e2e`（Preferences 含 REMINDERS 三开关 + Browser notifications 通道说明；Today's plan 关闭→保存→刷新保持；共 6 开关 = Quiet AI + Make me try first + 4 提醒）；既有 `reminders-notifications.test.ts` 全通过；`api`（偏好跨重启保持） | 浏览器通知通道在 `127.0.0.1` 安全上下文可用；不支持/拒绝态文案走查 `reminders.ts` |
| AC-SET-08 | P0 | 通过 | `e2e`（9 标签官方顺序 `Usage｜Spending｜Preferences｜Integrations｜Account｜Plan & billing｜API keys｜Team｜Local logs`；默认 Usage；未知 `?section` 回退 Usage；8 个深链正确；Plan & billing `Local (single user)` / `None — nothing is billed here.` 无升级/价格；Team 单账户无邀请按钮；Local logs 保留） | 对照 `exported/i18n/locales/en/settings.json:5-12`；D-M4B-6 关闭 |
| AC-SET-09 | P0 | 通过 | `e2e`（Sign out → `/login`、旧 token 401、重新登录数据在；Account `Delete my account` 真实执行：确认流 → 删除全部业务数据/文件/设置/密钥/备份，保持登录可用并落到空应用；账户菜单提供 Settings/Sign out）；`api`（delete-all 后调用会话仍 200，重启后登录仍可用） | “Delete account＝删除 Operator 全部数据”已真实执行；D-M4B-4 关闭。注：delete-all 只保留发起删除的会话，其它 API token 失效（O-14） |
| AC-SET-10 | P0 | 通过 | `e2e`（Quiet AI 开：笔记页 `[aria-label="Ask Bili"]` 2→0 且刷新保持，关：恢复；Make me try first 保存并保持；Share 行为静态诚实行 `No classes on this self-hosted instance. Nothing is shared with anyone.`、无开关；class 视图 `possible:false, sharing:false`；外部请求 0）；`api`（try-first 改变 ask grounding；share_results 持久） | Quiet AI 隐藏 AI 入口（设备级）；try-first 真实改变对话 grounding；Share 不伪造共享 |
| AC-SET-11 | P0 | 通过 | `api`（`{provider:'custom', base_url, models:{fast,smart}, key}` → 201 `id:3`/active/仅末四位；后续 ask 发往 `base_url` 且 `model='custom-fast'`；无效配置/bilimind 端点 422；`provider:'bilimind'` 422；响应/列表/日志/`keys.json` 无明文 key）；`e2e`（Provider 选项 `openrouter/deepseek/custom` 无 bilimind；Custom 字段；空表单校验不发请求；`desktop-api.bilimind.com` 客户端拒绝；真实保存 201；页面 `In use: Custom (127.0.0.1:9) · fast e2e-fast · smart e2e-smart` + 末四位、无明文；凭据与日志无 key；截图 03–05）；`storage`（API keys 保存/激活/删除遇 `storage_full` 显示服务端 message+hint 且列表/激活状态不变；普通 500 保留原回退文案；截图 `storage-paths-api-key-*.png`） | D-M4B-2 关闭 |
| AC-SET-12 | P0 | 通过 | `api`（真实 ask 后 `usage.today_usd === spending.today_usd > 0`、`week_usd`、`on[]` 和 = `week_usd`、`plan:'local'`、`self_hosted:true`、`credits:0`、`packs:[]`）；`e2e`（空账本 `$0.00` + 空态文案；追加 $0.5 账本条目后 `$0.50 of $2.00`、`25% of daily limit`、`Resets at`、`This week $0.50`、`Chat 100%`、进度条 `aria-valuenow=25`、无 Pro/Credits/Packs；Usage→Spending 同显 `$0.50 of your $2.00 daily limit`；截图 01/02） | D-M4B-1 关闭 |
| AC-HOST-03 | P0 | 通过 | `api`（默认备份 zip 含 `companion.db` + `files/**` + `config/**` + `manifest.json`；同环境与全新环境恢复后上传文件字节、页面/白板、设置与偏好一致；运维脚本 `backup.sh`/`restore.sh` 往返同样通过）；`e2e`（UI Full backup → Restore → Delete 真实往返；截图 25–28） | 设置内与运维脚本两条路径均实测；D-M4B-4/5 关闭 |
| AC-HOST-04 | P0 | 通过 | `api`（`{url:null}`→POST 签发 `/api/companion/feed/<token>.ics`→无会话 GET 200 `text/calendar; charset=utf-8`/`no-store`/`BEGIN:VCALENDAR`+截止日期事件、HEAD 200、新增截止日期同链反映、轮换旧链 404 新链 200、只读不回写）；`e2e`（Integrations → Google Calendar → `Make my calendar link` 真实 `.ics` 链接；直接 fetch 200 含 `M4 Quiz`；`Make a new link` 后旧链 404 新链 200；官方说明文案保留；行状态 `Link made`/`Manage`；截图 07） | D-M4B-3 关闭；真实 Google/Apple/Outlook 客户端订阅未执行（U-1） |
| AC-DATA-04 | P0 | 通过 | `api`（上传 PNG → Bearer 200 字节一致、cookie 200、Range 206；host 重启+重登后同文件可取回；复制数据根到新路径后新 host 可取回）；`e2e`（课程 `Add materials → Upload files` 成功、`Filed under` toast；刷新、退出重登后仍在；`file_url` fetch 200/70B；截图 19；该文件进入 Full backup 并在恢复后字节 200） | 可下载/预览，可迁移存储目录 |
| AC-DATA-06 | P0 | 通过 | `api`（in-app `/api/data/*`：同环境 `backup_id` 与全新环境 raw zip 恢复后 `bootstrap` 行集、页面/白板文档、上传字节、偏好、caps、凭据、聊天与备份点一致；运维脚本 `backup.sh`/`restore.sh` 往返：`--include-secrets` 全新环境恢复后原密码登录、凭据可真实调用 provider）；`e2e`（UI 真实恢复后课程/卡片/截止日期/上传/姓名/凭据与备份点一致，`pre-restore-*` 快照存在） | 两条备份路径均验证；默认归档不含 `auth.json`/`keys.json`，全新环境需 `--include-secrets`+同主密钥（O-2） |
| AC-DATA-07 | P0 | 通过 | `api`（unversioned `user_version=0` 数据根启动时自动 `VACUUM INTO backups/pre-migration-v0-<UTC>.db`（integrity ok、user_version 0、行在）并迁移到 v1，数据保留、登录可用，事件 `backup:pre-migration:ok` + `migration:schema:ok(from:0,to:1)`；注入失败 v2 迁移 → 事务回滚、快照 `pre-migration-v1-*.db` 存在、`user_version` 仍 1、无半建表、旧版本重新启动成功且 `migration:schema:error` 已记录；重启 + 旧 `finish_kind:'none'` 归一化；`deploy/scripts/{backup,restore,rollback}.sh` 与 runbook 存在且声明升级前备份、回滚路径、`/api/data/backup` 与 `pre-migration`）；`e2e`（数据跨刷新/重登保持） | 迁移前自动快照满足“升级前自动或提示备份”；失败可回滚且数据完好；回滚路径已声明。Docker 真实镜像升级/回滚未执行（Docker 不可用，U-2）。D-M4B-9 关闭 |
| AC-DATA-08 | P0 | 通过 | `api`（`files/` 拒写 → 上传 500 `{code:'storage_io',message:'…Nothing was saved…',hint,retryable:true}`、无新行、无 tmp 残留、`storage` 日志事件；修复后重试 201；删除 blob 后 GET 404；备份写入失败 job `error:{code:'storage_io',retryable:true,hint}`、无 `.partial`/`.work-`、重试 `ready`；非 zip/哈希不符恢复失败且不改活数据）；`e2e`（✅ final：故障注入上传 → 真实 500 `storage_io` 信封，toast `m4-fault.png didn't upload` + 服务端 `message` + `hint`（`Check the disk and the data directory, then try again.`），无行、无假成功，恢复后重试 201；非存储类 500 保留原有 `Check the connection and try again.` 回退文案、无行；截图 20）；`storage`（✅ 19 PASS：API keys 保存/激活/删除显示 `storage_full` message+hint 且不改列表/激活态；页面自动保存 `storage_full` 显示 `Not saved` + message + hint、不称 offline/saved、退避重试并可恢复；`storage_corrupt` 仅尝试 1 次并显示恢复提示、停止继续写入；白板自动保存同理并可恢复；Account 显示名显示 message+hint 且姓名不变；普通 500 保持原离线文案；截图 `storage-paths-*.png`） | D-M4B-10 关闭（DEV-108 `02e5ac3` 已入基线）。真实 ENOSPC/存储损坏未注入（U-3，以目录拒写与合同体拦截代理）；DEV-108 残留 P3 次要文案点见 O-19 |
| AC-DATA-10 | P0 | 通过 | `api`（delete-all job `done`：12 个集合全空、凭据/备份为空、`files/` 空、`config/config.json` 与 `keys.json` 不存在、`backups/` 空、`auth.json` 保留、日志重置仅 `delete-all ok`、marker 在数据根除日志外无残留、重启不再种子）；`e2e`（真实 UI 删除后 `/app` 空态 `Get set up`、无样例课程，存储/API 检查全空；界面有“下载完整备份/备份文件由用户自行保管”提示；截图 28） | D-M4B-4 关闭 |

**计数**：通过 25 · 部分 0 · 失败 0 · unknown 0（共 25 条；其中 P1 1 条 `AC-EXP-09` 通过）。

## 3. 缺陷清单（不修根因；owner 为推断，供 @trigger 路由）

**终验状态（round 5 / final，main `fd57b85c`）**：D-M4B-1..10 **全部关闭**；本轮未发现新缺陷。各缺陷的 repro 与修复/复验证据如下（首轮复现保留作记录）。

### 已关闭（按修复落地顺序）

- **D-M4B-1（P0，@valve / DEV-89）** `/companion/usage` 全 0 占位 — ✅ round 2（main `0f4bad59`）；`usageView` 读同一 `ledger.jsonl`，API/E2E 断言与 Spending 一致。
- **D-M4B-2（P0，@valve / DEV-89 + @palette）** 不支持自定义 OpenAI 兼容 provider — ✅ round 2 服务端（`0f4bad59`）+ round 3 UI（PR #78）；`POST /api/credentials {provider:'custom', base_url, models:{fast,smart}, key}` 201、请求路由到 `custom-fast`、`bilimind` 拒绝、密钥不回显。
- **D-M4B-3（P0，@valve / DEV-89 + @palette）** 日历订阅 `.ics` 路由与界面缺失 — ✅ round 2 服务端 + round 3 UI；`/companion/feed` 签发/无会话读取/变化反映/轮换旧链 404；Integrations → Google Calendar 生成/轮换。
- **D-M4B-4（P0，@valve / DEV-90 + @palette）** 设置无备份/恢复/删除全部数据入口与 API — ✅ round 4（main `4300b61b`）；`/api/data/*` 全链路 + Settings → Account 真实往返。
- **D-M4B-5（P0，@valve / DEV-90 + @palette）** 用户侧完整备份包与恢复入口 — ✅ round 4；Full backup zip 含 `manifest.json`/`companion.db`/`files/**`/`config/**`/`logs/`，默认无密钥、永无 `master.key`，同/新环境可恢复。
- **D-M4B-6（P0，@palette / @doop / DEV-93）** 设置仅 4 标签 — ✅ round 3（PR #78）；Web 设置 9 标签官方顺序、深链、未知回退、诚实单用户态。
- **D-M4B-8（P2，@palette + @valve / DEV-107）** 头像/显示名 — ✅ round 3 R6b 首字母 + 诚实说明 + 显示名控件；round 5 按 R6c 核对 DEV-111：非空 `avatar_url` → 422 不写字段、`null` 无操作（`m4b-acceptance.test.ts` 断言）。
- **D-M4B-9（P2，@valve / DEV-90）** 升级前自动备份与版本化迁移框架 — ✅ round 4；`PRAGMA user_version` + `pre-migration-v*` 快照 + 失败迁移回滚 + runbook。
- **D-M4B-7（P0，@palette + @valve / DEV-104/105/106）** 离线单文件课程页导出与 `.ics` 文件导出缺失 — ✅ round 5 关闭（PR #98，main `6ba6549`）。**round 5 / final 复验（main `fd57b85c`）**：`e2e-m4b` **113 PASS · 0 FAIL · 0 XFAIL**；独立探针 **77 PASS**；`offline-open` **13 PASS**；`server-export-ui.test.ts` **10/10**。菜单入口（课程页/书架/手机与平板 sheet 离线页 + 单课程 `.ics`；截止日期页脚单课程 `.ics`；任务视图全量 `.ics`）、Bearer+Blob、`filename*` 权威与清洗、真实 422/404/503/401 与重试、`.ics` 与实时数据 4/4 与 6/6 一致、离线页对照 `/api/courses`/`/api/nodes` 逐行一致、停服 `file://` 打开（标题/导航/判分/localStorage/0 网络/0 错误）全部通过。首轮复现：菜单无 offline/`.ics` 入口，离线模板仅桌面/CLI folder 构建使用。
- **D-M4B-10（P2，@valve / DEV-90 #5 + @palette / DEV-108）** 存储失败 UI 文案为通用提示 — ✅ round 5 / final 关闭（DEV-108 `02e5ac3`，main `fd57b85c`）。

### D-M4B-10 终验复验详情（已关闭）

- **首轮/round 4 复现（已修）**：把 `data/files/` 替换为普通文件后上传 → 当时 toast 仅显示 `m4-fault.png didn't upload. Check the connection and try again.`，不显示服务端 `message`/`hint`；API keys 保存/自动保存等次级路径同理。
- **修复（DEV-108 `02e5ac3`）**：新增 `overlay/app/companion/storage-error.ts` 识别 `storage_full`/`storage_denied`/`storage_io`/`storage_corrupt`，在课程上传、页面/白板自动保存、API keys、Account 显示名、Integrations、对话与行保存等写路径显示服务端 `message` + 恢复 `hint`；自动保存新增 `Not saved` 状态（不再误称 offline/saved），可重试类退避后恢复，不可重试类（`storage_denied`/`storage_corrupt`）停止继续推送并保留本地编辑；普通 500/网络错误保留既有回退文案。
- **round 5 / final 复验（main `fd57b85c`）**：
  - `e2e-m4b.mjs`：「a failed upload shows the real storage message and hint, creates no item row and never reports success」— 真实 500 `storage_io`，toast 含 `m4-fault.png didn't upload` + `message` + `hint`（`Check the disk and the data directory, then try again.`），无新行、无假成功；「retrying the upload after the storage recovers succeeds」201；「a non-storage 500 keeps the existing fallback copy and creates no item row」PASS（截图 `20-upload-failure-toast.png`）。
  - `e2e-m4b-storage-paths.mjs`：**19 PASS · 0 FAIL** — API keys 保存/激活/删除显示 `storage_full` message+hint 且不改列表/激活态（普通 500 保留原文案）；页面自动保存 `storage_full` → `Not saved` + message + hint、不称 offline/saved、退避重试并在恢复后清除提示；`storage_corrupt` → 只尝试 1 次、显示恢复提示并停止继续写入；白板自动保存同理并可恢复；Account 显示名显示 message+hint 且姓名保持 `Operator`；0 未捕获错误（截图 `storage-paths-*.png`）。
  - 后端：`m4b-acceptance.test.ts` 的 `storage_io` 信封 `{code,message,hint,retryable}`、原子写入无残留、可重试断言继续通过。

## 4. 横切项核对

| 项 | 结果 | 证据 |
|---|---|---|
| 0 `bilimind.com` 出站 | 通过 | E2E/探针/storage-paths `external.length === 0`；离线页 `file://` 0 网络请求；host 验收日志不含 `bilimind.com` / `egress_blocked`；API 套件仅 `127.0.0.1` fake provider |
| 三端视口 | 通过 | 手机 390×844（笔记页导出、课程 sheet 离线页与 `.ics`、设置 Usage/Preferences 无横向滚动，截图 21–23、38）；平板 768×1024（课程/截止日期/任务导出入口与设置无溢出，截图 24）；桌面 1440×900 全流程（截图 29–31、37）；探针断言三端无横向溢出 |
| 导出入口结构 | 一致（对照 `exported/` 结构） | 课程菜单在官方 `Download this course` 之后放离线页与单课程 `.ics`（`exported/app/companion/course-menu.ts:171`）；截止日期页脚在官方 `Spreadsheet`/`CSV` 之后放单课程 `Calendar (.ics)`（`exported/app/components/companion/course/Deadlines.vue:261-279`）；任务视图在 `Spreadsheet`/`CSV` 之后放全量 `Calendar (.ics)`（`exported/app/pages/app/tasks/index.vue:494-514`）；`calendar(scope?)` 与官方 `spreadsheet(scope?)`/`tasksCsv(scope?)` 同范围口径；官方 `exported/` 无 `.ics`/离线页菜单（自托管新增能力），真站对照归 U-5 |
| 数据持久化（刷新/重登/重启/迁移） | 通过 | `AC-DATA-04` 重启+重登+数据根复制；`AC-DATA-06` 备份/恢复往返；`AC-DATA-07` unversioned→v1 迁移与失败回滚；偏好/设置跨刷新与重启 |
| 上传/附件/预览 | 通过 | `AC-DATA-04` API + E2E；cookie 鉴权取回图片、Range 206、缺失 404；上传件进入 Full backup 并随恢复回来 |
| 导出内容一致性 | 通过（全部格式） | 页面 md/docx/txt、课程 zip 页面与卡片、xlsx、CSV、Anki、archive zip、Full backup、`.ics`（逐事件对照实时行）、离线课程页（对照 `/api/courses`、`/api/nodes`、cards、assets sha256）逐项比对；见 `AC-EXP-01/02/03` |
| 备份密钥策略 | 通过（符合文档） | 默认备份不含 `auth.json`/`keys.json`/`master.key`；`include_secrets` 只加前两者，`master.key` 永不入包；运维 tar.gz 脚本同策略（O-2） |
| 失败不虚假成功 | 通过 | 导出失败无下载事件（含真实 422/404/503/401）；成功仅在响应完整、Content-Type 匹配且非空时保存；上传/备份失败均为 storage_* 信封且无行/无 `.partial`/无 tmp，toast 显示服务端 message+hint；自动保存失败显示 `Not saved` 不称 offline/saved；恢复失败为 `invalid_archive`/`integrity_failed` 且活数据不变；delete 失败保留会话与错误 |
| 页面错误 / 控制台 | 通过 | E2E `errorsOnPage=0`、探针 0 未捕获错误、storage-paths 0 未捕获错误、离线 `file://` 0 控制台/页面错误；0 外部请求 |
| 真实 provider key | 未执行（unknown） | 无 Operator key；全部 AI 调用走 fake provider（U-8） |
| 设置/数据管理真实面 | 通过 | 9 标签与深链、Usage 与 Spending 同账本、API keys 自定义 provider + 存储失败提示、Google Calendar feed、Account 资料（R6b/R6c）/archive/Full backup/Restore/Delete、自动保存存储失败提示 |

## 5. 观察项（不单独阻塞，交 @trigger / @wire / @merge 判断）

- **O-1（round 4 更新）**：`restore.sh` 与 CLI `--restore` 恢复 `companion.db` 会回滚 `sessions`，备份后签发的会话需重新登录；**in-app 恢复**（`/api/data/restore`）保持发起会话有效；DEV-92 已在 runbook §4.2/§4.3 写明。
- **O-2**：默认备份不含 `auth.json`/`keys.json`、永不含 `master.key`；全新环境迁移需 `--include-secrets` + 同一 `BILIMIND_MASTER_KEY`（运维脚本路径已在 `AC-DATA-06` 验证）；in-app raw zip 恢复用默认包也不会覆盖本机 `auth.json`。
- **O-3**：课程页 `Dates` 按钮打开日期气泡，完整截止日期视图需点底部 “All dates, and grades so far” 或 `?tab=deadlines`；导出行在该视图底部。
- **O-4（round 5 关闭）**：DEV-107 **R6a** 已裁定：页面 “Print or save as PDF” 经官方 Web 打印对话框即通过（不要求应用内 PDF 文件）；白板 “Download as PDF” 为应用内真实文件。`AC-EXP-01` 已按 R6a 判定通过。
- **O-5（round 5 final 更新）**：`e2e-m4b.mjs` **0 XFAIL**（113 PASS · 0 FAIL，`xfail()` 已移除）；`m4b-acceptance.test.ts` **0 `it.fails`**（20 passed）；独立探针 77 PASS；`e2e-m4b-storage-paths.mjs` 19 PASS；`offline-open.mjs` 13 PASS。
- **O-6（round 5 final 更新）**：`pnpm --filter @bilimind/web test` 为 **16 files · 232 passed + 1 expected fail**；该 expected fail 不属本包（`m3b-acceptance.test.ts` D-15 guard ×1，归 DEV-54/DEV-84）；`m4a-acceptance.test.ts` 原 2 个 expected fail 已由 DEV-99（`fd57b85`）转正。`pnpm --filter @bilimind/companion test`：19 files · 307 passed；`pnpm typecheck` 全工作区通过。
- **O-7（round 3 关闭）**：`?section=` 深链全部落到对应标签，未知 section 回退 Usage。
- **O-8**：E2E 课程上传走 `Add materials → Upload files`（课程自己的 picker）；页面上另一个隐藏 `input[type=file]` 属聊天 composer，勿用 `.first()`。
- **O-9 / O-12 / O-13（round 4 关闭）**：`/api/data/*`、DEV-94 集成后端已入 main，round 3 的 404 错误态不再出现；Delete-all 与 Full backup 已按真实后端走通。
- **O-10**：Profile 首字母：单词名 `Operator` → `O`，两词名 `Ada Lovelace` → `AL`；E2E 改名验证后已恢复 `Operator`。
- **O-11（round 4 关闭）**：`AC-EXP-04` 按新口径判定——官方 `Download everything` 是阅读/交换 archive（不含上传件/聊天/设置，文案已明示），含软件设置的完整备份由 `Full backup` 承接并已实测。
- **O-14**：`delete-all` 只保留发起删除的会话（`keepSession`），其它设备/脚本的 token 会被清掉（契约行为）。E2E 在删除后重新登录 API 验证空态；runbook 可提示“其它设备需重新登录”。
- **O-15**：in-app restore 保留 `backups/pre-restore-<UTC>/` 快照（含当时的 `auth.json`/`keys.json` 副本），随后的 delete-all 会清空 `backups/`（含该快照）；需保留回滚点时应在 delete 前自行导出。
- **O-16（round 5）**：`selfhosted.m4.export.*` 七个 locale 文件均含新键且非空（守卫 10 项断言），但 es/fr/pt/ru/tr/uz 的值为英文——与既有 `m4.*` 键同样现状，非本单回归；如需本地化可另立单。
- **O-17（round 5）**：`filename*` 中的 `/`、`\`、控制字符由 SPA 清洗为 `-`（`..%2F..%2Fevil.html` → `a.download = ..-..-evil.html`）；Chromium 保存前再把前导 `..` 规整为 `-..-evil.html`，无路径穿越。畸形 `filename*` 回退到 ASCII `filename`；没有可用名字时回退到 SPA 呼叫方名称。
- **O-18（round 5）**：成功保存的条件是 `response.ok`、Content-Type 前缀匹配（离线 `text/html`、日历 `text/calendar`）且 Blob 非空；否则报 `badResponse`，不把 200 的 HTML 错误页当文件。`Content-Length` 与实际下载字节逐次核对一致。
- **O-19（round 5 final 新增，P3 次要文案点）**：DEV-108 的已知边界——`exported/` 内无 overlay 副本的少量次要路径仍不展示存储 `hint`：对话附件托盘上传错误（`exported/.../create.ts` `uploadWithProgress` 丢弃 `hint`，对话本身的 ask 已接线）、语言选择 `common.notSaved` toast、`exported` `course-menu.ts` / `Attached.vue` 的链接保存回退（行写入 `addStore.upsert` 仍显示存储提示）。这些不在 AC-DATA-08 的核心上传/自动保存/API keys 路径上，记为 P3 后续文案点，不阻塞本包门槛。
- **O-20（round 5 final 新增）**：DEV-107 **R6b**（头像＝首字母 + 诚实说明，不上传头像图片）在裁定文档中标注 **Operator 待确认**；本报告按 R6b 口径将 `AC-SET-01` 判通过。若 Operator 改判为支持头像上传，则按 R6.2 备选规格另立实现项（@valve + @palette，@doop 更新基线），`AC-SET-01` 相应回转。

## 6. unknown 清单与获取方式

| 编号 | 项 | 原因 | 获取方式 |
|---|---|---|---|
| U-1 | 真实日历客户端（Google/Apple/Outlook）订阅 `.ics` | 已用 ICS 抓取校验验证服务端 feed 与设置页生成链接（内容/变化/轮换失效）；本机无真实第三方日历客户端 | 在 Google Calendar / Apple Calendar / Outlook 以“从 URL 添加”订阅设置页链接，确认事件出现与旧链失效 |
| U-2 | Docker 镜像升级 / 回滚演练（AC-DATA-07） | Docker daemon 不可用、无旧版本镜像；已做 host/store 级迁移、pre-migration 快照与失败回滚演练、runbook 核对 | 按 `docs/runbooks/self-hosted-web.md` 在 Docker 环境执行 `BILIMIND_IMAGE_TAG` 切换 + `rollback.sh` 演练 |
| U-3 | 真实磁盘满（ENOSPC）/ 存储损坏注入（AC-EXP-08、AC-DATA-08） | 本机未制造 ENOSPC；以目录拒写（ENOTDIR/EISDIR，走同一 storage 分类）与合同体拦截（`storage_full`/`storage_corrupt`）代理 | 在 Linux 用小分区/配额或 `fallocate` 制造 ENOSPC 复跑故障注入 |
| U-4 | 手机视口下的课程 zip / 白板 PDF 等其他导出 | 已补：390×844 课程 sheet 离线页与 `.ics` 真实下载、三端课程/截止日期/任务导出入口无溢出；其余格式共用 `downloadFile` | 手机视口逐一点击白板/剩余格式验证 |
| U-5 | 与 bilimind.com 官方 Web UI 的交接日对照 | 无官方账号/未访问；已对照仓库 `exported/` 官方菜单结构；官方托管站点是否展示同样菜单文案仍未知 | Operator 用官方账号对照设置 7 标签与导出入口 |
| U-6 | 本 PR 的 CI 状态 | 未查询也未等待 GitHub Actions；本地已跑 typecheck / web+companion test / E2E / 探针 / storage-paths / offline-open | 打开本 PR 页查看 checks |
| U-8 | 真实 Operator provider key 下的 AI 与账本一致性 | 环境无 Operator key（fake provider 已验证账本与 usage 的差异） | 配置真实 key 后重跑 `m4b-acceptance.test.ts` |
| U-9 | 真实自定义 provider 端点上的端到端调用（UI 保存 → ask → 计费） | E2E 中自定义 provider 的 base_url 为不可达占位 `http://127.0.0.1:9/v1`（保存/展示/不回显已验证；路由由 fake provider API 测试覆盖） | 配置真实 OpenAI 兼容端点后从 UI 保存并发起一次对话，核对模型与账本 |
| U-10 | 录音/视频附件的备份恢复字节级校验 | 备份 `files/` 目录覆盖所有上传件（录音在 web 端同样作为 items+files 落盘）；以 PNG 上传件做了字节级往返，未单独上传录音文件 | 在 UI 录制一段音频后做 Full backup → 恢复并回放校验 |
| U-11 | 真实桌面 Electron e2e | 本机 Windows 无法运行 Linux 专用 headless 参数；桌面 e2e 以 CI `test (ubuntu-latest)` 为准（本轮未在本机执行） | 查看 main / 本 PR CI 的 `test (ubuntu-latest)` 结果，或在 Linux 运行 `pnpm spa && pnpm build && pnpm e2e` |

## 7. 证据索引

- `docs/qa/m4-b-evidence/e2e-m4b-run.txt`：E2E 全量断言输出（round 5 / final：**113 PASS · 0 FAIL · 0 XFAIL**）。
- `docs/qa/m4-b-evidence/m4b-export-ui-probe-run.txt`：DEV-106 独立探针输出（round 5：**77 PASS · 0 FAIL**）。
- `docs/qa/m4-b-evidence/m4b-storage-paths-run.txt`：DEV-108 次级写路径 E2E（round 5 / final：**19 PASS · 0 FAIL**）。
- `docs/qa/m4-b-evidence/offline-open-run.txt`：断服 `file://` 守卫输出（round 5：**13 PASS**）。
- `docs/qa/m4-b-evidence/m4b-acceptance-vitest-run.txt`：API 套件 verbose 输出（round 5 / final：**20 passed**）。
- `docs/qa/m4-b-evidence/server-export-ui-vitest-run.txt`：导出 UI 守卫 verbose 输出（round 5：**10 passed**）。
- `docs/qa/m4-b-evidence/web-suite-run.txt`：`pnpm --filter @bilimind/web test` 输出（round 5 / final：**16 files · 232 passed · 1 expected fail**，expected fail 属其它验收包 `m3b-acceptance.test.ts` D-15）。
- `docs/qa/m4-b-evidence/companion-suite-run.txt`：`pnpm --filter @bilimind/companion test` 输出（round 5 / final：**19 files · 307 passed**）。
- `docs/qa/m4-b-evidence/typecheck-all.txt`：`pnpm typecheck` 输出（round 5 / final：全工作区 6 个项目通过）。
- 截图（`docs/qa/m4-b-evidence/`，42 张）：
  - 设置/Usage：`01-settings-usage-empty.png`、`02-settings-usage-ledger.png`、`03-settings-api-keys.png`、`04-settings-api-keys-custom-form.png`、`05-settings-api-keys-saved.png`
  - Integrations/Account：`06-settings-integrations.png`、`07-settings-integrations-calendar.png`、`08-settings-account-profile.png`、`09-settings-account-delete-dialog.png`
  - 导出：`11-page-export-menu.png`、`12-board-export-menu.png`、`13-course-export-menu.png`、`14-export-progress-toast.png`、`15-export-failure-toast.png`
  - 偏好与上传：`16-settings-preferences.png`、`17-settings-preferences-dark.png`、`18-quiet-ai-note.png`、`19-course-materials-upload.png`、`20-upload-failure-toast.png`
  - 多端：`21-phone-note-page.png`、`22-phone-settings-usage.png`、`23-phone-settings-preferences.png`、`24-tablet-settings-preferences.png`
  - 数据管理：`25-settings-account-full-backup.png`、`26-settings-account-restore-failure.png`、`27-settings-account-restored.png`、`28-settings-account-deleted-empty.png`
  - DEV-106 导出入口（独立探针）：`29-dev106-shelf-course-menu.png`、`30-dev106-deadlines-export-row.png`、`31-dev106-tasks-export-row.png`、`32-dev106-offline-course-empty-toast.png`、`33-dev106-offline-404-toast.png`、`34-dev106-offline-invalid-request-toast.png`、`35-dev106-offline-503-toast.png`、`36-dev106-401-login-redirect.png`、`37-dev106-offline-file-open.png`、`38-dev106-phone-course-menu.png`
  - DEV-108 存储失败（storage-paths）：`storage-paths-api-key-save.png`、`storage-paths-api-key-activate.png`、`storage-paths-page-autosave.png`、`storage-paths-page-corrupt.png`、`storage-paths-board-autosave.png`
- 导出样本（`docs/qa/m4-b-evidence/exports/`，14 个）：`Welcome to BiliMind.md` / `.docx` / `.txt`、`How learning sticks.png` / `.pdf`、`Learning how to learn.zip`、`Learning how to learn – deadlines.csv`、`Learning how to learn – deadlines and grades.xlsx`、`Tasks.csv`、`Deadlines, tasks and grades.xlsx`、`BiliMind backup 2026-12-25.zip`（官方阅读 archive）、`Learning how to learn – calendar.ics`（单课程）、`BiliMind – calendar.ics`（全量）、`bilimind-backup-20261225T013215Z.zip`（本轮 UI 下载的 Full backup：manifest/DB/files/config/logs）。离线课程页（1,386,423 B）由探针与 E2E 下载后校验，未落入 exports。
- 测试：`apps/web/test/e2e-m4b.mjs`、`apps/web/test/m4b-export-ui-probe.mjs`、`apps/web/test/e2e-m4b-storage-paths.mjs`、`apps/web/test/m4b-acceptance.test.ts`、`apps/web/test/offline-open.mjs`、`apps/companion/test/server-export-ui.test.ts`。

## 8. 合并状态与后续

- 本 PR（分支 `agent/filter/dev-87-m4b-final-r5`，base `main` `fd57b85c`）仅更新报告与证据（`docs/qa/m4b-acceptance-report.md`、`docs/qa/m4-b-evidence/`），**不改产品代码、不改测试断言、不改 `exported/` 覆盖层**；守卫与测试断言均已在 main `fd57b85c` 上。
- **round 5 / final（基线 main `fd57b85c`，= `6ba65493` + DEV-99 `fd57b85` 测试翻转）**：
  - 整包复跑：`web` test 16 files / 232 passed + 1 expected fail（非本包）；`companion` test 19 files / 307 passed；`m4b-acceptance.test.ts` 20 passed；`server-export-ui.test.ts` 10 passed；`e2e-m4b.mjs` 113 PASS · 0 XFAIL；`m4b-export-ui-probe.mjs` 77 PASS；`e2e-m4b-storage-paths.mjs` 19 PASS；`offline-open.mjs` 13 PASS；`pnpm typecheck` 全工作区通过；构建成功（`main.cjs` 5106 KB + `folder-worker.cjs` 5462 KB）。
  - 终验确认：**0 XFAIL**（`e2e-m4b.mjs` 中 `xfail()` 已移除）、**0 `it.fails`** 于 `m4b-acceptance.test.ts`；`AC-DATA-08` 由 DEV-108 修复转正为通过（上传 toast 显示真实 storage message+hint；自动保存/白板/API keys/Account 名 19/19 通过）；`AC-SET-01` 按 DEV-107 R6b/R6c（`avatar_url` 422）最终口径核对通过；`AC-EXP-01` 页面 PDF 按 R6a 通过。
  - 矩阵终版：**25 条 AC：通过 25 · 部分 0 · 失败 0 · unknown 0**；D-M4B-1..10 全部关闭；**本包 M4 门槛：达成**。
- 已知 unknown / 非阻塞缺口（不影响本包门槛）：
  - **U-2** Docker 镜像级升级/回滚演练（host/store 级迁移与回滚已验证；runbook 已声明回滚路径）。
  - **U-3** 真实 ENOSPC/磁盘损坏注入（以目录拒写与合同体拦截代理）。
  - **U-8** 真实 Operator provider key 下的 AI 与账本对账（fake provider 已验证）。
  - **DEV-108 P3 次要文案点（O-19）**：`exported/` 内无 overlay 副本的对话附件托盘上传错误提示、语言选择 `common.notSaved` toast、链接保存回退仍不展示存储 `hint`；核心上传/自动保存/API keys/Account 名路径已覆盖。
  - **R6b Operator 待确认（O-20）**：头像口径按 R6b 判通过；若 Operator 改判则按 R6.2 另立实现项。
  - 其余 U-1（真实日历客户端）、U-4（手机其余导出格式）、U-5（官方站点对照）、U-6（本 PR CI）、U-9（真实自定义端点）、U-10（录音字节级）、U-11（桌面 Electron e2e，以 CI 为准）见 §6。
- 后续：@trigger 转 @merge 出 readiness verdict 并交 Operator 确认收口；本包无遗留阻断缺陷，后续若处理 O-19/U-2/U-3/U-8 已在 §6 列出获取方式。
- 复验命令：`node apps/web/test/e2e-m4b.mjs`、`node apps/web/test/m4b-export-ui-probe.mjs`、`node apps/web/test/e2e-m4b-storage-paths.mjs`、`node apps/web/test/offline-open.mjs` 与 `pnpm --filter @bilimind/web exec vitest run test/m4b-acceptance.test.ts`。
