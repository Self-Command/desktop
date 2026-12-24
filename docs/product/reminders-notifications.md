# 提醒与通知（AC-PLN-09 / D-8）— 产品规格

**Status:** Draft（待 @doop 设计基线 → @valve/@palette 实现 → Operator 确认）
**Owner:** @wire · **Date:** 2026-12-24
**Issue:** DEV-59 · **Parent:** DEV-54（M3 验收 B）· **需求来源:** DEV-33 §5.8 / §5.11
**验收依据:** `docs/product/bilimind-self-hosted-web-acceptance-criteria.md` `AC-PLN-09`（P1）、`AC-SET-07`（M4，同源口径）
**缺陷来源:** `docs/qa/m3-acceptance-report-b.md` §3 D-8、`docs/qa/m3-b-evidence/35-settings-preferences.png`

---

## 1. Problem

Operator 在自托管实例上无法设置学习提醒，也收不到任何提醒：Settings → Preferences 没有提醒/通知开关；Activity 铃铛永远为空，因为 host 的 `GET /api/notifications` 恒返回 `[]`，且没有任何通知生成、存储或已读实现。

第二个问题比“没有功能”更糟：现有 Activity 面板在请求失败时不报错——首次加载失败会一直停在骨架屏，后续轮询失败则保持旧列表且没有任何提示（`Activity.vue:40-47`）。用户无法区分“没有提醒”和“通道坏了”。`AC-PLN-09` 明确要求“通道不可用时明确说明，不静默失败”。

本规格定义最小可实现的提醒类型、开关、保存与生效方式、两类通道（站内 / 浏览器）的呈现与状态文案，以及数据契约，供 @doop 做设计基线、@valve/@palette 实现、@filter 复验。

## 2. Evidence

| 项 | 标签 | 证据 |
|---|---|---|
| `AC-PLN-09` 判定 **失败**（P1，本包唯一 P1 失败） | verified | `docs/qa/m3-acceptance-report-b.md` §2、§3 D-8；截图 `docs/qa/m3-b-evidence/35-settings-preferences.png` |
| Settings 偏好页只有 3 个开关（Quiet AI / Make me try first / Share results），无提醒/通知项 | verified | `apps/companion/exported/app/components/companion/settings/Preferences.vue:45-67` |
| `GET /api/notifications` 恒 `[]`；无 `POST /notifications/:id/read`（落到 404） | verified | `apps/companion/overlay/shell/src/api/handler.ts:372`、`:480` |
| 站内铃铛与面板已存在：未读点、列表、点击标记已读、全部已读、45s 轮询 | verified | `apps/companion/exported/app/components/shell/Activity.vue:34-75`；入口 `layouts/workspace.vue:19`、`components/companion/shell/SidebarBody.vue:419-422`（手机抽屉 `Sidebar.vue:165` 复用） |
| Activity 失败时静默：首次失败停在骨架屏，轮询失败无提示；`markRead` 失败静默回滚 | verified | `Activity.vue:40-47`、`:49-57`、`:112-122` |
| 仓库内无浏览器通知实现（无 `new Notification` / `Notification.requestPermission` / service worker / push） | verified | 全仓 grep（仅 `companion/native/recorder.ts` 的 Android 录音权限类型） |
| 官方导出的 i18n 无通知设置项；只有 Telegram 提醒文案（属 M4 `AC-SRC-13`） | verified | `exported/i18n/locales/en/integrations.json:52-53,170-180` |
| 偏好保存机制已存在：`PATCH /api/auth/profile` 对 `preferences.companion` 逐键浅合并，存 `meta.user` | verified | `handler.ts:78-92`、`:362`；`Preferences.vue:28-43`；`useAuth.ts:9-16`、`:322-329` |
| Quiet AI 存设备 `localStorage`（`bm:quiet-ai`）；主题存设备 cookie；语言与时区口径不同 | verified | `companion/quiet-ai.ts:13-18`；`Preferences.vue:132-133` |
| 时区来自 active goal 的 `timezone`，缺省回退浏览器时区 | verified | `overlay/shell/src/api/zone.ts:18-22` |
| 今日计划由 `ensure(store, date)` 首次访问当天时生成；到期复习计数口径为 `!suspended && kind !== 'question' && due_at <= dayEnd` | verified | `planner.ts:343-347`；`today.ts:82`、`:99` |
| 自托管部署走 HTTPS（Caddy）或 `localhost`；HTTP 非本机地址不支持 | verified | `docs/self-hosting.md:19-30,105`、`:331` |
| bilimind.com 官方登录后是否已有通知设置项及其原文 | **assumed / unknown** | 无官方账号（QA 报告 U-3）；本规格以 `exported/` 官方组件、文案与 DEV-33 §5.8/§5.11 为基准 |

## 3. Users

单用户 Operator（1 人），从桌面、平板、手机浏览器访问同一自托管实例。明确不服务：多用户、班级/教师通知、外部消息通道订阅者。

## 4. Success metric + guardrail

单人自用产品，不用增长指标；成功 = 行为可复现、可验收。

