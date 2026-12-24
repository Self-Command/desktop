# M4 验收报告 B — 导出/备份/恢复、设置与数据可靠性（DEV-87）

- **日期**：2026-12-25
- **验收人**：@filter（独立验收，未参与实现）
- **验收范围**：`docs/product/bilimind-self-hosted-web-acceptance-criteria.md` 中 M4 标签的 25 条 AC：`AC-EXP-01..09`（`AC-EXP-09` 为 P1，单列）、`AC-SET-01/02/06/07/08/09/10/11/12`、`AC-HOST-03/04`、`AC-DATA-04/06/07/08/10`。不含 DEV-86（搜索/导入/集成/文件夹建课）。
- **验收对象**：当前 main head `0f4bad59`（`feat(web): add search, link unfurl, real usage, custom provider and calendar ICS (DEV-89) (#67)`）+ 本 PR 分支 `agent/filter/dev-87-m4b-acceptance`（仅测试、证据与报告，**不改产品代码**）。本轮为 **DEV-89 落地后的复验（round 2）**：原 main `46399f7` 上判失败的 `AC-SET-11`、`AC-SET-12`、`AC-HOST-04` 服务端能力已按 DEV-89 契约转正并复验；设置页 UI 与备份/删除等仍按现状判定（DEV-90 尚未入 main）。
- **状态声明**：本报告与测试在新分支提交；全部结论基于本机运行（真实 web host + 真实 Chromium + 本地 fake provider）；**无 CI 证据**（未查询 GitHub Actions），合并由 Operator 决定。

| 项 | 值 |
|---|---|
| main SHA（基线） | `0f4bad59c404f45c04215971d3760a9f72bcd0b5`（含 DEV-89 / PR #67；本轮复验基线） |
| 验证分支 | `agent/filter/dev-87-m4b-acceptance`（本 PR） |
| 构建对象 | `apps/web/dist/main.cjs`（4900 KB）+ `pnpm --filter @bilimind/web spa` 生成的 SPA（`apiBase=/api`） |
| API 级回归 | `apps/web/test/m4b-acceptance.test.ts`：**12 passed · 2 expected fail（`it.fails`：备份端点、avatar_url）** |
| 浏览器 E2E | `apps/web/test/e2e-m4b.mjs`：**52 PASS · 0 FAIL · 10 XFAIL（已知缺口守卫）**；输出 `docs/qa/m4-b-evidence/e2e-m4b-run.txt`；截图 16 张 + 导出样本 10 个（`docs/qa/m4-b-evidence/exports/`） |
| 全 web 套件 | `pnpm --filter @bilimind/web test`：**10 files · 142 passed + 8 expected fail**；`typecheck` 通过 |
| 环境 | Windows 11 Pro for Workstations 10.0.26200 · Node v24.22.2 · pnpm 10.18.1 · Chrome（playwright-core 1.64.1，headless，`channel: chrome`）· 本地 OpenAI 兼容 fake provider（`apps/companion/test/fake-provider.ts`，零花费、零外网）· Docker daemon 不可用 · 无 Operator 真实 provider key |
| 外网核对 | 浏览器仅访问实例源（E2E 跨切断言 0 次外部请求）；host 验收日志无 `bilimind.com` / `egress_blocked`；API 套件仅访问 `127.0.0.1` fake provider |

## 结论

**本包 M4 门槛：未达成**（首轮 2026-12-25 早间于 main `46399f7`；本轮 **round 2** 在 main `0f4bad59` 上复验 DEV-89 覆盖部分）。25 条 AC：**通过 6 · 部分 13 · 失败 6 · unknown 0**（其中 P1 1 条 `AC-EXP-09` 通过）。

**本轮（DEV-89 落地后）转正**：`AC-SET-11` 自定义 provider（服务端契约通过）、`AC-SET-12` 真实 Usage（`/companion/usage` 与 Spending 同账本）、`AC-HOST-04` 日历订阅 feed（签发/会话外读取/数据变化/轮换失效/不回写）。三条 AC 的**设置页 UI 部分仍待 DEV-93**，故判定为**部分**；D-M4B-1/2/3 服务端缺口已关闭，设置 UI 缺口归 D-M4B-6。

仍阻断本包的 P0 缺口（§3）：

- **D-M4B-4（P0）** 设置中没有备份/恢复/删除全部数据入口，也没有对应 API：`/app/settings` 仅 4 标签（AI key / Spending / Preferences / Local logs），`Backup.vue` 未被引用，5 个候选删除/备份端点均 404 → `AC-EXP-04/07`、`AC-SET-06`、`AC-SET-09`（Delete account）、`AC-DATA-10` 失败（DEV-90 未入 main，本轮按现状判定）。
- **D-M4B-5（P0）** 用户侧备份 zip 不完整且不可恢复：`bundle.ts` 的 `backupZip` 明确排除上传件/录音，且不含设置；无任何导入/恢复入口 → `AC-EXP-05/06` 部分（运维脚本 `backup.sh`/`restore.sh` 的往返已验证通过，见 §2 `AC-DATA-06`）。
- **D-M4B-6（P0）** 官方 7 个设置标签只存在 4 个（缺 Usage、Integrations、Account、Plan & billing、API keys、Team；`AI key`/`Spending` 为自托管替代）；`?section=usage|account|integrations|plan|team` 全部静默回退到 AI key → `AC-SET-08`、`AC-SET-05` 失败；`AC-SET-11/12` 与 `AC-HOST-04` 的界面录入/展示入口缺失也归此条（DEV-93 UI 范围）。
- **D-M4B-7（P0）** 离线单文件课程页导出不存在（`AC-EXP-03` 失败，`AC-EXP-01/02` 部分）；日历 `.ics` 导出不存在（`AC-EXP-01/02` 部分）。离线 player 模板只接入桌面/CLI 的 folder 构建路径（`overlay/shell/src/main/folder-host.ts:12,35`）；服务端导出缺口在 DEV-104/105，UI 接线在 DEV-106。

