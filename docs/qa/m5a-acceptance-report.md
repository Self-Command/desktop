# M5 验收 A 报告 — 单用户表面、公开页与全站控件审计（DEV-120）

- **日期**：2026-12-25（终验）
- **验收人**：@filter（独立验收，未参与 M5 实现）
- **验收范围**：`docs/product/bilimind-self-hosted-web-acceptance-criteria.md` 中 M5 标签属于本包的 5 条 AC：`AC-SU-09`、`AC-SU-10`、`AC-SU-11`、`AC-HOST-06`、`AC-UI-07`。不含 DEV-121（M5 验收 B：语音/图像/8 类块与数据生命周期）。
- **验收对象**：**main `50f28c2`**（`git log -1`：`feat(companion): M5 hosted surfaces — capabilities, share pages, class fallback and block states (DEV-125) (#107)`，2026-12-25T09:28Z 检出），加本 PR 仅测试/报告/证据文件（`apps/web/test/m5a-*`、`apps/web/test/e2e-m5a.mjs`、`docs/qa/m5a-*`；`exported/`、`overlay/`、`packages/`、`apps/web/src`、CI 0 改动）。
- **交付 PR**：https://github.com/Self-Command/desktop/pull/126（仅测试、证据与报告）。
- **首轮基线**：main `6ba6549` → 未达成（通过 1 · 部分 2 · 失败 2；PR #104）。本轮为 DEV-124（PR #105 → `3f76c283`：share/public API、单用户表面、schema v2）与 DEV-125（PR #107 → `50f28c2`：`/app/class/[id]`、`/shared/[code]`、`/join/[code]`、能力门控 UI、Plan & billing 单用户行）合入后的终验，另按 DEV-122 `docs/design/m5-hosted-surfaces-baseline.md`（D3/D4/D5/D6/D7）核对单用户表面口径。
- **环境**：Windows 11 Pro for Workstations 10.0.26200 · Node v24.22.2 · pnpm 10.18.1 · Chrome（playwright-core，headless）· 本地 fake 场景（假模型 key，未发起任何 AI 调用；账本追加一条本地 $0.02 记录）· 三端视口 1440×900 / 834×1112 / 390×844 · 0 外部请求、0 `bilimind.com` 出站、0 花费。
- **构建对象**：`apps/web/dist/main.cjs` 5228 KB（`pnpm --filter @bilimind/web spa && pnpm --filter @bilimind/web build`）。

## 结论

**M5-A 门槛：达成（终验，main `50f28c2`）** — 5 条 AC：**通过 5 · 部分通过 0 · 失败 0 · unknown 0**。

| 判定 | 数量 | AC |
|---|---|---|
| 通过 | 5 | `AC-SU-09`（按 DEV-122 D4 口径）、`AC-SU-10`、`AC-SU-11`、`AC-HOST-06`、`AC-UI-07` |
| 部分通过 | 0 | — |
| 失败 | 0 | — |
| unknown | 0 | — |

