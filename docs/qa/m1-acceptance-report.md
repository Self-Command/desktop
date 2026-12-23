# M1 验收报告 — 自托管 BiliMind Web 基座（DEV-44）

- **日期**：2026-12-23
- **验收人**：@filter（独立验收，未参与实现 PR）
- **验收范围**：`docs/product/bilimind-self-hosted-web-acceptance-criteria.md`（PR #4 分支口径）中切片标签为 **M1** 的 26 条 AC + 任务书列出的 9 项横切项
- **验收对象（均未入 main）**：

| 来源 | 分支 | Head SHA | 状态 |
|---|---|---|---|
| main 基线 | `main` | `e6bca0640bde72e8d0fdb156d2a32df55a4b9fd3` | PR #2/#3/#7/#1 已合 |
| 实现 PR #8（DEV-39 Web 宿主） | `agent/valve/dev-39-web-host` | `0723883309d8a02863937782b984668f3b0dc775` | OPEN |
| 实现 PR #9（DEV-41 Overlay UI） | `agent/palette/956cc4ff46c9` | `67162305c677d3def2727f7d28180fdf6c32c5c4` | OPEN（基于 main，不是叠在 #8 上） |
| 实现 PR #10（DEV-42 部署/CI） | `agent/merge/dev-42-deploy` | `66aefbb5825d6acef59cac6a574d651aab0951d8` | OPEN（叠在 #8 分支上） |
| AC 口径 PR #4（DEV-37） | `agent/wire/9b7f707b66eb` | `a9b9e86efec8312832e4069790dcfa44b6cf025f` | OPEN |

- **集成分支**：本地 `agent/filter/dev-44-m1-acceptance`，从 `main` 按 **#8 → #9 → #10** 顺序合并（无冲突）；AC 文档取 PR #4 分支版本（379 行）。
- **环境**：Windows 11 Pro for Workstations 10.0.26200 · Node v24.22.2 · pnpm 10.18.1 · Chrome（playwright-core 1.64.1，headless）· Git Bash 5.3 · **Docker daemon 未运行（不可用）**
- **构建对象**：`apps/web/dist/main.cjs`（版本 1.1.0）+ `pnpm --filter @bilimind/web spa` 生成的 SPA（`apiBase=/api`）

## 结论

**M1 门槛：在集成分支上达成（建议 "有条件通过"）**；**当前 `main` 上未达成**——M1 实现尚未合入。

- 26 条 M1 AC：**通过 24 · 失败 0 · unknown 2**（AC-SU-12 的版本升级复跑、AC-SU-14 的真机 HTTPS 访问）。
- 2 条 unknown 均有可执行的获取方式（见 §5），且不指向功能缺口；其余 P0 项 0 失败。
- 阻塞"正式宣告 M1 通过"的前置条件：
  1. PR #4 / #8 / #9 / #10 合入 main（顺序 #8 → #9 → #10，再合 #4；本地验证无冲突）。
  2. PR #4/#8/#9/#10 的 `test (macos-latest)` 均为 FAIL（约 15 min，含 docs-only 的 #4）——需 @merge 定位后再以"CI 全绿"作为合并前提（见 O-4）。
  3. 合并后在 main 上复跑 §1 命令（`pnpm test`、`apps/web/test/smoke.mjs`、`apps/web/test/e2e-m1.mjs`）。
- 可复现缺陷 1 条（P3，见 B-1，不阻塞 M1 门槛）；观察/范围说明 6 条（O-1..O-6）。

## 1. 验证环境与命令（可复现）

```sh
pnpm install --frozen-lockfile
pnpm typecheck                                  # 全部 6 个包通过
pnpm test                                       # 568 passed, 3 skipped（明细见下）
pnpm --filter @bilimind/web spa                 # nuxt generate, apiBase=/api
pnpm --filter @bilimind/web build               # dist/main.cjs 4769 KB
node apps/web/test/smoke.mjs                    # 13/13 PASS
node apps/web/test/e2e-m1.mjs                   # 29/29 PASS（本 PR 新增的浏览器 E2E）
```

`pnpm test` 通过明细：core 55（4 文件）· player 73（3）· engine 207 passed / 3 skipped（17）· cli 12（3）· companion 192（5）· web 29（2）。