工作正常且证据充分的部分：页面导出 Word/Markdown/纯文本、白板 PNG/PDF、课程 zip（页面 docx+md、xlsx、闪卡 CSV+Anki 文本）、截止日期与任务 CSV/xlsx，导出内容与页面数据逐项一致；导出进度 toast、失败报错且不产出半截文件、可重试；主题/语言/时区/日期格式/阅读设置/侧栏折叠/提醒开关/Quiet AI/Make me try first/Share 的真实行为与持久化；Sign out 吊销会话；上传件在刷新、重登、host 重启、数据目录迁移后仍可取回（含 Range 与 cookie 鉴权），写入失败可见报错、无残留、可重试；服务端 `backup.sh`/`restore.sh` 的同环境与全新环境往返恢复（课程/主题/截止日期/卡片/计划/页面与白板文档/上传文件/聊天/偏好/设置/caps/凭据）全部一致；手机 390×844 与平板 768×1024 导出/布局无阻塞。

## 1. 验证环境与命令（可复现）

```sh
pnpm install --frozen-lockfile
pnpm --filter @bilimind/web spa            # Nuxt 静态构建 -> apps/companion/spa
pnpm --filter @bilimind/web build          # dist/main.cjs
pnpm --filter @bilimind/web typecheck      # 通过
pnpm --filter @bilimind/web test           # 10 files, 142 passed + 8 expected fail
pnpm --filter @bilimind/web exec vitest run test/m4b-acceptance.test.ts --reporter=verbose   # 12 passed | 2 expected fail
node apps/web/test/e2e-m4b.mjs             # 52 PASS · 0 FAIL · 10 XFAIL；输出与截图写入 docs/qa/m4-b-evidence/
```

- **E2E 架构**：`e2e-m4b.mjs` 启动真实 `apps/web/dist/main.cjs`（默认种子样例课程/页面/白板；数据播种全部走真实 API：截止日期、任务、卡片、课程内页面），真实 Chromium 驱动桌面 1440×900、平板 768×1024、手机 390×844 三视口；下载文件存入 `docs/qa/m4-b-evidence/exports/`。无 AI 调用、零花费、零外网。
- **XFAIL 约定**：断言“期望行为”的缺口守卫在缺口存在时打印 `XFAIL`（不计失败），缺口修复后会变为 `XPASS` 并使脚本失败，提示移除守卫并转正为 `PASS`。API 侧对应 `it.fails`。
- **API 套件内容**：Usage 与账本对比（真实账本：`today_usd`/`week_usd`/`on[]` 与 Spending 一致，`plan:'local'` 无虚假 credits/packs）、自定义 provider（201 + 字段校验 + 后续请求路由到 `base_url`/`custom-fast` + `bilimind` 端点拒绝）、日历 feed（`{url:null}`→POST 签发→无会话读 `.ics`→HEAD→新增截止日期即时反映→轮换旧链 404 新链 200）、删除全部端点现状探针、上传持久化与数据根迁移、`backup.sh`→变更→`restore.sh` 同环境往返、`--include-secrets` 全新环境恢复、写入失败注入、profile/偏好跨重启、`avatar_url`（`it.fails`）、Make me try first grounding 对比、重启 + 旧 `finish_kind:'none'` 启动归一化。
- **现状探针说明**：`m4b-acceptance.test.ts` 的「has no data-deletion endpoint on this main」断言 5 个候选路径当前为 404；DEV-90 落地后该用例会转红，用于提醒改写为 `/api/data/*` 实际契约。

## 2. 25 条 AC 判定矩阵

证据约定：`e2e` = `apps/web/test/e2e-m4b.mjs`；`api` = `apps/web/test/m4b-acceptance.test.ts`；截图/导出件位于 `docs/qa/m4-b-evidence/`。判定：通过 / 部分 / 失败。