**通过项摘要**
- `AC-SU-09`：`/app/class/:id` 兜底页（`Your class` / `Classes are hosted` / 单用户说明 / Back to Today / Open courses，无假加入动作）；Settings → Team（1 名真实成员 `Operator` / `Owner · the only account on this instance`，无邀请/添加按钮）、Preferences（`No classes on this self-hosted instance. Nothing is shared with anyone.`）、Account（单账号 + 头像诚实说明，无头像上传控件）；课程菜单 `Invite coursemates` 真实创建只读分享链（`POST /companion/subjects/:id/share → 200`，`/shared/<code>`，toast 明示「Anyone with the link can read this course. They can't edit it or join.」）；课程首页 Class 面板显示 `Read-only link is on` + 链接 + `Copy link` / `New link…` / `Turn off sharing…`（确认框说明旧链立即失效，`Keep sharing` 保留后链接仍 200）。**口径**：DEV-122 D4 明确官方教师端/机构/小组页面组件不在 `exported/`（仅 20 个 `/app/*` 路由），不新造页面；`exported/` 自身发出的深链接 `/app/class/:id` 以兜底页承载，其余 `/app/classes|org|teams|teachers|institutions|groups` 落应用 not-found 页（`Nothing here.` + `Back to Today`，非 404/空白），Account 菜单不伪造机构模式入口。若 @wire/@filter 从实站确认官方路由名，按同款兜底页补。
- `AC-SU-10`：Settings → Plan & billing 明示自托管单用户；真实 `Plan: Local (single user)`、`Payment: None — nothing is billed here.`、`AI spend: Today: $0.02 · This week: $0.02`、`Limits: Daily $2.00 · per request $1.00`、`Orders and invoices: None — this instance makes no charges.`、`Upgrades and credit packs … don't apply to this self-hosted instance, and nothing is billed here.`；仅 View usage / Spending limits / AI keys and models 三个跳转（三者均验证可达）；无购买/升级/充值/结算控件。Usage 显示真实账本（`$0.02 of $2.00`、`1% of daily limit`、`This week $0.02`、`Chat 100%`）。API：`/companion/usage` `self_hosted:true, credits:0, packs:[]` 与账本一致；`/allowance` unmetered；`/companion/single-user` 报 1 成员、无 classes、`billing.enabled:false, orders:[], credits:0`；`POST /billing/topup → 403 single_user` 明确拒绝；billing/orders/credits/checkout 路由全 404（无假成功）。
- `AC-SU-11` + `AC-HOST-06`：`/shared/<code>` 未登录可读（`Read-only`、`Biology`、`Shared by Operator · 1 topic · 0 files · 1 date`、Topics `Cells`、Dates `Cells quiz`、`Read-only page. Nothing here can be edited.`，0 个可编辑字段、无 join/register 表单）；`/join/<code>` 打开同一只读页并加 `This instance has one account, so you can't join a class. You can read the course below.`；`POST /companion/shares/join/:code → 403 single_user`；匿名 `GET /api/public/shares/:code → 200`（未知码 404，非 401 登录墙）；轮换（`POST /companion/shares/:id/code`）后旧码 404、页面显示 `This link isn't available`；关闭分享（`DELETE /companion/shares/:id → 204`）后立即 404；未授权访问仍被拒（匿名 `/app/notes/<id>` → `/login?next=…`；私密 API 无会话 401）。
- `AC-UI-07`：自动爬取 33 条可达路由（含新落地 `/app/class/[id]`、`/shared/[code]`、`/join/[code]`、课程 `?tab=path` 班级面板、Settings AI capabilities 块）→ **1595 个可交互控件**、**12 条内部链接**逐一访问 0 断链、0 处占位/coming soon/暂不支持文案、0 个无可访问名称控件；9 个 Settings 标签全部切换渲染；主题切换、Activity 提醒/已读落库、Ctrl+K 搜索、Integrations 分类筛选与明确状态、AI capabilities 4 行状态与开关均通过；三端视口无横向溢出/空白；0 外部请求、0 页面错误。

**遗留项（不阻塞本包门槛）**
- `DEV-126`（D-3 / D-4 janitor，在办）：`/app/settings?section=bogus` 静默回落 Usage（`overlay/app/pages/app/settings.vue:39` `fallback 'usage'`）；`exported/app/components/companion/today/Classes.vue:134` 的 `v-if="false"` Record 死分支。均不违反 M5-A 5 条 AC。
- `DEV-134`（转写结果编辑入口）· `DEV-138`（Speaking/Dialogue 关闭态文案 P3）：属 M5-B / 其他包在办后继，不在本包范围。
- 观察：`e2e-m5a.mjs` 暂未接入 `.github/workflows/ci.yml` 的 `web smoke`（`e2e-m4a.mjs` 已由 PR #118 接门）；建议 @merge 在 DEV-121 终验合并后按同一模式接入，避免两单同时改同一文件。

## 1. 验证环境与命令

