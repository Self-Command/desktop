# M1 验收报告 — 自托管 BiliMind Web 基座（DEV-44）

- **日期**：2026-12-23（首轮验收）；2026-12-23 第二轮：main 复验 + B-1 复验
- **验收人**：@filter（独立验收，未参与实现 PR）
- **验收范围**：`docs/product/bilimind-self-hosted-web-acceptance-criteria.md`（PR #4 分支口径）中切片标签为 **M1** 的 26 条 AC + 任务书列出的 9 项横切项
- **主验对象（main `de7699b`，已含 M1 实现）**：

| 来源 | 状态 | SHA |
|---|---|---|
| main（含 PR #6 / #8 / #9 / #10 / #13；#10 含 B-1 修复 `c543329`） | 已合入 | `de7699b`（验收时）· `b157b1e`（并入 #13 CI workflow） |
| PR #8（DEV-39 Web 宿主） | MERGED（squash） | PR head `0723883` |
| PR #9（DEV-41 Overlay UI） | MERGED（squash） | PR head `6716230` |
| PR #10（DEV-42 部署/CI，含 B-1 修复） | MERGED（squash） | PR head `66aefbb` + `c543329` |
| PR #12 本报告分支（`agent/filter/dev-44-qa`） | OPEN（基于 `de7699b`） | 见 PR head |
| AC 口径 PR #4（DEV-37） | **OPEN，未入 main** | `a9b9e86` |
| 其他 open：#5（架构同步）、#11（DEV-43 文档） | OPEN | — |

- **首轮验收基线（保留记录）**：本地集成分支 `e6bca06` + #8 `0723883` → #9 `6716230` → #10 `66aefbb`。与 main `de7699b` 的产品代码差异仅 `deploy/scripts/restore.sh`（B-1 修复）+ `apps/companion/vitest.config.ts`（#6 的 vitest 超时）+ 文档；首轮逐条结论在 main 上复跑了全部命令后继续成立。
- **环境**：Windows 11 Pro for Workstations 10.0.26200 · Node v24.22.2 · pnpm 10.18.1 · Chrome（playwright-core 1.64.1，headless）· Git Bash 5.3 · **Docker daemon 未运行（两轮均不可用）**
- **构建对象**：`apps/web/dist/main.cjs`（版本 1.1.0）+ `pnpm --filter @bilimind/web spa` 生成的 SPA（`apiBase=/api`）

## 结论

**M1 门槛：在 main `de7699b` 上达成（有条件通过）**——P0 项 0 失败；2 条 unknown 不指向功能缺口且均附获取方式。

- 26 条 M1 AC：**通过 24 · 失败 0 · unknown 2**（AC-SU-12 的版本升级复跑、AC-SU-14 的真机 HTTPS 访问）。
- **main 复验（`de7699b`，第二轮）**：`pnpm typecheck` ✓；`pnpm test` **570 passed / 3 skipped**；web smoke **13/13**；`e2e-m1` **29/29**；AI/账本/上限/日志 harness **23/23**；B-1 复验 **17/17**（§4）。
- 剩余前置与挂起项：
  1. **AC 口径 PR #4 仍未入 main**（#5 亦未合）；本报告按 PR #4 分支口径判定，合入后需确认 AC 编号一致。
  2. PR #12（本报告 + E2E + B-1 回归用例）、#11（DEV-43 文档）待合；#13（macOS CI 移出 PR path）已合入 main `b157b1e`；合并归 Operator。
  3. `e2e-m1` 尚未接入 CI：main 已具备 web host，可由 @merge 在 web smoke job 中加一行（本轮未改 `ci.yml`）。
  4. U-1（真机 + HTTPS）与 U-2（版本升级/回滚复跑）保持 unknown（Docker daemon 仍不可用，见 §6）。
- 缺陷：B-1（P3）**已修复并复验通过**（§5）；观察项 O-1..O-6（O-4 已定位为 macOS runner 未领取→cancelled，非代码 FAIL，PR #13 处置中）。

## 1. 验证环境与命令（可复现，main `de7699b` 上复跑）