| AC | 优先级 | 判定 | 证据 | 备注 |
|---|---|---|---|---|
| AC-EXP-01 | P0 | 部分 | `e2e`（页面菜单 Word / Markdown / plain text / Print or save as PDF；白板菜单 PNG / PDF；课程菜单 Download this course；截止日期 Spreadsheet+CSV；任务 Spreadsheet+CSV；XFAIL `.ics` 与 offline 入口）；`api`（备份含页面/白板/卡片/上传件） | 已覆盖：`.docx`、Markdown、纯文本、页面打印 PDF、白板 PNG/PDF、闪卡 CSV+Anki 文本（课程 zip 内）、`.xlsx`、CSV；**缺**：离线单文件课程页、`.ics` 日历文件（D-M4B-7）。页面 PDF 走浏览器打印对话框（无应用内 PDF 文件），白板 PDF 为应用内真实文件（见 O-4） |
| AC-EXP-02 | P0 | 部分 | `e2e`（页面标题+正文与 md/docx/txt 比对；课程 zip 页面 md 含 preview 文本；Cards.csv 含 front/back；Anki txt 含分隔头与卡片；xlsx 含 `M4 Quiz`；截止日期 CSV/xlsx 含 `M4 Quiz`；任务 CSV 含 `M4 task`）；`api`（备份/恢复后行集、文档、文件一致） | 已提供的导出格式内容与页面当前数据一致、无截断；课时无独立导出、日历导出缺失，故部分 |
| AC-EXP-03 | P0 | **失败** | `e2e` XFAIL（page/board/course 菜单均无 offline / single-file / player / `.html` 入口）；走查：`packages/player` 模板仅由桌面/CLI folder 构建使用（`overlay/shell/src/main/folder-host.ts:12,35`） | 无离线单文件课程页导出，故“断服务后直接打开”无对象可测（D-M4B-7） |
| AC-EXP-04 | P0 | **失败** | `e2e` XFAIL（设置无 “Back up everything / Download everything”）；走查：`overlay/app/pages/app/settings.vue:10-14` 仅 4 标签；`exported/.../settings/Backup.vue` 在 overlay/exported 中无任何引用；`bundle.ts:82-92` 不含设置 | 设置内用户备份入口不存在（D-M4B-4/5，DEV-90） |
| AC-EXP-05 | P0 | 部分 | `api`（服务端 `backup.sh` 归档含 `companion.db` 快照 + `files/` + `config/` + `logs/`；同环境/新环境往返验证上传 PNG、页面/白板文档、聊天线程、偏好与 caps 均恢复）；走查 `bundle.ts:16-19`（上传件/录音排除）、`bundle.ts:82-92`（无设置文件） | 运维归档覆盖业务数据与必要文件；**用户侧 zip 备份不含上传件/录音/设置且无入口**（D-M4B-5，DEV-90） |
| AC-EXP-06 | P0 | 部分 | `api`（同环境：备份→新增课程/改名/删卡片→restore，行集/文件/偏好/设置/caps/凭据/聊天/文档全部回到备份点；全新环境：`--include-secrets` + 同 master key 恢复后原密码登录、凭据可用并真实调用 provider；恢复日志 `backup:full:ok`/`restore:full:ok` 与 `pre-restore-*` 快照存在）；`e2e` XFAIL（无设置恢复入口） | 服务端运维恢复两条路径实测通过；**无用户侧 zip 导入/恢复入口**，故用户可见的“从备份恢复”未达成（D-M4B-4/5，DEV-90）。观察：恢复会回滚 sessions，备份后签发的 token 失效，需重新登录（O-1） |
| AC-EXP-07 | P0 | **失败** | `e2e` XFAIL（设置/账户菜单无 Delete account、无导出全部）；`api`（`DELETE /api/auth/account`、`POST /api/auth/delete-account`、`DELETE /api/companion/data`、`POST /api/companion/data/delete`、`POST /api/companion/backup` 均 404，课程仍在） | 导出全部与删除全部均未实现（D-M4B-4，DEV-90） |
| AC-EXP-08 | P0 | 部分 | `e2e`（延迟 `/items/*/doc` 读取→出现 `Getting … ready…` 进度 toast；注入 `URL.createObjectURL` 抛错→出现 `Couldn't make Welcome to BiliMind.md` 错误 toast、**无下载事件**、恢复后重试成功；上传故障见 AC-DATA-08）；`api`（写入失败 500 非成功、无行、重试 201；缺失 blob 404） | 导出/上传的失败、重试、进度已验证；备份/恢复失败路径因无 UI 无法触发；未做真实 ENOSPC 注入（U-3）；错误文案为通用文案（D-M4B-10） |
| AC-EXP-09 | P1 | 通过 | `e2e`（390×844 手机视口：笔记页 `More for this page` → `Download as Markdown` 捕获真实下载 `Welcome to BiliMind.md`；设置页无横向滚动；截图 14/15） | 其余格式在手机视口未逐一执行（共用 `downloadFile` 路径，U-4） |
| AC-SET-01 | P0 | 部分 | `e2e`（语言切 es 立即生效并刷新保持；时区改 `Europe/Rome` 保存到 active goal 并刷新保持；日期格式 `mdy` 保存到账户并刷新保持；XFAIL 头像/显示名控件=0，截图 09）；`api`（name/locale/companion.timezone/date_format/reading 跨重启持久；`it.fails` avatar_url 不被接受） | 语言/时区/日期格式/偏好通过；**头像与显示名无设置控件，`avatar_url` PATCH 被忽略**（D-M4B-8） |
| AC-SET-02 | P0 | 通过 | `e2e`（Settings 主题 Light/Dark/System 切换并刷新保持；阅读设置 Text size/Typeface/Width/Background 面板，Larger 后 `Set as default` 写入账户，刷新后 `105%` 仍在；课程侧栏折叠 `bm:course-sidebar=closed` 刷新保持；截图 09/10） | 侧栏拖拽宽度未逐一操作（`panel-width.ts` 走查：localStorage `bm:panel:*`）；官方项均存在且生效 |
| AC-SET-06 | P0 | **失败** | `e2e` XFAIL（设置内无数据导出全部/备份/恢复/删除入口；仅 Local logs 的 Export logs）；`api`（备份/删除端点 404） | 同 D-M4B-4（DEV-90） |
| AC-SET-07 | P0 | 通过 | `e2e`（Preferences 含 REMINDERS：Today's plan / Deadlines and exams / Flashcards due 三开关 + Browser notifications 通道说明；Today's plan 关闭→保存→刷新后仍关，`preferences.companion.reminders.plan=false`）；既有 `reminders-notifications.test.ts` 全通过（生成/门控/列表/已读幂等）；`api`（偏好跨重启保持） | 浏览器通知通道在 `127.0.0.1` 安全上下文下为可用且开关可操作；不支持/拒绝态文案在 `reminders.ts` 走查确认 |
| AC-SET-08 | P0 | **失败** | `e2e` XFAIL（现仅 `AI key｜Spending｜Preferences｜Local logs`；缺 `Usage｜Integrations｜Account｜Plan & billing｜API keys｜Team`）；`?section=usage/account/integrations/plan/team` 全部回退到 AI key（截图 02/03）；对照 `exported/i18n/locales/en/settings.json:5-12` | 仍以桌面 overlay 的 4 项子集作为设置页（D-M4B-6，DEV-88 UI 范围） |
| AC-SET-09 | P0 | 部分 | `e2e`（账户菜单 Sign out → `/login`；旧 token `GET /api/auth/me` 401；重新登录后数据仍在；XFAIL 无 Delete account）；`api`（删除候选端点 404） | Sign out 通过；**Delete account＝删除全部数据未实现**（D-M4B-4，DEV-90） |
| AC-SET-10 | P0 | 通过 | `e2e`（Quiet AI 开：笔记页 `[aria-label="Ask Bili"]` 2→0、刷新保持；关：恢复 >0；Make me try first / Share 保存并刷新保持；Share 关后 class 视图 `possible:false, sharing:false`；外部请求 0）；`api`（try_first 关/开后 ask 的系统上下文分别在无/有 `They turned on "Make me try first" for everything.`；share_results=false 持久） | Quiet AI 按其官方定义隐藏 AI 入口（设备级 localStorage）；Make me try first 真实改变对话 grounding；Share 单用户不伪造共享、不外发 |
| AC-SET-11 | P0 | 部分 | `api`（✅ round 2 转正：「accepts a custom base URL…」：`POST /api/credentials {provider:'custom', base_url, models:{fast:'custom-fast',smart:'custom-smart'}, key}` → 201，`id:3`、`active:true`、仅末四位；后续 `ask` 请求发往 `base_url` 且 `model='custom-fast'`、`Authorization: Bearer <key>`；空 `models`→422 `errors['models.fast']`；`https://api.bilimind.com/v1`→422 拒绝；「refuses the official bilimind provider…」：`provider:'bilimind'` 422、响应/列表/日志不含明文 key；凭据 `keys.json` 已封存）；`e2e` XFAIL（UI：AI key 表单 Provider 仅 `openrouter:OpenRouter,deepseek:DeepSeek`，无 base URL/fast·smart 字段；截图 01） | 服务端契约通过（D-M4B-2 关闭）；**设置页自定义 provider 录入 UI 缺失**（DEV-93 / D-M4B-6） |
| AC-SET-12 | P0 | 部分 | `api`（✅ round 2 转正：「usage reports the ledger spend that Spending already shows」：fake provider 真实 ask 后 `usage.today_usd === spending.today_usd > 0`、`week_usd ≥ today_usd`、`caps` 与 Spending 一致、`on[]` 含 `companion_ask` 且各阶段 `usd` 之和 = `week_usd`、`plan:'local'`、`plan_ai:true`、`self_hosted:true`、`credits:0`、`packs:[]`、窗口 `percent/resets_at` 为数字/时间）；`e2e` PASS（追加一条 $0.5 账本条目：`today_usd=week_usd=0.5`、`on=[{stage:'companion_ask',usd:0.5,percent:100}]`、`today_usd === spending.today_usd`、`plan:'local'`）；`e2e` XFAIL（UI：`?section=usage` 仍回退 AI key 页，截图 02） | 服务端真实账本通过（D-M4B-1 关闭）；**设置 → Usage 页面缺失**（DEV-93 / D-M4B-6） |
| AC-HOST-03 | P0 | 部分 | 同 `AC-EXP-04..07`；`api`（运维归档含 `files/`，同一/全新环境往返恢复上传文件、页面/白板、设置与偏好通过） | 服务端运维链通过；设置内备份/恢复入口缺失（D-M4B-4/5，DEV-90） |
| AC-HOST-04 | P0 | 部分 | `api`（✅ round 2 转正：「a feed link can be made…」：初始 `GET /feed` → `{url:null}`，无会话访问管理路由 401；`POST /feed` → 200 且 url 匹配 `/api/companion/feed/<32–128 位 token>.ics`；无 Authorization/cookie 的 `GET` 返回 200、`content-type: text/calendar; charset=utf-8`、`cache-control: no-store`、含 `BEGIN:VCALENDAR` 与截止日期事件 `ICS Quiz`；`HEAD` 200；新增截止日期后同一链接下一次拉取即含 `ICS Final`；再次 `POST /feed` 轮换后旧链接 404、新链接 200；不变量：feed 只读、无回写路由）；`e2e` XFAIL（UI：无 Integrations/Calendar 设置入口） | 服务端订阅契约通过（D-M4B-3 关闭）；**设置/日历入口与说明文案缺失**（DEV-93 / D-M4B-6）；真实 Google/Apple/Outlook 客户端订阅未执行（U-1） |
| AC-DATA-04 | P0 | 通过 | `api`（上传 PNG → Bearer 200 字节一致、cookie 200（`<img>`/下载路径）、Range 206；host 重启+重新登录后同一文件可取回、行仍在；复制数据根到新路径后新 host 可取回）；`e2e`（课程 `Add materials → Upload files` 成功、`Filed under` toast、Materials 列表可见；刷新、退出重登后仍在；`file_url` 从浏览器 fetch 200/70B；截图 12） | 可下载/预览，可迁移存储目录 |
| AC-DATA-06 | P0 | 通过 | `api`（同环境：`backup.sh`→变更→`restore.sh`，`bootstrap` 行集（subjects/topics/deadlines/cards/plan_tasks/items/goals）、页面与白板文档、上传 PNG 字节、name/locale/reading/companion 偏好、caps、凭据列表、聊天线程与备份点完全一致；恢复后 caps 真实阻断超限调用；全新环境：`--include-secrets`+同 master key 恢复后原密码登录、数据/偏好/文件一致、恢复的凭据可真实调用 provider） | 验证对象为 `deploy/scripts/backup.sh` / `restore.sh` 运维归档（含设置与偏好）；默认归档不含 `auth.json`/`keys.json`，全新环境需 `--include-secrets`+同主密钥（文档一致，O-2）；设置内用户备份 zip 缺口见 EXP-04/05 |
| AC-DATA-07 | P0 | 部分 | `api`（数据/会话跨重启保持；重启时旧 `finish_kind:'none'` 目标行被归一化为 null（`store.ts:81-82`）；`deploy/scripts/{backup,restore,rollback}.sh` 与 `docs/runbooks/self-hosted-web.md` 存在，runbook 声明升级前必须备份与回滚步骤）；`e2e`（设置与上传数据跨刷新/重登保持） | **无应用内升级前备份提示/自动备份**；无 `PRAGMA user_version` 版本化迁移框架（仅启动归一化 + `CREATE TABLE IF NOT EXISTS`）；Docker 升级/回滚演练未执行（Docker 不可用，U-2）（D-M4B-9，DEV-90） |
| AC-DATA-08 | P0 | 部分 | `api`（`files/` 拒写→上传 500 含 message、非成功语义、items 无新行；恢复目录后重试 201；删除已存 blob 后 GET 404 `That file is no longer here.`）；`e2e`（故障注入上传→可见 toast `… didn't upload.` / `Couldn't add…`，无行；恢复后重试成功；截图 13） | 可见错误/不丢数据/可重试通过；**错误文案为通用文案，无针对性恢复建议**，失败未写入验收日志（D-M4B-10）；真实磁盘满/存储损坏未注入（U-3） |
| AC-DATA-10 | P0 | **失败** | 同 `AC-EXP-07`（无删除全部数据实现，无法验证无残留、各模块为空与界面说明） | D-M4B-4（DEV-90） |

