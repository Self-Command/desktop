# M4 验收报告 B — 导出/备份/恢复、设置与数据可靠性（DEV-87）

- **日期**：2026-12-25
- **验收人**：@filter（独立验收，未参与实现）
- **验收范围**：`docs/product/bilimind-self-hosted-web-acceptance-criteria.md` 中 M4 标签的 25 条 AC：`AC-EXP-01..09`（`AC-EXP-09` 为 P1，单列）、`AC-SET-01/02/06/07/08/09/10/11/12`、`AC-HOST-03/04`、`AC-DATA-04/06/07/08/10`。不含 DEV-86（搜索/导入/集成/文件夹建课）。
- **验收对象**：PR #98（DEV-106 导出菜单 UI）产品代码 head `39e2cf8`（base main `9896801`，已含 DEV-104 离线课程页 `51587b3` 与 DEV-105 `.ics` 导出 `2eb853a`）+ 本 PR 期间的测试/报告/证据（**不改产品代码**；本轮追加提交 `eac1f84`）。本轮为 **DEV-106 复验（round 5）**：在 PR #98 构建的 SPA/host 上独立复核导出入口、Bearer+Blob 下载、失败/401 与内容一致性，更新矩阵与证据。
- **状态声明**：本报告与测试在 PR #98 分支提交；全部结论基于本机运行（真实 web host + 真实 Chromium + 本地种子/fake provider，无 AI 调用、零花费、零外网）；**无 CI 证据**（未查询也未等待 GitHub Actions；桌面 e2e 以 CI `test (ubuntu-latest)` 为准）。

| 项 | 值 |
|---|---|
| 验证基线（PR #98） | 产品代码 head `39e2cf8b7e56e26ed30d0d83d1f7f235e655a396`；base main `9896801`；含 DEV-104 `51587b3`、DEV-105 `2eb853a`；本轮追加提交 `eac1f84`（仅测试/报告/证据） |
| 验证分支 | `agent/palette/dev-106-export-menu`（PR #98；本轮 filter 追加提交仅测试/报告/证据） |
| 构建对象 | `apps/web/dist/main.cjs`（5228948 B / 5106 KB）+ `dist/folder-worker.cjs`（5593044 B）+ `pnpm --filter @bilimind/web spa` 生成的 SPA（`apiBase=/api`） |
| API 级回归 | `apps/web/test/m4b-acceptance.test.ts`：**20 passed · 0 expected fail**；`apps/companion/test/server-export-ui.test.ts`（新增）：**10 passed**；`offline-export.test.ts` / `calendar-export.test.ts` 在全 web 套件内通过 |
| 浏览器 E2E | `apps/web/test/e2e-m4b.mjs`：**112 PASS · 0 FAIL · 0 XFAIL**（原 2 条 XFAIL 已转正为真实下载断言）；独立探针 `apps/web/test/m4b-export-ui-probe.mjs`：**77 PASS · 0 FAIL**；`apps/web/test/offline-open.mjs`：**13 PASS**；输出与证据见 §7 |
| 全 web 套件 | `pnpm --filter @bilimind/web test`：**16 files · 230 passed + 2 expected fail**（2 个 expected fail 不属于本包，见 §5 O-6）；`pnpm --filter @bilimind/companion test`：**17 files · 301 passed**；`web` 与 `companion` `typecheck` 均通过 |
| 环境 | Windows 11 Pro for Workstations 10.0.26200 · Node v24.22.2 · pnpm 10.18.1 · Chrome（playwright-core 1.64.1，headless，`channel: chrome`）· 本地种子数据与 fake provider（零花费、零外网）· Docker daemon 不可用 · 无 Operator 真实 provider key |
| 外网核对 | 浏览器仅访问实例源（E2E 与独立探针断言 0 次外部请求；离线页 `file://` 打开 0 网络请求）；host 验收日志无 `bilimind.com` / `egress_blocked`；API 套件仅访问 `127.0.0.1` |

## 结论

**本包 M4 门槛：导出面 0 缺口；25 条 AC：通过 24 · 部分 1 · 失败 0 · unknown 0**（其中 P1 1 条 `AC-EXP-09` 通过）。唯一「部分」为 `AC-DATA-08`（本复验基线 `39e2cf8` 不含 DEV-108；其修复已合入 main `02e5ac3`，待 PR #98 update-branch 后复验）；导出相关 `AC-EXP-01/02/03/08/09` 全部通过，D-M4B-7 关闭。

**本轮（DEV-106 复验，PR #98 `39e2cf8`）转正为通过**：`AC-EXP-01`（离线单文件课程页与 `.ics` 日历文件均可从菜单真实下载：课程页/书架卡片与列表/手机 sheet 提供离线页与单课程 `.ics`，截止日期页脚提供单课程 `.ics`，任务视图提供全量 `.ics`；Bearer + Blob、`filename*` 为准、响应头与内容一致）、`AC-EXP-02`（`.ics` 事件与实时行逐项一致：单课程 4/4、全量 6/6，含未归属任务与第二课程且单课程不含它们；离线页 lessons/blocks/quiz 与 `/api/courses`/`/api/nodes` 逐行一致、卡片 10/10、9 个内联图字节一致）、`AC-EXP-03`（UI 下载的离线页停服后 `file://` 打开：标题/路径/课时/quiz 判分/进度持久化与刷新保持，0 外网请求、0 控制台错误）。`AC-EXP-08`/`AC-EXP-09` 增补证据：真实 422 `course_empty`、真实 404、真实 503 `export_unavailable` 与 422 `invalid_request` 均显示服务端 `message`（有 `hint` 时一并显示）、无半截文件；`course_empty` 与 `invalid_request` 在解除故障后重试成功；401 清会话跳 `/login?next=…`；进度 toast 出现并在成功后消失；手机/平板/桌面三端菜单与页脚无横向溢出。

**仍部分（在办）**：
- **D-M4B-10（P2，待 DEV-108 复验）** 存储失败后端已按 `{code,message,hint,retryable}` 返回并记录 `storage` 事件（`storage_full` 507、`storage_io` 等），写入原子化；但上传失败时 SPA toast 仍为通用文案 `… didn't upload. Check the connection and try again.`，无针对性恢复建议 → `AC-DATA-08` 部分。DEV-108 修复已合入 main `02e5ac3`（PR #98 基线 `39e2cf8` 未含）；PR #98 update-branch 后需复验。本轮 `e2e-m4b.mjs` 的 AC-DATA-08 断言保持不变。

工作正常且证据充分的其余部分：页面导出 Word/Markdown/纯文本、白板 PNG/PDF、课程 zip（页面 docx+md、xlsx、闪卡 CSV+Anki 文本）、截止日期与任务 CSV/xlsx，内容与页面数据一致；设置 9 标签/深链/诚实单用户态；Usage 真实账本页与 Spending 一致；API keys 自定义 provider 真实保存/校验/不回显；Integrations 20 项 7 组、真实日历订阅生成/轮换/旧链失效；Account 资料（R6b 首字母 + 诚实说明）、archive 导出、Full backup/Restore/Delete 真实往返；偏好开关/主题/语言/时区/日期格式/阅读设置/侧栏/提醒/Quiet AI/try-first/Share；Sign out；上传持久化、数据根迁移、写入失败可见且可重试；手机 390×844 与平板 768×1024 导出/布局无阻塞。

## 1. 验证环境与命令（可复现）

