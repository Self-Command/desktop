# M4 设计基线：完整设置页（官方 7 标签）、Integrations、数据管理与 AI 服务界面

| 项 | 值 |
|---|---|
| Issue | DEV-88（父 [DEV-33](mention://issue/01a2a1c9-00b1-70b5-8ee7-2a4702e1c712)） |
| 适用实现 | M4 UI 切片（@palette，Wave 2；在 @doop 基线之后） |
| 状态 | Baseline v1 · 2026-12-24 |
| 设计基准 | `apps/companion/exported/` 官方组件、令牌与文案（不改、不重设计） |
| 关联依据 | [PRD](../product/bilimind-self-hosted-web-prd.md) §6、§8；[验收标准](../product/bilimind-self-hosted-web-acceptance-criteria.md)（AC-SRC-01..07/09..12、AC-EXP-04..08、AC-SET-05/06/08/09/10/11/12、AC-HOST-04、AC-SU-09/10、AC-UI-07）；[架构方案](../architecture/self-hosted-web.md) §5、§8 Phase 1；并行契约 issue DEV-89（服务端缺口 A）、DEV-90（服务端缺口 B） |
| 前置基线 | [`m1-overlay-design-baseline.md`](m1-overlay-design-baseline.md)（M1 登录页、自托管标识、Local logs；令牌 / 对比度 / 响应式口径沿用该文 §2、§8） |
| 范围 | 完整设置页 IA（官方 7 标签 + 2 个自托管标签）：Usage · Spending · Preferences · Integrations · Account · Plan & billing · API keys · Team · Local logs；Integrations 目录与连接管理；备份 / 恢复 / 删除全部数据；自定义 OpenAI 兼容 provider；日历订阅；搜索面板状态要求 |
| 不做 | 不写实现代码；不改 `exported/`；不新增设计令牌；不声称与 bilimind.com 官方设置页像素级一致（官方设置页组件不在 `exported/`，见 §1.4）；不定义服务端契约（只列界面所需字段，契约疑问见 §13）；不做 Doop 新视觉稿 |

**证据标签：** `verified` = 已读源码或已计算；`inferred` = 由已读代码推断；`assumed` = 依赖并行 issue（DEV-89 / DEV-90）尚未公布的契约，实现时按对方的合约调整。文中路径若无前缀，均相对仓库根目录；`apps/companion/` 下的 overlay 路径为 `apps/companion/overlay/...`。

---

## 1. 范围、不变量与设计原则

### 1.1 表面清单（本基线覆盖 6 组）

| # | 表面 | 落点 tab（Web） | 主要 AC |
|---|---|---|---|
| S1 | 完整设置页 IA 与深链接 | `/app/settings?section=*` | AC-SET-08、AC-UI-08、AC-UI-04 |
| S2 | Usage（真实用量） | `usage` | AC-SET-12、AC-SU-10 |
| S3 | Integrations（目录、连接状态、连接/断开/重新授权、Sync now、失败重试、日历订阅） | `integrations` | AC-SRC-07、AC-SRC-09..12、AC-SET-05、AC-HOST-04 |
| S4 | Account（资料、备份、恢复、删除全部数据、Sign out） | `account` | AC-EXP-04..08、AC-SET-06、AC-SET-09、AC-DATA-06/10 |
| S5 | API keys（preset + 自定义 OpenAI 兼容 provider） | `keys` | AC-SET-03（不回归）、AC-SET-11 |
| S6 | Plan & billing · Team（单用户真实状态） | `plan`、`team` | AC-SET-08、AC-SU-09/10 |
| S7 | 搜索面板状态要求（只列状态与响应字段，不改官方 `SearchPalette.vue`） | —（⌘K 面板） | AC-SRC-01..03 |

### 1.2 不变量（verified）

1. **`exported/` 只读。** `apps/companion/README.md:25` 写明 `exported/` 为单向导出；`scripts/merge.mjs` 以 `overlay/` 同路径覆盖 `exported/`，新路径合入。新界面与新组件全部落 `overlay/`。
2. **令牌是唯一颜色来源。** 只用语义令牌与 `Ui*` / `Shell*` 组件；light/dark 值在 `exported/app/assets/css/main.css:78-250`（light）与 `:280-360`（dark）。不写裸 hex。
3. **文案走 i18n。** 官方 `settings.json` 与 `integrations.json` 的 key 在 7 种语言（en/es/fr/pt/ru/tr/uz）中键集合完全一致（verified，逐键比对缺失 0 / 多余 0），可直接复用：`settings.tabs.*`、`settings.usage.*`、`settings.prefs.*`、`settings.backup.*`、`settings.delete.*`、`settings.calendar.*`、`settings.assistants.*`、`integrations.*`。新文案落 `overlay/i18n/locales/<code>/selfhosted.json` 的 `selfhosted.m4.*`；**不改** `exported/i18n/locales/*`。locale 注册机制见 `exported/app/utils/i18n.ts:104-114`（文件名即 namespace）。
4. **官方组件与已验收 overlay 组件优先。** 复用 `exported/app/components/ui/{Btn,TextField,Modal,Sheet,Badge,Card,EmptyState,Skeleton,Icon,Segmented,Menu,Toast}.vue`、`exported/app/components/companion/settings/{Calendar,Backup,Assistants}.vue`、`exported/app/components/account/ApiKeys.vue`、`exported/app/components/companion/imports/QuizletModal.vue`、`exported/app/components/companion/create/IcsForm.vue`；已验收 overlay 组件 `overlay/app/components/ui/{SettingRow,Switch,StatusLine}.vue`、`overlay/app/components/companion/settings/{KeyStorage,Spending,Preferences,LocalLogs}.vue`、`overlay/app/components/companion/selfhosted/Notice.vue`。
5. **单用户真实状态。** 不伪造套餐、credits、成员、付款、订阅成功（AC-SU-09/10、AC-SET-08）。每个官方入口保留；状态真实；不能执行的动作给出明确原因；不出现假按钮（AC-UI-07）。
6. **桌面行为不回归。** 共享 overlay 同时进入桌面构建；桌面端设置保持 M1 版式与文案（§2.3）。CI `test (ubuntu-latest)` 跑 `apps/companion/test/e2e.mjs` 断言桌面 `/app/settings` 无 `Plan & billing` tab 且存在 `AI key` 按钮（`apps/companion/test/e2e.mjs:203-207`，verified）。

### 1.3 关键设计决策（取舍，带理由）

| # | 决策 | 理由 | 备选与否决 |
|---|---|---|---|
| D1 | **完整设置页只在 Web 宿主渲染**（`!isDesktopApp()`）；桌面端保持 M1 4 节（`AI key` / `Spending` / `Preferences` / `Local logs`） | 交付物是自托管 Web；CI 桌面 e2e 断言桌面设置无 `Plan & billing` 且按钮名为 `AI key`（`apps/companion/test/e2e.mjs:203-207`）；`isDesktopApp()` 在 `exported/app/companion/platform/use-platform.ts:26-28` 以 `window.bilimind.kind === 'electron'` 判定，SPA 为 `ssr: false`（`nuxt.config.ts:15`），无水合不一致 | 直接统一 7 标签会改变桌面行为并必须改桌面 e2e 断言，违反「桌面默认行为不回归」 |
| D2 | **Web 9 个 tab，官方 7 标签保持官方顺序与官方标签文案**；自托管 `Spending` 紧跟 `Usage`，`Local logs` 置末 | 官方标签与顺序来自 `settings.json:5-13`；Usage 与 Spending 都是「AI 花费」主题，相邻最顺；M1 的 `?section=spending` / `keys` / `preferences` / `logs` 深链接与已有 e2e 全部保留 | 把 Spending 折进 Usage 会弱化 AC-SET-04 明文位置「设置 → Spending」，且 M1 证据截图/测试均按独立节 |
| D3 | **官方 `Usage.vue` 不直接挂载**，以 overlay 同名覆盖实现自托管 Usage | 导出组件的 `own_key` 提示、Pro 升级卡、Credits 与 packs 区块（`exported/.../Usage.vue:94-99,104-147,229-273`）在自托管是虚假信息（AC-SU-10、AC-SET-12）；`/companion/usage` 当前返回 `own_key:true`、`credits:0`（`overlay/shell/src/api/handler.ts:429-432`） | 直接挂载会显示「Upgrade to Pro · $15/month」「Credit 0」 |
| D4 | **Integrations 用一份 overlay 静态能力清单**（`overlay/app/companion/integrations/catalog.ts`）驱动 20 条官方条目、分组、图标、能力层与动作 | 官方 hub 组件不在 `exported/`；单一来源避免 20 条 × 多处的漂移；AC-SRC-07 要求以 `integrations.json` 为准且无缺项 | 在各组件内散写条目会重复且难核对 |
| D5 | **不可用集成显式说明、不给假 Connect**；可真实使用的 10 条（3 可连接 + 7 浏览器内流程）给出真实结果 | AC-SRC-07 要求条目齐全；AC-UI-07 禁止假控件；DEV-89 明确第三方 OAuth 不在本切片 | 统一放一个禁用 Connect 按钮 = 死按钮 |
| D6 | **备份拆成「官方学习归档」+「完整备份（可恢复）」两区块**，恢复与删除只在 Account；删除在最后并做二次确认 | 官方 `Backup.vue`（`settings.backup.*`）产出 docx/md/png/xlsx/csv 学习归档（`bundle.ts:1-24`），不含上传件/设置（`bundle.ts:16-18`）；DEV-90 的服务端完整备份（DB + files/ + config/）才能满足 AC-EXP-05/06；两者用途不同必须分别命名 | 只留一个「Download everything」会让用户拿学习归档去恢复，或丢掉 AC-EXP-04 的官方格式 |
| D7 | **单用户入口显示真实状态**：Plan & billing 说明「无套餐/计费/credits」，Team 显示「1 个账号」，Preferences 的 Share 项改为诚实的单用户状态 | AC-SU-09/10、AC-SET-10 | 保留可切换但无效果的开关 = 假控件 |
| D8 | **图标不造品牌 Logo**：`UiIcon` 现有字形放进中性圆形图标块 | `exported/` 没有品牌 logo 资源，规则禁止造品牌标识 | 不放外部 logo 资产 |

### 1.4 不宣称的事项（诚实边界）

- 官方托管设置页的页面组件不在 `exported/`（只有 `settings.json`、`integrations.json` 与 5 个 settings 子组件）。本基线以官方 i18n 文案、官方子组件与 M1 已验收版式为基准，**不声称**与 bilimind.com 设置页像素级一致（`inferred`：标签、分组名、状态文案为官方原文）。
- `integrations.json` 没有「key → 分组」映射字段；分组归属由 `what` 文案与 `groups` 名称推断（§4.1，`inferred`）。
- 官方「Integrations hub」的交互（搜索、分组筛选、行内操作）由本基线定义，不是从导出源码复刻。

---

## 2. 信息架构：完整设置页（Web）

### 2.1 Tab 清单（Web，9 个）

| 顺序 | `section` id | 标签 key | 标签（en） | 官方标签 | 内容组件（`overlay/app/components/companion/settings/` 或既有） |
|---|---|---|---|---|---|
| 1 | `usage` | `settings.tabs.usage` | Usage | 是（第 1） | `Usage.vue`（overlay 同名覆盖，新自托管实现） |
| 2 | `spending` | `selfhosted.m4.tabs.spending` | Spending | 否（M1 自托管） | `Spending.vue`（既有 overlay） |
| 3 | `preferences` | `settings.tabs.preferences` | Preferences | 是（第 2） | `Preferences.vue`（既有 overlay）+ `CompanionSelfhostedNotice` |
| 4 | `integrations` | `settings.tabs.integrations` | Integrations | 是（第 3） | `Integrations.vue`（新） |
| 5 | `account` | `settings.tabs.account` | Account | 是（第 4） | `Account.vue`（新） |
| 6 | `plan` | `settings.tabs.plan` | Plan & billing | 是（第 5） | `PlanBilling.vue`（新） |
| 7 | `keys` | `settings.tabs.keys` | API keys | 是（第 6） | `KeyStorage.vue`（既有 overlay）+ `AccountApiKeys`（overlay 同名覆盖，见 §6） |
| 8 | `team` | `settings.tabs.team` | Team | 是（第 7） | `Team.vue`（新） |
| 9 | `logs` | `selfhosted.logs.tab` | Local logs | 否（M1 自托管） | `LocalLogs.vue`（既有 overlay） |

**桌面端（`isDesktopApp()` 为真）保持 4 节与 M1 文案**：`keys`（`AI key`）/ `spending`（`Spending`）/ `preferences`（`Preferences`）/ `logs`（`selfhosted.logs.tab`）；顺序与 `overlay/app/pages/app/settings.vue:10-15` 一致。默认 section：Web 为 `usage`；桌面为 `keys`（保持 M1 行为）。

- 标签按钮沿用现有 `om-tabs` 结构（`overlay/app/pages/app/settings.vue:30-47`）：`-mb-px h-10 shrink-0 border-b-2 px-3 text-[14px] font-medium`，选中 `border-ink text-text`，未选 `border-transparent text-text-muted hover:text-text`；`aria-current="page"`。320px 下 `om-tabs` 横向滚动（`main.css:703-710`），不换行。
- 切 tab 用 `router.replace({ query: { ...route.query, section: id } })`，保留其它 query（如 `open`）。
- 切换 tab 后内容区顶部不抢焦点；读屏通过按钮的 `aria-current` 获知当前页。

### 2.2 深链接与兼容（verified + 要求）

| URL | 落点 | 来源 |
|---|---|---|
| `/app/settings` | Web：`usage`；桌面：`keys` | AccountMenu（`exported/app/components/shell/AccountMenu.vue:207,257`）、palette（`palette/Palette.vue:212`） |
| `?section=usage` | Usage | `usage.ts:52`（`MORE_AI.credits`）、`Composer.vue:464`、`SidebarUsage.vue:80` |
| `?section=plan` | Plan & billing | `usage.ts:53`（`MORE_AI.pro`）、`Usage.vue:106`（不挂载） |
| `?section=keys` | API keys | `usage.ts:54`（`MORE_AI.key`）、`asker.ts:464`、`ai-error` switch |
| `?section=spending` | Spending | `asker.ts:549`（超限 switch：「Change spending limit」） |
| `?section=preferences` | Preferences | `DeadlineClass.vue:107`、`overlay/.../shell/Activity.vue:124` |
| `?section=integrations` | Integrations | `palette.ts:392`、`Classes.vue:158`、`tasks/index.vue:486`、`/app/connect` 重定向（`companion-home.global.ts:29`） |
| `?section=integrations&open=chatgpt`（或 `claude`） | Integrations + 自动打开对应条目 sheet | `usage.ts:55`（`MORE_AI.apps`） |
| `?section=account`、`?section=team` | Account / Team | 本基线新增；无已知外部调用方 |
| `?section=logs` | Local logs | M1 e2e（`apps/web/test/e2e-m1.mjs:134-154`） |
| 未知 `section` | 回退默认（Web `usage` / 桌面 `keys`），不显示空白 | — |

- 所有 tab 状态必须可由 URL 复现（刷新/新设备保持一致），符合 AC-UI-08。
- `open` 只对 `integrations` 生效；sheet 关闭时用 `router.replace` 移除 `open`（保留 `section`）。

### 2.3 平台门控（D1，必须实现）

```ts
// 说明性伪代码，不是实现
const full = computed(() => !isDesktopApp())   // imported from '~/companion/platform'
```
- `isDesktopApp()` 来自 `exported/app/companion/platform/use-platform.ts:26-28`（检查 `window.bilimind?.kind === 'electron'`，在 `platform/use-platform.ts:15-19` 也导出）。
- 桌面端：`sections` 与模板保持 M1 现状（含硬编码标签 `AI key` / `Spending` / `Preferences`），不改 `KeyStorage.vue` 与 `Spending.vue` 的既有文案（e2e 断言依赖，见 §15.1）。
- Web 端：9 tab 布局；`keys` 标签显示官方 `settings.tabs.keys` = "API keys"。
- 门控只影响设置页布局与标签；共享子组件（Integrations/Account 等）只在 Web tab 内可达，无需再分支。

### 2.4 入口链路检查（给 @filter / @palette 走查）

- 超限错误 switch（`asker.ts:549`）→ `?section=spending` → Spending 节可见并含 "daily limit" 文案（保持 `e2e-m2-nonchat-ai.mjs:610-613`）。
- 无 key 提示（`asker.ts:464`）→ `?section=keys` → API keys 节 `In use`/添加表单。
- 今日/计划等链接 `?section=integrations` 与 `/app/connect` → Integrations 目录（不再是未知 section 回退到 keys）。
- `MORE_AI.apps` → `?section=integrations&open=chatgpt` → 打开 ChatGPT 条目 sheet（不可用说明，§4.9）。
- `DropBar.vue:304` 的 `/account?section=plan` 指向不存在的 `/account` 路由（`exported/app/pages` 无 `account` 目录，verified）——残留 hosted 链接，不在 M4 范围，记入开放项（§16）。

---

## 3. 屏 1：Usage（真实用量，AC-SET-12、AC-SU-10）

### 3.1 数据需求与接口假设（assumed，取决于 DEV-89）

现有 `/companion/usage` 返回占位（`handler.ts:429-432`）：
`{ session:{percent:0,resets_at:null}, week:{...}, credits:0, credits_expire_at:null, on:[], own_key:true, plan:'local', packs:[] }`。
导出的 `Usage` 类型见 `exported/app/companion/usage.ts:29-44`。自托管 Usage 组件需要真实金额与分布（AC-SET-12），**假定** DEV-89 在 `/companion/usage` 上返回（或新增字段）：

| 字段 | 类型 | 必需 | 说明 |
|---|---|---|---|
| `plan` | `'local'` | 是 | 标识自托管 |
| `own_key` | `true` | 是 | 保持 `true`，使导出 `SidebarUsage.vue:62` 不渲染套餐额度条（避免假限额） |
| `today_usd` | number（USD） | 是 | 与 `GET /companion/spending` 的 `today_usd` 同源同值（`spend.ts:68`） |
| `week_usd` | number（USD） | 是 | 「本周」合计；窗口定义待 DEV-89 明确（Q3） |
| `by_stage` | `{ stage: string; usd: number; percent: number }[]` | 是 | 本周按阶段；`stage` 用账本里的 stage id；`percent` 0–100 整数 |
| `caps` | `{ day_usd: number; run_usd: number }` | 是 | 与 Spending 同值（`spend.ts:69`） |
| `day_resets` | string | 否 | 如 "midnight UTC" |
| `credits`、`credits_expire_at`、`packs` | 保持现状（`0` / `null` / `[]`） | 是 | 兼容导出代码；UI 不显示 |
| `plan_ai` | `false`（建议） | 否 | 如提供，确保任何仍读该字段的代码不展示窗口 |

若 DEV-89 选择别命名字段，组件边界做映射，版式与状态不变（同 M1 基线 §7.2 的办法）。

### 3.2 版式与组件映射（沿用导出 `Usage.vue` 的排版语言）

```
Usage                                          t-head text-[19px]
Real AI cost on this instance, from its local ledger.       text-[14px] text-text-muted, max-w-[60ch]
You pay your model provider directly; BiliMind takes nothing.

┌─ ul.mt-2.divide-y.divide-border-rule.border-y ─────────────────────────────┐
│ Today                                        $0.42 of $5.00   text-[15.5px] font-semibold / num
│ ▓▓▓▓▓░░░░░░░░░░░░░░░░░░  h-1.5 rounded-full bg-surface-track; fill bg-inverse (≥100% → bg-danger-text)
│ 8% of daily limit · resets at midnight UTC                   text-[13.5px] text-text-muted
│ ──────────────────────────────────────────────────────────────────────────
│ This week                                              $3.10   num
│ Last 7 days · 18 requests                         text-[13.5px] text-text-muted
└────────────────────────────────────────────────────────────────────────────┘

This week by kind of work                      t-head text-[19px]
Chat 48% · Lessons 31% · Building courses 12% · Other 9%     已有官方 spentOn 列表样式
──────────────────────────────────────────────
[Limits, by course and recent calls →]         UiBtn ghost；to ?section=spending
```

| 区块 | 组件 / 类 | 说明 |
|---|---|---|
| 根 | `section.grid.gap-8` | 与导出 `Usage.vue:93` 一致 |
| 标题 | `h2.t-head.text-[19px]` + `p.mt-1.max-w-[60ch].text-[14px].leading-relaxed.text-text-muted` | 文本 `selfhosted.m4.usage.intro` |
| 今日 / 本周列表 | `ul.mt-2.divide-y.divide-border-rule.border-y.border-border-rule`；行 `grid gap-2 py-4`；标题行 `flex items-baseline justify-between gap-4`；数值 `num` | 直接沿用导出 `Usage.vue:182-214` 的窗口行样式 |
| 今日进度条 | `div.h-1.5.overflow-hidden.rounded-full.bg-surface-track` + 内层 `h-full rounded-full transition-[width] duration-300`；`role="progressbar"` `aria-label` `aria-valuenow` 0–100 `aria-valuemin="0"` `aria-valuemax="100"`；≥100% `bg-danger-text`，否则 `bg-inverse` | 同 `Usage.vue:196-209`；百分比 = `min(100, round(today_usd / day_cap))` |
| 金额格式 | `$0.42`；`0 < x < 0.01` 显示 `<$0.01`（同 `Spending.vue:45`）；`span.num` | `tabular-nums` |
| 按阶段列表 | `ul.mt-3.flex.flex-wrap.gap-x-4.gap-y-1.text-[13.5px].text-text-muted`（`aria-label` `settings.usage.spentAria`）或逐行 `li.flex.justify-between.py-3`（有名称+百分比+金额） | 阶段名用官方 `settings.usage.on.<label>`（7 语言齐备）；标签映射见 §3.4 |
| Spending 链接 | `UiBtn variant="ghost"`（或 `text-[13.5px] underline underline-offset-4` 链接），`to="/app/settings?section=spending"` | 文案 `selfhosted.m4.usage.manageSpending` |
| **不渲染** | Pro 升级卡、`credits` 区块、packs、`session`/`week` 百分比限额、`Upgrade to Pro` | `Usage.vue:104-147,229-273` 全部不出现（AC-SU-10） |

### 3.3 状态清单（Usage）

| 状态 | 触发 | 界面与文案 | 行为 |
|---|---|---|---|
| 加载中 | 进入 tab / 首次 `GET /companion/usage` | `UiSkeleton` × 3 行（`h-12 w-full rounded-xl`），外层 `role="status"` + `sr-only` `common.loading` | 不阻塞切 tab |
| 无 key（引导） | `credentials` 为空（无任何 provider） | `UiEmptyState icon="key"`（`size="inline"`）标题 `selfhosted.m4.usage.noKeyTitle`，说明 `noKeyBody`，主按钮 `UiBtn variant="primary"` `addKey` → `?section=keys` | 与 API keys 一致，不显示假花费数字 |
| 空数据（有 key 无花费） | `today_usd === 0 && week_usd === 0 && by_stage.length === 0` | 显示零值行 + 说明 `selfhosted.m4.usage.emptyBody`（`text-[14px] text-text-muted`）；不显示 `UiEmptyState` 大图 | 账本首次调用后刷新出现 |
| 有数据 | `today_usd > 0` 或 `week_usd > 0` | 今日 / 本周行 + 按阶段；`by_stage` 为空时按阶段区块显示 `byStageEmpty` | 与 Spending 数值一致（AC-SET-12） |
| 加载失败 | 请求失败（非 401） | 居中块 `role="alert"`：`p.t-head text-[16px]` `loadFailed` + `ApiError.message` + `UiBtn variant="primary" size="lg"` `common.retry` | 401 由 `useApi` 跳 `/login?next=…` |
| 额度用尽 | `today_usd >= caps.day_usd` | 今日行数值与进度条转 `text-danger-text` / `bg-danger-text`；说明行追加 `selfhosted.m4.usage.limitReached`（"You've reached today's limit. Raise it in Spending."）+ 链接 | 与超限阻断（AC-SET-04）一致 |

### 3.4 阶段标签映射（`stage` → 官方 `settings.usage.on.*`）

沿用导出 `Usage.vue:35-54` 的 `ON` 表，并补齐账本会出现的 stage 名（`overlay/shell/src/api/spend.ts:11-14`，verified）；未知 stage 归 `other`：

| stage（账本值） | 官方 label key | 显示 |
|---|---|---|
| `companion_ask` | `settings.usage.on.chat` | Chat |
| `expand`、`expand_node`、`expand_block`、`rewrite_block`、`regenerate`、`relabel`、`higher_order` | `settings.usage.on.lessons` | Lessons |
| `outline`、`clarify`、`companion_propose`、`companion_goal` | `settings.usage.on.courses` | Building courses |
| `companion_check_write`、`companion_check_grade`、`companion_check_follow_up`、`grade` | `settings.usage.on.checks` | Checks |
| `companion_signals`、`companion_exam_pdf` | `settings.usage.on.material` | Reading your material |
| `companion_gaps`、`companion_map` | `settings.usage.on.maps` | Maps |
| `illustrate` | `settings.usage.on.pictures` | Pictures |
| `companion_draw` | `settings.usage.on.drawings` | Drawings |
| 其它 | `settings.usage.on.other` | Other |

同一映射也供 Spending 或未来报表复用；放在一个 overlay 常量模块，避免两处不一致。

### 3.5 Spending tab（M1，保留）

`overlay/app/components/companion/settings/Spending.vue` 不改版式与英文文案（`Today` / `Limits` / `By course` / `Lately`，含 "daily limit"）。仅两点要求：
- 它是 `?section=spending` 与超限 switch 的落点；
- M1 已验收的保存上限 / 停止文件夹构建行为不变。

---

## 4. 屏 2：Integrations（AC-SRC-07、AC-SRC-09..12、AC-SET-05、AC-HOST-04）

### 4.1 目录模型与分组（`inferred`；以 `integrations.json` 文案为准）

`integrations.json` 提供 20 个 `what.<key>`、7 个 `groups.<key>`、状态与动作文案，但没有「key → 分组」映射。按 `what` 文案与分组名归组如下（20 条全覆盖，`verified` 条目 count；分组归属 `inferred`）：

| 分组（key / en） | 条目（key） |
|---|---|
| `school` / School | `moodle`、`classroom`、`timetable`、`teams` |
| `calendar` / Calendar | `googlecalendar` |
| `files` / Files & notes | `googledrive`、`googledocs`、`notion`、`obsidian`、`dropbox` |
| `learning` / Videos & courses | `youtube`、`khanacademy`、`coursera` |
| `cards` / Cards | `quizlet` |
| `ai` / AI assistants | `chatgpt`、`claude`、`openrouter` |
| `messages` / Chat & email | `telegram`、`whatsapp`、`gmail` |

- 显示名：官方 `integrations.name.*` 只有 `timetable`、`openrouter` 两项；其余 18 项在 `selfhosted.m4.integrations.name.<key>` 提供（§12）。
- 描述：`integrations.what.<key>`（官方，7 语言）。
- 图标：`UiIcon` 现有字形 + 中性圆形块（`size-9 rounded-full bg-surface-sunken text-text-soft`，同 `MoodlePick.vue:48` 的 2.5em 圆点语言与 `ApiKeys.vue:158-165` 的圆形图标块）；不引入品牌 logo。建议映射（`UiIcon.vue` 现有名字，verified）：moodle→`book`，classroom→`users`，timetable→`calendar`，teams→`users`，googlecalendar→`calendar`，googledrive→`file`，googledocs→`file`，notion→`workspace`，obsidian→`book`，dropbox→`upload`，youtube→`video`，khanacademy→`play`，coursera→`play`，quizlet→`cards`，chatgpt→`chat`，claude→`chat`，openrouter→`key`，telegram→`send`，whatsapp→`chat`，gmail→`inbox`。
- 能力层（`tier`）：`connectable`（有真实连接状态与动作）· `browser`（在应用内页面/弹层完成，无账号连接）· `hosted`（依赖 bilimind.com 托管服务，本实例不可用）。**逐项表见 §4.4。**

### 4.2 顶栏与筛选

```
Integrations                                       t-head text-[19px]（或 tab 内 h2）
Where your courses, dates and notes come from, and where they can go. Every date in BiliMind remembers which of these it came from.
                                                 p.mt-1.max-w-[60ch].text-[14px].leading-relaxed.text-text-muted  ← integrations.hub.intro

[search icon]  Search Moodle, Notion, calendar…     输入框：h-11 rounded-[14px] border-border-field bg-surface 占位 integrations.hub.searchPh
[ All ] [ School ] [ Calendar ] [ Files & notes ] [ Videos & courses ] [ Cards ] [ AI assistants ] [ Chat & email ]
                                                 UiSegmented（size="sm"）或可横向滚动 chips；aria-label integrations.hub.kind；All 标签 integrations.all
```

- 搜索：输入即筛选（客户端，大小写不敏感，匹配当前语言名称 + `what` 描述）；`aria-label` = `integrations.hub.findApp`；带清除按钮（`aria-label` `common.close` 或 `ui.clearSearch`）。结果为空：居中 `p.py-6 text-center text-[13px] text-text-muted` 文案 `integrations.hub.noMatch`。
- 分组筛选：`UiSegmented` 在 8 个选项时会溢出；建议用与设置 tab 相同的可横向滚动按钮条（`om-tabs` 风格或 `role="tablist"` + 横向滚动 `overflow-x-auto`），选中态 `aria-selected`/`aria-current`；"All" 显示全部计数。手机上不出现横向页面滚动，只有筛选条自身滚动。
- 不渲染官方 `hub.askTitle/askBody/askPh/send`（「Tell us what to connect」）：那会提交给 bilimind.com 的托管服务，自托管没有接收方——避免假提交控件（AC-UI-07）；记入开放项。

### 4.3 行规范

桌面行（`li`，组内 `divide-y divide-border-rule`，组间 `mt-6`）：

```
┌ Grid: [icon 36] [minmax(0,1fr)] [auto] ────────────────────────────────────────────────┐
│ (book)  Moodle                                                          [ How it works ]│  name text-[15px] font-semibold text-text
│         Courses, files by week, assignments, quizzes and grades, kept current            │  what text-[13.5px] leading-relaxed text-text-muted
│         ● Not available on this self-hosted instance                                     │  UiStatusLine (role=status) text-[12.5px]
└──────────────────────────────────────────────────────────────────────────────────────────┘
```
- 行高 `py-3.5`；图标 `size-9 shrink-0 rounded-full bg-surface-sunken text-text-soft` + `UiIcon :size="17"`。
- 标题与描述 `min-w-0`，长文本 `break-words`；320px 不横向滚动。
- 状态行一律用 `UiStatusLine`（`overlay/app/components/ui/StatusLine.vue`：6px 圆点 + `role="status"` + `text-[13px] text-text-muted`）或 `UiBadge size="xs"`（仅辅助，不单独承载必要状态）。`tone`：`ok`（已连接/正常）、`warn`（等待/工作中可选 `muted`）、`danger`（停止工作/失败）、`muted`（未连接/不可用）。
- 行内只放**一个**按钮（动作），整行不设为可点击（避免嵌套交互与焦点歧义）；Tab 顺序 = 行按钮顺序。
- 手机（`<640px`）：行改为两行布局——图标+标题+描述在上，状态与动作在下；动作按钮 `w-full` 或 `justify-self-start`，`size="lg"`（44px 高，满足项目 44px 目标）。

### 4.4 20 条集成逐项表（能力层与动作）

> **CONNECTABLE（3）** — 真实连接状态、动作、Sync now / 断开可用
>
> **BROWSER（7）** — 在应用内现有页面/弹层完成，状态显示 `integrations.inBrowser`（"In the browser"），动作为跳转或打开弹层；无需连接账号，因此没有「断开」。
>
> **HOSTED（10）** — 依赖 bilimind.com 托管服务；状态显示 `selfhosted.m4.integrations.unavailable`；动作 `integrations.act.howItWorks` 打开说明弹层；**不放 Connect**.

| 分组 | key | 显示名（en） | 能力层 | 动作（label key → 目标） | 状态来源 / 说明 |
|---|---|---|---|---|---|
| school | `moodle` | Moodle | hosted | `howItWorks` → 说明弹层（`limit.hosted`） | 托管 OAuth；自托管无后端（DEV-89 边界） |
| school | `classroom` | Google Classroom | hosted | `howItWorks` | 同上（`/companion/imports/classroom/*` 未实现，grep verified 无 overlay 路由） |
| school | `timetable` | Timetable link | **connectable** | `addLink`/`changeLink` → sheet 内 `CompanionCreateIcsForm`；已连接时 `syncNow`、`disconnect` | `connections` 行 `kind === 'ics'`（`Connection` 类型 `types.ts:367`：`status: 'ok'\|'error'\|'pending'`、`last_synced_at`、`error`、`url`）；后端 `POST /companion/ingest/ics`（DEV-89） |
| school | `teams` | Microsoft Teams | hosted | `howItWorks` | 托管服务 |
| calendar | `googlecalendar` | Google Calendar | **connectable** | `setUp` / `open` → sheet 内 `CompanionSettingsCalendar` | `GET/POST /companion/feed`（DEV-89）；`url: null` → `notSetUp`；有 `url` → `linkMade` |
| files | `googledrive` | Google Drive | hosted | `howItWorks`（`limit.config`） | 需实例配置 Google OAuth client（`google/drive.ts` 顶部注释：缺 client id 即不提供）；M4 不配置 |
| files | `googledocs` | Google Docs | hosted | `howItWorks`（`limit.config`） | 同上 |
| files | `notion` | Notion | **browser** | `bringPages` → 路由 `/app/notion` | 导出 zip 导入可用（`overlay/app/pages/app/notion.vue` + `POST /companion/imports/notion`）；picker 不可用（`notion.ts` 返回 `available:false`）；状态 `inBrowser` |
| files | `obsidian` | Obsidian | **browser** | `bringPages`（"Bring a vault in"）→ `/app/notion` | 服务端同一 Notion zip 入口也读 Obsidian vault zip（`overlay/shell/src/api/imports/notion.ts:228`、`test/notion-import.test.ts:132`）；导出 Markdown 走既有导出 |
| files | `dropbox` | Dropbox | **browser** | `addLink` → `/app/notes`（Notes 的 "Add a link" 入口，`notes/NewList.vue:339-394`） | 链接解析 `POST /companion/links/unfurl`（DEV-89；`links.ts:86`）；状态 `inBrowser` |
| learning | `youtube` | YouTube | **browser** | `addLink` → `/app/notes` | 单视频链接预览/嵌入走 unfurl；**播放列表导入** `/companion/imports/youtube` 不在 DEV-89 范围 → 返回 null 时按普通链接保存（`links.ts:136-143`），记开放项 |
| learning | `khanacademy` | Khan Academy | **browser** | `addLink` → `/app/notes` | unfurl |
| learning | `coursera` | Coursera | **browser** | `addLink` → `/app/notes` | unfurl |
| cards | `quizlet` | Quizlet | **browser** | `pasteSet` → sheet 内 `CompanionImportsQuizletModal`（`:subject-id="null"` 落入 My notes）+ 按钮 `pasteSet` | 弹层组件已存在（`imports/QuizletModal.vue`）；纯客户端粘贴解析 |
| ai | `chatgpt` | ChatGPT | hosted | `howItWorks`（`limit.ai`） | 托管 MCP（`Assistants.vue` 依赖 `/companion/mcp/connections`，未实现）；`?open=chatgpt` 打开本条目 |
| ai | `claude` | Claude | hosted | `howItWorks`（`limit.ai`） | 同上；`?open=claude` |
| ai | `openrouter` | OpenRouter or your own key | **connectable** | `openKeys` → `/app/settings?section=keys` | 状态来自 `GET /credentials`：有 `active` → `connected`（`connectedTo` "{provider}"）；无 → `notConnected` |
| messages | `telegram` | Telegram | hosted | `howItWorks` | 托管 bot（`exported/.../create/ForwardAddress.vue` 等为 hosted 流程） |
| messages | `whatsapp` | WhatsApp | hosted | `howItWorks` | 班级群分享/粘贴为 hosted 协作流程 |
| messages | `gmail` | Gmail | hosted | `howItWorks` | 转发地址为 hosted 流程 |

- 每行的 `what` 描述一律取官方 `integrations.what.<key>`。
- `ROWS` 数据放 `overlay/app/companion/integrations/catalog.ts`：`{ key, group, icon, tier, action }`；显示名 `t('selfhosted.m4.integrations.name.' + key)`（`timetable`/`openrouter` 可复用 `integrations.name.*` 或统一走 `selfhosted.m4`）。

### 4.5 连接状态词表与映射（官方 `integrations.json:37-55`）

| 语义 | 官方 key（en） | 使用条件 | 呈现 |
|---|---|---|---|
| 未连接 | `notConnected` "Not connected" | connectable 行无连接 | `UiStatusLine tone="muted"` |
| 已连接 | `connected` "Connected" / `connectedTo` "Connected · {name}" / `linkMade` "Link made" | 连接存在且正常；日历订阅有 `url` | `UiStatusLine tone="ok"` 文案 `connectedTo`/`linkMade` |
| 工作中 | `working` "Working" / `checking` "Checking…" | 正在同步/重新检查（按钮 loading 同时） | `UiStatusLine tone="muted"` |
| 已检查时间 | `workingChecked` "Working, checked {when}" | `status === 'ok'` 且有 `last_synced_at` | `UiStatusLine tone="ok"`；`when` 用 `fmtDate(iso, { day:'numeric', month:'short', hour:'2-digit', minute:'2-digit' })` 或 `fmtRelative`（`utils/i18n.ts:173-209`） |
| 等待首次检查 | `waiting` "Waiting for the first check" | 已连接但 `last_synced_at === null` | `UiStatusLine tone="muted"` |
| 停止工作 | `stopped` "Stopped working" + `hub.rowStopped` "Stopped working. {error}" / `hub.rowStoppedDefault` "It stopped answering." | `status === 'error'` | `UiStatusLine tone="danger"` + 行内 `reconnect`（或 `syncNow` 重试）按钮；入口保留（AC-SRC-09） |
| 未设置 | `notSetUp` "Not set up" | 日历订阅 `url === null` | `UiStatusLine tone="muted"`；动作 `setUp` |
| 浏览器内 | `inBrowser` "In the browser" | browser 层条目 | `UiStatusLine tone="muted"` |
| 不可用 | `selfhosted.m4.integrations.unavailable`（新） | hosted 层条目 | `UiStatusLine tone="muted"` |
| 已链接（凭据） | `connected`（用活动 provider 名 `connectedTo`） | openrouter 行有活动凭据 | `UiStatusLine tone="ok"` |

**行内按钮文案**：`integrations.act.*`（`connect`、`reconnect`、`open`、`manage`、`setUp`、`pickFiles`、`howItWorks`、`bringPages`、`addLink`、`addVideo`、`pasteSet`、`openKeys`、`pasteEmail`）与 `integrations.syncNow`、`selfhosted.m4.integrations.disconnect`、`changeLink`（`hub.changeLink`）。

### 4.6 交互：连接 / 重新授权 / Sync now / 断开

| 动作 | 触发 | 行为与状态 | 失败处理 |
|---|---|---|---|
| 连接（Timetable link） | 行 `addLink` → 打开 sheet（`UiModal size="md"`） | sheet 正文 `CompanionCreateIcsForm`（含 URL 输入与提交）；成功后 `POST /companion/ingest/ics` 返回 `IcsImportResult { connection, created{slots,sessions,deadlines}, updated }`；关闭 sheet、行状态转 `waiting` 或 `workingChecked`，toast 摘要（新建数量或 `integrations.imp.upToDate`） | 422 无效链接/私网地址/不可达：表单内 `role="alert"` 错误（优先服务端 `ApiError.message`）+ 保留输入可重试；网络错误同；不清空输入、不关 sheet、记入口仍在 |
| 连接（Google Calendar） | 行 `setUp` → sheet（`CompanionSettingsCalendar`） | 见 §4.7 | 见 §4.7 |
| 重新授权 / 重新连接 | 已连接但 `status === 'error'`（`stopped`）时行内 `reconnect` | 打开同一连接 sheet（预填 URL 或重新授权）；成功后行回 `ok`/`waiting` | 同连接失败；错误文案保留在行 `rowStopped` 与服务端 detail；不删连接记录 |
| Sync now | 已连接行内 `syncNow`（`timetable`；`googlecalendar` 订阅由日历客户端拉取，不显示 Sync now） | 按钮 `loading` + `aria-busy`；状态文案 `checking`；重新调用 ingest；成功更新 `workingChecked` 时间并 toast `integrations.hub.moodleDone` 风格文案 `selfhosted.m4.integrations.syncDone`；返回 `updated` 显示 `integrations.imp.upToDate`（`{n}` 用 `updated`） | 失败：行转 `stopped` + `rowStopped {error}`；toast error `selfhosted.m4.integrations.syncFailed`；再次点击即重试；不发重复请求（busy 期间禁用） |
| 断开 | sheet 内 `disconnect`（或行菜单） | 打开确认（`UiModal persistent size="compact"`，见 §9.3）：标题 `selfhosted.m4.integrations.disconnectTitle`（"{name}?"），正文 `disconnectBody`（"Future changes from {name} won't come in. What is already in BiliMind stays."），安全按钮 `disconnectKeep`，危险按钮 `disconnect` → 调用删除连接（`DELETE /companion/connections/:id`，generic collection 可写，`rows.ts` `connections` 规则，verified；契约待 DEV-89 确认是否保留该删除） | 成功：关闭确认、行转 `notConnected`、toast `disconnected`；已导入数据保留说明即正文。失败：确认内 `role="alert"` `disconnectFailed` + 服务端 detail，可重试 |
| 断开进行中 | 请求期间 | 危险按钮 `loading`，`disconnectKeep` 禁用，`aria-busy` | — |

- 所有连接类请求的 401 由 `useApi` 跳 `/login?next=…`（与其它页面一致）。
- 任何失败都不删除入口、不把状态改成成功（AC-SRC-09）。

### 4.7 Sheet：Google Calendar（`CompanionSettingsCalendar`，导出组件直接复用）

导出的 `exported/app/components/companion/settings/Calendar.vue`（verified 全文）已实现：
- 加载状态（`loaded`）、无链接（按钮 `settings.calendar.make` "Make my calendar link"）、有链接（只读输入 + `Copy link`）、`Make a new link` 两段确认（`confirming`：`oldStops` "Calendars using the old link stop updating." + `makeNew` + `keep`）、toast `ready` / `madeNew` / `errMake`、复制成功 `settings.assistants.copied` / 失败 `errCopy`。
- 依赖 `useCompanion().repo().calendarFeed()` 与 `.newCalendarFeed()` → `GET /api/companion/feed`、`POST /api/companion/feed`（`repo.http.ts:132-134`；DEV-89 实现，assumed）。
- 要求：
  - 该组件作为 Integrations → Google Calendar 的 sheet 正文（`UiModal size="md"`，标题 `googlecalendar` 显示名，描述 `integrations.what.googlecalendar`），关闭时 `open` query 移除。
  - 状态验收点：初始 loading（内容区留白不闪错）；无链接；有链接；`copy` 失败 toast；`Make a new link` 确认态（旧链接立即失效说明在动作前出现）；`make` 失败 toast `settings.calendar.errMake` 且旧链接仍在（不破坏现状）；成功后 `linkMade` 状态。
  - "Make a new link" 确认符合 AC-HOST-04 与破坏性操作先说明后执行的规则；确认按钮用危险文本样式（组件已用 `text-danger-text`）。
  - 组件不带 `autofocus`：sheet 打开时初始焦点放在 `Make my calendar link` 或链接输入（`UiModal` 聚焦 `[autofocus]` 或面板本身，业务可给按钮加 `autofocus`）。

### 4.8 Sheet：Timetable link 与浏览器内流程

- **Timetable link**：`UiModal size="md"` 标题 `Timetable link`，描述 `integrations.what.timetable`；正文 `CompanionCreateIcsForm`（`exported/.../create/IcsForm.vue`：URL 输入 `#cp-ics`、提交 "Add my timetable"、已有连接提示 `You added one already…`、成功后 `done` 摘要）。外层提供 `selfhosted.m4.integrations.sheetNote`（"This link is read on this instance. Changes in your calendar feed come in on the next sync."）可选说明。若组件内 `toast.error` 文案为硬编码英文（`IcsForm.vue:43-59`），不改导出文件；如需本地化，overlay 同名覆盖仅替换文案为 `selfhosted.m4.integrations.*` + 保留行为（可选项，不影响验收）。
- **Notion / Obsidian**：行动作是导航（`NuxtLink` 样式按钮或 `navigateTo('/app/notion')`），不需要 sheet；`/app/notion` 已有 `ui`（overlay 页面），`?subject=` 可选不传 → 落入 My notes（`notion.vue` 默认 `placeId=''` = My notes）。
- **Quizlet**：sheet 标题 `Quizlet`，描述 `integrations.what.quizlet`，正文说明 `integrations.hub.pasteMessage`？——用官方 `quizlet` 工作流：按钮 `pasteSet`（"Paste a set"）打开 `CompanionImportsQuizletModal`（`:subject-id="null"`）。弹层自身的文案是硬编码英文（`QuizletModal.vue`），保持导出；不改。
- **Dropbox / YouTube / Khan Academy / Coursera**：行动作 `addLink` → `navigateTo('/app/notes')`；Notes 列表的 "Add a link"（`notes/NewList.vue:339-394`）调用 `addLink`（`capture.ts:257`）→ `POST /companion/links/unfurl`（DEV-89）保存标题/图片/摘要。链接被拒（私网/本地/非法）时按官方 `links.ts:80-89` 行为：422 返回空预览、不重复请求；非法 URL 在输入处提示（`notes.json` 已有 `notes.addLink` 错误文案）。此路径也是 AC-SRC-05 的验收路径。
- **OpenRouter**：行动作 `openKeys` → `navigateTo({ path: '/app/settings', query: { section: 'keys' } })`；无需 sheet。

### 4.9 Sheet：不可用条目（hosted 层，10 条）

`UiModal size="md"` 标题 = 集成显示名；描述 = `integrations.what.<key>`。正文：
- 限制原因（按子类，`selfhosted.m4.integrations.limit.*`）：
  - `hosted`（moodle、classroom、teams、chatgpt、claude、telegram、whatsapp、gmail）：
    "This connection runs through BiliMind's hosted services. This self-hosted instance does not use them, so the connection can't be made here." + 替代路径 `selfhosted.m4.integrations.limit.hostedAlt` = "You can still add the same material by uploading files, pasting text or adding links in Notes."
  - `config`（googledrive、googledocs）：
    "This needs a Google sign-in client configured on this instance. It isn't set up here. You can still upload files or add links in Notes."
- Footer：唯一主操作 `UiBtn variant="primary"` `common.close` "Close"（`autofocus`）；手机 `w-full sm:w-auto`。
- 不出现 Connect / Reconnect / Sync now / Disconnect。
- 深链接 `?open=chatgpt|claude` 打开对应 sheet（即使不可用）；其它 key 的 `open` 忽略。

### 4.10 状态清单（Integrations）

| 状态 | 触发 | 界面 | 备注 |
|---|---|---|---|
| 加载中（状态来源请求中） | 首屏请求 `connections`/`credentials`（来自 companion store 或 `/credentials`） | 行状态位显示 `UiSkeleton`（`h-4 w-28 rounded-full`）或暂不显示状态行；不整屏骨架（目录立即出现） | 目录本身是静态清单，先渲染行与描述 |
| 目录默认（All） | 打开 tab | 7 分组标题 + 20 行，按 §4.1 顺序 | 分组标题 `text-[12px] font-semibold tracking-[0.08em] text-text-muted uppercase` |
| 搜索无结果 | 关键词无匹配 | `hub.noMatch` 居中文本；筛选条保留 | 清空恢复 |
| 已连接（正常） | `status ok` + `last_synced_at` | `workingChecked {when}` / `linkMade` / `connectedTo` | — |
| 等待首次检查 | 已连接、`last_synced_at` 为 null | `waiting` | — |
| 工作中 / 检查中 | 同步或连接请求进行中 | `checking`/`working`，按钮 `loading`、`aria-busy` | 禁止重复触发 |
| 停止工作 | `status === 'error'` 或同步失败 | `rowStopped {error}` / `rowStoppedDefault` + `reconnect`/`syncNow` | 入口保留 |
| 连接失败（表单内） | ingest / feed 请求失败 | sheet 内 `role="alert"` 错误 + 输入保留 + 可重试 | 不伪造成功 |
| 断开确认 | 点 `disconnect` | 确认弹层（persistent） | 说明已导入数据保留 |
| 断开失败 | 删除连接请求失败 | 弹层内 `role="alert"` `disconnectFailed` + detail | 可重试 |
| 不可用（hosted/config） | 行恒为 | `unavailable` 状态 + `howItWorks` | 无假 Connect |
| 浏览器内 | browser 层 | `inBrowser` 状态 + 动作 | — |

---

## 5. 屏 3：Account（资料、备份、恢复、删除全部数据）

**位置**：Account tab（官方第 4 标签）。官方 `Backup.vue` 注释明确其设计位置是 "under Account beside deleting it"（`Backup.vue:2-4`，verified）。

### 5.1 数据需求与接口假设（assumed，取决于 DEV-90）

| 能力 | 假定接口形状（以 DEV-90 契约为准） | UI 所需字段/状态 |
|---|---|---|
| 完整备份 | `POST /api/companion/backup`（或 `GET` 流）→ 任务或 zip 流；状态查询/SSE 可选 | 任务状态 `running\|done\|failed`；进度 `{ phase: 'database'\|'files'\|'archive', percent?: number, bytes_done?: number, bytes_total?: number }`；失败 `code`（如 `enospc`、`io_error`）与 `message`；下载文件名（`Content-Disposition`，建议 `bilimind-backup-YYYY-MM-DD.zip`）；不含密钥文件 |
| 恢复 | `POST /api/companion/restore`（multipart `file`；可选 `confirm`）→ 进度/结果；或仅 runbook（见 §5.4） | 状态 `uploading\|validating\|restoring\|done\|failed`；进度百分比（上传字节 / 服务端阶段）；失败 `code`（`invalid_archive`、`integrity_failed`、`unsupported_version`、`enospc`）与 `message`；失败保证原数据不变 |
| 删除全部数据 | `DELETE /api/companion/data` 或 `POST /api/companion/data/delete`；**确认凭据**（密码或确认短语，Q6） | 状态 `idle\|working\|done\|failed`；401（密码错误）与 422；失败 detail；成功后 `starter_seeded` 不被重置（Q7） |
| 资料 | 既有 `PATCH /api/auth/profile { name }`（`useAuth.ts:322-331`，handler `updateProfile` `handler.ts:93-120` 支持 `name`） | `AuthUser { name, email, avatar_url, locale }` |
| 备份列表（可选） | `GET /api/companion/backups` 若 DEV-90 落盘保留（`backups/` 目录已在 `apps/web/src/app.ts:143` 创建） | 最近备份时间/大小；无则不显示该行（不显示假值） |

### 5.2 Profile 区块（顶部）

```
Profile                                         t-head text-[19px]
[avatar circle 44px: initials]  [Name input: "You"            ] [Save]   ← UiTextField + UiBtn primary（保存中 loading）
                                Signed in as the only account on this instance.   text-[13.5px] text-text-muted
                                Sign out    ← UiBtn secondary icon="logout"（useAuth().logout()）
```
- 标题 `selfhosted.m4.account.profileTitle`；头像用姓名首字母（同 `AccountMenu.vue` 的 initials 做法；`avatar_url` 为 null 时）。说明 `selfhosted.m4.account.profileNote` = "This instance has one account. Its name and preferences are kept on this server."；头像不支持上传时如实说明：`selfhosted.m4.account.avatarNote` = "Avatar pictures aren't supported on this self-hosted instance; your initials are shown."（无上传端点，verified：overlay 无头像路由）。
- Name 保存：`PATCH /auth/profile { name }`；成功 toast `common.saved`；失败 `UiTextField :error` 或 `role="alert"` `common.notSaved`。名字空白不允许保存（按钮禁用或字段错误 `selfhosted.m4.account.nameRequired`）。
- Sign out：`UiBtn variant="secondary" icon="logout"` `settings.signOut`；点击调用 `useAuth().logout()`（成功后 `navigateTo('/login')` 由 `useAuth` 完成，`useAuth.ts:252-284`）。无确认（同官方账户菜单）。
- Email/用户名：`user.email` 在自托管默认为空（`handler.ts:69-70` 默认 `email: ''`）；不显示空字段；若部署设置了值则只读显示一行 `selfhosted.m4.account.username`。

### 5.3 备份区块（Account 中部）

**区块 A — 官方学习归档（`settings.backup.*`，保持官方组件行为）**

直接复用 `exported/app/components/companion/settings/Backup.vue`（标题 `settings.backup.title` "Back up everything"、说明 `settings.backup.text`、按钮 `settings.backup.all` "Download everything" + `settings.backup.sheet` "Only the spreadsheet"）：
- 「Download everything」→ `exp.backup()` → 客户端 `backupZip`（docx + md + 白板 png + xlsx + 闪卡 csv/txt；**不含**上传文件、录音与设置，`bundle.ts:16-18`）。这就是 AC-EXP-04 的官方格式归档。
- 状态：idle；进行中（按钮 `loading` + 导出组件自带 toast `Getting your backup ready…`（硬编码英文，`use-export.ts:48`））；成功（浏览器下载；有 `missed` 时按官方 toast 警告）；失败（toast `Couldn't make your backup` + body，官方 `use-export.ts:63-65`）。该区块不加新按钮。
- 限制说明（新增一行小字，避免误解）：在官方说明下补 `selfhosted.m4.backup.archiveNote` = "For reading and other apps. Uploaded files, chats and settings are not in this archive — use Full backup for those."（`text-[12.5px] text-text-muted`）。

**区块 B — 完整备份（新，`selfhosted.m4.backup.*`）**

```
Full backup                                     text-[15px] font-semibold text-text（同 Backup.vue 标题层级）
Everything needed to restore this instance: all courses, notes, boards, chats,
flashcards, plans, tasks, grades, uploads, attachments, recordings, settings and
preferences. AI keys are not included.           text-[14px] leading-relaxed text-text-muted
[ Download full backup ]  (UiBtn variant="primary" icon="download"; loading 状态)
[进度行：role="progressbar" 或 UiStatusLine；失败时 role="alert" + Retry]
```
- 标题 `selfhosted.m4.backup.fullTitle`；说明 `selfhosted.m4.backup.fullText`；按钮 `selfhosted.m4.backup.fullButton` = "Download full backup"。
- 流程：点击 → 发起备份（`POST /api/companion/backup` / 契约同 DEV-90）→ 进度（若服务端给进度则显示 `div.h-1.5.rounded-full.bg-surface-track` + 百分比 `span.num` + 阶段文案 `selfhosted.m4.backup.phase.{database,files,archive}`；若无进度则按钮 `loading` + `UiStatusLine tone="muted"` `selfhosted.m4.backup.working` "Packing your backup…" + 说明长操作可能较久）→ 完成后带鉴权下载（Bearer header + `Blob` + `Content-Disposition` 文件名；同 `LocalLogs.vue:147-174` 的带 Bearer 下载做法，因为 `<a href>` 不带 token，verified `useApi.ts:277-278`）→ toast `selfhosted.m4.backup.done` "Backup downloaded."；成功后按钮恢复、进度行消失。
- 失败：`role="alert"` 框（`border-danger-line bg-danger-soft text-danger-text`）文案 `selfhosted.m4.backup.failed` "The backup couldn't be made. Nothing was changed. Try again." + 服务端 detail（如磁盘满：`selfhosted.m4.backup.storageHint` "Free up space on the server and try again."）+ `UiBtn variant="danger" size="sm"` `common.retry`。**完成前不触发下载**（不把半截文件当成功，AC-EXP-08）。
- 长操作期间禁止重复触发；切 tab/离开页面时如服务端可取消则提供 Cancel（可选）；返回该 tab 时若任务仍在进行应能恢复显示（若有任务状态接口；否则至少按钮 busy 状态不丢）。

**区块 C — 恢复（新，`selfhosted.m4.restore.*`）**

```
Restore from a backup                           text-[15px] font-semibold
Replace everything on this instance with a full backup made here. This overwrites
all current data and settings and can't be undone.     text-[14px] text-text-muted
[ Restore from a backup… ]   (UiBtn variant="secondary"; 手机 size="lg" 满宽)
```
- 点按钮打开 `UiModal persistent size="compact"`（移动端自动为底部弹层）：
  - 标题 `selfhosted.m4.restore.title` "Restore from a backup"；副标题 `selfhosted.m4.restore.intro` "This replaces all current data and settings with the backup. Download a backup first if you want to keep what is here now."
  - 步骤 1 文件：`<input type="file" accept=".zip,application/zip">`（`sr-only`）+ `UiBtn variant="secondary" icon="upload"` `selfhosted.m4.restore.chooseFile` "Choose backup file"；已选显示 `文件名 · 大小`；再次选择替换。空/非 zip 在客户端提示 `selfhosted.m4.restore.badFile` = "Choose a BiliMind backup .zip file."。
  - 步骤 2 先备份入口：`UiBtn variant="ghost" icon="download"` `selfhosted.m4.backup.fullButton`（触发区块 B 的备份；进行中禁用 Restore）。
  - 步骤 3 确认：无需输入文本，但 `Restore` 按钮 `variant="danger"` 仅在已选文件后启用；标签 `selfhosted.m4.restore.confirm` "Restore everything"。
  - Footer（persistent modal 必须有按钮关闭）：主/安全 `UiBtn variant="primary" autofocus` `selfhosted.m4.restore.keep` "Keep everything"；危险 `UiBtn variant="danger"` `selfhosted.m4.restore.confirm`。
  - 进行中（`aria-busy`，modal 不可关）：上传进度（XHR `upload.onprogress`，`role="progressbar"`）+ 阶段文案：`uploading` → "Uploading the backup…"；`validating` → "Checking the backup…"；`restoring` → "Restoring your data…"（`selfhosted.m4.restore.phase.*`）。弹层内按钮禁用。
  - 成功：弹层内 `role="status"` `selfhosted.m4.restore.done` "Backup restored. Reloading…"；随后 `window.location.reload()`（或 `navigateTo('/app')` 后刷新）；若恢复后会话失效（`/auth/me` 401），由 `useApi` 跳 `/login?next=/app`——属于真实行为，不掩盖。
  - 失败：弹层内 `role="alert"` `selfhosted.m4.restore.failed` "The backup couldn't be restored. Nothing was changed." + 服务端 detail（如 `integrity_failed` / `unsupported_version`）+ 可再次选文件或重试；关闭按钮恢复。若 DEV-90 只提供停服 CLI 恢复（无在线接口），本区块改为：按钮 `Restore from a backup…` 打开弹层，正文说明恢复需在服务器上按 runbook 执行，并给 `UiBtn variant="secondary"` 链接到文档 `docs/runbooks/self-hosted-web.md`（不伪造在线恢复；Q8 见 §13）。

### 5.4 删除全部数据（Account 底部危险区）

```
Danger zone                                     border-t border-border-rule pt-6 mt-8
Delete account                                  text-[15px] font-semibold text-text  ← settings.delete.title
Deletes all of your data on this instance: courses, notes, chats, files and
settings. This can't be undone. The sign-in account stays.    text-[14px] text-text-muted  ← selfhosted.m4.delete.text
[ Delete my account ]                           UiBtn variant="danger" icon="trash"  ← settings.delete.open
```

点击打开确认弹层 `UiModal persistent size="compact"`：
- 标题 `selfhosted.m4.delete.title` = "Delete all data on this instance"（或保留 `settings.delete.title` "Delete account"——AC-SET-09 以 "Delete account" 指代该功能；标题用 `selfhosted.m4.delete.title` 更准确，入口按钮保持官方 `Delete my account`；`aria-labelledby` 指向弹层标题）。
- 后果清单（`ul.list-disc pl-5 text-[13.5px] leading-relaxed text-text-body`）：课程与课时；笔记与白板；AI 对话；闪卡、学习计划、任务、截止日期与成绩；上传文件、附件与录音；设置与偏好；本地日志；AI 密钥（需重新添加）（**密钥是否包含见 Q6**）。最后一行 `selfhosted.m4.delete.stays` = "Nothing is kept except this instance itself and its sign-in password."
- 提醒块（`rounded-[12px] border border-warn-line bg-warn-soft px-3.5 py-2.5`，`warn-text` 对比度 6.07:1 light / 9.94:1 dark，verified）：`selfhosted.m4.delete.backupHint` = "This can't be undone. Download a full backup first if you want to keep anything." + `UiBtn variant="secondary" size="sm" icon="download"` `selfhosted.m4.delete.backupFirst` "Download a backup first"（触发区块 B 完整备份，进行中禁用 Delete）。
- 确认字段：`UiTextField` 标签 `settings.delete.typePassword`（"Type your password to confirm"）；`type="password"` `autocomplete="current-password"`；错误 `UiTextField :error`（`selfhosted.m4.delete.errConfirm` = "Type your password to continue."）。**若 DEV-90 不校验密码**：退化为确认短语 `selfhosted.m4.delete.typePhrase` = "Type DELETE to confirm"（`UiTextField`，校验 `value.trim() === 'DELETE'`）。
- Footer：`UiBtn variant="primary" autofocus` `settings.delete.keep` "Keep my account"（安全默认）；`UiBtn variant="danger" :disabled="!confirmed || busy" :loading="busy"` `settings.delete.confirm` "Delete everything"。
- 进行中：输入与 Keep 禁用，Delete `loading` `aria-busy`；`sr-only` `role="status"` `selfhosted.m4.delete.working` "Deleting your data…"。
- 成功：关闭弹层、toast `selfhosted.m4.delete.done` = "All data on this instance was deleted."；刷新应用状态（重新拉 `/companion/bootstrap`；或 `navigateTo('/app')` 并刷新）；页面显示空 Today（不重新播种示例课程——Q7）；登录会话保持（账号仍在）。
- 失败：弹层内 `role="alert"` `settings.delete.err` ("That didn't work. Try again.") + 服务端 detail；弹层不关、可重试；数据不应部分删除（服务端保证，Q6）。

### 5.5 状态清单（Account 数据管理）

| 状态 | 触发 | 界面 | 行为 |
|---|---|---|---|
| 学习归档 idle / 生成中 / 成功 / 失败 | 官方 `Backup.vue` | 官方行为 + 导出 toast | 不改官方组件 |
| 完整备份 idle | 进入 Account | `Download full backup` 可点 | — |
| 完整备份进行中 | 点击后 | 按钮 loading + 进度条/阶段文案；`aria-busy` | 禁止重复点击 |
| 完整备份成功 | 任务完成 | 触发下载 + toast `backup.done`；按钮恢复 | 只有完整完成才下载 |
| 完整备份失败 | 磁盘满/IO/网络/5xx | inline `role="alert"` `backup.failed` + detail + `Retry` | 保留可重试；不产生半截文件 |
| 恢复弹层 — 未选文件 | 打开弹层 | `Restore` 禁用；`Keep everything` 获初始焦点 | Esc/遮罩不关闭（persistent） |
| 恢复 — 已选文件 | 选择 zip | 显示文件名/大小；`Restore everything` 启用 | — |
| 恢复 — 文件无效 | 非 zip / 服务端 `invalid_archive` | 字段错误 / alert `badFile` 或 detail | 可重选 |
| 恢复 — 进行中 | 提交后 | 进度条 + 阶段文案；不可关闭 | 禁止重复提交 |
| 恢复 — 成功 | 服务端完成 | `restore.done` → 重载；可能需重新登录 | 数据为备份时状态（AC-EXP-06） |
| 恢复 — 校验/恢复失败 | `integrity_failed` 等 | alert `restore.failed` + detail；`Nothing was changed.` | 现有数据保持；可重试/关闭 |
| 删除弹层 — 初始 | 点 `Delete my account` | 后果清单 + 提醒块；输入为空；`Delete everything` 禁用；焦点在 `Keep my account` | persistent |
| 删除 — 确认不足/错 | 提交密码错（401/422）或短语不匹配 | 输入字段错误 `errConfirm`；服务端 401 用 `selfhosted.m4.delete.errPassword` | 不清空清单 |
| 删除 — 进行中 | 提交后 | 输入禁用；`Delete everything` loading；`aria-busy` | 不可关闭 |
| 删除 — 成功 | 200/204 | toast `delete.done`；界面转空状态；不重播示例 | AC-EXP-07、AC-DATA-10 |
| 删除 — 失败 | 5xx/网络 | alert `settings.delete.err` + detail | 可重试；不显示成功 |
| 401 会话过期（任意请求） | 服务端 401 | 由 `useApi` 清 cookie → `/login?next=…` | 登录后回原 tab |

---

## 6. 屏 4：API keys（preset + 自定义 OpenAI 兼容 provider，AC-SET-11）

### 6.1 结构

| 顺序 | 内容 | 来源 |
|---|---|---|
| 1 | 存储说明（keychain 状态 + DeepSeek/OpenRouter 入口链接） | `overlay/app/components/companion/settings/KeyStorage.vue`（既有，**不改文案**，§15.1） |
| 2 | API keys 列表 + 添加表单（OpenRouter / DeepSeek / **Custom (OpenAI-compatible)**） | `overlay/app/components/account/ApiKeys.vue`（**同名覆盖**导出文件，最小 diff） |

**为什么同名覆盖 `ApiKeys.vue`**：导出的 `ApiKeys.vue` 自己渲染「In use」徽标、激活与删除；若把自定义 provider 放到另一个并列区块，会出现两个互不知情的「当前生效」区（导出列表只认 `openrouter`/`deepseek`，自定义激活时两边都不显示 In use）。同名覆盖是仓库既有模式（`overlay/app/components/companion/settings/Preferences.vue`、`overlay/app/components/companion/ai/AttachMenu.vue`）。覆盖时保留全部既有文案与 `#cred-provider`/`Secret key`/`Save key`/`In use` 等选择器（桌面 e2e 与 M1/M2 证据依赖，§15.1）。

### 6.2 添加表单：字段与校验（客户端镜像 + 服务端权威）

| 字段 | 控件 | 条件显示 | 校验（客户端） | 错误 key（en） |
|---|---|---|---|---|
| Provider | `select#cred-provider`（导出样式） | 恒显；选项追加 `{ value:'custom', label:'Custom (OpenAI-compatible)' }` | 必选 | 服务端 `provider` 错误 |
| Base URL | `UiTextField` `label="Base URL"` `placeholder="https://api.example.com/v1"` `inputmode="url"` `autocomplete="off"` `spellcheck="false"` | `provider === 'custom'` | 必填；合法 `http:`/`https:` URL；去掉末尾 `/`；无内嵌凭据（`user:pass@`）；主机不得为 `bilimind.com` 或 `*.bilimind.com` | `errUrlRequired` / `errUrlInvalid` / `errOfficial` |
| Fast model | `UiTextField` `label="Fast model"` `placeholder="gpt-4o-mini"` | `provider === 'custom'` | 必填；1–120 字符 | `errFastRequired` |
| Smart model | `UiTextField` `label="Smart model"` `placeholder="gpt-4o"` `hint="Used for harder work. Leave empty to use the fast model."` | `provider === 'custom'` | 可选（空 → 服务端用 fast；若 DEV-89 要求必填则改为必填 + `errSmartRequired`，Q4） | `errSmartRequired` |
| Secret key | `UiTextField` `label="Secret key"` `type="password"` `placeholder="Paste your key"` `icon="lock"` `autocomplete="off"`（导出已有） | 恒显 | 必填；1–250 字符；**不限制 `sk-` 前缀**（本地端点可用任意口令；服务端权威） | `errKeyRequired`；服务端 `key` 错误（如过长） |
| Label | `UiTextField` `label="Label"` `placeholder="Optional — e.g. Personal key"` `hint="Just so you can tell your keys apart."`（导出已有） | 恒显 | 可选 ≤120 | 服务端 `label` 错误 |

- 校验时机：`@submit` 时逐项校验（`novalidate`，同导出 `ApiKeys.vue:240`）；用户修改该字段时清除其错误。首个无效字段获得焦点（`TextField.vue` 的 `aria-invalid`/`aria-describedby` 已实现）。
- 表单级错误：`p/div role="alert"`（`border-danger-line bg-danger-soft text-danger-text` + `UiIcon name="alert"`，导出 `ApiKeys.vue:243-254` 同款）；服务端 422 的 `errors` 逐字段映射（`toApiError(raw).first(field)`），无字段归属的错误显示在表单级 alert。
- 保存：`credentials.add({ provider:'custom', base_url, model_fast, model_smart?, key, label? })` → `POST /api/credentials`（假设形状，Q4）。成功：toast `selfhosted.m4.provider.saved` = "Custom provider saved and in use."；表单重置关闭（清空 key 与 URL）；列表刷新并显示新行 `In use`。**密钥不回显**：只在列表显示 `last_four`；输入框提交后立即清空（导出 `reset()` 行为）。
- 禁止项提示：服务端拒绝 `provider === 'bilimind'` 与任何 `*.bilimind.com` base URL；客户端先拦（`errOfficial` = "The official BiliMind service can't be used here. Enter your own OpenAI-compatible endpoint."）。私网/局域网地址**允许**（自托管 Operator 自己的本地模型服务是合法用途；与链接抓取 `publicFetch` 拒绝私网地址是两条不同规则，verified：`apps/web/src/egress.ts:3-6` 只拦 `bilimind.com` 与其子域）。

### 6.3 列表行（含自定义 provider）

- 每行（导出 `ApiKeys.vue:153-201` 结构）：圆形 `key` 图标块；标题 = `item.label || providerLabel(item.provider)`；`In use` 徽标（导出 `UiBadge tone="success" dot`——保持导出行为）；副行：
  - preset：`OpenRouter · ends in wxyz`（导出原文）。
  - custom：`Custom · {host} · fast: {model_fast} · smart: {model_smart} · ends in {last_four}`（`host` 为 base URL 主机名；长值 `truncate`/`break-words`，`title` 放完整 base URL）。
- 行操作：非活动行 `Use this key`（导出 `UiBtn variant="secondary" size="sm"`）→ `credentials.activate(id)` → toast `selfhosted.m4.provider.switched` = "That key is now the one in use."；失败 toast `selfhosted.m4.provider.errSwitch` = "Could not switch to that key. Try again."（导出原英文 "Could not switch to that key."；自定义化可保留导出文案）。
- 删除：`UiMenu`（`Key options` → `Remove key`，destructive）→ `credentials.remove(id)` → toast；失败 toast。活动 key 删除后，服务端回退到其它 key 或「无 key」（`credentials.ts:87-88`）；列表刷新后如实显示。
- 顶部当前生效摘要（**必需**：AC-SET-11 "显示当前生效 provider 与模型"）：在列表上方一行 `p.text-[13.5px].text-text-muted`（`aria-live="polite"` 仅文本）：`selfhosted.m4.provider.current` = "In use: {provider}{models}"，例：
  - "In use: DeepSeek · fast deepseek-chat · smart deepseek-reasoner"（preset 模型名取服务端返回或 `PRESETS`，若不可得则只显示 provider 名 + key 末四位）
  - "In use: Custom (api.example.com) · fast gpt-4o-mini · smart gpt-4o"
  - 无 key：不显示该行（下方空态已说明）。
  数据来自 `GET /credentials` 的活动项（新增字段 `base_url`、`model_fast`、`model_smart`，Q4）。
- 空态（无任何 key）：保留导出 `UiEmptyState icon="key" title="No key yet" description="Sign in with OpenRouter or paste a key, and your AI runs on your own account."`（M1/M2 已验收）；可在描述后追加自定义说明或把描述改为 `selfhosted.m4.provider.emptyHint` = "Add a DeepSeek or OpenRouter key, or connect your own OpenAI-compatible endpoint."（若改，需确认没有 e2e 断言该句；§15.1 未发现该断言，`verified` 仅 grep 到 `In use`/`DeepSeek`/`wxyz`）。

### 6.4 状态清单（API keys / 自定义 provider）

| 状态 | 触发 | 界面 | 行为 |
|---|---|---|---|
| 加载中 | `credentials.loading && items.length === 0` | 导出 2 个 `UiSkeleton`（`ApiKeys.vue:137-147`） | — |
| 无 key | `items: []` | 导出 `UiEmptyState` + `Sign in with OpenRouter`（可用时）/`Paste your own key` | — |
| 已有 key | ≥1 项 | 列表 + `In use` + 摘要行 | 与 M1/M2 一致 |
| 表单展开（preset） | 选 OpenRouter/DeepSeek | 仅 Secret key + Label（导出行为） | — |
| 表单展开（custom） | 选 Custom | 出现 Base URL / Fast model / Smart model | 字段焦点顺序：Provider → Base URL → Fast → Smart → Secret key → Label → Save |
| 字段校验失败 | 客户端校验 | 对应 `UiTextField :error`；不请求网络；聚焦首个无效字段 | 输入即清错 |
| 保存中 | 请求进行中 | `Save key` loading、`aria-busy`；输入禁用 | 禁止重复提交 |
| 保存成功 | 201 | toast `provider.saved`；表单关闭并清空；新行 `In use`；摘要行更新 | 不回显完整 key |
| 服务端校验失败（422） | 如 `base_url` 不可达/非法、`provider` 被禁 | 字段级错误或表单级 `role="alert"`；保留输入与所选 provider | 可改后重试 |
| 服务端错误 / 网络 | 5xx / status 0 | 表单级 `role="alert"`：`provider.errSave` "That didn't save. Try again." + detail | 可重试 |
| 切换中 / 成功 / 失败 | `Use this key` | 按钮 loading → toast 成功/失败；`In use` 与摘要行随之更新 | 后续 AI 请求使用新 endpoint/模型（服务端验证） |
| 删除中 / 成功 / 失败 | `Remove key` | toast；列表与摘要行更新；若删的是活动 key，显示剩余或无 key 状态 | 失败保持原列表 |
| 401 会话过期 | 任意请求 | `useApi` 跳 `/login?next=…` | — |

---

## 7. 屏 5：Plan & billing、Team（单用户真实状态，AC-SET-08、AC-SU-09/10）

### 7.1 Plan & billing（`section=plan`）

```
Plan & billing                                  t-head text-[19px]
┌ UiCard tone="sunken" pad="md"（或 border-border-rule rounded-[18px] bg-surface-mute p-5） ─┐
│ This instance is self-hosted for one user.        text-[15px] font-semibold               │
│ There is no plan, subscription, billing or credits here. You pay your model provider      │
│ directly, and this server keeps its own ledger of what it cost.      text-[14px] muted    │
│ [ Today: $0.42 · This week: $3.10 ]  ← 真实值来自 /companion/usage（有数据时）               │
│ [ View usage ]  → ?section=usage     [ Spending limits ] → ?section=spending              │
└────────────────────────────────────────────────────────────────────────────────────────────┘
```
- 标题 `settings.tabs.plan`；卡片标题 `selfhosted.m4.plan.title` = "This instance is self-hosted for one user."；正文 `selfhosted.m4.plan.body` = "There is no plan, subscription, billing or credits here. You pay your model provider directly, and this server keeps its own ledger of what it cost."
- 真实状态定义列表 `dl`（同 M1 基线 §5.2 排版）：`Plan` → `Local (single user)`（来自 `/auth/me` `subscription.plan: 'local'`、`organization.plan: 'local'`，verified `handler.ts:76-77`）；`Payment` → `None — nothing is billed here.`；`Invites/Invoices` 不显示不存在的行。
- 入口按钮：`UiBtn variant="secondary"` `selfhosted.m4.plan.usageBtn` "View usage"（→ `?section=usage`）、`UiBtn variant="ghost"` `selfhosted.m4.plan.spendingBtn` "Spending limits"（→ `?section=spending`）。
- **不出现**：Upgrade、Buy credits、Checkout、任何价格、任何假套餐名（AC-SU-10）。
- 若 `?section=plan` 从 `MORE_AI.pro` 到达（本自托管下 `MORE_AI.pro` 只在导出 `SidebarUsage` 的 `!own_key && !windows` 分支，当前不会触发；`Usage.vue` 不挂载）——仍保证该 URL 有内容而非空白。

### 7.2 Team（`section=team`）

```
Team                                            t-head text-[19px]
This instance has one account.                  text-[15px] font-semibold
Teams, classes and invitations are part of BiliMind's hosted services. This self-hosted
instance doesn't run them: there are no members to add and nothing to share.
                                                text-[14px] leading-relaxed text-text-muted
Members                                         text-[15px] font-semibold（小标题）
┌ divide-y divide-border-rule border-y ───────────────────────────────────────┐
│ [initials]  You            Owner · the only account on this instance        │
└──────────────────────────────────────────────────────────────────────────────┘
[ About this instance ]  → ?section=preferences（或直接说明；不另做重复卡片）
```
- 标题 `settings.tabs.team`；正文 `selfhosted.m4.team.body`；成员仅 1 行（真实 `/auth/me` 的 `user.name` 与 `organization.role === 'owner'` / `is_owner`，verified `handler.ts:76`）。
- 不出现「Invite」「Add member」「Create class」等死按钮。
- 说明：classes 相关入口在现有页面里是空 stub（`overlay/app/institution/org.ts` 永远 `[]`）；M4 只保证 Team tab 的真实状态；班级页面本身属 M5（AC-SU-09）。

### 7.3 Preferences 的单用户修正（AC-SET-10）

`overlay/app/components/companion/settings/Preferences.vue`（既有 overlay）只改 **Share 行**，其余不动：
- 保留官方标签 `settings.prefs.shareLabel`（"Share my results with my class"）。
- 副标题替换为诚实的单用户状态 `selfhosted.m4.prefs.shareSingle` = "No classes on this self-hosted instance. Nothing is shared with anyone."（不再显示官方 "Class numbers show once 5 classmates are here." 的表述）。
- 不渲染可切换的开关（disabled 开关仍暗示可开启）；改显示 `UiStatusLine tone="muted"` 同款状态行，或只保留标签 + 副标题。仍写入/保留 `preferences.companion.share_results` 默认值不发送任何数据（现状即如此，verified 该偏好仅存储）。
- **不要改**：三个老开关的其他两项（Quiet AI、Make me try first）、Reminders 4 个 `role="switch"`、Language、Theme、Timezone、Date format、Keyboard（e2e `e2e-m3b.mjs:1266-1279`、`e2e-m1.mjs:202-208` 依赖）。
- 「About this instance」（`CompanionSelfhostedNotice`）**留在 Preferences 下方**（M1 e2e 断言，§15.1）。

---

## 8. 屏 6：搜索面板状态要求（AC-SRC-01..03；不改官方 UI）

官方 `exported/app/components/shell/SearchPalette.vue` 与 `exported/app/composables/useSearch.ts` 已完整实现状态机（verified 全文）；M4 **不改**该组件，只约束 `/api/search`（DEV-89）返回，使其状态机可正确工作。

### 8.1 状态机 → 响应要求（`useSearch.ts:162-174,231-279`；`SearchPalette.vue:370-482`）

| 状态 | 前端判定 | 面板呈现（官方文案 key） | 对 `/api/search` 的要求 |
|---|---|---|---|
| `idle` | 输入为空 | 最近搜索（最多 6 条，客户端保存）或 `shell.spHint` | 不请求 |
| `short` | 输入不可检索（无 ≥2 字符 token 且无引号短语）；**或**服务端返回 `groups: []` | `shell.spShort` "Keep typing — two letters is enough." | 查询无可用 token 时返回 `groups: []`（不是四个空组） |
| `loading` | 请求在途（防抖 200ms） | 保留上次结果（`stale` 时 `opacity-55`）；无结果时 3 个 `UiSkeleton` + 顶部 2px 脉冲线 | 正常返回 |
| `slow` | 在途 ≥900ms | skeleton + `shell.spSlow` "Still looking. A large library takes a moment." | 正常返回（无需特殊字段） |
| `ready` | 有结果 | 分组（`group.label`）+ `ShellSearchResultRow`；`has_more` 显示 `shell.spMore`；`sr-only` 播报 `shell.spResults {n}` | `groups[].results.length > 0` |
| `empty` | 已应答且所有组无结果 | `shell.spNothing` + 查询词 + `spLimited`/`spUnwritten`；范围内可 `Search everywhere` | `groups` 非空但所有 `results` 为空（或 `groups` 含空组）；**不要**用 `groups: []` 表示「无结果」，那会落入 `short` |
| `failed` | 请求抛错（非 abort） | `alert` 图标 + `failure` 文本或 `shell.spCouldNot` + `common.retry`（重试按钮） | 非 2xx（401 由 `useApi` 跳登录） |
| `degraded` | 响应 `degraded === true` | 底部提示 `shell.spRebuild`（`title` `shell.spRebuildTitle`） | 仅当 FTS 索引失败、降级为 LIKE/扫描时置 `true`；`retrieval: 'like'` 本身不触发提示 |
| 范围 chip | `within`（课程内） | 输入框左侧 chip `shell.spIn {course}` + ×；`spOnly {course}` 恢复；Backspace 清空时放宽 | 请求带 `course_id`；响应 `scope {course_id, course_title}` 回显 |

### 8.2 响应字段（`exported/app/types/api.ts:1766-1857`，verified）

`GET /api/search?q=<term>&course_id=<id|omit>` → `SearchResponse`：
- `query: string`；`scope: { course_id: number | null; course_title: string | null }`；`retrieval: 'fts' | 'like' | 'none'`；`degraded?: boolean`；`took_ms: number`；`groups: SearchGroup[]`。
- `SearchGroup`：`key: 'courses' | 'lessons' | 'content' | 'materials'`；`label: string`（`shell.json` / `search` 分组显示名，服务端给出当前语言或英文）；`results: SearchHit[]`；`has_more: boolean`；`total: number | null`。
- `SearchHit`：`id`（`kind:id`，全局唯一，用作键盘 active id）；`kind: 'course' | 'node' | 'block' | 'material'`；`title`；`context`（面包屑，如 "Course · Lesson"）；`snippet`（**纯文本**，匹配段用 `~/utils/highlight` 的 `HL_OPEN` / `HL_CLOSE` 私用码位包裹；绝不可为 HTML）；`course`（`{id,title,path}` 或 null）；`node`（`{id,key,title,status}` 或 null）；`block`（`{id,type,type_label}` 或 null）；`material`（`{id,kind,title,course_id}` 或 null）。
- 跳转目标由 `useSearch.ts:439-452` 的 `hitUrl` 生成：`course → courseUrl`；`node → nodeUrl + ?node=`；`block → nodeUrl + #block-<id>`；`material → /materials?material=<id>`（注意：导出的 20 个 `/app/*` 路由中没有 `/materials` 页，`hitUrl` 返回 `/materials?…` 是导出代码的既有行为，M4 不新增 UI；见开放项）。UI 侧不新增要求。
- **不要求**新增 UI 态；`SearchPalette.vue` 的 `stale`、`flat`、键盘方向键/Enter/Ctrl-Enter/Esc/Tab/Backspace 均已是官方行为，走查即可（AC-SRC-01..03）。

---

## 9. 跨屏模式：状态、反馈、确认与文案

### 9.1 通用状态模式

| 模式 | 规范 |
|---|---|
| 加载 | 首屏内容块用 `UiSkeleton`（`role="status"` + `sr-only` `common.loading`）；行内小状态用骨架条；不整屏 spinner；不闪错 |
| 空 | 页面级空态用 `UiEmptyState size="page"/"inline"`（已含 `h3`）；区块内空态用一行 `text-[14px] text-text-muted`（如 `byStageEmpty`） |
| 错误 | 区块/表单内联错误用 `role="alert"` 框：`flex items-start gap-2 rounded-[12px] border border-danger-line bg-danger-soft px-3 py-2 text-[12.5px] text-danger-text` + `UiIcon name="alert" :size="14"`；加载失败块居中 + `common.retry` 按钮 |
| 重试 | 失败后保留上下文（输入、已加载数据、已选文件）；重试 = 同动作再触发；不重复提交（busy 守卫） |
| 进度 | 可估算时 `role="progressbar"`（`aria-valuenow/min/max` + `aria-label`）+ `h-1.5 bg-surface-track` 条；不可估算时 `UiStatusLine tone="muted"` 阶段文案；按钮同时 `loading` + `aria-busy` |
| 成功 | toast（`useToast().success`）+ 就地状态更新；长流程（恢复/删除）在弹层内先给出结果再刷新/关闭 |
| 部分结果 | 如官方 `missed` 提示：成功 + 警告 toast 并列，不把部分成功说成全部成功 |

### 9.2 反馈通道选择

| 通道 | 用于 | 例 |
|---|---|---|
| 行内 alert | 需要用户修正或重试的错误（表单、连接、备份、恢复、删除） | 连接失败、备份失败、密码确认错 |
| toast | 动作已完成的即时确认（复制、切换、保存、连接成功、断开成功、备份下载完成） | `provider.saved`、`madeNew`、`disconnected` |
| `UiStatusLine`（`role="status"`） | 持续状态（连接状态、备份阶段、浏览器通知状态） | `workingChecked`、`unavailable`、`waiting` |
| `sr-only role="status"` | 进行中的状态播报（按钮 loading 时） | `deleting.working`、`restore.phase.*` |

### 9.3 破坏性确认模式

- 适用：断开集成、日历 `Make a new link`（导出组件已做两段确认）、恢复备份、删除全部数据。
- 弹层：`UiModal persistent size="compact"`（`Modal.vue`：`persistent` 阻止 Esc/遮罩/关闭按钮关闭，必须用页脚按钮做出选择）；移动端自动变为底部弹层。
- 初始焦点：安全按钮（`Keep my account` / `Keep everything` / `Keep this one`）`autofocus`；若弹层含确认输入，初始焦点仍在安全按钮（避免误触输入）。
- 危险按钮 `UiBtn variant="danger"`（`bg-surface text-danger border-danger-line`）；安全按钮 `variant="primary"`（或 `secondary` 当同屏已有 primary）。
- 动作前必须出现后果说明；按钮文案说清动作（`Delete everything`、`Restore everything`、`Disconnect`）。
- 关闭后焦点回到触发按钮（`UiModal` 不自动归还焦点，verified `Modal.vue:48-57`；调用方记录触发元素并在 `close` 后 `.focus()`）。

### 9.4 文案规范

- 用官方 key 的地方不重写英文；新 key 写清「这一实例/这台服务器」，不出现 "cloud"、"sync to bilimind"、"official BiliMind service" 等暗示；允许出现产品名 BiliMind 说明来源（同 M1 §5.3）。
- 错误文案三段式：发生了什么（`The backup couldn't be made.`）→ 数据状态（`Nothing was changed.`）→ 下一步（`Try again.` / `Free up space on the server and try again.`）。
- 不使用 "soon" 承诺未排期的能力（官方 `integrations.soon` 不用于 hosted 不可用条目；用 `unavailable` 如实说明）。
- 数字与日期用 `fmtDate` / `fmtRelative` / `fmtMoney` / `fmtNumber`（`exported/app/utils/i18n.ts`）与 `num` 工具类。

---

## 10. 令牌与组件复用总表

| 表面 / 元素 | 复用组件 | 令牌 / 类 |
|---|---|---|
| 设置页容器 / 标题 / tabs | 既有 `overlay/app/pages/app/settings.vue:24-47` | `max-w-[720px] px-5 py-8 min-[900px]:py-10`、`t-head text-[28px] min-[900px]:text-[36px]`、`om-tabs`、`border-b border-border-rule`、`border-ink`、`text-text-muted` |
| 按钮 | `UiBtn`（`variants`: primary/secondary/ghost/danger；`sizes`: xs/sm/md/lg；`loading`/`icon`/`block`/`label`） | `--inverse`/`--on-inverse`、`--surface`/`--border-line`、`--danger`/`--danger-line`/`--danger-soft`；项目目标手机上 `size="lg"`（44px） |
| 输入 / 表单字段 | `UiTextField`（`label`/`error`/`hint`/`type`/`icon`/`autocomplete`） | `bg-surface-mute`、`border-border-field`、错误 `border-danger` + `--danger-soft` 环；错误关联 `aria-invalid`/`aria-describedby`（`TextField.vue:30-34,121-122,170-180`） |
| 弹层（桌面/手机） | `UiModal`（`size`: sm/compact/md/lg；`persistent`；`title`/`description`；footer slot） | `bg-surface`、`shadow-[…]`、`rounded-t-[26px] sm:rounded-[26px]`；手机上 `mt-auto` 底部弹层 |
| 行 / 列表分隔 | 原生 `ul`/`li` + `divide-y divide-border-rule border-y border-border-rule` | `--border-rule` |
| 状态行 | `UiStatusLine`（overlay；`tone`: muted/ok/warn/danger） | 点：`--text-faint`/`--success-bright`/`--warn-bright`/`--danger-bright`；文字 `text-text-muted` |
| 徽标 | `UiBadge size="xs"`（辅助） | `neutral`/`danger`/`outline`；**不用** `tone="success"` 作唯一必要状态文字（4.44:1，§11.3） |
| 进度条 | 导出 `Usage.vue:196-209` 同款 | `bg-surface-track`、填充 `bg-inverse`（≥100% `bg-danger-text`）；`h-1.5 rounded-full` |
| 分组切换 / 筛选 | `UiSegmented`（若选项少）或可横向滚动按钮条 | `bg-surface-track`、选中 `bg-surface shadow-segment`、`rounded-[14px]`/`rounded-[10px]` |
| 提醒块（危险区提醒） | `UiCard tone="warn"` 或自写同款 | `bg-warn-soft border-warn-line text-warn-text`（6.07/9.94） |
| 图标 | `UiIcon`（现有字形，`Icon.vue`） | 继承 `currentColor`；中性图标块 `bg-surface-sunken text-text-soft`（5.82/6.07） |
| 空态 / 骨架 | `UiEmptyState`、`UiSkeleton` | 同 M1 §7.3 |
| 日历订阅正文 | 导出 `CompanionSettingsCalendar`（`Calendar.vue`） | 原样 |
| 学习归档备份 | 导出 `CompanionSettingsBackup`（`Backup.vue`） | 原样 |
| Timetable 表单 | 导出 `CompanionCreateIcsForm`（`create/IcsForm.vue`） | 原样（含 `#cp-ics` 输入与提交按钮） |
| Quizlet 粘贴 | 导出 `CompanionImportsQuizletModal`（`imports/QuizletModal.vue`） | 原样 |
| API keys | 导出 `ApiKeys.vue` 同名覆盖 + `overlay/.../KeyStorage.vue` | 原样 + 新字段 |
| Toast | `useToast()`（`Toast.vue` 已挂在 `app.vue:25`） | `role="status" aria-live="polite"` |

**零新令牌。**

---

## 11. 三端响应式与无障碍

### 11.1 三端检查矩阵

| 表面 | 手机 320–430px | 平板 768–1024px | 桌面 ≥1280px |
|---|---|---|---|
| 设置 tabs（9 个） | 单行横向滚动（`om-tabs`），选中项自动可见；不换行不挤压；页面本身无横向滚动 | 大多可见；必要时滚动 | 全部可见 |
| Usage | 数值行单列；今日/本周数值与标题同排（`justify-between`）不换行溢出；进度条满宽 | 同左 | 内容受 `max-w-[720px]` |
| Integrations 顶栏 | 搜索框满宽；分组筛选横向滚动 | 搜索 + 筛选可同行或两行 | 同行 |
| Integrations 行 | 图标+标题+描述在上；状态行 + 动作按钮在下，按钮 `size="lg"` 满宽或至少 44px 高 | 单行三列（同桌面） | 单行三列 |
| Integrations sheet | `UiModal` 底部弹层；footer 按钮纵向满宽（`flex-col-reverse gap-2` 于内层） | 居中弹层 | 居中弹层 |
| Account 区块 | 按钮满宽 `size="lg"`；后果清单可换行；恢复/删除弹层底部弹层、按钮纵向 | 居中弹层，按钮 `auto` | 同平板 |
| API keys 表单 | 字段单列；`Save key` / `Cancel` 满宽或并排换行 | 单列（卡片宽） | 单列 |
| Plan / Team | 卡片满宽，`dl` 两列可换行 | 同左 | 受 `max-w-[720px]` |

验收视口：320、390、430、768、1024、1280、1440。每视口验证：无横向滚动（`document.documentElement.scrollWidth <= innerWidth`）、主操作不被遮挡、可点目标 ≥44×44px（手机）。

### 11.2 键盘与焦点

| 表面 | Tab 顺序 | 初始焦点 | 错误 / 弹层焦点 | 返回焦点 |
|---|---|---|---|---|
| 设置 tabs | 按 9 个 tab 顺序；Tab 逐个聚焦，Enter/Space（原生 button `click`）激活 | 进入页面不抢焦点 | — | — |
| Usage | 重试按钮 / Spending 链接 / Add a key | — | 加载失败：错误块内重试按钮随 Tab 可达 | — |
| Integrations 目录 | 搜索输入 → 清除（有内容时）→ 分组筛选按钮 → 各行动作按钮（按 DOM 顺序） | 不抢焦点 | — | — |
| Integrations sheet | 弹层内焦点陷阱（`UiModal:26-46`）；Tab 在弹层内循环 | 有 `[autofocus]` 则聚焦之（`Make my calendar link` / 链接输入 / IcsForm 的 URL 输入），否则面板 | Esc / 遮罩关闭（非 persistent）；关闭后触发元素 `.focus()` | 行动作按钮 |
| 断开确认 | 弹层内：`Keep it connected` → `Disconnect` | `Keep it connected` | Esc/遮罩不关闭（persistent）；点任一方后焦点回行按钮 | 行动作按钮 |
| Account — 恢复弹层 | 文件选择按钮 → 备份按钮 → `Keep everything` → `Restore everything` | `Keep everything` | persistent；成功后重载；失败后 alert 可读（`role="alert"`），焦点留在弹层内 | 关闭后回到 `Restore from a backup…` 按钮 |
| Account — 删除弹层 | 备份按钮 → 确认输入 → `Keep my account` → `Delete everything` | `Keep my account` | persistent；失败后 alert；焦点回输入框或留在弹层 | 关闭后回到 `Delete my account` |
| API keys | Provider → Base URL → Fast → Smart → Secret key → Label → `Save key` → `Cancel` | 表单展开时第一个字段（Provider select 已有焦点或 Base URL，取决于展开方式） | 首个无效字段；表单级 alert 播报 | 保存成功后焦点回 `Paste your own key` / `Sign in with OpenRouter` |

- 不对任何新控件用 `outline-none` 覆盖全局 `:focus-visible`（`main.css:579-583` 2px `--brand` 轮廓）；`UiSegmented` 等自带 `focus-visible` 的组件沿用。
- 表单 `Enter` 提交（原生 `form @submit.prevent`，同导出 `ApiKeys.vue:237-241`）。
- 弹层打开时背景不可滚动（`UiModal:48-57` 已设 `body.overflow`）。

### 11.3 对比度审计（WCAG 2.x 相对亮度公式，verified 已计算）

沿用 M1 基线 §8.3，并新增本基线用到的组合：

| 组合 | Light | Dark | 判定 | 用于 |
|---|---|---|---|---|
| `--text-muted` / `--surface` | 5.46:1 | 5.48:1 | AA | 说明、状态行、元信息 |
| `--text-muted` / `--surface-mute` | 5.18:1 | 5.17:1 | AA | 卡片内说明、Calendar sheet 说明 |
| `--text-soft` / `--surface-sunken` | 5.82:1 | 6.07:1 | AA | 图标块图标 |
| `--text-soft` / `--surface` | 6.75:1 | 7.34:1 | AA | 次要正文 |
| `--danger` / `--surface` | 4.91:1 | 6.09:1 | AA | `UiBtn variant="danger"` 文字 |
| `--danger-text` / `--danger-soft` | 5.32:1 | 7.69:1 | AA | 错误 alert、断开/删除错误 |
| `--warn-text` / `--warn-soft` | 6.07:1 | 9.94:1 | AA | 删除/恢复提醒块 |
| `--brand` / `--brand-soft` | 4.82:1 | 7.56:1 | AA | 范围 chip、链接 |
| `--success-text` / `--surface` | 5.21:1 | 9.80:1 | AA | 成功状态文字（若用） |
| `--success-text` / `--success-soft` | **4.44:1** | 9.36:1 | **Light 低于 4.5** | 不用于必要状态文字（沿用 M1 规则 §8.3）；本基线新状态不用 `UiBadge tone="success"` 承载必要文字；`ApiKeys.vue` 既有 `In use` 徽标保持导出原样 |
| `--text-faint` / `--surface` | **3.22:1** | **3.76:1** | 低于 4.5 | 仅装饰；新表面不用 |

**硬规则：**
1. 新表面说明/状态/元信息一律 `text-text-muted` 或更深，不用 `text-text-faint`。
2. 状态不只靠颜色：`UiStatusLine` = 圆点 + 文字；`progressbar` 有文字百分比；错误有图标 + 文案。
3. 危险/警示块用 `--danger-*` / `--warn-*` 文字色（均 ≥4.5:1），不用亮色 `--danger-bright` 作为文字。

### 11.4 语义、ARIA 与错误关联

- **Tabs**：`nav aria-label="Settings"` + `button[aria-current="page"]`（既有 `settings.vue:30-47`）；不发 `role="tab"` 给设置 tab（避免要求 `aria-controls`/`tabpanel` 全套，既有一致）。
- **Integrations 分组筛选**：若用 `UiSegmented`（`role="tablist"` / `role="tab"` + `aria-selected`），其容器需有 `aria-label`（`integrations.hub.kind`）；筛选结果区 `aria-live` 可选（不强制）。
- **搜索输入**：`type="search"` 或 `type="text"` + `aria-label`；清除按钮 `aria-label`。
- **行状态**：`UiStatusLine` 自带 `role="status"`；多个行的状态同时出现时首屏读屏会逐个读出（可接受；避免把整张列表包进 `aria-live`）。
- **表单**：`UiTextField` 生成 `<label for>`、`aria-invalid`、`aria-describedby` 指向 `<id>-error`；表单级错误 `role="alert"`；提交中 `aria-busy`。
- **进度条**：`role="progressbar"` `aria-valuemin="0"` `aria-valuemax="100"` `aria-valuenow` `aria-label`（如 "Backup progress" / "Restore progress"）。
- **弹层**：`UiModal` 已提供 `role="dialog" aria-modal="true" aria-labelledby` + 焦点陷阱；`persistent` 用于破坏性/进行中流程。
- **目标尺寸**：手机所有主操作与行的动作按钮 ≥44px 高（`UiBtn size="lg"` 44px；小按钮 `size="sm"` 32px 仅用于桌面/辅助，手机改用 `lg` 或保证行高）。
- **reflow**：320px 宽 / 400% 缩放不丢内容、不横向滚动；文本间距覆盖不裁剪（WCAG 1.4.12）；焦点不被固定元素遮挡（2.4.11）。
- **动效**：150–300ms 过渡，`motion-reduce:transition-none`；进度条宽度过渡可保留（`motion-reduce` 下无过渡亦可接受）；动效不承载唯一信息。

---

## 12. 新 i18n 键（`overlay/i18n/locales/<code>/selfhosted.json` → `selfhosted.m4.*`）

英文权威文本如下；其余 6 种语言同文件先回退英文（同 M1 §9 做法：`fallbackLocale: 'en'`，不显示 key 名），翻译后续补齐。**复用官方键**的地方不新增。

### 12.1 Tabs 与通用

| key | English（权威） |
|---|---|
| `selfhosted.m4.tabs.spending` | "Spending" |

### 12.2 Usage

| key | English（权威） |
|---|---|
| `selfhosted.m4.usage.intro` | "Real AI cost on this instance, from its local ledger. You pay your model provider directly; BiliMind takes nothing." |
| `selfhosted.m4.usage.today` | "Today" |
| `selfhosted.m4.usage.week` | "This week" |
| `selfhosted.m4.usage.percentOfLimit` | "{n}% of daily limit" |
| `selfhosted.m4.usage.resetsAt` | "Resets at {when}" |
| `selfhosted.m4.usage.weekSub` | "{days} days from your local ledger" |
| `selfhosted.m4.usage.byStage` | "This week by kind of work" |
| `selfhosted.m4.usage.byStageEmpty` | "No cost recorded this week yet." |
| `selfhosted.m4.usage.manageSpending` | "Limits, by course and recent calls" |
| `selfhosted.m4.usage.emptyBody` | "Costs appear here after your first request to your model provider." |
| `selfhosted.m4.usage.noKeyTitle` | "No AI provider yet" |
| `selfhosted.m4.usage.noKeyBody` | "Add a DeepSeek, OpenRouter or custom provider key to start using AI." |
| `selfhosted.m4.usage.addKey` | "Add an AI key" |
| `selfhosted.m4.usage.limitReached` | "You've reached today's limit. Raise it in Spending." |
| `selfhosted.m4.usage.loadFailed` | "Your usage didn't load." |

### 12.3 Integrations

| key | English（权威） |
|---|---|
| `selfhosted.m4.integrations.name.moodle` | "Moodle" |
| `…name.classroom` | "Google Classroom" |
| `…name.timetable` | "Timetable link" |
| `…name.teams` | "Microsoft Teams" |
| `…name.googlecalendar` | "Google Calendar" |
| `…name.googledrive` | "Google Drive" |
| `…name.googledocs` | "Google Docs" |
| `…name.notion` | "Notion" |
| `…name.obsidian` | "Obsidian" |
| `…name.dropbox` | "Dropbox" |
| `…name.youtube` | "YouTube" |
| `…name.khanacademy` | "Khan Academy" |
| `…name.coursera` | "Coursera" |
| `…name.quizlet` | "Quizlet" |
| `…name.chatgpt` | "ChatGPT" |
| `…name.claude` | "Claude" |
| `…name.openrouter` | "OpenRouter or your own key" |
| `…name.telegram` | "Telegram" |
| `…name.whatsapp` | "WhatsApp" |
| `…name.gmail` | "Gmail" |
| `selfhosted.m4.integrations.unavailable` | "Not available on this self-hosted instance" |
| `selfhosted.m4.integrations.disconnect` | "Disconnect" |
| `selfhosted.m4.integrations.disconnectTitle` | "Disconnect {name}?" |
| `selfhosted.m4.integrations.disconnectBody` | "Future changes from {name} won't come in. What is already in BiliMind stays." |
| `selfhosted.m4.integrations.disconnectKeep` | "Keep it connected" |
| `selfhosted.m4.integrations.disconnected` | "{name} is disconnected. Imported items stay in BiliMind." |
| `selfhosted.m4.integrations.disconnectFailed` | "{name} wasn't disconnected. Try again." |
| `selfhosted.m4.integrations.syncDone` | "{name} is up to date" |
| `selfhosted.m4.integrations.syncFailed` | "{name} didn't answer. Try again in a minute." |
| `selfhosted.m4.integrations.sheetNote` | "This link is read on this instance. Changes in your calendar feed come in on the next sync." |
| `selfhosted.m4.integrations.limit.hosted` | "This connection runs through BiliMind's hosted services. This self-hosted instance does not use them, so the connection can't be made here." |
| `selfhosted.m4.integrations.limit.hostedAlt` | "You can still add the same material by uploading files, pasting text or adding links in Notes." |
| `selfhosted.m4.integrations.limit.config` | "This needs a Google sign-in client configured on this instance. It isn't set up here." |
| `selfhosted.m4.integrations.limit.configAlt` | "You can still upload files or add links in Notes." |
| `selfhosted.m4.integrations.quizletNote` | "Open the set on Quizlet, choose Export, copy the text and paste it here. Cards go to My notes." |

（`…name.*` = `selfhosted.m4.integrations.name.*`。）

### 12.4 Account / 备份 / 恢复 / 删除

| key | English（权威） |
|---|---|
| `selfhosted.m4.account.profileTitle` | "Profile" |
| `selfhosted.m4.account.profileNote` | "This instance has one account. Its name and preferences are kept on this server." |
| `selfhosted.m4.account.avatarNote` | "Avatar pictures aren't supported on this self-hosted instance; your initials are shown." |
| `selfhosted.m4.account.nameLabel` | "Display name" |
| `selfhosted.m4.account.nameRequired` | "Enter a display name." |
| `selfhosted.m4.account.username` | "Username" |
| `selfhosted.m4.backup.archiveNote` | "For reading and other apps. Uploaded files, chats and settings are not in this archive — use Full backup for those." |
| `selfhosted.m4.backup.fullTitle` | "Full backup" |
| `selfhosted.m4.backup.fullText` | "Everything needed to restore this instance: all courses, notes, boards, chats, flashcards, plans, tasks, grades, uploads, attachments, recordings, settings and preferences. AI keys are not included." |
| `selfhosted.m4.backup.fullButton` | "Download full backup" |
| `selfhosted.m4.backup.working` | "Packing your backup…" |
| `selfhosted.m4.backup.phase.database` | "Copying the database…" |
| `selfhosted.m4.backup.phase.files` | "Packing your files…" |
| `selfhosted.m4.backup.phase.archive` | "Finishing the archive…" |
| `selfhosted.m4.backup.done` | "Backup downloaded." |
| `selfhosted.m4.backup.failed` | "The backup couldn't be made. Nothing was changed. Try again." |
| `selfhosted.m4.backup.storageHint` | "Free up space on the server and try again." |
| `selfhosted.m4.backup.progressAria` | "Backup progress" |
| `selfhosted.m4.restore.title` | "Restore from a backup" |
| `selfhosted.m4.restore.intro` | "This replaces all current data and settings with the backup. Download a backup first if you want to keep what is here now." |
| `selfhosted.m4.restore.chooseFile` | "Choose backup file" |
| `selfhosted.m4.restore.badFile` | "Choose a BiliMind backup .zip file." |
| `selfhosted.m4.restore.confirm` | "Restore everything" |
| `selfhosted.m4.restore.keep` | "Keep everything" |
| `selfhosted.m4.restore.phase.uploading` | "Uploading the backup…" |
| `selfhosted.m4.restore.phase.validating` | "Checking the backup…" |
| `selfhosted.m4.restore.phase.restoring` | "Restoring your data…" |
| `selfhosted.m4.restore.progressAria` | "Restore progress" |
| `selfhosted.m4.restore.done` | "Backup restored. Reloading…" |
| `selfhosted.m4.restore.failed` | "The backup couldn't be restored. Nothing was changed." |
| `selfhosted.m4.restore.manual` | "Restoring on this instance runs on the server. Follow the restore steps in the self-hosting runbook." |
| `selfhosted.m4.restore.manualLink` | "Open the restore runbook" |
| `selfhosted.m4.delete.title` | "Delete all data on this instance" |
| `selfhosted.m4.delete.text` | "Deletes all of your data on this instance: courses, notes, chats, files and settings. This can't be undone. The sign-in account stays." |
| `selfhosted.m4.delete.item.courses` | "Courses, lessons and lesson content" |
| `selfhosted.m4.delete.item.notes` | "Notes and whiteboards" |
| `selfhosted.m4.delete.item.chats` | "AI chats" |
| `selfhosted.m4.delete.item.cards` | "Flashcards, plans, tasks, deadlines and grades" |
| `selfhosted.m4.delete.item.files` | "Uploaded files, attachments and recordings" |
| `selfhosted.m4.delete.item.settings` | "Settings and preferences" |
| `selfhosted.m4.delete.item.logs` | "Local logs" |
| `selfhosted.m4.delete.item.keys` | "AI keys (you'll need to add them again)" |
| `selfhosted.m4.delete.stays` | "Nothing is kept except this instance itself and its sign-in password." |
| `selfhosted.m4.delete.backupHint` | "This can't be undone. Download a full backup first if you want to keep anything." |
| `selfhosted.m4.delete.backupFirst` | "Download a backup first" |
| `selfhosted.m4.delete.typePhrase` | "Type DELETE to confirm" |
| `selfhosted.m4.delete.errConfirm` | "Type your password to continue." |
| `selfhosted.m4.delete.errPassword` | "That password isn't right." |
| `selfhosted.m4.delete.working` | "Deleting your data…" |
| `selfhosted.m4.delete.done` | "All data on this instance was deleted." |

### 12.5 自定义 Provider / 单用户面板 / Preferences 修正

| key | English（权威） |
|---|---|
| `selfhosted.m4.provider.customOption` | "Custom (OpenAI-compatible)" |
| `selfhosted.m4.provider.baseUrl` | "Base URL" |
| `selfhosted.m4.provider.fastModel` | "Fast model" |
| `selfhosted.m4.provider.smartModel` | "Smart model" |
| `selfhosted.m4.provider.smartHint` | "Used for harder work. Leave empty to use the fast model." |
| `selfhosted.m4.provider.customBadge` | "Custom" |
| `selfhosted.m4.provider.saved` | "Custom provider saved and in use." |
| `selfhosted.m4.provider.switched` | "That key is now the one in use." |
| `selfhosted.m4.provider.errSwitch` | "Could not switch to that key. Try again." |
| `selfhosted.m4.provider.errSave` | "That didn't save. Try again." |
| `selfhosted.m4.provider.errUrlRequired` | "Enter the base URL of your OpenAI-compatible endpoint." |
| `selfhosted.m4.provider.errUrlInvalid` | "That doesn't look like a URL. It starts with http:// or https://" |
| `selfhosted.m4.provider.errOfficial` | "The official BiliMind service can't be used here. Enter your own OpenAI-compatible endpoint." |
| `selfhosted.m4.provider.errFastRequired` | "Enter the model name for fast work." |
| `selfhosted.m4.provider.errSmartRequired` | "Enter the model name for harder work." |
| `selfhosted.m4.provider.errKeyRequired` | "Enter the API key for this endpoint." |
| `selfhosted.m4.provider.current` | "In use: {provider}" |
| `selfhosted.m4.provider.currentWithModels` | "In use: {provider} · fast {fast} · smart {smart}" |
| `selfhosted.m4.provider.emptyHint` | "Add a DeepSeek or OpenRouter key, or connect your own OpenAI-compatible endpoint." |
| `selfhosted.m4.plan.title` | "This instance is self-hosted for one user." |
| `selfhosted.m4.plan.body` | "There is no plan, subscription, billing or credits here. You pay your model provider directly, and this server keeps its own ledger of what it cost." |
| `selfhosted.m4.plan.planLabel` | "Plan" |
| `selfhosted.m4.plan.planValue` | "Local (single user)" |
| `selfhosted.m4.plan.paymentLabel` | "Payment" |
| `selfhosted.m4.plan.paymentValue` | "None — nothing is billed here." |
| `selfhosted.m4.plan.usageBtn` | "View usage" |
| `selfhosted.m4.plan.spendingBtn` | "Spending limits" |
| `selfhosted.m4.team.body` | "Teams, classes and invitations are part of BiliMind's hosted services. This self-hosted instance doesn't run them: there are no members to add and nothing to share." |
| `selfhosted.m4.team.members` | "Members" |
| `selfhosted.m4.team.you` | "You" |
| `selfhosted.m4.team.owner` | "Owner · the only account on this instance" |
| `selfhosted.m4.prefs.shareSingle` | "No classes on this self-hosted instance. Nothing is shared with anyone." |

**复用的官方 key（7 语言齐备，verified）：** `settings.tabs.{usage,preferences,integrations,account,plan,keys,team}`、`settings.signOut`、`settings.usage.{ownKey,limits,today,week,spentAria,on.*}`、`settings.prefs.{shareLabel,errSave,...}`、`settings.backup.{title,text,all,sheet}`、`settings.delete.{title,open,typePassword,confirm,keep,done,err}`、`settings.calendar.*`、`settings.assistants.{copyLink,copied,errCopy}`、`integrations.{what.*,name.*,groups.*,syncNow,cancel,all,notConnected,stopped,working,workingChecked,waiting,checking,connected,connectedTo,linkMade,notSetUp,inBrowser,act.*,hub.*,imp.*}`、`common.{close,retry,loading,saved,notSaved,cancel,delete,done}`、`ui.*`。

---

## 13. 界面所需数据/状态字段与并行契约问题（DEV-89 / DEV-90）

> 本节只列界面需要什么与需要 @valve 确认什么；不阻塞等待答案。实现时以 @valve 在 DEV-89 / DEV-90 评论贴出的契约为准，在组件边界做映射。

### 13.1 界面所需字段清单（按接口，assumed）

| 接口（假定） | 界面使用方 | 所需字段 / 行为 |
|---|---|---|
| `GET /api/search?q&course_id` | 官方 `SearchPalette.vue` / `useSearch.ts` | `SearchResponse` 完整形状（§8.2）；`groups: []` 表示「不可检索」（`short`）；空组表示「无结果」（`empty`）；`degraded` 仅降级时 `true`；`snippet` 用 `HL_OPEN`/`HL_CLOSE` 私用码位、纯文本 |
| `POST /api/companion/links/unfurl` | 链接类集成（Dropbox/YouTube/Khan/Coursera）、Notes/聊天附件、AC-SRC-05 | 请求 `{url}`；响应 `LinkPreview { url, title, provider, thumbnail, embed_url }`（`types.ts`）；422 = 拒绝（私网/本地/非法）；网络失败返回非 2xx 使客户端返回 null 并允许下次重试；不泄漏内网信息 |
| `GET /api/companion/usage` | Usage tab（§3.1） | `today_usd`、`week_usd`、`by_stage[{stage,usd,percent}]`、`caps{day_usd,run_usd}`、`day_resets?`；兼容字段 `plan:'local'`、`own_key:true`、`credits:0`、`credits_expire_at:null`、`packs:[]`、`plan_ai?:false`；401/5xx 由通用错误处理 |
| `GET /api/credentials` | API keys 列表 + 摘要行 + Integrations 的 openrouter 行 | 每项 `{ id, provider:'openrouter'|'deepseek'|'custom', label, last_four, active, created_at, last_used_at? }`；custom 项追加 `base_url`、`model_fast`、`model_smart`；**绝不返回密钥明文** |
| `POST /api/credentials` | 自定义 provider 表单 | 接受 `{ provider:'custom', base_url, model_fast, model_smart?, key, label? }`；成功 201 返回同上 view（`active:true`）；422 `errors` 键 `provider`/`base_url`/`model_fast`/`model_smart`/`key`/`label`；拒绝 `provider:'bilimind'` 与 `bilimind.com`/`*.bilimind.com` 主机（明确消息） |
| `POST /api/credentials/:id/activate`、`DELETE /api/credentials/:id` | 切换 / 移除 | 保持现有语义（`handler.ts:485-499`） |
| `GET /api/companion/feed`、`POST /api/companion/feed` | Calendar sheet | `GET → { url: string | null }`（绝对 URL，含 token，指向 `GET /api/companion/feed/<token>.ics`，无需登录、只读）；`POST → { url }` 新 token，旧 token 立即失效；失败返回错误 |
| `POST /api/companion/ingest/ics` | Timetable sheet / Sync now | 请求 `{ url }` 或 `{ ics_text }`；响应 `IcsImportResult { connection, created{slots,sessions,deadlines}, updated }`（`repo.ts:84-90`）；错误：422（非法/私网/不可解析）/502（抓取失败）带可读 `message`；重复导入不重复建对象（AC-SRC-11） |
| `DELETE /api/companion/connections/:id` | 断开 Timetable | 删除连接记录，已导入数据保留；不存在 404 |
| `POST /api/companion/backup`（或流） | 完整备份（Account） | 状态/进度（`phase`、`percent?`）、失败 `code`+`message`（`enospc` 等）、`Content-Disposition` 文件名；不含密钥文件；含 DB 一致快照 + `files/` + `config/` |
| `POST /api/companion/restore`（或仅 runbook） | 恢复（Account） | 接受 zip；阶段 `validating`/`restoring` 与进度；失败 `code`（`invalid_archive`/`integrity_failed`/`unsupported_version`/`enospc`）+ `message`，原数据不变；成功后会话语义（是否需重登） |
| `DELETE /api/companion/data`（或 `POST …/delete`） | 删除全部数据（Account） | 确认凭据（密码或短语，Q6）；成功 200/204；失败 401/422/5xx；原子性或失败可重试；不重新播种示例（Q7）；不删除登录密码本身 |
| 既有 `PATCH /api/auth/profile { name }` | Profile | 保持 `handler.ts:93-120` 行为 |
| 既有 `GET /auth/me` | Profile / Plan / Team | `user{name,email,avatar_url}`、`organization{role,is_owner,plan}`、`subscription{plan:'local',plan_label:'Local'}` |

### 13.2 契约疑问（写入报告，交给 @valve / @trigger 路由）

| # | 问题 | 本基线默认假设（不阻塞） |
|---|---|---|
| Q1 | `/api/search` 的响应字段是否完全按 `exported/app/types/api.ts:1838-1857`？`groups: []`（不可检索）与「空组（无结果）」是否按 §8.1 区分？`label` 是服务端本地化还是英文？`snippet` 的 `HL_OPEN/HL_CLOSE` 码位是否与 `~/utils/highlight` 一致？ | 是；`label` 用当前语言（或英文由 `shell.json` 兜底） |
| Q2 | `POST /companion/links/unfurl` 对私网/本地/非法 URL 返回 422（客户端按空预览处理，不重试）；网络失败返回 5xx/502（客户端返回 null 可重试）——与 DEV-89 实现一致？ | 是（依据 `links.ts:80-89`） |
| Q3 | `/companion/usage` 的 `week_usd` 与 `by_stage` 的「本周」窗口：滚动 7 天、自然周（周一起，按用户时区）还是其它？`percent` 是占本周合计还是占某上限？`today_usd` 是否与 `GET /companion/spending` 的 `today_usd` 严格相等（含缓存的排除规则）？ | 滚动 7 天（含今日）；`percent = usd / week_usd * 100`；`today_usd` 同 `spentToday` |
| Q4 | 自定义 provider：`POST /credentials` 的字段名（`base_url`/`model_fast`/`model_smart`/`key`/`label`）；`smart` 模型是否必填（空则用 fast？）；密钥是否允许任意字符（不限 `sk-`）；`GET /credentials` 是否返回 `base_url`/`model_fast`/`model_smart`；`provider` 取值是否为 `'custom'`；`activate`/`remove` 是否对 custom 生效；base URL 是否允许 http/私网（本地模型）——客户端按允许处理，仅拒 `bilimind.com` 及子域 | 字段名如上；smart 可空回退 fast；任意口令；返回三字段；`'custom'`；http/私网允许 |
| Q5 | 日历订阅 `GET/POST /companion/feed` 的 URL 形态与 token 失效语义；是否要求登录态（UI 假定需要 Bearer，页面内调用 `useApi`）；`ingest/ics` 的错误码与「私网地址」拒绝行为；`DELETE /companion/connections/:id` 是否为保留接口、已导入数据保留 | URL 为绝对地址；feed 需要登录；ingest 422/502；DELETE 可用 |
| Q6 | 删除全部数据：删除端点是否校验确认凭据（密码 or 确认短语）？是否包含 `keys.json`（AI 密钥）？是否删除 `logs/`、`backups/`？登录密码/auth 文件是否保留？失败是否保证原子（不部分删除）？ | 若可：校验密码（`settings.delete.typePassword`）；包含密钥；删除日志与业务数据；保留登录凭据；失败不改数据。否则改为短语「DELETE」+ 客户端确认 |
| Q7 | 删除全部数据后是否保留 `starter_seeded` 标记（避免重启后重新播种示例课程）？ | 保留/不重播；删除后 `/app` 为空状态 |
| Q8 | 恢复是由在线接口执行，还是按 runbook 手工停服执行？若在线：接口路径、上传方式、进度/阶段、会话是否失效；若离线：UI 只给说明 + runbook 链接 | 在线接口优先；若 DEV-90 只做 runbook，则 UI 降级为说明弹层（不出假恢复按钮） |
| Q9 | 完整备份的进度协议：任务轮询、SSE，还是直接流式 zip（无进度百分比）？是否可取消？是否保留在 `backups/`（列表）？文件名格式？ | 任一皆可，UI 兼容：有进度显示进度条，无进度显示阶段文案；文件名读 `Content-Disposition` |
| Q10 | 存储失败（磁盘满/写入失败）的错误形状：HTTP 5xx + `code`/`message`？UI 直接把服务端 `message` 作为 detail 展示 | 是；`code: 'enospc'` 时显示 `storageHint` |
| Q11 | `GET /credentials/storage` 在 Web 宿主上的 `encrypted` 语义（`apps/web/src/vault.ts` / `BILIMIND_MASTER_KEY`）；`KeyStorage.vue` 的 "This computer has no system keychain…" 文案在 Web 是否需要另写（但改了会破坏桌面 e2e 断言 `This computer has no system keychain`——§15.1） | 不改文案；如 Operator 要求改，仅加 `!isDesktopApp()` 分支的新 key，需同步更新桌面/Web e2e 断言 |

---

## 14. 实施清单（@palette 在 M4 UI 切片使用）

| # | 路径（相对 `apps/companion/`） | 动作 | 说明 |
|---|---|---|---|
| 1 | `overlay/app/pages/app/settings.vue` | 修改（既有 overlay） | Web：9 tab + `?open=`；桌面：保持 4 节（`isDesktopApp()` 门控）；默认 section Web=`usage` / 桌面=`keys` |
| 2 | `overlay/app/components/companion/settings/Usage.vue` | 新建（同名覆盖导出 `Usage.vue`） | 自托管真实用量（§3）；不渲染 Pro/credits/packs |
| 3 | `overlay/app/companion/integrations/catalog.ts` | 新建 | 20 条目录清单 + 分组 + 图标 + 能力层 + 动作 + 阶段映射/回退规则（可拆 `usage-stages.ts`） |
| 4 | `overlay/app/components/companion/settings/Integrations.vue` | 新建 | 顶栏、搜索、分组筛选、分组列表、行状态、sheet 调度、`?open=` 处理 |
| 5 | `overlay/app/components/companion/settings/integrations/*.vue`（可选拆分） | 新建 | `TimetableSheet`（包 `CompanionCreateIcsForm`）、`CalendarSheet`（包 `CompanionSettingsCalendar`）、`UnavailableSheet`、`QuizletSheet`（包 `CompanionImportsQuizletModal`） |
| 6 | `overlay/app/components/companion/settings/Account.vue` | 新建 | Profile、学习归档（`CompanionSettingsBackup`）、完整备份、恢复、删除（§5） |
| 7 | `overlay/app/companion/data/backup.ts` | 新建（可选） | 备份/恢复/删除 API 封装、Bearer 下载、进度状态 |
| 8 | `overlay/app/components/companion/settings/PlanBilling.vue` | 新建 | 单用户真实状态（§7.1） |
| 9 | `overlay/app/components/companion/settings/Team.vue` | 新建 | 单用户真实状态（§7.2） |
| 10 | `overlay/app/components/account/ApiKeys.vue` | 同名覆盖（最小 diff） | 追加 Custom provider 选项与字段、行信息、当前生效摘要（§6） |
| 11 | `overlay/app/components/companion/settings/Preferences.vue` | 修改（既有 overlay） | 仅 Share 行改单用户诚实状态（§7.3）；其余不动 |
| 12 | `overlay/i18n/locales/{en,ru,uz,es,pt,fr,tr}/selfhosted.json` | 修改 | 追加 `m4.*` 键（§12）；`en` 权威 |
| 13 | `apps/companion/overlay/app/pages/app/connect.vue` | 不修改（可选清理） | `/app/connect` 已由中间件重定向到 `?section=integrations`（`companion-home.global.ts:29`）；不再可达，留给后续清理 |
| 14 | `apps/web/test/e2e-m2-chat.mjs:1128` | 修改（仅此一处断言） | `'AI key'` → `'API keys'`（Web 标签改为官方文案）；见 §15.1 |
| 15 | 新增 M4 UI 冒烟 e2e（建议，另 PR 或同 PR） | 新建 | 走查 §15.2 的关键路径（9 tab、?section=*、?open=chatgpt、Usage 空/有数据、自定义 provider 校验、备份/恢复/删除确认） |

**禁止事项：**
- 不改 `exported/` 任意文件；不新增设计令牌；不写裸 hex。
- 不改 `KeyStorage.vue` / `Spending.vue` / `Preferences.vue`（除 §7.3 Share 行）的既有英文文案与结构（现有 e2e 依赖）。
- 不挂载导出 `Usage.vue` / `Assistants.vue` 原样（会显示虚假 Pro/credits 或不可用的 `/mcp` 地址）。
- 不在设置页渲染 Buy / Upgrade / Checkout / 假订阅成功 / 假成员 / 假邀请按钮。
- 不把完整备份做成「未完成就下载」；不把恢复/删除做成可 Esc 误关的弹层。
- 不在 UI 日志/文案/错误里回显完整密钥、密码或 token。

---

## 15. 测试影响与验收对照

### 15.1 既有测试影响（verified：逐条读断言）

| 测试 | 断言 | 对实现的要求 |
|---|---|---|
| `apps/companion/test/e2e.mjs:203-207`（桌面，CI ubuntu） | `/app/settings` 有按钮 `AI key`、`Preferences`；**没有** `Plan & billing` | 桌面端保持 M1 4 节与 `AI key` 标签（`isDesktopApp()` 门控，§2.3） |
| `apps/companion/test/e2e.mjs:225` | 出现 `This computer has no system keychain` | 不改 `KeyStorage.vue` 文案 |
| `apps/companion/test/e2e.mjs:318-320` | `?section=spending` 出现 `Writing a lesson` 与课程名 | Spending tab 与 `spendView` 数据不变 |
| `apps/companion/test/e2e.mjs:221-224` | `?section=keys` 可添加 key、`#cred-provider`、`Secret key`、`Save key`、`In use`、`wxyz` | `ApiKeys.vue` 同名覆盖保留这些选择器/文案与 DeepSeek 选项 |
| `apps/web/test/e2e-m1.mjs:134-154` | `?section=logs` 标题 `Local logs`、日志文案、导出按钮 | 保留 Local logs tab 与组件 |
| `apps/web/test/e2e-m1.mjs:202-208` | `?section=preferences` 有 `About this instance`、自托管声明、AGPL、版本、语言切换 | About 组件留在 Preferences 下方；可读性不变 |
| `apps/web/test/e2e-m2-nonchat-ai.mjs:606-613` | `?section=keys` 文本含 DeepSeek/wxyz/In use；`?section=spending` 含 `Spending` 与 `daily limit` | API keys tab 默认渲染 key 列表；Spending tab 保留标题与文案 |
| `apps/web/test/e2e-m2-chat.mjs:1128`（不在 CI web-smoke；本地/全量跑） | 按钮名精确等于 `AI key` | Web 标签改为 `API keys` 后需更新该断言（§14 #14） |
| `apps/web/test/e2e-m3b.mjs:1266-1279` | Preferences 时区、日期格式、4 个提醒开关 | 不改 Preferences 这些区块 |
| `apps/web/test/e2e-m3b.mjs:1777-1792` | `Settings` H1 | 保留 `h1` 文案 `Settings`（可改为 `settings.title` 亦为 "Settings"） |

### 15.2 验收对照（供 @palette 自查 / @filter 复核）

| AC | 本基线落点 | 证据方式 |
|---|---|---|
| AC-SET-08 官方 7 标签齐全且每项真实 | §2.1、§3、§4、§5、§6、§7 | 走查 Web `/app/settings` 9 tab；逐 tab 截图；无假控件 |
| AC-SET-12 Usage 真实用量 | §3.1–§3.5 | 空账本 → 空态；一次 fake provider 调用后今日/本周/按阶段与 Spending/账本一致；无 Pro/credits |
| AC-SU-10 Plan/credits 真实状态 | §3.2、§7.1 | `?section=plan` 无 Upgrade/Buy/价格；无 credits 假数 |
| AC-SU-09 Team 单用户状态 | §7.2 | `?section=team` 1 个成员、无邀请 |
| AC-SET-11 自定义 provider | §6 | 表单校验各错误；保存后不回显 key；切换后请求发往新 endpoint（抓包）；禁 `bilimind.com`；`GET /credentials` 摘要 |
| AC-SET-05 / AC-SRC-07 集成目录 | §4.1–§4.4 | 20 条齐全、7 分组、官方 `what` 描述；截图 320/768/1440 |
| AC-SRC-09 集成失败提示/保留入口/重试 | §4.5–§4.7 | mock：ingest 失败、feed 失败、断开失败、日历 make 失败；入口仍在；可重试 |
| AC-SRC-10 状态与 Sync now | §4.5–§4.7 | 未连接/等待/已连接/检查时间/停止工作 各态走查；Sync now 成功/失败 |
| AC-SRC-12 断开 | §4.6 | 确认弹层；断开后行转未连接；导入数据保留说明 |
| AC-HOST-04 日历订阅 | §4.7 | `Make my calendar link` → URL → `Make a new link` 确认 → 旧链接 401/404、新链接可读；说明文案保留 |
| AC-EXP-04/05 备份 | §5.3 | 学习归档 zip 内容；完整备份 zip 含 DB/files/config 且无密钥；进度/失败态 |
| AC-EXP-06 恢复 | §5.4 | 备份 → 变更 → 恢复；失败不改现有数据；全新环境走 runbook（如 Q8） |
| AC-EXP-07 / AC-SET-09 / AC-DATA-10 删除全部数据 | §5.4 | 后果清单 + 二次确认 + 先备份入口；删除后各模块为空、无残留、不重播示例 |
| AC-EXP-08 中途失败与进度 | §5.3–§5.4、§9.1 | 磁盘满/断网/刷新：错误可见、可重试、不交付半截文件；长操作有进度/阶段 |
| AC-EXP-09 手机导出 | §11.1 | 390px 下载可用或明确限制说明；无死点击 |
| AC-SET-06 数据管理入口 | §5 | Account tab 中备份/恢复/删除可发现可操作 |
| AC-SET-10 / AC-SET-01/02/07 不回归 | §7.3、§15.1 | 既有 Preferences 测试全绿；Share 行显示单用户真实状态；Profile 名称保存真实生效 |
| AC-SRC-01..03 / AC-HOST-02 搜索 | §8 | 官方 SearchPalette 七态走查 + 范围 chip + 跳转定位（由 DEV-89 接口与 @filter 验收） |

---

## 16. 开放项与假设（标注）

| 项 | 状态 | 影响 / 获取方式 |
|---|---|---|
| 官方托管设置页像素对照 | unknown | 仓库无官方设置页组件；以 `settings.json` / `integrations.json` 与 M1 已验收版式为基准 |
| `integrations.json` 的 key → 分组映射 | inferred | 本基线 §4.1 给推断分组；若 Operator/@wire 有官方截图，可按图微调分组归属（不影响条目齐全性） |
| 自定义 provider 接口字段与 smart 是否必填 | assumed | 见 Q4；按 DEV-89 契约在组件边界映射 |
| `/companion/usage` 真实字段名与「本周」窗口 | assumed | 见 Q3 |
| 恢复是在线接口还是 runbook | assumed | 见 Q8；若离线，UI 降级为说明弹层 + runbook 链接，不虚构在线恢复 |
| 删除确认凭据（密码 vs 短语）与是否含密钥 | assumed | 见 Q6；两种都已在基线给出版式 |
| 删除后示例课程重播 | assumed | 见 Q7；需 DEV-90 保留 `starter_seeded` 或等价标记 |
| `imports/youtube` 播放列表导入 | open | 不在 DEV-89 范围；无 key/未实现时单视频链接仍按普通链接预览保存（`links.ts:136-143`） |
| `DropBar.vue:304` 的 `/account?section=plan` 旧链接 | open（遗留） | `/account` 路由不在 `exported/app/pages`；不属 M4 改动面，记入 M5 parity 收口 |
| `useSearch.ts:450` 的 `/materials?material=` 跳转 | open（遗留） | 导出代码既有行为，`/materials` 无页面；M4 不改 SearchPalette，记入 M5 parity |
| `Ask` 无 key 提示文案仅提 DeepSeek/OpenRouter | open（小） | `asker.ts:464` 为 overlay 文件；新增 custom 后文案略窄；改动会触碰 `e2e-m2-chat.mjs:468/472` 断言，建议 M5 统一，不阻塞 M4 |
| Web 宿主 `KeyStorage.vue` 的 "This computer" 措辞 | open（小） | 改文案会破坏桌面 e2e；如需改，走 `!isDesktopApp()` 分支并同步更新断言（Q11） |
| `integrations.hub` 的「Tell us what to connect」表单 | 不实现 | 自托管无接收方；不渲染假提交控件 |
| 非 `en` 的 `selfhosted.m4.*` 翻译 | open | 先英文回退（`fallbackLocale: 'en'`），翻译后续补齐 |
| `e2e-m2-chat.mjs:1128` 的 `'AI key'` 断言 | 需更新 | Web 标签改为官方 `API keys` 的必然后果；同 PR 改一行 |