手工/脚本化验证（不依赖真实付费 key，也不发外部请求）：

- 真实 host 进程 + 构建后 SPA 由 Playwright 驱动（桌面 1440×900、平板 768×1024、手机 390×844、登录页 320×700），共 12 张截图（`docs/qa/m1-evidence/`）。
- **AI / Spending / 日志 harness**（仓库外一次性脚本）：启动 `dist/main.cjs` 并重定向 `api.deepseek.com`、`openrouter.ai` 到仓库自带的本地 OpenAI 兼容 fake provider（`apps/companion/test/fake-provider.ts`，与 `smoke.mjs` 同法），记录所有被请求的 host；23/23 检查通过。
- 备份/恢复脚本在 Git Bash 下直接对测试数据目录执行（见 §4）。
- **未执行**：Docker compose build/up、Caddy HTTPS、升级/回滚（本机 Docker daemon 不可用）；真实第三方 provider 调用（环境无 Operator key，且不产生费用）。

## 2. 26 条 M1 AC 判定矩阵

约定：证据中的测试名指 `apps/web/test/host.test.ts` / `unit.test.ts` 的用例；截图位于 `docs/qa/m1-evidence/`。

| AC | 优先级 | 判定 | 证据 | 备注 |
|---|---|---|---|---|
| AC-UI-01 | P0 | 通过 | `git diff origin/main...HEAD -- apps/companion/exported` = **0 行**（官方 UI 未改）；`nuxt generate` 编译全部页面；浏览器实测 25 条路由均渲染（`/app`、`/app/courses`、`/app/courses/:id`、`/app/notes`、`/app/notes/:id`、`/app/tasks`、`/app/calendar`、`/app/chat`、`/app/practice`、`/app/check`、`/app/settings`（4 节）、`/login`、`/app/b/new`、`/app/b/:id`、`/app/p/:id`、`/app/p/new`、`/app/ask`→`/app/chat`、`/app/new`→`/app/chat`、`/app/start`→`/app/chat`、`/app/connect`→`/app/settings`、`/app/d/:id`、`/app/chat/:id`、`/nope`→错误页），0 个 pageerror | `/app/openrouter`、`/app/notion`、`/app/class`、`/app/messages` 落到 SPA 错误页（exported 无对应 page 组件，见 O-3，属 M4/M5 范围，非 M1 回归） |
| AC-UI-02 | P0 | 通过 | 基准即 `exported/`（原样沿用）；截图 04（亮）、06（暗）；主题切换 `system → dark`，reload 后 `data-theme=dark` 保持（e2e-m1「theme switch applies and persists across a reload」） | 与 bilimind.com 官方实站截图对照未做（Q1，全切片 unknown） |
| AC-UI-03 | P0 | 通过 | 1440 / 768 / 390 三视口：`scrollWidth == innerWidth`（无横向溢出）；≤768 显示 4 项底部导航（命中区 ≥44px），1440 显示侧栏；截图 04/07/08；e2e-m1「phone viewport…」「login page at 320px…」 | 真机见 AC-SU-14 |
| AC-UI-04 | P0 | 通过 | 实测：点击、设置内切 tab、Esc 关对话框并回焦 `+`、主题与语言切换、表单校验（错误密码提示）、提交/加载/成功 toast/失败、空数据（Today 空态）、深链接、前进后退、刷新；e2e-m1 共 29 项 | M1 只新增 4 处 overlay UI；完整逐控件审计属 M5 AC-UI-07 |
| AC-UI-05 | P1 | 通过 | 语言下拉含 7 种（en/ru/uz/es/pt/fr/tr）；切 `es` 即时生效（`html[lang=es]`、Preferences 文案「IA discreta」），reload 后保持（e2e-m1）；Local logs 按所选格式显示「23 Dec, 20:01」；时区显示 `Asia/Shanghai` | O-1：Spending 日期用浏览器 locale；O-5：overlay 新文案 7 语种均英文占位（PR #9 设计） |
| AC-UI-06 | P0 | 通过 | 登录页页脚「Self-hosted BiliMind — an unofficial build based on the open-source BiliMind repository.」+ Source code → `github.com/bilimind/desktop` + AGPL-3.0（截图 01）；Preferences → About this instance：「Self-hosted, for one user. Not a BiliMind official product or service.」Based on、License AGPL-3.0、Version v1.1.0（截图 03，e2e-m1） | — |
| AC-UI-08 | P0 | 通过 | 未登录 `/app/settings?section=logs` → `/login?next=/app/settings?section=logs`，登录后回到原页（e2e-m1）；已登录直接加载并刷新 `/app/settings?section=logs`、`/app/courses/:id`、`/app/notes/:id` 停留同一对象（标题分别 `Learning how to learn · BiliMind`、`Welcome to BiliMind · BiliMind`） | — |
| AC-SU-01 | P0 | 通过 | 未认证 `/api/auth/me`、`/api/companion/bootstrap`、`/spending`、`/credentials`、`/logs`、`/logs/export`、`/api/companion/ask` 全部 **401**（e2e-m1）；错密码 401 →「Those sign-in details do not match.」；登录页仅密码框、无注册/找回入口；`POST /api/auth/register`、`/auth/forgot-password`、`/auth/reset-password` → **403**「This is a single-user instance…」 | host.test「refuses sign-up…」「401s every protected route…」 |
| AC-SU-02 | P0 | 通过 | 退出：cookie 清空、旧 token `/api/auth/me` 401、浏览器后退 → `/login?next=/app`、直达 `/app` 被拦（e2e-m1）；重启服务后仍登录且数据在（12:04:51 手动重启后 reload 仍在 `/app`）；会话 30 天过期 + 重启恢复见 host.test「keeps sessions and data across a restart, and expires old sessions」 | — |
| AC-SU-03 | P0 | 通过 | 两个隔离浏览器上下文（桌面 A + 390 手机 B）同账号登录；B 勾选「Review 5 flashcards」→ A 刷新后 `aria-checked=true`，剩余时间 19→15 min（e2e-m1「a change made on device B is visible on device A after reload」）；两端看到同一课程、同一样例 | 真正并发写冲突矩阵属 M3 AC-DATA-03 |
| AC-SU-04 | P0 | 通过 | 数据全部在本地 data root（`companion.db`、`files/`、`config/`、`logs/`、`backups/`）；浏览器抓包**全程 0 个非本实例请求**（e2e-m1 + 手动 network 列表）；响应头 `Content-Security-Policy: … connect-src 'self' data: blob:; frame-ancestors 'none'`；服务端 egress guard 拦截 `bilimind.com` / `*.bilimind.com` | — |
| AC-SU-05 | P0 | 通过 | 0 外部请求（浏览器 + CSP + egress guard）；非 AI 页面 Today/Courses/Notes/Calendar/Practice/Settings/登录/错误页均正常渲染（截图 04/07/08/12）；备份/恢复脚本离线执行通过（§4） | 全站搜索、导出、第三方连接属 M4 切片（AC-SRC/AC-EXP） |
| AC-SU-06 | P0 | 通过 | 全程仅密码登录；无 BiliMind 账号/额度请求；harness：2 次 ask 仅到 `api.deepseek.com`、`openrouter.ai` 且带 Operator key；页面无购买官方套餐/额度阻断 | 完整学习流程（建课→课时→检查）属 M2 |
| AC-SU-07 | P0 | 通过 | 浏览器抓包 0 外部请求；CSP `script-src 'self'` + 3 个 hash（无内联/第三方脚本）；源码扫描无 analytics/telemetry 库（仅 `plausible`/音频 `Amplitude` 误报）；构建产物 `200.html` 无外部 URL；acceptance log 只落本地文件 | — |
| AC-SU-08 | P0 | 通过 | harness hosts log：仅 `api.deepseek.com`、`openrouter.ai`，无 `OTHER`、无 `bilimind.com`；对 bilimind 域名的 fetch 在触网前被拒并记 `server:egress_blocked`（unit.test「rejects a BiliMind request before the network is touched」、host.test「blocks outbound requests to BiliMind hosts and records them」）；`BILIMIND_FREE=0` 固定关闭官方免费预设（`apps/web/src/app.ts:109`） | 链接抓取拒绝私有/本地地址属 M4 AC-SRC-05 |
| AC-SU-12 | P0 | **unknown** | 重启：已通过（session + 数据保留，见 AC-SU-02）。版本升级：**未独立复跑** | 本机 Docker daemon 不可用；PR #10 drill 记录（`docs/runbooks/drills/2026-12-23-m1-deploy-drill.md`）载 1.1.0→1.1.1 升级 + 回滚成功，属作者自验；获取方式见 §5 U-2 |
| AC-SU-13 | P0 | 通过 | `LICENSE` 为 AGPL-3.0 全文；根 / `apps/web` / `apps/companion` 的 `package.json` 均 `AGPL-3.0-only`；登录页与 About 明示 unofficial 与非官方；`Dockerfile` 运行时镜像复制 LICENSE 与 README | 自托管 README/部署文档由 DEV-43（in_progress）补齐（O-6） |
| AC-SU-14 | P0 | **unknown** | 桌面 Chrome 1440：登录、主要流程、退出、401 门全通过；手机视口 390×844：登录 → Today → 设置/Local logs → 退出 通过（e2e-m1、截图 07/09）；未授权者 API 全 401 | **真机浏览器 + 配置的 HTTPS 地址未验证**（Docker/Caddy 不可用）；获取方式见 §5 U-1 |
| AC-MET-01 | P0 | 通过 | Settings → Local logs 列出 Sign-in（含 Failed 徽标）/ Server started / 备份 / 恢复（截图 02/09）；Export logs 触发下载 `bilimind-logs-2026-12-23.jsonl` 并提示「Log file downloaded.」（e2e-m1）；`GET /api/logs` 汇总 AI calls/blocked/cost（harness：calls=3、blocked=1、cost_usd=0.02001）；日志与导出都不含 key、密码、token、消息正文（host.test + harness + e2e-m1）；仅本地文件，无上传 | B-1：restore 后日志回滚到备份点，丢失 `backup:full:ok` |
| AC-HOME-01 | P0 | 通过 | 有数据（种子样例）：问候、Ask 框、10 个快捷制作入口、Get set up 3 项、Look around（样例课程/页面/白板）、Today 任务列表、周计划（截图 04/06/07/08）；空态（Remove samples 后）：Your first course + Get set up +「Nothing planned yet.」+ Add a task（截图 12） | 卡片随真实数据出现（Grades/Classes 无数据时不显示） |
| AC-HOME-05 | P0 | 通过 | 全新实例 Today 显示「Get set up 0 of 3 done」：Ask（聚焦 Ask 框）、Make a course（`/app/chat?intent=course`）、Add notes（`/app/notes`）；Look around 样例课程可点开 `/app/courses/:id`；Remove samples 可达空态（截图 04/12） | — |
| AC-SET-03 | P0 | 通过 | Settings → AI key：OpenRouter/DeepSeek 列表、当前「In use」、仅末四位（`ends in dddd` / `ends in oooo`）、「Use this key」切换、无完整明文（截图 10）；API `POST /api/credentials` 201 只回 `last_four`；harness 切换 deepseek↔openrouter 后请求分别携带对应 key；无效 key 400/401 与错误事件见 host.test「logs AI calls, failures…」 | 无 master key 时 `keys.json` 0600 明文，页面顶部有明确提示（截图 10）；设 `BILIMIND_MASTER_KEY` 时 AES-256-GCM 封存（host.test「seals keys with AES-256-GCM…」） |
| AC-SET-04 | P0 | 通过 | Settings → Spending：今日 `$0.02 / $2.00` 日上限、Limits 两个输入 + Save limits、Lately 3 条真实调用（截图 11）；harness：`config/ledger.jsonl` 逐笔入账，PUT caps 生效，超限 ask 被阻断并给出可读消息，**未发出 provider 请求** | 阻断验证以注入一条 $0.02 账本条目达到阈值（fake provider 单次成本 ≈$0.000007，上限下限 $0.01；同 `host.test.ts:306-308` 方法）；无真实计费 |
| AC-AI-17 | P0 | 通过 | 同 AC-SET-04：3 次调用入账（0.000007 / 0.000003 / 注入 0.02），超限 `blocked`；log summary `calls=3 blocked=1 cost_usd=0.02001`；阻断消息：「Today's model spend is $0.0200; the next call (~$0.0068) would cross the $0.0100 daily cap. You can change the limit in Settings, under Spending.」 | 同上，无真实付费调用 |
| AC-AI-19 | P0 | 通过 | harness：DeepSeek 与 OpenRouter preset 分别配置、切换后 ask 经 SSE 成功返回；请求分别到 `api.deepseek.com` / `openrouter.ai` 且带各自 key；egress guard 阻止 `bilimind.com/*`；`BILIMIND_FREE=0`；0 官方账号/额度/服务调用 | 未用真实 Operator key 实网调用（无 key、不产生费用）；获取方式见 §5 U-3 |
| AC-DATA-09 | P0 | 通过 | 退出后 cookie 清空、旧 token 401、后退与直达均回 `/login`（e2e-m1）；重新登录后数据完整（Review done 状态保留） | — |