```sh
pnpm install --frozen-lockfile
pnpm typecheck                                  # 全部 6 个包通过
pnpm test                                       # 570 passed, 3 skipped（明细见下）
pnpm --filter @bilimind/web spa                 # nuxt generate, apiBase=/api
pnpm --filter @bilimind/web build               # dist/main.cjs 4769 KB
node apps/web/test/smoke.mjs                    # 13/13 PASS
node apps/web/test/e2e-m1.mjs                   # 29/29 PASS（本 PR 新增的浏览器 E2E）
```

`pnpm test` 通过明细：core 55（4 文件）· player 73（3）· engine 207 passed / 3 skipped（17）· cli 12（3）· companion 192（5）· web 31（3，含本 PR 新增的 `restore-logs.test.ts` 2 条 B-1 回归用例）。

手工/脚本化验证（不依赖真实付费 key，也不发外部请求）：

- 真实 host 进程 + 构建后 SPA 由 Playwright 驱动（桌面 1440×900、平板 768×1024、手机 390×844、登录页 320×700），共 12 张截图（`docs/qa/m1-evidence/`）。
- **AI / Spending / 日志 harness**（仓库外一次性脚本）：启动 `dist/main.cjs` 并重定向 `api.deepseek.com`、`openrouter.ai` 到仓库自带的本地 OpenAI 兼容 fake provider（`apps/companion/test/fake-provider.ts`，与 `smoke.mjs` 同法），记录所有被请求的 host；main 上复跑 **23/23** 通过。
- **B-1 复验 harness**（仓库外一次性脚本）：main 构建的 `dist/main.cjs` + 真实 `deploy/scripts/{backup,restore}.sh`（Git Bash）；**17/17** 通过（§4）。
- 备份/恢复脚本在 Git Bash 下直接对测试数据目录执行（见 §4）。
- **未执行**：Docker compose build/up、Caddy HTTPS、升级/回滚（本机 Docker daemon 两轮均不可用）；真实第三方 provider 调用（环境无 Operator key，且不产生费用）。

## 2. 26 条 M1 AC 判定矩阵

约定：证据中的测试名指 `apps/web/test/host.test.ts` / `unit.test.ts` 的用例；截图位于 `docs/qa/m1-evidence/`。