```sh
pnpm install --frozen-lockfile
pnpm --filter @bilimind/web spa && pnpm --filter @bilimind/web build   # dist/main.cjs 5228 KB
TZ=UTC pnpm --filter @bilimind/web exec vitest run test/m5a-acceptance.test.ts   # 1 file · 9 passed (9)
TZ=UTC pnpm --filter @bilimind/web test                                          # 21 files · 315 passed (315)
BILIMIND_E2E_STRICT=1 node apps/web/test/e2e-m5a.mjs                             # 68 PASS · 0 FAIL · exit 0
node apps/web/test/m5a-probe.mjs                                                 # M5-A 路由矩阵（只读探针）
pnpm typecheck                                                                   # 6 of 7 workspace projects · 全部 Done
```

- **API 级守卫** `apps/web/test/m5a-acceptance.test.ts`（DEV-124 #105 已将原 3 条 `it.fails` 转正为普通 `it`，当前 9 条全通过）：单账号/individual 组织/无假成员集合；通知已读落库；课程 share 链接与唯一 owner 成员视图；usage 账本与 self-hosted 状态；allowance unmetered；billing/订单/订阅/credits/checkout 无假成功路由；私密内容无会话 401；匿名 public share card 与未知码 404；轮换后旧码失效；join 返回 403 `single_user` 说明。
- **浏览器 E2E + 控件审计** `apps/web/test/e2e-m5a.mjs`：启动构建产物 `dist/main.cjs`（真实 SPA + 真 Chromium，三端视口），0 外部请求、0 页面错误；**68 项检查全部通过，0 XFAIL**（首轮 6 条 XFAIL 守卫已全部处理：4 条按实际结果转正为强断言，2 条基线 D4 范围外改为边界检查；`Plan & billing` 的 spend 行改为等待 `/companion/usage` 返回后再读取，消除首轮 `:311` 读取早于响应的 flake）。截图与 `ui07-audit.json` 写入 `docs/qa/m5a-evidence/`。
- **路由探针** `apps/web/test/m5a-probe.mjs`：只读打印单用户表面、plan 状态、缺失 hosted 路由、share 生命周期（创建/匿名公开卡/join 拒绝/轮换/关闭）与匿名访问矩阵（`docs/qa/m5a-evidence/m5a-probe-run.txt`）。
- **证据日志**：`docs/qa/m5a-evidence/m5a-acceptance-run.txt`、`m5a-probe-run.txt`、`e2e-m5a-run.txt`、`web-test-run.txt`、`typecheck-run.txt`、`ui07-audit.json`；截图 11 张（§6）。

### 路由探针结果（verified，main `50f28c2`）

| 方法 路径 | 已登录 | 未登录 | 说明 |
|---|---|---|---|
| `GET /api/auth/me` | 200（`individual` / `is_owner:true` / `plan:'local'`） | 401 | 单用户真实状态 |
| `GET /api/companion/single-user` | 200（`single_user:true`、team 1 人、`classes:[]`、`billing:{enabled:false,orders:[],credits:0}`） | 401 | DEV-124 单用户表面数据 |
| `GET /api/companion/usage` | 200 `self_hosted:true, credits:0, packs:[], plan:'local'` | 401 | 账本真实金额 |
| `GET /api/allowance` | 200 `unmetered:true, plan_limit:null, topup_remaining:0` | 401 | 无套餐额度/无 credits |
| `GET /api/notifications` / `POST …/:id/read` | 200 / 200 `read_at` 落库 | 401 | 提醒真实生成与已读 |
| `POST /api/companion/subjects/:id/share` | 200 `{code,url:"http://…/shared/<code>",members_count:1,role:"owner"}` | 401 | Invite / ClassPanel 真实分享链 |
| `GET /api/companion/shares/:id` | 200（owner 视图） | 401 | — |
| `GET /api/public/shares/:code` | — | **200** 只读卡片 + 课程大纲 | 未知/已替换/已关闭码 → **404**（非 401） |
| `POST /api/companion/shares/join/:code` | **403** `{code:'single_user', message:"…no class to join."}` | 401 | 单人语义明确拒绝 |
| `POST /api/companion/shares/:id/code` | 200 新 code；旧 code → 404 | 401 | 轮换即时失效 |
| `DELETE /api/companion/shares/:id` | 204；code → 404 | 401 | 关闭分享即时失效 |
| `POST /api/billing/topup` | **403** `{code:'single_user', message:"…no plans, top-ups or credits to buy…"}` | 401 | 无扣费 |
| `GET /api/companion/plan` / `billing` / `subscription` / `orders` / `invoices` / `credits` / `POST /companion/checkout` | 404 | 401 | 不返回假订阅/假订单/假 credits |
| `GET /api/companion/orgs` / `organizations` / `classes` / `teams` | 404 | 401 | 不伪造 hosted 集合（D4） |
| `GET /api/companion/items/:id` / `subjects/:id`（私密） | 200 | **401** | 未授权拒绝 |
| SPA `/shared/<code>`、`/join/<code>` | 200 HTML | 200 HTML | 未登录渲染只读分享页（`ShareCoursePage`） |
| SPA `/app/class/<id>` | 200 HTML | → `/login` | 登录后渲染单用户兜底页 |