**计数**：通过 24 · 失败 0 · unknown 2（AC-SU-12、AC-SU-14）。

## 3. 横切项核对（任务书 §2）

| 横切项 | 结果 | 证据 |
|---|---|---|
| 桌面 / 平板 / 手机三端视口 | 通过 | 1440×900、768×1024、390×844 无横向溢出；≤768 底部导航；截图 04/07/08；e2e-m1 |
| 未登录 `/api/*` 401 与页面跳转 | 通过 | 7 条受保护 API 401（e2e-m1）；`/app/*` → `/login?next=…` |
| 登录 / 退出 / 会话过期 / 深链接 | 通过 | 登录、错密码、退出、深链接回跳实测；会话过期与重启恢复见 host.test；过期后回目标由「未登录深链接 → 登录 → 回原页」覆盖 |
| 刷新、重启、一次版本升级后数据保持 | 部分 | 刷新 ✓、重启 ✓（session + 数据）；**升级未独立复跑**（U-2） |
| 两台设备并发读写一致 | 部分 | 两设备写→读一致 ✓（e2e-m1）；真正并发写冲突矩阵属 AC-DATA-03（M3） |
| 抓包 0 bilimind.com / 官方 API、0 非必要遥测、AI 只发往自配 provider | 通过 | 浏览器 0 外部请求 + CSP `connect-src 'self'`；harness hosts log 仅 provider 主机；源码无遥测库；egress guard 用例 |
| Spending 真实账本与上限阻断 | 通过 | 账本条目、Spending UI、上限保存、超限阻断（本地 fake provider） |
| 本地验收/用量日志查看/导出 | 通过 | Settings → Local logs、Export logs 下载、`/api/logs` 汇总；不含密钥/正文 |
| 自托管标识与 AGPL 许可 | 通过 | 登录页页脚、About this instance、LICENSE、package.json、镜像内 LICENSE |

