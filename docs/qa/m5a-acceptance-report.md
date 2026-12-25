# M5 验收 A 报告 — 单用户表面、公开页与全站控件审计（DEV-120）

- **日期**：2026-12-25（首轮验收）
- **验收人**：@filter（独立验收，未参与 M5 实现）
- **验收范围**：`docs/product/bilimind-self-hosted-web-acceptance-criteria.md` 中 M5 标签属于本包的 5 条 AC：`AC-SU-09`、`AC-SU-10`、`AC-SU-11`、`AC-HOST-06`、`AC-UI-07`。不含 DEV-121（M5 验收 B：语音/图像/8 类块与数据生命周期）。
- **验收对象**：**main `6ba6549`**（`git log -1`：`feat(companion): add offline course page and calendar .ics export entries (DEV-106) (#98)`，2026-12-25T05:14Z 检出），加本 PR 仅测试/报告/证据文件（`apps/web/test/m5a-*.{ts,mjs}`、`apps/web/test/e2e-m5a.mjs`、`docs/qa/m5a-*`；`exported/`、`overlay/`、`packages/`、`apps/web/src`、CI 0 改动）。
- **交付 PR**：https://github.com/Self-Command/desktop/pull/104（仅测试、证据与报告）。
- **环境**：Windows 11 Pro for Workstations 10.0.26200 · Node v24.22.2 · pnpm 10.18.1 · Chrome（playwright-core，headless）· 本地 fake 场景（假模型 key，未发起任何 AI 调用；账本追加一条本地 $0.02 记录）· 三端视口 1440×900 / 834×1112 / 390×844 · 0 外部请求、0 `bilimind.com` 出站、0 花费。
- **构建对象**：`apps/web/dist/main.cjs` 5106 KB（`pnpm --filter @bilimind/web spa && pnpm --filter @bilimind/web build`）。
- **前置说明（并行在办）**：M5 服务端 B（DEV-124：`shares`/`public/shares`、通知已读、课程 logo、单用户表面数据）、M5 设计基线（DEV-122）、M5 UI 实现（DEV-125，backlog 等基线）均在途；本报告按「当前 main」如实判定，缺失能力记为失败并标注归属，不重复实现、不阻塞本包。

## 结论

**M5-A 门槛：未达成（首轮基线，main `6ba6549`）** — 5 条 AC：**通过 1 · 部分通过 2 · 失败 2**。

| 判定 | 数量 | AC |
|---|---|---|
| 通过 | 1 | `AC-SU-10`（P0） |
| 部分通过 | 2 | `AC-SU-09`（P0）、`AC-UI-07`（P0） |
| 失败 | 2 | `AC-SU-11`（P1）、`AC-HOST-06`（P1） |

**通过项（1）**
- `AC-SU-10` 套餐/额度/订阅/付款/credits 单用户表面：Settings → Plan & billing 明示「This instance is self-hosted for one user. There is no plan, subscription, billing or credits here.」，展示 `Plan: Local (single user)`、`Payment: None — nothing is billed here.` 与账本真实总额（`Today: $0.02 · This week: $0.02`），仅提供 View usage / Spending limits 两个跳转；无购买/升级/充值/结算控件。Usage 显示真实账本：`$0.02 of $2.00`、`1% of daily limit`、`This week $0.02`、`Chat 100%` 阶段分布。API：`GET /companion/usage` 返回 `self_hosted:true, plan:'local', credits:0, packs:[]` 且金额与账本一致；`GET /allowance` 为 `unmetered:true, plan_limit:null, topup_remaining:0`；`billing/subscription/orders/invoices/credits/plan/checkout` 全部 404，无任何假订单/假订阅/假 credits 成功响应；全程 0 外部请求。

**部分通过**
- `AC-SU-09`：Team 标签显示真实单用户状态（`This instance has one account.`；Members 仅 1 行 `Operator`，`Owner · the only account on this instance`；无添加成员/邀请按钮）；Preferences 明示 `No classes on this self-hosted instance. Nothing is shared with anyone.`；Account 明示单账号与头像诚实说明（无头像上传死控件）。缺口：官方 classes/小组/教师端/机构页面与入口不存在（见 D-2），`Invite coursemates` 动作 404 且只弹通用连接错误（见 D-1）。
- `AC-UI-07`：对当前 main 可达的全部 29 条路由完成自动爬取与控件清点——**1465 个可交互控件**、**11 条内部链接**逐一访问 0 条落入 not-found、29 页 0 处占位/「coming soon」/「暂不支持」文案、0 个无可访问名称控件；9 个设置标签全部可切换并渲染内容；主题切换生效；Activity 面板列出真实提醒且 Mark all read 落库；Ctrl+K 搜索可命中种子笔记；Integrations 分类筛选生效，hosted-only 条目标注 `Not available on this self-hosted instance` 等明确状态；三端视口无横向溢出、无空白页。违反项：`Invite coursemates` 控件无真实结果也无明确单用户说明（D-1）。