**计数**：通过 6 · 部分 13 · 失败 6 · unknown 0（共 25 条；其中 P1 1 条 `AC-EXP-09` 通过）。

## 3. 缺陷清单（不修根因；owner 为推断，供 @trigger 路由）

每条均在测试里留了守卫（`e2e-m4b.mjs` 的 XFAIL / `m4b-acceptance.test.ts` 的 `it.fails` 或现状探针），修复后守卫会转红提示转正。**round 2 更新**：D-M4B-1/2/3 的服务端部分已在 main `0f4bad59`（DEV-89）关闭，对应 `it.fails` / XFAIL 守卫已转正为普通断言并通过；其余条目守卫保持原样。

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

### D-M4B-4（P0，owner 推断：@valve / DEV-90 + @palette UI）— 设置无备份/恢复/删除全部数据入口，且无对应 API

- **复现**：① `/app/settings` 仅 `AI key｜Spending｜Preferences｜Local logs` 4 标签（`overlay/app/pages/app/settings.vue:10-14`）；`?section=account|backup|data` 全部回退 AI key；② 账户菜单（`Account · Operator`）仅 `Theme / Settings / Sign out`；③ `exported/app/components/companion/settings/Backup.vue` 存在于源码但 grep 全仓无任何引用；④ API：`DELETE /api/auth/account`、`POST /api/auth/delete-account`、`DELETE /api/companion/data`、`POST /api/companion/data/delete`、`POST /api/companion/backup` 均 404。
- **期望 / 实际**：设置内提供 “Back up everything/Download everything”、恢复（同环境/新环境）与 “Delete account（删除全部数据）”，含后果说明、二次确认、先备份提示、删除后无残留；实际整体缺失（AC-EXP-04/07、AC-SET-06/09、AC-DATA-10）。
- **证据**：`e2e-m4b.mjs` XFAIL ×3（设置标签/账户菜单与截图 01/03/02）；`m4b-acceptance.test.ts` 现状探针「has no data-deletion endpoint on this main」+ `it.fails`「the settings UI backup zip exists…」。