## 4. 备份 / 恢复 / 重启实测（Git Bash，测试数据目录）

1. `sh deploy/scripts/backup.sh --data-dir <qa>` → `backup ok (secrets_included=0, integrity=ok)`；归档含 `companion.db`、`files/`、`config/`、`logs/`、`manifest.json`，**不含** `auth.json`、`keys.json`、`master.key`；manifest `{rows:22, records:28, sessions:3}`；sha256 与 `.sha256` 一致。
2. 备份后新增一条变更（把「Lesson 1」标为完成）。
3. 停服务 → `sh deploy/scripts/restore.sh <archive> --data-dir <qa>` → `checksum ok`、`backup verified: integrity ok`、`restore ok; previous data kept in backups/pre-restore-20261223T120512Z`、安装后再检 `integrity ok`。
4. 重启 host → 仍保持登录（`auth.json` 未被打包，同环境保留；session 表随库恢复），「Lesson 1」恢复为未完成、「Review 5 flashcards」保持完成（回到备份点状态）。
5. `GET /api/logs` 可见 `restore:full:ok`、`server:start:ok`、登录事件；**不见 `backup:full:ok`**（见 B-1）。

未执行：`rollback.sh`、`verify.sh`（需 Docker / Caddy HTTPS）、跨环境恢复——属 U-2。