## 2. 5 条 AC 终验矩阵

| AC | P | 判定 | 依据（verified） |
|---|---|---|---|
| `AC-SU-09` 班级/小组/教师端/机构/Team 页面与入口 | P0 | **通过**（DEV-122 D4 口径） | 通过部分：`/app/class/:id` 兜底页（`Your class`、`Classes are hosted`、单用户说明、Back to Today / Open courses，无假动作；`11-class-fallback.png`）；Settings → Team 1 名真实成员（`Operator`，`Owner · the only account on this instance`，无添加/邀请按钮；`10-settings-team.png`）；Preferences 单用户共享说明；Account 单账号 + 头像诚实说明、无头像上传控件；课程菜单 `Invite coursemates` → `POST …/share 200` + `/shared/<code>` + 单用户 toast（`12-invite-shared.png`）；课程 Class 面板 `Read-only link is on` + 链接 + Copy/New/Turn off（`13-class-panel.png`，Turn off 确认框 Keep 后链接仍 200）；notifications 真实已读。边界（D4）：官方 classes/教师端/机构/小组页面组件不在 `exported/`，不新造页面；6 条非导出路径均落应用 not-found 页并带 `Back to Today`（不 404/不空白），Account 菜单无伪造机构模式入口。 |
| `AC-SU-10` 套餐/额度/订阅/付款/credits 页面与入口 | P0 | **通过** | Plan & billing 页存在且可直达（`?section=plan`）：自托管单用户明示 + 真实 `Plan / Payment / AI spend / Limits / Orders and invoices` 行 + `Upgrades and credit packs` 不适用说明；三按钮 View usage / Spending limits / AI keys and models 均验证可达；无购买/升级/充值/结算控件（`20-settings-plan.png`）。Usage 显示真实账本 `$0.02 of $2.00`、`1% of daily limit`、`This week $0.02`、`Chat 100%`（`21-settings-usage.png`）。API `/companion/usage`、`/allowance`、`/companion/single-user`、`/billing/topup`（403 single_user）与 billing/order 路由 404 均验证；0 外部请求。 |
| `AC-SU-11` 本人内容公开/只读/分享页与未授权拒绝 | P1 | **通过** | 本人课程 `Biology` 经 Invite 生成 `/shared/<code>`；未登录 `/shared/<code>` 渲染只读页（标题、`Shared by Operator`、Topics `Cells`、Dates `Cells quiz`、`Read-only page. Nothing here can be edited.`，0 可编辑字段、无 join/register 表单；`30-shared-page.png`）；`/join/<code>` 同页 + 单用户说明（`31-join-page.png`）；匿名 API 200 / 未知码 404；轮换与关闭后旧码 404 且页面显示 `This link isn't available`（`32-share-unavailable.png`）；`join` API 403 `single_user`；匿名访问私密 App 跳登录、私密 API 401。 |
| `AC-HOST-06` 课程公开页/只读页/分享页等单用户可访问页面形式 | P1 | **通过** | 入口存在（课程菜单 `Invite coursemates` + 课程 Class 面板 `Create share link` / `Read-only link is on`）；`/shared/<code>` 与官方邀请 URL 形态 `/join/<code>` 未登录可读、内容正确（主题/日期/文件段、只读说明）；`/api/public/shares/:code` 公开只读卡片；替换/关闭后拒绝；不要求多人协作（join 明确单用户拒绝）。 |
| `AC-UI-07` 全站控件审计 | P0 | **通过** | 自动爬取 33 条可达路由（新增 `/app/class/[id]`、`/shared/[code]`、`/join/[code]`、课程 `?tab=path`、Settings AI capabilities 块）：1595 个可交互控件、12 条内部链接 0 断链、0 占位/「coming soon」/「暂不支持」文案、0 无名称控件、0 页面错误、0 外部请求；9 个 Settings 标签切换/渲染通过；主题切换、Activity 提醒/Mark all read 落库、Ctrl+K 搜索、Integrations 分类筛选与明确状态通过；AI capabilities 块 4 行状态（`Not configured`/`Off` + 说明）与 4 个带 `aria-labelledby` 开关通过（STT 开关 PUT 200 后状态诚实显示 `Not configured — no speech-to-text service is set up here.`，无假成功；`50-settings-capabilities.png`）；三端视口（1440×900 / 834×1112 / 390×844）无横向溢出/空白（`40-phone-settings-team.png`、`41-phone-shared-page.png`）。 |