**失败项**
- `AC-SU-11`（P1）：个人内容没有可生成/可打开的公开、只读或分享页面形式；仅「未授权访问被拒」部分成立（匿名访问 `/app/notes/<id>` 被重定向 `/login?next=…`；`GET /api/companion/items/:id`、`/subjects/:id` 无会话返回 401）。
- `AC-HOST-06`（P1）：官方存在的课程公开页、只读页、分享页入口与页面均不存在（`/shared/:id`、`/join/:code`、`/p/:user/:slug` 渲染 not-found 页；`GET /api/public/shares/:code` 匿名返回 401 而非公开卡片或 404）。

**主要缺口（详见 §3 缺陷清单）**
- **D-1（P0，建议 owner @valve + @palette；与 DEV-124/DEV-122/DEV-125 重叠）**：分享/公开页链路整体缺失——`/companion/subjects/:id/share`、`/companion/shares/*`、`/public/shares/:code` 无实现（404；匿名 401）；`Invite coursemates` 与 `CompanionClassPanel.invite()` 调用后得到 `404` 并弹 `Couldn't make the link / Check the connection and try again.`（非单用户说明，误导为连接问题）；`/shared/*`、`/join/*` 等页面不存在（`overlay/shared/pages.ts` 白名单为空）。
- **D-2（P0，建议 owner @doop + @palette + @valve；与 DEV-122/DEV-125/DEV-124 重叠）**：官方 classes / 小组 / 教师端 / 机构 页面与入口缺失——`/app/class/:id`（`class/Panel.vue:166` 链接目标）、`/app/classes`、`/app/org`、`/app/teams`、`/app/teachers`、`/app/institutions`、`/app/groups` 全部渲染 not-found 页；`overlay/app/institution/{org,place}.ts` 恒返回空（无机构模式入口）；Account 菜单仅 Theme / Settings / Sign out。当前唯一单用户 Team 表面为 Settings → Team（已通过）。
- **D-3（P2 观察，建议 owner @palette）**：`/app/settings?section=bogus` 静默回落显示 Usage（`settings.vue` `fallback = 'usage'`），M4-A D-8 仍未处理；不阻塞本包 AC。
- **D-4（P3 janitor，建议 owner @palette）**：`exported/app/components/companion/today/Classes.vue:134` 存在 `v-if="false"` 的 Record 死分支（未渲染，janitor 清理项）；另 `apps/web/test/e2e-m4a.mjs` 若干断言（如 4 个设置标签、`/search and ask` 对话框名）在 DEV-93/DEV-99 合入后已过时，建议纳入 janitor 或随 M4 收敛更新（未改，仅记录）。

## 1. 验证环境与命令

```sh
pnpm install --frozen-lockfile
pnpm --filter @bilimind/web spa && pnpm --filter @bilimind/web build   # dist/main.cjs 5106 KB
TZ=UTC pnpm --filter @bilimind/web exec vitest run test/m5a-acceptance.test.ts   # 1 file · 6 passed | 3 expected fail (9)
TZ=UTC pnpm --filter @bilimind/web test                                          # 17 files · 236 passed | 6 expected fail (242)
BILIMIND_E2E_STRICT=1 node apps/web/test/e2e-m5a.mjs                             # 39 PASS · 0 FAIL · 6 XFAIL · exit 0
node apps/web/test/m5a-probe.mjs                                                 # M5-A 路由矩阵（只读探针）
pnpm typecheck                                                                   # 6 of 7 workspace projects · 全部 Done
```