```sh
pnpm install --frozen-lockfile
pnpm --filter @bilimind/web spa            # Nuxt 静态构建 -> apps/companion/spa（PR #98 head 39e2cf8）
pnpm --filter @bilimind/web build          # dist/main.cjs (5228948 B) + folder-worker.cjs (5593044 B)
pnpm --filter @bilimind/web typecheck      # 通过
pnpm --filter @bilimind/companion typecheck # 通过
pnpm --filter @bilimind/web test           # 16 files, 230 passed + 2 expected fail
pnpm --filter @bilimind/companion test     # 17 files, 301 passed
pnpm --filter @bilimind/web exec vitest run test/m4b-acceptance.test.ts --reporter=verbose   # 20 passed
pnpm --filter @bilimind/companion exec vitest run test/server-export-ui.test.ts --reporter=verbose   # 10 passed
node apps/web/test/e2e-m4b.mjs             # 112 PASS · 0 FAIL · 0 XFAIL；输出与截图写入 docs/qa/m4-b-evidence/
node apps/web/test/m4b-export-ui-probe.mjs # 77 PASS · 0 FAIL（DEV-106 独立探针）；截图/日志写入 docs/qa/m4-b-evidence/
node apps/web/test/offline-open.mjs        # 13 PASS（断服 file:// 守卫）
```

- **E2E 架构**：`e2e-m4b.mjs` 启动真实 `apps/web/dist/main.cjs`（默认种子样例课程/页面/白板；数据播种全部走真实 API：凭据、spending caps、截止日期、任务、卡片、课程内页面；数据上传走课程 UI），真实 Chromium 驱动桌面 1440×900、平板 768×1024、手机 390×844；下载文件存入 `docs/qa/m4-b-evidence/exports/`。无 AI 调用、零花费、零外网。
- **独立探针（DEV-106）**：`m4b-export-ui-probe.mjs` 另起两个真实 host（常规宿主 + `BILIMIND_TEMPLATE` 缺失的 503 宿主），通过真实 UI 菜单触发离线页/`.ics` 下载：拦截并核对实际请求（Bearer、路径、scope）、响应头/`Content-Length`/字节哈希、`filename*` 优先与路径清洗、与 `/api/courses`/`/api/nodes`/`/api/companion/bootstrap` 的逐项内容比对、RFC 5545 解析、真实 422/404/503 与 401 重定向、三端视口，并停服后以 `file://` 打开 UI 下载的离线 HTML。
- **XFAIL 约定**：原“缺口守卫”在缺口存在时打印 `XFAIL`、缺口修复后打印 `XPASS` 并失败。本轮两条导出 XFAIL（`.ics` 文件导出、离线课程页）已由 palette 转正为真实下载断言，`xfail()` 辅助函数已移除，套件 **0 XFAIL**；独立复核确认断言为真实下载 + 菜单入口 + 内容，不是放宽（见 §8 round 5）。
- **API 套件内容（20 个用例）**：Usage 与账本一致；自定义 provider 契约与密钥卫生；日历 feed 签发/读取/变化/轮换；`/api/data/*` 规则（401、`confirm_required` 422、status、并发 `data_op_in_progress` 409）；真实 delete-all（各模块为空、文件/配置/密钥/备份无残留、日志重置、重启不重新种子、会话保留）；上传持久化与数据根迁移；`/api/data/backup` → job → 下载 zip（manifest/companion.db/files/config/logs、默认无密钥、`include_secrets` 只多 auth/keys、永无 master.key）；同环境 `backup_id` 恢复 + 全新环境 raw zip 恢复；非 zip（`invalid_archive`）与哈希不符（`integrity_failed`）失败路径；备份写入失败 `storage_*` 归因与重试；上传写入失败 `storage_*` 信封；profile/偏好跨重启；非空 `avatar_url` 422（R6b/R6c，DEV-111）；try-first grounding；运维脚本 `backup.sh`/`restore.sh` 往返（shell 可用时）；重启 + 旧 `finish_kind:'none'` 归一化；unversioned → v1 迁移（pre-migration 快照/事件）+ 失败 v2 迁移回滚 + 旧版本可再启动。
- **新增 UI 守卫（10 个用例）**：`apps/companion/test/server-export-ui.test.ts` 覆盖导出路径与 `subject_id` 编码、期望 Content-Type、`filename*` 解码/ASCII 回退/清洗（含 `../` 与控制字符）、服务端错误形状、七个 locale 的 `selfhosted.m4.export.*` 键，以及课程菜单/截止日期/任务页面的入口接线。

## 2. 25 条 AC 判定矩阵

证据约定：`e2e` = `apps/web/test/e2e-m4b.mjs`；`api` = `apps/web/test/m4b-acceptance.test.ts`；`probe` = `apps/web/test/m4b-export-ui-probe.mjs`；`offline-open` = `apps/web/test/offline-open.mjs`；截图/导出件位于 `docs/qa/m4-b-evidence/`。判定：通过 / 部分 / 失败。