### D-M4B-5（P0，owner 推断：@valve / DEV-90 + @palette）— 用户侧备份 zip 不含上传件/录音/设置，且无恢复入口

- **复现（走查 + API）**：`exported/app/companion/export/bundle.ts:16-19` 注释明确 “Uploaded files and recordings stay out”；`backupZip`（`:82-92`）只写入课程/My notes 的页面 docx+md、白板 PNG、xlsx、闪卡 CSV/文本，不含任何设置文件与上传件；仓库无任何 zip 导入/恢复实现。
- **期望 / 实际**：用户侧备份包应含全部业务数据与必要文件（上传件、附件、录音、白板、页面、聊天、设置与偏好）且可恢复；实际（若把 `Backup.vue` 接上）仍缺上传件/录音/设置，并且无法恢复。注：服务端运维归档 `backup.sh`/`restore.sh` 已覆盖业务数据+`files/`+`config/` 并通过往返验证（`AC-DATA-06`），本条指用户侧 zip 与界面路径。
- **证据**：`bundle.ts:16-19,82-92`；`e2e-m4b.mjs` XFAIL「AC-EXP-04 settings offers Back up everything…」；`m4b-acceptance.test.ts` 服务端往返用例（通过，作为对照）。

### D-M4B-6（P0，owner 推断：@palette / @doop，DEV-93 UI 范围）— 官方 7 个设置标签只存在 4 个

- **复现（round 2 仍存在）**：打开 `/app/settings?section=keys`，标签为 `AI key｜Spending｜Preferences｜Local logs`；对照官方 `exported/i18n/locales/en/settings.json:5-12` 的 `Usage｜Preferences｜Integrations｜Account｜Plan & billing｜API keys｜Team`，缺 6 项（`AI key`/`Spending` 为自托管替代）；`?section=usage|account|integrations|plan|team` 静默显示 AI key 页（截图 02/03）。
- **期望 / 实际**：官方标签、设置项、说明与状态提示齐全，每项有真实效果或真实状态；不得以桌面 overlay 子集作为完整设置页（AC-SET-08、AC-SET-05）。DEV-89 已补齐服务端；**Usage 页、自定义 provider 录入、Integrations/Calendar 入口、Account/备份/删除入口**均待 DEV-93 UI 落地。
- **证据**：`e2e-m4b.mjs` XFAIL「AC-SET-08 all seven official settings tabs exist」+ XFAIL「AC-SET-05 settings → Integrations…」+ XFAIL「AC-SET-12 settings → Usage…」+ XFAIL「AC-SET-11 settings → API keys…」；截图 `01-settings-ai-key.png`、`02-settings-usage-section.png`、`03-settings-account-section.png`。

