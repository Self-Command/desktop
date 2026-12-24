# M4 验收报告 B — 导出/备份/恢复、设置与数据可靠性（DEV-87）

- **日期**：2026-12-25
- **验收人**：@filter（独立验收，未参与实现）
- **验收范围**：`docs/product/bilimind-self-hosted-web-acceptance-criteria.md` 中 M4 标签的 25 条 AC：`AC-EXP-01..09`（`AC-EXP-09` 为 P1，单列）、`AC-SET-01/02/06/07/08/09/10/11/12`、`AC-HOST-03/04`、`AC-DATA-04/06/07/08/10`。不含 DEV-86（搜索/导入/集成/文件夹建课）。
- **验收对象**：PR #78 分支 `agent/palette/f7d70b402731` @ `92c7fe8`（含 main `6dd7ceaf`，DEV-93 M4 UI）+ 本分支新增的测试/报告/证据（**不改产品代码**）。本轮为 **DEV-93 UI 落地后的复验（round 3）**：在 PR #78 构建的 SPA + host（真实 DEV-89 后端）上逐项复验 DEV-87 的 UI AC，并把 `e2e-m4b.mjs` 的 UI 守卫转正；DEV-90（`/api/data/*`）尚未入 main（PR #68 仍 CONFLICTING），Account 备份/恢复/删除的真实往返与 `AC-EXP-04..07` 功能面留待其合并后复验。
- **状态声明**：本报告与测试提交在 PR #78 分支；全部结论基于本机运行（真实 web host + 真实 Chromium + 本地 fake provider）；**无 CI 证据**（未查询 GitHub Actions），合并由 Operator 决定。

| 项 | 值 |
|---|---|
| 验证基线 | PR #78 `92c7fe8`（`agent/palette/f7d70b402731`，含 main `6dd7ceaf` = PR #69 + DEV-89 `0f4bad59`）；main 最新为 `231142e`（DEV-95，PR #78 待 update-branch） |
| 验证分支 | PR #78 分支（`apps/web/test/m4b-acceptance.test.ts`、`apps/web/test/e2e-m4b.mjs`、`docs/qa/m4b-acceptance-report.md`、`docs/qa/m4-b-evidence/` 的增量） |
| 构建对象 | `apps/web/dist/main.cjs`（4900 KB）+ `pnpm --filter @bilimind/web spa` 生成的 SPA（`apiBase=/api`），均取自 PR #78 `92c7fe8` |
| API 级回归 | `apps/web/test/m4b-acceptance.test.ts`：**13 passed · 1 expected fail（`it.fails`：备份端点，待 DEV-90）** |
| 浏览器 E2E | `apps/web/test/e2e-m4b.mjs`：**98 PASS · 0 FAIL · 2 XFAIL（仅 `.ics` 导出与离线课程页，待 DEV-104/105/106）**；输出 `docs/qa/m4-b-evidence/e2e-m4b-run.txt`；截图 24 张 + 导出样本 11 个（`docs/qa/m4-b-evidence/exports/`） |
| 全 web 套件 | `pnpm --filter @bilimind/web test`：**10 files · 143 passed + 7 expected fail**；`pnpm --filter @bilimind/web typecheck` 通过 |
| 环境 | Windows 11 Pro for Workstations 10.0.26200 · Node v24.22.2 · pnpm 10.18.1 · Chrome（playwright-core 1.64.1，headless，`channel: chrome`）· 本地 OpenAI 兼容 fake provider（`apps/companion/test/fake-provider.ts`，零花费、零外网）· Docker daemon 不可用 · 无 Operator 真实 provider key |
| 外网核对 | 浏览器仅访问实例源（E2E 跨切断言 0 次外部请求）；host 验收日志无 `bilimind.com` / `egress_blocked`；API 套件仅访问 `127.0.0.1` fake provider |

## 结论

**本包 M4 门槛：未达成但仅剩外部依赖**（首轮 main `46399f7`；round 2 main `0f4bad59` 复验 DEV-89；**round 3** 在 PR #78 `92c7fe8` 上复验 DEV-93 UI）。25 条 AC：**通过 11 · 部分 13 · 失败 1 · unknown 0**（其中 P1 1 条 `AC-EXP-09` 通过）。

**本轮（DEV-93 UI 落地后）转正为通过**：`AC-SET-08`（7 官方标签 + Spending / Local logs，共 9 标签、官方顺序、`?section=` 深链、未知回退 Usage、Plan & billing / Team 诚实单用户态）、`AC-SET-01`（按 DEV-107 R6b：显示名可编辑并持久、头像以首字母 + 诚实说明替代）、`AC-SET-11`（API keys 自定义 provider 表单 + 真实保存 + 不回声密钥 + bilimind 拒绝）、`AC-SET-12`（Usage 真实用量页，与 Spending 同账本）、`AC-HOST-04`（Integrations → Google Calendar 生成真实 `.ics` 链接、抓取校验、轮换旧链 404）。D-M4B-6（设置 7 标签）与 D-M4B-8（头像/姓名）关闭。

**部分项全部取决于尚未入 main 的 DEV-90（PR #68）或 DEV-104/105/106**：
- **D-M4B-4/5（P0，待 DEV-90）** Account 的导出/备份/恢复/删除 UI 已在 PR #78 就位并复验：官方 archive（"Download everything"）真实下载 zip；Full backup / Restore / Delete my account 的入口、后果说明、二次确认、错误态均验证；但 `/api/data/*` 尚未入 main——"Download full backup" 当前显示可见错误 `The backup couldn't be made. Nothing was changed. Try again.`（无文件、可重试），真实备份/恢复/删除往返待 #68 入 main 后复验 → `AC-EXP-04/05/06/07/08`、`AC-SET-06/09`、`AC-HOST-03`、`AC-DATA-10` 判部分（§3）。
- **D-M4B-7（P0，待 DEV-104/105/106）** 离线单文件课程页导出不存在（`AC-EXP-03` **失败**，`AC-EXP-01/02` 部分）；日历 `.ics` **文件导出**不存在（订阅 feed 已有，但导出文件未实现；E2E 仍留 2 条 XFAIL）。离线 player 模板只接入桌面/CLI 的 folder 构建路径（`overlay/shell/src/main/folder-host.ts:12,35`）。
- 另有 `AC-DATA-07/08` 部分（升级提示/迁移框架、存储失败文案：PR #78 已加 `storage_full` 提示与重试，上传通用文案仍归 DEV-108）。

工作正常且证据充分的部分：页面导出 Word/Markdown/纯文本、白板 PNG/PDF、课程 zip（页面 docx+md、xlsx、闪卡 CSV+Anki 文本），截止日期与任务 CSV/xlsx，导出内容与页面数据逐项一致；导出进度 toast、失败报错且不产出半截文件、可重试；设置 9 标签与深链；Integrations 20 项 7 组目录、搜索、hosted 诚实态、`?open=` 深链、真实日历订阅生成/轮换；Account 资料/archive/备份·恢复·删除确认流；主题/语言/时区/日期格式/阅读设置/侧栏折叠/提醒开关/Quiet AI/Make me try first/Share 单用户诚实态；Sign out 吊销会话；上传件在刷新、重登、host 重启、数据目录迁移后仍可取回（含 Range 与 cookie 鉴权），写入失败可见报错、无残留、可重试；服务端 `backup.sh`/`restore.sh` 的同环境与全新环境往返恢复（课程/主题/截止日期/卡片/计划/页面与白板文档/上传文件/聊天/偏好/设置/caps/凭据）全部一致；手机 390×844 与平板 768×1024 导出/布局无阻塞（含新设置 Usage/Preferences 无横向溢出）。