| AC | 优先级 | 判定 | 证据 | 备注 |
|---|---|---|---|---|
| AC-EXP-01 | P0 | 通过 | `e2e`（页面菜单 Word / Markdown / plain text / Print or save as PDF；白板菜单 PNG / PDF；课程菜单 `Download this course` + `Download offline course page` + `Download calendar (.ics)`；截止日期 Spreadsheet/CSV/`Calendar (.ics)`；任务 Spreadsheet/CSV/`Calendar (.ics)`；官方 archive zip）；`probe`（✅ round 5：课程页/书架卡片与列表/手机 sheet/平板 sheet 均提供离线页与 `.ics`；实际下载走 Bearer `fetch` → Blob → `<a download>`；课程单课程 `.ics` 4/4 事件、全量 `.ics` 6/6 事件与实时行一致；响应头 `text/html; charset=utf-8` / `text/calendar; charset=utf-8`、`attachment` + `filename*`、`no-store`、`nosniff`、`Content-Length` == 下载字节；`filename*` 优先于 ASCII 与 SPA 回退名；截图 29–31、38）；`api`（Full backup zip 含页面/白板/卡片/上传件） | 已覆盖：`.docx`、Markdown、纯文本、页面打印 PDF（R6a）、白板 PNG/PDF、闪卡 CSV+Anki 文本、`.xlsx`、CSV、课程 zip、archive zip、Full backup、**离线单文件课程页**、**`.ics` 日历文件**（单课程与全量）。页面 PDF 走浏览器打印对话框（无应用内 PDF 文件），白板 PDF 为应用内真实文件（见 O-4）。D-M4B-7 关闭 |
| AC-EXP-02 | P0 | 通过 | `e2e`（页面标题+正文与 md/docx/txt 比对；课程 zip 页面 md 含 preview；Cards.csv 含 front/back；Anki txt 含表头与卡片；xlsx 含 `M4 Quiz`；截止日期 CSV/xlsx 含 `M4 Quiz`；任务 CSV 含 `M4 task`；archive zip 含页面/表格/闪卡；`.ics` 含 `M4 Quiz`/`M4 task`）；`probe`（✅ round 5：`.ics` 逐事件与 `/api/companion/bootstrap` 实时行比对 — 单课程 4/4、全量 6/6，SUMMARY/CATEGORIES/UID 一致，全量含未归属任务与第二课程且单课程不含；离线页 `course.json` 对照 `/api/courses/:id` 与 `/api/nodes/:id`：2/2 lessons、块类型与 payload 逐行一致、quiz prompt 一致、卡片 10/10、9 个 `#bm-assets` 解码字节与源 webp 同 sha256）；`api`（Full backup 恢复后行集、文档、文件一致） | 全部导出格式内容与页面当前数据一致、无截断；课时内容随离线课程页导出（官方 UI 无独立课时导出入口）；日历文件已补齐 |
| AC-EXP-03 | P0 | 通过 | `e2e`（✅ round 5：课程菜单 `Download offline course page` 真实下载 `Learning how to learn – offline.html` 1,386,423 B — `#bm-assets` data URI、无外链、无 `__BM_COURSE__`）；`probe`（✅ round 5：UI 下载的同一 HTML 在 host 停止后经 `file://` 打开：标题/2 topics/内联 hero 图/课时 7 blocks/无预渲染 SVG 的 diagram 走 `Text version`/选择题判 `Correct`/localStorage 进度与刷新保持；0 网络请求、0 控制台/页面错误；截图 37）；`offline-open`（13 PASS，独立 API 导出 → 停服 → `file://`） | 断服务后可读、可导航、可交互，0 外网；D-M4B-7 关闭 |
| AC-EXP-04 | P0 | 通过 | `api`（`POST /api/data/backup {}` → 202 job `{kind:'backup',state:'running'}` → 轮询至 `ready`/`phase:'done'`/`progress.percent=100`；`result.backup_id` 匹配 `bilimind-backup-<UTC>.zip`、`sha256` 64 hex、`manifest.format='bilimind-backup/1'`/`secrets_included:false`；`GET /api/data/backups` 列出；`GET /api/data/backups/:id/download` → 200 `application/zip`、`Content-Disposition: attachment; filename="<id>"`、sha256 与 job 一致）；`e2e`（✅ round 4：Settings → Account 点击 `Download full backup` 真实下载 `bilimind-backup-<UTC>.zip`：含 `manifest.json`（format `bilimind-backup/1`、`secrets_included:false`、`sqlite_user_version:1`）、`companion.db`、`files/**.png`（已上传件 m4-upload.png）、`config/config.json`（spending caps）、`logs/acceptance.jsonl`；不含 `auth.json`/`keys.json`/`master.key`；`GET /api/data/status` schema 1 / backups 1 / active_job null；官方阅读 archive `Download everything` 另行下载并含页面/表格/闪卡；截图 25） | 按 O-11 口径：官方 archive 保留阅读/交换用途并明示不含上传件/设置；含软件设置的完整备份由 `Full backup` 承接并已实测（D-M4B-4/5 关闭） |
| AC-EXP-05 | P0 | 通过 | `api`（下载 zip 含 `manifest.json` + `companion.db`（integrity_check ok、user_version 1）+ `files/<uploaded>` + `config/config.json` + `logs/acceptance.jsonl`；默认无 `keys.json`/`auth.json`/`master.key`；`include_secrets:true` 才包含 `auth.json`/`keys.json` 且永不含 `master.key`；`manifest.stats.files≥1`）；`e2e`（真实 UI Full backup zip 含已上传 PNG、config、日志；同环境/新环境恢复后文件字节一致） | 业务数据与必要文件齐全，可完整恢复；密钥策略符合文档（O-2） |
| AC-EXP-06 | P0 | 通过 | `api`（同环境：`POST /api/data/restore {backup_id}` → job `done`，`result.source='backup_id'`/`schema_version:1`/`migrated_from:null`/`pre_restore_snapshot`；变更（改名/新增课程/新增上传）被回滚、原上传字节一致、caps 与凭据恢复、预恢复快照存在、日志 `backup:full:ok`+`restore:full:ok`；全新环境：raw zip body `Content-Type: application/zip` → `source:'upload'`，数据/文件/姓名恢复且本机 `auth.json` 保留；`e2e`（✅ round 4：UI 下载的备用包上传 → 改名/新增课程被回滚为备份点，`pre-restore-*` 快照存在，页面重载后仍保持登录；另以损坏 zip 触发可见失败提示并保留现场，再用真实包重试成功） | 同环境/全新环境/迁移后数据一致；in-app 恢复保持发起会话有效（运维脚本与 `--restore` 仍回滚 sessions，runbook 已注明，O-1） |
| AC-EXP-07 | P0 | 通过 | `api`（`POST /api/data/delete` 缺/错 confirm → 422 `{code:'confirm_required',retryable:false,errors.confirm}`；`{confirm:'delete-all'}` → 202 job → `done`，`result.irreversible:true`/`kept:['auth.json','master.key']`；业务表/凭据/备份/文件/配置/密钥全部清空，`auth.json` 与审计日志保留并重置；重启不重新种子）；`e2e`（✅ round 4：Account `Delete my account` 对话框 8 项后果、`This can't be undone…`、`DELETE` 二次确认；真实执行后 toast、`/app` 空态（`Get set up`，无样例课程），各模块空、`files/` 空、`config/config.json`/`keys.json`/`backups/` 清空、`auth.json` 保留、日志仅 `delete-all ok`；截图 09/28） | 导出全部（archive + Full backup）与删除全部均实测；无专有格式锁定（开放 zip/Word/Markdown/CSV/Anki/xlsx）；D-M4B-4 关闭 |
| AC-EXP-08 | P0 | 通过 | `e2e`（延迟 `/items/*/doc`→`Getting … ready…` 进度 toast；注入 `URL.createObjectURL` 抛错→`Couldn't make Welcome to BiliMind.md` 错误 toast、无下载事件、重试成功；✅ round 5：课程菜单离线页 422 `course_empty` 注入 → toast 显示服务端 `message`+`hint`、无下载事件、`unroute` 后重试成功；✅ round 4：损坏 zip 恢复 → `The backup couldn't be restored. Nothing was changed.`，对话框保留、活数据未变、换真实 zip 重试成功）；`probe`（✅ round 5：真实 422 `course_empty`（空课程）、真实 404（删除课程后）、真实 503 `export_unavailable`（`BILIMIND_TEMPLATE` 缺失的宿主）、422 `invalid_request`（按服务端真实响应体渲染）均显示服务端 `message`（有 `hint` 时一并显示）、无下载/半截文件；`invalid_request` 解除后重试成功；慢导出显示 `Getting … ready…` 并在成功后消失；401 清会话跳 `/login?next=/app/courses/<id>`、无下载；`filename*` 中 `../` 与畸形编码的清洗/回退；截图 32–36）；`api`（备份写入失败 → job `failed`/`error:{code:'storage_io',message,hint,retryable:true}`、无 `.partial`/临时残留、修复后重试 `ready`；恢复非 zip → `invalid_archive`、哈希不符 → `integrity_failed`、活数据不变；上传写入失败 500 storage 信封无行、重试 201；缺失 blob 404） | 导出/备份/恢复/上传的失败路径、重试、进度与不把半截当成功均验证；轮询中进度字段（percent/phase）由 job 契约断言；真实 ENOSPC 未注入（U-3） |
| AC-EXP-09 | P1 | 通过 | `e2e`（390×844：笔记页 `More for this page` → `Download as Markdown` 捕获真实下载 `Welcome to BiliMind.md`；✅ round 5：课程 actions sheet → `Download calendar (.ics)` 真实下载 `Learning how to learn – calendar.ics`；设置 Usage/Preferences 在 390×844 与 768×1024 无横向溢出；截图 21–24）；`probe`（✅ round 5：390×844 course sheet 展示并可下载 `Download offline course page`（1,386,423 B）；手机/平板/桌面三端课程菜单、截止日期页脚、任务页脚均展示 `Calendar (.ics)`，页脚与页面无横向溢出，手机无未捕获错误；截图 38） | 已补验手机/平板课程菜单、截止日期与任务导出入口；未逐一代入手机执行的格式见 U-4 |
| AC-SET-01 | P0 | 通过 | `e2e`（Account → Profile 显示首字母 `O` 与 `Avatar pictures aren't supported on this self-hosted instance; your initials are shown.`；`Display name` 改为 `Ada Lovelace` → Save → 刷新后保持、首字母变 `AL`、`GET /auth/me` 一致；语言 es 即时生效并保持；时区 `Europe/Rome` 保存并保持；日期格式 `mdy` 保存并保持）；`api`（name/locale/companion/reading 跨重启持久；非空 `avatar_url` PATCH → 422 且 `name` 不生效、`avatar_url` 保持 `null`（DEV-111，main `b666cf7`）；`{avatar_url:null,name}` → 200） | 按 DEV-107 R6b/R6c 口径；D-M4B-8 关闭；DEV-111 已入基线，`m4b-acceptance.test.ts` 已按 422 断言通过 |
| AC-SET-02 | P0 | 通过 | `e2e`（主题 Light/Dark/System 切换并刷新保持；阅读设置 Text size/Typeface/Width/Background → Larger → `Set as default` → 刷新后 105%；课程侧栏折叠 `bm:course-sidebar=closed` 刷新保持；截图 16/17） | 侧栏拖拽宽度未逐一操作（走查 `panel-width.ts` localStorage `bm:panel:*`） |
| AC-SET-06 | P0 | 通过 | `e2e`（Settings → Account：`Download everything`（archive 真实下载）、`Download full backup`（真实 job + zip 下载）、`Restore from a backup…`（真实上传恢复 + 失败可见可重试）、`Delete my account`（真实删除全部数据）全部可用；截图 25–28）；`api`（`/api/data/*` 全链路断言） | D-M4B-4 关闭（DEV-90 + DEV-93） |
| AC-SET-07 | P0 | 通过 | `e2e`（Preferences 含 REMINDERS 三开关 + Browser notifications 通道说明；Today's plan 关闭→保存→刷新保持；共 6 开关 = Quiet AI + Make me try first + 4 提醒）；既有 `reminders-notifications.test.ts` 全通过；`api`（偏好跨重启保持） | 浏览器通知通道在 `127.0.0.1` 安全上下文可用；不支持/拒绝态文案走查 `reminders.ts` |
| AC-SET-08 | P0 | 通过 | `e2e`（9 标签官方顺序 `Usage｜Spending｜Preferences｜Integrations｜Account｜Plan & billing｜API keys｜Team｜Local logs`；默认 Usage；未知 `?section` 回退 Usage；8 个深链正确；Plan & billing `Local (single user)` / `None — nothing is billed here.` 无升级/价格；Team 单账户无邀请按钮；Local logs 保留） | 对照 `exported/i18n/locales/en/settings.json:5-12`；D-M4B-6 关闭 |
| AC-SET-09 | P0 | 通过 | `e2e`（Sign out → `/login`、旧 token 401、重新登录数据在；Account `Delete my account` 真实执行：确认流 → 删除全部业务数据/文件/设置/密钥/备份，保持登录可用并落到空应用；账户菜单提供 Settings/Sign out）；`api`（delete-all 后调用会话仍 200，重启后登录仍可用） | “Delete account＝删除 Operator 全部数据”已真实执行；D-M4B-4 关闭。注：delete-all 只保留发起删除的会话，其它 API token 失效（O-14） |
| AC-SET-10 | P0 | 通过 | `e2e`（Quiet AI 开：笔记页 `[aria-label="Ask Bili"]` 2→0 且刷新保持，关：恢复；Make me try first 保存并保持；Share 行为静态诚实行 `No classes on this self-hosted instance. Nothing is shared with anyone.`、无开关；class 视图 `possible:false, sharing:false`；外部请求 0）；`api`（try-first 改变 ask grounding；share_results 持久） | Quiet AI 隐藏 AI 入口（设备级）；try-first 真实改变对话 grounding；Share 不伪造共享 |
| AC-SET-11 | P0 | 通过 | `api`（`{provider:'custom', base_url, models:{fast,smart}, key}` → 201 `id:3`/active/仅末四位；后续 ask 发往 `base_url` 且 `model='custom-fast'`；无效配置/bilimind 端点 422；`provider:'bilimind'` 422；响应/列表/日志/`keys.json` 无明文 key）；`e2e`（Provider 选项 `openrouter/deepseek/custom` 无 bilimind；Custom 字段；空表单校验不发请求；`desktop-api.bilimind.com` 客户端拒绝；真实保存 201；页面 `In use: Custom (127.0.0.1:9) · fast e2e-fast · smart e2e-smart` + 末四位、无明文；凭据与日志无 key；截图 03–05） | D-M4B-2 关闭 |
| AC-SET-12 | P0 | 通过 | `api`（真实 ask 后 `usage.today_usd === spending.today_usd > 0`、`week_usd`、`on[]` 和 = `week_usd`、`plan:'local'`、`self_hosted:true`、`credits:0`、`packs:[]`）；`e2e`（空账本 `$0.00` + 空态文案；追加 $0.5 账本条目后 `$0.50 of $2.00`、`25% of daily limit`、`Resets at`、`This week $0.50`、`Chat 100%`、进度条 `aria-valuenow=25`、无 Pro/Credits/Packs；Usage→Spending 同显 `$0.50 of your $2.00 daily limit`；截图 01/02） | D-M4B-1 关闭 |
| AC-HOST-03 | P0 | 通过 | `api`（默认备份 zip 含 `companion.db` + `files/**` + `config/**` + `manifest.json`；同环境与全新环境恢复后上传文件字节、页面/白板、设置与偏好一致；运维脚本 `backup.sh`/`restore.sh` 往返同样通过）；`e2e`（UI Full backup → Restore → Delete 真实往返；截图 25–28） | 设置内与运维脚本两条路径均实测；D-M4B-4/5 关闭 |
| AC-HOST-04 | P0 | 通过 | `api`（`{url:null}`→POST 签发 `/api/companion/feed/<token>.ics`→无会话 GET 200 `text/calendar; charset=utf-8`/`no-store`/`BEGIN:VCALENDAR`+截止日期事件、HEAD 200、新增截止日期同链反映、轮换旧链 404 新链 200、只读不回写）；`e2e`（Integrations → Google Calendar → `Make my calendar link` 真实 `.ics` 链接；直接 fetch 200 含 `M4 Quiz`；`Make a new link` 后旧链 404 新链 200；官方说明文案保留；行状态 `Link made`/`Manage`；截图 07） | D-M4B-3 关闭；真实 Google/Apple/Outlook 客户端订阅未执行（U-1） |
| AC-DATA-04 | P0 | 通过 | `api`（上传 PNG → Bearer 200 字节一致、cookie 200、Range 206；host 重启+重登后同文件可取回；复制数据根到新路径后新 host 可取回）；`e2e`（课程 `Add materials → Upload files` 成功、`Filed under` toast；刷新、退出重登后仍在；`file_url` fetch 200/70B；截图 19；round 4：该文件进入 Full backup 并在恢复后字节 200） | 可下载/预览，可迁移存储目录 |
| AC-DATA-06 | P0 | 通过 | `api`（in-app `/api/data/*`：同环境 `backup_id` 与全新环境 raw zip 恢复后 `bootstrap` 行集、页面/白板文档、上传字节、偏好、caps、凭据、聊天与备份点一致；运维脚本 `backup.sh`/`restore.sh` 往返：`--include-secrets` 全新环境恢复后原密码登录、凭据可真实调用 provider）；`e2e`（UI 真实恢复后课程/卡片/截止日期/上传/姓名/凭据与备份点一致，`pre-restore-*` 快照存在） | 两条备份路径均验证；默认归档不含 `auth.json`/`keys.json`，全新环境需 `--include-secrets`+同主密钥（O-2） |
| AC-DATA-07 | P0 | 通过 | `api`（unversioned `user_version=0` 数据根启动时自动 `VACUUM INTO backups/pre-migration-v0-<UTC>.db`（integrity ok、user_version 0、行在）并迁移到 v1，数据保留、登录可用，事件 `backup:pre-migration:ok` + `migration:schema:ok(from:0,to:1)`；注入失败 v2 迁移 → 事务回滚、快照 `pre-migration-v1-*.db` 存在、`user_version` 仍 1、无半建表、旧版本重新启动成功且 `migration:schema:error` 已记录；重启 + 旧 `finish_kind:'none'` 归一化；`deploy/scripts/{backup,restore,rollback}.sh` 与 runbook 存在且声明升级前备份、回滚路径、`/api/data/backup` 与 `pre-migration`）；`e2e`（数据跨刷新/重登保持） | 迁移前自动快照满足“升级前自动或提示备份”；失败可回滚且数据完好；回滚路径已声明。Docker 真实镜像升级/回滚未执行（Docker 不可用，U-2）。D-M4B-9 关闭 |
| AC-DATA-08 | P0 | 部分 | `api`（`files/` 拒写 → 上传 500 `{code:'storage_io',message:'…Nothing was saved…',hint,retryable:true}`（字段齐全）、无新行、无 tmp 残留、`storage` 日志事件；修复后重试 201；删除 blob 后 GET 404；备份写入失败 job `error:{code:'storage_io',retryable:true,hint}`、无 `.partial`/`.work-`、重试 `ready`；缺失/损坏归档恢复失败且不改活数据）；`e2e`（上传故障注入 → 可见 toast、无行；恢复后重试成功；截图 20） | 后端错误形状/原子写入/无虚假成功/重试全部通过；**上传失败时 SPA toast 仍为通用文案**（`Check the connection and try again.`），无针对性恢复建议 → 待 DEV-108（D-M4B-10）；真实 ENOSPC 未注入（U-3） |
| AC-DATA-10 | P0 | 通过 | `api`（delete-all job `done`：12 个集合全空、凭据/备份为空、`files/` 空、`config/config.json` 与 `keys.json` 不存在、`backups/` 空、`auth.json` 保留、日志重置仅 `delete-all ok`、marker 在数据根除日志外无残留、重启不再种子）；`e2e`（真实 UI 删除后 `/app` 空态 `Get set up`、无样例课程，存储/API 检查全空；界面有“下载完整备份/备份文件由用户自行保管”提示；截图 28） | D-M4B-4 关闭 |