## 5. 缺陷与观察

### B-1（P3，可复现，owner：@merge / DEV-42）— restore 后 live 验收日志丢失备份点之后的事件（含 `backup:full:ok`）

- **环境**：集成分支构建 `dist/main.cjs` 1.1.0；Git Bash；Windows 11。
- **步骤**：
  1. 对运行中的数据目录执行 `deploy/scripts/backup.sh --data-dir <qa>`（脚本在打包完成后再写 `backup:full:ok`，`backup.sh:68-79`）。
  2. 之后继续操作实例（新增登录等事件）。
  3. 停服务，执行 `deploy/scripts/restore.sh <archive> --data-dir <qa>`，重启 host，打开 Settings → Local logs 或 `GET /api/logs`。
- **期望**：恢复后实例内日志仍能查到这次备份的结果（`backup:full:ok`）及恢复结果。
- **实际**：`GET /api/logs` 共 9 条，含 `restore:full:ok`，但**没有** `backup:full:ok`；旧日志被移到 `backups/pre-restore-<stamp>/logs/acceptance.jsonl`（其中确有 `backup:full:ok`）。原因：`restore.sh` 把 `logs/` 随备份载荷整体回滚，备份事件在归档生成之后写入，故永远不在归档内。
- **影响**：AC-MET-01 仍可通过（恢复事件可查），但"备份结果可查看"在恢复一次之后失真。
- **建议方向**（由 @merge 决定）：restore 时把 pre-restore 日志合并/保留进 live 日志，或调整备份事件写入时机。