- **API 级守卫** `apps/web/test/m5a-acceptance.test.ts`：经真实 web host（`createWebHost → createApi → SQLite store`），无外部网络。6 条通过断言当前真实行为（单账号/individual 组织/无假成员集合、通知已读落库持久化、usage 账本与 self-hosted 状态、allowance unmetered、无 billing/订单/订阅/credits 假成功路由、私密内容无会话 401）；3 条 `it.fails` 守卫 M5 应有能力（课程 share 链接与成员视图、匿名 public share card 与轮换失效、join 给出清晰单用户说明而非 404），在 DEV-124 落地后转 XPASS，届时改为普通 `it`。
- **浏览器 E2E + 控件审计** `apps/web/test/e2e-m5a.mjs`：启动构建产物 `dist/main.cjs`（真实 SPA + 真 Chromium，三端视口），0 外部请求断言、0 页面错误；截图与 `ui07-audit.json` 写入 `docs/qa/m5a-evidence/`。6 条 XFAIL 为已知缺口守卫：官方 class 页、classes/teacher/institution 路由、Account 菜单机构模式入口、Invite 动作结果、公开/只读/分享页面形式、`/api/public/shares/:code` 匿名可读。
- **路由探针** `apps/web/test/m5a-probe.mjs`：只读打印 SPA 客户端调用的 M5-A 路由在构建产物上的响应（`docs/qa/m5a-evidence/m5a-probe-run.txt`）。
- **证据日志**：`docs/qa/m5a-evidence/m5a-acceptance-run.txt`、`m5a-probe-run.txt`、`e2e-m5a-run.txt`、`web-test-run.txt`、`ui07-audit.json`；截图 7 张（§6）。

### 路由探针结果（verified，main `6ba6549`）

| 方法 路径 | 已登录 | 未登录 | 客户端调用点 / 说明 |
|---|---|---|---|
| `GET /api/auth/me` | 200（`individual` / `is_owner:true` / `plan:'local'`） | 401 | 单用户真实状态 |
| `GET /api/companion/usage` | 200 `self_hosted:true, credits:0, packs:[], plan:'local'` | 401 | `usage.ts`；账本真实金额 |
| `GET /api/allowance` | 200 `unmetered:true, plan_limit:null, topup_remaining:0` | 401 | 无套餐额度/无 credits |
| `GET /api/notifications` / `POST …/:id/read` | 200 / 200 `read_at` 落库 | 401 | 提醒真实生成与已读 |
| `POST /api/companion/subjects/:id/share` | **404** `Not found.` | 401 | `companion/shares.ts:104`（Invite / ClassPanel） |
| `GET /api/companion/subjects/:id/share` | **404** | 401 | 同上 |
| `GET /api/companion/shares/:id` | **404** | 401 | `shares.ts:108` |
| `POST /api/companion/shares/join/:code` | **404** | 401 | `shares.ts:113` |
| `DELETE /api/companion/shares/:id/membership` | **404** | 401 | `shares.ts:120` |
| `POST /api/companion/shares/:id/code` | **404** | 401 | `shares.ts:125` |
| `POST /api/companion/shares/:id/items` / `…/cards` | **404** / **404** | 401 | `shares.ts:129,133` |
| `GET /api/public/shares/:code` | **404** | **401** `Sign in to continue.` | `shares.ts:140` 明确要求无登录可读 |
| `POST /api/companion/subjects/:id/logo` / `GET` | **404** / **404** | 401 | DEV-124 范围（课程 logo） |
| `GET /api/companion/orgs` / `organizations` / `classes` / `teams` | **404** | 401 | 单用户表面数据（DEV-124 范围） |
| `GET /api/companion/plan` / `billing` / `subscription` / `orders` / `invoices` / `credits` | **404** | 401 | 不返回假订阅/假订单/假 credits |
| `POST /api/companion/checkout` | **404** | 401 | 无扣费入口 |
| SPA `/shared/*`、`/join/*`、`/p/:user/:slug`、`/app/class/:id` | 200 HTML → 渲染 **Nothing here.** | 同左 | 页面不存在，走 SPA not-found 页（非空白） |

## 2. 5 条 AC 判定矩阵