**计数**：通过 24 · 部分 1 · 失败 0 · unknown 0（共 25 条；其中 P1 1 条 `AC-EXP-09` 通过；唯一部分为 `AC-DATA-08`，DEV-108 已入 main `02e5ac3`，待 update-branch 后复验）。

## 3. 缺陷清单（不修根因；owner 为推断，供 @trigger 路由）

**round 5 状态**：D-M4B-1/2/3（round 2）、D-M4B-6/8（round 3）、D-M4B-4/5/9（round 4，DEV-90）、**D-M4B-7（round 5，DEV-104/105/106，PR #98）** 均已复验关闭；仍开放：**D-M4B-10**（存储失败 UI 文案；DEV-108 已合入 main `02e5ac3`，PR #98 基线未含，待 update-branch 后复验）。本轮未发现新的阻断缺陷。

### D-M4B-1（P0，@valve / DEV-89）— `/companion/usage` 全 0 占位 — ✅ round 2 关闭（main `0f4bad59`）
### D-M4B-2（P0，@valve / DEV-89 + @palette）— 不支持自定义 OpenAI 兼容 provider — ✅ round 2 关闭（main `0f4bad59`）
### D-M4B-3（P0，@valve / DEV-89 + @palette）— 日历订阅 `.ics` 路由与界面缺失 — ✅ round 2（服务端）+ round 3（UI）关闭
### D-M4B-6（P0，@palette / @doop，DEV-93）— 官方 7 个设置标签只存在 4 个 — ✅ round 3 关闭（PR #78）
### D-M4B-8（P2，@palette + @valve，DEV-107 R6b）— 头像/显示名 — ✅ round 3 按 R6b 关闭（DEV-111 的 `avatar_url` 422 已入 main `b666cf7`，断言已同步）