### D-M4B-7（P0，owner 推断：@palette + @valve；DEV-104/105/106）— 离线单文件课程页导出与 `.ics` 导出缺失

- **复现（round 2 仍存在）**：页面菜单（`Rename/Unpin/Move to…/Copy link/Add a link/Download as Word/Markdown/plain text/Print or save as PDF/Delete`）、白板菜单（`Download as PNG/PDF`）、课程菜单（`Download this course/Archive/…`）、截止日期与任务导出（Spreadsheet/CSV）均无 offline/单文件/HTML 或 `.ics` 导出入口；离线 player 模板仅由 `overlay/shell/src/main/folder-host.ts:12,35`（桌面/CLI folder 构建）使用；web 无 `BILIMIND_TEMPLATE` 或离线课程页生成调用。DEV-89 的 `/companion/feed` 是订阅 feed，不含文件导出。
- **期望 / 实际**：可导出离线单文件课程页并在断服务后直接打开阅读；可导出 `.ics` 日历文件；实际二者均不存在（AC-EXP-03 失败；AC-EXP-01/02 部分）。
- **证据**：`e2e-m4b.mjs` XFAIL「AC-EXP-03 offline single-file course page export entry exists」「AC-EXP-01 export formats include a calendar file (.ics)」；导出菜单截图 `04-page-export-menu.png`、`05-board-export-menu.png`、`06-course-export-menu.png`。

### D-M4B-8（P2，owner 推断：@palette + @valve；DEV-107 裁定）— 设置不能编辑头像与显示名，`avatar_url` 被忽略

- **复现**：`/app/settings?section=preferences` 无姓名/头像控件（`controls=0`）；`PATCH /api/auth/profile {avatar_url:'https://example.invalid/ada.png'}` 返回 200 但 `user.avatar_url` 仍为 `null`；`PATCH {name:'Ada Lovelace'}` 仅经 API 生效（`handler.ts:93-121` 只处理 `name`/`locale`/`preferences`）。
- **期望 / 实际**：AC-SET-01 要求可设置头像、姓名、语言、时区、偏好；语言/时区/日期格式/偏好通过，头像与显示名缺失。
- **证据**：`e2e-m4b.mjs` XFAIL「AC-SET-01 settings lets me set an avatar and display name」；`m4b-acceptance.test.ts` `it.fails`「accepts an avatar URL on the profile」+ 通过用例（name/locale/prefs 跨重启）。

### D-M4B-9（P2，owner 推断：@valve / DEV-90）— 无应用内升级前备份提示/自动备份，无版本化 schema 迁移框架

- **复现（走查）**：设置与账户菜单无升级/备份提示；`store.ts:23-82` 仅 `CREATE TABLE IF NOT EXISTS` + 启动时把旧 `finish_kind:'none'` 归一化（`:81-82`），无 `PRAGMA user_version` 迁移序列；`docs/runbooks/self-hosted-web.md:122-140` 要求人工先备份，`deploy/scripts/rollback.sh` 依赖 Docker（本机不可用）。`docs/self-hosting.md` 明确当前为 M1 部署路径。
- **期望 / 实际**：AC-DATA-07 要求升级前自动或提示备份、升级后迁移完成、失败可回滚且数据完好；现状：runbook + 回滚脚本与回滚路径已声明、重启/旧行归一化通过、运维脚本备份恢复通过；但无应用内提示/自动备份，无正式迁移框架，跨镜像升级/回滚未实际演练（U-2）。
- **证据**：`m4b-acceptance.test.ts`「reopens the database on restart, runs the legacy goal normalisation, and keeps the documented rollback scripts」+ 通过；`store.ts:81-82`；`docs/runbooks/self-hosted-web.md:122-155`。

### D-M4B-10（P2，owner 推断：@valve / DEV-90 #5 + @palette；DEV-108）— 存储失败错误为通用文案，无针对性恢复建议

- **复现**：把 `data/files/` 替换为普通文件后上传 → HTTP 500 `{"message":"Something went wrong on this computer."}`；SPA 上传 toast 为 `<file> didn't upload. Check the connection and try again.` / `Couldn't add <file>` + `Check the connection and try again.`；`api.handle` catch 只 `console.error`，不写验收日志。删除已存 blob 后访问返回 404 `That file is no longer here.`（可见错误，符合“不返回虚假成功”）。
- **期望 / 实际**：AC-DATA-08 要求“界面出现可见错误与恢复建议”；现状错误可见、无残留、可重试，但文案不区分存储/磁盘问题、无恢复建议，失败未记录为验收事件。
- **证据**：`m4b-acceptance.test.ts`「a failed file write returns an error…」；`e2e-m4b.mjs` PASS（故障注入 + 重试）；截图 `13-upload-failure-toast.png`；`overlay/shell/src/api/handler.ts:631-636`、`overlay/app/pages/app/courses/[id].vue:1159-1175`。

## 4. 横切项核对