## 1. 验证环境与命令（可复现）

```sh
pnpm install --frozen-lockfile
pnpm --filter @bilimind/web spa            # Nuxt 静态构建 -> apps/companion/spa
pnpm --filter @bilimind/web build          # dist/main.cjs
pnpm --filter @bilimind/web typecheck      # 通过
pnpm --filter @bilimind/web test           # 10 files, 143 passed + 7 expected fail
pnpm --filter @bilimind/web exec vitest run test/m4b-acceptance.test.ts --reporter=verbose   # 13 passed | 1 expected fail
node apps/web/test/e2e-m4b.mjs             # 98 PASS · 0 FAIL · 2 XFAIL；输出与截图写入 docs/qa/m4-b-evidence/
```

- **E2E 架构**：`e2e-m4b.mjs` 启动真实 `apps/web/dist/main.cjs`（默认种子样例课程/页面/白板；数据播种全部走真实 API：截止日期、任务、卡片、课程内页面），真实 Chromium 驱动桌面 1440×900、平板 768×1024、手机 390×844 三视口；下载文件存入 `docs/qa/m4-b-evidence/exports/`。无 AI 调用、零花费、零外网。
- **XFAIL 约定**：断言“期望行为”的缺口守卫在缺口存在时打印 `XFAIL`（不计失败），缺口修复后会变为 `XPASS` 并使脚本失败，提示移除守卫并转正为 `PASS`。API 侧对应 `it.fails`。
- **API 套件内容**：Usage 与账本对比（真实账本：`today_usd`/`week_usd`/`on[]` 与 Spending 一致，`plan:'local'` 无虚假 credits/packs）、自定义 provider（201 + 字段校验 + 后续请求路由到 `base_url`/`custom-fast` + `bilimind` 端点拒绝）、日历 feed（`{url:null}`→POST 签发→无会话读 `.ics`→HEAD→新增截止日期即时反映→轮换旧链 404 新链 200）、删除全部端点现状探针、上传持久化与数据根迁移、`backup.sh`→变更→`restore.sh` 同环境往返、`--include-secrets` 全新环境恢复、写入失败注入、profile/偏好跨重启、`avatar_url`（`it.fails`）、Make me try first grounding 对比、重启 + 旧 `finish_kind:'none'` 启动归一化。
- **现状探针说明**：`m4b-acceptance.test.ts` 的「has no data-deletion endpoint on this main」断言 5 个候选路径当前为 404；DEV-90 落地后该用例会转红，用于提醒改写为 `/api/data/*` 实际契约。

## 2. 25 条 AC 判定矩阵

证据约定：`e2e` = `apps/web/test/e2e-m4b.mjs`；`api` = `apps/web/test/m4b-acceptance.test.ts`；截图/导出件位于 `docs/qa/m4-b-evidence/`。判定：通过 / 部分 / 失败。