以上关闭项的历史复现与证据保留在 round 1–3 报告记录（git 历史）与 `docs/qa/m4-b-evidence/`；当前守卫已全部转为普通断言并通过。

### D-M4B-4（P0，@valve / DEV-90 + @palette）— 设置无备份/恢复/删除全部数据入口与 API — ✅ round 4 关闭（main `4300b61b`）

- **round 4 复验**：`m4b-acceptance.test.ts`「validates the delete confirmation…」「delete-all removes…」「settings full backup…」「restores by backup_id…」「rejects a non-zip…」「a backup that cannot write…」全部转正并通过（20 passed、0 `it.fails`）；`e2e-m4b.mjs` 的 `data-management` 段真实走通 Full backup → 损坏包失败重试 → 真实包恢复 → 删除全部（截图 25–28）。旧现状探针「has no data-deletion endpoint…」与 `it.fails`「the settings UI backup zip exists…」已删除/改写为 `/api/data/*` 契约断言。
- **首轮复现（main `46399f7`）**：设置仅 4 标签、Backup.vue 未被引用、5 个候选端点均 404。

### D-M4B-5（P0，@valve / DEV-90 + @palette）— 用户侧完整备份包与恢复入口 — ✅ round 4 关闭（main `4300b61b`）

- **round 4 复验**：默认 Full backup zip 含 `manifest.json`（`bilimind-backup/1`、`sqlite_user_version:1`、`secrets_included:false`、DB sha256/统计）、`companion.db`（integrity ok）、`files/**`（上传件；web 录音/附件同为 items+files，落在同一 `files/` 目录）、`config/**`、`logs/acceptance.jsonl`；不含 `auth.json`/`keys.json`/`master.key`；`include_secrets:true` 只增加 `auth.json`+`keys.json`，永不含 `master.key`（API 测试）；UI 下载的真实包内容与上述一致（E2E）。恢复同环境/全新环境往返通过（见 AC-EXP-06）。
- **首轮复现**：`bundle.ts` 的阅读 archive 按设计不含上传件/设置，已由 `Full backup` 承接并在 UI 文案明示（O-11）。

### D-M4B-7（P0，@palette + @valve；DEV-104/105/106）— 离线单文件课程页导出与 `.ics` 文件导出缺失 — ✅ round 5 关闭（PR #98 `39e2cf8`，base main `9896801`）

- **round 5 复验（verified）**：PR #98 构建的 SPA/host 上，课程菜单（课程页 / 书架卡片与列表 / 手机与平板 sheet）新增 `Download offline course page` 与 `Download calendar (.ics)`；截止日期页脚新增 `Calendar (.ics)`（单课程）；任务视图导出行新增 `Calendar (.ics)`（全量）。`e2e-m4b.mjs` 两条原 XFAIL 已转正为真实下载断言（入口文本 + 下载事件 + 文件名 + 内容 + 422 拒绝→无半截→重试），独立复核确认非放宽；`e2e-m4b`：**112 PASS · 0 FAIL · 0 XFAIL**；独立探针 `m4b-export-ui-probe.mjs`：**77 PASS · 0 FAIL**（Bearer+Blob、`filename*` 优先与清洗、响应头/长度/哈希、`.ics` 与实时数据 4/4 与 6/6、离线页对照 `/api/courses`/`/api/nodes` 逐行一致、停服 `file://` 打开 0 网络、真实 422/404/503/401、三端视口）；`offline-open.mjs` 13 PASS；`server-export-ui.test.ts` 10/10。证据：`docs/qa/m4-b-evidence/{e2e-m4b-run,m4b-export-ui-probe-run,offline-open-dev106-run}.txt`、截图 29–38、导出样本 `Learning how to learn – calendar.ics` / `BiliMind – calendar.ics`。
- **首轮复现（main `46399f7`，round 4 仍在）**：页面菜单、白板菜单、课程菜单、截止日期与任务导出行均无 offline/单文件/HTML 或 `.ics` 入口；离线 player 模板仅由 `overlay/shell/src/main/folder-host.ts:12,35`（桌面/CLI folder 构建）使用；DEV-89 的 `/companion/feed` 是订阅 feed，不提供文件导出。
- **期望 / 实际（首轮）**：可导出离线单文件课程页并在断服务后直接打开阅读；可导出 `.ics` 日历文件；当时二者均不存在（`AC-EXP-03` 失败；`AC-EXP-01/02` 部分）。