| AC | 优先级 | 判定 | 证据 | 备注 |
|---|---|---|---|---|
| AC-UI-01 | P0 | 通过 | `apps/companion/exported/` 未被 M1 改动（首轮 `git diff main...集成分支 -- apps/companion/exported` = **0 行**）；`nuxt generate` 编译全部页面；浏览器实测 25 条路由均渲染（`/app`、`/app/courses`、`/app/courses/:id`、`/app/notes`、`/app/notes/:id`、`/app/tasks`、`/app/calendar`、`/app/chat`、`/app/practice`、`/app/check`、`/app/settings`（4 节）、`/login`、`/app/b/new`、`/app/b/:id`、`/app/p/:id`、`/app/p/new`、`/app/ask`→`/app/chat`、`/app/new`→`/app/chat`、`/app/start`→`/app/chat`、`/app/connect`→`/app/settings`、`/app/d/:id`、`/app/chat/:id`、`/nope`→错误页），0 个 pageerror | `/app/openrouter`、`/app/notion`、`/app/class`、`/app/messages` 落到 SPA 错误页（exported 无对应 page 组件，见 O-3，属 M4/M5 范围，非 M1 回归） |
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
| AC-SU-12 | P0 | **unknown** | 重启：已通过（session + 数据保留，见 AC-SU-02；B-1 复验中 main 重启后 session/数据/日志均保留）。版本升级：**未独立复跑** | 本机 Docker daemon 两轮均不可用（2026-12-23 复查）；PR #10 drill 记录（`docs/runbooks/drills/2026-12-23-m1-deploy-drill.md`）载 1.1.0→1.1.1 升级 + 回滚成功，属作者自验；获取方式见 §6 U-2 |
| AC-SU-13 | P0 | 通过 | `LICENSE` 为 AGPL-3.0 全文；根 / `apps/web` / `apps/companion` 的 `package.json` 均 `AGPL-3.0-only`；登录页与 About 明示 unofficial 与非官方；`Dockerfile` 运行时镜像复制 LICENSE 与 README | 自托管 README/部署文档由 DEV-43（in_progress）补齐（O-6） |
| AC-SU-14 | P0 | **unknown** | 桌面 Chrome 1440：登录、主要流程、退出、401 门全通过；手机视口 390×844：登录 → Today → 设置/Local logs → 退出 通过（e2e-m1、截图 07/09）；未授权者 API 全 401 | **真机浏览器 + 配置的 HTTPS 地址未验证**（Docker/Caddy 仍不可用）；获取方式见 §6 U-1 |
| AC-MET-01 | P0 | 通过 | Settings → Local logs 列出 Sign-in（含 Failed 徽标）/ Server started / 备份 / 恢复（截图 02/09）；Export logs 触发下载 `bilimind-logs-2026-12-23.jsonl` 并提示「Log file downloaded.」（e2e-m1）；`GET /api/logs` 汇总 AI calls/blocked/cost（harness：calls=3、blocked=1、cost_usd=0.02001）；日志与导出都不含 key、密码、token、消息正文（host.test + harness + e2e-m1）；仅本地文件，无上传；**B-1 修复后**（main `de7699b`）restore 保留 `backup:full:ok` 与备份后事件（§4，回归用例 `restore-logs.test.ts`） | B-1 已修复并复验通过（§5） |
| AC-HOME-01 | P0 | 通过 | 有数据（种子样例）：问候、Ask 框、10 个快捷制作入口、Get set up 3 项、Look around（样例课程/页面/白板）、Today 任务列表、周计划（截图 04/06/07/08）；空态（Remove samples 后）：Your first course + Get set up +「Nothing planned yet.」+ Add a task（截图 12） | 卡片随真实数据出现（Grades/Classes 无数据时不显示） |
| AC-HOME-05 | P0 | 通过 | 全新实例 Today 显示「Get set up 0 of 3 done」：Ask（聚焦 Ask 框）、Make a course（`/app/chat?intent=course`）、Add notes（`/app/notes`）；Look around 样例课程可点开 `/app/courses/:id`；Remove samples 可达空态（截图 04/12） | — |
| AC-SET-03 | P0 | 通过 | Settings → AI key：OpenRouter/DeepSeek 列表、当前「In use」、仅末四位（`ends in dddd` / `ends in oooo`）、「Use this key」切换、无完整明文（截图 10）；API `POST /api/credentials` 201 只回 `last_four`；harness 切换 deepseek↔openrouter 后请求分别携带对应 key；无效 key 400/401 与错误事件见 host.test「logs AI calls, failures…」 | 无 master key 时 `keys.json` 0600 明文，页面顶部有明确提示（截图 10）；设 `BILIMIND_MASTER_KEY` 时 AES-256-GCM 封存（host.test「seals keys with AES-256-GCM…」） |
| AC-SET-04 | P0 | 通过 | Settings → Spending：今日 `$0.02 / $2.00` 日上限、Limits 两个输入 + Save limits、Lately 3 条真实调用（截图 11）；harness：`config/ledger.jsonl` 逐笔入账，PUT caps 生效，超限 ask 被阻断并给出可读消息，**未发出 provider 请求** | 阻断验证以注入一条 $0.02 账本条目达到阈值（fake provider 单次成本 ≈$0.000007，上限下限 $0.01；同 `host.test.ts:306-308` 方法）；无真实计费 |
| AC-AI-17 | P0 | 通过 | 同 AC-SET-04：3 次调用入账（0.000007 / 0.000003 / 注入 0.02），超限 `blocked`；log summary `calls=3 blocked=1 cost_usd=0.02001`；阻断消息：「Today's model spend is $0.0200; the next call (~$0.0068) would cross the $0.0100 daily cap. You can change the limit in Settings, under Spending.」 | 同上，无真实付费调用 |
| AC-AI-19 | P0 | 通过 | harness：DeepSeek 与 OpenRouter preset 分别配置、切换后 ask 经 SSE 成功返回；请求分别到 `api.deepseek.com` / `openrouter.ai` 且带各自 key；egress guard 阻止 `bilimind.com/*`；`BILIMIND_FREE=0`；0 官方账号/额度/服务调用 | 未用真实 Operator key 实网调用（无 key、不产生费用）；获取方式见 §6 U-3 |
| AC-DATA-09 | P0 | 通过 | 退出后 cookie 清空、旧 token 401、后退与直达均回 `/login`（e2e-m1）；重新登录后数据完整（Review done 状态保留） | — |