| AC | 优先级 | 判定 | 证据 | 备注 |
|---|---|---|---|---|
| AC-EXP-01 | P0 | 部分 | `e2e`（页面菜单 Word / Markdown / plain text / Print or save as PDF；白板菜单 PNG / PDF；课程菜单 Download this course；截止日期 Spreadsheet+CSV；任务 Spreadsheet+CSV；XFAIL `.ics` 文件导出与 offline 入口）；`api`（备份含页面/白板/卡片/上传件） | 已覆盖：`.docx`、Markdown、纯文本、页面打印 PDF、白板 PNG/PDF、闪卡 CSV+Anki 文本（课程 zip 内）、`.xlsx`、CSV、官方 archive zip；**缺**：离线单文件课程页、`.ics` 日历**文件**导出（D-M4B-7，DEV-104/105/106）。页面 PDF 走浏览器打印对话框（无应用内 PDF 文件），白板 PDF 为应用内真实文件（见 O-4） |
| AC-EXP-02 | P0 | 部分 | `e2e`（页面标题+正文与 md/docx/txt 比对；课程 zip 页面 md 含 preview 文本；Cards.csv 含 front/back；Anki txt 含分隔头与卡片；xlsx 含 `M4 Quiz`；截止日期 CSV/xlsx 含 `M4 Quiz`；任务 CSV 含 `M4 task`；archive zip 含页面/表格/闪卡）；`api`（备份/恢复后行集、文档、文件一致） | 已提供的导出格式内容与页面当前数据一致、无截断；课时无独立导出、日历文件导出缺失，故部分 |
| AC-EXP-03 | P0 | **失败** | `e2e` XFAIL（page/board/course 菜单均无 offline / single-file / player / `.html` 入口）；走查：`packages/player` 模板仅由桌面/CLI folder 构建使用（`overlay/shell/src/main/folder-host.ts:12,35`） | 无离线单文件课程页导出，故“断服务后直接打开”无对象可测（D-M4B-7，DEV-104/106） |
| AC-EXP-04 | P0 | 部分 | `e2e`（✅ round 3：Account 显示 `Back up everything / Download everything` + `Full backup / Download full backup`；点击 `Download everything` 真实下载 `BiliMind backup 2026-12-25.zip`，含 `Pages/M4 Lecture notes.md|.docx`、`Deadlines, tasks and grades.xlsx`、`Cards.csv`、`Cards for flashcard apps.txt`；archive note 明确“Uploaded files, chats and settings are not in this archive — use Full backup for those.”与“AI keys are not included.”）；`api`（备份端点现状探针） | 官方阅读 archive 通过；**含设置/上传件/可恢复的 Full backup 端点待 DEV-90（PR #68）**——当前点击显示清晰错误 `The backup couldn't be made. Nothing was changed. Try again.`、无文件、可重试（D-M4B-4/5，DEV-90） |
| AC-EXP-05 | P0 | 部分 | `api`（服务端 `backup.sh` 归档含 `companion.db` 快照 + `files/` + `config/` + `logs/`；同环境/新环境往返验证上传 PNG、页面/白板文档、聊天线程、偏好与 caps 均恢复）；`e2e`（Account 文案明确 archive 不含上传件/聊天/设置，Full backup 文案声称含全部业务数据+文件+设置且不含 AI keys，但端点待 DEV-90） | 运维归档覆盖业务数据与必要文件；用户侧完整备份包（Full backup）**待 DEV-90 后端**；官方阅读 archive 按设计不含上传件/设置（D-M4B-5） |
| AC-EXP-06 | P0 | 部分 | `api`（同环境：备份→新增课程/改名/删卡片→restore，行集/文件/偏好/设置/caps/凭据/聊天/文档全部回到备份点；全新环境：`--include-secrets` + 同 master key 恢复后原密码登录、凭据可用并真实调用 provider；恢复日志 `backup:full:ok`/`restore:full:ok` 与 `pre-restore-*` 快照存在）；`e2e`（✅ round 3：`Restore from a backup…` 对话框—警告文案、非 zip 被拒、选择 zip 后 `Restore everything` 才可用，`Keep everything` 不触碰数据；截图 09 邻接） | 服务端运维恢复两条路径实测通过；用户侧 Restore UI 就位但上传/恢复端到端**待 DEV-90**（D-M4B-4，DEV-90）。观察：恢复会回滚 sessions，备份后签发的 token 失效，需重新登录（O-1） |
| AC-EXP-07 | P0 | 部分 | `e2e`（✅ round 3：导出全部＝archive 下载通过；Account `Delete my account` 打开 `Delete all data on this instance` 对话框：8 项后果清单、`This can't be undone. Download a full backup first…`、输入 `DELETE` 才启用 `Delete everything`、错误短语禁用；`Keep my account` 关闭后数据仍在）；`api`（`/api/auth/account` 等候选删除端点仍 404） | 导出全部与删除确认 UI 通过；**真实删除执行与无残留验证待 DEV-90**（D-M4B-4，DEV-90） |
| AC-EXP-08 | P0 | 部分 | `e2e`（延迟 `/items/*/doc` 读取→出现 `Getting … ready…` 进度 toast；注入 `URL.createObjectURL` 抛错→出现 `Couldn't make Welcome to BiliMind.md` 错误 toast、**无下载事件**、重试成功；✅ round 3：Full backup 点击后出现 `The backup couldn't be made. Nothing was changed. Try again.` + `Not found.`、无下载、`Try again` 可见；上传故障见 AC-DATA-08）；`api`（写入失败 500 非成功、无行、重试 201；缺失 blob 404） | 导出/上传/备份的失败、重试、进度已验证；备份/恢复失败的真实后端错误码与 `storage_full` 提示需 DEV-90 后端才能触发（PR #78 已实现 `storage_full` 提示文案，走查确认）；未做真实 ENOSPC 注入（U-3）；上传错误文案仍为通用文案（D-M4B-10 / DEV-108） |
| AC-EXP-09 | P1 | 通过 | `e2e`（390×844 手机视口：笔记页 `More for this page` → `Download as Markdown` 捕获真实下载 `Welcome to BiliMind.md`；新设置 Usage / Preferences 在手机 390×844 与平板 768×1024 无横向溢出；截图 21–24） | 其余格式在手机视口未逐一执行（共用 `downloadFile` 路径，U-4） |
| AC-SET-01 | P0 | 通过 | `e2e`（✅ round 3：Account → Profile 显示首字母头像（`Operator`→`O`）与说明 `Avatar pictures aren't supported on this self-hosted instance; your initials are shown.`；`Display name` 改为 `Ada Lovelace` → Save → `Saved` → 刷新后仍为 `Ada Lovelace`、首字母变 `AL`、`GET /api/auth/me` name 一致；语言切 es 立即生效并刷新保持；时区 `Europe/Rome` 保存到 active goal 并刷新保持；日期格式 `mdy` 保存到账户并刷新保持）；`api`（name/locale/companion.timezone/date_format/reading 跨重启持久；`avatar_url` PATCH 被忽略、保持 initials-only — DEV-107 R6b） | 按 DEV-107 R6b 口径（首字母 + 诚实说明）；D-M4B-8 关闭 |
| AC-SET-02 | P0 | 通过 | `e2e`（Settings 主题 Light/Dark/System 切换并刷新保持；阅读设置 Text size/Typeface/Width/Background 面板，Larger 后 `Set as default` 写入账户，刷新后 `105%` 仍在；课程侧栏折叠 `bm:course-sidebar=closed` 刷新保持；截图 16/17） | 侧栏拖拽宽度未逐一操作（`panel-width.ts` 走查：localStorage `bm:panel:*`）；官方项均存在且生效 |
| AC-SET-06 | P0 | 部分 | `e2e`（✅ round 3：Settings → Account 同时提供 archive 导出（`Download everything` 真实下载 zip）、`Download full backup`、`Restore from a backup…`、`Delete my account`；四者入口/对话框均可用）；`api`（`/api/data/*` 尚未入 main，备份端点 404） | 入口已全部就位；完整备份/恢复/删除的真实功能待 DEV-90（PR #68）入 main 后复验（D-M4B-4，DEV-90） |
| AC-SET-07 | P0 | 通过 | `e2e`（Preferences 含 REMINDERS：Today's plan / Deadlines and exams / Flashcards due 三开关 + Browser notifications 通道说明；Today's plan 关闭→保存→刷新后仍关，`preferences.companion.reminders.plan=false`；PR #78 后 6 个开关 = Quiet AI + Make me try first + 4 提醒）；既有 `reminders-notifications.test.ts` 全通过（生成/门控/列表/已读幂等）；`api`（偏好跨重启保持） | 浏览器通知通道在 `127.0.0.1` 安全上下文下为可用且开关可操作；不支持/拒绝态文案在 `reminders.ts` 走查确认 |
| AC-SET-08 | P0 | 通过 | `e2e`（✅ round 3：Web 设置 9 标签官方顺序 `Usage｜Spending｜Preferences｜Integrations｜Account｜Plan & billing｜API keys｜Team｜Local logs`；`/app/settings` 默认 Usage；`?section=not-a-section` 回退 Usage；`?section=plan|team|logs|integrations|account|keys|preferences|spending` 深链均落到对应标签；Plan & billing 诚实单用户态 `Local (single user)`/`None — nothing is billed here.` 无升级/价格；Team 单账户 `Owner · the only account on this instance` 无邀请按钮；Local logs 保留；截图 01/16） | 对照 `exported/i18n/locales/en/settings.json:5-12`；D-M4B-6 关闭（DEV-93 / PR #78） |
| AC-SET-09 | P0 | 部分 | `e2e`（Sign out → `/login`、旧 token `GET /api/auth/me` 401、重新登录数据仍在；✅ round 3：Account 的 `Delete my account` 对话框含后果说明与 `DELETE` 二次确认；账户菜单提供 Settings / Sign out）；`api`（删除候选端点 404） | Sign out 通过；Delete account＝删除 Operator 全部数据：UI 确认流已就位，**真实执行待 DEV-90**（D-M4B-4，DEV-90） |
| AC-SET-10 | P0 | 通过 | `e2e`（Quiet AI 开：笔记页 `[aria-label="Ask Bili"]` 2→0、刷新保持；关：恢复 >0；Make me try first 保存并刷新保持；✅ round 3：Share 行为静态诚实行 `No classes on this self-hosted instance. Nothing is shared with anyone.`、无 `cp-share-label` 开关；class 视图 `possible:false, sharing:false`；外部请求 0）；`api`（try_first 关/开后 ask 的系统上下文分别在无/有 `They turned on "Make me try first" for everything.`；share_results=false 持久） | Quiet AI 按其官方定义隐藏 AI 入口（设备级 localStorage）；Make me try first 真实改变对话 grounding；Share 单用户不伪造共享、不外发（PR #78 改为事实行） |
| AC-SET-11 | P0 | 通过 | `api`（round 2 转正：`POST /api/credentials {provider:'custom', base_url, models:{fast,smart}, key}` → 201，`id:3`、`active:true`、仅末四位；后续 `ask` 发往 `base_url` 且 `model='custom-fast'`；无效配置/bilimind 端点 422；`provider:'bilimind'` 422；响应/列表/日志/`keys.json` 不含明文 key）；`e2e`（✅ round 3：API keys Provider 选项 `openrouter/deepseek/custom` 且无 bilimind；Custom 显示 Base URL / Fast model / Smart model / Secret key；空表单校验不发送请求；`desktop-api.bilimind.com` 客户端拒绝；保存真实走 host → 201，页面 `In use: Custom (127.0.0.1:9) · fast e2e-fast · smart e2e-smart` + 末四位、无明文 key；`/api/credentials` 返回 active custom 且无明文；日志无 key；截图 03–05） | D-M4B-2 关闭（DEV-89 + PR #78） |
| AC-SET-12 | P0 | 通过 | `api`（round 2 转正：真实 ask 后 `usage.today_usd === spending.today_usd > 0`、`week_usd`、`on[]` 含 `companion_ask` 且和 = `week_usd`、`plan:'local'`、`self_hosted:true`、`credits:0`、`packs:[]`）；`e2e`（✅ round 3：空账本 Usage 显示 `$0.00`、`Costs appear here after your first request…`、`No cost recorded this week yet.`；追加 $0.5 账本条目后显示 `$0.50 of $2.00`、`25% of daily limit`、`Resets at`、`This week $0.50`、`Chat 100%`、进度条 `aria-valuenow=25`、无 Pro/Credits/Packs；Usage → Spending 链接打开 Spending 且同显 `$0.50 of your $2.00 daily limit`；截图 01/02） | D-M4B-1 关闭（DEV-89 + PR #78） |
| AC-HOST-03 | P0 | 部分 | 同 `AC-EXP-04..07`；`api`（运维归档含 `files/`，同一/全新环境往返恢复上传文件、页面/白板、设置与偏好通过）；`e2e`（Account 备份/恢复入口与错误态就位） | 服务端运维链通过；设置内完整备份/恢复端到端待 DEV-90（D-M4B-4/5，DEV-90） |
| AC-HOST-04 | P0 | 通过 | `api`（round 2 转正：`{url:null}`→POST 签发 `/api/companion/feed/<token>.ics`→无会话 GET 200 `text/calendar; charset=utf-8`、`no-store`、`BEGIN:VCALENDAR` + 截止日期事件、HEAD 200、新增截止日期同链即时反映、轮换后旧链 404 新链 200、只读不回写）；`e2e`（✅ round 3：Integrations → Google Calendar → `Set up` → `Make my calendar link` → 设置内显示个人 `.ics` 链接；直接 `fetch` 该链接 200 且含 `M4 Quiz`；`Shared it by mistake? Make a new link` → `Make a new link` 后旧链 404 新链 200；文案 `Add this link in Google Calendar, Apple Calendar or Outlook as a calendar "from URL".` 与 `What you change there doesn't come back.` 保留；行状态 `Link made` / `Manage`；截图 07） | D-M4B-3 关闭（DEV-89 + PR #78）。验收口径允许 ICS 抓取校验；真实 Google/Apple/Outlook 客户端订阅未执行（U-1） |
| AC-DATA-04 | P0 | 通过 | `api`（上传 PNG → Bearer 200 字节一致、cookie 200（`<img>`/下载路径）、Range 206；host 重启+重新登录后同一文件可取回、行仍在；复制数据根到新路径后新 host 可取回）；`e2e`（课程 `Add materials → Upload files` 成功、`Filed under` toast、Materials 列表可见；刷新、退出重登后仍在；`file_url` 从浏览器 fetch 200/70B；截图 19） | 可下载/预览，可迁移存储目录 |
| AC-DATA-06 | P0 | 通过 | `api`（同环境：`backup.sh`→变更→`restore.sh`，`bootstrap` 行集（subjects/topics/deadlines/cards/plan_tasks/items/goals）、页面与白板文档、上传 PNG 字节、name/locale/reading/companion 偏好、caps、凭据列表、聊天线程与备份点完全一致；恢复后 caps 真实阻断超限调用；全新环境：`--include-secrets`+同 master key 恢复后原密码登录、数据/偏好/文件一致、恢复的凭据可真实调用 provider） | 验证对象为 `deploy/scripts/backup.sh` / `restore.sh` 运维归档（含设置与偏好）；默认归档不含 `auth.json`/`keys.json`，全新环境需 `--include-secrets`+同主密钥（文档一致，O-2）；设置内用户备份/恢复功能面待 DEV-90（EXP-04/06） |
| AC-DATA-07 | P0 | 部分 | `api`（数据/会话跨重启保持；重启时旧 `finish_kind:'none'` 目标行被归一化为 null（`store.ts:81-82`）；`deploy/scripts/{backup,restore,rollback}.sh` 与 `docs/runbooks/self-hosted-web.md` 存在，runbook 声明升级前必须备份与回滚步骤）；`e2e`（设置与上传数据跨刷新/重登保持） | **无应用内升级前备份提示/自动备份**；无 `PRAGMA user_version` 版本化迁移框架（仅启动归一化 + `CREATE TABLE IF NOT EXISTS`）；Docker 升级/回滚演练未执行（Docker 不可用，U-2）（D-M4B-9，DEV-90） |
| AC-DATA-08 | P0 | 部分 | `api`（`files/` 拒写→上传 500 含 message、非成功语义、items 无新行；恢复目录后重试 201；删除已存 blob 后 GET 404 `That file is no longer here.`）；`e2e`（故障注入上传→可见 toast `… didn't upload.` / `Couldn't add…`，无行；恢复后重试成功；✅ round 3：Full backup 错误态可见文案 + `Try again`、无半截文件；截图 10/20） | 可见错误/不丢数据/可重试通过；`storage_full` 专用提示已由 PR #78 在备份错误态实现（走查，待 DEV-90 后端触发验证）；上传错误通用文案仍归 DEV-108（D-M4B-10）；真实磁盘满/存储损坏未注入（U-3） |
| AC-DATA-10 | P0 | 部分 | `e2e`（✅ round 3：Delete-all 对话框列出 8 项删除范围与“Nothing is kept except this instance itself and its sign-in…”，要求输入 `DELETE`，`Keep my account` 后数据仍在；截图 09）；`api`（删除候选端点 404） | UI 确认流与说明就位；**真实删除后的存储/界面无残留检查待 DEV-90**（D-M4B-4，DEV-90） |