### D-M4B-9（P2，@valve / DEV-90）— 升级前自动备份与版本化迁移框架 — ✅ round 4 关闭（main `4300b61b`）

- **round 4 复验**：`store.ts` 采用 `PRAGMA user_version` 迁移；启动发现 pending migration 先 `VACUUM INTO backups/pre-migration-v<from>-<UTC>.db`，快照失败则拒绝迁移；迁移失败事务回滚、旧版本可再启动、数据完好；runbook（DEV-92）更新升级/迁移/回滚与 `pre-migration` 事件说明。`m4b-acceptance.test.ts` 新增迁移演练用例通过（见 AC-DATA-07）。真实 Docker 镜像切换/回滚仍属 U-2（环境无 Docker）。

### D-M4B-10（P2，@valve / DEV-90 #5 + @palette；DEV-108）— 存储失败 UI 文案仍为通用提示

- **复现（round 4，部分修复）**：① API 侧已修复：上传写入失败返回 `{code:'storage_io',message:'…Nothing was saved…',hint,retryable:true}`（不再是无结构 500），验收日志记录 `storage` 事件，原子写入无残留；备份写入失败 job 同样返回 `storage_*` 信封与 `hint`；PR #78 的 Account 备份错误态会显示 `storage_full` 专用提示 `Free up space on the server and try again.` 与 `Try again`。② UI 侧仍开放：课程/页面/对话上传失败时 SPA toast 仍为 `<file> didn't upload. Check the connection and try again.` / `Couldn't add <file>` + `Check the connection and try again.`，不区分磁盘满/权限/I/O，也没有针对性恢复建议。
- **期望 / 实际**：AC-DATA-08 要求“界面出现可见错误与恢复建议”；后端已满足结构/不虚假成功/可重试，前端上传错误文案待 DEV-108。
- **证据**：`m4b-acceptance.test.ts`「a failed file write…」（storage_* 信封断言）、「a backup that cannot write…」；`e2e-m4b.mjs` 上传故障注入 PASS（截图 `20-upload-failure-toast.png`）；`overlay/app/pages/app/courses/[id].vue:1159-1175`、`overlay/app/components/page/Workspace.vue:147-156`。

## 4. 横切项核对

| 项 | 结果 | 证据 |
|---|---|---|
| 0 `bilimind.com` 出站 | 通过 | E2E 与探针 `external.length === 0`；离线页 `file://` 0 网络请求；host 验收日志不含 `bilimind.com` / `egress_blocked`；API 套件仅 `127.0.0.1` fake provider |
| 三端视口 | 通过 | 手机 390×844（笔记页导出、课程 sheet 离线页与 `.ics`、设置 Usage/Preferences 无横向滚动，截图 21–23、38）；平板 768×1024（课程/截止日期/任务导出入口无溢出、设置无溢出，截图 24）；桌面 1440×900 全流程（截图 29–31、37）；探针断言三端课程菜单、截止日期页脚、任务页脚无横向溢出 |
| 导出入口结构（DEV-106 假设） | 一致（对照 `exported/` 结构） | 课程菜单在官方 `Download this course` 之后放离线页与单课程 `.ics`（`exported/app/companion/course-menu.ts:171`）；截止日期页脚在官方 `Spreadsheet`/`CSV` 之后放单课程 `Calendar (.ics)`（`exported/app/components/companion/course/Deadlines.vue:261-279`）；任务视图在官方 `Spreadsheet`/`CSV` 之后放全量 `Calendar (.ics)`（`exported/app/pages/app/tasks/index.vue:494-514`）；`calendar(scope?)` 与官方 `spreadsheet(scope?)`/`tasksCsv(scope?)` 同范围口径（课程页/截止日期=课程；任务=全部+未归属）。官方 `exported/` Web UI 无 `.ics`/离线页菜单（这两项为自托管新增能力）；真站对照归 U-5 |
| 数据持久化（刷新/重登/重启/迁移） | 通过 | `AC-DATA-04` 重启+重登+数据根复制；`AC-DATA-06` 备份/恢复往返；`AC-DATA-07` unversioned→v1 迁移与失败回滚；偏好/设置跨刷新与重启 |
| 上传/附件/预览 | 通过 | `AC-DATA-04` API + E2E；cookie 鉴权取回图片、Range 206、缺失 404；上传件进入 Full backup 并随恢复回来 |
| 导出内容一致性 | 通过（全部格式） | 页面 md/docx/txt、课程 zip 页面与卡片、xlsx、CSV、Anki、archive zip、Full backup、`.ics`（逐事件对照实时行）、离线课程页（对照 `/api/courses`、`/api/nodes`、cards、assets sha256）逐项比对；见 `AC-EXP-01/02/03` |
| 备份密钥策略 | 通过（符合文档） | 默认备份不含 `auth.json`/`keys.json`/`master.key`；`include_secrets` 只加前两者，`master.key` 永不入包；运维 tar.gz 脚本同策略（O-2） |
| 失败不虚假成功 | 通过 | 导出失败无下载事件（含真实 422/404/503 与 401）；成功仅在响应完整、Content-Type 匹配且非空时保存为题名文件；上传/备份失败均为 storage_* 信封且无行/无 `.partial`/无 tmp；恢复失败为 `invalid_archive`/`integrity_failed` 且活数据不变；delete 失败保留会话与错误（API 覆盖） |
| 页面错误 / 控制台 | 通过 | E2E `errorsOnPage=0`、探针 0 未捕获错误、离线 `file://` 0 控制台/页面错误；0 外部请求 |
| 真实 provider key | 未执行（unknown） | 无 Operator key；全部 AI 调用走 fake provider（U-8） |
| 设置/数据管理真实面 | 通过 | 9 标签与深链、Usage 与 Spending 同账本、API keys 自定义 provider、Google Calendar feed、Account 资料/archive/Full backup/Restore/Delete（round 3–4） |

## 5. 观察项（不单独阻塞，交 @trigger / @wire / @merge 判断）