**计数**：通过 24 · 失败 0 · unknown 2（AC-SU-12、AC-SU-14）。

## 3. 横切项核对（任务书 §2）

| 横切项 | 结果 | 证据 |
|---|---|---|
| 桌面 / 平板 / 手机三端视口 | 通过 | 1440×900、768×1024、390×844 无横向溢出；≤768 底部导航；截图 04/07/08；e2e-m1 |
| 未登录 `/api/*` 401 与页面跳转 | 通过 | 7 条受保护 API 401（e2e-m1）；`/app/*` → `/login?next=…` |
| 登录 / 退出 / 会话过期 / 深链接 | 通过 | 登录、错密码、退出、深链接回跳实测；会话过期与重启恢复见 host.test；过期后回目标由「未登录深链接 → 登录 → 回原页」覆盖 |
| 刷新、重启、一次版本升级后数据保持 | 部分 | 刷新 ✓、重启 ✓（session + 数据，main `de7699b` 复验）；**升级未独立复跑**（U-2） |
| 两台设备并发读写一致 | 部分 | 两设备写→读一致 ✓（e2e-m1）；真正并发写冲突矩阵属 AC-DATA-03（M3） |
| 抓包 0 bilimind.com / 官方 API、0 非必要遥测、AI 只发往自配 provider | 通过 | 浏览器 0 外部请求 + CSP `connect-src 'self'`；harness hosts log 仅 provider 主机；源码无遥测库；egress guard 用例 |
| Spending 真实账本与上限阻断 | 通过 | 账本条目、Spending UI、上限保存、超限阻断（本地 fake provider） |
| 本地验收/用量日志查看/导出 | 通过 | Settings → Local logs、Export logs 下载、`/api/logs` 汇总；不含密钥/正文 |
| 自托管标识与 AGPL 许可 | 通过 | 登录页页脚、About this instance、LICENSE、package.json、镜像内 LICENSE |

## 4. 备份 / 恢复 / 重启实测（main `de7699b`，Git Bash，测试数据目录）

**B-1 复验（修复后，`restore.sh` 含 `c543329`；17/17 检查通过）**：

1. 全新数据目录启动 main 构建的 `dist/main.cjs`（1.1.0）→ 登录（`auth:login:ok`）；caps 默认 `1/2`。
2. `sh deploy/scripts/backup.sh --data-dir <qa>` → `backup ok (secrets_included=0, integrity=ok)`；归档含 `companion.db`、`files/`、`config/`、`logs/`、`manifest.json`，**不含** `auth.json`、`keys.json`、`master.key`；备份后 live 日志立即出现 `backup:full:ok`。
3. 备份后变更与事件：`node dist/main.cjs --log-event test post-backup ok`（`test:post-backup:ok`）、第二次登录（`auth:login:ok`）、`PUT /api/companion/spending/caps` 改为 `0.5/0.5`（`config:spending.caps:ok`）。live 日志 sequence：`server:start:ok | auth:login:ok | backup:full:ok | test:post-backup:ok | auth:login:ok | config:spending.caps:ok`。
4. 停服务 → `sh deploy/scripts/restore.sh <archive> --data-dir <qa>` → `checksum ok`、`backup verified: integrity ok`、`restore ok; previous data kept in .../backups/pre-restore-<stamp>`、安装后再检 `integrity ok`。**live 日志 = 上述序列 + `restore:full:ok`**（未回滚）；`pre-restore-<stamp>/logs/acceptance.jsonl` 含 pre-restore 事件副本、不含 `restore:full:ok`。
5. 重启 host → 备份前的 session 仍有效（`GET /api/companion/spending` 200），备份后的第二次登录 session 已随库回滚（其 token 401）；caps 回到备份点 `1/2`（业务数据正确回滚）；`GET /api/logs` 时间顺序：`server:start:ok | auth:login:ok | backup:full:ok | test:post-backup:ok | auth:login:ok | config:spending.caps:ok | restore:full:ok | server:start:ok`；`/api/logs/export?format=jsonl`（8 条）包含 `backup:full:ok`、`test:post-backup:ok`、`restore:full:ok`。
6. **新环境恢复**（空数据目录）：`restore.sh <archive> --data-dir <fresh>` → `restore ok`；新目录 live 日志 `server:start:ok | auth:login:ok | restore:full:ok`——只带回归档内日志 + 恢复事件，不含备份后事件（`backup:full:ok`、`test:post-backup:ok`、`config:spending.caps:ok`）；`companion.db` 已安装且 `rows` 计数 1。