**计数**：通过 11 · 部分 13 · 失败 1 · unknown 0（共 25 条；其中 P1 1 条 `AC-EXP-09` 通过）。

## 3. 缺陷清单（不修根因；owner 为推断，供 @trigger 路由）

每条均在测试里留了守卫（`e2e-m4b.mjs` 的 XFAIL / `m4b-acceptance.test.ts` 的 `it.fails` 或现状探针），修复后守卫会转红提示转正。**round 2 更新**：D-M4B-1/2/3 服务端已在 main `0f4bad59`（DEV-89）关闭并转正。**round 3 更新（PR #78 `92c7fe8`）**：D-M4B-6（设置 9 标签）与 D-M4B-8（头像/姓名，按 DEV-107 R6b）关闭并转正；D-M4B-4/5 的 UI 部分已交付并复验，服务端 `/api/data/*` 待 DEV-90（PR #68）入 main。

### D-M4B-1（P0，owner 推断：@valve / DEV-89）— `/companion/usage` 恒为全 0 占位，设置无真实 Usage 页 — ✅ 服务端已复验通过（round 2，main `0f4bad59`）

- **复验（2026-12-25 round 2）**：`GET /api/companion/usage` 已由 `usageView`（`overlay/shell/src/api/usage.ts`）读取与 Spending 相同的 `ledger.jsonl`；`m4b-acceptance.test.ts`「usage reports the ledger spend that Spending already shows」由 `it.fails` 转正并通过（`today_usd === spending.today_usd > 0`、`week_usd`、`on[]`、`plan:'local'`、`credits:0`、`packs:[]`）；`e2e-m4b.mjs`「/companion/usage reports real ledger usage」由 XFAIL 转 PASS（追加 $0.5 账本条目 → `today=week=0.5`、`on=[{companion_ask,0.5,100%}]`，与 Spending 一致，随后清理账本）。**剩余**：设置 → Usage 页面仍缺失，归 D-M4B-6（DEV-93）。
- **首轮复现（main `46399f7`，已修复）**：fake provider + `POST /api/credentials {provider:'deepseek', key}` → `POST /api/companion/ask {message:'Say hello'}` → `GET /api/companion/spending` 显示 `today_usd > 0`；`GET /api/companion/usage` 当时返回 `{"session":{"percent":0,...},"week":{...},"credits":0,"on":[],"own_key":true,"plan":"local","packs":[]}`。UI：`/app/settings?section=usage` 回退显示 AI key 页（截图 `02-settings-usage-section.png`）。
- **首轮证据**：`docs/qa/m4-b-evidence/m4b-acceptance-vitest-run.txt`、`e2e-m4b-run.txt`（已更新为 round 2 输出）。

