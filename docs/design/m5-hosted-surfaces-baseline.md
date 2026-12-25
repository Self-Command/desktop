# M5 设计基线：单用户托管表面、公开/只读分享页与语音/转写/插图/视觉 UI 态

| 项 | 值 |
|---|---|
| Issue | DEV-122（父 [DEV-33](mention://issue/01a2a1c9-00b1-70b5-8ee7-2a4702e1c712)） |
| 适用实现 | DEV-125（@palette，M5 UI；在 @doop 基线之后） |
| 验收 | DEV-120 / DEV-121（@filter） |
| 状态 | Baseline v1 · 2026-12-25 |
| 设计基准 | `apps/companion/exported/` 官方组件、令牌与文案（不改、不重设计） |
| 关联依据 | [PRD](../product/bilimind-self-hosted-web-prd.md) §6、§8；[验收标准](../product/bilimind-self-hosted-web-acceptance-criteria.md)（AC-SU-09/10/11、AC-HOST-06/07..10、AC-AI-12/14/15/16、AC-CRT-13、AC-DEL-07、AC-UI-07、AC-DATA-05）；[架构方案](../architecture/self-hosted-web.md) §5、§8 Phase 2–3；ADR-001 决策 2（外部服务边界）与决策 7（单人自用口径）；并行契约 [DEV-123](mention://issue/01a2ab9f-98f1-703a-9606-d0256785d60e)（服务端 A：语音/转写/图像/视觉）、[DEV-124](mention://issue/01a2ab9f-a9e3-7a9b-9360-2fb97e657bea)（服务端 B：分享/公开页/单用户状态）；前置基线 [`m1-overlay-design-baseline.md`](m1-overlay-design-baseline.md)、[`m4-settings-integrations-baseline.md`](m4-settings-integrations-baseline.md) |
| 能力事实（Q3，Operator 2026-12-25 确认） | Operator 自配模型服务只有**读图（视觉）+ 语言大模型**；**无 TTS / STT / 图像生成**。语音/转写/插图的**主态是「未配置 + 原因 + 可重试/可设置」**；读图/视觉为**可用态**。不设计依赖假输出的成功态 |
| 范围 | 6 组表面：S1 单用户班级/小组入口与分享链接 · S2 套餐/额度/订阅/付款/credits 单用户表面 · S3 公开/只读/分享页 · S4 语音/朗读/口语/对话/转写 UI 态与能力设置 · S5 插图/8 类内容块/视觉理解 UI 态 · S6 手机浏览器完整流程的 M5 响应式与可点性修正 |
| 不做 | 不写实现代码；不改 `exported/`；不新增设计令牌；不定义服务端契约（只列界面所需字段与契约疑问）；不做 Doop 新视觉稿（本基线是官方组件/令牌映射，不引入新视觉语言，沿用 M4 先例）；不声称与 bilimind.com 的 classes / 教师端 / 机构 / 分享页像素级一致（这些页面组件不在 `exported/`，见 §1.4） |

**证据标签：** `verified` = 已读源码或已计算；`inferred` = 由已读代码推断；`assumed` = 依赖 DEV-123 / DEV-124 尚未公布的契约，实现时按对方在 issue 评论贴出的合约调整。路径若无前缀均相对仓库根目录；`overlay/` 路径为 `apps/companion/overlay/...`。

---

## 1. 范围、不变量与设计原则

### 1.1 表面清单（本基线覆盖 6 组）

| # | 表面 | 落点（Web） | 主要 AC | 交付形态 |
|---|---|---|---|---|
| S1 | 课程班级/分享面板与单用户入口 | `/app/courses/:id`（课程首页 ClassPanel）、`/app/d/:id`（DeadlineClass）、`/app/class/:id`（新兜底页）、Today、`/app/calendar`、课程菜单 | AC-SU-09、AC-SU-11 | 覆盖 `Panel.vue` + 新兜底页 + 小改 `course-menu.ts` |
| S2 | 套餐 / 额度 / 订阅 / 付款 / credits | `/app/settings?section=plan`、`section=usage`、`section=spending`、`section=keys` | AC-SU-10、AC-SET-12（不回归） | M4 基础上补充 `PlanBilling.vue` |
| S3 | 公开 / 只读 / 分享页 | `/shared/:code`（新，公开）、`/join/:code`（官方邀请 URL 形态兼容） | AC-SU-11、AC-HOST-06 | 新建页面 + 共享内容组件（官方页面不在 `exported/`） |
| S4 | 语音 / 朗读 / 口语 / 对话 / 转写 UI 态 + 能力设置 | `AudioBlock`、`SpeakingBlock`、`DialogueBlock`、`Transcript`、`ExplainAloud`、`CaptureSheet`、`RecordingPill`；设置 `?section=keys` 新能力块 | AC-AI-14、AC-AI-15、AC-CRT-13、AC-HOST-07/09、AC-DATA-05 | 能力门控覆盖组件 + 新设置块 + `CapabilityNotice` 系统组件 |
| S5 | 插图 / 8 类内容块 / 视觉理解 UI 态 | `IllustrationBlock`、`AnnotatedMedia`/`Video`/`Resource`/`Exam` 块、聊天附件、`PhotoImport`、`ConnectModal` | AC-AI-12、AC-AI-16、AC-CRT-13、AC-HOST-08/10 | 能力门控覆盖 + 照片导入覆盖 |
| S6 | 手机浏览器完整流程（M5 面） | 上述全部 + 既有主流程 | AC-DEL-07 | 响应式与 44px 可点性修正（§8） |

### 1.2 不变量（verified）

1. **`exported/` 只读。** `apps/companion/README.md:25`：`exported/` 为单向导出。`scripts/merge.mjs` 以 `overlay/` 同路径覆盖 `exported/`，新路径直接合入。新页面、新组件、新 i18n 全部落 `overlay/`。
2. **令牌是唯一颜色来源。** 只用语义令牌与 `Ui*` 组件；light/dark 值在 `exported/app/assets/css/main.css:78-250`（light）与 `:280-360`（dark）。不写裸 hex。**零新令牌。**
3. **文案走 i18n。** 本轮用 node 逐键比对 7 种语言（en/es/fr/pt/ru/tr/uz）：`recording.json`（58 键）、`shell.json`（131 键）、`settings.json`（164 键）、`integrations.json`（212 键）、`common.json`（31 键）键集合完全一致（missing 0 / extra 0，verified）；`today.json`、`course.json`、`check.json` 在非 `en` 语言有缺键（missing 510 / 102 / 72，extra 0，verified），沿用 `fallbackLocale: 'en'`（`05.i18n.ts:24-25`）回退英文。M5 新文案落 `overlay/i18n/locales/<code>/selfhosted.json` 的 `selfhosted.m5.*`；**不改** `exported/i18n/locales/*`。
4. **官方组件优先，复用已验收 overlay 组件。** 复用 `exported/app/components/ui/{Btn,TextField,Modal,Sheet,Badge,Card,EmptyState,Skeleton,Icon,Segmented,Menu,Toast}.vue`、`exported/app/components/blocks/BlockRenderer.vue`、`exported/app/components/companion/course/Cover.vue`；以及 `overlay/app/components/ui/{SettingRow,Switch,StatusLine}.vue`、`overlay/app/components/companion/selfhosted/Notice.vue`。
5. **单用户真实状态。** 不伪造多人成员、进度、订阅、订单、credits、音频、图片、转写（AC-SU-09/10/11、AC-UI-07）。每个官方入口保留；不能执行的动作给明确原因与下一步；不出现假按钮。
6. **桌面行为不回归。** 共享 overlay 同时进入桌面构建。M4 已确立 `isDesktopApp()` 门控（`overlay/app/pages/app/settings.vue:18,38`）；M5 的能力设置块与 Web 转写/口头讲解路径用 `!isDesktopApp()` 门控，桌面保持 M1/M4 版式与本地 Whisper 路径。CI 桌面 e2e 断言见 §11.1。
7. **Q3 能力事实优先。** 语音/转写/插图不做「尝试后失败」为主路径，也不显示任何假音频/假图片/假转写。未配置是**状态**，不是错误弹窗（沿用 `IllustrationBlock.vue:342-345` 的设计判断：降级态是完成态，不是故障）。
8. **视觉（读图）走已有通道。** 聊天附件与 `ask/media.ts` 已支持 `image_url` 内容部件（`overlay/shell/src/api/ask/media.ts:44-80`）；文本模型拒绝时由引擎映射为 `unsupported_capability` + `switch` 链接（`packages/engine/src/llm.ts:742-756`），UI 复用现有错误块，不另造一套。

### 1.3 关键设计决策（取舍，带理由）

| # | 决策 | 理由 | 备选与否决 |
|---|---|---|---|
| D1 | **能力状态先行（pre-flight capability gate）**：新增一次性 `GET /companion/capabilities`（assumed 路径），页面与块先读状态再决定渲染「未配置说明」还是官方交互；未配置时不请求 `/audio/tts`、`/speech/*`、`/blocks/:id/illustration` | Q3 下 TTS/STT/图像生成恒未配置；不门控会让 `IllustrationBlock` 在每页每个块滚动时各发一次请求（`IllustrationBlock.vue:209-237` 的 IntersectionObserver），并让用户读到被 `AudioBlock`/`SpeakingBlock` 的通用英文错误，像坏掉的页面 | 直接尝试再报错：请求风暴 + 文案不诚实 + 无法说明「怎么开」；否决 |
| D2 | **能力开关放 Settings → API keys（`?section=keys`）底部的新块 `CompanionSettingsCapabilities`**，`data-capability` 行；**不新增设置 tab、不改 Integrations 目录** | `apps/web/test/e2e-m4-settings.mjs:380` 断言设置页恰好 9 个 tab 且顺序固定；`:490-494` 断言 Integrations 恰好 20 条 `[data-integration]` 行。能力是「AI 服务」的事，属于 API keys 语义；M4 已在该 tab 放了自定义 provider | 新增第 10 个 tab：破坏 M4 已验收断言；塞进 Integrations 目录：破坏 20 条断言且语义错位（能力不是第三方连接）；否决 |
| D3 | **官方分享链接的自托管形态 = 实例自己的只读页 `/shared/<code>`**；`/join/<code>` 保留为官方 URL 形态的别名，渲染同一只读页并加一句单用户说明 | `shares.ts:70,88-101` 的 `url` 指向 `https://bilimind.com/join/...`，在自托管上不可接受也不可用；`auth.global.ts:82-91` 已把 `/shared/*` 与 `/join/*` 放行；DEV-124 范围 1 明确 `overlay/shared/pages.ts` 白名单恢复（`/shared/*`） | 保留 `bilimind.com/join` 链接：出站且页面不属于实例；把 `/join/<code>` 做成注册/加入流程：单用户没有第二账号，必然伪造；否决 |
| D4 | **仓库里没有的官方页面不造**：教师端 / 机构 / 小组页面组件不在 `exported/`（`exported/app/pages` 仅 20 个 `/app/*` 路由 + `/sandbox`，无 `/app/class`、`/shared`、`/join`、机构/教师路由，verified）。保留仓库中真实存在的入口并给出真实单用户状态；对 exported 代码自己发出的深链接（`/app/class/:id`、`/account?section=plan`、`/materials?material=`）补兜底页或修目标，做到不 404、不空白 | AC-SU-09「不 404、不空白」+ PRD §5.9「官方 UI 没有的不新增」+ M4 §1.4 的诚实边界 | 造一个带空态的「Classes」「Teaching」新导航页：不是官方页面、无证据可对照、扩大产品面；否决。若 @wire/@filter 从实站确认了官方路由名，按同款兜底页补 |
| D5 | **课程班级面板做同名覆盖 `overlay/app/components/companion/class/Panel.vue`（最小 diff）**：单用户文案改为「只读分享链接」；保留分享链接的创建/复制/新链接/关闭；加载失败显式 `role="alert"` + 重试；不渲染成员、头像、feed、进度、tally | 导出组件文案 `shell.classStudy`/`classHint`/`linkCopiedBody` 承诺「coursemates or friends … joins」（`shell.json`），与单用户事实冲突；`load()` 吞错（`Panel.vue:34-45`）会把加载失败显示成「可邀请」，诱导重复建链 | 原样复用导出组件、只改 server 返回：文案仍承诺加入，违反 AC-SU-09；否决 |
| D6 | **Plan & billing 增加「升级、订阅与 credits 不适用于本实例」的明示区**，并保留真实账本/上限/无订单；**不出现**任何 Buy / Upgrade / Checkout 控件 | AC-SU-10 明确要求「升级/购买动作明确说明不适用于自托管实例」；官方 `settings.json` 的 `tabs.plan` 与 `Usage.vue` 的 `Upgrade to Pro · $15/month`（`Usage.vue:139`）已由 M4 overlay `Usage.vue` 移除；入口 `?section=plan` 必须给出答案而不是空白或假按钮 | 在 Plan 页放一个 disabled 的 Upgrade 按钮：仍是假控件（AC-UI-07）；否决 |
| D7 | **分享页（S3）是新表面，按官方视觉语言组合**：复用 `UiBrandMark`、`CompanionCourseCover`、`t-head`/`num`、`UiBadge`、`UiSkeleton`、`BlockRenderer`（`readonly`）、`CompanionSelfhostedNotice`；不引入新布局语法或新颜色 | 官方 `/shared`、`/join` 页面组件不在 `exported/`（仅 `shares.ts` 的 `ShareCard` 类型、`auth.global.ts` 的放行规则与 `BlockRenderer` 的 `readonly` 路径，verified）。官方其他页面的视觉语言（卡片、`max-w-[760px]` 内容列、`t-head`）就是可对照基准 | 从零视觉设计/Doop 新稿：违背「不重新设计」，且没有实站对照；否决 |
| D8 | **未配置能力用统一的 `CompanionCapabilityNotice` 内联说明组件**（中性底、非 `role="alert"`），附「去设置」链接；运行期真实失败才用 `role="alert"` 错误框 | 复用一处，避免 Audio/Speaking/Dialogue/Illustration/Transcript/PhotoImport 各写一套文案与样式；中性块与 `IllustrationBlock` 的 alt_text 降级态语言一致（`IllustrationBlock.vue:342-360`） | 每处各写一段原文：文案漂移、不可维护；否决 |
| D9 | **转写与口头讲解（web）以 `!isDesktopApp()` 门控**：桌面保持现有本地 Whisper 行为（`transcribe/index.ts:1-9`）；Web 在无 STT 时显示说明，在配置 STT 后走 `/speech/transcribe` 服务端流程 | 桌面端 `platform.can.transcribe` 路径已验收（M1–M4 不回归）；Web 当前 `transcribe: false`（`platform/web.ts:84`）且桌面唯一；DEV-123 把 `/speech/transcribe` 落到服务端 | 改共享 `can.transcribe` 影响桌面；否决 |
| D10 | **视觉：PhotoImport 覆盖为「照片或 PDF」**（`accept="image/png,image/jpeg,image/webp,application/pdf"`），服务端解除 `NO_PHOTOS`（`proof/routes.ts:17,48-55`）后走真实识图；未配置视觉或文本模型时显示服务端原因 + 设置链接 + 保留选择 | AC-AI-16 要求「图片内容导入」真实可用，文本模型明确拒绝并说明原因；Q3 确认视觉可用，所以主路径是真实读图 | 继续只收 PDF：不满足 AC-AI-16；把照片当装饰预览：伪造结果；否决 |
| D11 | **M5 控件手机目标 ≥44px**：`AudioBlock` 播放键 44px（已满足）、`SpeakingBlock`/`DialogueBlock` 的 `size="sm"`（32px）在 `<640px` 升至 44px 高；分享页与面板按钮 `size="lg"` 满宽；能力开关行 `min-h-11` | 项目规范 44px（M1/M4 §11.1 同口径）；AC-DEL-07 手机完整流程 | 保持 32px：不满足项目与 WCAG 2.5.8 最佳实践；否决 |
| D12 | **a11y 顺手修复 M5 触及的官方降级文案对比度**：`IllustrationBlock.vue:380` 的说明行与 `AnnotatedMediaBlock.vue:89-94` / `VideoBlock.vue:59` / `ResourceBlock.vue:68` 的降级文本由 `text-text-faint`（3.22:1 light）改为 `text-text-muted`（5.46:1） | 这些行是 M5 启用块的**必要信息**（为什么没有图/视频/资料）；3.22:1 未达 AA；M1 §8.3 已有同类硬规则 | 放着不改：M5 新启用块的失败态不可读；否决 |

### 1.4 不宣称的事项（诚实边界，verified）

- **官方 classes / 教师端 / 机构 / 小组页面不在 `exported/`。** `exported/app/pages` 只有 20 个 `/app/*` 页面（其中 `ask`、`new`、`start` 为重定向占位）+ `/sandbox`；`exported/app/components/companion/class/` 只有 `Panel.vue`；`exported/app/layouts/` 只有 `companion.vue`、`workspace.vue`（注释提到的 `layouts/org.vue` 不存在）。`overlay/app/institution/{org,place,types}.ts` 与 `ModeMenu.vue` 是自托管项目为满足导出组件引用而写的空实现（`org.ts` 恒 `[]`、`place.ts` 恒 `null`、`ModeMenu.vue` 渲染 `span hidden`）。
- **官方 `/shared`、`/join`、`/app/class` 页面组件不在 `exported/`。** 只有 `shares.ts`（API 客户端与类型）、`auth.global.ts:70-91`（放行规则）、`BlockRenderer.vue` 的 `readonly` 绑定，以及 `IllustrationBlock.vue:31-37` 对「read-only course page」的注释。
- **官方 hosted 分享页、教师端页面、机构主页的实站布局未验证**（PRD §7 表：登录后页面以 `exported/` 为可读实现参考，实站差异需 Operator 走查确认）。本基线不声称与 bilimind.com 像素级一致。
- **`integrations.hub` 的 "Tell us what to connect" 表单**仍不实现（M4 决定，自托管无接收方）。
- **外部免费服务（Edge TTS、Hugging Face 本地 Whisper 下载、jsdelivr 运行时）** 按 ADR-001 决策 2 不默认启用（Q3 再次确认）；本基线不设计它们的同意开关（需要 Operator 另行同意，届时复用 `sandbox` 同意弹层模式 `selfhosted.sandbox.consent*`）。
- `/app/connect` 路由已被 `companion-home.global.ts:29` 重定向到 `?section=integrations`，`overlay/app/pages/app/connect.vue` 实际不可达；其中 `connect.vue:17` 仍写 "part of bilimind.com" —— 记为遗留清理项（§13），不属 M5 验收面。

---

## 2. 基础约定：令牌、新共享组件与能力状态读取

### 2.1 令牌与排版（沿用 M1 §2 / M4 §10，零新令牌）

M5 新表面只使用以下已存在的令牌/工具类（值见 `main.css` 行号）：

| 用途 | 令牌 / 工具类 | 说明 |
|---|---|---|
| 页面底色（分享页） | `bg-bg`（`main.css:78` light / `:280` dark） | 与 `/login` 一致，`layout: false` 的公开页 |
| 内容面 / 静默面 | `bg-surface`、`bg-surface-mute`、`bg-surface-sunken` | 分享页卡片、能力说明块、图标块 |
| 分隔线 | `border-border-rule`、`divide-y divide-border-rule` | 话题/课时/日期列表 |
| 主/辅文字 | `text-text`、`text-body`、`text-soft`、`text-muted` | 禁止用 `text-text-faint` 承载必要信息（§8.3） |
| 链接 / 焦点 | `text-brand`、全局 `:focus-visible` 2px `--brand`（`main.css:579-583`） | 不改焦点样式 |
| 警示 / 错误 | `--warn-soft`/`--warn-line`/`--warn-text`；`--danger-soft`/`--danger-line`/`--danger-text` | 运行期失败框 |
| 状态行 / 开关 | `UiStatusLine`（overlay）、`UiSwitch`（overlay，支持 `disabled`、`labelledby`，`Switch.vue:17-27`） | 能力状态行与开关 |
| 标题 | `t-head`（`main.css:1387-1392`）、页面标题 `t-head text-[28px] min-[900px]:text-[36px]`（同 `settings.vue:55-57`）、区块 `t-head text-[19px]` | 分享页标题、区块标题 |
| 弹性数字 | `num`（`main.css:660-664`） | 日期、金额 |

### 2.2 新共享组件：`CompanionCapabilityNotice`

文件：`overlay/app/components/companion/selfhosted/CapabilityNotice.vue`（新）。全站「能力未配置」的唯一呈现方式（D8），放 `overlay/app/components/companion/selfhosted/`，与 `Notice.vue` 同级，属于系统组件面（进 Storybook / Doop 组件库是后续系统化项，不在本基线范围）。

**Props（建议 API）：**

```ts
// 说明性签名，不是实现
interface CapabilityNoticeProps {
  capability: 'tts' | 'stt' | 'image' | 'vision'
  title?: string       // 默认 t(`selfhosted.m5.capabilities.notice.${capability}.title`)
  body?: string        // 默认 t(`selfhosted.m5.capabilities.notice.${capability}.body`)
  action?: string      // 默认 t('selfhosted.m5.voice.settingsLink')；传 '' 隐藏链接
  compact?: boolean    // 块内嵌用（默认）；false 用于设置/页面级
}
```

**结构与类（块内嵌态）：**

```html
<div class="grid gap-1 rounded-[12px] border border-border-rule bg-surface-mute px-3.5 py-2.5">
  <p class="flex items-start gap-2 text-[13px] leading-relaxed text-text-muted">
    <UiIcon name="speaker|mic|image|lock" :size="14" class="mt-0.5 shrink-0 text-text-soft" />
    <span><strong class="font-semibold text-text">{{ title }}</strong> {{ body }}</span>
  </p>
  <NuxtLink to="/app/settings?section=keys"
    class="ml-[22px] justify-self-start text-[12.5px] font-semibold text-brand underline underline-offset-4 hover:no-underline">
    {{ action }}
  </NuxtLink>
</div>
```

- 图标取自 `exported/app/components/ui/Icon.vue` 现有字形（verified）：`speaker`（TTS，`Icon.vue:135`）、`mic`（STT，`:146`）、`image`（图像/视觉，`:111`）、`lock`（通用未配置，`:89`）。
- 对比度：正文 `text-text-muted` on `surface-mute` = 5.18:1 light / 5.17:1 dark；标题 `text` on `surface-mute` = 15.99 / 13.62；链接 `text-brand` on `surface-mute` = 5.45 / 7.65（§8.3，均 AA）。
- 语义：静态说明，不用 `role="alert"`、不用 `aria-live`（避免每个块各播报一次）；`strong` 是可见标题文本，读屏连续可读。运行期失败另用 `role="alert"` 框（§8.4）。
- 不放「重试」按钮：未配置是确定性状态，重试无意义；改配后重新加载页面/重新打开块即生效。只有当服务端明确 `retryable: true` 的运行期错误才显示「Try again」。

### 2.3 能力状态读取：`useCapabilities()`（assumed 契约）

文件：`overlay/app/companion/capabilities.ts`（新，仿 `companion/usage.ts` 的模块级共享状态）。

**界面所需字段（assumed，待 DEV-123 贴出契约；若命名不同，在 composable 内映射，组件边界不变）：**

```ts
// 说明性形状，不是实现
type CapabilityKey = 'text' | 'vision' | 'tts' | 'stt' | 'image'

interface CapabilityState {
  configured: boolean   // 服务端是否具备该能力（当前仅有视觉/文本为 true）
  enabled: boolean      // 用户开关（未配置恒 false）
  reason?: string | null // 结构化原因码（可选，如 provider_lacks_tts）
}

// GET /api/companion/capabilities（需 Bearer；401 由 useApi 跳登录）
interface CapabilitiesResponse {
  provider: string
  model?: { fast?: string; smart?: string } | null
  capabilities: Record<CapabilityKey, CapabilityState>
}

// PATCH /api/companion/capabilities  body: { vision?, tts?, stt?, image? } → 同上
```

- **读取时机**：应用启动后首次需要时拉一次（`ensure()`）；结果缓存在共享状态里；设置页保存开关后原位更新；不随路由重复请求。
- **读取失败**：`error` 置位，块层按 `unknown` 处理 —— 保留官方交互（由服务端权威拒绝并返回错误），不显示假「未配置」；设置块显示加载失败 + 重试（`selfhosted.m5.capabilities.loadFailed`）。
- **开关写入**：仅 `configured === true` 时开关可操作；`PATCH` 失败回滚开关、toast `selfhosted.m5.capabilities.saveFailed`。`configured === false` 时开关 `disabled`（`UiSwitch` 有 `disabled` 样式与 `cursor-not-allowed`），状态行写清原因 —— 不给一个点了没用的假开关。
- **若 DEV-123 不提供 PATCH / 无用户开关**：设置块退化为只读状态列表（去掉 `UiSwitch`），其余 UI 状态不变；在报告里注明。
- **错误形状约定（建议 DEV-123 采用，或由前端映射）**：运行期未配置错误返回 HTTP 422/503 + `{ message, code: 'capability_not_configured', category: 'unsupported_capability', capability: 'tts'|'stt'|'image'|'vision', retryable: false, switch: { route: '/app/settings?section=keys', label: 'Open AI settings' } }`；`Message.vue:376-411` 的现有错误块与 `errorInfoOf`（`overlay/app/companion/ai/error.ts:15-32`）已能渲染 `category`、`switch` 与 `Try again`（当 `retryable` 时由调用方给重试）。若服务端用别的名字，前端在 composable/块内映射到同一呈现。

---

## 3. 屏 S1：单用户班级 / 小组入口与分享链接（AC-SU-09、AC-SU-11）

### 3.1 官方入口清单与现状（逐条 verified）

| 入口 | 证据 | 自托管单用户行为 | M5 动作 |
|---|---|---|---|
| 课程首页班级面板 `CompanionClassPanel` | `exported/app/components/companion/course/Home.vue:366-369`；`exported/app/components/companion/class/Panel.vue` 全文 | `subject.share_id` 为空 → 「分享」态；建链后显示真实只读链接 | **覆盖 `Panel.vue`**（§3.2–§3.3） |
| 课程菜单「Invite coursemates」 | `overlay/app/companion/course-menu.ts:130-147,194`（overlay 文件） | 调 `shareCourse(s.id)` 复制链接；toast 文案仍承诺「joins」，422 保留服务端消息 | 改 toast 文案为单向只读说明（`selfhosted.m5.class.copied*`），逻辑不变 |
| 截止日期页 `CompanionDeadlineClass` | `overlay/app/pages/app/d/[id].vue:564`；`exported/app/components/companion/DeadlineClass.vue:47,99-100` | 服务端返回 `{ possible: false, members: 0, shown: false, … }`（`overlay/shell/src/api/handler.ts:651-657`）→ 官方组件不绘制任何内容 | 不改（官方「不可匹配就不画」；真实单用户态） |
| Today `CompanionTodayClasses` | `exported/app/pages/app/index.vue:188`；`today/Classes.vue:52-56,150-165` | 课表 `sessions` 按天显示；无课不绘制；有校方连接但无课表给 `today.classes.missing` + `Add my timetable` → `?section=integrations` | 不改 |
| Calendar 课表空态 | `exported/app/pages/app/calendar.vue:441-452` | 无课表时 `calendar.timetable.notice` + `Add an exam timetable` → 打开 ICS 连接 sheet（M4） | 不改 |
| Composer「+」→ Connect your school | `overlay/app/components/companion/ai/AttachMenu.vue:150-152`；`overlay/app/components/companion/create/ConnectModal.vue` | 第二页只有 `Exam timetable PDF` → `ConnectModal` → `PhotoImport`（仅 PDF） | M5：改为「照片或 PDF」并接视觉（§7.3） |
| `/app/class/:id`（`Panel.vue:166` 的链接目标，仅 `view.group` 存在时出现） | `exported/app/pages` 无此路由 | 单用户 `view.group` 恒为 null；直接访问会 404 | **新增兜底页** `overlay/app/pages/app/class/[id].vue`（§3.4） |
| 侧栏机构入口 `useInstitutionPlace` | `exported/.../shell/SidebarBody.vue:109-110`；`overlay/app/institution/place.ts` 恒 `null` | 不显示（官方「不在机构」行为） | 不改 |
| 账户菜单机构模式 `InstitutionModeMenu` | `exported/.../shell/AccountMenu.vue:42,194-197,244-251`；`overlay/.../institution/ModeMenu.vue` 渲染 `span hidden` | `orgs=[]` → 不显示 | 不改 |
| Settings → Team | `overlay/app/components/companion/settings/Team.vue`（M4） | 1 个账号、`Owner · the only account on this instance`、无邀请按钮 | 不改（M4 已达标） |
| Settings → Preferences Share 行 | `overlay/app/components/companion/settings/Preferences.vue:391-393`（M4） | 标签 + `No classes on this self-hosted instance. Nothing is shared with anyone.`，无开关 | 不改 |

**小组 / 教师端 / 机构：** 仓库中无对应页面组件（§1.4）。不新增导航入口；`/app/class/[id]` 兜底页承载「有人直接打开班级链接」的唯一落点。若 @wire / @filter 在实站确认了官方路由名（如机构主页、教师工作台），按 §3.4 同款兜底页补，文案复用 `selfhosted.m5.class.page*`。

### 3.2 课程班级面板（`overlay/app/components/companion/class/Panel.vue`，同名覆盖，最小 diff）

**数据：**

- `shareView(share_id)` → `CourseShareView`（`shares.ts:67-86`）。单用户预期形状（assumed，DEV-124 契约）：

```jsonc
{
  "id": "<share uuid>", "code": "<opaque token>",
  "url": "https://<instance>/shared/<code>",      // 由服务端按请求 origin 生成（同 ORIGIN 机制）
  "title": "Course title",
  "subject_id": "<course uuid>", "role": "owner",
  "members_count": 1, "limit": null, "friends": false,
  "members": [{ "name": "Operator", "initials": "OP", "hue": 0, "you": true, "role": "owner", "progress": null }],
  "feed": [], "class": null
}
```

- 单用户下 `members_count` 恒 1、`feed` 空、`class` 为 `null`、`friends` 为 `false`、`group` 不返回。组件只在 `view.group` 存在时显示 `/app/class/:id` 链接（导出行为保留）；其余成员/头像/feed/进度/tally 区块在单用户数据下自然不渲染（`Panel.vue:114-129,164-174,176-259`）。

**版式（沿用导出面板的卡片结构与类，`Panel.vue:101-141`）：**

```
未建链（share_id 为空）：
┌ section.rounded-[18px].bg-surface.p-5.shadow-card.ring-1.ring-border ─────────────────────┐
│ [min-w-0 flex-1]  Share this course as a read-only page      text-[15px] font-semibold     │
│                   Anyone with the link can read this course, its files and dates.          │
│                   This instance has one account, so they can't join, edit or add notes.     │
│                                                        text-[13.5px] text-text-soft         │
│                                    [UiBtn primary sm icon=users]  Create share link         │
└─────────────────────────────────────────────────────────────────────────────────────────────┘

已建链（view 存在）：
┌ section.rounded-[18px].bg-surface.p-5.shadow-card.ring-1.ring-border ─────────────────────┐
│                                                        [UiBtn secondary sm icon=link] Copy link │
│  Read-only link is on                                   heading text-[15px] font-semibold     │
│  Anyone with the link can read this course.                                              │
│  They can't edit it or join.                            text-[13.5px] text-text-soft          │
│  https://<instance>/shared/<code>                       p.num text-[12.5px] break-all          │
│  ────────────────────────────────────────────────── border-t border-border-rule pt-3 mt-3 ── │
│  Send it to your group:  [Telegram] [WhatsApp]          shell.sendGroup 风格（保留官方外链）     │
│                                                                                          │
│  [New link…]  [Turn off sharing…]                       UiBtn ghost size=sm（quiet）          │
└─────────────────────────────────────────────────────────────────────────────────────────────┘
```

| 元素 | 组件 / 类 | 说明 |
|---|---|---|
| 根 | 同导出：`section.rounded-[18px].bg-surface.p-5.shadow-card.ring-1.ring-border` | 不改卡片语言 |
| 标题行 | `div.flex.items-center.gap-3`：左 `div.min-w-0.flex-1`，右主操作 `UiBtn variant="primary" size="sm" icon="users"`（未建链）/ `variant="secondary" size="sm" icon="link"`（已建链） | 一个主操作：建链或复制链接 |
| 标题 | `h2.text-[15px].font-semibold.text-text` | 未建链 `selfhosted.m5.class.title`；已建链 `selfhosted.m5.class.sharedTitle` |
| 说明 | `p.mt-0.5.text-[13.5px].text-text-soft` | `selfhosted.m5.class.hint` / `selfhosted.m5.class.sharedSub` |
| 链接文本 | `p.mt-3.num.break-all.text-[12.5px].text-text-muted`，`aria-label` 或前置 `sr-only` 标签 `selfhosted.m5.class.linkLabel`（"Share link"） | 剪贴板不可用时的复制回退；不渲染为可编辑输入（只读文本，可选中） |
| 外部分享 | 保留导出 `sendTo`（Telegram/WhatsApp 外链，`Panel.vue:69-77,143-162`），文本换 `selfhosted.m5.class.shareText`；`target="_blank" rel="noopener noreferrer"` | 仅在 `view.url` 存在时显示；用户主动点击才出站（AC-SU-08 可解释出站） |
| 次要操作 | `div.flex.flex-wrap.gap-2.border-t.border-border-rule.pt-3.mt-3`：`UiBtn variant="ghost" size="sm"` `New link…`、`Turn off sharing…` | 均需 `persistent` 确认弹层（§3.3）；手机 `min-h-11`（44px） |
| 加载中 | 骨架：`UiSkeleton` 1 行 `h-4 w-40 rounded-full` + 1 行 `h-3 w-56 rounded-full`（外层 `role="status"` + `sr-only` `common.loading`） | 仅当 `share_id` 存在时查询，避免页面跳动 |
| 加载失败 | `role="alert"` 框（同 M4 §9.1）：`selfhosted.m5.class.loadFailed` + `ApiError.message` + `UiBtn size="sm"` `common.retry` | 不把失败显示成「未建链」（导出 `Panel.vue:39-43` 吞错，必须改） |

- **剪贴板**：`invite()` / 复制按钮先在 `navigator.clipboard?.writeText(url)`；成功 toast `selfhosted.m5.class.copied`（title `Link copied: {url}`）+ `copiedBody`；`catch` / 无剪贴板时不清空 UI —— 链接文本已在页面可见，并 toast `selfhosted.m5.class.copyDenied`（"Copying isn't allowed here. Select the link and copy it."）。
- **保留**导出面板中 `klass` 链接（`view.group` 存在时）与 `canInvite` 逻辑；单用户数据下不出现。

### 3.3 状态清单（S1 课程分享面板）

| 状态 | 触发 | 界面与文案 | 行为 / 焦点 |
|---|---|---|---|
| 未建链 | `subject.share_id` 为空 | `class.title` + `class.hint` + 主按钮 `Create share link` | 点击 → 按钮 `loading` + `aria-busy`；重复点击忽略 |
| 建链中 | `POST /companion/subjects/:id/share` 在途 | 按钮 loading；标题/说明保持 | 成功：链接出现、toast、焦点回到 `Copy link` 按钮 |
| 建链成功（已有链） | 返回 `CourseShareView` | `sharedTitle` + `sharedSub` + URL 行 + `Copy link` + 外部分享 + 次要操作 | 剪贴板成功 toast `copied`；失败 toast `copyDenied` |
| 建链失败 422（服务端拒绝，如课程来自机构） | 服务端 `message` | toast error：`title` = 服务端 `message`（沿用导出 `course-menu.ts:143-144` 做法）；面板保持未建链可重试 | 清 busy，可再次点击 |
| 建链失败（网络 / 5xx） | `ApiError` status 0/5xx | toast error `linkFailed` + body `checkConnection` | 保留输入/状态；可重试 |
| 已建链加载中 | 进入页面且 `share_id` 存在 | 2 行 `UiSkeleton`；外框保持卡片高度 | 不阻塞课程页其余内容 |
| 已建链加载失败 | `shareView` 失败（非 401） | `role="alert"`：`loadFailed` + detail + `UiBtn common.retry`；不显示「未建链」主按钮 | 重试重新拉取；401 由 `useApi` 跳登录 |
| 复制中 / 复制成功 / 复制被拒 | 点 `Copy link` 或建链后自动复制 | 成功 toast `copied`；被拒 toast `copyDenied` 且页面 URL 文本可手选 | 无网络请求；不改变链接 |
| 新链接确认弹层 | 点 `New link…` | `UiModal persistent size="compact"`：标题 `newLinkTitle`；正文 `newLinkBody`；安全按钮 `newLinkKeep`（`primary`，`autofocus`）；危险按钮 `newLinkConfirm`（`variant="danger"`） | 初始焦点在安全按钮；Esc/遮罩不关闭；关闭后焦点回 `New link…` |
| 新链接进行中 / 成功 / 失败 | 确认后 `POST /companion/shares/:id/code`（`shares.ts:124-126`） | 危险按钮 `loading` + `aria-busy`；成功：toast `newLinkMade`，URL 与 `view` 更新（旧链立即失效）；失败：弹层内 `role="alert"` `newLinkFailed`，可重试/关闭 | 失败时旧链接仍有效（如实告知） |
| 关闭分享确认弹层 | 点 `Turn off sharing…` | `UiModal persistent size="compact"`：标题 `turnOffTitle`；正文 `turnOffBody`；安全按钮 `turnOffKeep`；危险按钮 `turnOffConfirm` | 仅在 DEV-124 提供撤销端点时出现；否则隐藏该按钮（§12 Q2） |
| 关闭分享成功 / 失败 | 确认后调用撤销端点 | 成功：toast `turnedOff`；面板回未建链态（`Create share link`）；失败：弹层内 `role="alert"` `turnOffFailed` + Retry | 失败时链接仍有效（如实告知） |
| 401 会话过期 | 任意请求 401 | `useApi` 清 cookie → `/login?next=<当前路径>` | 登录后回原课程页 |

### 3.4 `/app/class/[id]` 兜底页（新）

文件：`overlay/app/pages/app/class/[id].vue`，`definePageMeta({ layout: 'companion' })`、`useSeoMeta({ title: 'Your class · BiliMind' })`。沿用 layout 的 `PLACES` 规则（`overlay/app/layouts/companion.vue:116`）自动得到页头标签 `Your class`。

```
┌ div.mx-auto.w-full.max-w-[720px].px-5.py-8.min-[900px]:py-10 ─────────────────────┐
│ h1.t-head.text-[28px].min-[900px]:text-[36px]   Your class                          │
│ ┌ UiCard tone="sunken" pad="md" class="mt-6 grid gap-3" ─────────────────────────┐ │
│ │ (users 图标块 36px)  Classes are hosted                                      │ │
│ │ Classes and classmates are part of BiliMind's hosted services. This self-     │ │
│ │ hosted instance has one account, so there are no classes, teachers or          │ │
│ │ classmates here.                                                                │ │
│ │ [ Back to Today ]  (UiBtn primary)     [ Open courses ] (UiBtn secondary)      │ │
│ └─────────────────────────────────────────────────────────────────────────────────┘ │
└───────────────────────────────────────────────────────────────────────────────────────┘
```

- 标题 `selfhosted.m5.class.pageTitle`（"Your class"）；卡片标题 `selfhosted.m5.class.pageCardTitle`（"Classes are hosted"）；正文 `selfhosted.m5.class.pageBody`；按钮 `backToday` → `/app`、`backCourses` → `/app/courses`。
- 不读取 `:id`（单用户无班级数据）；不显示任何成员/统计/假数据；卡片即页面内容，400% 缩放无横向滚动。
- 该页同时覆盖 `/app/class/` 任何直接 URL（如 `class:1`、`class:abc`），不 404、不空白。

---

## 4. 屏 S2：套餐 / 额度 / 订阅 / 付款 / credits 单用户表面（AC-SU-10、AC-SET-12 不回归）

### 4.1 官方入口与现状（verified）

| 入口 | 证据 | 自托管现状 | M5 动作 |
|---|---|---|---|
| Settings → Plan & billing（`?section=plan`） | `overlay/app/pages/app/settings.vue:33`；`overlay/app/components/companion/settings/PlanBilling.vue`（M4） | 单用户说明卡 + Plan/Payment 两项 + 真实 today/week + Usage/Spending 链接 | **补充**升级/订单/上限明示与 API keys 链接（§4.2） |
| Settings → Usage（`?section=usage`） | `overlay/app/components/companion/settings/Usage.vue`（M4，覆盖导出的 `Usage.vue`） | 真实账本：Today/This week/by-stage + 日上限进度；无 Pro/credits/packs | 不改（M4 已验收；M5 只沿用其 noKey/empty/fail 态） |
| Settings → Spending（`?section=spending`） | `overlay/.../settings/Spending.vue`（M1/M4） | 真实上限与按课程/最近调用 | 不改 |
| Sidebar 用量条 / `Get Pro` | `exported/.../shell/SidebarUsage.vue:57-99` | 服务端返回 `own_key: true, plan_ai: true`（`overlay/shell/src/api/usage.ts`）→ `windows=true`、`Get Pro` 条件 `!usage.own_key` 永假 → 只显示今日用量条，链接 `?section=usage` | 不改 |
| Composer 的 OutOfAi / 用量提醒 | `exported/.../ai/Composer.vue:427,456-470`；`exported/app/companion/usage.ts:124-140` | `own_key: true` → `limited=false`、`tightest=null` → 不渲染 | 不改 |
| 预算超限（SSE 错误） | `overlay/shell/src/api/ask/asker.ts:549` → `category:'budget'`、`switch:{route:'/app/settings?section=spending', label:'Change spending limit'}`；`overlay/.../ai/Message.vue:376-411` | 错误块显示类别 `Spending limit` + 服务端消息 + 切换链接（`Change spending limit`）+ `Try again`；`limited`（402）仅当 status 402，自托管服务端不产生 `ai_limit_reached`（grep 无匹配，verified） | 不改（已诚实且可操作） |
| `OutOfAi.vue` 的 Pro/credits 文案 | `exported/.../companion/OutOfAi.vue:14,35-38`；`usage.ts:50-55` | 仅在 402 `ai_limit_reached` 时渲染；自托管服务端不返回该状态（verified）→ 当前不可达 | 不覆盖；若未来服务端新增 402，再按 M4 `Usage.vue` 同样方式覆盖（§13） |
| `DropBar` 的 `See plans` → `/account?section=plan` | `exported/.../materials/DropBar.vue:304` | 自托管无 `/materials/quota` 路由（grep 无匹配）→ `quota=null` → `metered=false` → `atCeiling=false`，该块不渲染（verified） | 不阻塞；记为潜在死链（§13） |
| `MORE_AI.pro` → `?section=plan`、`MORE_AI.credits` → `?section=usage` | `exported/app/companion/usage.ts:50-55` | 入口 URL 存在；`?section=plan` 有内容（本屏）；`?section=usage` 有真实用量 | 覆盖（§4.2） |

### 4.2 Plan & billing 补充（修改 `overlay/app/components/companion/settings/PlanBilling.vue`）

保留 M4 版式与文案（`selfhosted.m4.plan.*`、标题 `settings.tabs.plan`、卡片 `UiCard tone="sunken" pad="md"`），在 `dl` 与按钮之间/之后补充：

| 区块 | 元素 / 类 | 文案 key（新） | 说明 |
|---|---|---|---|
| 真实状态 `dl`（扩展现有 2 行） | `dl.grid.grid-cols-[auto_minmax(0,1fr)].gap-x-4.gap-y-1.5.text-[13.5px]` | 现有 `planLabel/planValue/paymentLabel/paymentValue` + 新 `spendLabel`/`limitsLabel`/`ordersLabel` | 值：`AI spend` = `今日 $x · 本周 $y`（来自 `/companion/usage`；无数据时不显示该行，不显示假 `$0.00`）；`Limits` = `每日 ${caps.day_usd} · 单次 ${caps.run_usd}`（有 `caps` 时显示）；`Orders and invoices` = `None — this instance makes no charges.` |
| 升级/购买说明区 | `div.border-t.border-border-rule.pt-4` 内 `h3.text-[15px].font-semibold.text-text` + `p.mt-1.text-[14px].leading-relaxed.text-text-muted` | `selfhosted.m5.plan.upgradesTitle` / `upgradesBody` | 明确回答「升级/购买动作」：属于 BiliMind 托管服务，不适用于本实例，本实例不计费。**不放任何按钮/价格/套餐名** |
| 操作行 | `div.flex.flex-wrap.gap-2`：现有 `View usage`（`variant="secondary"`）、`Spending limits`（`variant="ghost"`）+ 新 `AI keys and models`（`variant="ghost"` → `?section=keys`） | 现有 `usageBtn` / `spendingBtn`；新 `keysBtn` | 手机 `min-h-11` 满宽换行 |

- 卡片标题/正文沿用 M4：`This instance is self-hosted for one user.` / `There is no plan, subscription, billing or credits here…`；`Upgrades and credit packs belong to BiliMind's hosted service. They don't apply to this self-hosted instance, and nothing is billed here.`
- **不出现**：Upgrade、Buy credits、Checkout、价格、假套餐名、假订单号、假发票下载（AC-SU-10、AC-UI-07）。
- 加载态：`/companion/usage` 失败时隐藏 `AI spend` 行与 `Limits` 行（不显示假值），其余照常；无需整屏错误。因为卡片本身不依赖该请求。
- 401：由 `useApi` 跳 `/login?next=…`。

### 4.3 状态清单（S2）

| 状态 | 触发 | 界面 | 行为 |
|---|---|---|---|
| 默认（有账本数据） | 打开 `?section=plan` | 卡片 + Plan/Payment/AI spend/Limits/Orders 行 + 升级说明 + 3 个链接 | 无假按钮；`View usage` → `?section=usage` |
| 无账本数据 / `/companion/usage` 失败 | 首次使用或请求失败 | 隐藏 `AI spend`/`Limits` 行；仍显示 Plan/Payment/Orders 与升级说明 | 不阻塞；不显示 `$0.00` 假花费（M4 Usage 页已有空态） |
| 预算超限 | 聊天/检查触发 `budget` 错误 | `Message.vue` 错误块：`Spending limit` + 服务端消息 + `Change spending limit`（→ `?section=spending`）+ `Try again` | 已有行为；不改 |
| 从 `MORE_AI.pro` 深链到达 | URL `?section=plan` | 同默认态（有内容，不空白） | — |
| 401 过期 | 任意请求 401 | `/login?next=…` | 登录后回 Plan & billing |

---

## 5. 屏 S3：公开 / 只读 / 分享页（AC-SU-11、AC-HOST-06）

### 5.1 路由、入口与公开边界

| URL | 文件 | 布局 | 鉴权 | 说明 |
|---|---|---|---|---|
| `/shared/<code>` | `overlay/app/pages/shared/[code].vue`（新） | `layout: false` | **公开**（无 Bearer；`auth.global.ts:83` 已放行 `/shared/*`） | 规范只读分享页；`shareCourse().url` 指向此地址（由服务端按请求 origin 生成） |
| `/join/<code>` | `overlay/app/pages/join/[code].vue`（新） | `layout: false` | **公开**（`auth.global.ts:88-91` 已放行 `/join/*`） | 官方邀请 URL 形态；渲染同一只读页 + 顶部单用户说明（`share.joinNotice`），**不提供注册/加入** |
| 首页 `/` | 无 | — | 公开/受保护按现有守卫 | 拒绝态里的「Go to BiliMind」落到 `/`（已登录→`/app`；未登录→`/login`，现有 `auth.global.ts:135-153`） |

- 两页共用 `overlay/app/components/companion/selfhosted/ShareCoursePage.vue`（新，prop `joinNotice?: boolean`）。
- `overlay/shared/pages.ts` 保持/恢复为公开路径清单即可（DEV-124 范围）；上述两个前缀已由 `auth.global.ts` 前缀规则放行，无需额外白名单才能打开。
- `robots: noindex`（同 `layouts/companion.vue:77`）：自托管实例不进入搜索引擎索引；分享链接是私有实例上的凭据链接。
- 页面 `useSeoMeta({ title: ... })`：`{course title} · BiliMind`；`og:title` 可选（无外部抓取需求）。

**接口假设（assumed，待 DEV-124 契约）：**

```jsonc
// GET /api/public/shares/:code  — 无需 Bearer；token 即凭据；限速；未知/撤销/过期 404 或 410
{
  "card": {                         // ShareCard（shares.ts:89-101）
    "code": "…", "title": "…", "course_code": "PSY101", "color": "sky",
    "by": "Operator", "topics": 6, "files": 9, "dates": 4, "members": 1,
    "url": "https://<instance>/shared/<code>"
  },
  "course": {
    "id": "<uuid>", "title": "…", "code": "PSY101", "color": "sky", "icon": null,
    "topics": [
      { "id": "…", "title": "…", "summary": "…",
        "lessons": [ { "id": "…", "title": "…", "summary": "…", "blocks": [ /* Block[]，可缺省 */ ] } ] }
    ],
    "deadlines": [ { "id": "…", "title": "…", "kind": "quiz", "due_at": "2026-…" } ],
    "materials": [ { "id": "…", "title": "…", "kind": "pdf", "bytes": 123456 } ]
  },
  "access": { "read_only": true },
  "viewer": { "is_owner": false }    // 可选：已登录的本人打开时给回跳链接
}
```

- `blocks` 可缺省：缺省时只显示课时标题与摘要（不空白）；存在时用 `BlockRenderer` 的 `readonly` 渲染（§5.2）。
- 公开页**不返回**未分享内容、其他课程、账户信息、其他用户数据；错误体只说「不可用」，不区分「不存在 / 已撤销 / 已过期」（防枚举，AC-SU-11、DEV-124 假设）。
- 若课程含受鉴权媒体（`/api/companion-files/*`），公开页需要的图片/附件必须由公开端点提供（如 `GET /api/public/shares/:code/files/:id`）或不在分享内容中展示；本基线默认**不显示受保护媒体的二进制**，只显示文件清单（名称/类型/大小），除非 DEV-124 契约提供 token 化公开文件路由（§12 Q3）。

### 5.2 版式与组件映射（`ShareCoursePage.vue`）

```
┌ div.min-h-dvh.flex.flex-col.bg-bg.text-text（layout: false；useAppTheme()）──────────────┐
│ header.h-[52px].flex.items-center.gap-2.border-b.border-border-rule.bg-surface.px-4     │
│   [UiBrandMark size-7] BiliMind（font-display 17px semibold）       [UiBadge outline xs: Read-only] │
│                                                                                        │
│ main.flex-1：div.mx-auto.w-full.max-w-[760px].px-4.py-7.sm:px-6.min-[900px]:py-10        │
│   [加载中：UiSkeleton 2 行 + 正文 3 行，role="status" sr-only loading]                    │
│   ┌ 头部 ────────────────────────────────────────────────────────────────────────────┐ │
│   │ [CompanionCourseCover :subject="course" size="sm" :px="44"]                       │ │
│   │ h1.t-head.text-[28px].min-[900px]:text-[36px]  {card.title}                       │ │
│   │ p.mt-2.text-[14px].text-text-muted  Shared by {card.by} · {cardLine(card)}        │ │
│   │                                      复用 shares.ts:147-150 cardLine（英文，官方同源）│ │
│   │ [若 joinNotice：notice 块 selfhosted.m5.share.joinNotice]                          │ │
│   └──────────────────────────────────────────────────────────────────────────────────┘ │
│   ── border-t border-border-rule my-7 ──                                                │
│   h2.t-head.text-[19px]  Topics                                                          │
│   ul.mt-3.divide-y.divide-border-rule.border-y.border-border-rule                        │
│     li.py-4                                                                             │
│       h3.text-[15px].font-semibold.text-text  {topic.title}                             │
│       p.mt-1.text-[14px].leading-relaxed.text-text-muted  {topic.summary}               │
│       ul.mt-2.grid.gap-2                                                                │
│         li：span.text-[14px].font-medium.text-text-body {lesson.title}                   │
│             p.text-[13px].text-text-muted {lesson.summary}                              │
│             [若 blocks：div.mt-3.grid.gap-4 → <BlockRenderer :block readonly /> ]        │
│   h2.t-head.text-[19px].mt-8  Dates                                                     │
│     ul.mt-3.divide-y…：li.flex.items-baseline.justify-between.gap-3.py-3                │
│        span.text-[14px].text-text-body {title} · span.num.text-[13px].text-text-muted {fmtDate(due_at)} │
│   h2.t-head.text-[19px].mt-8  Files                                                     │
│     ul.mt-3.divide-y…：li.flex.items-center.gap-2.py-3 text-[14px].text-text-body       │
│        UiIcon name="file" size=14 + span.truncate {title} + span.ml-auto.num.text-[12.5px].text-text-muted {size} │
│                                                                                        │
│ footer.border-t.border-border-rule.mt-10.pt-5.text-[12.5px].leading-relaxed.text-text-muted │
│   p  selfhosted.identity.footer（复用 M1 文案：Self-hosted BiliMind — an unofficial build…）│
│   p  [Source code · AGPL-3.0]（复用 CompanionSelfhostedNotice compact 的两行）           │
│   NuxtLink to="/login"（未登录）/ /app（已登录）  selfhosted.m5.share.backToApp            │
└──────────────────────────────────────────────────────────────────────────────────────────┘
```

| 区块 | 组件 / 类 | 说明 |
|---|---|---|
| 顶栏 | `header.h-[52px].flex.items-center.justify-between.gap-2.border-b.border-border-rule.bg-surface.px-4` + `UiBrandMark` + `UiBadge` | 与 M1 登录卡片品牌行同语言；无登录/注册按钮（单用户） |
| 标题区 | `CompanionCourseCover size="sm" :px="44"` + `h1.t-head` + 元信息行 | 封面复用官方 `course/Cover.vue`（对 `Subject` 形状；若公开接口字段不同，构造最小 `Subject` 适配或改用色点 + 首字母，二者皆不新增令牌） |
| 只读徽标 | `UiBadge tone="outline" size="xs"` `Read-only` | 文字承载状态，不只靠颜色 |
| 话题/课时列表 | `ul.divide-y.divide-border-rule.border-y` + `li.py-4` | 与官方 `Usage.vue`/`Preferences.vue` 行节奏一致 |
| 课时块 | `BlockRenderer`（`exported/app/components/blocks/BlockRenderer.vue`）`:block="lessonBlock" :readonly="true"` | `readonly` 透传到交互块（`:117-140`）；`illustration` 不再触发付费生成（`:132`，显示 `alt_text`）；`exam` 在 `readonly` 下直接展示题目（`ExamBlock.vue:47`）。**要求**：交互块在 `readonly` 下不提交、不判分、不写库；若某块在只读下仍可交互，该块在分享页降级为只读文本/摘要（验收走查项） |
| 日期 / 文件 | 原生 `ul/li` + `divide-y`；`fmtDate`（`exported/app/utils/i18n.ts`）按访问者语言/时区格式化 | 不显示可下载链接（除非公开文件路由存在） |
| 页脚 | `CompanionSelfhostedNotice compact`（`overlay/.../selfhosted/Notice.vue`） | 复用 M1 自托管声明，不宣称官方 |
| 空态 | 无话题：`p.mt-6.text-[14px].text-text-muted` `share.emptyCourse`；无日期：`share.noDates`；无文件：`share.noMaterials` | 区块保持标题，给出空说明，不空白 |
| 拒绝态 | 居中 `UiCard`（`max-w-[460px] mx-auto mt-10`）：`lock` 图标块 + `h1.t-head text-[22px]` `unavailableTitle` + `p.text-[14px].text-text-muted` `unavailableBody` + `UiBtn primary` `Go to BiliMind`（→ `/`） | 404 / 410 共用；不区分原因 |

**拒绝态版式（404 / 410）：**

```
┌ main flex-1 居中：UiCard pad="lg" class="mx-auto mt-10 w-full max-w-[460px] text-center" ┐
│  [lock 图标块 44px: rounded-[14px] bg-surface-sunken text-text-soft]                    │
│  h1.t-head text-[22px]  This link isn't available                                       │
│  p.mt-2 text-[14px] leading-relaxed text-text-muted  The link may have been turned off  │
│    or replaced. Ask the person who shared it for a new link.                            │
│  [UiBtn variant="primary" size="lg"]  Go to BiliMind   (to="/")                         │
└─────────────────────────────────────────────────────────────────────────────────────────┘
```

### 5.3 状态清单（S3 分享页）

| 状态 | 触发 | 界面与文案 | 行为 / 读屏 |
|---|---|---|---|
| 加载中 | 进入 `/shared/:code` 或 `/join/:code` | 头部/骨架：`UiSkeleton` × 4（`h-8 w-2/3 rounded-xl`、`h-4 w-40`、`h-24 w-full`），外层 `role="status"` + `sr-only` `share.loading` | 不闪拒绝态 |
| 可读（成功） | 200 + 数据 | 头部 + 话题/课时（含只读块）+ 日期 + 文件 + 页脚 | `document.title` = `{title} · BiliMind`；`/join` 额外显示 `joinNotice` |
| 课程为空 | `topics: []` | `share.emptyCourse`；日期/文件区块各自空态 | 不空白、不报错 |
| 链接无效 / 已撤销 / 已过期 | 404 / 410 或 `{ error }` | 拒绝态（`unavailableTitle` / `unavailableBody` + `Go to BiliMind`） | 不区分不存在与撤销；`aria-labelledby` 指向 `h1` |
| 限速 | 429 | 拒绝态但文案 `share.rateLimited`（"Too many tries. Wait a moment and try again."）+ `Go to BiliMind`；或若响应带 `Retry-After`，显示 `Try again in {n}s`（不自动轮询） | 不自动重试循环 |
| 网络失败 / 5xx | status 0 / 5xx | 居中块 `role="alert"`：`h1.t-head text-[22px]` `failedTitle` + `p.text-[14px].text-text-muted` `failedBody`（或服务端 `message`）+ `UiBtn primary` `common.retry` | 重试重新请求；不显示拒绝态（避免把临时故障说成链接失效） |
| 已登录本人打开（`viewer.is_owner`） | 可选字段为 true | 头部下方安静链接 `UiBtn variant="ghost" size="sm"` `share.ownerOpen` → `/app/courses/{course.id}` | 不改变只读性质；无编辑入口 |
| `/join/<code>` 且链接有效 | 200 | 与 `/shared` 同页 + 顶部说明块 `share.joinNotice`（"This instance has one account, so you can't join a class. You can read the course below."） | 不显示假「Join」按钮；不要求登录 |
| `/join/<code>` 且链接无效 | 404/410 | 同拒绝态 | — |
| 320px / 长内容 / 长标题 | 手机 320px | 标题 `break-words`；`min-w-0`；图片/表格不撑破容器；无横向滚动 | 见 §8.1 |
| 401 | 不适用（公开接口无 Bearer；不调用受保护 API） | — | 页面不因未登录跳 `/login` |

### 5.4 分享生命周期与权限说明（文案规范）

- 分享 token 不可枚举、可过期、可撤销（DEV-124 假设）；**页面从不显示 token 以外线索**；错误信息不透露课程是否存在。
- 单用户语义：链接是**只读**的；没有「加入 / 成员 / 进度 / 共同编辑 / 评论」。页面不显示 `members` 数字（单用户恒 1，展示无意义）；`cardLine` 只用 topics/files/dates 三项。
- 隐私提示（运营文案，可选）：`share.readOnlyNote` = "Read-only page. Nothing here can be edited." 放在页脚说明行，避免误以为可互动。

---

## 6. 屏 S4：语音 / 朗读 / 口语 / 对话 / 转写 UI 态与能力设置（AC-AI-14、AC-AI-15、AC-CRT-13、AC-HOST-07/09）

> **Q3 事实：** TTS / STT 未配置 → 主态是「未配置 + 原因 + 可设置」。配置后（未来或自定义服务具备时）界面恢复官方交互；本基线只定义未配置主态与通用门控，不虚构成功态。

### 6.1 设置 → API keys 的「模型服务能力」块（`CompanionSettingsCapabilities`）

文件：`overlay/app/components/companion/settings/Capabilities.vue`（新）；挂载于 `overlay/app/pages/app/settings.vue` 的 `keys` 分支末尾、`<AccountApiKeys />` 之后，且仅 `!desktop`（`<CompanionSettingsCapabilities v-if="!desktop" />`）。

```
AI capabilities                                       t-head text-[19px]（与 Account.vue 同层级）
BiliMind uses your own model service. These extra abilities work only when
that service provides them.                           p.mt-1.text-[14px].leading-relaxed.text-text-muted

┌ ul.mt-4.divide-y.divide-border-rule.border-y ─────────────────────────────────────────────┐
│ [image 块] Read images                                                    [UiSwitch on]   │
│             Ask about a photo, read a timetable, and understand pictures in your material.    │
│             ● On — your model service reads images.                    UiStatusLine tone=ok  │
│ ─────────────────────────────────────────────────────────────────────────────────────────── │
│ [speaker 块] Read aloud                                                [UiSwitch disabled] │
│             Narrate lessons and speaking-practice phrases with a voice.                     │
│             ● Not configured — no text-to-speech service is set up here.  tone=muted        │
│             Lessons show their script instead of audio.                text-[12.5px] muted  │
│ ─────────────────────────────────────────────────────────────────────────────────────────── │
│ [mic 块] Speech to text                                                [UiSwitch disabled] │
│             Write down recordings and spoken answers as text.                               │
│             ● Not configured — no speech-to-text service is set up here. tone=muted         │
│             Recordings are still saved and can be played.                                    │
│ ─────────────────────────────────────────────────────────────────────────────────────────── │
│ [image 块] Draw illustrations                                            [UiSwitch disabled] │
│             Draw the pictures lessons ask for and keep them with the lesson.                 │
│             ● Not configured — no image-generation service is set up here. tone=muted       │
│             Illustrated blocks show their written description instead.                        │
└─────────────────────────────────────────────────────────────────────────────────────────────┘
p.mt-3.text-[12.5px].leading-relaxed.text-text-muted
  These abilities come only from the model service you configure. BiliMind doesn't call
  other speech, image or download services on its own.       ← selfhosted.m5.capabilities.footnote
```

| 元素 | 组件 / 类 | 说明 |
|---|---|---|
| 根 | `section.grid.gap-4`（同 `Account.vue` / `PlanBilling.vue`） | 与设置页其他区块同宽 |
| 标题 | `h2.t-head.text-[19px]` `capabilities.title` | 与 `API keys`、`Plan & billing` 同级（e2e 断言 `heading name: API keys` 由 KeyStorage/父级提供，不变） |
| 说明 | `p.mt-1.max-w-[60ch].text-[14px].leading-relaxed.text-text-muted` `capabilities.intro` | 说明能力来自自配服务 |
| 行 | `li.grid.grid-cols-[minmax(0,1fr)_auto].gap-x-4.gap-y-1.py-4`，带 `data-capability`（四个值：`vision` / `tts` / `stt` / `image`） | **不用** `data-integration`（M4 测试按它数 20 条） |
| 图标块 | `grid.size-9.shrink-0.place-items-center.rounded-full.bg-surface-sunken.text-text-soft` + `UiIcon :size="16"` | 同 M4 集成行图标块语言 |
| 名称 / 说明 | `p.text-[15px].font-semibold.text-text` / `p.mt-0.5.text-[13.5px].leading-relaxed.text-text-muted` | 名称与 `what` 按能力固定（i18n） |
| 开关 | `UiSwitch` 绑定 `labelledby`（行标题 `id`）、`disabled`（未配置或保存中时为 true）、`v-model="on"`（`overlay/app/components/ui/Switch.vue`） | `configured=false` 时 disabled + `aria` 可读名称；保存中禁用防抖 |
| 状态行 | `UiStatusLine :tone="configured && on ? 'ok' : 'muted'"` | 文案：`status.vision.on` / `status.vision.off` / `status.<k>.missing`；不只靠颜色 |
| 未配置补充说明 | `p.text-[12.5px].text-text-muted` `hint.<k>` | 告诉用户会看到什么替代态（脚本/录音可播/描述文本/纯文本聊天） |
| 脚注 | `p.mt-3.text-[12.5px].leading-relaxed.text-text-muted` `capabilities.footnote` | 明确不自动调用外部免费服务（ADR-001 决策 2） |
| 加载中 | 4 行 `UiSkeleton`（`h-14 w-full rounded-xl`），`role="status"` | 不整屏 |
| 加载失败 | `role="alert"` 块：`capabilities.loadFailed` + detail + `UiBtn size="sm" common.retry` | 不显示假开关 |
| 保存失败 | 开关回滚到原值 + toast error `capabilities.saveFailed` | 服务端权威 |

**数据字段（assumed，DEV-123）：** 见 §2.3。`vision` 当前 `configured: true, enabled: true`；`tts/stt/image` 当前 `configured: false, enabled: false`。

**门控后的能力状态与文案（`selfhosted.m5.capabilities.notice.<k>.*`，`CompanionCapabilityNotice` 默认文本）：**

| 能力 | title | body |
|---|---|---|
| `tts` | "Read-aloud isn't set up here" | "This instance has no text-to-speech service. The text is below." |
| `stt` | "Speech-to-text isn't set up here" | "This instance has no speech-to-text service. You can still type." |
| `image` | "No picture drawn" | "This instance has no image-generation service. The written description is the lesson content." |
| `vision` | "Reading images isn't set up here" | "Your model service can't read images. Switch to a model that reads images in Settings → API keys." |

### 6.2 朗读块 `AudioBlock`（Listen / 朗读，AC-AI-14）

文件：`overlay/app/components/blocks/AudioBlock.vue`（同名覆盖，最小 diff，基于 `exported/app/components/blocks/AudioBlock.vue`）。

- **未配置 `tts`（当前主态，Q3）**：不渲染官方 `.audio-bar`（避免一个每按必错的播放器），改为：
  - 保留 `BlockShell` 外壳（type eyebrow、source materials 等不变）。
  - 正文：若 `payload.script_markdown` 存在 → 正常显示脚本（官方 `:191-196` 的 `text-[14.5px] leading-relaxed whitespace-pre-line text-text-body`）；上方放 `CompanionCapabilityNotice capability="tts"`。
  - 不显示 `UiSegmented`（"This passage"/"Whole lesson"）与 `UiMenu`（voice）；没有可播放的音频。
  - 链接 `Voice and speech settings` → `/app/settings?section=keys`。
- **已配置 + 启用**：恢复官方播放器全部行为（play/pause、scrubber、voice 菜单、loading、`audio.error` 警告行、transcript fallback）；不改。
- **运行期失败（已配置但服务端报错/超时）**：保留官方警告行样式（`mt-2.5 flex items-start gap-1.5 text-[12px] leading-relaxed text-warn` + `UiIcon alert`），文案优先服务端 `message`，否则 `selfhosted.m5.voice.playFailed`（"The narration couldn't be played. Try again."）+ `Try again` 文字按钮（`UiBtn variant="ghost" size="sm"` 或带下划线的文字按钮，同 `IllustrationBlock` 的 retry 模式）；`retryable:false` 时不显示重试。401 由 `useApi` 处理。
- 状态表：

| 状态 | 触发 | 界面 | 行为 |
|---|---|---|---|
| 未配置 | capabilities.tts.configured=false | `CapabilityNotice(tts)` + 脚本正文 | 无播放按钮；无网络请求 |
| 可用 | tts configured + enabled | 官方 audio bar + 脚本 | 同官方 |
| 加载中 | 点播放，`POST /audio/tts` 在途 | 官方 loading 旋转 + `aria-busy` | 防重复点击 |
| 播放 / 暂停 / 拖动 | 官方 | 官方 | — |
| 运行期失败（可重试） | 5xx/超时/网络 | 警告行 + 服务端原因 + `Try again` | 重试重新合成；保留脚本 |
| 运行期失败（不可重试） | 如模型不支持 | 警告行 + 原因 + 设置链接 | 不显示重试 |
| 401 | 任意请求 | 跳登录 | 登录后回原课程/课时 |

### 6.3 口语块 `SpeakingBlock`（Speak / 跟读，AC-AI-14）

文件：`overlay/app/components/blocks/SpeakingBlock.vue`（同名覆盖）。

- **未配置 `tts` 或 `stt`（当前主态）**：保留官方短语卡片列表（文本、翻译、音标、intro_markdown 全部可读）；不渲染每张卡片的 `Play the phrase` / `Speak` 按钮；块顶部放一个 `CompanionCapabilityNotice`（`capability` 取 `!tts ? 'tts' : 'stt'`；若两者都缺，正文写 "Listening and speaking practice need text-to-speech and speech-to-text. This instance doesn't have them set up yet. You can read the phrases and their translations below." —— 用单独 key `voice.speakingMissingBody`）。
- 链接 `Voice and speech settings` → `?section=keys`。
- **仅 TTS 缺**：保留文字；按钮仍隐藏播放与录音？若 STT 有而 TTS 无：可显示 Speak（录音）仅隐藏 Play；反之亦然。基线规则：**每个按钮只依赖它自己的能力**——`Play` 需 `tts`，`Speak` 需 `stt`；缺哪个就隐藏哪个；顶部 notice 说明缺哪个。当前两者都缺 → 都不显示。
- **已配置 + 启用**：恢复官方录音/评分/追问全过程（`useSpeech.start`、`speech.score`、`coach`）；修正 `useSpeech.ts:223-226` 硬禁用（overlay 同名覆盖，§10）。
- **权限/设备错误（已配置 STT 时）**：官方 `speech.error` 文案来自 `useSpeech.ts:211,235,269,271` 与 `recording.json` `err.*`；基线要求把 `recording.json` 的 `err.noMic/denied/noMicAnswer/busy/noRecord/noSound/noStart` 用于对应错误，显示在块底部 `text-warn` 行（官方 `:221-231` 保留）；权限被拒（denied）时附 `Try again`（用户改完浏览器权限后再试）。
- **手机可点性**：`Play`/`Speak` 的 `size="sm"`（32px）在 `<640px` 改 `min-h-11 min-w-11`（44px），保持视觉尺寸用 padding 扩热区；见 §8.1。
- 状态表：

| 状态 | 触发 | 界面 | 行为 |
|---|---|---|---|
| 未配置（Q3 主态） | tts/stt 未配置 | 短语卡可读 + `CapabilityNotice`；无按钮 | 无网络请求 |
| 按短语播放中 / 暂停 | 点 Play（tts 可用） | 官方按钮 loading/play/pause | 同官方 |
| 录音中 | 点 Speak（stt 可用） | 官方按钮变 `x` + `Stop`、`recordingIndex` 状态 | 停止后上传转写 |
| 转写/评分中 | 上传 `POST /speech/transcribe` 在途 | 按钮 `Checking` loading | 不重复提交 |
| 评分完成 | 返回 `heard` | 官方分数 pill + 逐词高亮 + `Why? Get a tip` | 官方 `coach` |
| 没听到 | `heard` 为空 | 官方 "Didn't catch that — try again…" | 可再录 |
| 麦克风被拒 / 无设备 / 浏览器不支持 | `getUserMedia` 拒绝等 | 底部 warning 行 + 对应 `recording.err.*` 文案 + 重试 | 不影响阅读短语 |
| 服务端运行期失败（STT 不可用/超时） | `/speech/transcribe` 非 2xx | 底部 warning 行：服务端 `message` 或 `voice.sttFailed`；可重试 | 保留已录音重试或重录 |

### 6.4 角色扮演块 `DialogueBlock`（Role-play / 口语对话，AC-AI-14）

文件：`overlay/app/components/blocks/DialogueBlock.vue`（同名覆盖）。

- **Q3 下可用部分**：`/speech/dialogue` 走文本模型（DEV-123 范围 2）→ **文字对话是真实可用主路径**。缺 TTS/STT 时的行为：
  - `start()`：不再自动 `audio.play`（TTS 未配置时不调用）；开场白以文本气泡显示（已显示）。
  - 助手气泡的 `Replay` 按钮仅在 `tts` 可用时渲染。
  - 输入框与 `Send` 始终可用（文本交互）；`Speak your reply` 麦克风按钮仅在 `stt` 可用时渲染；缺省时在表单上方显示一行 `CompanionCapabilityNotice capability="stt"`（标题/正文用 `voice.dialogueTitle` / `voice.dialogueBody`："Voice turns are off · This instance has no speech-to-text or text-to-speech service. You can still type your replies and read the tutor's answers."），避免误导录音可用。
  - 目标达成、correction、hints、loading（"AI role is replying…"）保持官方。
  - 运行期错误：官方 `error` 行（`text-warn`）显示服务端消息或 `voice.dialogueFailed`（"The tutor is unavailable right now. Try again in a moment."）；`send` 失败后可重发同一文本（输入已清空? 官方 `:60` 在发送前清空 `input`；失败后把原文放回输入框或保留气泡 + 重试——基线要求：失败时保留学习者气泡，提供 `Try again` 重发同一句，避免用户重打）。
- **已配置 TTS/STT**：恢复官方语音交互（TTS 播放、录音回填发送）。
- 手机：`Speak`/`Send` 的 `size="sm" square` 在 `<640px` 升到 44×44；输入框 `min-h-11`。
- 状态表：

| 状态 | 触发 | 界面 | 行为 |
|---|---|---|---|
| 未开始 | 进入块 | 场景说明 + Goal pill + `Start the conversation`（primary sm→手机 44px） | 点开始：开场白入列表（不播放音频若 tts 缺） |
| 文本可用（Q3 主态） | 输入并发送 | 学习者气泡（brand）+ 助手气泡（surface-sunken）+ correction 行 | `POST /speech/dialogue`；`sending` 显示 "… is replying…"；`voice.dialogue*` 说明语音关闭 |
| 回复中 | 请求在途 | 官方 `loader` 行 + Send loading | 禁重复提交 |
| 目标达成 | `goal_met=true` | 官方 accent-soft 达成条；可继续聊 | 官方 |
| 请求失败 | 非 2xx / 网络 | 警告行 + 原因 + `Try again`（重发最后一句） | 保留历史与输入 |
| 语音不可用 | tts/stt 缺 | 不渲染 Replay / 麦克风；表单上方 notice | 文本交互完整 |

### 6.5 录音与转写 UI 态（AC-AI-15、AC-CRT-13、AC-HOST-09）

**(a) 录音（CaptureSheet / RecordingPill）— Web 可用，不依赖 STT。**

- `exported/app/components/companion/CaptureSheet.vue` 的 web 录音路径（MediaRecorder；停止后上传 `recording.ts`）保持。麦克风权限错误复用 `recording.json` `err.denied/noMic/noMicAnswer/busy/noRecord/noSound/noStart`（`recording.json` 7 语言齐备）。
- `CaptureSheet` 的录音状态：选择来源（麦克风/系统音频，视 `platform.can.systemAudio`）→ 录音中计时（`role="status"` 区已有）→ 停止 → 保存到 Notes；中断恢复由 `RecordingPill`（`RecordingPill.vue:79-98`，`aria-label="Recording {label}, {elapsed}. Open the recorder."`）承载。
- **不因 STT 未配置而阻止录音**：录音是本地保存功能；未配置只影响转写段（下 (b)）。`recording.pill` / `today.capture.*` 官方文案保留。

**(b) 转写块 `Transcript.vue`（Notes 录音下，`exported/app/components/companion/recording/Transcript.vue`）。**

覆盖文件：`overlay/app/components/companion/recording/Transcript.vue`；行为按 `isDesktopApp()` 保留桌面原逻辑（D9）。

- **Web 且未配置 `stt`（Q3 主态）**：段标题 `Transcript`（`t-head text-[20px]`）保留；显示 `CompanionCapabilityNotice capability="stt"`（title `voice.transcriptMissingTitle` "Transcripts aren't set up here"；body `voice.transcriptMissingBody` "This instance has no speech-to-text service, so recordings aren't written down. Recordings are saved and can be played."）；不显示 `Write the transcript` 按钮。
- **Web 且已配置 `stt`（未来）**：
  - 未转写：`UiBtn size="sm"` `Write the transcript`（`recording.tr.write`）。
  - 进行中：`role="status"` / `aria-live="polite"` 行：进度文案 `selfhosted.m5.voice.transcribeProgress`（"{done} of {total} min"，未知时长用 `voice.transcribeWorking` "Writing the transcript…"）+ `Stop` 文字按钮；下方 `h-[3px]` 进度条（`bg-surface-track`，填充 `bg-ink`，宽 = 进度，`role="progressbar"` `aria-valuemin/max/now` `aria-label`）；官方 `Transcript.vue:76-100` 样式沿用。
  - 失败：`text-danger-text` 行 `recording.tr.stopped`（"The transcript stopped. {error}"）+ `Try again`（`UiBtn size="sm"`）；已写出的分钟保留（`lines` 继续显示）。
  - 中断/续写：已有 `reached > 0` → `Carry on`（`recording.tr.carryOn`）；官方。
  - 结果：逐分钟 `ol` 列表（官方 `:147-160` 样式）；结果保存在 `item.meta.transcript`，可搜索（`preview`）、重新打开可见；**编辑**通过录音/笔记正文编辑或重新转写（若 DEV-123 提供可编辑端点，再加编辑入口——见 §12 Q5）。
- **桌面端**：保持 M1–M4 已验收行为（`platform.can.transcribe` 路径、本地 Whisper、`agreed()` 同意、`modelMb()` 大小说明），不回归。

**(c) 口头讲解 `ExplainAloud.vue`（教回题 `/app/check` 下）。**

- 桌面端：保持现有行为（同意弹层、下载模型、录音、写入答案框、失败重试）。
- **Web 且未配置 `stt`（Q3 主态）**：`ExplainAloud.vue:199-203` 目前 `v-if="platform.can.transcribe"` → web 什么都不画。覆盖后在 web 渲染一行紧凑提示（不占主流程）：`CompanionCapabilityNotice capability="stt" compact`，标题 `voice.aloudMissingTitle` "Say it out loud isn't set up here"，正文 `voice.aloudMissingBody` "This instance has no speech-to-text service. Type your answer instead."（不显示 `Say it out loud` / `Explain over your screen` 按钮——无假按钮）。`recording.aloud.typeInstead` 已有 "Type instead"。
- **Web 且已配置 `stt`（未来）**：`Say it out loud` 按钮（`UiBtn size="sm" icon="mic"`，手机 44px）→ 浏览器麦克风权限 → 录音计时（`text-text` + 脉冲点 + `Stop`）→ 转写中（`loader` + "Writing down what you said…"）→ 成功：文本写入答案框（`emit('text')`）+ 官方 `aloud.done` 提示；失败：`aloud.writeFail` / 服务端消息 + `Try again` + `Type instead`（`aloud.typeInstead`）。屏幕讲解（`Explain over your screen`）依赖桌面屏幕采集（`platform.can.screenRecording=false` on web），Web 不显示该文字链接。

**(d) 权限与浏览器状态（统一映射，`recording.json` 官方键 7 语言齐备，verified）：**

| 情况 | 文案 key（en） | 显示位置 |
|---|---|---|
| 浏览器没有麦克风 API / 不支持录音 | `recording.err.noMic` "This browser can't use the microphone." / `noRecord` "This browser can't record." | `CapabilityNotice` 或底部 warning 行（视为设备不支持，非未配置） |
| 用户拒绝/未授权麦克风 | `recording.err.denied` "BiliMind needs the microphone to record. Allow it in the browser or the computer's privacy settings, then try again." | 底部 warning 行 + `Try again`（改权限后可再试） |
| 无麦克风设备/被占用 | `noMicAnswer` "No microphone answered. Check that one is plugged in and not in use." | 同上 |
| 正在录音 | `err.busy` / `noStart` | toast 或行内 |
| 没录到声音 | `err.noSound` / `noWords` "No words came through. Check the microphone, or type it instead." | 行内 + `Type instead` |
| 录音保存失败 | `err.saveFail` / `file.uploadFail` | toast error + 保留 |

### 6.6 S4 数据字段与错误映射（assumed）

- `GET/PATCH /api/companion/capabilities`：§2.3。
- `POST /api/audio/tts` → `{ url, seconds, voice, cached }`（官方 `useAudio.ts:20-25` 类型）；`GET /api/audio/voices` → 数组或 `{ voices }`（`useAudio.ts:120-130` 已兼容两种）。未配置：`{ category:'unsupported_capability', capability:'tts', retryable:false, switch:{route:'/app/settings?section=keys', label:'Open AI settings'}, message }` 或由前端在 `!configured` 时直接不发请求。
- `POST /api/speech/transcribe`（multipart `audio` + 可选 `language`）→ `{ text }`（`useSpeech.ts:261-265`）；`POST /api/speech/coach` → `{ tip }`（`:346-352`）；`POST /api/speech/dialogue` → `{ reply, correction?, goal_met }`（`DialogueBlock.vue:23-27,66-71`）。
- 转写：`POST /api/speech/transcribe` 之外需要长录音转写的进度语义（`jobs` 或 `{ text }` 一次性）。界面状态：按钮 loading / 进度行（已知时长用分钟，未知用不确定文案）/ 失败重试；若 DEV-123 只提供一次性接口，进度行退化为 `loading` + `voice.transcribeWorking`（不显示假百分比）——见 §12 Q4。
- `POST /api/blocks/:id/illustration`：官方 `IllustrationTriggerResponse`（`exported/app/types/api.ts:1739-1760`）：`state: 'ready'|'generating'|'unavailable'`，`reason`，`message`，`retry_after`，`allowance`。未配置：不请求（capability gate）；若被请求则 `state:'unavailable', reason:'not_configured'|'disabled'`，`message` 说明，`retryable:false`。

---

## 7. 屏 S5：插图 / 8 类内容块 / 视觉理解 UI 态（AC-AI-12、AC-AI-16、AC-CRT-13、AC-HOST-08/10）

### 7.1 插图块 `IllustrationBlock`（AC-AI-12）

文件：`overlay/app/components/blocks/IllustrationBlock.vue`（同名覆盖，最小 diff，基于导出同名文件）。

**官方四态（verified，`IllustrationBlock.vue:326-403`）** 保留：

| 态 | 触发 | 呈现（官方） | M5 变化 |
|---|---|---|---|
| 有图 `ready` | `payload.image.url` 或 `drawn.state === 'ready'` | 图 + 叠加真实文本标签 + caption + `Illustration · drawn for this lesson, not a photograph` + 详细点列表（`:267-324,362-374`） | 不改 |
| 生成中 `generating` | 触发后 `state:'generating'` | shimmer 占位（`animate-shimmer bg-surface-track`）+ `Drawing this illustration. It is kept, so it is only drawn once.`（`:326-340`） | 仅已配置图像能力时出现 |
| 降级 `unavailable` | 无图、无生成 | `alt_text` 以正文阅读字号渲染（`text-[15.5px] leading-[1.72] text-text-body`）+ caption（`:346-360`） | 保留 |
| 说明行 | `explanation` 存在（owner） | 底部说明行 + 图标 + 可选 allowance + `Try again`（可重试） | **改**：文案颜色 `text-text-faint` → `text-text-muted`（D12）；未配置态用 `CapabilityNotice` |

**未配置 `image`（Q3 主态）：**

- 不发起 `/blocks/:id/illustration`（`wanted()` 增加 capability 判断；同时保留 `readonly` 跳过，`IllustrationBlock.vue:176-184`）。
- 渲染：`alt_text` 正文 + caption（同上）+ `CompanionCapabilityNotice capability="image"`（title `No picture drawn`；body `This instance has no image-generation service. The written description is the lesson content.`；链接 `Image settings` → `?section=keys`）。
- **不显示** shimmer、不显示 `Try again`（未配置无重试意义）、不显示假占位图（AC-AI-12）。
- 若 `payload.alt_text` 为空（旧数据/异常）：`p.text-[15.5px].text-text-body` 显示 `selfhosted.m5.illustration.fallbackText` "This illustration isn't available. The lesson text around it explains the idea."（不空白）。
- **已配置 + 启用**：恢复官方 lazy-trigger（IntersectionObserver `rootMargin 600px`、`useIllustration` 去重与 90s 截止、`generating` 轮询、`ready`、`retryable` 说明行）。运行期失败（`worker_stalled`/`generation_failed`/`provider_halted`）沿用导出的 reason 图标 + `Try again` + allowance；若服务端返回 `disabled`/`not_configured` → 渲染未配置 notice（不显示重试）。
- **只读分享页**：`readonly` 时永不触发；有 `payload.image.url` 则显示图，否则 `alt_text` 正文（`IllustrationBlock.vue:31-37` 的注释即此语义）。

### 7.2 8 类内容块逐项（AC-CRT-13）

| 块类型 | 外部依赖（RFC Phase 2 条件） | Q3 现状 | UI 态与设计落点 |
|---|---|---|---|
| `exam` | 无（文本模型 + 本地判分） | **可用** | 官方 `ExamBlock.vue` 原样：开始门 → 限时（若有）→ 题目（`AssessmentItem`）→ 结果；无新 UI；仅服务端启用（`blocks.ts:16` 移除 + schema/catalog，DEV-123） |
| `audio` | TTS | 未配置 | `AudioBlock` 未配置态（§6.2） |
| `speaking` | TTS + STT | 未配置 | `SpeakingBlock` 未配置态（§6.3） |
| `dialogue` | TTS/STT（语音可选）+ 文本模型 | 文本可用、语音未配置 | `DialogueBlock`：文字对话真实可用 + 语音关闭说明（§6.4） |
| `illustration` | 图像生成 | 未配置 | `IllustrationBlock` 未配置态（§7.1） |
| `annotated_media` | 外部图片（Wikimedia Commons）+ 研究/检索来源 | 取决于 Operator 是否配置研究来源 / 浏览器能否取图 | 官方失败态：图片加载失败 → `alt_text` 文本块（`AnnotatedMediaBlock.vue:89-94`）；无媒体 → `No image was found for this lesson.`（`:128-132`）；热区仍可读。**改**：`:128-132` 与 figure caption 的 `text-text-faint` → `text-text-muted`（caption 仅许可信息可留 faint；空态文案是必要信息必须改） |
| `video` | 外部视频检索（YouTube Data API） | 取决于研究来源 | 空 → `No video was found for this lesson.`（`VideoBlock.vue:59`，**改** `text-text-faint` → `text-text-muted`）；embed 不可用 → 官方 `ResourceCard` 退回卡片打开 YouTube |
| `resource` | 外部研究/抓取 | 取决于研究来源 | 空 → `No further reading was found for this lesson.`（`ResourceBlock.vue:68`，**改** `text-text-faint` → `text-text-muted`）；有项 → 官方 `ResourceCard` 列表 |

- 规则：**未具备来源/能力时，不生成空块/死块**（DEV-123 writer 决定是否产出该块）；若历史数据或数据不完整仍有这些块，上表的官方降级态负责「不空白、不报错、说明事实」。
- 所有 8 类块在只读分享页遵守 `readonly`：不提交、不判分、不触发付费生成；`illustration`/`annotated_media` 仅展示已有内容或 alt 文本。

### 7.3 视觉理解（读图，AC-AI-16、AC-HOST-10）— 可用主态

**(a) 聊天/问答图片附件（已有通道，不改组件）。**

| 状态 | 触发 | 界面与文案 | 行为 |
|---|---|---|---|
| 视觉可用（Q3 主态） | 用户在 composer `+` → `Upload files` 选图片（`ACCEPT` 含 `image/*`、`.heic`，`create.ts:155-163`）、粘贴截图、拖入图片 | 官方附件 chip（`Image` 图标/字样，`create.ts:186`）；上传进度 → 发送 → 回答 | 服务端 `ask/media.ts:30-80` 以 `image_url` 内容部件送达支持视觉的模型；回答正常显示 |
| 文本模型拒绝 | 当前生效模型不支持图片（`unsupported_capability`） | `Message.vue:376-411` 错误块：类别 `Unsupported capability`（`selfhosted.aiError.category.unsupported_capability`）+ 服务端消息（引擎文案：`The model {model} can't read images. Switch to a model that supports images in Settings → AI key, then press Try again.`）+ 链接 `Switch AI model`（`/app/settings?section=keys`）+ `Try again` | 已有行为；不伪造回答；`capabilities:['image']` 可用于 §6.1 高亮（可选） |
| 图片过大 / 格式不支持 | >8MB 单文件或 >16MB 合计（`ask/media.ts:19-20,51-64`）；音频非 wav/mp3 | 错误块：类别 `Attachment too large` / `Unsupported media format` + 服务端消息（含大小/格式提示） | 已有行为；不重试自动 |
| 上传失败 | 网络/5xx | 官方 chip 错误态（`create.ts`/`attach.ts`） | 可移除重选 |

**(b) 考试时间表照片/PDF 导入（`PhotoImport` + `ConnectModal` + `AttachMenu`，覆盖）。**

- 入口：composer `+` → `Connect your school…` → 第二页 `Exam timetable photo or PDF`（`AttachMenu.vue:150-152` 覆盖标题/提示：`selfhosted.m5.vision.photoRowTitle` / `photoRowHint`）→ `ConnectModal`（overlay 已存在，改标题/文案）→ `PhotoImport`。
- `PhotoImport.vue` 覆盖（基于导出同名文件）：
  - 文件选择：`<input type="file" accept="image/png,image/jpeg,image/webp,application/pdf">`（`sr-only` 或 `hidden`，由 `UiBtn variant="primary" size="lg"` 触发，标签 `selfhosted.m5.vision.chooseFile` "Choose a photo or PDF"；沿用 `camera` 图标）。
  - 进度：`p role="status"` `selfhosted.m5.vision.reading` "Reading…"（按钮 `loading`）。
  - 成功：`role="status"` 行 `selfhosted.m5.vision.found`（"Found {n} thing to check." / "Found {n} things to check."）或 `nothingNew`（"Nothing new in that file."）+ 链接 `selfhosted.m5.vision.viewFound` "Look at what it found" → `/app`。
  - 拒绝（服务端 422，如文本模型/视觉未配置）：**内联** `role="alert"` 块（`border-danger-line bg-danger-soft text-danger-text`）：标题 `selfhosted.m5.vision.notVision`（"Reading a photo needs a vision model"）+ 正文服务端 `message` 或 `selfhosted.m5.vision.notVisionBody`（"Your current model only reads text. Switch to a model that reads images in Settings → API keys."）+ 链接 `Open AI settings` → `?section=keys`；保留按钮可重选。**不**只弹一个会消失的 toast（导出 `PhotoImport.vue:26` 的 toast 问题）。
  - 其他错误（PDF 无文字/文件不可读/网络）：内联 `role="alert"` + 服务端 `message` 或 `vision.readFailed`（"That file couldn't be read. Try again."）+ 重试（重选）。
  - 视觉未配置且选的是图片：客户端直接显示未配置 notice（`CompanionCapabilityNotice capability="vision"`）+ 仍允许选 PDF（PDF 文本抽取与视觉无关）。
- `ConnectModal.vue`（overlay 文件，已存在）：`photo` 分支标题改 `selfhosted.m5.vision.connectTitle` "Exam timetable photo or PDF"；其它 `kind` 分支文案改 `selfhosted.m5.vision.connectElsewhere`（"Timetables and courses are added from Settings → Integrations. Moodle and forwarded email are hosted services and aren't available on this instance."）+ 链接按钮 `Open Integrations` → `/app/settings?section=integrations`；不再出现 "Needs an account on bilimind.com"。
- `proof/routes.ts:17,48-55` 的 `NO_PHOTOS` 拒绝由 DEV-123 解除（视觉可用时进入真实识图；未配置/文本模型返回明确原因）；前端不依赖该常量。

**(c) 图片资料/多模态理解。**

- 资料上传（`Upload files` / 资料区）接受图片（`ACCEPT` 含 `image/*`，`create.ts:155-163`）；当前服务端文本抽取路径对图片会拒绝（`proof/routes.ts` 的 `NO_PHOTOS`）；DEV-123 落实视觉后，图片资料走模型理解/OCR（以 DEV-123 契约为准）。
- UI 要求：无论走后端哪条路径，失败/不支持都给出上表同样的「原因 + 设置链接 + 重试」；不伪造理解结果；不显示未发生的「识别完成」。

---

## 8. 三端响应式与无障碍（S6，AC-DEL-07 + M5 面）

### 8.1 三端检查矩阵

| 表面 | 手机 320–430px | 平板 768–1024px | 桌面 ≥1280px |
|---|---|---|---|
| S1 班级/分享面板 | 卡片满宽；标题+主按钮同排或换行（`flex-wrap`），按钮 `min-h-11`（44px）；URL 文本 `break-all`；外部分享两链接换行；次要按钮 44px 高 | 同桌面宽度受限（内容列 `max-w-[760px]`） | 卡片内单行标题 + 右侧主按钮 |
| S1 `/app/class/:id` | 标题 28px；卡片满宽；两个按钮纵向 `w-full`（`flex-col-reverse gap-2`） | 按钮并排 `auto` 宽 | 同平板，内容 `max-w-[720px]` |
| S2 Plan & billing | 卡片满宽；`dl` 可换行（`grid-cols-[auto_minmax(0,1fr)]`，长值 `break-words`）；按钮 44px 满宽换行 | 卡片 `max-w-[720px]` 内 | 同平板 |
| S3 分享页 | `px-4`；标题 28px 换行；话题/课时单列；块内容（表格/代码）在自身容器内横向滚动（官方块样式），页面本身无横向滚动；`/join` notice 换行 | `px-6`；内容 `max-w-[760px]` 居中 | 同平板；阅读列 `max-w-[760px]` |
| S3 拒绝态 | 卡片满宽，按钮 `lg` 满宽 | 居中 `max-w-[460px]` | 同平板 |
| S4 能力设置块 | 行两列（文 + 开关）；状态行/提示换行；开关热区 ≥44px（`min-h-11` 行高） | 同桌面 | 与设置页其他区块同列 |
| S4 Audio/Speaking/Dialogue 块 | notice 文案换行；按钮 `min-h-11 min-w-11`（44px）；对话气泡 `max-w-[85%]`，输入行不溢出（输入框 `min-w-0 flex-1`） | 同桌面 | 阅读列内 |
| S5 Illustration/块降级 | alt 文本正常阅读字号；notice 换行；无横向滚动 | 同左 | 图 `max-w-[480px]` 居中 |
| S5 PhotoImport | 按钮 `lg` 满宽（44px）；内联 alert 换行；链接下一行 | 同桌面 | 弹层内 |

验收视口：320、390、430、768、1024、1280、1440。每视口验证：无横向滚动（`document.documentElement.scrollWidth <= innerWidth`）、主操作不被遮挡、手机可点目标 ≥44×44px（项目口径）。

### 8.2 键盘与焦点

| 表面 | Tab 顺序 | 初始焦点 | 错误 / 弹层焦点 | 返回焦点 |
|---|---|---|---|---|
| S1 分享面板（未建链） | `Create share link` → 外链 | 进入页面不抢焦点 | 建链失败 toast 播报；`role="alert"` 只读 | — |
| S1 分享面板（已建链） | `Copy link` → Telegram → WhatsApp → `New link…` → `Turn off sharing…` | 同上 | 确认弹层：焦点陷阱（`UiModal:26-46`），初始焦点在安全按钮（`autofocus`）；Esc/遮罩不关闭（`persistent`）；关闭后 `.focus()` 回触发按钮 | 触发按钮 |
| S1 `/app/class/:id` | `Back to Today` → `Open courses` | 不抢焦点 | — | — |
| S2 Plan & billing | `View usage` → `Spending limits` → `AI keys and models` | 不抢焦点 | — | — |
| S3 分享页 | 只读块内可交互元素（若 `readonly` 仍留给链接/热点） → 页脚链接 | 页面标题（读屏按标题导航） | 失败块内 `Retry` 可达 | 重试后留在原位置 |
| S4 能力设置 | 每行开关按 DOM 顺序（不可用的 disabled 跳过 Tab）；链接在末尾 | 不抢焦点 | 加载失败 `Retry` | 失败重试后回原开关 |
| S4 Audio / Speaking / Dialogue | 可用按钮按 DOM 顺序；未配置态无可聚焦控件（仅链接） | 不抢焦点 | 运行期错误 `Try again` 可达 | 重试后回原按钮 |
| S5 PhotoImport | `Choose a photo or PDF` →（成功时）`Look at what it found`；alert 内链接 | 弹层打开：按钮 `autofocus` 可选 | 弹层内 `role="alert"`；Esc/遮罩关闭后焦点回 `+` 触发器（`UiModal` 不自动归还，需记录触发器） | 触发器 |

- 不对新控件使用 `outline-none` 而不提供 `focus-visible`；全局 `:focus-visible`（`main.css:579-583`）保留。`UiSwitch` 自带 `focus-visible:ring-2 ring-brand`（`Switch.vue:24`）。
- 分享页虽是 `layout: false`，仍保留「跳到正文」的语义顺序（header → main → footer），不使用 `tabindex>0`。
- 弹层打开时背景不可滚动（`UiModal:48-57` 已设 `body.overflow`）；关闭后必须把焦点还给触发元素（记录 `document.activeElement`）。

### 8.3 对比度审计（WCAG 2.x 相对亮度公式，verified 已计算，取自 `main.css` 令牌）

| 组合 | Light | Dark | 判定 | 用于 |
|---|---|---|---|---|
| `--text` / `--surface` | 16.84:1 | 14.44:1 | AA/AAA | 标题、正文 |
| `--text-body` / `--surface` | 12.42:1 | 11.57:1 | AA/AAA | 长文（alt_text 正文） |
| `--text-soft` / `--surface` | 6.75:1 | 7.34:1 | AA | 次要正文 |
| `--text-muted` / `--surface` | 5.46:1 | 5.48:1 | AA | 说明、状态、元信息 |
| `--text-muted` / `--surface-mute` | 5.18:1 | 5.17:1 | AA | `CapabilityNotice` 正文、能力块行 |
| `--text` / `--surface-mute` | 15.99:1 | 13.62:1 | AA/AAA | `CapabilityNotice` 标题 |
| `--text-muted` / `--surface-sunken` | 4.71:1 | 4.54:1 | AA | 图标块上的次要信息（若用） |
| `--text-soft` / `--surface-mute` | 6.41:1 | 6.92:1 | AA | notice 图标 |
| `--brand` / `--surface` | 5.74:1 | 8.11:1 | AA | 链接、焦点 |
| `--brand` / `--surface-mute` | 5.45:1 | 7.65:1 | AA | notice 内设置链接 |
| `--brand` / `--brand-soft` | 4.82:1 | 7.56:1 | AA | 品牌浅底链接 |
| `--danger-text` / `--danger-soft` | 5.32:1 | 7.69:1 | AA | 错误 alert |
| `--danger-text` / `--surface` | 6.41:1 | 7.83:1 | AA | 失败文本（Transcript 停止行） |
| `--danger` / `--surface` | 4.91:1 | 6.09:1 | AA | 危险文字/图标 |
| `--warn-text` / `--warn-soft` | 6.07:1 | 9.94:1 | AA | 警示块 |
| `--warn-text` / `--surface` | 6.78:1 | 10.86:1 | AA | 块内 warning 行（官方现有 `text-warn` 为 `--warn`？见注） |
| `--success-text` / `--surface` | 5.21:1 | 9.80:1 | AA | 成功文字（若用） |
| `--success-text` / `--success-soft` | **4.44:1** | 9.36:1 | **Light 低于 4.5** | 不用于必要状态文字（沿用 M1/M4 规则） |
| `--text-faint` / `--surface` | **3.22:1** | **3.76:1** | 低于 4.5 | 仅装饰；M5 新表面与 §8.5 修复点不用 |

> 注：官方 `SpeakingBlock.vue:221-231`、`DialogueBlock.vue:281-291`、`AudioBlock.vue:179-189` 的 warning 行类是 `text-warn`（`--warn`，非 `--warn-text`）；M5 覆盖组件时把这些**块内错误/提示行**统一改为 `text-warn-text`（`--warn-text` / `--surface` = 6.78 / 10.86，AA；`--warn` 数值未作正文对比度验证，按令牌语义不作为小字正文色）。新 `CapabilityNotice` 用 `text-text-muted`，无此问题。

**硬规则：**
1. 新表面说明、状态、元信息一律 `text-text-muted` 或更深，不用 `text-text-faint`。
2. 状态不只靠颜色：`UiStatusLine`（点 + 文字）、开关 `aria-checked`、进度条有文字与 `aria-valuenow`、错误有图标 + 文案。
3. 危险/警示块用 `--danger-*` / `--warn-*` 文字色（均 ≥4.5:1），不用亮色 `--danger-bright` 作正文。

### 8.4 语义、ARIA 与错误关联

- **能力设置块**：`section` + `h2`（`capabilities.title`）；每行 `li` + `UiSwitch :labelledby` 指向行标题 `id`；状态行 `UiStatusLine` 自带 `role="status"`（不把整块包进 `aria-live`）；保存中 `aria-busy` + `disabled`。
- **`CapabilityNotice`**：静态文本，无 `role`；标题 `strong` 纳入连续读文本；链接为真实 `NuxtLink`；图标 `aria-hidden`。
- **分享面板确认弹层**：`UiModal persistent` 提供 `role="dialog" aria-modal="true" aria-labelledby` 与焦点陷阱；危险按钮 `variant="danger"`，安全按钮 `primary` + `autofocus`；关闭归还焦点；`aria-busy` 进行中。
- **分享页**：`main` 语义 + 唯一 `h1`；话题 `h2`、话题名 `h3`、课时标题 `h4`；`title` 随课程名更新；拒绝态 `h1`；错误 `role="alert"`；加载 `role="status"` + `sr-only` 文本；`Badge` 只读标记为文字。
- **Audio/Speaking/Dialogue**：未配置 notice 不含 `role="alert"`；运行期错误用 `role="alert"`（或官方 `text-warn` 行 + `aria-live="polite"`）；`progressbar`（`role="progressbar"`、`aria-valuemin/max/now`、`aria-label`）用于转写进度；录音按钮 `aria-pressed` 或文字切换（`Stop`）明确；`UiBtn` `loading` 自带 `aria-busy`。
- **Illustration**：`alt` 用 `payload.alt_text`（`IllustrationBlock.vue:278-282` 已有）；未配置 notice 不抢读屏；降级说明 `role` 无（静态），owner 专用 `Try again` 为 button。
- **PhotoImport**：`input[type=file]` 有可访问名；进度 `role="status"`；结果 `role="status"`；拒绝/失败 `role="alert"` 关联原因与设置链接；错误与字段用文本描述（不靠颜色）。
- **目标尺寸与 reflow**：手机 44×44 最小触达；320px / 400% 缩放不丢内容、不横向滚动（WCAG 1.4.10 / 1.4.12）；焦点不被固定元素遮挡（2.4.11）。
- **动效**：沿用 150–300ms；进度条宽度过渡 `motion-reduce:transition-none`；动效不承载唯一信息。`prefers-reduced-motion` 下录音脉冲点、shimmer 均应静止（官方已有 `motion-reduce:animate-none`，覆盖时保留）。

### 8.5 需在覆盖文件中修复的既有 a11y 缺口（M5 触及面）

| 文件（导出） | 现有 | 改为 | 理由 |
|---|---|---|---|
| `blocks/IllustrationBlock.vue:380` | 说明行 `text-text-faint`（3.22:1） | `text-text-muted`（5.46:1） | M5 未配置原因/setting 链接是必要信息 |
| `blocks/AnnotatedMediaBlock.vue:128-132` | `No image was found…` `text-text-faint italic` | `text-text-muted` | 必要降级说明 |
| `blocks/VideoBlock.vue:59` | `No video was found…` `text-text-faint italic` | `text-text-muted` | 同上 |
| `blocks/ResourceBlock.vue:68` | `No further reading…` `text-text-faint italic` | `text-text-muted` | 同上 |
| `blocks/SpeakingBlock.vue:221-231`、`DialogueBlock.vue:281-291`、`AudioBlock.vue:179-189` | `text-warn`（`--warn`）小字 | `text-warn-text` | 小字正文用已审计的 `--warn-text`（6.78 / 10.86） |
| `blocks/SpeakingBlock.vue:129-150`、`DialogueBlock.vue:248-279` | `size="sm"` 32px 方形/按钮 | `<640px` 热区 ≥44px（`min-h-11 min-w-11`） | 手机目标尺寸（AC-DEL-07） |

（以上均通过 `overlay/` 同名覆盖的最小 diff 完成；不改 `exported/`。若某文件因其他原因不值得覆盖，至少覆盖 `IllustrationBlock` 与三个空态文本。）

---

## 9. 新 i18n 键（`overlay/i18n/locales/<code>/selfhosted.json` → `selfhosted.m5.*`）

英文权威文本如下；其余 6 种语言同文件先回退英文（`fallbackLocale: 'en'`，不显示 key 名），翻译后续补齐。**复用官方键**（7 语言已有）不新增：`common.{close,retry,cancel,loading,save,saved}`、`settings.tabs.*`、`settings.signOut`、`shell.{sendGroup,invite,shareText,classStudy,classHint,linkCopied,linkCopiedBody,linkFailed,checkConnection}`（若复用）、`today.class.*`、`recording.{aloud,tr,pill,err,file}.*`、`course.*`、`integrations.*`。

### 9.1 S1 班级 / 分享面板 / 兜底页

| key | English（权威） |
|---|---|
| `selfhosted.m5.class.title` | "Share this course as a read-only page" |
| `selfhosted.m5.class.hint` | "Anyone with the link can read this course, its files and dates. This instance has one account, so they can't join, edit or add notes." |
| `selfhosted.m5.class.createLink` | "Create share link" |
| `selfhosted.m5.class.sharedTitle` | "Read-only link is on" |
| `selfhosted.m5.class.sharedSub` | "Anyone with the link can read this course. They can't edit it or join." |
| `selfhosted.m5.class.linkLabel` | "Share link" |
| `selfhosted.m5.class.copyLink` | "Copy link" |
| `selfhosted.m5.class.copied` | "Link copied: {url}" |
| `selfhosted.m5.class.copiedBody` | "Anyone with the link can read this course. They can't edit it or join." |
| `selfhosted.m5.class.copyDenied` | "Copying isn't allowed here. Select the link and copy it." |
| `selfhosted.m5.class.linkFailed` | "Couldn't make the share link" |
| `selfhosted.m5.class.checkConnection` | "Check the connection and try again." |
| `selfhosted.m5.class.loadFailed` | "Sharing for this course didn't load." |
| `selfhosted.m5.class.loadFailedBody` | "The link is still there if one was made." |
| `selfhosted.m5.class.shareText` | "{title} · read-only course page on BiliMind: the same path, files and dates." |
| `selfhosted.m5.class.newLink` | "New link…" |
| `selfhosted.m5.class.newLinkTitle` | "Make a new link?" |
| `selfhosted.m5.class.newLinkBody` | "The old link stops working at once. Anyone using it will see that it is no longer available." |
| `selfhosted.m5.class.newLinkKeep` | "Keep this link" |
| `selfhosted.m5.class.newLinkConfirm` | "Make a new link" |
| `selfhosted.m5.class.newLinkMade` | "New link made. The old link stopped working." |
| `selfhosted.m5.class.newLinkFailed` | "Couldn't make a new link. The old link still works." |
| `selfhosted.m5.class.turnOff` | "Turn off sharing…" |
| `selfhosted.m5.class.turnOffTitle` | "Turn off sharing?" |
| `selfhosted.m5.class.turnOffBody` | "The link stops working at once. The course stays in your library, and nothing in it is changed." |
| `selfhosted.m5.class.turnOffKeep` | "Keep sharing" |
| `selfhosted.m5.class.turnOffConfirm` | "Turn off sharing" |
| `selfhosted.m5.class.turnedOff` | "Sharing is off. The link no longer works." |
| `selfhosted.m5.class.turnOffFailed` | "Couldn't turn off sharing. The link still works." |
| `selfhosted.m5.class.pageTitle` | "Your class" |
| `selfhosted.m5.class.pageCardTitle` | "Classes are hosted" |
| `selfhosted.m5.class.pageBody` | "Classes and classmates are part of BiliMind's hosted services. This self-hosted instance has one account, so there are no classes, teachers or classmates here." |
| `selfhosted.m5.class.backToday` | "Back to Today" |
| `selfhosted.m5.class.backCourses` | "Open courses" |

### 9.2 S2 Plan & billing

| key | English（权威） |
|---|---|
| `selfhosted.m5.plan.spendLabel` | "AI spend" |
| `selfhosted.m5.plan.spendValue` | "Today {today} · this week {week}" |
| `selfhosted.m5.plan.limitsLabel` | "Limits" |
| `selfhosted.m5.plan.limitsValue` | "Daily {day} · per request {run}" |
| `selfhosted.m5.plan.ordersLabel` | "Orders and invoices" |
| `selfhosted.m5.plan.ordersValue` | "None — this instance makes no charges." |
| `selfhosted.m5.plan.upgradesTitle` | "Upgrades and credit packs" |
| `selfhosted.m5.plan.upgradesBody` | "Upgrades, subscriptions and credit packs belong to BiliMind's hosted service. They don't apply to this self-hosted instance, and nothing is billed here." |
| `selfhosted.m5.plan.keysBtn` | "AI keys and models" |

### 9.3 S3 分享页

| key | English（权威） |
|---|---|
| `selfhosted.m5.share.badge` | "Read-only" |
| `selfhosted.m5.share.by` | "Shared by {name}" |
| `selfhosted.m5.share.readOnlyNote` | "Read-only page. Nothing here can be edited." |
| `selfhosted.m5.share.joinNotice` | "This instance has one account, so you can't join a class. You can read the course below." |
| `selfhosted.m5.share.topicsTitle` | "Topics" |
| `selfhosted.m5.share.datesTitle` | "Dates" |
| `selfhosted.m5.share.materialsTitle` | "Files" |
| `selfhosted.m5.share.emptyCourse` | "This course has no lessons yet." |
| `selfhosted.m5.share.noDates` | "No dates are shared." |
| `selfhosted.m5.share.noMaterials` | "No files are shared." |
| `selfhosted.m5.share.untitled` | "Untitled course" |
| `selfhosted.m5.share.loading` | "Loading the shared course…" |
| `selfhosted.m5.share.unavailableTitle` | "This link isn't available" |
| `selfhosted.m5.share.unavailableBody` | "The link may have been turned off or replaced. Ask the person who shared it for a new link." |
| `selfhosted.m5.share.rateLimited` | "Too many tries. Wait a moment and try again." |
| `selfhosted.m5.share.failedTitle` | "The shared course didn't load" |
| `selfhosted.m5.share.failedBody` | "Check your connection and try again." |
| `selfhosted.m5.share.goHome` | "Go to BiliMind" |
| `selfhosted.m5.share.backToApp` | "Open BiliMind" |
| `selfhosted.m5.share.ownerOpen` | "Open this course in BiliMind" |

### 9.4 S4 / S5 能力设置与提示

| key | English（权威） |
|---|---|
| `selfhosted.m5.capabilities.title` | "AI capabilities" |
| `selfhosted.m5.capabilities.intro` | "BiliMind uses your own model service. These extra abilities work only when that service provides them." |
| `selfhosted.m5.capabilities.footnote` | "These abilities come only from the model service you configure. BiliMind doesn't call other speech, image or download services on its own." |
| `selfhosted.m5.capabilities.vision.name` | "Read images" |
| `selfhosted.m5.capabilities.vision.what` | "Ask about a photo, read a timetable, and understand pictures in your material." |
| `selfhosted.m5.capabilities.tts.name` | "Read aloud" |
| `selfhosted.m5.capabilities.tts.what` | "Narrate lessons and speaking-practice phrases with a voice." |
| `selfhosted.m5.capabilities.stt.name` | "Speech to text" |
| `selfhosted.m5.capabilities.stt.what` | "Write down recordings and spoken answers as text." |
| `selfhosted.m5.capabilities.image.name` | "Draw illustrations" |
| `selfhosted.m5.capabilities.image.what` | "Draw the pictures lessons ask for and keep them with the lesson." |
| `selfhosted.m5.capabilities.status.vision.on` | "On — your model service reads images." |
| `selfhosted.m5.capabilities.status.vision.off` | "Off — images aren't sent to your model." |
| `selfhosted.m5.capabilities.status.tts.on` | "On — lessons and phrases can be read aloud." |
| `selfhosted.m5.capabilities.status.tts.off` | "Off — nothing is read aloud." |
| `selfhosted.m5.capabilities.status.stt.on` | "On — recordings and spoken answers are written down." |
| `selfhosted.m5.capabilities.status.stt.off` | "Off — recordings aren't written down." |
| `selfhosted.m5.capabilities.status.image.on` | "On — lessons can draw their pictures." |
| `selfhosted.m5.capabilities.status.image.off` | "Off — illustrations stay as text." |
| `selfhosted.m5.capabilities.status.vision.missing` | "Not configured — your model service can't read images." |
| `selfhosted.m5.capabilities.status.tts.missing` | "Not configured — no text-to-speech service is set up here." |
| `selfhosted.m5.capabilities.status.stt.missing` | "Not configured — no speech-to-text service is set up here." |
| `selfhosted.m5.capabilities.status.image.missing` | "Not configured — no image-generation service is set up here." |
| `selfhosted.m5.capabilities.hint.vision` | "Chat still works with text. Photos and images stay as files." |
| `selfhosted.m5.capabilities.hint.tts` | "Lessons show their script instead of audio." |
| `selfhosted.m5.capabilities.hint.stt` | "Recordings are still saved and can be played." |
| `selfhosted.m5.capabilities.hint.image` | "Illustrated blocks show their written description instead." |
| `selfhosted.m5.capabilities.loadFailed` | "Your AI service abilities didn't load." |
| `selfhosted.m5.capabilities.saveFailed` | "That change didn't save. Try again." |
| `selfhosted.m5.capabilities.notice.tts.title` | "Read-aloud isn't set up here" |
| `selfhosted.m5.capabilities.notice.tts.body` | "This instance has no text-to-speech service. The text is below." |
| `selfhosted.m5.capabilities.notice.stt.title` | "Speech-to-text isn't set up here" |
| `selfhosted.m5.capabilities.notice.stt.body` | "This instance has no speech-to-text service. You can still type." |
| `selfhosted.m5.capabilities.notice.image.title` | "No picture drawn" |
| `selfhosted.m5.capabilities.notice.image.body` | "This instance has no image-generation service. The written description is the lesson content." |
| `selfhosted.m5.capabilities.notice.vision.title` | "Reading images isn't set up here" |
| `selfhosted.m5.capabilities.notice.vision.body` | "Your model service can't read images. Switch to a model that reads images in Settings → API keys." |

### 9.5 S4 / S5 语音、转写、插图、视觉运行文案

| key | English（权威） |
|---|---|
| `selfhosted.m5.voice.settingsLink` | "Voice and speech settings" |
| `selfhosted.m5.voice.speakingMissingBody` | "Listening and speaking practice need text-to-speech and speech-to-text. This instance doesn't have them set up yet. You can read the phrases and their translations below." |
| `selfhosted.m5.voice.dialogueTitle` | "Voice turns are off" |
| `selfhosted.m5.voice.dialogueBody` | "This instance has no speech-to-text or text-to-speech service. You can still type your replies and read the tutor's answers." |
| `selfhosted.m5.voice.playFailed` | "The narration couldn't be played. Try again." |
| `selfhosted.m5.voice.sttFailed` | "That recording couldn't be written down. Try again, or type instead." |
| `selfhosted.m5.voice.dialogueFailed` | "The tutor is unavailable right now. Try again in a moment." |
| `selfhosted.m5.voice.transcriptMissingTitle` | "Transcripts aren't set up here" |
| `selfhosted.m5.voice.transcriptMissingBody` | "This instance has no speech-to-text service, so recordings aren't written down. Recordings are saved and can be played." |
| `selfhosted.m5.voice.aloudMissingTitle` | "Say it out loud isn't set up here" |
| `selfhosted.m5.voice.aloudMissingBody` | "This instance has no speech-to-text service. Type your answer instead." |
| `selfhosted.m5.voice.transcribeProgress` | "Writing the transcript… {done} of {total} min" |
| `selfhosted.m5.voice.transcribeWorking` | "Writing the transcript…" |
| `selfhosted.m5.voice.transcribeAria` | "Transcript progress" |
| `selfhosted.m5.illustration.settingsLink` | "Image settings" |
| `selfhosted.m5.illustration.fallbackText` | "This illustration isn't available. The lesson text around it explains the idea." |
| `selfhosted.m5.vision.photoRowTitle` | "Exam timetable photo or PDF" |
| `selfhosted.m5.vision.photoRowHint` | "A photo or PDF of your timetable; you check it first" |
| `selfhosted.m5.vision.connectTitle` | "Exam timetable photo or PDF" |
| `selfhosted.m5.vision.connectElsewhere` | "Timetables and courses are added from Settings → Integrations. Moodle and forwarded email are hosted services and aren't available on this instance." |
| `selfhosted.m5.vision.openIntegrations` | "Open Integrations" |
| `selfhosted.m5.vision.chooseFile` | "Choose a photo or PDF" |
| `selfhosted.m5.vision.reading` | "Reading…" |
| `selfhosted.m5.vision.found` | "Found {n} thing to check. \| Found {n} things to check." |
| `selfhosted.m5.vision.nothingNew` | "Nothing new in that file." |
| `selfhosted.m5.vision.viewFound` | "Look at what it found" |
| `selfhosted.m5.vision.readFailed` | "That file couldn't be read. Try again." |
| `selfhosted.m5.vision.notVision` | "Reading a photo needs a vision model" |
| `selfhosted.m5.vision.notVisionBody` | "Your current model only reads text. Switch to a model that reads images in Settings → API keys." |
| `selfhosted.m5.vision.openSettings` | "Open AI settings" |

---

## 10. 实施清单（@palette 在 DEV-125 使用）

| # | 路径（相对 `apps/companion/`） | 动作 | 说明 |
|---|---|---|---|
| 1 | `overlay/app/companion/capabilities.ts` | 新建 | `useCapabilities()`：`GET/PATCH /companion/capabilities`、共享状态、失败回退 `unknown`（§2.3） |
| 2 | `overlay/app/components/companion/selfhosted/CapabilityNotice.vue` | 新建 | 统一未配置说明组件（§2.2） |
| 3 | `overlay/app/components/companion/settings/Capabilities.vue` | 新建 | 设置 → API keys 底部能力块；`data-capability` 行；开关/状态/提示（§6.1） |
| 4 | `overlay/app/pages/app/settings.vue` | 修改（既有 overlay） | `keys` 分支 `<AccountApiKeys />` 后加 `<CompanionSettingsCapabilities v-if="!desktop" />`；不改 9 tab 顺序与标签 |
| 5 | `overlay/app/components/companion/settings/PlanBilling.vue` | 修改（M4 overlay） | 补充 AI spend/Limits/Orders、升级与 credits 说明、`AI keys and models` 链接（§4.2） |
| 6 | `overlay/app/components/companion/class/Panel.vue` | 同名覆盖（最小 diff） | 单用户分享面板：文案、加载失败重试、New link/关闭弹层、无成员/tally（§3.2–3.3） |
| 7 | `overlay/app/companion/course-menu.ts` | 修改（既有 overlay） | `invite()` toast 文案改 `selfhosted.m5.class.copied*`；分享文本改 `shareText`；其余不变 |
| 8 | `overlay/app/pages/app/class/[id].vue` | 新建 | 班级兜底页（§3.4） |
| 9 | `overlay/app/components/companion/selfhosted/ShareCoursePage.vue` | 新建 | 公开只读课程页组件（§5.2–5.3）；`BlockRenderer readonly` |
| 10 | `overlay/app/pages/shared/[code].vue` | 新建 | `layout: false`，公开只读页 |
| 11 | `overlay/app/pages/join/[code].vue` | 新建 | `layout: false`，同组件 + `joinNotice` |
| 12 | `overlay/app/components/blocks/AudioBlock.vue` | 同名覆盖 | 能力门控：未配置 notice + 脚本；运行期错误 + `Try again`（§6.2） |
| 13 | `overlay/app/components/blocks/SpeakingBlock.vue` | 同名覆盖 | 每按钮按能力门控；notice；权限/失败态；手机 44px（§6.3） |
| 14 | `overlay/app/components/blocks/DialogueBlock.vue` | 同名覆盖 | 文本对话可用；TTS/STT 门控；失败重发；手机 44px（§6.4） |
| 15 | `overlay/app/composables/useSpeech.ts` | 同名覆盖（最小 diff） | 移除 `:223-226` 硬编码 abort；`browserSupported=false` 保留（web 走 MediaRecorder + `/speech/transcribe`）；错误带 `capability:'stt'` 信息（§6.3） |
| 16 | `overlay/app/components/companion/recording/Transcript.vue` | 同名覆盖 | web：未配置 notice；已配置：进度/停止/续写/失败重试；桌面原逻辑保留（§6.5b） |
| 17 | `overlay/app/components/companion/recording/ExplainAloud.vue` | 同名覆盖 | web：未配置 notice；已配置：录音/转写/失败重试；桌面原逻辑保留（§6.5c） |
| 18 | `overlay/app/components/blocks/IllustrationBlock.vue` | 同名覆盖 | capability 门控（不发请求）；未配置 notice；说明行 `text-text-muted`；运行期 reason 保留（§7.1） |
| 19 | `overlay/app/components/blocks/AnnotatedMediaBlock.vue`、`VideoBlock.vue`、`ResourceBlock.vue` | 同名覆盖（最小 diff） | 空态/降级文本 `text-text-faint` → `text-text-muted`（§8.5） |
| 20 | `overlay/app/components/companion/create/PhotoImport.vue` | 同名覆盖 | 照片或 PDF；内联状态/拒绝/重试；视觉门控（§7.3b） |
| 21 | `overlay/app/components/companion/create/ConnectModal.vue` | 修改（既有 overlay） | 标题与自托管文案；链接 Integrations（§7.3b） |
| 22 | `overlay/app/components/companion/ai/AttachMenu.vue` | 修改（既有 overlay） | `SCHOOL` 行标题/提示改 `selfhosted.m5.vision.photoRow*` |
| 23 | `overlay/i18n/locales/{en,ru,uz,es,pt,fr,tr}/selfhosted.json` | 修改 | 追加 `m5.*`（§9）；`en` 权威 |
| 24 | 新增 M5 e2e（建议，另 PR 或同 PR） | 新建 | 走查 §11.2 的 AC 路径（配合 @filter DEV-120/121） |

**禁止事项：**
- 不改 `exported/` 任意文件；不新增设计令牌；不写裸 hex。
- 不新增设置 tab、不改 Integrations 20 条目录（M4 断言）；能力行不用 `data-integration`。
- 不把未配置能力画成假按钮/假音频/假图片/假转写/假进度百分比；不伪造成功态。
- 不在分享页显示成员头像/人数/加入按钮/编辑入口；不向公开接口返回非分享内容。
- 不改变桌面端行为（`isDesktopApp()` 门控；桌面设置 4 节、桌面本地 Whisper 路径保留）。
- 不让 `New link…` / `Turn off sharing…` 在无对应服务端能力时出现死控件。
- 不在 UI 日志/文案/错误里回显密钥、token 或完整分享 code（分享链接本身除外，它由用户主动复制）。

---

## 11. 测试影响与验收对照

### 11.1 既有测试影响（verified：逐条读断言）

| 测试 | 断言 | 对实现的要求 |
|---|---|---|
| `apps/web/test/e2e-m4-settings.mjs:380` | 设置页 9 个 tab 精确顺序（Usage / Spending / Preferences / Integrations / Account / Plan & billing / API keys / Team / Local logs） | 不新增/改名 tab；能力块放在 `keys` 内 |
| `apps/web/test/e2e-m4-settings.mjs:490-494` | `[data-integration]` 行数 = 20，7 组标题齐全 | 能力行用 `data-capability`，不得用 `data-integration` |
| `apps/web/test/e2e-m4-settings.mjs:431-436` | API keys 摘要/in-use/DeepSeek/wxyz 文本 | 能力块追加在其下，不覆盖上述文本；不改变滚动/高度断言（若有） |
| `apps/web/test/e2e-m4-settings.mjs:389-391` | Usage 无 `Upgrade to Pro`、`Credits`、`Top up`、`per month` | 能力块/Plan 补充不引入这些字样 |
| `apps/companion/test/e2e.mjs:203-207`（桌面，CI ubuntu） | `/app/settings` 有 `AI key`、`Preferences`，无 `Plan & billing` | 桌面设置保持 M4 4 节；能力块 `v-if="!desktop"` |
| `apps/companion/test/e2e.mjs:225` | `This computer has no system keychain` | 不改 `KeyStorage.vue` |
| `apps/companion/test/e2e.mjs:221-224` | `#cred-provider`、`Secret key`、`Save key`、`In use`、`wxyz` | 不改 `AccountApiKeys` 既有选择器/文案 |
| `apps/web/test/e2e-m1.mjs:134-154,202-208` | Local logs / Preferences About | 不触碰 |
| `apps/web/test/e2e-m2-nonchat-ai.mjs:606-613` | Spending `daily limit`、API keys 文本 | 不触碰 |
| `apps/web/test/e2e-m3b.mjs:1266-1279` | Preferences 时区/日期/提醒开关 | 不触碰 |
| 既有单元测试（`apps/companion/test` / `apps/web/test`） | 无直接断言 `class/Panel`、`IllustrationBlock`、`AudioBlock`、`SpeakingBlock`、`DialogueBlock`、`Transcript`、`PhotoImport`（grep verified 仅 `lessons/wire.ts` 与 `proof/routes.ts` 命中相关词） | 覆盖文件不破坏导出测试；新增测试见 §11.2 |

### 11.2 验收对照（供 @palette 自查 / @filter DEV-120、DEV-121 复核）

| AC | 本基线落点 | 证据方式 |
|---|---|---|
| AC-SU-09 单用户班级/小组/教师端/机构/Team 入口与页面真实态 | §3.1–§3.4、§4.2（Team 沿用 M4） | 走查课程首页面板未建链/已建链/失败；`/app/class/1` 不 404；Today/Calendar 课表空态；Settings Team；无伪造成员/进度/邀请成功 |
| AC-SU-10 套餐/额度/订阅/付款/credits 单用户 | §4.1–§4.3 | `?section=plan` 无 Upgrade/Buy/Checkout/价格；显示真实用量/上限/无订单；升级说明存在；`?section=usage` 真实账本不回归 |
| AC-SU-11 / AC-HOST-06 公开/只读/分享页 | §3.2、§5 | 建链 → 新窗口打开 `/shared/<code>`（无登录）→ 内容与课程一致、只读；撤销/改新链后旧链拒绝态；猜 code/404 拒绝；`/join/<code>` 不显示加入按钮 |
| AC-AI-12 插图真实/未配置 | §7.1 | Q3 未配置：无假图、无占位图、无请求；alt 文本 + 原因 + 设置链接；配置后（fake provider）ready/generating/失败重试 |
| AC-AI-14 朗读/口语/对话 | §6.2–§6.4 | Q3：Audio/Speaking 显示未配置 notice（无假播放/假录音）；Dialogue 文本对话真实可用且无假语音；`Try again` 仅运行期错误；手机 44px |
| AC-AI-15 录音转写/口头讲解 | §6.5 | 录音保存可播（不依赖 STT）；Transcript/ExplainAloud 未配置 notice；配置 STT 后（fake）进度/停止/续写/失败重试/结果保存可搜 |
| AC-AI-16 图片理解/导入 | §7.3 | 视觉可用（fake provider 返回读图结果）：聊天图片附件真实回答；PhotoImport 可选照片/PDF，成功/拒绝/失败态；文本模型拒绝文案 + `Switch AI model` 链接 |
| AC-CRT-13 8 类块 | §7.2 | 生成/渲染每类：exam 可用；audio/speaking/dialogue/illustration 按 §6–§7 状态；annotated_media/video/resource 失败/空态可读；无空块死块 |
| AC-UI-07 控件审计 | §1.2 第 5 条、§3–§7 | 所有 M5 入口有真实结果或明确状态说明；无假按钮/占位页/模拟成功 |
| AC-DEL-07 手机完整流程 | §8.1–§8.2 | 320/390/430/768/1024/1280/1440 走查；无横向滚动；M5 控件 ≥44px；键盘/焦点可用 |
| AC-DATA-05 耗时操作进度/失败/重试 | §6.5、§7.1、§7.3 | 转写/插图（配置后）：进度、失败原因、重试；未配置不伪造进度 |
| AC-UI-08 深链接 | §3.4、§5.1 | `/shared/<code>`、`/join/<code>`、`/app/class/:id` 刷新/直达不 404；分享页未登录可访问 |

---

## 12. 界面所需数据/状态字段与并行契约问题（DEV-123 / DEV-124）

> 本节只列界面需要什么与需要 @valve 确认什么；**不阻塞等待答案**。实现时以 @valve 在 DEV-123 / DEV-124 评论贴出的契约为准，在 composable/组件边界做映射。契约疑问在 §12.2，报告里转交。

### 12.1 界面所需字段清单（assumed）

| 接口（假定） | 界面使用方 | 所需字段 / 行为 |
|---|---|---|
| `GET /api/companion/capabilities` | `useCapabilities`、设置能力块、各能力门控组件 | `{ provider, model?, capabilities: { text, vision, tts, stt, image: { configured, enabled, reason? } } }`；需 Bearer；401 走通用处理 |
| `PATCH /api/companion/capabilities` | 设置能力块开关 | 接受 `{ vision?, tts?, stt?, image?: boolean }`；返回更新后的同形状；拒绝开启 `configured:false` 的能力（422 + message）；失败不改变状态 |
| `POST /api/companion/subjects/:id/share` | 课程首页面板、课程菜单 | 返回 `CourseShareView`（`shares.ts:67-86`），单用户：`role:'owner'`、`members_count:1`、`members:[本人]`、`feed:[]`、`class:null`、`friends:false`、`limit:null`、`url` = 实例 `/shared/<code>` 绝对地址；重复调用返回既有链接（不新建） |
| `GET /api/companion/shares/:id` | 面板已建链加载 | 同上 `CourseShareView`；不存在/已撤销 404（面板显示 loading 失败/重试）；不可返回他人数据 |
| `POST /api/companion/shares/:id/code` | 面板 `New link…` | 旋转 code：旧 code 立即失效；返回新 `CourseShareView`（`url` 更新）；失败保持旧链有效 |
| `DELETE /api/companion/shares/:id`（或等价撤销端点） | 面板 `Turn off sharing…`（**条件**：仅当契约提供时显示） | 撤销后旧 code 立即失效；已导入/课程数据不变；返回 204/200；404 处理同 |
| `GET /api/public/shares/:code` | `/shared/[code]`、`/join/[code]` | **无 Bearer**；`{ card: ShareCard, course: { id,title,code?,color,icon?,topics[{id,title,summary?,lessons[{id,title,summary?,blocks?}]}],deadlines[{id,title,kind,due_at}],materials[{id,title,kind,bytes?}] }, access:{read_only:true}, viewer?:{is_owner:boolean} }`；未知/撤销/过期 → 404 或 410（同一 body）；限速 → 429；不泄露未分享内容；`/api/public/*` 需加入 web host 的未鉴权路由白名单（现仅 `/health`、`/auth/login`、calendar feed 与单用户拒绝路由，`apps/web/src/app.ts:89-101,357-390`） |
| 公开媒体（可选） | 分享页里若展示已分享的图片/附件 | 若提供：token 化 `GET /api/public/shares/:code/files/:id`（只读、限速、只限该分享内文件）；不提供则分享页只显示文件清单，不渲染受鉴权媒体 |
| 分享页错误形状 | `/shared` 失败态 | `{ message }` 或 `{ error, message }`；UI 优先 `message`；404/410 → 拒绝态；429 → 限速态；5xx/网络 → 可重试失败态 |
| `POST /api/audio/tts`、`GET /api/audio/voices` | `AudioBlock`、`SpeakingBlock`、`DialogueBlock` | 官方形状（`useAudio.ts:11-31,120-130`）；未配置返回 §2.3 结构化错误（`capability:'tts'`、`retryable:false`、`switch`） |
| `POST /api/speech/transcribe` | `SpeakingBlock`、`DialogueBlock`、`Transcript`、`ExplainAloud` | 请求 multipart `audio` + `language?` → `{ text }`（`useSpeech.ts:261-265`）；长录音转写：若沿用同一端点，需能返回进度或由前端不确定进度（§12.2 Q4）；未配置 → `capability:'stt'` 错误 |
| `POST /api/speech/coach`、`/api/speech/dialogue` | `SpeakingBlock`、`DialogueBlock` | `{ tip }` / `{ reply, correction?, goal_met }`（`useSpeech.ts:346-352`、`DialogueBlock.vue:23-27`）；走文本模型即可 |
| `POST /api/blocks/:id/illustration` | `IllustrationBlock` | 官方 `IllustrationTriggerResponse`（`types/api.ts:1739-1760`）；未配置：不调用（前端门控）；若调用：`state:'unavailable'`、`reason` 为 `not_configured` 或 `disabled`、`message`、`allowance:null` |
| 已有 `POST /api/speech/transcribe` 之外的转写任务（可选） | `Transcript` 进度 | 若 DEV-123 建持久任务：`{ id, state:'running' \| 'done' \| 'failed', done_s, total_s, error? }`；前端映射见 §6.5b |
| `GET /api/companion/deadlines/:id/class` | `DeadlineClass` | 保持 `{ possible:false, members:0, shown:false, preparing:null, readiness_median:null, hardest:[], sharing:false, invite:{title:'',text:'',url:''} }`（`overlay/shell/src/api/handler.ts:651-657` 现状，verified） |
| `GET /api/companion/usage` | `PlanBilling`（补充行）、Usage（M4） | 既有 + `caps.day_usd`/`caps.run_usd`（`overlay/shell/src/api/usage.ts` 已返回）；失败时 UI 隐藏对应行 |
| `POST /api/companion/ingest/file`（或照片导入实际端点） | `PhotoImport` | 继续接受 PDF；视觉可用时接受 `image/png`、`image/jpeg`、`image/webp` 并按 DEV-123 契约识别；未配置视觉/文本模型 → 422 + 明确 `message`（与 `NO_PHOTOS` 不同：不写死 DeepSeek/OpenRouter，改为「当前模型/服务不支持读图」） |

### 12.2 契约疑问（写入报告，交给 @valve / @trigger 路由）

| # | 问题 | 本基线默认假设（不阻塞） |
|---|---|---|
| Q1 | `GET/PATCH /companion/capabilities` 是否存在、路径与字段名？是否有用户开关（PATCH），或能力仅由服务端检测为只读？`vision` 当前是否 `configured:true, enabled:true`？关闭 `vision` 后的行为是否就是「图片按文本拒绝」？ | 路径 `/companion/capabilities`；字段 `{ configured, enabled, reason? }`；有 PATCH；`vision` on、其余 off。若无 PATCH，设置块退化为只读状态（无开关） |
| Q2 | 分享撤销端点是否存在（`DELETE /companion/shares/:id` 或等价）？`POST /companion/shares/:id/code` 是否即「旧链立即失效」？分享是否有过期时间/上限、`/public/shares/:code` 的 404 vs 410 与限速语义？ | 撤销端点存在（否则隐藏 `Turn off sharing…`）；`code` 旋转使旧 code 立即失效；未知/过期统一 404；429 限速 |
| Q3 | `/public/shares/:code` 的响应形状：`card + course` 是否可行？`blocks` 是否随分享返回（只读渲染）？受鉴权媒体（图片/附件）在分享页如何提供（token 化公开文件路由或仅清单）？`viewer.is_owner` 是否可给？ | 形状见 §5.1；`blocks` 可选，缺省降级为标题/摘要；**不提供**公开媒体路由时只显示文件清单；`viewer` 可选 |
| Q4 | 转写（`/speech/transcribe`）是一次性返回 `{text}` 还是长任务可报进度？若一次性，长录音（如 1 小时）的「进度」是否只能用不确定文案 `Writing the transcript…`（不显示假百分比）？ | 一次性 `{text}` + 按钮 loading/不确定进度文案；若 DEV-123 提供任务/进度字段，按 §6.5b 映射 |
| Q5 | 转写结果是否可编辑（AC-AI-15「结果可编辑」）？保存在 `item.meta.transcript`（行数组）后，编辑是否走现有 `PATCH /companion/items/:id` 写 `meta.transcript` + `preview`，还是新增端点？ | 沿用 `items` 行更新 `meta.transcript`（前端编辑入口在录音笔记中）；若不可行，验收以「可重开/可搜索/可重新转写」记，编辑入口列为后继 |
| Q6 | 分享页的数据来源：`/public/shares/:code` 是否直接读课程当前行（`subjects`/`topics`/`nodes`/`blocks`/`deadlines`/`items`）？课程后续编辑是否自动反映在分享页？ | 是，实时读当前数据；分享是只读视图不是快照 |
| Q7 | 能力未配置的错误形状：返回 `category:'unsupported_capability'`、`capability`（`tts` / `stt` / `image` / `vision`）、`retryable:false`、`switch:{...}` 还是别的 `code`？`MediaCapability` 类型目前只含 `image`、`audio`、`video`（`contracts.ts:28`）；`tts`/`stt` 是新值还是用 `audio`？ | 前端在 `!configured` 时预检不发请求；运行期错误按 `errorInfoOf` 兼容两者，`capability` 新值由前端 `Record<string,string>` 映射，不改类型断言 |
| Q8 | `POST /audio/tts`、`/audio/voices`、`/speech/*`、`/blocks/:id/illustration` 是否都挂在 `/api` 下并由 `useApi` 的 Bearer 机制鉴权（不是带 token query 的音频 URL）？返回的 `url` 能否被 `<audio src>` 直接播放（需免 Bearer，如签名/cookie 路由）？ | 需可被 `<audio>` 直接播放（官方 `useAudio.ts:162` 直接赋 `audio.src = clip.url`）；若需 token，服务端返回可访问 URL 或 cookie 兼容路由 |
| Q9 | 插图未配置时的 `reason` 取值：是否已有 `disabled`（`IllustrationBlock.vue:124`）可复用，还是新增 `not_configured`？`allowance` 字段自托管下是否恒 null？ | 复用 `disabled`；`allowance:null`（无官方额度/预算概念；自设上限走 `Spending`） |
| Q10 | 课程 logo（DEV-124 范围 3）的 `POST /companion/subjects/:id/logo` 与 `GET /companion-logos/:name` 是否进入 M5 服务端？`LookFields.vue:54-80` 已调用 | 以 DEV-124 契约为准；UI 沿用导出组件，不新增入口 |
| Q11 | 分享页是否属于 `overlay/shared/pages.ts` 白名单（sitemap/页脚）？单用户实例不应进搜索引擎；`PUBLIC_PAGES` 是否只用于守卫（`auth.global.ts:30`）而非 sitemap 输出 | `PUBLIC_PAGES` 只用于守卫；`/shared/*`、`/join/*` 已由前缀规则放行，无需新增；页面 `noindex` |

---

## 13. 开放项与假设（标注）

| 项 | 状态 | 影响 / 获取方式 |
|---|---|---|
| 官方 classes / 教师端 / 机构 / `/shared` / `/join` 页面组件不在 `exported/` | **verified** | §1.4；兜底页与只读分享页由本基线定义（D4/D7）；若 Operator 提供实站截图可按图微调布局（不改信息架构） |
| 官方 hosted 分享页与班级面板的实站样式 | unknown | 需 Operator 账号走查或截图；当前以 `shares.ts` 类型 + 官方视觉语言为基准 |
| 能力接口路径/形状/是否有 PATCH | **assumed** | §12.2 Q1；以 DEV-123 评论契约为准，组件边界映射 |
| 分享 API 形状、撤销端点、公开媒体路由 | **assumed** | §12.2 Q2–Q3、Q6；以 DEV-124 评论契约为准 |
| 转写进度协议与可编辑性 | **assumed** | §12.2 Q4–Q5；按 §6.5 两种形态兼容（有进度显示进度条，无进度用不确定文案，不造假百分比） |
| 音频 URL 的播放鉴权方式 | **assumed** | §12.2 Q8；`<audio src>` 需可直接播放；若服务端只能返回带 Bearer 的受保护 URL，需改为带 `?token=` 的短期签名或 cookie 兼容路由（服务端决定） |
| `OutOfAi.vue` 的 Pro/credits 文案 | verified 当前不可达 | 自托管服务端不产生 402 `ai_limit_reached`；若未来新增，按 M4 `Usage.vue` 方式覆盖（§4.1） |
| `DropBar.vue` 的 `/account?section=plan` 死链 | verified 当前不可达 | `/materials/quota` 路由不存在 → `metered=false` → 不渲染该块；若未来启用配额，同 PR 修 `to="/app/settings?section=plan"` 并改「move to a plan」文案（§4.1） |
| `SearchPalette` 的 `/materials?material=` 跳转（M4 §16 遗留） | open（遗留） | `companion-home.global.ts:24` 把 `/materials` 重定向到 `/app/notes`（丢弃 `material` query）；M5 不改 SearchPalette，记入 parity 收口 |
| `overlay/app/pages/app/connect.vue:17` 的 "part of bilimind.com" 文案 | open（遗留） | 路由已被重定向到 `?section=integrations`，不可达；可顺手删除该文件或改文案（不阻塞） |
| `Today` 的学校连接提示（`today/Classes.vue:41-49`） | verified 不适用 | 仅当 `connections` 有 `moodle`/`teams` 时出现；自托管 M4 只有 `ics`/`googlecalendar`/`classroom`，不会触发 |
| 非 `en` 的 `selfhosted.m5.*` 翻译 | open | 先英文回退（`fallbackLocale: 'en'`），翻译后续补齐 |
| 外部免费服务（Edge TTS / 本地 Whisper 下载 / jsdelivr） | 不在 M5 设计范围 | ADR-001 决策 2 + Q3：不默认启用；如 Operator 后续同意，需单独同意弹层（复用 `sandbox` 模式）与 PR |
| 分享页是否需要公开媒体下载（图片/附件） | **assumed** | 默认只显示清单；若 @filter 要求「内容正确」包含可看图，则由 DEV-124 提供 token 化公开文件路由（§12.2 Q3） |
| M5 新组件是否进 Doop/Storybook 系统面 | open（后续） | `CapabilityNotice`、`ShareCoursePage`、`Capabilities` 为可复用层，待 M5 UI 合入后按系统流程登记（不阻塞本基线） |