**回归用例已落 PR #12**：`apps/web/test/restore-logs.test.ts`（vitest，2 条）：
- 同环境恢复：断言 live 日志顺序 `… backup:full:ok → test:post-backup:ok → restore:full:ok`、pre-restore 日志副本、业务表回滚；
- 新环境恢复：断言日志等于归档日志 + `restore:full:ok`，不含备份后事件。
- 守卫有效性已验证：对修复前 `restore.sh`（`66aefbb` 版本）运行该用例 → 同环境 1 条失败；对修复后（`de7699b`）→ 2/2 通过。脚本在缺少 POSIX shell / `tar` / `sha256sum` 的环境自动跳过（如无 coreutils 的 macOS）。

**首轮记录（修复前，`66aefbb` 集成分支）**：backup → 变更 → restore → 重启后 `GET /api/logs` 共 9 条，含 `restore:full:ok` 但不含 `backup:full:ok`（旧日志被移到 `backups/pre-restore-<stamp>/logs/`）——即 B-1 的原始复现。

未执行：`rollback.sh`、`verify.sh`（需 Docker / Caddy HTTPS）——属 U-2。

## 5. 缺陷与观察

### B-1（P3，owner：@merge / DEV-42）— restore 后 live 验收日志丢失备份点之后的事件（含 `backup:full:ok`）—— **已修复并复验通过**

- **状态**：修复 commit `c543329`（`fix(deploy): keep the live acceptance log across a restore (DEV-42)`），随 PR #10 合入 main `de7699b`。`restore.sh` 同环境恢复不再回滚 `logs/`：`logs/acceptance.jsonl` 原位保留（副本进入 `pre-restore-<UTC>/logs`）；仅当数据根没有现有日志（新环境）才安装归档内 `logs/`。runbook §恢复 已同步说明。
- **复验（main `de7699b`，2026-12-23 第二轮）**：§4 全部 17 项检查通过——live 日志保留 `backup:full:ok` → 备份后事件 → `restore:full:ok`；重启后 `/api/logs` 与导出均可查；业务数据与备份后 session 正确回滚；新环境恢复只带回归档日志。回归守卫：`apps/web/test/restore-logs.test.ts`（对修复前 `restore.sh` 失败、修复后通过）。
- **原始复现（首轮，修复前 `66aefbb`）**：
  - 环境：集成分支构建 `dist/main.cjs` 1.1.0；Git Bash；Windows 11。
  - 步骤：① 对运行中的数据目录执行 `deploy/scripts/backup.sh --data-dir <qa>`（脚本在打包完成后再写 `backup:full:ok`，`backup.sh:68-79`）；② 之后继续操作实例（新增登录等事件）；③ 停服务，执行 `deploy/scripts/restore.sh <archive> --data-dir <qa>`，重启 host，打开 Settings → Local logs 或 `GET /api/logs`。
  - 期望：恢复后实例内日志仍能查到这次备份的结果（`backup:full:ok`）及恢复结果。
  - 实际：`GET /api/logs` 共 9 条，含 `restore:full:ok`，但**没有** `backup:full:ok`；旧日志被移到 `backups/pre-restore-<stamp>/logs/acceptance.jsonl`（其中确有 `backup:full:ok`）。原因：`restore.sh` 把 `logs/` 随备份载荷整体回滚，备份事件在归档生成之后写入，故永远不在归档内。
  - 影响：AC-MET-01 仍可通过（恢复事件可查），但"备份结果可查看"在恢复一次之后失真。