### D-M4B-2（P0，owner 推断：@valve / DEV-89 + @palette UI）— 不支持自定义 OpenAI 兼容 provider — ✅ 服务端已复验通过（round 2，main `0f4bad59`）

- **复验（2026-12-25 round 2）**：按 DEV-89 契约 `POST /api/credentials {provider:'custom', base_url, models:{fast,smart}, key}` → 201（`id:3`、`active:true`、仅末四位 `last_four`、`base_url` 去尾斜杠、`models` 回显）；后续 `ask` 发往 `base_url` 且 `model='custom-fast'`、`Authorization: Bearer <key>`；空 `models` → 422 `errors['models.fast']`；`https://api.bilimind.com/v1` → 422；`provider:'bilimind'` → 422；响应/列表/日志/`keys.json` 不含明文 key。`m4b-acceptance.test.ts`「accepts a custom base URL…」由 `it.fails` 转正并通过。**剩余**：设置 → API keys 页无 base URL / fast·smart 输入（E2E XFAIL），归 D-M4B-6（DEV-93）。
- **首轮复现（main `46399f7`，已修复）**：`POST /api/credentials {provider:'custom', base_url, model_fast, model_smart, key}` 当时返回 422 `That provider is not available.`；UI Provider 下拉仅 `OpenRouter`/`DeepSeek`（截图 `01-settings-ai-key.png`）。

### D-M4B-3（P0，owner 推断：@valve / DEV-89 + @palette）— 日历订阅 `.ics` 路由与界面缺失 — ✅ 服务端已复验通过（round 2，main `0f4bad59`）

- **复验（2026-12-25 round 2）**：`GET /api/companion/feed` → `{url:null}`；`POST /api/companion/feed` → 200 签发 `/api/companion/feed/<token>.ics`；无 Authorization/cookie 的 `GET` 200（`text/calendar; charset=utf-8`、`cache-control: no-store`、`HEAD` 200、含 `BEGIN:VCALENDAR` 与截止日期事件）；新增截止日期后同一链接即时反映；再次 `POST` 轮换 → 旧链接 404、新链接 200。`m4b-acceptance.test.ts`「a feed link can be made…」由 `it.fails` 转正并通过。**剩余**：设置/日历中的生成链接入口与说明文案归 D-M4B-6（DEV-93），真实第三方日历客户端订阅未执行（U-1）。
- **首轮复现（main `46399f7`，已修复）**：`GET/POST /api/companion/feed` 与任意 `.ics` 路径当时均 404；`Calendar.vue` 未被任何页面引用；`repo.http.ts:132-134` 已调用 `/companion/feed` 但服务端无路由。

### D-M4B-4（P0，owner 推断：@valve / DEV-90 + @palette UI）— 设置无备份/恢复/删除全部数据入口，且无对应 API — 🔄 UI 已交付并复验（round 3，PR #78）；服务端待 DEV-90（PR #68）

- **复现**：① `/app/settings` 仅 `AI key｜Spending｜Preferences｜Local logs` 4 标签（`overlay/app/pages/app/settings.vue:10-14`）；`?section=account|backup|data` 全部回退 AI key；② 账户菜单（`Account · Operator`）仅 `Theme / Settings / Sign out`；③ `exported/app/components/companion/settings/Backup.vue` 存在于源码但 grep 全仓无任何引用；④ API：`DELETE /api/auth/account`、`POST /api/auth/delete-account`、`DELETE /api/companion/data`、`POST /api/companion/data/delete`、`POST /api/companion/backup` 均 404。
- **期望 / 实际**：设置内提供 “Back up everything/Download everything”、恢复（同环境/新环境）与 “Delete account（删除全部数据）”，含后果说明、二次确认、先备份提示、删除后无残留；实际整体缺失（AC-EXP-04/07、AC-SET-06/09、AC-DATA-10）。
- **round 3 复验（PR #78 `92c7fe8`）**：Settings → Account 已交付 `Back up everything / Download everything`（官方阅读 archive，真实 zip 下载含页面 docx+md、xlsx、Cards.csv、Anki 文本）、`Full backup / Download full backup`、`Restore from a backup…`（警告 + zip 校验 + `Keep everything` / `Restore everything`）、`Delete my account`（8 项后果 + `DELETE` 二次确认 + `Keep my account`）。当前分支无 DEV-90 后端：Full backup 显示 `The backup couldn't be made. Nothing was changed. Try again.` + `Not found.`、无下载、`Try again` 可见；真实备份/恢复/删除往返待 #68 入 main 后复验。
- **round 3 证据**：`e2e-m4b.mjs`（Account 段，截图 `08-settings-account-profile.png`、`09-settings-account-delete-dialog.png`、`10-settings-account-full-backup-error.png`、`exports/BiliMind backup 2026-12-25.zip`）；`m4b-acceptance.test.ts` 现状探针「has no data-deletion endpoint on this main」+ `it.fails`「the settings UI backup zip exists…」仍保留（待 DEV-90 改写）。

### D-M4B-5（P0，owner 推断：@valve / DEV-90 + @palette）— 用户侧完整备份包与恢复入口 — 🔄 UI 已交付并复验（round 3，PR #78）；服务端待 DEV-90（PR #68）

- **复现（走查 + API）**：`exported/app/companion/export/bundle.ts:16-19` 注释明确 “Uploaded files and recordings stay out”；`backupZip`（`:82-92`）只写入课程/My notes 的页面 docx+md、白板 PNG、xlsx、闪卡 CSV/文本，不含任何设置文件与上传件；仓库无任何 zip 导入/恢复实现。
- **期望 / 实际**：用户侧备份包应含全部业务数据与必要文件（上传件、附件、录音、白板、页面、聊天、设置与偏好）且可恢复；实际（若把 `Backup.vue` 接上）仍缺上传件/录音/设置，并且无法恢复。注：服务端运维归档 `backup.sh`/`restore.sh` 已覆盖业务数据+`files/`+`config/` 并通过往返验证（`AC-DATA-06`），本条指用户侧 zip 与界面路径。
- **round 3 复验（PR #78 `92c7fe8`）**：Account 明确区分 `Download everything`（官方阅读 archive，提示 “Uploaded files, chats and settings are not in this archive — use Full backup for those.”）与 `Full backup`（文案：全部课程/笔记/白板/聊天/闪卡/计划/任务/成绩/上传件/附件/录音/设置与偏好，AI keys 不含）；`Restore from a backup…` 已接 `/api/data/*` 契约。后端 `POST /api/data/backup`、`GET /api/data/jobs` 等在当前分支 404（`dataApi` 走查），待 DEV-90 入 main。
- **证据**：`bundle.ts:16-19,82-92`；`e2e-m4b.mjs` Account 段（archive 下载 + 区分文案 + Full backup 错误态）；`m4b-acceptance.test.ts` 服务端往返用例（通过，作为对照）。

### D-M4B-6（P0，owner 推断：@palette / @doop，DEV-93 UI 范围）— 官方 7 个设置标签只存在 4 个 — ✅ 已复验通过（round 3，PR #78 `92c7fe8`）