## 3. 缺陷清单（不修根因；复现与证据）

终验未发现阻塞 M5-A 5 条 AC 的新缺陷。首轮 D-1（分享/公开页链路缺失）与 D-2（classes/教师端/机构页面缺失）已由 DEV-124（#105）+ DEV-125（#107）按 DEV-122 基线关闭并转为通过守卫；首轮 D-3/D-4 观察转入 janitor 后继单，不阻塞本包。

### 遗留（不阻塞；已在办后继单）

- **D-3（P2 观察，→ DEV-126）**：`/app/settings?section=bogus` 静默回落 Usage（`apps/companion/overlay/app/pages/app/settings.vue:39` `fallback = computed(() => (desktop.value ? 'keys' : 'usage'))`）。复现：登录后访问 `/app/settings?section=bogus`，渲染 Usage 内容；期望未知 section 给出明确空态或规范化 URL，不把其他标签当目标页展示。
- **D-4（P3 janitor，→ DEV-126）**：`apps/companion/exported/app/components/companion/today/Classes.vue:134` 存在 `v-if="false"` 的 Record 死分支（未渲染死代码）。期望清理死代码；不计入 M5-A 5 条 AC 违规（不可见控件）。
- **后继单（非本包范围）**：DEV-134（转写结果编辑入口）、DEV-138（Speaking/Dialogue 关闭态文案 P3）已在办；M5-B 终验另见 DEV-121。

## 4. 观察项与口径