| 类型 | 指标 | 基线 | 目标 | 采集/验证 |
|---|---|---|---|---|
| Success S1 | `AC-PLN-09` 与 `AC-SET-07` 的验收证据 | 失败（D-8） | 通过：开关保存生效、两类通道按规则触发、三类异常状态有明确文案与操作 | `apps/web/test/` API + E2E；@filter 复验 |
| Success S2 | 三类提醒在真实数据下各至少触发 1 次 | 0 | 7 天窗口内 T1/T2/T3 各 ≥ 1 条真实通知 | 走查 + `GET /api/notifications` |
| Guardrail G1 | 同一去重键重复生成的通知数 | — | 0（幂等） | API 测试：重复 `GET` 不新增 |
| Guardrail G2 | 开关关闭仍生成/显示的通知数 | — | 0 | API 测试：关类型后无新行 |
| Guardrail G3 | 未授权 / 被拒 / 非安全上下文下弹出的浏览器通知数 | — | 0；且同一提醒始终留在站内记录 | E2E 权限场景 |
| Guardrail G4 | 7 个 locale 的原始 i18n key 出现数；通道失败仍显示空态的次数 | — | 0；0 | 走查 + E2E |
| Guardrail G5 | 提醒生成/投递的出站请求（非自配服务） | 0 | 0（无推送服务、无外部遥测） | 网络抓包 |

**Instrumentation plan（仅本地）：** 通过 host 现有 `note()` 写 `logs/acceptance.jsonl`（`handler.ts:195-197`）：`{ kind: 'reminder', action: 'generate', outcome: 'ok', type }`（只记类型与数量，不记正文）；客户端动作 `bell_open`、`browser_notify`、`permission`（`requested|granted|denied|dismissed|unsupported|insecure`）记入同一本地日志；不上传任何外部服务。验收测试落 `apps/web/test/`（API 用例沿用 `m3b-acceptance.test.ts` 的 `createWebHost → createApi → SQLite`；E2E 沿用 `e2e-m3b.mjs`）。

## 5. Non-goals

1. **外部通道**：邮件、Telegram、WhatsApp、系统推送不在此切片；Telegram 提醒属 M4 `AC-SRC-13`。
2. **Service Worker / Web Push / 浏览器关闭后的投递**：不引入推送服务与 VAPID。浏览器通知只在 BiliMind 打开于某标签页时显示——文案必须写明，不得暗示后台送达（v2 candidate）。
3. **提醒时间自定义**：不提供提前量、发送时刻、免打扰时段、稍后提醒（snooze）设置；规则固定（见 §6）。
4. **通知点击跳转/深链**：保持官方 `Activity.vue` 行为（点击只标记已读）。`payload.href` 仅预留，本期不消费（v2 candidate）。
5. **通知正文多语言**：服务端生成的 `title`/`body` 为英文（与 `planner.ts` 任务标题、`today.ts` 文案一致）；界面 chrome 文案 7 locale 本地化（v2 candidate：按 `type`+`payload` 客户端渲染）。
6. **`TodayResponse.notifications`**（`types/api.ts:1471-1480` 的 `TodayNotifications`）：本期不填、不改 `GET /companion/today`。
7. **生成完成类通知**（`shell.activityHint` 提及的 “generation updates”）：不在最小集（v2 candidate）。
8. **逾期截止提醒**：逾期由 Today 的 overdue 提示覆盖（`AC-PLN-08`）；`deadline.due_soon` 只覆盖到期前 24 小时。
9. **时区与日期格式设置**：属 D-7 / DEV-58；本规格复用 `zoneFor(store)` 与现有日期格式，不新增设置入口。
10. **多用户 / 按课程 / 按班级的通知偏好**；**通知保留策略**（单用户本地库，行数自限；备份沿用现有机制，不另设导出格式）。
11. **独立的站内通道开关**：站内 Activity 铃铛是官方通道且本身只是记录列表，不设单独开关；关闭全部三类提醒即无新站内通知（见 §7）。

## 6. 提醒类型与触发规则（最小集）

三类提醒对应 DEV-33 §5.8 的“今日计划 / 到期（截止与考试）/ 复习到期”。定义：

- **本地日** = `dayKey(now)`，时区取 `zoneFor(store)`（与 `today.ts`、`planner.ts` 同源）；`now = Date.now()`。
- **物化时机**：`GET /api/notifications` 读取前，在同一事务内按 §6 规则幂等生成到期提醒（`INSERT OR IGNORE`，以 `dedupe_key` 唯一）。铃铛的 45s 轮询与首次加载都会触发；不需要常驻定时器。
- **幂等**：同一 `dedupe_key` 只生成一行。
- **错过不补**：`deadline.due_soon` 只在首次满足窗口的 `GET` 时生成；用户到期后才打开应用不补发（逾期看 Today）。`plan.ready` 与 `reviews.due` 在本地日内任意时刻首次 `GET` 生成。
- **开关门槛**：类型开关关闭时不生成新行；已有行保留（历史仍可读）。
- **依赖**：`plan.ready` 调用 `ensure(store, today)`（与 `today.ts:82` 一致），依赖 DEV-56 的 D-10 修复（`ensure()` 排除墓碑行）；修复前“移除样例后当天计划为空”会导致该日无 `plan.ready`（inferred）。
- **排序与上限**：`GET /api/notifications` 按 `created_at DESC, id DESC` 返回最新 50 条（与 `Activity.vue:60` 的 `markAllRead` 上限一致）。

