# M1 Overlay 设计基线：登录页、自托管标识与限制态

| 项 | 值 |
|---|---|
| Issue | DEV-40（父 [DEV-33](mention://issue/01a2a1c9-00b1-70b5-8ee7-2a4702e1c712)） |
| 适用实现 | DEV-41（@palette，Stage 5 / Wave 2） |
| 状态 | Baseline v1 · 2026-12-23 |
| 设计基准 | `apps/companion/exported/` 官方组件、令牌与文案（不改、不重设计） |
| 关联依据 | [ADR-001](../adrs/001-self-hosted-web-architecture.md)、[PRD](../product/bilimind-self-hosted-web-prd.md)、[验收标准](../product/bilimind-self-hosted-web-acceptance-criteria.md)（AC-UI-06/08、AC-SU-01/02/13/14、AC-MET-01、AC-DATA-09） |
| 范围 | 4 个 M1 overlay 表面：`/login` 登录页 · 自托管标识与许可证 · `Build from a folder` 不可用态 · 设置内本地日志查看/导出 |
| 不做 | 不写实现代码；不改 `exported/`；不引入新视觉语言；不新增设计令牌；不做 Doop 画布（本基线是组件/令牌映射，不是新视觉稿） |

**证据标签：** `verified` = 已读源码或已计算；`inferred` = 由已读代码推断；`assumed` = 依赖并行 issue（DEV-39）尚未公布的契约，实现时必须按 @valve 的契约调整。文中路径若无前缀，均相对仓库根目录。

---

## 1. 范围、约束与设计原则

### 1.1 不变量（verified）

1. **`exported/` 只读。** `apps/companion/README.md:25` 写明 `exported/` 是单向导出，"Don't edit: the next export overwrites it"；`scripts/merge.mjs:8-11` 将 `exported/` 与 `overlay/` 合并到 `merged/`，同名路径 `overlay/` 覆盖 `exported/`，新路径直接合入。
2. **新界面全部落 `overlay/`。** 现有先例：`overlay/app/pages/app/settings.vue`、`overlay/app/companion/folder.ts`、`overlay/app/error.vue`。
3. **令牌是唯一颜色来源。** 组件层只用语义令牌（`bg-surface`、`text-text-muted`、`border-border-rule`、`bg-danger-soft` 等）；light/dark 两套值在 `exported/app/assets/css/main.css:78-250`（light）与 `:280-360`（dark）；不写裸 hex。`main.css` 顶部注释（`:1-43`）说明了这一约定。
4. **文案走 locale 文件。** 新文案不能写进 `exported/i18n/locales/*`；改为在 overlay 新增独立 area 文件 `overlay/i18n/locales/<code>/selfhosted.json`——`exported/app/utils/i18n.ts:104-114` 用 glob（`../../i18n/locales/*/*.json`）按文件名注册 namespace，新 area 无需改任何代码即可被 `t('selfhosted.…')` 读取（verified）。`fallbackLocale` 为 `en`（`exported/app/plugins/05.i18n.ts:24-25`）。
5. **官方组件优先，不重画。** 用 `Ui*` 与 `Shell*` 组件组合；只有官方组件无法表达的状态（菜单行内的"不可用"标记）才在 overlay 做最小同名覆盖。

### 1.2 设计原则（本基线的取舍）

- **层级先于装饰。** 每屏只有一个主操作：登录页 = `Sign in`；文件夹解释弹层 = `Got it`（`Upload files` 为次操作）；日志页 = `Export logs`（低强调，查看是主任务）。
- **诚实状态。** M1 cut line 不隐藏、不假装：`Build from a folder` 入口保留并说明不可用；本地日志只陈述本地记录，不暗示云端。
- **渐进披露。** 单用户登录不显示注册、找回密码等不存在的能力；日志页 M1 不做筛选器与图表，只做列表 + 导出。
- **主题归属。** 登录页是应用表面，调用 `useAppTheme()`（同 `exported/app/pages/sandbox.vue:97-99`），遵循用户已选的 light/dark/system 主题与 `theme-color`。理由：本仓库可直接复用的只有应用令牌（暗色有对应值），而官方 hosted 登录页的 cobalt 版式不在 `exported/` 内、无源码可对照。这是 taste + 证据的取舍，不是对官方登录页的像素声明。
- **零新令牌。** 本基线全部使用既有令牌与工具类（`t-head`、`t-body`、`num` 等）。

---

## 2. 基础约定：令牌、字体、断点、焦点、动效

### 2.1 关键令牌（verified，`exported/app/assets/css/main.css`）

| 用途 | 令牌 | Light（行号） | Dark（行号） | 使用场景 |
|---|---|---|---|---|
| 页面底色 | `--bg` | `#f3efe6`（:78） | `#131312`（:280） | 登录页外层 |
| 卡片/面板 | `--surface` | `#fffefb`（:80） | `#1e1e1c`（:281） | 登录卡片、日志行容器 |
| 静默面 | `--surface-mute` | `#faf8f2`（:90） | `#232321`（:286） | `UiTextField` 输入底、提示块 |
| 主文字 | `--text` | `#1f1c17`（:122） | `#f3eee4`（:298） | 标题、值 |
| 正文 | `--text-body` | `#38332b`（:124） | `#ddd6ca`（:299） | 段落 |
| 辅助 | `--text-soft` / `--text-muted` | `#615a50` / `#6f685d`（:130） | `#b3ab9e` / `#9a9387`（:302） | 说明、元数据 |
| 淡文字 | `--text-faint` | `#958e82`（:132） | `#7d776c`（:303） | **仅非必要装饰**（见 §8.3 对比度） |
| 分隔线 | `--border-rule` | `rgb(31 28 23 / 0.06)`（:112） | `rgb(240 238 232 / 0.065)`（:295） | 列表分隔 |
| 输入框边 | `--border-field` | `rgb(31 28 23 / 0.18)`（:110） | `rgb(240 238 232 / 0.19)`（:294） | `UiTextField` |
| 品牌/焦点 | `--brand` / `--brand-line` | `#2d64b8`（:140） | `#8fb6f7`（:308） | `:focus-visible` 轮廓（`:579-583`）、链接、输入聚焦环 |
| 主操作（ink） | `--inverse` / `--on-inverse` | `#1f1c17` / `#fffdf8`（:240-242） | `#f3eee4` / `#1a1814`（:357-359） | `UiBtn variant="primary"` |
| 强调（lime） | `--accent` / `--on-accent` | `#ffe27a` / `#1f1c17`（:155-159） | `#f4d265` | **不用于 M1 新表面主按钮**（app 内保留给消费/新建操作，`Btn.vue:12-19`） |
| 危险 | `--danger` / `--danger-text` / `--danger-soft` / `--danger-line` | `#c4452f` / `#a8381f` / `#fde4dc` / `#f6c9bc`（:189-195） | `#f07a62` / `#f59a85` / `#2f1a15` / `#4f2b22`（:336-339） | 错误提示、失败徽标 |
| 成功/警告 | `--success-*` / `--warn-*` | `#2f7a47` / `#9a6512` 等 | `#8fd6a5` / `#f2cd5c` 等 | 仅作状态点缀；见 §8.3 |
| 抬升阴影 | `--shadow-card` / `--shadow-raised` / `--shadow-pop` | `:220` / `:221` / `:225` | `:348` / `:349` / `:351` | 卡片 / 登录卡片 / 菜单与弹层 |
| 圆角 | `--radius-xl: 18px`（:473）、`--radius-2xl: 22px`（:474）、`--radius-3xl: 28px`（:475） | — | — | `UiCard` 圆角、`UiModal` `rounded-[26px]`、`UiSheet` `rounded-t-[28px]` |

### 2.2 字体与字号（verified）

- 字体族：`--font-display` = Bricolage Grotesque（标题、品牌字）；`--font-body` / `--font-sans` = Figtree（正文）；`--font-mono` = Geist Mono（`num` 数字、时间、金额）。定义见 `main.css:458-470`（`--font-sans` / `--font-mono`）与 `:1302-1312`（`--font-display` / `--font-body`）。
- 工具类：`.t-head`（`main.css:1387-1392`，display 600，字距 -0.025em）、`.t-body`（`:1354-1357`）、`.num`（`:660-664`，mono + tabular-nums）。
- 沿用既有页面的字号节奏：页面标题 `t-head text-[28px] min-[900px]:text-[36px]`（`overlay/app/pages/app/settings.vue:24`）；卡片/弹层标题 `t-head text-[19px]`（`UiModal.vue:104`）；小节标题 `text-[16px] font-semibold`（`Preferences.vue:98`）；正文 `text-[14px]`–`text-[15px]`；辅助 `text-[12.5px]`–`text-[13px]`。

### 2.3 断点（verified）

| 名称 | 宽度 | 依据 |
|---|---|---|
| 手机 | 320–639px（验收重点 ≤430px） | `sm` = 640px；`useIsPhone` 判定 `< 1024px`（`exported/app/composables/useIsPhone.ts:17`） |
| 平板 | 768–1024px | `md` / `lg`（`lg` = 1024px，侧栏与底部导航切换线：`layouts/companion.vue:258`、`BottomNav.vue:117`） |
| 桌面 | ≥1280px | `xl`（三栏停靠线 `layouts/companion.vue:425`）；验收口径 AC-UI-03 为 ≥1280 / 768–1024 / ≤430 |

`min-[900px]:` 用于设置页的纵向间距（`settings.vue:23`）；新表面沿用，不新造断点。

### 2.4 焦点与动效（verified）

- 全局焦点可见：`main.css:579-583` `:focus-visible { outline: 2px solid var(--brand); outline-offset: 2px; border-radius: var(--radius-xs); }`——`UiBtn` 未单独写 ring，依赖此全局规则；不要在新表面用 `outline-none` 覆盖掉它。
- 输入框聚焦：`UiTextField.vue:96-99` 使用 `focus-within:border-brand` + `focus-within:shadow-[0_0_0_4px_var(--brand-line)]`；错误态为 `border-danger` + `--danger-soft` 环。
- 动效：150–200ms 过渡；`motion-reduce:transition-none`（如 `Preferences.vue:116`）；`UiToast` 进入 200ms / 离开 150ms（`Toast.vue:40-45`）。动效不得承载唯一信息，`prefers-reduced-motion: reduce` 下全部可用。

---

## 3. 逐屏组件与令牌映射总表

| 屏 / 表面 | 落点文件（均 `overlay/`） | 复用官方组件（`exported/`） | 主要令牌 / 工具类 | 文案来源 |
|---|---|---|---|---|
| 1. `/login` | `app/pages/login.vue`（新） | `UiCard` `UiTextField` `UiBtn` `UiBrandMark` `UiBadge` `UiIcon`；`useAppTheme` `useAuth` `useApi` `useToast` | `bg-bg` `bg-surface` `text-text` `text-text-muted` `border-danger-line` `bg-danger-soft` `text-danger-text` `--shadow-raised` `t-head` | 复用 `auth.login.*`（7 语言已有）+ 新 `selfhosted.login.*` |
| 2. 自托管标识与许可 | `app/pages/login.vue` 页脚；`app/components/companion/selfhosted/Notice.vue`（新）；`app/pages/app/settings.vue`（改，Preferences 下方） | `UiIcon`；`settings.vue` 既有布局；`Preferences.vue` 视觉节奏（不改该文件） | `border-border-rule` `text-text-muted` `text-text` `underline underline-offset-4` | 新 `selfhosted.identity.*` |
| 3. 文件夹不可用态 | `app/components/companion/ai/AttachMenu.vue`（最小同名覆盖）；`app/companion/folder.ts`（改） | `UiModal` `UiSheet` `UiBadge` `UiIcon` `CompanionIcon`（菜单行既有结构） | `bg-surface-sunken` `text-text-muted` `text-text-dim` `shadow-pop` `border-border-rule` | 菜单行既有英文标题 + 新 `selfhosted.folder.*` |
| 4. 设置 → Local logs | `app/pages/app/settings.vue`（改：加第 4 个 tab）；`app/components/companion/settings/LocalLogs.vue`（新） | `UiBtn` `UiBadge` `UiEmptyState` `UiSkeleton` `UiIcon` `UiToast`；`useApi` `useToast` `fmtDate`/`fmtRelative` | `divide-y divide-border-rule` `border-y` `t-head` `num` `text-text-muted` | 新 `selfhosted.logs.*` + 复用 `common.retry` |

**不新增文件到 `exported/`，不新增设计令牌。** 新 i18n 文件：

```
apps/companion/overlay/i18n/locales/{en,ru,uz,es,pt,fr,tr}/selfhosted.json
```

> 说明：`exported/i18n/locales/*/auth.json` 已有登录页 7 种语言文案（`auth.json:13-27`），可直接复用；`en` 为权威文本。非 `en` 语言 M1 至少提交 `selfhosted.json`（值可为英文，靠 `fallbackLocale: 'en'` 保证不显示 key 名），翻译在后续 slice 补齐。

**应用外壳不变：** 设置页（`/app/settings`）继续运行在导出布局 `layouts/companion.vue` 内——侧栏 `ShellRail`/`CompanionShellSidebar`、桌面 46px 头部、手机 52px 顶栏与 `ShellBottomNav`、`ShellAccountMenu`、`ShellThemeSwitch` 均不改（`layouts/companion.vue:238-433`）。`/login` 不加载该布局，也没有自己的导航壳（§4.3）。

---

## 4. 屏 1：`/login` 登录页

### 4.1 路由、进入与离开（verified）

| 行为 | 机制 | 证据 |
|---|---|---|
| 未登录访问受保护路由 → `/login?next=<fullPath>` | 全局路由守卫 | `exported/app/middleware/auth.global.ts:124-154`（重定向 `:151-153`）；`/login` 在 `PUBLIC_ROUTES`（`:31`） |
| 已登录访问 `/login` → `next` 或 `/app` | 同上 | `auth.global.ts:135-148`；`overlay/app/institution/place.ts:12` `homeFor` 恒返回 `/app` |
| 会话中 401 → 清 cookie → `/login?next=<当前路径>` | `useApi` 拦截器；`/auth/*` 自身 401 不跳转，留在表单内报错 | `useApi.ts:132-148`、`:286-300`；cookie 名 `bilimind_token`（`:90`） |
| 登录成功 | `useAuth.login({ email, password })` → `POST {apiBase}/auth/login` → `applySession` 写 token cookie 与 `useState` | `useAuth.ts:115-118`、`:203-210`、`:220-224` |
| 退出 | `useAuth.logout()` → `POST /auth/logout` → `clear()` → `navigateTo('/login')` | `useAuth.ts:252-284`；入口在 `ShellAccountMenu.vue:220-232`（桌面）与 `:269-280`（手机 sheet） |

Web 构建下 `apiBase` 为相对 `/api`（DEV-39 负责环境变量覆盖；当前默认 `app://bilimind/api` 见 `nuxt.config.ts:33`），所以浏览器请求为 `POST /api/auth/login`。

**路由文件：** `overlay/app/pages/login.vue`，`definePageMeta({ layout: false })`（仓库 `exported/app/layouts/` 只有 `companion.vue`、`workspace.vue`，无 `default` 布局；先例 `exported/app/pages/sandbox.vue:24`）。页面自身调用 `useAppTheme()`。

### 4.2 接口依赖（assumed，取决于 DEV-39 契约）

- 请求体：`LoginPayload { email: string; password: string }`（`useAuth.ts:115-118`，verified）；`useAuth.login()` 原样 POST（`:220-224`）。
- 成功响应：`AuthSession { token, user, organization, subscription }`（`:107-113`）。`token` 写入 `bilimind_token` cookie（`maxAge` 30 天、`sameSite: 'lax'`、`path: '/'`，`useApi.ts:101-110`）。
- 失败：**401** = 凭据错误（`/auth/*` 不触发跳转，`useApi.ts:133`）；**429** = 限速（若响应头 `Retry-After` 存在则用它计算倒计时，否则显示静态提示）；**422** = 校验（`ApiError.errors` 字段错误）；**5xx** = 服务错误；**status 0** = 网络不可达（`useApi.ts:47-49`、`:150-175`）。
- **单用户标识字段（assumed）：** `LoginPayload.email` 为必填。默认基线显示 `Email or username` + `Password` 两个字段，由 @valve 的 `POST /api/auth/login` 校验（单用户账号的标识由部署配置）。若 @valve 确认只校验密码，则折叠为单 `Password` 字段，请求体 `email` 发送部署常量——版式与状态不变（见 §4.9 条件项）。这是唯一会改变字段数量的依赖，必须在 DEV-41 开工前与 DEV-39 评论中的契约对齐。

### 4.3 版式与组件映射

```
┌──────────────────────────── bg-bg / text-text ────────────────────────────┐
│  [main: flex-1 居中]                                                      │
│      ┌──────────── UiCard max-w-[420px] bg-surface shadow-raised ───────┐ │
│      │  (UiBrandMark size-10)  BiliMind   [UiBadge: Self-hosted]       │ │
│      │  h1.t-head  Welcome back.                                     │ │
│      │  p.text-text-muted  Sign in to pick up your courses…            │ │
│      │  [next 提示条：仅当存在安全 next]  Sign in to continue where…   │ │
│      │  [表单级错误 alert：role="alert" bg-danger-soft]  ⚠ …          │ │
│      │  UiTextField  Email or username   (size=lg, autocomplete=username)│
│      │  UiTextField  Password            (size=lg, current-password)   │ │
│      │  [UiBtn primary lg block]  Sign in                              │ │
│      │  p.text-[12.5px] text-text-muted  This instance has one account…│ │
│      └────────────────────────────────────────────────────────────────┘ │
│  [footer: 自托管来源与 AGPL-3.0（见 §5）]                                 │
└───────────────────────────────────────────────────────────────────────────┘
```

| 元素 | 组件 / 类 | 说明 |
|---|---|---|
| 根 | `div.min-h-dvh.flex.flex-col.bg-bg.text-text` + `useAppTheme()` | 不挂 `companion` 布局；无侧栏、底部导航、助手 |
| 主区 | `main.flex.flex-1.items-center.justify-center.px-5.py-10.max-sm:px-4.max-sm:py-8` | 平板/桌面居中，不拉宽卡片 |
| 卡片 | `UiCard pad="lg"` + `class="w-full max-w-[420px] shadow-[var(--shadow-raised)]"` | `UiCard` 自带 `rounded-xl`（18px）、`bg-surface`、`border-border`（`Card.vue:20-58`）；`pad="lg"` = `p-5 sm:p-6` |
| 品牌行 | `UiBrandMark class="size-10"` + `span.font-display.text-[20px].font-semibold.tracking-[-0.025em]` "BiliMind" + `UiBadge tone="outline" size="xs"` `t('selfhosted.badge')` | `UiBrandMark.vue:11-21`；`UiBadge.vue:18-65` |
| 标题 | `h1.t-head.text-[28px].sm:text-[32px]`，文本 `t('auth.login.title')` | 复用官方 key："Welcome back."（`auth.json:15`） |
| 副标题 | `p.mt-1.text-[14.5px].leading-relaxed.text-text-muted`，`t('auth.login.sub')` | "Sign in to pick up your courses where you left them." |
| 身份/用户名输入 | `UiTextField v-model="email" :label="t('auth.login.emailOrUsername')" size="lg" autocomplete="username" :placeholder="t('auth.login.emailPh')"` | `TextField.vue:3-25`；`size="lg"` = `h-12`（48px，≥44px 目标） |
| 密码输入 | `UiTextField v-model="password" type="password" :label="t('auth.login.password')" size="lg" autocomplete="current-password" :placeholder="t('auth.login.passwordPh')" :required="true"` | 内置显示/隐藏按钮：`aria-pressed` + `ui.showPassword`/`ui.hidePassword`（`TextField.vue:148-160`，7 语言已有） |
| 表单级错误 | `p/div role="alert"`，`flex items-start gap-2 rounded-[12px] border border-danger-line bg-danger-soft px-3 py-2 text-[12.5px] text-danger-text` + `UiIcon name="alert" :size="14"` | 与 `ApiKeys.vue:245-253` 同款（verified） |
| 提交按钮 | `UiBtn type="submit" variant="primary" size="lg" block :loading="submitting" :aria-busy="submitting || undefined"`，`t('auth.login.signIn')` | `Btn.vue:44,60,106-115`：`lg` = 44px 高； `loading` 显示旋转 `loader` 且 `aria-busy` |
| 单用户说明 | `p.text-[12.5px].leading-relaxed.text-text-muted`，`t('selfhosted.login.singleUser')` | 不渲染注册/忘记密码链接（§4.5） |
| 页脚 | 见 §5.1 | 与卡片同宽 `max-w-[420px]`，底部留 `pb-[max(1.5rem,env(safe-area-inset-bottom))]` |

**输入属性细节：** 用户名输入加 `autocapitalize="none" spellcheck="false"`（`UiTextField` 透传 `autocomplete`，其余走 attrs）；`novalidate` 放表单上，用自定义错误文案（同 `ApiKeys.vue:240`）；`autofocus` 给第一个空字段。默认基线不预设用户名值；若采用 §4.2 的单字段折叠，则 `autofocus` 给密码字段。

### 4.4 状态清单（登录）

| 状态 | 触发 | 界面与文案 | 焦点 / 读屏 | 行为 |
|---|---|---|---|---|
| 默认 | 打开 `/login` | 空表单；卡片标题、副标题、单用户说明；`Sign in` 可点（不禁用空表单） | 自动聚焦第一个空字段；`h1` 为 `auth.login.title` | `document.title` 用 `auth.login.seoTitle`（"Sign in · BiliMind"） |
| 校验（空） | 提交且字段为空 | 对应 `UiTextField :error`：`selfhosted.login.requiredEmail`（"Enter your email or username."）/ `selfhosted.login.requiredPassword`（"Enter your password."）；不请求网络 | 聚焦第一个无效字段；`aria-invalid="true"`、`aria-describedby="<id>-error"`（`TextField.vue:30-34,121-122,170-180` 已实现） | 清除该字段错误于用户输入时 |
| 提交中 | 请求进行中 | 按钮 `loading`（内容隐形 + 旋转图标）；两个输入 `disabled`；表单不整体遮罩 | 按钮 `aria-busy="true"`；`sr-only` `role="status"` 文本 `selfhosted.login.working`（"Signing in…"） | 忽略重复提交（`if (submitting) return`） |
| 凭据错误（401） | 服务端 401 | 表单级 `role="alert"`：`t('auth.login.mismatchError')`（"Those sign-in details do not match."，7 语言已有） | 读屏播报 alert；焦点移到密码字段并全选（或 alert 内首个可聚焦元素） | 保留输入值；不区分"账号不存在"与"密码错误"（单用户也不泄露） |
| 限速（429） | 服务端 429 | 表单级 `role="alert"`：`selfhosted.login.rateLimited`（"Too many attempts. Wait a moment and try again."）；若可得剩余秒数，附 `selfhosted.login.retryIn`（"Try again in {n}s."） | alert 播报；按钮 `disabled` 至倒计时结束 | 倒计时期间禁止提交；归零后自动恢复可用 |
| 网络错误（status 0） | 实例不可达 | 表单级 `role="alert"`：`selfhosted.login.network`（"Can't reach this BiliMind instance. Check your connection and try again."） | alert 播报 | 可直接再次提交重试；不跳转、不清空输入 |
| 服务错误（5xx / 419） | 服务端错误或会话端点异常 | 表单级 `role="alert"`：优先用服务端 `message`（`ApiError.message`），否则 `selfhosted.login.server`（"The server hit an error. Try again in a moment."） | alert 播报 | 可重试 |
| 成功 | 200 + `AuthSession` | 按钮保持 loading 至跳转完成；不再显示表单 | 页面切换后由目标页接管焦点 | `useAuth.login()` 已写 cookie/状态；校验 `next` 后 `navigateTo(next, { replace: true })`（见 §4.6），否则 `/app` |
| 已登录访问 `/login` | 有有效会话 | 不渲染登录表单——守卫把 `/login` 重定向到 `next` 或 `/app`（`auth.global.ts:135-148`） | — | 页面 `onMounted` 无需额外处理 |
| 会话过期 / 401 中途 | 已持 token 的请求返回 401 | `handleUnauthorized` 清 cookie 与状态，跳到 `/login?next=<当前路径>`（`useApi.ts:132-148`）；登录页显示通用的"继续"提示（`next` 存在时） | 与默认态相同 | 登录后回原深链接（AC-UI-08、AC-SU-02）。**注意：** `useApi.ts` / `auth.global.ts` 均只传 `next`，不传"已过期"原因；本基线不承诺独立的"会话已过期"横幅（要区分需覆盖导出的 `useApi.ts`，不在 M1 范围） |
| 退出 | 账户菜单 `Sign out` | `useAuth.logout()` 调 `POST /auth/logout`，清 cookie/状态后跳 `/login`（`useAuth.ts:252-284`） | 落在登录页默认态，聚焦第一个字段 | 退出失败也在本地清除并跳转（`useAuth.ts:255-257`）；返回/直达受保护页被守卫拦截（AC-DATA-09） |

### 4.5 登录页不显示的内容（AC-SU-01，verified）

- 不渲染 `auth.login.forgotPassword`、`auth.login.newToBilimind`、`auth.login.createAccount` 链接：单用户实例没有自助注册（不得创建第二个账号）与邮件重置流程。若产品后续补密码重置，由 Operator 在服务器侧管理；本页只显示 `selfhosted.login.singleUser` 一句说明。
- 不显示 Google/第三方登录按钮（导出目录无该实现，且与单用户边界冲突）。
- 不显示套餐、额度、credits 等任何官方计费文案。

### 4.6 `next` 安全校验（必须实现）

`next` 来自 URL query，必须当作不可信输入：

1. 仅当 `next` 是以单个 `/` 开头的相对路径（`next.startsWith('/') && !next.startsWith('//')`）且不包含控制字符、不以 `/login`、`/register` 开头时才接受；否则回退 `/app`。
2. 跳转使用 `navigateTo(next, { replace: true })`，避免登录页留在历史栈里（返回键回到受保护页由守卫处理）。
3. 不要把 `next` 原文渲染进 DOM 文本（只用于跳转）；页面提示用固定文案 `selfhosted.login.continue`。
4. 登录成功前 `next` 不变；失败不清空 `next`。

### 4.7 键盘与焦点（登录）

- Tab 顺序：`Email or username` → `Password` → 显示/隐藏密码按钮（`UiTextField` 内）→ `Sign in` → 页脚 `Source code` 链接。无其他可聚焦元素。
- 两个输入内 `Enter` 提交表单（原生 `form @submit.prevent`）。
- 初始焦点：第一个空字段；错误后焦点到首个无效字段或 alert（见 §4.4）。
- 密码字段允许粘贴（兼容密码管理器）；`autocomplete` 正确设置以支持密码管理器（WCAG 3.3.8 Accessible Authentication 最小化认知测试）。
- 提交失败不改变键盘焦点到页面顶部；错误与对应输入通过 `aria-describedby` 关联；表单级错误用 `role="alert"`。

### 4.8 响应式（登录）

| 视口 | 布局 |
|---|---|
| 手机 320–430px | `px-4`；卡片满宽（≤420px）、`p-5`；标题 28px；按钮满宽 44px；页脚 2–3 行居中对齐，无横向滚动；底部尊重 `env(safe-area-inset-bottom)` |
| 平板 768–1024px | 卡片居中 `max-w-[420px]`、`p-6`；页脚同宽；上下留白 `py-12` |
| 桌面 ≥1280px | 同上，垂直居中；背景 `bg-bg` 保持整页，不加载 `ShellFrame` 的 14px 外框（该外框属于已登录应用壳，`Frame.vue:23-29`） |

### 4.9 条件项（开工前对齐 DEV-39 契约）

| 项 | 默认基线 | 若契约不同的处理 |
|---|---|---|
| 标识字段 | `Email or username` + `Password` | 若仅校验密码：隐藏标识字段，请求体 `email` 发送部署配置值；版式、状态、错误文案不变 |
| 限速响应 | HTTP 429；可选 `Retry-After` 秒数 | 若响应 JSON 给冷却秒数，读取同一数值；无则静态提示 |
| 登录路径 | `POST {apiBase}/auth/login`，即 `/api/auth/login` | `useAuth.login()` 使用 `useApi().post('/auth/login')`（`useAuth.ts:221`），路径由 `apiBase` 决定，无需改 UI |

---

## 5. 屏 2：自托管标识、来源与许可证（AC-UI-06、AC-SU-13）

### 5.1 登录页页脚

位置：卡片下方，同宽 `max-w-[420px]`，居中；`text-[12.5px] leading-relaxed text-text-muted`。

| 行 | 文案 key（新） | English 权威文本 | 元素 |
|---|---|---|---|
| 1 | `selfhosted.identity.footer` | "Self-hosted BiliMind — an unofficial build based on the open-source BiliMind repository." | `p` |
| 2 | `selfhosted.identity.source` / `selfhosted.identity.license` | "Source code · AGPL-3.0" | 链接 `a` → `https://github.com/bilimind/desktop`（`target="_blank" rel="noopener noreferrer"`）；"AGPL-3.0" 为纯文本或链接到同一仓库的 `LICENSE` |

样式：链接 `font-medium text-text underline underline-offset-4 hover:no-underline`（与 `Usage.vue:160-164` 同款）。

### 5.2 设置 → Preferences → About this instance

`overlay/app/pages/app/settings.vue` 是 overlay 文件（verified），可在 `active === 'preferences'` 分支中、`<CompanionSettingsPreferences />` 之后挂载新组件 `CompanionSelfhostedNotice`（`overlay/app/components/companion/selfhosted/Notice.vue`，新文件）。**不修改导出的 `Preferences.vue`。**

版式（沿用 `Backup.vue:26-32` 的尾部区块节奏）：

```
──────────────────────────────────────────────  border-t border-border-rule pt-6 mt-8
About this instance                               text-[15px] font-semibold text-text
Self-hosted, for one user. Not a BiliMind        text-[14px] leading-relaxed text-text-muted
official product or service.
Based on     BiliMind open-source repository (bilimind/desktop) ↗
License      AGPL-3.0
Version      v1.1.0
```

| 行 | key（新） | English 权威文本 | 备注 |
|---|---|---|---|
| 标题 | `selfhosted.identity.aboutTitle` | "About this instance" | `h2` |
| 说明 | `selfhosted.identity.aboutText` | "Self-hosted, for one user. Not a BiliMind official product or service." | 明确非官方（AC-UI-06） |
| Based on | `selfhosted.identity.basedOn` / `selfhosted.identity.basedOnValue` | "Based on" / "BiliMind open-source repository (bilimind/desktop)" | 链接同 §5.1 |
| License | `selfhosted.identity.license` | "AGPL-3.0" | 与仓库 `LICENSE` / `package.json:7`（`AGPL-3.0-only`）一致 |
| Version | `selfhosted.identity.version` | "Version" + `v1.1.0` | 值取自构建版本（`package.json:3` 为 `1.1.0`）；若 DEV-39 的 `/api/health` 暴露 version（assumed），优先用该值；取不到时省略该行，不显示假值 |

定义列表用 `dl.grid.grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-[13.5px]`，`dt` 用 `text-text-muted`，`dd` 用 `text-text`（同 `Preferences.vue:153-165` 快捷键表的排版）。

### 5.3 组件复用与文案单一来源

- 新建一个共享组件 `CompanionSelfhostedNotice`（`overlay/app/components/companion/selfhosted/Notice.vue`），prop `compact?: boolean`：`compact` 用于登录页脚（两行），非 compact 用于设置页（完整 `dl`）。两处共用同一组 `selfhosted.identity.*` key，避免文案漂移。这是 M1 内唯一新增的可复用展示组件，随后可进入 Storybook/Doop 组件面（系统化，不在一处写死）。
- 可选 P2 修正：`overlay/app/error.vue:15` 文案 "…it is all in the database on this computer." 在 Web 宿主下不准确，改为 `selfhosted.error.body`（"Nothing you were working on is lost: it is all on this instance."）；该文件本身就在 `overlay/`（verified），不涉及 `exported/`。
- 不宣称官方：任何 M1 新文案不得出现 "official BiliMind" / "BiliMind official service" / 订阅、额度、credits 表述；品牌名 "BiliMind" 仅用于说明来源与产品名。

### 5.4 对比度与响应式

- 说明文字用 `text-text-muted`（light 5.46:1 / dark 5.48:1，见 §8.3），**不用** `text-text-faint`（3.22:1 light）。
- 手机 320px：页脚 `text-[12.5px]` 自动换行，行宽 ≤ 卡片宽；`dl` 列在 320px 不溢出（`gap-x-4`，长值可换行；链接 `break-words`）。
- 链接具备可见焦点（全局 `:focus-visible` 轮廓）。

---

## 6. 屏 3：`Build from a folder` 不可用态（M1 cut line）

### 6.1 现状事实（verified）

| 事实 | 证据 |
|---|---|
| 入口在聊天输入框的 "+" 菜单：`{ key: 'moodle', icon: 'folder', title: 'Build from a folder', hint: 'Every answer checked against your files' }` | `exported/app/components/companion/ai/AttachMenu.vue:68`（行渲染 `:204-222` 桌面 popover；`:324-342` 手机 sheet） |
| 点击后调用 `pickFolder()`；仅当返回 truthy 时 `tray.addMoodle(folder)`；`.then` **没有 catch** | `exported/app/components/companion/ai/Composer.vue:62`、`:320-323` |
| `pickFolder()` 实现是 overlay 文件，`POST /companion/folders/pick` | `overlay/app/companion/folder.ts:5-7` |
| 无 `FolderDeps` 时 `pick()` 返回 `null`；`build()` 返回 "Building from a folder isn't available here." | `overlay/shell/src/api/lessons/folder.ts:205-211`、`:217` |
| DEV-39 的 M1 范围不注入 `folders`（`createApi` 不传 `FolderDeps`） | DEV-39 描述 §4；`docs/architecture/self-hosted-web.md:132`、PR #5 同步 |
| 其它入口：`Spending.vue:60-73` 仅在 `building_from_folder === true` 时显示停止条；M1 恒为 `false`。全库搜索 "Build from a folder" 仅 `AttachMenu.vue:68` 一处（verified） | `overlay/.../Spending.vue:60-73` |

**问题：** 现状下点击该行 → `pickFolder()` 请求失败或返回 `null` → 无任何反馈（静默失败），或产生未处理的 Promise 拒绝。正是 DEV-41 要求消除的"死按钮/静默失败"。

### 6.2 设计决策

1. **保留入口，标注不可用，激活时解释原因并给出替代路径。** 不删除该行（保留官方入口的完整外观与可发现性），不把行做成不可聚焦的 `disabled`（那样键盘用户无法知道原因）。
2. **实现落点（不改 `exported/`）：** 同名覆盖 `overlay/app/components/companion/ai/AttachMenu.vue`（overlay 胜出，`README.md:26`），只改 `ADD` 列表与行模板，其余保持与导出一致；同步改 `overlay/app/companion/folder.ts`：`pickFolder()` 在 M1 直接返回 `null`、不发网络请求（兜底，防止其它调用点触发 404 或未处理拒绝）。
3. **不新增 `moodle` 选择分支：** 覆盖后的菜单行点击不再 `choose('moodle')`，而是打开解释弹层；这样导出的 `Composer.vue:320-323` 不再被触发。

### 6.3 菜单行视觉（桌面 popover 与手机 sheet 两处）

| 元素 | 类 / 组件 | 与普通行差异 |
|---|---|---|
| 图标块 | 沿用 `tile`（`bg-surface-sunken text-text-soft`，`AttachMenu.vue:149`）+ `CompanionIcon name="folder"` | 不变 |
| 标题 | `text-[13.5px] font-medium text-text`（手机 `text-[15px]`） | 文字仍为 "Build from a folder"；不改官方标题 |
| 副标题 | **替换**为 `t('selfhosted.folder.short')`："Not available in this self-hosted version"；`text-text-muted`（普通行同色） | 原 hint "Every answer checked against your files" 不再承诺能力 |
| 尾部标记 | `UiBadge size="xs" tone="neutral"`：`t('selfhosted.folder.badge')`（"Unavailable"） | 新增；`shrink-0` |
| ARIA | 行保持 `role="menuitem"`；整行可访问名为 "Build from a folder — Not available in this self-hosted version"（把副标题纳入名称或 `aria-describedby`），并有 `aria-haspopup="dialog"` | 读屏用户在按下前即知状态 |
| 点击/回车 | 关闭菜单（桌面）/关闭 sheet（手机）并打开解释弹层 | 不发网络请求 |
| 键盘 | 保持 `AttachMenu.vue:111-128` 的 Esc / ↑↓ 行为（覆盖时保留） | — |

### 6.4 解释弹层（桌面与手机同一组件 `UiModal`）

`UiModal` 在手机自动变为底部弹层（`Modal.vue:89-95`：`mt-auto w-full rounded-t-[26px] sm:mb-auto sm:rounded-[26px]`），并已实现焦点陷阱、Esc/遮罩关闭与初始聚焦（`:21-57`）。

| 元素 | 规格 |
|---|---|
| 组件 | `UiModal v-model:open size="sm"`（`max-w-sm`，`Modal.vue:16`） |
| 标题 | `t('selfhosted.folder.title')`："Build from a folder isn't available yet"（`t-head text-[19px]`，Modal 自带） |
| 正文 | `t('selfhosted.folder.body')`："This self-hosted build cannot build a course from a folder yet. Upload files or paste text instead."（`text-[14px] leading-relaxed text-text-muted`） |
| 次操作 | `UiBtn variant="secondary"`：`t('selfhosted.folder.upload')`（"Upload files"）→ 关闭弹层并 `emit('choose', 'files')`，沿用导出的文件选择流程（`Composer.vue:316`） |
| 主操作 | `UiBtn variant="primary" autofocus`：`t('common.close')`（"Close"，复用 `common.json` 已有 key）；关闭弹层 |
| 手机布局 | footer 内包一层 `flex w-full flex-col-reverse gap-2 sm:w-auto sm:flex-row`，两个按钮 `w-full sm:w-auto`（≥44px） |
| 焦点归还 | 关闭后把焦点还给 "+" 触发器（`UiModal` 自身不归还焦点，verified `Modal.vue:48-57`）；在覆盖后的 `AttachMenu` 中记录触发元素并在关闭时 `.focus()` |
| 读屏 | `UiModal` 已设 `role="dialog" aria-modal="true"` 与 `aria-labelledby`（`:73-80`） |

### 6.5 状态清单（文件夹）

| 状态 | 触发 | 界面 | 备注 |
|---|---|---|---|
| 菜单默认 | 打开 "+" 菜单 | 行显示标题 + "Not available in this self-hosted version" + `Unavailable` 徽标 | 桌面 popover 与手机 sheet 一致 |
| 激活 | 点击/回车该行 | 菜单关闭 → 解释弹层打开；初始焦点在主操作 `Close` | 无网络请求 |
| 选择 Upload files | 弹层次操作 | 弹层关闭 → 系统文件选择器打开（`Composer.vue:316`）；焦点回输入框/触发器 | 复用既有上传流程 |
| 关闭 | `Close` / Esc / 点击遮罩 | 弹层关闭；焦点回到 "+" 按钮 | Esc 行为由 `UiModal:27` 提供 |
| 兜底 | 其它代码误调 `pickFolder()` | `folder.ts` 直接返回 `null`（不发请求、不抛错），不产生未处理拒绝 | M1 不产生 `POST /companion/folders/pick` 流量 |

---

## 7. 屏 4：设置 → Local logs（AC-MET-01 UI）

### 7.1 入口与 IA

`overlay/app/pages/app/settings.vue` 现有 3 个 section：`keys` / `spending` / `preferences`（`:9-13`），默认 `keys`（`:15`），通过 `?section=` 深链接（`:15-19`）。**追加**第 4 个 section，不改前三个顺序（减少肌肉记忆变化）：

```ts
const sections = [
  { id: 'keys', label: 'AI key' },
  { id: 'spending', label: 'Spending' },
  { id: 'preferences', label: 'Preferences' },
  { id: 'logs', label: t('selfhosted.logs.tab') }, // "Local logs"
] as const
```

- 深链接：`/app/settings?section=logs`。
- 新组件：`overlay/app/components/companion/settings/LocalLogs.vue`（`CompanionSettingsLocalLogs`），在 `active === 'logs'` 分支渲染。
- 设置页保持 `max-w-[720px] px-5 py-8 min-[900px]:py-10`（`settings.vue:23`），新内容不另起容器宽度。
- tab 导航：沿用现有 `<nav class="om-tabs …" aria-label="Settings">` 与 `aria-current="page"` 按钮（`:28-45`）；4 个 tab 在 320px 由 `om-tabs` 横向滚动（`main.css:703-710`），不换行、不挤压。

### 7.2 接口依赖（assumed，待 DEV-39 契约）

DEV-39 描述只规定"提供设置内查看与导出接口；不上传外部；结构化日志不记录 key/body"，未给路径与形状。本基线**假定**如下，@palette 必须以 @valve 在 DEV-39 评论贴出的契约为准；若形状不同，在组件边界做映射，UI 状态与布局不变：

- 列表：`GET {apiBase}/companion/logs?limit=50&before=<cursor>` → `{ items: LogRow[], next_cursor: string | null }`（`useApi().get` 会自动解包 `{ data }`，`useApi.ts:216-226,295`）。
- 导出：`GET {apiBase}/companion/logs/export` → 文件流（`Content-Disposition: attachment; filename="bilimind-logs-YYYY-MM-DD.jsonl"`，或后端等价格式）。
- 行字段：`id`、`at`（ISO 时间）、`category`（`ai` | `spend` | `backup` | `account` | `system`）、`title`（短句）、`status`（`ok` | `error`）、`model?`、`cost_usd?`。
- **导出必须带 Bearer 头：** 登录态只在 `bilimind_token` cookie 里，而 API 只认 `Authorization: Bearer`（`useApi.ts:277-278`）；普通 `<a href>` 下载不会带该头，会 401。实现必须用带 `Authorization` 头的 `fetch` 取 `Blob`，再 `URL.createObjectURL` + 临时 `<a download>` 触发下载并 `revokeObjectURL`（inferred，基于 `useApi.ts` 机制）。

### 7.3 版式与组件映射

```
Local logs                                   [UiBtn secondary icon=download] Export logs
What this instance has done: AI requests, spending, backups and account changes.
Kept on this server only.
API keys and message contents are never recorded.                         text-text-muted

[加载失败 alert / 导出失败 alert：role="alert" bg-danger-soft]

┌─ divide-y divide-border-rule border-y ─────────────────────────────────────┐
│ 14:02 · 23 Dec            Chat request · OpenRouter · deepseek-chat   $0.01 │
│ 13:58 · 23 Dec            Backup completed · local                       —  │
│ 13:40 · 23 Dec   [Failed] Key added · account                              │
└────────────────────────────────────────────────────────────────────────────┘
                                                [Load more]  (仅当 next_cursor)
```

| 元素 | 组件 / 类 | 说明 |
|---|---|---|
| 标题行 | `div.flex.items-start.justify-between.gap-3.flex-wrap`：左侧 `h2.t-head.text-[19px]` `t('selfhosted.logs.tab')` + 说明；右侧导出按钮 | 与 `Usage.vue:230-237` 的标题行节奏一致 |
| 说明 | `p.mt-1.max-w-[60ch].text-[14px].leading-relaxed.text-text-muted`："What this instance has done: AI requests, spending, backups and account changes. Kept on this server only." | `selfhosted.logs.intro` |
| 隐私声明 | `p.mt-1.text-[12.5px].text-text-muted`："API keys and message contents are never recorded." | `selfhosted.logs.privacy` |
| 导出按钮 | `UiBtn variant="secondary" icon="download"` + `:loading="exporting"`，`t('selfhosted.logs.export')`；手机 `class="w-full sm:w-auto"` 且用 `size="lg"`（44px） | 空列表时 `disabled`（附 `selfhosted.logs.exportEmptyHint` 可选，或不显示按钮只在空态显示）；导出中禁用重复点击 |
| 列表容器 | `ul.mt-4.divide-y.divide-border-rule.border-y.border-border-rule` | 同 `Preferences.vue:89`、`Usage.vue:182` |
| 行 | `li.grid.gap-1.py-3.5.sm:grid-cols-[minmax(0,1fr)_auto].sm:items-baseline.sm:gap-4`：左列标题 `text-[14px] font-medium text-text` + 元信息 `text-[12.5px] text-text-muted`（时间 `span.num`、类别、模型）；右列金额 `span.num.text-[13px]` 或失败徽标 | 手机单列：金额/徽标在第二行左对齐；桌面右对齐 |
| 类别标签 | `UiBadge size="xs" tone="neutral"`（`bg-surface-sunken text-text-soft`）或纯文本元信息 | 类别映射 `selfhosted.logs.cat.{ai,spend,backup,account,system}` |
| 失败标记 | `UiBadge size="xs" tone="danger" icon="alert"`："Failed"（`selfhosted.logs.failed`） | danger-text on danger-soft 对比度 5.32:1 light / 7.69:1 dark（§8.3）；**不用** `tone="success"` 文本做必要状态（见 §8.3） |
| 加载更多 | `UiBtn variant="ghost"` `t('selfhosted.logs.loadMore')`，`:loading="loadingMore"`；仅 `next_cursor` 存在时显示 | 追加下一页；失败转为内联错误并保留已加载行 |
| 空态 | `UiEmptyState icon="list" title="No activity yet" description="AI requests, spending, backups and account changes will appear here." size="page"` | `EmptyState.vue:7-73`（`list` 图标存在：`Icon.vue:118`） |
| 加载骨架 | `UiSkeleton` × 4 行（`h-12 w-full rounded-xl`），容器 `aria-hidden` + 外层 `role="status"` "Loading…" | 同 `ApiKeys.vue:137-147` |
| 加载失败 | 居中块：`p.t-head text-[16px]` "Your local logs didn't load." + 原因（`ApiError.message`）+ `UiBtn variant="primary"` `t('common.retry')`；容器 `role="alert"` | 仿 `layouts/companion.vue:389-408` 的失败块 |
| Toast | `useToast()`：导出成功 `success` `selfhosted.logs.exported`；导出失败 `error` `selfhosted.logs.exportFailed` | `Toast.vue` 挂载在 `app.vue:25`；同时保留内联 `role="alert"` 供读屏与不走 toast 的场景 |

### 7.4 状态清单（Local logs）

| 状态 | 触发 | 界面 | 行为 |
|---|---|---|---|
| 加载中 | 进入 tab / 首次获取 | 4 行 `UiSkeleton` | 不阻塞 tab 切换；离开页面可中止（`AbortSignal`） |
| 空 | 返回 `items: []` | `UiEmptyState`（`selfhosted.logs.emptyTitle` / `emptyBody`）；导出按钮 `disabled` | 隐私说明仍显示 |
| 有数据 | 返回 ≥1 行 | 列表按时间倒序；行含时间、标题、类别、模型（有则显示）、金额（有则显示）、失败徽标（status=error）；有 `next_cursor` 显示 `Load more` | "Load more" 追加，不重置滚动位置 |
| 加载更多失败 | 下一页请求失败 | 列表底部内联 `role="alert"`：`selfhosted.logs.loadMoreFailed` + 重试按钮；已加载行保留 | 可重试 |
| 加载失败 | 首次请求失败 | 错误块 + `Try again`（`common.retry`），`role="alert"` | 重试重新请求 |
| 导出中 | 点击 `Export logs` | 按钮 `loading`（旋转图标）、禁用；`aria-busy="true"`；文本可换成 `selfhosted.logs.exporting` | 完成后恢复 |
| 导出成功 | 文件已生成 | 浏览器下载文件；toast `success`："Log file downloaded."；按钮恢复 | 不离开设置页 |
| 导出失败 | 网络/5xx/401 | 内联 `role="alert"`：`selfhosted.logs.exportFailed`（"The log file couldn't be made. Try again."）+ 可选 toast error；按钮恢复可重试 | 401 由 `useApi` 机制跳 `/login?next=…`（若用带 Bearer 的 fetch 实现，需手动处理 401：清 cookie 并跳登录，语义同 `handleUnauthorized`） |
| 401 过期 | 列表请求 401 | `useApi` 清 cookie 并跳 `/login?next=/app/settings?section=logs` | 登录后回到 Local logs |

### 7.5 时间、数字与本地化

- 时间：`fmtDate(row.at, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })` 或 `fmtRelative(row.at)`（均在 `exported/app/utils/i18n.ts:173-209`，按当前语言与时区）；悬停/标题可选 ISO 原值。
- 金额：`row.cost_usd` 用 `fmtMoney` 或同 `Spending.vue:45` 的规则（小于 `$0.01` 显示 `<$0.01`），`span.num`。
- 长文本：标题 `min-w-0 break-words`；320px 不横向滚动。
- 新 key 全部在 `selfhosted.json`；`en` 为权威文本。

---

## 8. 三端响应式与无障碍规范

### 8.1 三端检查矩阵

| 表面 | 手机 320–430px | 平板 768–1024px | 桌面 ≥1280px |
|---|---|---|---|
| `/login` | 卡片满宽 `p-5`，按钮满宽 44px，页脚换行居中，底部安全区，无横向滚动 | 卡片居中 `max-w-[420px]`，`p-6` | 同平板，垂直居中；不加载应用外框 |
| 自托管标识 | 登录页脚 2–3 行；设置内 `dl` 可换行 | 同左 | 同左；设置内容受 `max-w-[720px]` 约束 |
| 文件夹不可用 | 手机 sheet 菜单行 → `UiModal` 底部弹层，按钮纵向满宽 | `UiModal` 居中弹层（≥640px 起） | 桌面 popover 菜单行 → 居中弹层 |
| Local logs | 单列行（元信息在标题下，金额/徽标换行）；导出按钮满宽 44px；tab 横向滚动 | 双列行；导出按钮 `auto` 宽 | 双列行；内容 `max-w-[720px]` 居中 |

验收视口：320、390、430、768、1024、1280、1440。每个视口验证：无横向滚动（`document.documentElement.scrollWidth <= innerWidth`）、主操作不被遮挡、所有可点目标在手机上 ≥44×44px（WCAG 2.5.8 最低 24px，项目取 44px 最佳实践）。

### 8.2 键盘与焦点管理

| 表面 | Tab 顺序 | 初始焦点 | 错误/弹层焦点 | 返回焦点 |
|---|---|---|---|---|
| `/login` | 用户名 → 密码 → 显示/隐藏 → `Sign in` → 页脚链接 | 第一个空字段 | 首个无效字段 / 表单级 alert | 页面跳转后由目标页处理 |
| 文件夹弹层 | 弹层内焦点陷阱（`UiModal:26-46`） | 主操作 `Close`（`autofocus`） | Esc / 遮罩关闭 | 关闭后回到 "+" 触发按钮 |
| 设置 tabs | 现有按钮顺序；Tab 可逐个聚焦 | — | — | — |
| Local logs | 导出按钮 → `Load more` → 行内无交互 | 进入 tab 不抢焦点 | 加载失败重试按钮在错误块内 | 重试后留在原位置 |

- 不对任何新控件使用 `outline-none` 而不同时提供 `focus-visible` 样式；全局规则 `main.css:579-583` 已给 2px `--brand` 轮廓。
- 弹层打开时背景不可滚动（`UiModal:48-57` 已设 `body.overflow`）。

### 8.3 对比度审计（verified，按 WCAG 2.x 相对亮度公式计算）

| 组合（浅色） | 对比度 | 判定 | 用途 |
|---|---|---|---|
| `--text` / `--surface` | 16.84:1 | AA/AAA | 标题、正文 |
| `--text-body` / `--surface` | 12.42:1 | AA/AAA | 段落 |
| `--text-soft` / `--surface` | 6.75:1 | AA | 次要正文 |
| `--text-muted` / `--surface` | 5.46:1 | AA | 说明、元数据（**M1 新表面统一用它**） |
| `--text-muted` / `--surface-mute` | 5.18:1 | AA | 静默底上的说明 |
| `--text-faint` / `--surface` | **3.22:1** | **低于 4.5** | 仅装饰，不承载必要信息 |
| `--danger-text` / `--danger-soft` | 5.32:1 | AA | 错误提示文字 |
| `--danger` / `--surface` | 4.91:1 | AA | 错误图标 |
| `--brand` / `--surface` | 5.74:1 | AA | 焦点环、链接（若用） |
| `--on-inverse` / `--inverse` | 16.70:1 | AA/AAA | 主按钮 |
| `--accent-strong` / `--accent-soft` | 6.66:1 | AA | 强调标签 |
| `--success-text` / `--success-soft` | **4.44:1** | **低于 4.5** | 导出组件 `UiBadge tone="success"` 的现有组合；M1 新表面不用它承载必要状态文字 |

| 组合（深色） | 对比度 | 判定 |
|---|---|---|
| `--text` / `--surface` | 14.44:1 | AA/AAA |
| `--text-muted` / `--surface` | 5.48:1 | AA |
| `--text-faint` / `--surface` | **3.76:1** | 低于 4.5，仅装饰 |
| `--danger-text` / `--danger-soft` | 7.69:1 | AA |
| `--brand` / `--surface` | 8.11:1 | AA |
| `--success-text` / `--success-soft` | 9.36:1 | AA |

**由此产生的硬规则：**

1. M1 新表面的说明、副标题、元信息、页脚一律 `text-text-muted` 或更深；不用 `text-text-faint`。
2. `UiTextField` 的 hint 与 placeholder 在导出组件内是 `text-text-faint`（`TextField.vue:123,142,184`，3.22:1 light）——**不要**把必要信息只放在 hint/placeholder 里；必要信息（字段标签、错误、单用户说明）用 `label` / `error` 与页面级 `text-text-muted` 文案。错误文案是 `--danger`（4.91:1），通过。
3. 成功/完成状态在 M1 新表面用文字 + 图标（`text-text` / `text-success-text` on `surface` = 5.21:1 light），或 `UiBadge tone="neutral"`；不用 `UiBadge tone="success"` 作为唯一的状态文字载体（4.44:1 不达标）；若必须使用，需把文字改为 `text-text` 并保留成功色描边/圆点。

### 8.4 语义、ARIA 与错误关联（逐项）

- **登录：** `form` 带 `@submit.prevent`；输入由 `UiTextField` 生成 `<label for>`、`aria-invalid`、`aria-describedby` 指向错误 `<p id="<id>-error">`（`TextField.vue:30-34,121-122,170-180`）；表单级错误 `role="alert"`；密码显隐按钮 `aria-pressed` + 本地化 `aria-label`（`:152-153`）；提交中 `aria-busy`；`sr-only` 状态文本 `role="status"`。
- **文件夹弹层：** `UiModal` 提供 `role="dialog" aria-modal="true" aria-labelledby`（`Modal.vue:73-80`）；菜单行 `aria-haspopup="dialog"` 且名称含"不可用"状态；解释文案为普通文本，不比颜色更依赖文字。
- **Local logs：** 列表 `ul/li`；导出按钮为 `<button>`（非链接）；加载中 `role="status"`；错误 `role="alert"`；空态为 `UiEmptyState`（内部 `h3`）；toast 容器已有 `role="status" aria-live="polite"`（`Toast.vue:37-38`）。
- **对比度、目标尺寸、reflow：** 320px 宽 / 400% 缩放不丢内容、不横向滚动（WCAG 1.4.10）；文本间距覆盖不裁剪（1.4.12）；焦点不被固定元素遮挡（2.4.11）。
- **认证无障碍（3.3.8）：** 无 CAPTCHA、无记忆题；允许密码管理器粘贴；`autocomplete` 正确。
- **会话（2.2.1）：** 会话 30 天（`useApi.ts:103-105`），无短时登出倒计时；过期后重新登录凭 `next` 回到原位置。

---

## 9. 新 i18n 键与英文权威文案（`selfhosted.json`）

以下 key 放入 `apps/companion/overlay/i18n/locales/<code>/selfhosted.json`，命名空间 `selfhosted`（glob 自动注册，`exported/app/utils/i18n.ts:104-114`）。复用已有 key 的地方不再新增。

| key | English（权威） | 使用位置 |
|---|---|---|
| `selfhosted.badge` | "Self-hosted" | 登录卡片品牌行徽标 |
| `selfhosted.login.continue` | "Sign in to continue where you left off." | 登录页，存在安全 `next` 时 |
| `selfhosted.login.singleUser` | "This instance has one account, set by its operator." | 登录卡片底部 |
| `selfhosted.login.requiredEmail` | "Enter your email or username." | 字段校验（若保留标识字段） |
| `selfhosted.login.requiredPassword` | "Enter your password." | 字段校验 |
| `selfhosted.login.working` | "Signing in…" | 提交中 `sr-only` 状态 |
| `selfhosted.login.rateLimited` | "Too many attempts. Wait a moment and try again." | 429 表单级错误 |
| `selfhosted.login.retryIn` | "Try again in {n}s." | 429 倒计时辅助文本 |
| `selfhosted.login.network` | "Can't reach this BiliMind instance. Check your connection and try again." | status 0 错误 |
| `selfhosted.login.server` | "The server hit an error. Try again in a moment." | 5xx / 419 兜底 |
| `selfhosted.identity.footer` | "Self-hosted BiliMind — an unofficial build based on the open-source BiliMind repository." | 登录页脚 |
| `selfhosted.identity.source` | "Source code" | 登录页脚 / About 链接 |
| `selfhosted.identity.license` | "AGPL-3.0" | 登录页脚 / About |
| `selfhosted.identity.aboutTitle` | "About this instance" | 设置 → Preferences 尾部 |
| `selfhosted.identity.aboutText` | "Self-hosted, for one user. Not a BiliMind official product or service." | 同上 |
| `selfhosted.identity.basedOn` | "Based on" | 同上（`dt`） |
| `selfhosted.identity.basedOnValue` | "BiliMind open-source repository (bilimind/desktop)" | 同上（链接文本） |
| `selfhosted.identity.version` | "Version" | 同上（`dt`） |
| `selfhosted.folder.short` | "Not available in this self-hosted version" | "+" 菜单行副标题 |
| `selfhosted.folder.badge` | "Unavailable" | "+" 菜单行徽标 |
| `selfhosted.folder.title` | "Build from a folder isn't available yet" | 解释弹层标题 |
| `selfhosted.folder.body` | "This self-hosted build cannot build a course from a folder yet. Upload files or paste text instead." | 解释弹层正文 |
| `selfhosted.folder.upload` | "Upload files" | 解释弹层次操作 |
| `selfhosted.logs.tab` | "Local logs" | 设置 tab 与标题 |
| `selfhosted.logs.intro` | "What this instance has done: AI requests, spending, backups and account changes. Kept on this server only." | 日志页说明 |
| `selfhosted.logs.privacy` | "API keys and message contents are never recorded." | 日志页隐私说明 |
| `selfhosted.logs.export` | "Export logs" | 导出按钮 |
| `selfhosted.logs.exporting` | "Exporting…" | 导出中（可选） |
| `selfhosted.logs.exported` | "Log file downloaded." | 导出成功 toast |
| `selfhosted.logs.exportFailed` | "The log file couldn't be made. Try again." | 导出失败 alert |
| `selfhosted.logs.emptyTitle` | "No activity yet" | 空态标题 |
| `selfhosted.logs.emptyBody` | "AI requests, spending, backups and account changes will appear here." | 空态说明 |
| `selfhosted.logs.loadFailed` | "Your local logs didn't load." | 加载失败标题 |
| `selfhosted.logs.loadMore` | "Load more" | 加载更多按钮 |
| `selfhosted.logs.loadMoreFailed` | "That page didn't load. Try again." | 加载更多失败 |
| `selfhosted.logs.failed` | "Failed" | 失败行徽标 |
| `selfhosted.logs.cat.ai` / `.spend` / `.backup` / `.account` / `.system` | "AI" / "Spending" / "Backup" / "Account" / "System" | 行类别标签 |
| `selfhosted.error.body` | "Nothing you were working on is lost: it is all on this instance." | 可选：`overlay/app/error.vue` 文案修正 |

**复用的官方 key（已有 7 语言）：** `auth.login.title`、`auth.login.sub`、`auth.login.emailOrUsername`、`auth.login.password`、`auth.login.passwordPh`、`auth.login.emailPh`、`auth.login.signIn`、`auth.login.mismatchError`、`auth.login.seoTitle`、`ui.showPassword`、`ui.hidePassword`、`common.close`、`common.retry`、`shell.signOut`、`shell.settings`、`settings.prefs.theme`、`settings.prefs.timezone`。

---

## 10. 实施清单（@palette 在 DEV-41 使用）

| # | 路径（相对 `apps/companion/`） | 动作 | 说明 |
|---|---|---|---|
| 1 | `overlay/app/pages/login.vue` | 新建 | `definePageMeta({ layout: false })`；`useAppTheme()`；`useAuth().login`；`next` 校验；所有登录状态 + 自托管页脚 |
| 2 | `overlay/app/components/companion/selfhosted/Notice.vue` | 新建 | 共享自托管标识组件（`compact` / 完整两种版式），登录页脚与设置 About 共用 |
| 3 | `overlay/app/components/companion/settings/LocalLogs.vue` | 新建 | 日志列表/空/错/加载/导出状态；导出带 Bearer 头下载 |
| 4 | `overlay/app/pages/app/settings.vue` | 修改（既有 overlay 文件） | 追加 `logs` section（第 4 个 tab）；Preferences 分支下挂 About 组件 |
| 5 | `overlay/app/components/companion/ai/AttachMenu.vue` | 同名覆盖（最小 diff） | 仅改 `moodle` 行（副标题 + `Unavailable` 徽标 + 打开 `UiModal` 解释层）；保留其余行、键盘与 ARIA 行为 |
| 6 | `overlay/app/companion/folder.ts` | 修改（既有 overlay 文件） | `pickFolder()` 在 M1 直接返回 `null`，不发 `POST /companion/folders/pick` |
| 7 | `overlay/i18n/locales/{en,ru,uz,es,pt,fr,tr}/selfhosted.json` | 新建 | §9 全部 key；`en` 权威，其他语言可先英文回退 |
| 8 | `overlay/app/error.vue` | 修改（可选 P2） | 文案改为 `selfhosted.error.body`（"on this instance"） |

**禁止事项：** 不改 `exported/` 任意文件；不新增令牌；不新增边框/阴影/圆角之外的视觉发明；不把 `next` 原文渲染进页面；不在日志 UI 展示 key、消息正文或任何凭据；不把导出的 `UiBadge tone="success"` 用作必要状态文字（§8.3）。

---

## 11. 验收对照（供 DEV-41 自查 / DEV-44 复核）

| 验收项 | 本基线落点 | 证据方式 |
|---|---|---|
| AC-SU-01 单用户登录、无第二账号路径 | §4.4、§4.5 | 走查 `/login`：无注册/忘记密码入口；错误凭据文案；`POST /api/auth/login` |
| AC-SU-02 退出 / 会话过期回目标 | §4.1、§4.4（会话过期行）、§4.6 | 退出后后退/直达被拦；`next` 回原路径；重启后会话恢复（DEV-39 后端） |
| AC-UI-08 深链接保持 / 登录后回原目标 | §4.1、§4.6 | 未登录访问 `/app/courses/<id>` → `/login?next=…` → 登录后回原地址 |
| AC-UI-06 / AC-SU-13 自托管标识、AGPL 来源、不宣称官方 | §5.1–§5.3、§9 | 登录页脚 + 设置 About 截图；文案扫描无 "official" 宣称 |
| AC-MET-01 本地日志查看/导出 | §7 | 空/有数据/导出成功/导出失败四态；导出的文件含本地记录；抓包无外发 |
| AC-SU-14 桌面与手机完成登录 | §4.8、§8.1 | 390px 与 1280px 登录/退出截图 |
| Build from a folder 不可用态（DEV-41 范围 §3） | §6 | 菜单行徽标 + 解释弹层截图；点击不发 `/companion/folders/pick`；键盘可达、焦点归还 |
| 无障碍 WCAG 2.2 AA | §8 | axe-core 扫描 0 严重项；键盘走查；对比度表复核；320px reflow |

---

## 12. 开放项与假设（标注）

| 项 | 状态 | 影响 / 获取方式 |
|---|---|---|
| `POST /api/auth/login` 是否校验标识字段 | **assumed** | 见 §4.9；读 DEV-39 契约评论后二选一，版式不变 |
| 限速响应是否带 `Retry-After`/冷却秒数 | **assumed** | 无则显示静态提示并允许手动重试 |
| 本地日志接口路径与行字段 | **assumed** | 见 §7.2；以 DEV-39 契约为准，组件边界映射 |
| `/api/health` 是否暴露版本号 | **assumed** | 无则 About 省略 Version 行（不显示假值） |
| 实例源码地址是否可配置（fork vs 上游） | **assumed** | M1 链接上游 `https://github.com/bilimind/desktop`；若后续加环境变量，只改一处链接常量 |
| 官方登录页像素对照 | unknown | 仓库无官方登录页源码（PRD §6 已标 unknown）；本基线基于 `auth.json` 文案与 `Ui*` 组件，不声称与 bilimind.com 登录页像素一致 |
| 非 `en` 的 `selfhosted.json` 翻译 | open | M1 先英文回退（`fallbackLocale: 'en'`），翻译后续补齐 |
| `overlay/app/pages/app/connect.vue:17` 仍提及 "part of bilimind.com" | open（M5 范围） | 不属 M1；留待 M5 parity 收口时统一处理 |