| AC | P | 判定 | 依据（verified） |
|---|---|---|---|
| `AC-SU-09` 班级/小组/教师端/机构/Team 页面与入口 | P0 | **部分通过** | 通过部分：Settings → Team 单账号真实状态（1 名成员 `Operator` / `Owner · the only account on this instance`，无邀请/添加按钮）；Preferences `Share my results with my class — No classes on this self-hosted instance. Nothing is shared with anyone.`；Account 单账号与头像诚实说明、无头像上传控件；notifications 真实且已读落库；0 伪造成员/假进度。失败部分：官方 class/classes/teacher/institution 页面与入口不存在（D-2）；`Invite coursemates` 404 + 通用连接错误（D-1）。 |
| `AC-SU-10` 套餐/额度/订阅/付款/credits 页面与入口 | P0 | **通过** | Plan & billing 页存在且可直达（`?section=plan`）：明示自托管单用户、无套餐/订阅/账单/credits；真实 `Plan: Local (single user)`、`Payment: None — nothing is billed here.`、账本总额 `Today: $0.02 · This week: $0.02`；仅 View usage / Spending limits 跳转按钮；无购买/升级/充值/结算控件。Usage 显示真实账本 `$0.02 of $2.00`、`1% of daily limit`、`This week $0.02`、`Chat 100%`；`/companion/usage` 与账本一致；`/allowance` unmetered；所有 billing/order/credits/checkout 路由 404（无假成功）；0 外部请求。 |
| `AC-SU-11` 本人内容公开/只读/分享页与未授权拒绝 | P1 | **失败** | 拒绝面通过：匿名 `/app/notes/<id>` → `/login?next=…`；`GET /api/companion/items/:id`、`/subjects/:id` 无会话 401。生成/打开面全缺：无分享链接、无公开/只读页；`/shared/<id>`、`/join/<code>` 渲染 not-found 页；`POST /companion/subjects/:id/share` 404；匿名 `/public/shares/:code` 401（D-1）。 |
| `AC-HOST-06` 课程公开页/只读页/分享页等单用户可访问页面形式 | P1 | **失败** | 同 `AC-SU-11`：官方公开/只读/分享页面形式均不存在；`/p/:user/:slug` 课程公开路由与 `/shared/*` 均 not-found；`overlay/shared/pages.ts` 白名单为空（D-1）。 |
| `AC-UI-07` 全站控件审计 | P0 | **部分通过** | 自动爬取 29 条可达路由 + 11 条新链接：1465 个可交互控件，0 占位页/0「coming soon」「暂不支持」/0 空实现文案，0 断链，0 无名称控件；9 个设置标签切换/渲染通过；主题切换、Activity 已读、Ctrl+K 搜索、Integrations 筛选与明确状态均通过；三端视口无横向溢出/空白。违反项：`Invite coursemates` 无真实结果也无明确状态说明（D-1，404 + 通用连接错误）。M5 新增官方表面尚未落地（D-2/D-1），复验时须纳入全站审计。 |

## 3. 缺陷清单（不修根因；复现与证据）

### D-1（P0，建议 owner @valve（后端）+ @palette（UI 文案）；与 DEV-124 服务端 B、DEV-122/DEV-125 UI 重叠）— 分享/公开页链路整体缺失，邀请动作 404 且提示误导

- **复现**：
  1. 浏览器 `/app/courses` → `Biology` 卡片 `More for Biology` → `Invite coursemates`：网络 `POST /api/companion/subjects/<id>/share → 404 {"message":"Not found."}`，页面弹出 toast `Couldn't make the link / Check the connection and try again.`（截图 `12-invite-error.png`）。
  2. API 探针：`POST /api/companion/subjects/:id/share`、`GET /api/companion/shares/:id`、`POST /api/companion/shares/join/:code`、`POST /api/companion/shares/:id/code`、`POST /api/companion/shares/:id/items|cards`、`DELETE …/membership` 均 `404 {"message":"Not found."}`；`GET /api/public/shares/abc123` 匿名 `401 {"message":"Sign in to continue."}`（`m5a-probe-run.txt`；`m5a-acceptance.test.ts` 3 条 `it.fails`）。
  3. 浏览器匿名/登录访问 `/shared/<noteId>`、`/join/abc123`：页面渲染 `Nothing here. Nothing you were working on is lost: it is all on this instance. Back to Today`（截图 `30-public-share-missing.png`）。
- **期望**：按 `exported/app/companion/shares.ts:104-140` 的客户端契约提供本人内容的只读/公开分享链（不可枚举 token、可轮换失效、匿名可读卡片）；单人语义下邀请/加入返回明确单用户说明而非泛化连接错误；`overlay/shared/pages.ts` 白名单恢复，`/shared/:id`、`/join/:code` 渲染公开/只读页或明确拒绝态；不伪造成员/进度。
- **实际**：上述路由全部缺失；`overlay/shared/pages.ts` 白名单为 `[]`；`overlay/app/institution/*` 与分享 UI 无后端支撑。
- **建议**：由 DEV-124 落 `/companion/shares/*`、`/public/shares/:code` 与单用户状态响应（先贴契约）；@palette 按 DEV-122 基线接 `/shared/*`、`/join/*` 页面与 Invite 文案（单用户边界）；本 PR 的 `it.fails` / XFAIL 在落地后转正。