- **round 3 复验（PR #78 `92c7fe8`）**：Web 设置现为 9 标签官方顺序 `Usage｜Spending｜Preferences｜Integrations｜Account｜Plan & billing｜API keys｜Team｜Local logs`；默认 Usage；未知 section 回退 Usage；8 个 `?section=` 深链均正确；Plan & billing / Team 诚实单用户态；Usage / API keys / Integrations / Account 页面全部就位（截图 01、03–08、16）。
- **首轮复现（main `46399f7`，已修复）**：打开 `/app/settings` 当时标签为 `AI key｜Spending｜Preferences｜Local logs`；`?section=usage|account|integrations|plan|team` 静默显示 AI key 页。
- **期望 / 实际**：官方标签、设置项、说明与状态提示齐全，每项有真实效果或真实状态；不得以桌面 overlay 子集作为完整设置页（AC-SET-08、AC-SET-05）。DEV-89 已补齐服务端；**Usage 页、自定义 provider 录入、Integrations/Calendar 入口、Account/备份/删除入口**均待 DEV-93 UI 落地。
- **证据**：`e2e-m4b.mjs` 的 `settings` / `api-keys` / `integrations` / `account` 段全部 PASS（98 PASS · 0 FAIL · 2 XFAIL，剩余 XFAIL 仅为 `.ics`/离线导出）。

### D-M4B-7（P0，owner 推断：@palette + @valve；DEV-104/105/106）— 离线单文件课程页导出与 `.ics` 导出缺失（round 3 仍开放）

- **复现（round 2 仍存在）**：页面菜单（`Rename/Unpin/Move to…/Copy link/Add a link/Download as Word/Markdown/plain text/Print or save as PDF/Delete`）、白板菜单（`Download as PNG/PDF`）、课程菜单（`Download this course/Archive/…`）、截止日期与任务导出（Spreadsheet/CSV）均无 offline/单文件/HTML 或 `.ics` 导出入口；离线 player 模板仅由 `overlay/shell/src/main/folder-host.ts:12,35`（桌面/CLI folder 构建）使用；web 无 `BILIMIND_TEMPLATE` 或离线课程页生成调用。DEV-89 的 `/companion/feed` 是订阅 feed，不含文件导出。
- **期望 / 实际**：可导出离线单文件课程页并在断服务后直接打开阅读；可导出 `.ics` 日历文件；实际二者均不存在（AC-EXP-03 失败；AC-EXP-01/02 部分）。
- **证据**：`e2e-m4b.mjs` XFAIL「AC-EXP-03 offline single-file course page export entry exists」「AC-EXP-01 export formats include a calendar file (.ics)」；导出菜单截图 `04-page-export-menu.png`、`05-board-export-menu.png`、`06-course-export-menu.png`。

### D-M4B-8（P2，owner 推断：@palette + @valve；DEV-107 裁定）— 设置不能编辑头像与显示名，`avatar_url` 被忽略 — ✅ 已按 DEV-107 R6b 复验通过（round 3，PR #78 `92c7fe8`）

- **复现**：`/app/settings?section=preferences` 无姓名/头像控件（`controls=0`）；`PATCH /api/auth/profile {avatar_url:'https://example.invalid/ada.png'}` 返回 200 但 `user.avatar_url` 仍为 `null`；`PATCH {name:'Ada Lovelace'}` 仅经 API 生效（`handler.ts:93-121` 只处理 `name`/`locale`/`preferences`）。
- **期望 / 实际**：AC-SET-01 要求可设置头像、姓名、语言、时区、偏好；语言/时区/日期格式/偏好通过，头像与显示名缺失。
- **round 3 复验（PR #78 `92c7fe8`）**：Account → Profile 提供 `Display name` 输入 + Save（真实 `PATCH /api/auth/profile`，刷新后保持，首字母随姓名从 `O` 变 `AL`）；头像按 DEV-107 R6b 以首字母圆形展示并写明 `Avatar pictures aren't supported on this self-hosted instance; your initials are shown.`；`m4b-acceptance.test.ts` 的 avatar 守卫改为断言 `avatar_url` 被忽略、保持 initials-only（通过）。
- **首轮证据**：`e2e-m4b.mjs`（Account 段）。

### D-M4B-9（P2，owner 推断：@valve / DEV-90）— 无应用内升级前备份提示/自动备份，无版本化 schema 迁移框架

- **复现（走查）**：设置与账户菜单无升级/备份提示；`store.ts:23-82` 仅 `CREATE TABLE IF NOT EXISTS` + 启动时把旧 `finish_kind:'none'` 归一化（`:81-82`），无 `PRAGMA user_version` 迁移序列；`docs/runbooks/self-hosted-web.md:122-140` 要求人工先备份，`deploy/scripts/rollback.sh` 依赖 Docker（本机不可用）。`docs/self-hosting.md` 明确当前为 M1 部署路径。
- **期望 / 实际**：AC-DATA-07 要求升级前自动或提示备份、升级后迁移完成、失败可回滚且数据完好；现状：runbook + 回滚脚本与回滚路径已声明、重启/旧行归一化通过、运维脚本备份恢复通过；但无应用内提示/自动备份，无正式迁移框架，跨镜像升级/回滚未实际演练（U-2）。
- **round 3 备注**：PR #78 未触及升级提示/迁移框架；待 DEV-90 落地后按契约复验。
- **证据**：`m4b-acceptance.test.ts`「reopens the database on restart, runs the legacy goal normalisation, and keeps the documented rollback scripts」+ 通过；`store.ts:81-82`；`docs/runbooks/self-hosted-web.md:122-155`。

### D-M4B-10（P2，owner 推断：@valve / DEV-90 #5 + @palette；DEV-108）— 存储失败错误为通用文案，无针对性恢复建议

- **复现**：把 `data/files/` 替换为普通文件后上传 → HTTP 500 `{"message":"Something went wrong on this computer."}`；SPA 上传 toast 为 `<file> didn't upload. Check the connection and try again.` / `Couldn't add <file>` + `Check the connection and try again.`；`api.handle` catch 只 `console.error`，不写验收日志。删除已存 blob 后访问返回 404 `That file is no longer here.`（可见错误，符合“不返回虚假成功”）。
- **期望 / 实际**：AC-DATA-08 要求“界面出现可见错误与恢复建议”；现状错误可见、无残留、可重试，但文案不区分存储/磁盘问题、无恢复建议，失败未记录为验收事件。
- **round 3 备注**：PR #78 在 Account 备份错误态加入 `storage_full` 专用提示（`Free up space on the server and try again.`）与 `Try again`；上传错误 toast 仍为通用文案（DEV-108 进行中）。
- **证据**：`m4b-acceptance.test.ts`「a failed file write returns an error…」；`e2e-m4b.mjs` PASS（故障注入 + 重试；Full backup 错误态）；截图 `10-settings-account-full-backup-error.png`、`20-upload-failure-toast.png`；`overlay/shell/src/api/handler.ts`、`overlay/app/pages/app/courses/[id].vue:1159-1175`。

## 4. 横切项核对