| 项 | 结果 | 证据 |
|---|---|---|
| 0 `bilimind.com` 出站 | 通过 | E2E `external.length === 0`；host 验收日志不含 `bilimind.com` / `egress_blocked`；API 套件仅 `127.0.0.1` fake provider |
| 三端视口 | 通过 | 手机 390×844（笔记页导出、设置页无横向滚动，截图 14/15）；平板 768×1024（设置页无横向滚动，截图 16）；桌面 1440×900 全流程 |
| 数据持久化（刷新/重登/重启/迁移） | 通过（受缺口影响的字段见 §3） | `AC-DATA-04` 重启+重登+数据根复制；`AC-DATA-06` 备份往返；偏好/时区/日期格式/阅读设置/提醒/try_first/share 跨刷新与重启 |
| 上传/附件/预览 | 通过 | `AC-DATA-04` API + E2E；cookie 鉴权取回图片、Range 206、缺失 404 |
| 导出内容一致性 | 通过（已有格式） | 页面 md/docx/txt、课程 zip 页面与卡片、xlsx、CSV、Anki 逐项比对；见 `AC-EXP-01/02` |
| 备份默认不含密钥 | 通过（符合文档） | 默认归档 `tar -tzf` 无 `auth.json`/`keys.json`；`--include-secrets` 才有；全新环境需同主密钥（O-2） |
| 失败不虚假成功 | 通过 | 导出失败无下载事件；写入失败 500 且无行；缺失 blob 404；重试成功 |
| 页面错误 / 控制台 | 通过 | E2E `errorsOnPage=0`；0 外部请求 |
| 真实 provider key | 未执行（unknown） | 无 Operator key；全部 AI 调用走 fake provider（U-8） |

## 5. 观察项（不单独阻塞，交 @trigger / @wire / @merge 判断）

- **O-1**：`restore.sh` 恢复 business DB 会连带回滚 `sessions` 表——备份之后签发的登录 token 失效，用户需重新登录；备份之前签发的 token 仍有效（`m4b-acceptance.test.ts` 同环境用例断言）。建议 @merge 在 runbook 恢复步骤补一句“恢复后请重新登录”。
- **O-2**：默认归档不含 `auth.json`/`keys.json`；全新环境迁移使用 `--include-secrets` + 同一 `BILIMIND_MASTER_KEY` 已验证可原密码登录、凭据可用（`m4b-acceptance.test.ts` 全新环境用例）；`master.key` 永不进归档（符合文档）。
- **O-3**：课程页 `Dates` 按钮打开的是日期气泡（“Coming up in this course”），截止日期完整视图需点气泡底部 “All dates, and grades so far” 或 `?tab=deadlines`；`Deadlines.vue` 的 Spreadsheet/CSV 导出行位于该视图底部。
- **O-4**：页面 “Print or save as PDF” 在 web 构建经 `window.print()` 打开浏览器打印对话框（`use-export.ts:77-110`，无 `printToPdf`），不产生应用内 PDF 文件；白板 “Download as PDF” 产生真实 PDF 文件（106,850 B）。若 `AC-EXP-01` 期望 web 端页面也生成 PDF 文件，需 @wire 澄清口径。
- **O-5（round 2 更新）**：已转正：`m4b-acceptance.test.ts` 的 usage / custom provider / feed 守卫改为普通 `it`（通过）；`e2e-m4b.mjs` 的「/companion/usage reports real ledger usage」由 XFAIL 转 PASS。仍为守卫：`it.fails`「the settings UI backup zip exists…」「accepts an avatar URL…」与现状探针「has no data-deletion endpoint on this main」（断言 5 个候选路径 404）；DEV-90 落地后现状探针会转红，请按 `/api/data/*`（backup / restore / delete confirm `delete-all` / status）契约改写为真实断言。
- **O-6**：首轮（01:37 Asia/Shanghai，00:00–08:00 窗口）全仓 `pnpm test` 曾停在既有已知 flake `apps/companion/test/proof.test.ts:251`（T-2 / DEV-85），`TZ=UTC` 重跑该文件 31/31 通过；本轮 round 2 只跑 `pnpm --filter @bilimind/web`（10 files，142 passed + 8 expected fail）与 typecheck / E2E，均通过。
- **O-7**：`settings?section=usage|account|integrations|plan|team` 当前静默回退到 AI key 而非“该设置不存在/待实现”状态；设置标签补齐后应能按 section 深链直达。
- **O-8**：E2E 课程上传需走 `Add materials → Upload files`（课程自己的 picker）；页面上另一个隐藏 `input[type=file]`（第一个，accept 含 PDF/Office）属聊天 composer，上传会落到 My notes（`subject_id=null`）——后续 E2E 选择器请勿用 `input[type=file]` 的 `.first()`。

## 6. unknown 清单与获取方式

| 编号 | 项 | 原因 | 获取方式 |
|---|---|---|---|
| U-1 | 真实日历客户端（Google/Apple/Outlook）订阅 `.ics` | 服务端 feed 已在 round 2 验证（签发/无会话读取/变化反映/轮换失效），但本机没有真实第三方日历客户端可“从 URL 添加” | 在 Google Calendar / Apple Calendar / Outlook 以“从 URL 添加”订阅 `POST /api/companion/feed` 返回的链接，确认事件出现与旧链失效 |
| U-2 | Docker 镜像升级 / 回滚演练（AC-DATA-07） | Docker daemon 不可用、无旧版本镜像；`rollback.sh` 未执行 | 按 `docs/runbooks/self-hosted-web.md` §5–6 在 Docker 环境执行 `BILIMIND_IMAGE_TAG` 切换 + `rollback.sh` 演练 |
| U-3 | 真实磁盘满（ENOSPC）/ 存储损坏注入（AC-EXP-08、AC-DATA-08） | 本机未制造 ENOSPC；以 `files/` 拒写（目录换成文件，同 `writeFileSync` 抛出路径）与删除 blob 代理 | 在 Linux 用小分区/配额或 `fallocate` 制造 ENOSPC 复跑故障注入 |
| U-4 | 手机视口下的课程 zip / 白板 PDF 等其他导出 | 已在 390×844 验证页面 Markdown 下载；其余格式共用 `downloadFile` | 手机视口逐一点击课程菜单/白板菜单验证 |
| U-5 | 与 bilimind.com 官方 Web UI 的交接日对照 | 无官方账号/未访问 | Operator 用官方账号对照设置 7 标签与导出入口 |
| U-6 | 本 PR 的 CI 状态 | 未查询 GitHub Actions（本地已跑 typecheck / web test / E2E） | 打开 PR 页查看 checks |
| U-7 | 用户侧备份 zip 的导入/恢复语义 | main 上不存在任何 zip 导入实现 | 随 DEV-90 恢复契约落地后补测 |
| U-8 | 真实 Operator provider key 下的 AI 与账本一致性 | 环境无 Operator key（fake provider 已验证账本与 usage 的差异） | 配置真实 key 后重跑 `m4b-acceptance.test.ts` |