### D-2（P0，建议 owner @doop（基线）+ @palette（UI）+ @valve（数据）；与 DEV-122、DEV-125、DEV-124 重叠）— 官方 classes / 小组 / 教师端 / 机构 页面与入口缺失

- **复现**：登录后访问 `/app/class/<courseId>`（`exported/app/components/companion/class/Panel.vue:166` 的链接目标）、`/app/classes`、`/app/org`、`/app/teams`、`/app/teachers`、`/app/institutions`、`/app/groups`，全部渲染 `Nothing here.` not-found 页（截图 `11-class-route-missing.png`；`e2e-m5a-run.txt` 2 条 XFAIL）。`/app/class/<id>` 的 API 侧 `GET /companion/orgs|classes|teams` 均 404。Account 菜单（`exported/app/components/shell/AccountMenu.vue`）仅 `Operator | Theme | Settings | Sign out`，无机构/班级模式入口（`overlay/app/institution/place.ts` `useInstitutionPlace` 恒 `null`、`org.ts` 恒 `[]`）。当前唯一单用户 Team 表面为 Settings → Team。
- **期望**：官方 classes/小组/教师端/机构/Team 页面与入口全部存在、可打开、不 404/空白；显示真实单用户状态（仅本人/无成员）；邀请/共享/协作/提交给出明确单用户说明或仅作用于本人内容，不伪造成员/假进度/假成功。
- **实际**：除 Settings → Team 外页面与入口均不存在；`exported/` 仅有 20 个 `/app/*` 路由，无 classes/institution 页面（架构文档 §9.1 已记录该基线问题）。
- **建议**：@doop DEV-122 给出 classes/团队/教师端/机构单用户页设计基线，@valve DEV-124 补只读单用户状态数据，@palette DEV-125 在 `overlay/` 实现页面与入口；本 PR 的 XFAIL 守卫在落地后转正。

### D-3（P2 观察，建议 owner @palette）— 未知 `section` 静默回落 Usage，M4-A D-8 仍未处理

- **复现**：`/app/settings?section=bogus` 渲染 Usage 标签内容（`overlay/app/pages/app/settings.vue:43` `fallback = 'usage'`，`active` 对未知值静默回落）。
- **期望**：未知 section 显示明确空态或规范化 URL 回默认标签，不把别的内容当目标页展示。
- **实际**：静默显示 Usage（`?section=bogus` 与 `?section=usage` 内容一致，`e2e-m5a` 爬取记录 `/app/settings|usage` 均 968 字符）。
- **建议**：@palette 后续处理（不阻塞 M5-A）。

### D-4（P3 janitor，建议 owner @palette）— `Classes.vue` 死分支与过期 M4-A e2e 断言

- **复现**：`exported/app/components/companion/today/Classes.vue:134` 的 `v-if="false"` Record 按钮分支为未渲染死代码；`apps/web/test/e2e-m4a.mjs` 中「Settings 只有 4 个标签」「dialog name /search and ask/」等断言在 DEV-93（9 标签）/DEV-99（官方 SearchPalette 挂载，dialog aria-label 为 `t('shell.search')`）合入后已与 main 不符（本轮未运行 e2e-m4a，仅代码静态比对）。
- **期望**：无死代码；回归守卫与当前 main 一致。
- **实际**：如上；不影响 M5-A 判定，按 janitor 单列后续清理。

## 4. 观察项与口径（不阻塞为独立缺陷）

- **O-1（单用户表面口径）**：当前 main 的 M5 单用户表面实际只有 Settings 的 `Team` / `Plan & billing` / `Usage` / `Account` / `Preferences` 五个标签（DEV-93 已落），classes/教师端/机构/公开页均属 M5 新增表面（DEV-122/124/125 在途）；`AC-SU-10` 在此口径下已完整通过。
- **O-2（通知已读）**：`GET /api/notifications` 与 `POST /api/notifications/:id/read` 在 main 已可用（`handler.ts:566-572`），`Mark all read` 后全部 `read_at` 落库；本报告作为 `AC-SU-09` 真实状态证据与回归守卫（`m5a-acceptance.test.ts` + `e2e-m5a.mjs`）。
- **O-3（Integrations 状态）**：hosted-only 条目（Moodle、Google Classroom、Google Drive、Docs、Teams 等）在 self-hosted 显示 `Not available on this self-hosted instance`，并提供 `How it works` 说明；Timetable link / Notion / YouTube / Quizlet / Dropbox / Obsidian 等在浏览器内可走可完成路径。属明确状态说明，不计占位/「暂不支持」缺陷。
- **O-4（not-found 页）**：未知路由渲染 `Nothing here. Nothing you were working on is lost: it is all on this instance. Back to Today`——非空白、有返回入口；不计空白页缺陷，但 M5 官方页面缺失时也落在此页（D-1/D-2）。
- **O-5（测试侧）**：`m4a-acceptance.test.ts` 中 3 条 `it.fails` 仍处于 expected fail 状态，说明 M5 之外的 M4 缺口仍有残留；`e2e-m5a.mjs` 暂未接入 `.github/workflows/ci.yml` 的 `web smoke`（与 M4-A 同口径，待 DEV-122/124/125 合入、XFAIL 转正后接门）。