- **O-1（round 4 更新）**：`restore.sh` 与 CLI `--restore` 恢复 `companion.db` 会回滚 `sessions`，备份后签发的会话需重新登录；**in-app 恢复**（`/api/data/restore`）保持发起会话有效（DEV-90 契约，E2E 验证）；DEV-92 已在 runbook §4.2/§4.3 写明。
- **O-2**：默认备份不含 `auth.json`/`keys.json`、永不含 `master.key`；全新环境迁移需 `--include-secrets` + 同一 `BILIMIND_MASTER_KEY`（运维脚本路径已在 `AC-DATA-06` 验证）；in-app raw zip 恢复用默认包也不会覆盖本机 `auth.json`（API 测试）。
- **O-3**：课程页 `Dates` 按钮打开日期气泡，完整截止日期视图需点底部 “All dates, and grades so far” 或 `?tab=deadlines`；导出行在该视图底部。
- **O-4**：页面 “Print or save as PDF” 在 web 构建经 `window.print()` 打开浏览器打印对话框（不产生应用内 PDF 文件）；白板 “Download as PDF” 产生真实 PDF 文件。若 `AC-EXP-01` 期望 web 端页面也生成 PDF 文件，需 @wire 澄清（DEV-107 口径未覆盖此项）。
- **O-5（round 5 更新）**：`e2e-m4b.mjs` **0 XFAIL**（112 PASS · 0 FAIL；两条导出 XFAIL 已转正为真实下载断言，`xfail()` 已移除）；`m4b-acceptance.test.ts` 20/20 通过；独立探针 `m4b-export-ui-probe.mjs` 77/77 通过。
- **O-6（round 5 更新）**：全 `pnpm --filter @bilimind/web test` 为 **16 files · 230 passed + 2 expected fail**；这 2 个 expected fail 不属于本包（来自 `apps/web/test/m4a-acceptance.test.ts` 的 AC-SRC-01/03 守卫，归 DEV-86 验收 A）。本轮复跑 `pnpm --filter @bilimind/companion test`：17 files · 301 passed（未命中时区 flake）；`web`/`companion` typecheck 通过。
- **O-7（round 3 关闭）**：`?section=` 深链全部落到对应标签，未知 section 回退 Usage。
- **O-8**：E2E 课程上传走 `Add materials → Upload files`（课程自己的 picker）；页面上另一个隐藏 `input[type=file]` 属聊天 composer，勿用 `.first()`。
- **O-9 / O-12 / O-13（round 4 关闭）**：`/api/data/*`、DEV-94 集成后端已入 main，round 3 的 404 错误态不再出现；Delete-all 与 Full backup 已按真实后端走通（E2E `data-management` 段）。
- **O-10**：Profile 首字母：单词名 `Operator` → `O`，两词名 `Ada Lovelace` → `AL`；E2E 改名验证后已恢复 `Operator`。
- **O-11（round 4 关闭）**：`AC-EXP-04` 按新口径判定——官方 `Download everything` 是阅读/交换 archive（不含上传件/聊天/设置，文案已明示），含软件设置的完整备份由 `Full backup` 承接并已实测。
- **O-14**：`delete-all` 只保留发起删除的会话（`keepSession`），其它设备/脚本的 token 会被清掉（契约行为）。E2E 在删除后重新登录 API 验证空态；runbook 可提示“其它设备需重新登录”。
- **O-15**：in-app restore 保留 `backups/pre-restore-<UTC>/` 快照（含当时的 `auth.json`/`keys.json` 副本），随后的 delete-all 会清空 `backups/`（含该快照）；需保留回滚点时应在 delete 前自行导出。
- **O-16（round 5 新增）**：`selfhosted.m4.export.*` 七个 locale 文件均含新键且非空（守卫 10 项断言），但 es/fr/pt/ru/tr/uz 的值为英文——与既有 `m4.*` 键同样现状，非本单回归；如需本地化可另立单。
- **O-17（round 5 新增）**：`filename*` 中的 `/`、`\`、控制字符由 SPA 清洗为 `-`（`..%2F..%2Fevil.html` → `a.download = ..-..-evil.html`）；Chromium 保存前再把前导 `..` 规整为 `-..-evil.html`，无路径穿越。畸形 `filename*` 回退到 ASCII `filename`；没有可用名字时回退到 SPA 呼叫方名称。
- **O-18（round 5 新增）**：成功保存的条件是 `response.ok`、Content-Type 前缀匹配（离线 `text/html`、日历 `text/calendar`）且 Blob 非空；否则报 `badResponse`，不把 200 的 HTML 错误页当文件。`Content-Length` 与实际下载字节逐次核对一致。

## 6. unknown 清单与获取方式

| 编号 | 项 | 原因 | 获取方式 |
|---|---|---|---|
| U-1 | 真实日历客户端（Google/Apple/Outlook）订阅 `.ics` | 已用 ICS 抓取校验验证服务端 feed 与设置页生成链接（内容/变化/轮换失效）；本机无真实第三方日历客户端 | 在 Google Calendar / Apple Calendar / Outlook 以“从 URL 添加”订阅设置页链接，确认事件出现与旧链失效 |
| U-2 | Docker 镜像升级 / 回滚演练（AC-DATA-07） | Docker daemon 不可用、无旧版本镜像；已做 host/store 级迁移、pre-migration 快照与失败回滚演练、runbook 核对 | 按 `docs/runbooks/self-hosted-web.md` 在 Docker 环境执行 `BILIMIND_IMAGE_TAG` 切换 + `rollback.sh` 演练 |
| U-3 | 真实磁盘满（ENOSPC）/ 存储损坏注入（AC-EXP-08、AC-DATA-08） | 本机未制造 ENOSPC；以目录拒写（ENOTDIR/EISDIR，走同一 storage 分类）与删除 blob 代理 | 在 Linux 用小分区/配额或 `fallocate` 制造 ENOSPC 复跑故障注入 |
| U-4 | 手机视口下的课程 zip / 白板 PDF 等其他导出 | round 5 已补：390×844 课程 sheet 的离线页与 `.ics` 真实下载、三端课程/截止日期/任务导出入口无溢出；其余格式共用 `downloadFile` | 手机视口逐一点击课程菜单/白板菜单剩余格式验证 |
| U-5 | 与 bilimind.com 官方 Web UI 的交接日对照 | 无官方账号/未访问；round 5 已对照仓库 `exported/` 官方菜单结构（见 §4 导出入口结构），官方托管站点是否展示同样菜单文案仍未知 | Operator 用官方账号对照设置 7 标签与导出入口 |
| U-6 | 本 PR 的 CI 状态 | 本轮按 trigger 约定未查询也未等待 GitHub Actions；本地已跑 typecheck / web+companion test / E2E / 独立探针 / offline-open | 打开 PR 页查看 checks |
| U-11 | 真实桌面 e2e（Electron，`apps/companion` `pnpm e2e`） | 本轮按 trigger 约定以 CI `test (ubuntu-latest)` 为准，未在本机 Windows 跑完整桌面 e2e（Windows 无 Linux keychain 文案差异属已知环境限制） | 查看 PR #98 的 CI `test (ubuntu-latest)` 结果，或在 Linux 运行 `pnpm spa && pnpm build && pnpm e2e` |
| U-8 | 真实 Operator provider key 下的 AI 与账本一致性 | 环境无 Operator key（fake provider 已验证账本与 usage 的差异） | 配置真实 key 后重跑 `m4b-acceptance.test.ts` |
| U-9 | 真实自定义 provider 端点上的端到端调用（UI 保存 → ask → 计费） | E2E 中自定义 provider 的 base_url 为不可达占位 `http://127.0.0.1:9/v1`（保存/展示/不回显已验证；路由由 fake provider API 测试覆盖） | 配置真实 OpenAI 兼容端点后从 UI 保存并发起一次对话，核对模型与账本 |
| U-10 | 录音/视频附件的备份恢复字节级校验 | 备份 `files/` 目录覆盖所有上传件（录音在 web 端同样作为 items+files 落盘）；本轮以 PNG 上传件做了字节级往返，未单独上传录音文件 | 在 UI 录制一段音频后做 Full backup → 恢复并回放校验 |

## 7. 证据索引