## 7. 证据索引

- `docs/qa/m4-b-evidence/e2e-m4b-run.txt`：E2E 全量断言输出（round 2：52 PASS · 0 FAIL · 10 XFAIL）。
- `docs/qa/m4-b-evidence/m4b-acceptance-vitest-run.txt`：API 套件 verbose 输出（round 2：12 passed · 2 expected fail）。
- `docs/qa/m4-b-evidence/web-suite-run.txt`：`pnpm --filter @bilimind/web test` 输出（round 2：10 files · 142 passed · 8 expected fail）。
- 截图（`docs/qa/m4-b-evidence/`，16 张）：
  - 设置：`01-settings-ai-key.png`、`02-settings-usage-section.png`、`03-settings-account-section.png`、`09-settings-preferences.png`、`10-settings-preferences-dark.png`
  - 导出：`04-page-export-menu.png`、`05-board-export-menu.png`、`06-course-export-menu.png`、`07-export-progress-toast.png`、`08-export-failure-toast.png`
  - 偏好与上传：`11-quiet-ai-note.png`、`12-course-materials-upload.png`、`13-upload-failure-toast.png`
  - 多端：`14-phone-note-page.png`、`15-phone-settings-preferences.png`、`16-tablet-settings-preferences.png`
- 导出样本（`docs/qa/m4-b-evidence/exports/`）：`Welcome to BiliMind.md` / `.docx` / `.txt`、`How learning sticks.png` / `.pdf`、`Learning how to learn.zip`（含 `Pages/M4 Lecture notes.docx|.md`、`Deadlines, tasks and grades.xlsx`、`Cards.csv`、`Cards for flashcard apps.txt`）、`Learning how to learn – deadlines.csv`、`Learning how to learn – deadlines and grades.xlsx`、`Tasks.csv`、`Deadlines, tasks and grades.xlsx`。
- 测试：`apps/web/test/e2e-m4b.mjs`、`apps/web/test/m4b-acceptance.test.ts`。

## 8. 合并状态与后续

- 本 PR 仅新增/更新测试、证据与报告（`apps/web/test/m4b-acceptance.test.ts`、`apps/web/test/e2e-m4b.mjs`、`docs/qa/m4b-acceptance-report.md`、`docs/qa/m4-b-evidence/`），**不改产品代码、不改 `exported/` 覆盖层**。
- **round 2（基线 main `0f4bad59`，DEV-89 已入）**：已把 `AC-SET-11` 自定义 provider、`AC-SET-12` 真实 Usage、`AC-HOST-04` 日历 feed 三个服务端守卫按 DEV-89 契约转正并复验；`e2e-m4b.mjs` 的 `/companion/usage` 数据守卫由 XFAIL 转 PASS，设置页 UI 守卫（Usage / API keys / Integrations）保持 XFAIL 待 DEV-93。
- 本地校验（round 2）：`pnpm --filter @bilimind/web typecheck` 通过；`pnpm --filter @bilimind/web test` 10 files / 142 passed + 8 expected fail；`node apps/web/test/e2e-m4b.mjs` 52 PASS + 10 XFAIL；`m4b-acceptance.test.ts` 12 passed + 2 expected fail。PR #69 分支已 rebase 到 `0f4bad59` 并 push（head 见 PR）。
- 缺陷（§3）交 @trigger 按 owner 路由；缺口落地后把对应 XFAIL / `it.fails` 守卫转正为普通断言并复验：
  - ~~DEV-89~~（已完成，round 2）：`AC-SET-11`（自定义 provider）、`AC-SET-12`（真实 Usage）、`AC-HOST-04`（日历 `.ics`）服务端；UI 待 DEV-93。
  - DEV-90 落地后复验（当前 PR #68 仍 OPEN，未入 main）：`AC-EXP-04/05/06/07/08`、`AC-SET-06/09`、`AC-HOST-03`、`AC-DATA-06/07/08/10`（含把现状探针改写为 `/api/data/*` 契约、备份端点 `it.fails` 转正）。
  - DEV-93 / @palette UI 落地后复验：`AC-SET-01/05/08/11/12`（设置 7 标签、Usage/API keys/Integrations/Account 页面）、`AC-HOST-04` 入口、`AC-EXP-07/09` 的备份/删除入口。
  - DEV-104/105/106 落地后复验：离线课程页与 `.ics` 导出（D-M4B-7）；DEV-107 裁定后复验 D-M4B-8；DEV-108 后复验 D-M4B-10。
- 复验命令：`node apps/web/test/e2e-m4b.mjs` 与 `pnpm --filter @bilimind/web exec vitest run test/m4b-acceptance.test.ts`。