### 观察项（不阻塞 M1，均非 M1 PR 引入）

- **O-1** Spending 的调用时间用 `toLocaleString(undefined, …)`（`apps/companion/overlay/app/components/companion/settings/Spending.vue:46`），在英文界面 + 中文系统 locale 的浏览器显示「12月23日 20:06」，与 Local logs 的「23 Dec, 20:01」不一致；该文件来自上游 main（commit `6204d92`），M1 三个 PR 未改。影响 AC-UI-05 的日期格式一致性（轻微）。
- **O-2** Today 页的 `<title>` 与手机顶栏使用 `today.page.title`，上游 `exported/i18n/locales/en/today.json` 的值为「Check yourself」；上游既有，未改。
- **O-3** 壳层路由 `/app/openrouter`、`/app/notion`、`/app/class`、`/app/messages` 在 `exported/app/pages/` 无组件，访问渲染 SPA 错误页；属托管独有页面，由 M4/M5（AC-SRC-07、AC-SU-09、AC-SET-08）覆盖。
- **O-4** CI（`gh pr checks`，2026-12-23）：PR #4（docs-only）、#8、#9、#10 的 `test (macos-latest)` 均 FAIL（约 15 min）；ubuntu、windows 与 PR title lint 通过；PR #10 的 `web smoke (ubuntu-latest)` 通过（31 s）。docs-only PR 同样红，倾向 runner/基础设施问题，交 @merge 定位。
- **O-5** PR #9 的 7 个 `selfhosted.json` 语种文件文案均为英文（PR 说明为设计选择）：切换 es 后官方界面西语，但 Settings 页签、Local logs、登录页自托管文案仍英文。
- **O-6** 根 `README.md` 仍为桌面版说明（`DEV-43` @quill 进行中）；PR #10 已带 `docs/runbooks/self-hosted-web.md`。

## 6. 合并后才可确认（merge-gated）与 unknown 获取方式

**合并门**：上述全部结论基于集成分支；PR #4/#8/#9/#10 均未入 main。合并后需确认：

1. main 上复跑 `pnpm test`（568 passed / 3 skipped）、`node apps/web/test/smoke.mjs`（13/13）、`node apps/web/test/e2e-m1.mjs`（29/29）。
2. 按 #8 → #9 → #10 合并无冲突（本地已验证；注意 #9 基于 main、#10 基于 #8 分支）；#4 文档合入后 AC 编号与本报告一致。
3. CI 全绿（含 macOS 失败修复，O-4）。

**unknown 清单**：