- `docs/qa/m4-b-evidence/e2e-m4b-run.txt`：E2E 全量断言输出（round 5：**112 PASS · 0 FAIL · 0 XFAIL**）。
- `docs/qa/m4-b-evidence/m4b-export-ui-probe-run.txt`：DEV-106 独立探针输出（round 5：**77 PASS · 0 FAIL**）。
- `docs/qa/m4-b-evidence/offline-open-dev106-run.txt`：断服 `file://` 守卫输出（round 5：**13 PASS**）。
- `docs/qa/m4-b-evidence/m4b-acceptance-vitest-run.txt`：API 套件 verbose 输出（round 5：**20 passed**）。
- `docs/qa/m4-b-evidence/server-export-ui-vitest-run.txt`：新增导出 UI 守卫 verbose 输出（round 5：**10 passed**）。
- `docs/qa/m4-b-evidence/companion-suite-dev106-run.txt`：`pnpm --filter @bilimind/companion test` 输出（round 5：**17 files · 301 passed**）。
- `docs/qa/m4-b-evidence/web-suite-dev106-run.txt`：`pnpm --filter @bilimind/web test` 输出（round 5：**16 files · 230 passed · 2 expected fail**）；`web-suite-run.txt` 为 round 4 留档。
- `docs/qa/m4-b-evidence/{build-spa,build-host,companion-typecheck,web-typecheck}-dev106.txt`：构建与类型检查日志（round 5）。
- 截图（`docs/qa/m4-b-evidence/`，37 张）：
  - 设置/Usage：`01-settings-usage-empty.png`、`02-settings-usage-ledger.png`、`03-settings-api-keys.png`、`04-settings-api-keys-custom-form.png`、`05-settings-api-keys-saved.png`
  - Integrations/Account：`06-settings-integrations.png`、`07-settings-integrations-calendar.png`、`08-settings-account-profile.png`、`09-settings-account-delete-dialog.png`
  - 导出：`11-page-export-menu.png`、`12-board-export-menu.png`、`13-course-export-menu.png`、`14-export-progress-toast.png`、`15-export-failure-toast.png`
  - 偏好与上传：`16-settings-preferences.png`、`17-settings-preferences-dark.png`、`18-quiet-ai-note.png`、`19-course-materials-upload.png`、`20-upload-failure-toast.png`
  - 多端：`21-phone-note-page.png`、`22-phone-settings-usage.png`、`23-phone-settings-preferences.png`、`24-tablet-settings-preferences.png`
  - 数据管理（round 4）：`25-settings-account-full-backup.png`、`26-settings-account-restore-failure.png`、`27-settings-account-restored.png`、`28-settings-account-deleted-empty.png`
  - DEV-106 导出入口（round 5，独立探针）：`29-dev106-shelf-course-menu.png`、`30-dev106-deadlines-export-row.png`、`31-dev106-tasks-export-row.png`、`32-dev106-offline-course-empty-toast.png`、`33-dev106-offline-404-toast.png`、`34-dev106-offline-invalid-request-toast.png`、`35-dev106-offline-503-toast.png`、`36-dev106-401-login-redirect.png`、`37-dev106-offline-file-open.png`、`38-dev106-phone-course-menu.png`
- 导出样本（`docs/qa/m4-b-evidence/exports/`，15 个）：`Welcome to BiliMind.md` / `.docx` / `.txt`、`How learning sticks.png` / `.pdf`、`Learning how to learn.zip`、`Learning how to learn – deadlines.csv`、`Learning how to learn – deadlines and grades.xlsx`、`Tasks.csv`、`Deadlines, tasks and grades.xlsx`、`BiliMind backup 2026-12-25.zip`（官方阅读 archive）、`Learning how to learn – calendar.ics`（round 5 单课程）、`BiliMind – calendar.ics`（round 5 全量）、`bilimind-backup-20261225T001541Z.zip`（round 5 UI 下载的 Full backup：manifest/DB/files/config/logs；round 4 的 `bilimind-backup-20261224T212511Z.zip` 保留）。离线课程页由探针下载后校验，未落入 exports（1.38 MB）。
- 测试：`apps/web/test/e2e-m4b.mjs`（palette 更新）、`apps/web/test/m4b-export-ui-probe.mjs`（filter 新增）、`apps/web/test/m4b-acceptance.test.ts`、`apps/companion/test/server-export-ui.test.ts`（palette 新增）、`apps/web/test/offline-open.mjs`。

## 8. 合并状态与后续

- **PR #98（`agent/palette/dev-106-export-menu`，产品代码 head `39e2cf8`，base main `9896801`，本轮追加后 head `eac1f84`）**：palette 实现 DEV-106 导出菜单 UI；本轮 filter 追加提交仅测试/报告/证据（`apps/web/test/m4b-export-ui-probe.mjs`、`docs/qa/m4b-acceptance-report.md`、`docs/qa/m4-b-evidence/`），**不改产品代码、不改 `exported/`**。
- **合并事实（2026-12-25 复验时）**：`origin/main` 已前进到 `687927f`（含 DEV-108 `02e5ac3`、DEV-99 `4b20c69`、DEV-117 `687927f`、DEV-91 `226bde0` 等），PR #98 现 `BEHIND` main / `MERGEABLE`；本轮结论基于 PR head `39e2cf8`（不含 DEV-108）。合入前由 @merge 做 update-branch 并重跑 required checks；update-branch 后可另行复验 `AC-DATA-08`（DEV-108 已入 main）。
- **round 5（PR #98 `39e2cf8`）**：
  - 独立复核 palette 的两条 XFAIL→PASS：`e2e-m4b.mjs` 修改为真实下载断言（`.ics`：菜单项文本 + 下载事件 + 文件名 `Learning how to learn – calendar.ics` + `BEGIN:VCALENDAR`/`PRODID`/`X-WR-CALNAME`/`SUMMARY` 含 `M4 Quiz` 与 `M4 task`；离线页：菜单项 + 下载事件 + 文件名 `Learning how to learn – offline.html` + `<!doctype html>` + `#bm-assets` + `data:image/webp;base64` + 无外链 + 无 `__BM_COURSE__`），并补 422 拒绝→无半截→重试、截止日期/任务/手机入口；旧两条宽正则 XFAIL 与 `xfail()` 辅助函数已删除，未放宽其他断言。`e2e-m4b` 独立复跑：**112 PASS · 0 FAIL · 0 XFAIL**。
  - 独立探针新增 **77 项**全过（见 §1/§7）：覆盖 `e2e-m4b` 未覆盖的 shelf 卡片/列表菜单、平板 sheet、Bearer-only（cookie 被拒）、`filename*` 权威性/清洗/畸形回退、真实 503（缺失模板宿主）、真实 404（删除后）、422 `invalid_request`、401 重定向、三端页脚/页面溢出、内容逐项一致与停服 `file://`。
  - 报告矩阵更新为 通过 24 · 部分 1 · 失败 0 · unknown 0；D-M4B-7 关闭；剩余唯一部分 `AC-DATA-08`（DEV-108）。
- 本地校验：`web`/`companion` typecheck 通过；`web test` 16 files / 230 passed + 2 expected fail；`companion test` 17 files / 301 passed；`m4b-acceptance.test.ts` 20 passed；`server-export-ui.test.ts` 10 passed；`e2e-m4b` 112 PASS；探针 77 PASS；`offline-open` 13 PASS；构建成功（`main.cjs` 5228948 B + `folder-worker.cjs` 5593044 B）。
- 后续复验（@trigger 路由）：
  - DEV-108 落地后 → 复验 `AC-DATA-08` 上传错误 UI 文案与恢复建议（D-M4B-10 关闭），本包 25 条 AC 即可全通过。
  - 桌面 e2e 以 CI `test (ubuntu-latest)` 为准（本轮未等待）；Operator 可查看 PR #98 checks（U-6/U-11）。
- 复验命令：`node apps/web/test/e2e-m4b.mjs`、`node apps/web/test/m4b-export-ui-probe.mjs`、`node apps/web/test/offline-open.mjs` 与 `pnpm --filter @bilimind/web exec vitest run test/m4b-acceptance.test.ts`。