- **O-1（D4 边界）**：官方 classes/教师端/机构/小组页面不在 `exported/`（20 个 `/app/*` 路由）；本包按 DEV-122 §1 D4「仓库里没有的官方页面不造」判通过：`/app/class/:id` 兜底页 + 非导出路径诚实 not-found（可返回）+ 无伪造入口。如后续从实站确认官方路由名，按同款兜底页补并复验。
- **O-2（AI capabilities 开关）**：在 preset（DeepSeek）文本服务下开启 STT/TTS/图像，`PUT /api/capabilities` 真实 200 落盘，UI 状态仍诚实显示 `Not configured — …`、开关 `aria-checked=false` 并给出原因/提示；非假成功控件。
- **O-3（通知已读）**：`GET /api/notifications` / `POST /api/notifications/:id/read` 真实可用；`Mark all read` 后全部 `read_at` 落库（回归守卫见 `m5a-acceptance.test.ts` 与 `e2e-m5a.mjs`）。
- **O-4（Integrations 状态）**：hosted-only 条目标注 `Not available on this self-hosted instance` 并提供 `How it works`；其余条目提供浏览器内可完成路径；属明确状态说明，不计占位缺陷。
- **O-5（测试侧）**：`e2e-m5a.mjs` 已无 XFAIL；`Plan & billing` 的 spend 行等待 `/companion/usage` 返回（消除 `:311` flake）。`e2e-m5a.mjs` 尚未接入 `ci.yml` `web smoke`（`e2e-m4a.mjs` 已由 #118 接门），建议 @merge 在 DEV-121 终验合并后按同一模式接入。
- **O-6（与 DEV-121 并行）**：本次修改 `e2e-m5a.mjs` 时 `origin` 上不存在 DEV-121 分支或 PR，未发生同文件并行改动；若 DEV-121 后续也改 `e2e-m5a.mjs`，以本 PR 为准 rebase 后沿用。

## 5. unknown 清单与获取方式

- 无。首轮 U-1（官方 classes/机构页面结构不在仓库）已由 DEV-122 D4 裁定为基线边界（不新造页面），不再是判定 unknown；剩余「实站官方路由名」属未来增量范围，非本包 AC 缺口。

## 6. 证据索引（`docs/qa/m5a-evidence/`）

- `m5a-probe-run.txt` — 22 条已登录 API + share 生命周期 7 步 + 6 条匿名 API + SPA 路由矩阵
- `m5a-acceptance-run.txt` — `vitest run test/m5a-acceptance.test.ts`：1 file · 9 passed (9)
- `web-test-run.txt` — `TZ=UTC pnpm --filter @bilimind/web test`：21 files · 315 passed (315)
- `e2e-m5a-run.txt` — `BILIMIND_E2E_STRICT=1 node apps/web/test/e2e-m5a.mjs`：68 PASS · 0 FAIL · exit 0（含 0 外部请求、0 页面错误）
- `typecheck-run.txt` — `pnpm typecheck`：6 of 7 workspace projects，全部 Done
- `ui07-audit.json` — 控件审计爬取表：33 路由 / 1595 控件 / 12 内部链接 / 0 断链 / 0 stub 文案
- 截图（12 张）：`10-settings-team.png`、`11-class-fallback.png`、`12-invite-shared.png`、`13-class-panel.png`、`20-settings-plan.png`、`21-settings-usage.png`、`30-shared-page.png`、`31-join-page.png`、`32-share-unavailable.png`、`40-phone-settings-team.png`、`41-phone-shared-page.png`、`50-settings-capabilities.png`

## 7. 守卫落点与后续

- **回归/E2E 守卫**（本 PR，不改产品代码）：
  - `apps/web/test/e2e-m5a.mjs` — 浏览器级 68 项检查（含新表面 class fallback / Invite 真实分享 / Class 面板 lifecycle / `/shared` / `/join` / 轮换与关闭 / AI capabilities 块 / 全站 UI-07 爬取）；0 XFAIL；strict 模式 SKIP 即失败；暂未加入 `ci.yml` 的 `web smoke`（建议 @merge 在 DEV-121 终验后接门）。
  - `apps/web/test/m5a-acceptance.test.ts` — API 级 9 条全通过（DEV-124 #105 已转正），本 PR 未改。
  - `apps/web/test/m5a-probe.mjs` — 只读 M5-A 路由矩阵（含 share 生命周期），便于复验前后对比。
- **复验计划（后续增量）**：若实站确认官方 classes/教师端/机构路由名并按 D4 补兜底页，或 DEV-126/DEV-134/DEV-138 落地，按增量重跑 `e2e-m5a` / 全量 web 测试并更新本报告对应行。
- **本包门槛结论**：**达成**（main `50f28c2`；5/5 通过，0 XFAIL；首轮 D-1/D-2 关闭，遗留 D-3/D-4 归 DEV-126）。