| # | 项 | 关联 AC | 原因 | 获取方式 |
|---|---|---|---|---|
| U-1 | 真机浏览器 + 配置的 HTTPS 实例地址完成登录与主要流程 | AC-SU-14 | 本机 Docker daemon 不可用，无 Caddy HTTPS 入口 | 启动 Docker Desktop → `docker compose up -d --build`（按 runbook）→ 真机访问 `https://<domain>/login` 走登录/Today/设置/退出 |
| U-2 | 一次版本升级（及回滚）后数据、账号、AI 凭据保留 | AC-SU-12 | 同上；PR #10 仅作者自验 drill | Docker 可用后按 `docs/runbooks/self-hosted-web.md` 升级/回滚章节执行：备份 → 新 tag 构建 → 切换 → `verify.sh` → `rollback.sh --to-image` 验证 |
| U-3 | 真实 Operator 第三方 provider 实网调用与计费对账 | AC-AI-19 备注 | 环境无 Operator key；不产生费用 | Operator 在 Settings → AI key 录入真实 key，提问一次，比对 Spending 账本与 provider 账单 |
| U-4 | 与 bilimind.com 官方实站的截图对照 | AC-UI-02 备注（Q1） | 无官方账号 | 由 Operator 提供只读走查/录屏，或按 PRD Q1 维持以 `exported/` 为基准 |
| U-5 | 两台设备并发写同一对象 | AC-DATA-03（M3） | 超出 M1 切片 | 在 M3 验收时按 AC-DATA-03 执行 |

## 7. 证据索引

- **浏览器 E2E 用例（本 PR 落盘）**：`apps/web/test/e2e-m1.mjs`（29 项检查；`pnpm test:e2e:web`）。覆盖：未登录深链接与回跳、错误密码、Local logs 列表/导出/下载、Today 首启引导与样例、主题持久化、文件夹不可用解释与焦点回归、About this instance、语言切换持久化、双设备一致、手机视口、退出后后退/直达拦截、旧 token 撤销、受保护 API 401、单用户 403、`/api/health` 公开、320px 登录页、0 外部请求。需 Chrome/Edge 或 Playwright Chromium；无浏览器时打印 SKIP 并退出 0。
- **既有测试**：`apps/web/test/smoke.mjs`（13/13）、`apps/web/test/host.test.ts`（29 用例中的主机门禁/AI/日志/egress）、`apps/web/test/unit.test.ts`、`apps/companion` 192、引擎 207。
- **截图**（`docs/qa/m1-evidence/`）：
  - `01-login-desktop.png` 登录页（自托管标识 + 页脚 AGPL/来源）
  - `02-settings-logs-desktop.png` Local logs（含 Failed 徽标）
  - `03-settings-preferences-desktop.png` Preferences + About this instance
  - `04-today-desktop.png` Today（首启引导 + 样例）
  - `05-folder-unavailable-dialog.png` 文件夹不可用解释
  - `06-today-dark-desktop.png` 暗色主题
  - `07-today-phone-390.png` 手机 390 Today
  - `08-today-tablet-768.png` 平板 768 Today
  - `09-settings-logs-phone-390.png` 手机 390 Local logs
  - `10-settings-ai-key-desktop.png` AI key（末四位、In use）
  - `11-settings-spending-desktop.png` Spending（$0.02/$2.00、Lately）
  - `12-today-empty-state.png` Today 空态（Remove samples 后）
- **AI 验收 harness 输出（摘要，仓库外一次性脚本；不自带进 repo）**：
  - 23/23 PASS；hosts log 仅 `api.deepseek.com`、`openrouter.ai`；
  - `logs/acceptance.jsonl` 事件序列：`server:start:ok` → `auth:login:ok` → `config:credential.add:ok`（deepseek）→ `ai:companion_ask:ok`（deepseek, 0.000007）→ `config:spending.caps:ok` → `ai:companion_ask:blocked`（cap 消息）→ `config:spending.caps:ok` → `config:credential.add:ok`（openrouter）→ `config:credential.activate:ok`（deepseek、openrouter）→ `ai:companion_ask:ok`（openrouter, 0.000003）；
  - `keys.json` 仅含 `sealed`/`last_four`/`encrypted:false`（无 master key 时 0600 明文）；API 与日志/导出均不含完整 key。