### 观察项（不阻塞 M1，均非 M1 PR 引入）

- **O-1** Spending 的调用时间用 `toLocaleString(undefined, …)`（`apps/companion/overlay/app/components/companion/settings/Spending.vue:46`），在英文界面 + 中文系统 locale 的浏览器显示「12月23日 20:06」，与 Local logs 的「23 Dec, 20:01」不一致；该文件来自上游 main（commit `6204d92`），M1 三个 PR 未改。影响 AC-UI-05 的日期格式一致性（轻微）。
- **O-2** Today 页的 `<title>` 与手机顶栏使用 `today.page.title`，上游 `exported/i18n/locales/en/today.json` 的值为「Check yourself」；上游既有，未改。
- **O-3** 壳层路由 `/app/openrouter`、`/app/notion`、`/app/class`、`/app/messages` 在 `exported/app/pages/` 无组件，访问渲染 SPA 错误页；属托管独有页面，由 M4/M5（AC-SRC-07、AC-SU-09、AC-SET-08）覆盖。
- **O-4（已定位，非代码问题）** 首轮看到 PR #4（docs-only）、#8、#9、#10 的 `test (macos-latest)` 约 15 min 后失败；@merge 核实为 GitHub 托管 macOS arm64 runner 容量不足、作业未被领取（`conclusion: cancelled`、`runner_id: 0`、`steps: []`，annotation「The job was not acquired by Runner of type hosted…」），并非代码或 flake FAIL。macOS 非 required check（required 仅 `PR title lint`、`ubuntu`、`windows`）。处置：PR #13 将 macOS 移出 `ci.yml` 的 PR 矩阵，改为独立 `ci-macos.yml`（push main + 每周 + 手动），已合入 main `b157b1e`。
- **O-5** PR #9 的 7 个 `selfhosted.json` 语种文件文案均为英文（PR 说明为设计选择）：切换 es 后官方界面西语，但 Settings 页签、Local logs、登录页自托管文案仍英文。
- **O-6** 根 `README.md` 仍为桌面版说明（`DEV-43` @quill 进行中，PR #11 已开）；PR #10 已带 `docs/runbooks/self-hosted-web.md`。

## 6. 合并状态（merge-gated）与 unknown 获取方式

**已合入 main**：`de7699b` 含 #6、#8、#9、#10（含 B-1 修复 `c543329`）；`b157b1e` 另含 #13（macOS CI 移出 PR path；仅 workflow 与 CONTRIBUTING，无产品代码）。**本轮已在 main 上复跑并更新本报告**。

**仍待合入 / 合并后才可确认**：

1. **AC 口径 PR #4（及 #5）未入 main**：本报告按 PR #4 分支口径判定 26 条 M1 AC；合入后确认 AC 编号/措辞与本报告一致。
2. **PR #12（本报告 + `e2e-m1` + `restore-logs` 回归用例）**：本轮更新 head 后需 @merge 重新核验 merge-readiness；`ci.yml` 未改，`e2e-m1` 接入 web smoke job 由 @merge 决定（main 已含 web host，可直接接）。
3. **PR #11（DEV-43 文档）**：自托管 README/部署指南/CHANGELOG。
4. 合并后回归：main 上 `pnpm test`（570 passed / 3 skipped）、`node apps/web/test/smoke.mjs`（13/13）、`node apps/web/test/e2e-m1.mjs`（29/29）已在 `de7699b` 验证；后续 PR 改动到 web host/deploy 脚本时需重跑。