| ID | `type` | 开关标签（EN） | 触发条件（精确） | 数据源 | Title / Body（EN 基准） | `dedupe_key` | 默认 |
|---|---|---|---|---|---|---|---|
| T1 | `plan.ready` | Today's plan | 本地日内首次 `GET`，且 `ensure(store, today)` 返回 ≥ 1 条任务 | `plan-tasks`（planner） | Title: `Today's plan is ready`；Body: `{n} tasks · about {m} min`（`n` = 任务数，`m` = `minutes` 合计；`n=1` 时 `1 task`） | `plan.ready:{date}` | ON |
| T2 | `deadline.due_soon` | Deadlines and exams | 每条 live deadline：`status === 'upcoming'` 且 `due_at` 非空且 `0 < due_at - now <= 24h` | `deadlines` | Title: `{title} is due {when}`；Body: `{subject.title} · {kind}`。`when` 复用 `planner.ts:69-74` 口径：非全天 `today HH:mm` / `tomorrow HH:mm`，全天 `today` / `tomorrow` | `deadline.due_soon:{id}:{due_at}` | ON |
| T3 | `reviews.due` | Flashcards | 本地日内首次 `GET`，且到期可复习卡片数 ≥ 1：`!suspended && kind !== 'question' && due_at <= dayEnd(date, zone)`（与 `today.ts:99` 同口径） | `cards` | Title: `Flashcards are due today`；Body: `{n} cards to review · about {m} min`（`n=1` 时 `1 card`；`m` 复用 `planner.ts:57` 的 `reviewMinutes(n)`：每张 40s，1–30 分钟取整） | `reviews.due:{date}` | ON |

**说明与边界（已定，不再讨论）：**
- 同一截止日的多条 deadline 各自一条通知（按 deadline 去重）；修改 `due_at` 后 `dedupe_key` 变化，按新时间在新窗口内再提醒一次。
- 已取消 / 已完成 / 已错过（`status !== 'upcoming'`）的 deadline 不提醒；无 `due_at` 的 deadline 不提醒。
- `kind === 'question'` 的卡片是题目卡，不算“闪卡到期”（与 `today.ts:99` 一致）。
- 提醒正文为英文（见 Non-goals §5.5）；时间显示使用本地时区与现有日期格式函数，不在服务端写死日期格式。

## 7. 开关项、默认值、保存位置与生效方式

### 7.1 开关清单

位于 **Settings → Preferences**（`/app/settings?section=preferences`，`Preferences.vue`），新增 **Reminders** 分组，放在现有三个偏好开关之后、Language 之前（同属账号级偏好；设备级主题仍在底部）。控件复用现有 `button[role="switch"]` 模式与 `aria-labelledby`（`Preferences.vue:106-119`）。视觉层级与间距由 @doop 定。

| 控件 | 存储键 | 默认 | 保存位置 | 生效方式 |
|---|---|---|---|---|
| **Reminders** 分组（标题 + 一行说明） | — | — | — | — |
| Today's plan（T1） | `preferences.companion.reminders.plan` | `true` | 服务端 `PATCH /api/auth/profile`，存 `meta.user`（跟账号，跨设备一致；重启不丢） | 乐观更新 + 保存；下次 `GET /api/notifications`（最迟 45s 轮询）起不再生成该类型新通知；已有记录保留 |
| Deadlines and exams（T2） | `...reminders.deadlines` | `true` | 同上 | 同上 |
| Flashcards（T3） | `...reminders.reviews` | `true` | 同上 | 同上 |
| Browser notifications（浏览器通道） | `...reminders.browser` | `false` | 服务端偏好同上；**权限不存服务端**，存浏览器（按 origin，不同步） | 仅当偏好 ON 且本浏览器 `Notification.permission === 'granted'` 且页面打开于标签页时，新到达的通知弹系统通知（§9） |
| 站内 Activity 铃铛 | 无独立开关 | 随 T1–T3 | — | 任一类开关 ON 时生成的通知都在铃铛显示；三类全关 = 无新站内通知，铃铛显示关闭态文案（§10） |

### 7.2 保存行为

- 与现有开关一致（`Preferences.vue:28-43`）：点击即乐观更新 → `PATCH /api/auth/profile` → 成功后用响应里的 `user` 替换；失败回滚到之前状态并 `toast.error(t('settings.prefs.errSave'))`（“That setting didn't save. Try again.”）。
- 请求体发**完整** `reminders` 对象（4 个键），避免宿主浅合并把对象替换成缺键对象：`{ preferences: { companion: { reminders: { plan, deadlines, reviews, browser } } } }`。契约建议宿主同时把 `reminders` 也按布尔键逐键合并（§11.1）。
- `GET /api/auth/me` 缺少 `reminders` 或缺少某个键时，客户端与宿主都按默认值解释（三类型 `!== false` 即 ON；`browser === true` 才 ON）。

### 7.3 Browser notifications 开关状态机

开关反映已保存的偏好。切换 ON 时：

1. **通道不可用**（`!('Notification' in window)` 或 `!window.isSecureContext`）：不保存，开关保持 OFF，行下显示不可用文案（§10 状态 U1/U2）。
2. **`Notification.permission === 'granted'`**：保存 `browser: true`，行下显示已开启说明（§10 状态 OK）。
3. **`Notification.permission === 'default'`**：调用 `Notification.requestPermission()`；结果为 `'granted'` → 保存 `browser: true`；`'denied'` → 不保存（保持 OFF），显示被拒文案（状态 D1）；用户关闭提示（结果仍为 `default`）→ 不保存，显示“未允许”文案（状态 D2）。
4. **`Notification.permission === 'denied'`**：不调用 `requestPermission()`（浏览器不会再弹窗），不保存，显示被拒文案与“Check again”按钮（状态 D1）。

切换 OFF：保存 `browser: false`（同步到所有设备）。

偏好已为 ON 但当前设备状态不满足时（权限后来被撤销，或 ON 来自另一台设备）：
- `permission === 'denied'` → 显示状态 D1（被拒文案 + “Check again”）；本设备不弹浏览器通知，站内记录照常。
- `permission === 'default'` → 显示状态 D3（“Allow notifications” 按钮，点击调用 `requestPermission()`）。
- 通道不可用（不支持/非安全上下文）→ 显示状态 U1/U2；不弹通知，站内照常。
- 已授权 → 显示状态 OK。

点“Check again”只重新读取 `Notification.permission` 并刷新行状态，不改偏好、不抛错。

## 8. 站内通知（官方通道）：入口与呈现

- **入口（已存在，不改布局）：** 主侧栏页脚铃铛（`components/companion/shell/SidebarBody.vue:419-422`，compact；手机抽屉复用同一组件 `Sidebar.vue:165`）、课程工作区侧栏底部铃铛（`layouts/workspace.vue:19`）。有未读时显示玫瑰色圆点（`Activity.vue:97-103`）。
- **面板（已存在）：** `UiModal`，标题 `shell.activity`（“Activity”），说明 `shell.activityHint`（“Daily plans and generation updates.”）；列表按新到旧；每行：未读圆点、标题、相对时间、正文；点击行 = 乐观标记已读并 `POST /api/notifications/:id/read`，成功后刷新保持已读；失败回滚并 `toast.error(t('common.notSaved'))`（新增：不再静默回滚）。底部有未读时显示 “Mark all read”（`shell.markAllRead`）与 Close。
- **加载中：** 现有骨架屏。
- **空态（无通知）：**
  - 至少一类提醒 ON → 官方空态 `shell.nothingYet`（“Nothing yet”）+ `shell.nothingYetHint`（“Your daily plan lands here every morning once a course is scheduled.”），不改官方文案。
  - 三类提醒全 OFF → 标题 `shell.nothingYet`，说明 `shell.remindersOff`：“Reminders are off. Turn them on in Settings → Preferences.”，附按钮 `shell.openReminderSettings`：“Open reminder settings” → 关闭面板并跳转 `/app/settings?section=preferences`。
- **通道不可用（新增，修复静默失败）：** `GET /api/notifications` 失败（网络错误或非 2xx；401 由既有鉴权层处理）时：
  - 从未成功加载过 → 不显示空态、不停在骨架屏；显示 `shell.activityError`（“Couldn't load your notifications.”）+ `shell.activityErrorHint`（“Check that BiliMind is running, then try again.”）+ 按钮 `common.retry`（“Try again”）→ 重新请求。
  - 曾成功加载过 → 保留上次列表，在列表上方显示一行错误提示（标题文案）与 “Try again”；不丢已加载的通知。
  - 未读圆点保持上次已知状态；从未加载过则不显示圆点（不声称“0 条未读”）。

## 9. 浏览器通知（Web Notifications）

- **可用性判定（客户端）：** `typeof window !== 'undefined' && 'Notification' in window && window.isSecureContext`。自托管经 HTTPS（Caddy）或 `localhost` 可用；HTTP 非本机地址不可用 → 状态 U2。
- **权限：** 只读 `Notification.permission`（`default` / `granted` / `denied`）；只通过用户点击开关或按钮时调用 `Notification.requestPermission()`，禁止页面加载时自动请求权限。
- **投递规则：** 页面打开期间，铃铛每次轮询成功返回列表后，与上一次成功轮询结果比较：对**新增**且 `read_at == null` 的行（首次加载已存在的历史行不算“新增”，不弹窗），若 `browser === true`、通道可用且 `permission === 'granted'`，对每行调用一次 `new Notification(title, { body, tag: 'bilimind:' + id })`。多标签页同开时 `tag` 去重，同一提醒只显示一条。点击通知仅 `window.focus()`（不跳转，见 Non-goals §4）。
- **不丢提醒：** 浏览器通知是叠加通道；每条通知始终先写入站内记录。权限被拒、被撤销或不可用时只是不弹系统通知，站内铃铛照常有。
- **文案诚实：** 已开启状态文案必须写明“BiliMind 打开于标签页时才显示”，不得让用户以为关闭浏览器也能收到。

## 10. 三类状态的文案与可执行操作（AC-PLN-09 硬要求）

英文为基准文案（7 locale 需全部补齐，见 §11.4）；中文为内部说明，不进界面。

| 类别 | 状态 ID | 触发条件 | 出现位置 | 界面文案（EN 基准键） | 可执行操作 |
|---|---|---|---|---|---|
| 通道不可用 | U1 | 浏览器无 Notification API（不支持 / 内嵌 webview） | Browser 开关行下 | `settings.reminders.browserUnsupported`：“This browser can't show notifications. Reminders still show in Activity.” | 开关保持 OFF、不保存；说明站内通道仍可用 |
| 通道不可用 | U2 | 非安全上下文（HTTP 非 localhost） | Browser 开关行下 | `settings.reminders.browserInsecure`：“Browser notifications need an HTTPS address or localhost. Reminders still show in Activity.” | 同上；文本告知改用 HTTPS 或 localhost（见 `docs/self-hosting.md`） |
| 通道不可用 | U3 | 站内 `GET /api/notifications` 失败 | Activity 面板 | `shell.activityError`：“Couldn't load your notifications.” + `shell.activityErrorHint`：“Check that BiliMind is running, then try again.” | 按钮 `common.retry` “Try again” → 重新请求；不显示空态 |
| 被拒 | D1 | 浏览器 `Notification.permission === 'denied'`（切换 ON 被拒，或偏好 ON 但本机被拒/被撤销） | Browser 开关行下 | `settings.reminders.browserDenied`：“This browser is blocking notifications for BiliMind. Allow them in your browser's site settings, then check again.” | 按钮 `settings.reminders.recheck` “Check again” → 重读权限并刷新状态；文案给出路径（浏览器地址栏站点设置 → 通知 → 允许） |
| 被拒/未授权 | D2 | 权限提示被关闭，结果仍为 `default` | Browser 开关行下 | `settings.reminders.browserNotAllowed`：“Notifications weren't allowed. Turn the switch on again to ask once more.” | 再次点开关重试；不保存 ON |
| 待授权 | D3 | 偏好 ON（来自本机或另一设备）但本机权限为 `default` | Browser 开关行下 | `settings.reminders.browserNeedsPermission`：“Allow notifications when your browser asks, or allow them in site settings.” | 按钮 `settings.reminders.allow` “Allow notifications” → 调 `requestPermission()`；授权后恢复投递 |
| 正常 | OK | 偏好 ON 且本机已授权 | Browser 开关行下 | `settings.reminders.browserOn`：“On for this browser. Notifications show while BiliMind is open in a tab.” | 关闭开关即停用（保存 `browser: false`） |
| 无数据 | N1 | 铃铛无通知，且至少一类提醒 ON | Activity 面板 | 官方 `shell.nothingYet` + `shell.nothingYetHint` | 无（官方空态） |
| 无数据 | N2 | 铃铛无通知，且三类提醒全 OFF | Activity 面板 | `shell.nothingYet` + `shell.remindersOff`：“Reminders are off. Turn them on in Settings → Preferences.” | 按钮 `shell.openReminderSettings` “Open reminder settings” → 跳 `/app/settings?section=preferences` |
| 保存失败 | E1 | 任一开关 `PATCH /api/auth/profile` 失败 | Toast + 控件 | `settings.prefs.errSave`（复用）：“That setting didn't save. Try again.” | 开关回滚到之前状态；可重试 |

## 11. 数据契约建议（供 @valve / @palette）

### 11.1 偏好（复用现有端点，无新端点）

- **位置：** `user.preferences.companion.reminders`。
- **形状：** `{ "plan": boolean, "deadlines": boolean, "reviews": boolean, "browser": boolean }`。
- **缺省：** `{ plan: true, deadlines: true, reviews: true, browser: false }`。缺键按缺省解释（客户端与宿主一致）。
- **写：** `PATCH /api/auth/profile`，body `{ "preferences": { "companion": { "reminders": { "plan": true, "deadlines": true, "reviews": true, "browser": false } } } }` → `200`，响应沿用 `me` 形状（`{ user, organization, subscription }`）。
- **读：** `GET /api/auth/me` → `user.preferences.companion.reminders`（可缺省）。
- **宿主合并建议：** 现有 `updateProfile` 对 `companion` 只做一层浅合并（`handler.ts:84-88`），会整块替换 `reminders`。建议把 `companion.reminders` 也做逐键合并：只接受 4 个已知键的布尔值；非布尔或未知键忽略并保留原值（不 422，与现有“未知键静默丢弃”风格一致）。客户端始终发完整 4 键对象。
- **写入日志：** 可在 `note()` 记 `{ kind: 'prefs', action: 'reminders.update', outcome: 'ok' }`，不记具体键值亦可。

### 11.2 通知存储（`companion.db` 新表，`store.ts` 建表迁移）

```sql
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL,          -- 'plan.ready' | 'deadline.due_soon' | 'reviews.due'
  title TEXT NOT NULL,
  body TEXT,
  payload TEXT,                -- JSON 对象或 NULL
  dedupe_key TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,    -- wireTime（+00:00）
  read_at TEXT
);
```

单用户，不设 `user_id` 列；线上响应可省略 `user_id`（`types/api.ts:1505` 为可选）。生成用 `INSERT OR IGNORE`（`dedupe_key` 唯一）。

`payload` 建议形状（预留，本期不消费 `href`）：
- `plan.ready`：`{ "date": "YYYY-MM-DD", "tasks": n, "minutes": m, "href": "/app" }`
- `deadline.due_soon`：`{ "deadline_id": "...", "due_at": "...", "kind": "final", "subject_id": "...", "href": "/app/d/<id>" }`
- `reviews.due`：`{ "date": "YYYY-MM-DD", "cards": n, "minutes": m, "href": "/app/practice" }`

### 11.3 端点

| 端点 | 行为 | 响应 |
|---|---|---|
| `GET /api/notifications` | 读取前在同一事务内按 §6 物化到期提醒（幂等）；按 `created_at DESC, id DESC` 取最新 50 条 | `200 { "data": Notification[] }`（host `ok()` 包裹）；空为 `200 { "data": [] }` |
| `POST /api/notifications/:id/read` | `:id` 为整数；不存在 → 404 `{ "message": "Notification not found." }`；已读 → 幂等返回原行；未读 → 写入 `read_at = wireTime(now)` | `200 { "data": Notification }` |

`Notification`（与 `apps/companion/exported/app/types/api.ts:1503-1513` 对齐）：
`{ id: number, type: string, title: string, body: string | null, payload: object | null, read_at: string | null, created_at: string, updated_at?: string | null }`，时间为 `wireTime` 格式（`+00:00`）。

实现位置：`overlay/shell/src/api/handler.ts` 的 `answer()`，替换 `handler.ts:372` 的桩并在通用路由（`:474`）之前匹配 `/notifications/:id/read`；生成逻辑建议独立模块 `overlay/shell/src/api/notifications.ts`（对应 AC 来源里的 `companion/notify*` 命名），复用 `zoneFor`、`ensure`/`tasksFor`、`dayEnd` 与 `planner.ts` 的 `when`/`reviewMinutes` 口径。

不改：`GET /companion/today`、`GET /companion/bootstrap`（通知不进快照同步）、`TodayResponse.notifications`。无任何出站网络调用。

### 11.4 客户端与 i18n

- **`Preferences.vue`**：新增 Reminders 分组（4 个开关 + 1 行浏览器状态 + 状态按钮）与权限状态机（§7.3）；沿用 `auth.updateProfile`。
- **`Activity.vue`**：增加错误态与“关闭态”空态（§8）；`markRead` 失败加 toast；新增浏览器通知投递逻辑（§9：记录上次成功轮询的 id 集合；仅在成功轮询后对新到未读行弹 `Notification`）。
- **新增文案键（英文基准，7 locale 全补：`en, es, fr, pt, ru, tr, uz`）：**
  - `exported/i18n/locales/<l>/settings.json` → 新块 `reminders`：
    - `title`: “Reminders”
    - `hint`: “Worked out on this server from your plan, deadlines and flashcards. They show in Activity.”
    - `planLabel`: “Today's plan” · `planSub`: “One reminder each day your plan has something in it.”
    - `deadlinesLabel`: “Deadlines and exams” · `deadlinesSub`: “A reminder when a deadline or exam is less than 24 hours away.”
    - `reviewsLabel`: “Flashcards due” · `reviewsSub`: “One reminder on days when cards are due for review.”
    - `browserLabel`: “Browser notifications” · `browserSub`: “Show new reminders as browser notifications while BiliMind is open in a tab.”
    - `browserOn`, `browserUnsupported`, `browserInsecure`, `browserDenied`, `browserNotAllowed`, `browserNeedsPermission`（见 §10 表）
    - `recheck`: “Check again” · `allow`: “Allow notifications”
  - `exported/i18n/locales/<l>/shell.json` → 新增：`remindersOff`, `openReminderSettings`, `activityError`, `activityErrorHint`（见 §10 表）。
  - 复用既有键，不重复造：`common.retry`（Try again）、`common.close`、`common.notSaved`、`settings.prefs.errSave`、`shell.activity`、`shell.activityHint`、`shell.nothingYet`、`shell.nothingYetHint`、`shell.markAllRead`。

## 12. 验收标准与可测步骤（AC-R）

`AC-R-01..14` 全部为 `AC-PLN-09`（及 `AC-SET-07`）的验收步骤。E2E = Chromium 驱动真实 host；API = `createWebHost → createApi → SQLite`。

| 编号 | 验收标准（观察 → 预期） | 可测步骤 | 验证 |
|---|---|---|---|
| AC-R-01 | Reminders 分组与默认值可见 | 新实例（或清空 `preferences`）打开 `/app/settings?section=preferences`：出现 Reminders 标题与 4 个 `button[role="switch"]`（可按名称 “Today's plan” / “Deadlines and exams” / “Flashcards due” / “Browser notifications” 定位）；前三个 `aria-checked="true"`，Browser 为 `false`；页面文本匹配 `/remind/i` | 走查 + E2E（转正 `e2e-m3b.mjs` 的 D-8 XFAIL 守卫并扩充为断言） |
| AC-R-02 | 开关保存、刷新与跨设备一致 | 关闭 Today's plan → 观察 `PATCH /api/auth/profile` 返回 `user.preferences.companion.reminders.plan === false`；刷新后仍 `false`；新开浏览器上下文登录同一实例读取仍 `false`；重启 host 仍 `false` | E2E + API |
| AC-R-03 | 保存失败回退 | 拦截 `PATCH /api/auth/profile` 返回 500 → 点开关：开关回到原状态，出现 toast “That setting didn't save. Try again.” | E2E（route mock） |
| AC-R-04 | T1 生成、正文与幂等 | 种子：有今日计划任务的课程 → `GET /api/notifications` → 恰 1 条 `plan.ready`，title “Today's plan is ready”，body 含任务数与分钟数；再次 `GET` 仍 1 条 | API |
| AC-R-05 | 类型关闭不生成 | `PATCH` 设 `reminders.plan=false`（无既有 `plan.ready` 行）→ `GET /api/notifications` 不含 `plan.ready`；既有行在关闭后仍可读 | API |
| AC-R-06 | T2 触发窗口与状态过滤 | 种子 4 条 deadline：12h 后到期（upcoming）、48h 后到期（upcoming）、12h 后到期但 `status: 'done'`、无 `due_at` → `GET` 后仅第一条生成 1 条 `deadline.due_soon`，title 含 “is due” 与本地 `when`，body 含课程名与 kind；重复 `GET` 仍 1 条；把其 `due_at` 改到另一 24h 内时刻 → 再 `GET` 新增 1 条 | API |
| AC-R-07 | T3 计数口径与幂等 | 种子：今日到期普通卡 2 张 + `suspended` 1 张 + `kind: 'question'` 1 张 → `GET` 恰 1 条 `reviews.due`，body “2 cards to review · about 2 min”；重复 `GET` 仍 1 条；`reminders.reviews=false` 时不生成 | API |
| AC-R-08 | 站内呈现、已读与全部已读持久 | 生成通知后刷新页面：铃铛出现未读圆点；打开面板见通知行（标题/正文/相对时间）；点一行 → 未读圆点消失，`POST /api/notifications/:id/read` 200，刷新后仍已读；再生成 2 条后点 “Mark all read” → 全部已读且刷新保持；`POST /api/notifications/999999/read` → 404 | API + E2E |
| AC-R-09 | 空态（N1 / N2） | 无通知且至少一类提醒 ON：打开铃铛 → “Nothing yet” + “Your daily plan lands here every morning once a course is scheduled.”；三类全 OFF 且无通知：打开铃铛 → “Nothing yet” + “Reminders are off. Turn them on in Settings → Preferences.” + “Open reminder settings” 按钮，点击后到达 `/app/settings?section=preferences` 且面板关闭 | E2E |
| AC-R-10 | 站内通道不可用（U3，不静默） | 拦截 `GET /api/notifications` 返回 500 → 打开铃铛：显示 “Couldn't load your notifications.” + “Check that BiliMind is running, then try again.” + “Try again”；**不**显示 “Nothing yet”，**不**停在骨架屏；解除拦截后点 “Try again” → 列表加载 | E2E（route mock） |
| AC-R-11 | 浏览器通道不可用（U1 / U2） | （a）注入脚本移除 `window.Notification` → 打开 Preferences：Browser 开关点不动/保持 OFF，出现 “This browser can't show notifications. Reminders still show in Activity.”，无 `PATCH` 发出；（b）注入脚本令 `window.isSecureContext === false` → 显示 “Browser notifications need an HTTPS address or localhost. Reminders still show in Activity.”，无权限请求、无 `PATCH` | E2E（init script） |
| AC-R-12 | 被拒与待授权（D1 / D2 / D3） | （a）`Notification.permission` 桩为 `denied` → 点 Browser 开关：开关保持 OFF、无 `PATCH`，显示 “This browser is blocking notifications for BiliMind…” 与 “Check again”；点 “Check again” 无异常且状态不变；（b）权限 `default` 且 `requestPermission` 解析为 `denied` → 点开关后显示被拒文案、开关 OFF；（c）权限 `default` 且 `requestPermission` 解析为 `granted` → 开关 ON、发出 `PATCH` `browser: true`、显示 “On for this browser. Notifications show while BiliMind is open in a tab.”；（d）偏好 `browser: true` 但本机 `permission === 'default'` → 显示 D3 文案与 “Allow notifications” 按钮 | E2E（init script / grantPermissions） |
| AC-R-13 | 浏览器投递规则 | 授权 + 偏好 ON，注入桩记录 `new Notification(title, opts)` 调用：页面加载时已存在的未读行**不**弹；加载后轮询发现的新行弹 1 次（title/body 一致，`tag` 为 `bilimind:<id>`）；已读行不弹；偏好 OFF 不弹；权限 `denied` 不弹且无报错；同一提醒仍在铃铛可见 | E2E（init script + 轮询等待） |
| AC-R-14 | 7 locale 无原始 key + 零出站 | 依次切换 7 个 locale 打开 Preferences 与 Activity，文本不含 `settings.reminders.` / `shell.remindersOff` / `shell.activityError` 等原始 key；铃铛轮询与生成期间网络请求只指向本实例 origin | E2E |

## 13. Thinnest testable slice

本规格本身就是最小切片：3 类提醒（T1–T3）+ 4 个开关（3 类型 + 浏览器通道）+ 站内官方铃铛（修错误态与关闭态）+ 2 个端点 + 1 张表。

刻意砍掉且安全的：外部通道（M4）、后台推送（需要推送基础设施，且浏览器标签页打开依赖是诚实可达的最小形态）、自定义时间/免打扰（固定规则来自现有 planner 口径，不需要新偏好）、点击跳转（保持官方行为）、通知正文多语言（与 host 现有英文内容一致）、生成完成通知（不在 DEV-59 最小集）、逾期通知（Today 已覆盖）。

## 14. Open questions

| # | 问题 | Owner | Resolve by |
|---|---|---|---|
| Q1 | bilimind.com 官方登录后的通知设置原文/分组位置未核实（U-3）。若 Operator 走查发现官方已有不同文案或位置，以官方为准修订本文 | Operator | @doop 设计基线前 |
| Q2 | `GET /api/notifications` 惰性物化会顺带调用 `ensure(store, today)`（与 `GET /companion/today` 同副作用）。推荐惰性：无常驻任务、确定性可测；若 @void 认为 GET 副作用不可接受，改由轻量定时器或 `GET /companion/today` 触发 | @void / @valve | 契约确认前 |
| Q3 | Reminders 分组的视觉层级、状态行排版与按钮样式（含移动端 390px 宽度下的换行） | @doop | 设计基线 |
| Q4 | 通知正文由服务端出英文 vs 返回 `type`+`payload` 由客户端按 7 locale 渲染。推荐前者（最小改动、与 planner 一致）；后者列 v2 | @palette / @valve | 实现前 |

## 15. Kill criteria

- **浏览器通道：** 若上线后 14 天内 Operator 从未成功打开并收到 ≥ 1 条浏览器通知（开关一直 OFF 或始终被拒），移除浏览器开关与权限状态 UI，只保留站内 Activity，并把“浏览器/站内”口径提请 Operator 确认——不留一个没人用的死开关。
- **任一提醒类型：** 若 14 天内某类型真实数据 0 匹配，先确认是数据缺失（无截止/无卡片）而非规则错误；若命中但 Operator 认为噪音（如 T1 每天重复），把该类型默认值改为 OFF 并把理由记入本文件，不改规则。
- **幂等/开关守卫失败：** 若出现任一重复通知或关闭后仍生成，视为缺陷并在修复前不关闭 `AC-PLN-09`（不是砍功能）。
- **若 D-10（`ensure()` 墓碑）修复延期且阻塞 T1：** 先交付 T2 + T3（只读现有行，不依赖 `ensure`），T1 随 DEV-56 合入后开启；不为此发明临时生成逻辑。

## 16. Definition of Ready 与交接

- [x] Problem + Evidence 有来源与标签
- [x] 提醒类型、触发规则、去重键、文案、开关、默认值、保存位置、生效方式已定
- [x] 通道不可用 / 被拒 / 无数据三类状态的文案与可执行操作已定
- [x] 验收标准（AC-R-01..14）可观察、可测试
- [x] 成功指标 + guardrail + 仅本地埋点方案已定
- [x] Non-goals 非空
- [x] 设计依赖已识别：**@doop 设计基线先行**（新用户可见面）

**交接顺序：** @doop 设计基线（Reminders 分组、浏览器状态行 7 态、Activity 错误态/关闭态）→ @valve 契约先行实现（`notifications` 表、两个端点、偏好合并、API 测试）→ @palette 实现 `Preferences.vue` / `Activity.vue`、浏览器通道逻辑、7 locale 文案，并把 `e2e-m3b.mjs` 的 D-8 XFAIL 守卫转正为 PASS 断言 → @filter 复验 `AC-PLN-09` / `AC-SET-07` → @merge 就绪判定 → Operator 合并。

**依赖与边界：**
- 与 DEV-56（D-10）共用 `ensure()`：T1 依赖其墓碑修复（inferred）。
- 与 DEV-58（D-7）共用 `zoneFor(store)`：本规格不实现时区设置，时区来源变更后自动沿用。
- 与 DEV-54 的 `e2e-m3b.mjs` D-8 守卫、`AC-SET-07` 同口径；`docs/architecture/self-hosted-web.md:275`（Phase 3 通知已读端点）与本规格的 `POST /notifications/:id/read` 一致。
- 本 PR 只新增本规格文件；不改产品代码、不改视觉、不改测试。