| 项 | 结果 | 证据 |
|---|---|---|
| 0 `bilimind.com` 出站 | 通过 | E2E `external.length === 0`；host 验收日志不含 `bilimind.com` / `egress_blocked`；API 套件仅 `127.0.0.1` fake provider |
| 三端视口 | 通过 | 手机 390×844（笔记页导出、新设置 Usage/Preferences 无横向滚动，截图 21–23）；平板 768×1024（设置页无横向滚动，截图 24）；桌面 1440×900 全流程 |
| 数据持久化（刷新/重登/重启/迁移） | 通过（受缺口影响的字段见 §3） | `AC-DATA-04` 重启+重登+数据根复制；`AC-DATA-06` 备份往返；偏好/时区/日期格式/阅读设置/提醒/try_first/share 跨刷新与重启 |
| 上传/附件/预览 | 通过 | `AC-DATA-04` API + E2E；cookie 鉴权取回图片、Range 206、缺失 404 |
| 导出内容一致性 | 通过（已有格式） | 页面 md/docx/txt、课程 zip 页面与卡片、xlsx、CSV、Anki 逐项比对；见 `AC-EXP-01/02` |
| 备份默认不含密钥 | 通过（符合文档） | 默认归档 `tar -tzf` 无 `auth.json`/`keys.json`；`--include-secrets` 才有；全新环境需同主密钥（O-2） |
| 失败不虚假成功 | 通过 | 导出失败无下载事件；写入失败 500 且无行；缺失 blob 404；重试成功 |
| 页面错误 / 控制台 | 通过 | E2E `errorsOnPage=0`；0 外部请求；当前分支预期 404：`GET /api/data/jobs`、`POST /api/data/backup`（DEV-90 未入）、`GET /api/companion/imports/classroom`、`GET /api/companion/mcp/connections`（DEV-94 未入）——均为被组件捕获的状态请求，无未捕获错误（O-9） |
| 真实 provider key | 未执行（unknown） | 无 Operator key；全部 AI 调用走 fake provider（U-8） |
| 设置/Integrations 真实数据面 | 通过 | 9 标签与深链、Usage 与 Spending 同账本、API keys 自定义 provider 真实保存、Google Calendar 真实 feed 生成/轮换、Account 资料与 archive 下载（round 3）；备份/恢复/删除后端待 DEV-90 |

## 5. 观察项（不单独阻塞，交 @trigger / @wire / @merge 判断）

- **O-1**：`restore.sh` 恢复 business DB 会连带回滚 `sessions` 表——备份之后签发的登录 token 失效，用户需重新登录；备份之前签发的 token 仍有效（`m4b-acceptance.test.ts` 同环境用例断言）。建议 @merge 在 runbook 恢复步骤补一句“恢复后请重新登录”。
- **O-2**：默认归档不含 `auth.json`/`keys.json`；全新环境迁移使用 `--include-secrets` + 同一 `BILIMIND_MASTER_KEY` 已验证可原密码登录、凭据可用（`m4b-acceptance.test.ts` 全新环境用例）；`master.key` 永不进归档（符合文档）。
- **O-3**：课程页 `Dates` 按钮打开的是日期气泡（“Coming up in this course”），截止日期完整视图需点气泡底部 “All dates, and grades so far” 或 `?tab=deadlines`；`Deadlines.vue` 的 Spreadsheet/CSV 导出行位于该视图底部。
- **O-4**：页面 “Print or save as PDF” 在 web 构建经 `window.print()` 打开浏览器打印对话框（`use-export.ts:77-110`，无 `printToPdf`），不产生应用内 PDF 文件；白板 “Download as PDF” 产生真实 PDF 文件（106,850 B）。若 `AC-EXP-01` 期望 web 端页面也生成 PDF 文件，需 @wire 澄清口径。
- **O-5（round 3 更新）**：`e2e-m4b.mjs` 的 UI 守卫（设置 7 标签、Usage 页、Integrations、Account 备份/删除/恢复入口、custom provider 字段、头像/姓名、Delete account）已全部转正为普通断言并通过；仅剩 2 条 XFAIL：`.ics` 文件导出与离线课程页（DEV-104/105/106）。`m4b-acceptance.test.ts` 剩 1 个 `it.fails`「the settings UI backup zip exists…」与现状探针「has no data-deletion endpoint on this main」（断言 5 个候选路径 404）——DEV-90 落地后现状探针会转红，请按 `/api/data/*`（backup / restore / delete confirm `delete-all` / status）契约改写为真实断言；avatar 守卫已按 DEV-107 R6b 改为「`avatar_url` 被忽略」的通过断言。
- **O-6**：首轮（01:37 Asia/Shanghai，00:00–08:00 窗口）全仓 `pnpm test` 曾停在既有已知 flake `apps/companion/test/proof.test.ts:251`（T-2 / DEV-85），`TZ=UTC` 重跑该文件 31/31 通过；round 2 / round 3 只跑 `pnpm --filter @bilimind/web`（10 files，143 passed + 7 expected fail）与 typecheck / E2E，均通过。
- **O-7（round 3 关闭）**：`?section=` 深链已全部落到对应标签，未知 section 回退 Usage（不再静默回退 AI key）。
- **O-8**：E2E 课程上传需走 `Add materials → Upload files`（课程自己的 picker）；页面上另一个隐藏 `input[type=file]`（第一个，accept 含 PDF/Office）属聊天 composer，上传会落到 My notes（`subject_id=null`）——后续 E2E 选择器请勿用 `input[type=file]` 的 `.first()`。
- **O-9**：PR #78 是 UI 切片，按 DEV-90/DEV-94 契约编写但那些后端不在当前分支：真机实测会发出 `GET /api/data/jobs`、`POST /api/data/backup`（404）、`GET /api/companion/imports/classroom`、`GET /api/companion/mcp/connections`（404），均被组件捕获为错误/不可用态（无页面错误）；Account 的 Full backup 显示 `The backup couldn't be made. Nothing was changed. Try again.` + `Not found.`，无文件、`Try again` 可见。合并顺序：#78 先入 main 时这些入口呈“诚实错误态”；#68（DEV-90）与 DEV-94 落地后功能面转正。
- **O-10**：Profile 首字母：单词名 `Operator` → `O`，两词名 `Ada Lovelace` → `AL`；E2E 改名验证后已恢复为 `Operator` 以保持后续选择器稳定。
- **O-11**：Account 的官方 “Download everything” 是**阅读/交换用 archive**（页面 docx+md、白板、xlsx、闪卡；不含上传件/聊天/设置，文案已明说）；`AC-EXP-04` 要求的“含软件设置的完整备份”由 `Full backup`（DEV-90）承接——#68 入 main 后需按新口径复判 `AC-EXP-04`。
- **O-12**：Delete-all 在无 DEV-90 后端时只能验证对话框（后果清单、`DELETE` 确认、`Keep my account` 不改数据）；E2E 故意不提交删除（提交会 404，且在 DEV-90 落地后会真实清空临时 host、破坏后续断言）；真实删除+无残留验证留给 DEV-90 专项用例。
- **O-13**：本轮 E2E 中 Full backup 的“可见错误 + 无文件 + Try again”断言是**当前分支现状**；#68 入 main 后它应转为“备份成功并可下载”，届时该断言会转红提示按 DEV-90 契约复验。

## 6. unknown 清单与获取方式