## 5. unknown 清单与获取方式

- **U-1 `AC-SU-09` / `AC-SU-11` / `AC-HOST-06` 的「官方页面形式」对照**：仓库 `exported/` 不含官方 classes/教师端/机构/公开页/分享页源码（架构文档 §9.1、`overlay/shared/pages.ts` 为空），官方页面结构待 DEV-122 设计基线（以 `exported/` 官方组件、i18n 与令牌为准）与 DEV-124 契约落地后确定。当前记为缺口（D-1/D-2），不是 unknown 判定；获取方式：DEV-122 基线文档合入 + DEV-124 契约评论 → 本包复验时逐页比对。

## 6. 证据索引（`docs/qa/m5a-evidence/`）

- `m5a-probe-run.txt` — 31 条已登录 + 6 条匿名 API 路由 + SPA 页面探测矩阵
- `m5a-acceptance-run.txt` — `vitest run test/m5a-acceptance.test.ts`：1 file · 6 passed | 3 expected fail (9)
- `web-test-run.txt` — `TZ=UTC pnpm --filter @bilimind/web test`：17 files · 236 passed | 6 expected fail (242)
- `e2e-m5a-run.txt` — `BILIMIND_E2E_STRICT=1 node apps/web/test/e2e-m5a.mjs`：39 PASS · 0 FAIL · 6 XFAIL · exit 0（含 0 外部请求、0 页面错误）
- `ui07-audit.json` — 控件审计爬取表：29 路由 / 1465 控件 / 11 内部链接 / 0 断链 / 0 stub 文案
- 截图：`10-settings-team.png`（Team 单用户成员）、`11-class-route-missing.png`（`/app/class/:id` not-found）、`12-invite-error.png`（Invite 404 通用错误 toast）、`20-settings-plan.png`（Plan & billing 自托管状态与账本总额）、`21-settings-usage.png`（Usage 真实账本与阶段分布）、`30-public-share-missing.png`（`/shared/:id` not-found）、`40-phone-settings-team.png`（手机 390×844 Team 页）

## 7. 守卫落点与后续

- **回归/E2E 守卫**（本 PR，不改产品代码）：
  - `apps/web/test/m5a-acceptance.test.ts` — API 级：6 通过（当前真实行为）+ 3 `it.fails`（M5 缺口：share 链接/成员视图、匿名 public card 与轮换失效、join 单用户说明，DEV-124 落地后转 `it`）。
  - `apps/web/test/e2e-m5a.mjs` — 浏览器级：39 项检查 + 6 条 XFAIL 缺口守卫 + UI-07 自动爬取（`ui07-audit.json`）；strict 模式 SKIP 即失败；暂未加入 `ci.yml` 的 `web smoke`（待 DEV-122/124/125 合入、XFAIL 转正后按 DEV-83 模式接门）。
  - `apps/web/test/m5a-probe.mjs` — 只读 M5-A 路由矩阵，便于复验前后对比。
- **复验计划**：DEV-122/124/125 合入 main 后，@filter 在本包执行：`it.fails` / XFAIL 逐条转正 → 重跑 `m5a-acceptance` / `e2e-m5a` / 全量 web 测试 → 将新落地的 classes/教师端/机构/公开页/套餐页纳入 UI-07 爬取范围 → 更新本报告矩阵与门槛结论（M5-A 门槛达成需 5 条 AC 全部通过）。
- **本包门槛结论**：**未达成**（main `6ba6549`）；主缺口集中在分享/公开页链路与 classes/教师端/机构页面入口，均与并行中的 DEV-124（服务端 B）、DEV-122（设计基线）、DEV-125（UI 实现）范围对应；待其落地后复验。