**unknown 清单**：

| # | 项 | 关联 AC | 原因 | 获取方式 |
|---|---|---|---|---|
| U-1 | 真机浏览器 + 配置的 HTTPS 实例地址完成登录与主要流程 | AC-SU-14 | 本机 Docker daemon 两轮均不可用，无 Caddy HTTPS 入口 | 启动 Docker Desktop → `docker compose up -d --build`（按 runbook）→ 真机访问 `https://<domain>/login` 走登录/Today/设置/退出 |
| U-2 | 一次版本升级（及回滚）后数据、账号、AI 凭据保留 | AC-SU-12 | 同上；PR #10 仅作者自验 drill | Docker 可用后按 `docs/runbooks/self-hosted-web.md` 升级/回滚章节执行：备份 → 新 tag 构建 → 切换 → `verify.sh` → `rollback.sh --to-image` 验证 |
| U-3 | 真实 Operator 第三方 provider 实网调用与计费对账 | AC-AI-19 备注 | 环境无 Operator key；不产生费用 | Operator 在 Settings → AI key 录入真实 key，提问一次，比对 Spending 账本与 provider 账单 |
| U-4 | 与 bilimind.com 官方实站的截图对照 | AC-UI-02 备注（Q1） | 无官方账号 | 由 Operator 提供只读走查/录屏，或按 PRD Q1 维持以 `exported/` 为基准 |
| U-5 | 两台设备并发写同一对象 | AC-DATA-03（M3） | 超出 M1 切片 | 在 M3 验收时按 AC-DATA-03 执行 |

## 7. 证据索引

- **浏览器 E2E 用例（本 PR 落盘）**：`apps/web/test/e2e-m1.mjs`（29 项检查；`pnpm test:e2e:web`）。覆盖：未登录深链接与回跳、错误密码、Local logs 列表/导出/下载、Today 首启引导与样例、主题持久化、文件夹不可用解释与焦点回归、About this instance、语言切换持久化、双设备一致、手机视口、退出后后退/直达拦截、旧 token 撤销、受保护 API 401、单用户 403、`/api/health` 公开、320px 登录页、0 外部请求。需 Chrome/Edge 或 Playwright Chromium；无浏览器时打印 SKIP 并退出 0。
- **既有测试**：`apps/web/test/smoke.mjs`（13/13，随 CI web smoke 运行）、`apps/web/test/host.test.ts`（17 条：主机门禁/SPA/AI/日志/egress）、`apps/web/test/unit.test.ts`（12 条：vault/密码/限流/egress）、`apps/companion` 192、引擎 207。web 包合计 31 条（含 `restore-logs` 2 条）。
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
- **B-1 回归用例（本 PR 落盘）**：`apps/web/test/restore-logs.test.ts`（2 条，vitest，随 `pnpm test` 运行；Linux/Windows-Git-Bash 执行，缺 `sh`/`tar`/`sha256sum` 时自动跳过）——对修复前 `restore.sh` 失败、对 main 修复后通过。
- **AI 验收 harness 输出（摘要，仓库外一次性脚本；不自带进 repo；main `de7699b` 复跑 23/23）**：
  - hosts log 仅 `api.deepseek.com`、`openrouter.ai`（零 `bilimind.com`、零 `OTHER`）；
  - `logs/acceptance.jsonl` 事件序列：`server:start:ok` → `auth:login:ok` → `config:credential.add:ok`（deepseek）→ `ai:companion_ask:ok`（deepseek, 0.000007）→ `config:spending.caps:ok` → `ai:companion_ask:blocked`（cap 消息）→ `config:spending.caps:ok` → `config:credential.add:ok`（openrouter）→ `config:credential.activate:ok`（deepseek、openrouter）→ `ai:companion_ask:ok`（openrouter, 0.000003）；
  - `keys.json` 仅含 `sealed`/`last_four`/`encrypted:false`（无 master key 时 0600 明文）；API 与日志/导出均不含完整 key。