| 编号 | 项 | 原因 | 获取方式 |
|---|---|---|---|
| U-1 | 真实日历客户端（Google/Apple/Outlook）订阅 `.ics` | round 2/3 已用 ICS 抓取校验验证服务端 feed 与设置页生成的链接（内容/变化/轮换失效）；本机没有真实第三方日历客户端可“从 URL 添加” | 在 Google Calendar / Apple Calendar / Outlook 以“从 URL 添加”订阅设置页生成的链接，确认事件出现与旧链失效 |
| U-2 | Docker 镜像升级 / 回滚演练（AC-DATA-07） | Docker daemon 不可用、无旧版本镜像；`rollback.sh` 未执行 | 按 `docs/runbooks/self-hosted-web.md` §5–6 在 Docker 环境执行 `BILIMIND_IMAGE_TAG` 切换 + `rollback.sh` 演练 |
| U-3 | 真实磁盘满（ENOSPC）/ 存储损坏注入（AC-EXP-08、AC-DATA-08） | 本机未制造 ENOSPC；以 `files/` 拒写（目录换成文件，同 `writeFileSync` 抛出路径）与删除 blob 代理 | 在 Linux 用小分区/配额或 `fallocate` 制造 ENOSPC 复跑故障注入 |
| U-4 | 手机视口下的课程 zip / 白板 PDF 等其他导出 | 已在 390×844 验证页面 Markdown 下载；其余格式共用 `downloadFile` | 手机视口逐一点击课程菜单/白板菜单验证 |
| U-5 | 与 bilimind.com 官方 Web UI 的交接日对照 | 无官方账号/未访问 | Operator 用官方账号对照设置 7 标签与导出入口 |
| U-6 | 本 PR 的 CI 状态 | 未查询 GitHub Actions（本地已跑 typecheck / web test / E2E） | 打开 PR 页查看 checks |
| U-7 | 用户侧 Full backup / Restore / Delete 的真实往返 | DEV-90（`/api/data/*`，PR #68）未入 main；当前分支端点 404 | PR #68 入 main 后在同步了 main 的 #78 分支或后续复验中执行账本备份→变更→恢复、全新环境恢复、删除后无残留（并把现状探针改写为 `/api/data/*` 断言） |
| U-8 | 真实 Operator provider key 下的 AI 与账本一致性 | 环境无 Operator key（fake provider 已验证账本与 usage 的差异） | 配置真实 key 后重跑 `m4b-acceptance.test.ts` |
| U-9 | 真实自定义 provider 端点上的端到端调用（UI 保存 → ask → 计费） | E2E 中自定义 provider 的 base_url 为不可达占位 `http://127.0.0.1:9/v1`（保存/展示/不回显已验证；实际路由由 fake provider API 测试覆盖） | 配置真实 OpenAI 兼容端点后从 UI 保存并发起一次对话，核对模型与账本 |

## 7. 证据索引

- `docs/qa/m4-b-evidence/e2e-m4b-run.txt`：E2E 全量断言输出（round 3：**98 PASS · 0 FAIL · 2 XFAIL**）。
- `docs/qa/m4-b-evidence/m4b-acceptance-vitest-run.txt`：API 套件 verbose 输出（round 3：**13 passed · 1 expected fail**）。
- `docs/qa/m4-b-evidence/web-suite-run.txt`：`pnpm --filter @bilimind/web test` 输出（round 3：**10 files · 143 passed · 7 expected fail**）。
- 截图（`docs/qa/m4-b-evidence/`，24 张）：
  - 设置/Usage：`01-settings-usage-empty.png`、`02-settings-usage-ledger.png`、`03-settings-api-keys.png`、`04-settings-api-keys-custom-form.png`、`05-settings-api-keys-saved.png`
  - Integrations/Account：`06-settings-integrations.png`、`07-settings-integrations-calendar.png`、`08-settings-account-profile.png`、`09-settings-account-delete-dialog.png`、`10-settings-account-full-backup-error.png`
  - 导出：`11-page-export-menu.png`、`12-board-export-menu.png`、`13-course-export-menu.png`、`14-export-progress-toast.png`、`15-export-failure-toast.png`
  - 偏好与上传：`16-settings-preferences.png`、`17-settings-preferences-dark.png`、`18-quiet-ai-note.png`、`19-course-materials-upload.png`、`20-upload-failure-toast.png`
  - 多端：`21-phone-note-page.png`、`22-phone-settings-usage.png`、`23-phone-settings-preferences.png`、`24-tablet-settings-preferences.png`
- 导出样本（`docs/qa/m4-b-evidence/exports/`）：`Welcome to BiliMind.md` / `.docx` / `.txt`、`How learning sticks.png` / `.pdf`、`Learning how to learn.zip`（含 `Pages/M4 Lecture notes.docx|.md`、`Deadlines, tasks and grades.xlsx`、`Cards.csv`、`Cards for flashcard apps.txt`）、`Learning how to learn – deadlines.csv`、`Learning how to learn – deadlines and grades.xlsx`、`Tasks.csv`、`Deadlines, tasks and grades.xlsx`、`BiliMind backup 2026-12-25.zip`（官方阅读 archive）。
- 测试：`apps/web/test/e2e-m4b.mjs`、`apps/web/test/m4b-acceptance.test.ts`。

## 8. 合并状态与后续

- 本次增量仅修改测试、证据与报告（`apps/web/test/m4b-acceptance.test.ts`、`apps/web/test/e2e-m4b.mjs`、`docs/qa/m4b-acceptance-report.md`、`docs/qa/m4-b-evidence/`），推送到 PR #78 分支 `agent/palette/f7d70b402731`（**不改产品代码、不改 `exported/` 覆盖层**）。
- **round 3（基线 PR #78 `92c7fe8`，含 main `6dd7ceaf` + DEV-89 + DEV-93 UI）**：
  - UI 守卫全部转正为普通断言：设置 9 标签与深链/未知回退、Usage 真实用量页、API keys 自定义 provider（真实保存/校验/不回显/bilimind 拒绝）、Integrations 目录与真实日历订阅生成/轮换、Account 资料（姓名持久 + R6b 首字母/头像说明）、archive 导出、Restore/Delete 对话框与 Full backup 错误态；Share 改按单用户事实行断言；旧 `AI key` / `presets only` 断言已按新 UI 更新（`API keys`、`Custom (OpenAI-compatible)`）。
  - 仍留 2 条 XFAIL：`.ics` 文件导出、离线单文件课程页（D-M4B-7 / DEV-104/105/106）。
  - 仍留守卫待 DEV-90：`m4b-acceptance.test.ts` 的现状探针「has no data-deletion endpoint on this main」与 `it.fails`「the settings UI backup zip exists…」；E2E 的 Full backup 错误态断言（#68 入 main 后转红提示复验）。
- 本地校验（round 3，PR #78 构建）：`pnpm --filter @bilimind/web typecheck` 通过；`pnpm --filter @bilimind/web test` 10 files / 143 passed + 7 expected fail；`m4b-acceptance.test.ts` 13 passed + 1 expected fail；`node apps/web/test/e2e-m4b.mjs` 98 PASS + 2 XFAIL；`pnpm --filter @bilimind/web spa && build` 成功（dist/main.cjs 4900 KB）。
- 后续复验（@trigger 路由）：
  - DEV-90（PR #68）入 main 后 → 同步 main 复验 `AC-EXP-04/05/06/07/08`、`AC-SET-06/09`、`AC-HOST-03`、`AC-DATA-10` 的真实往返；改写删除探针/备份守卫为 `/api/data/*` 契约；把 Full backup 错误态断言改为成功路径。
  - DEV-104/105/106 落地后 → 转正 `.ics` 导出与离线课程页 2 条 XFAIL（`AC-EXP-01/02/03`）。
  - DEV-108 后 → 复验 `AC-DATA-08` 存储错误文案；DEV-107 已裁定（R6b，本轮关闭 D-M4B-8）。
- 复验命令：`node apps/web/test/e2e-m4b.mjs` 与 `pnpm --filter @bilimind/web exec vitest run test/m4b-acceptance.test.ts`。
