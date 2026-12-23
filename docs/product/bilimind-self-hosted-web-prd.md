# PRD: BiliMind 自托管 Web（官方托管 Web UI 完整还原）

- **Status:** Draft（待 Operator 确认单用户口径与验收基准）
- **Owner:** @wire
- **Date:** 2026-12-23
- **Issue:** DEV-35 · 父 issue DEV-33 · 并行架构与差距矩阵 DEV-34
- **切片对齐:** DEV-37 · RFC-0001 Q6（`docs/rfcs/0001-self-hosted-web-architecture.md`，PR #3；2026-12-23，见 §8.1）
- **验收标准（配套文档）:** [`bilimind-self-hosted-web-acceptance-criteria.md`](./bilimind-self-hosted-web-acceptance-criteria.md)

> 本文档定义 **what / why / done**。架构、存储、部署形态由 DEV-34（@void）给出选项与推荐，由 Operator 决定；本文只写产品结果与验收口径。

---

## 1. Problem

Operator 是 BiliMind 的单人使用者，需要一个**由自己部署、数据由自己控制、AI 走自己配置的模型服务**的 BiliMind Web 版，在电脑、平板和手机浏览器上获得与 bilimind.com 官方托管 Web UI 一致的界面、流程和学习结果。现状有三处缺口，任何一处不补，产品就不成立：

1. 官方托管 Web 版依赖 BiliMind 官方账号、套餐、额度与官方服务；Operator 的数据与 AI 调用不在自己控制下。
2. 官方开源仓库 `bilimind/desktop` 是本地桌面应用，README 明确列出托管版独有能力不在仓库内（[`README.md`](../../README.md) `Not here`）；直接启动它得不到 Web 版，也得不到那些能力。
3. 没有一份可逐条验收的规格时，团队最容易交付的是"看起来像官方 Web"的相似品、只搬 UI 的壳子，或带假按钮/占位页的半成品——三者都违反 DEV-33 的交付要求。

**成功的样子：** Operator 在自己的浏览器里完成完整的单用户学习闭环，数据与设置长期不丢，AI 全部真实可用，断掉 bilimind.com 后核心学习不受影响，且全站不存在假按钮、占位页或未说明的能力缺失。

---

## 2. Evidence

单人自用项目，不做用户调研；证据来自 Operator 的书面需求与仓库/官方站点事实。**"已验证"与"假设"分开写，不互相冒充。**

| # | 证据 | 标签 | 来源 |
|---|---|---|---|
| E1 | Operator 下达完整需求：11 个功能域、全部 AI 能力、官方特殊能力、数据完整性、交付要求；单用户边界；对照基准为交接当日 bilimind.com 官方托管 Web UI | verified | DEV-33 正文（`01a2a1c9-00b1-70b5-8ee7-2a4702e1c712`） |
| E2 | 上游 README 列出的托管版独有能力：跨设备同步、移动端、classes、Moodle、timetable links、朗读与口语练习、全站搜索、备份、零配置 AI | verified | [`README.md`](../../README.md) L30–34；@trigger 派单评论（2026-12-23）确认 |
| E3 | `apps/companion/exported/` 是从 hosted app 单向导出的 SPA 与 shell；`overlay/` 是桌面差异层，同名文件覆盖 `exported/` | verified | [`apps/companion/README.md`](../../apps/companion/README.md) L25–27 |
| E4 | 官方托管实现参考在仓库内可读：21 个页面路由（`exported/app/pages/`）；官方设置标签为 Usage / Preferences / Integrations / Account / Plan & billing / API keys / Team；集成目录含 Moodle、Google Classroom、Timetable link、Google Calendar/Drive/Docs、Notion、Obsidian、Dropbox、YouTube、Khan Academy、Coursera、Quizlet、ChatGPT/Claude、OpenRouter、Telegram、WhatsApp、Gmail；组件含搜索面板、备份、日历订阅、MCP 助手、班级面板、转写、导出 bundle、多题型评测与白板 | verified | `apps/companion/exported/i18n/locales/en/settings.json` L5–12、`integrations.json`、`components/shell/SearchPalette.vue`、`components/companion/settings/{Backup,Calendar,Assistants,Usage,Preferences}.vue`、`components/companion/class/Panel.vue`、`companion/transcribe/index.ts`、`companion/export/bundle.ts`、`components/assessments/*`、`components/board/*` |
| E5 | 桌面构建不是官方 Web 基准：桌面 overlay 的 Settings 只有 3 个分区（AI key / Spending / Preferences），并注明 "No account, plan or team here" | verified | `apps/companion/overlay/app/pages/app/settings.vue` L2、L9–13 |
| E6 | 仓库 `exported/` 缺官方公开/账号页面：`exported/app/pages/` 只有 21 个 app 页面；`overlay/shared/pages.ts` 为空并在注释中说明托管站的公开页面清单被桌面端清空；鉴权中间件仍引用 `/login`、`/register`、`/forgot-password`、`/reset-password`、`/start`、`/sandbox` 等公开路由 | verified | `apps/companion/overlay/shared/pages.ts` L1–2；`apps/companion/exported/app/middleware/auth.global.ts` L29–41 |
| E7 | bilimind.com 在交接日（2026-12-23）公开可访问；公开页面描述 27 种课时格式、12 个课程组成、检查/间隔复习、Moodle/Google/Notion 等集成、classes、跨设备同步、导出 Word/PDF/Markdown、定价 Free 2 GB + 100 credits、Pro $8/月或 $80/年；官方设置 i18n 写 "Upgrade to Pro · $15/month"，与公开定价页不一致 | verified（公开页面抓取） | `https://bilimind.com`、`/features`、`/how-it-works`、`/pricing`（2026-12-23 抓取）；`settings.json` L21 |
| E8 | 登录后官方 Web UI 的逐屏行为无法在无 Operator 账号时核对；仓库 `exported/` 是官方导出代码，但不是全部页面（见 E6） | assumed / unknown | 见 §7 未知项处理 |
| E9 | 仓库已有引擎资产可作真实能力底座：19+ 块类型目录与 27 种官方格式组件、题型评测组件、FSRS、导出器、TTS 适配、离线 course player、i18n 7 语言（en/es/fr/pt/ru/tr/uz） | verified | `packages/core/src/blocks.ts`、`packages/core/src/fsrs.ts`、`packages/engine/src/tts-edge.ts`、`packages/player/`、`apps/companion/exported/i18n/locales/` |

**推论（inferred，非事实）：** `exported/` 的路由与组件覆盖了托管 Web UI 的登录后主体；完整官方页面集合还需把公开页面、鉴权页面与托管站独有页面（班级/学校/定价/分享等）补齐到基准。

---

## 3. Users

- **服务对象（唯一）：** Operator（`hualuo9700`），单人自托管用户。使用桌面、平板、手机浏览器；自行配置 AI 模型服务（DeepSeek / OpenRouter / 兼容端点）；数据、备份与升级均由本人控制。
- **明确不服务：** 多用户团队、同学/班级成员、教师与机构管理员、付费订阅者、公开注册用户、原生 iOS/Android App 用户。
- **边界内仍需存在：** 官方 UI 中面向上述人群的页面、入口与设置必须保留；在单人状态下只要求**真实、不伪装**，不要求产生真实多人效果或真实付款（见 §6 与验收标准 AC-SU）。

---

## 4. Success metric + guardrail

单人自用产品，不使用增长指标；成功指标回答"能否交付一个长期可用、真实完整的成品"。

| 类型 | 指标 | 当前基线 | 目标 | 采集/验证方式 |
|---|---|---|---|---|
| Success S1 | 切片验收通过率：当前切片的全部 P0 验收标准通过 | 0%（未构建，assumed） | 100%；全部切片完成后 100% AC 有通过证据或明确 unknown | AC 文档逐条勾选 + @filter 验证报告 + 切片 PR 检查清单 |
| Success S2 | 个人真实使用连续天数：Operator 在自托管实例上完成真实学习闭环（建课→课时→检查→笔记/白板→计划→复习），不回落托管版、不丢数据 | 0 天（当前仅托管版/桌面版） | 首批切片 7 天连续使用；完整交付 30 天连续使用 | Operator 使用记录 + 本地验收日志（AC-MET） |
| Success S3 | AI 独立性：所有官方 AI 入口在 Operator 配置的模型服务下真实可用 | 0%（`exported/` 默认调用官方 API；桌面仅自有 key，能力不全） | 100% 入口可用；官方账号/额度依赖为 0 | 入口清单逐项调用 + 网络抓包（仅允许出站到自配 provider） |
| Guardrail G1 | 数据完整性：刷新/重登/重启/升级/备份恢复矩阵下丢失记录数 | 未知（无自托管实例） | 0；恢复后与备份时一致 | 往返测试矩阵（AC-DATA）+ 备份恢复演练 |
| Guardrail G2 | 隐私与出站：对 bilimind.com 官方业务 API 的请求数、遥测/分析脚本数 | 不适用（当前依赖官方） | 0 个官方业务请求；0 个非必要遥测；每次出站可解释 | 浏览器/服务端抓包审计（AC-SU-07/08） |
| Guardrail G3 | 诚实度：占位页、假按钮、模拟成功、"暂不支持"的范围内控件数 | 未知 | 0；不可用外部服务只呈现真实原因状态 | 全站控件扫描 + 人工走查（AC-UI-07） |
| Guardrail G4 | 官方 UI 非回归：对 `exported/` 官方页面/文案/路由/交互的未授权改动数 | 不适用 | 0；任何偏差有记录与证据 | 路由/文案 diff + 截图对照（AC-UI-01/02） |
| Guardrail G5 | AI 成本：单次任务与每日 AI 花费相对 Operator 设定上限的超支次数 | 桌面默认 $1/课程、$2/天（代码默认值，verified） | 0 次静默超支；达到上限阻断并提示 | 本地费用账本（AC-SET-04） |

**Instrumentation plan:** 自托管实例内置**仅本地**的验收与用量日志（AI 请求计数/失败/费用、备份恢复结果、关键操作审计），可在设置中查看与导出，不上传任何外部服务；每个切片在 PR 与 issue 附带 AC 验证矩阵（通过/失败/unknown + 证据链接）。无独立埋点后端。

---

## 5. Non-goals

1. **不做真实多用户协作**：邀请他人加入班级、多人实时同编、跨用户冲突处理、教师给真实学生评分、组织/校区管理。
2. **不做真实交易**：不接支付渠道、不发起订阅/扣费/退款；不发放或消耗 BiliMind 官方 credits/额度。
3. **不依赖 BiliMind 官方业务服务**：不使用官方账号体系、官方托管 API、官方 AI 额度、"零配置 AI"；「零配置 AI」在自托管中的等价物是 Operator 自配模型服务（见 AC-HOST-11）。
4. **不做原生移动 App**：手机浏览器完整使用是要求；iOS/Android 原生应用不是。
5. **不交付 Electron 桌面安装包**：桌面端只作为资产来源；交付物是可部署的 Web 成品。
6. **不重新设计、不简化、不替换**：不换视觉语言，不用桌面 UI 顶替官方 Web UI，不为了好实现而删改官方页面/入口/流程。
7. **不宣称官方**：不把自托管版本包装成 BiliMind 官方产品或官方托管服务。
8. **不做非必要统计/追踪/遥测**。
9. **v2 candidates（官方 UI 没有、本版不做）**：超出官方 UI 的新功能、新主题、新集成、原生 App、团队权限模型；本版只还原官方，不扩产品面。

---

## 6. 单人自用边界（口径）

官方 UI 中所有页面、路由、入口保留；单人只影响**结果是否真实多用户/真实付款**，不影响界面存在与单用户状态的真实性。

| 官方面 | 保留要求 | 单人状态要求（验收口径） |
|---|---|---|
| 账号 / 登录 / 注册 / 找回 | 官方页面与入口存在；实例有唯一 Operator 账号与鉴权门 | 未授权不可访问任何受保护内容；注册入口不得创建第二个账号，需给出明确单用户说明；退出/会话过期行为真实 |
| 班级 / 小组 / 分享 / 邀请 | 课程班级面板、邀请、分享入口与页面存在 | 显示真实空状态（成员仅本人/无同学）；邀请/协作动作给出明确单用户说明或只作用于本人内容；**不得**伪造成员、假进度或假成功；本人内容的只读/分享/公开页形式真实可读 |
| 教师端 / 机构 / 学校 / Team | 入口、页面与设置项存在 | 真实空/单用户状态；不伪造统计与他人数据 |
| 套餐 / 额度 / 订阅 / 付款 / credits | 官方页面与入口存在 | 不发起扣费、不生成假订单或假订阅成功；显示真实自托管状态与真实 AI 用量/自设上限；购买/升级动作明确说明不适用于自托管实例（保留官方文案但不诱导、不欺骗） |
| 通知 / 提醒 / 第三方连接 | 官方设置项存在 | 使用 Operator 本人浏览器/账号；无法连接时显示真实失败与重试 |

**边界结论：** 一个入口"保留"不等于"假装能用"。每个入口必须满足：打开后有官方界面；能看到与当前单用户事实一致的状态；可执行动作有真实结果或明确的不可用原因。

---

## 7. 对照基准与未知项处理

**基准优先级：** ① 交接当日（2026-12-23）可访问的 bilimind.com 官方托管 Web UI；② 仓库 `apps/companion/exported/`（官方单向导出的 hosted SPA 与组件/i18n 代码）；③ `site/` 公开站点与 `README`。三者冲突时以 ① 公开可验证部分为准，登录后页面以 ② 为可读实现参考并标注待核对。

| 面 | 基准来源 | 2026-12-23 验证状态 | 处理方式 |
|---|---|---|---|
| 公开营销/内容/定价页（`/`、`/features`、`/how-it-works`、`/pricing`、`/schools` 等） | bilimind.com 实站 | 已验证可访问并抓取 | 逐条对照；页面纳入还原范围 |
| 鉴权页（`/login`、`/register`、`/start` 等） | 公开可访问 + 路由引用 | 路由引用 verified；页面代码不在 `exported/` | 需官方截图/走查或按公开页面还原；缺失处标 unknown |
| 登录后主应用（Today、Courses、Notes、Calendar、Tasks、Ask、Practice、Check、白板、设置、集成、班级、搜索、备份） | `exported/` 代码与文案 | 仓内实现 verified；实站登录后行为未验证（无 Operator 账号） | 用 `exported/` 作为实现基准；实站差异需要 Operator 走查确认；未确认项不得声称 parity |
| 托管独有 9 项（README "Not here"） | README + 官方实现代码/文案 + 公开页 | 存在性 verified；逐项深度行为部分 unknown | 每条写成可验收结果（AC-HOST）；外部依赖需 Operator 本人账号处标 unknown 获取方式 |
| 第三方集成（Moodle、Google 系、Notion、Quizlet、Telegram 等） | `integrations.json` 清单、导入模块、公开页 | 入口与意图 verified；实际对接/协议需真实账号 | 用 Operator 本人账号验证；账号不可得时验证错误/未授权状态与重试路径 |
| 定价/额度数值 | `/pricing` vs `settings.json` L21 | 发现不一致（$8/$80 vs $15/月） | 自托管不收费；记录差异，不据此创造扣费/额度逻辑 |
| 官方 AI 的模型/提示细节 | `exported/app/companion/ai/*`、`packages/engine` | 部分 verified（代码可读）；线上模型差异 unknown | 输出随模型可变；验收只查功能/入口/流程/结果类型/保存能力（DEV-33 §6） |

**未知项规则：**
- 无法验证的项在 AC 中记 `unknown`，写清"需要谁、怎样拿到"（Operator 账号只读走查 / 截图 / 录屏 / 官方文档）。
- 不臆造官方行为；实现时先按 `exported/` 代码 + i18n 文案落地，并在验收记录里标 `inferred`，待实站核对后更新。
- 没有证据的项不得计为"已还原"。

---

## 8. 范围与里程碑（按用户可见行为切片）

每片是**可独立验收、可独立部署验证**的用户可见增量；不按前后端分层切片。跨设备一致性、持久化、无官方依赖是所有切片的横切门槛，不单独留到最后。

| 里程碑 | 用户可见结果 | 覆盖范围 | 验收门槛 | 依赖/下一 owner |
|---|---|---|---|---|
| **M0 定义** | 可执行的规格与架构结论 | 本 PRD + AC 文档；DEV-34 差距矩阵与架构选项；RFC/ADR | Operator 确认本 PRD（含 §6 口径与 2 个开放问题）；架构单向门获 Operator 决定 | @void（DEV-34）→ Operator → @index（ADR/RFC） |
| **M1 自托管单用户基座（首批可交付切片）** | 在浏览器打开自己的 BiliMind 实例：唯一账号登录；官方导出的 Web UI 外壳与 Today 真实渲染；本地持久化；配置自配 AI 并完成一次真实 AI 调用；换设备访问同一数据；重启不丢；0 官方业务出站 | 官方 UI 壳与路由（含登录门）；单用户鉴权；持久化存储；HTTP API 替换 Electron 进程内 API；自配 AI provider 凭据（现有设置 `AI key` 节：OpenRouter / DeepSeek preset）；真实费用账本与上限（现有 `Spending` 节）；官方设置的基础项（沿用现有三节） | AC-UI 核心项、AC-SU-01..08/12/14、AC-DATA-01/02（基础对象）、AC-AI-01/02 最小路径、AC-SET-03/04（M1 收窄口径）、AC-AI-17/19 | @void 架构决定 + @index 记录；@valve 契约先行；@doop 设计基线（以官方 UI 为准）；@palette 实现；@filter 验收 |
| **M2 核心学习闭环** | 从对话/目标/资料建课→生成与编辑课时（官方 27 格式中不依赖外部语音/图像/研究服务的 19 类内容块）→局部改写/重生成/历史恢复→AI 对话（作用域、引用、附件、动作、测验、可视化、思维导图）→结果全部落库 | 域 2 课程、域 3 课程创建与课时生成、域 4 AI 对话、§6 对应 AI 能力 | 域 2/3/4 全部 P0 AC；AC-CRT-06（19 类）；AI 独立性 S3；耗时进度/失败重试 | 承接 M1；@valve 任务与流式接口契约；@filter 对生成-保存-重开全链路验证 |
| **M3 知识与练习** | 笔记/文档（富文本、自动保存、AI 补全与遗漏分析、导入导出）；白板完整单人工具与持久化/导出；练习、检查、考试、判分、闪卡与间隔复习、准备程度、代码题；计划、任务看板、日历、截止与考试 | 域 5 笔记与文档、域 6 白板、域 7 练习考试复习、域 8 计划任务日历 | 域 5/6/7/8 全部 P0 AC；白板重启恢复；检查时关闭笔记/助手的规则 | @doop/@palette 官方组件还原；@valve 持久化；@filter 针对检查/判分/持久化回归 |
| **M4 搜索、导入、集成、导出备份与设置** | 全站搜索与定位；文件/网页/文件夹 zip 建课与导入；AI 自定义 OpenAI 兼容 provider 与真实用量页（Usage）；Moodle、Google 系、Notion、Quizlet、Telegram 等全部集成（本人账号）与失败重试；全部导出格式与离线课程；完整备份/恢复；官方全部设置项（含 7 语言、主题、用量/费用/上限、数据删除） | 域 9 搜索导入第三方、域 10 导出备份恢复、域 11 设置与个人资料、§7 对应项、AC-CRT-04（文件夹 zip 建课） | 域 9/10/11 全部 P0 AC；AC-CRT-04；AC-SET-11/12；备份恢复往返；第三方失败态；0 遥测 | 外部账号由 Operator 提供；@valve 集成契约与安全（SSRF、密钥、令牌）；@filter 网络审计 |
| **M5 托管独有补齐与 parity 收口** | 其余 8 类官方内容块（audio/speaking/dialogue/illustration/annotated_media/video/resource/exam，见 AC-CRT-13）；朗读/口语/角色扮演；录音与转写/语音输入；图片生成/插图、SVG/3D 示意、图片理解；classes/教师端/套餐/Team 的单用户真实状态；本人内容的公开/只读/分享页；手机浏览器完整流程；全量对照审计与连续使用验证 | §7 全部托管独有能力、§6 AI 全矩阵、单用户边界全部面、交付要求 | 全 AC 通过或有据可查的 unknown（含 AC-CRT-13）；S2 soak（7 天首批 / 30 天完整）；交付文档与部署步骤 | @doop 补缺页设计；@palette/@valve 补齐；@filter 对照验收；@merge 发布与回滚路径；Operator 验收 |

**切片顺序理由：** M1 先验证最大风险假设——"官方导出的托管 SPA 能否在自托管 HTTP 后端上不改 UI 地真实运行并持久化"；M2 验证产品核心价值闭环；M3 补齐无 AI 也能用的学习主体；M4/M5 补齐外围与托管独有能力。任何一片未过门槛不进入下一片。

### 8.1 Q6 切片对齐裁定（DEV-37，2026-12-23）

RFC-0001 的「Phase 0–3 ↔ PRD M1–M5 对齐」与 Q6 发现三处差异。裁定原则：M1 保持 §9 最薄可测切片；不新增范围、不删减 DEV-33 范围，只调整 AC 的切片归属；架构 Phase 0/1 范围不变的项无需改架构文档。

| # | 差异 | 裁定 | 理由 |
|---|---|---|---|
| ① | `AC-SET-03` / `AC-SET-04`（M1）要求自配 provider 与真实用量/费用；架构把 custom provider 与真实 `/companion/usage` 列在 Phase 1（M1 门槛高于 Phase 0 交付） | **M1 收窄保留**：用现有设置三节验证——`AI key`（OpenRouter / DeepSeek preset 凭据）+ `Spending`（真实账本费用与可设上限，超限阻断调用）。自定义 OpenAI 兼容 provider/模型选择 → **AC-SET-11（M4）**；托管式 Usage 页（`/companion/usage` 真实数据）→ **AC-SET-12（M4）**。AC-AI-17/19 同步收窄到 M1 口径 | 未收窄前 M1 不可测：仓库 `credentials.ts:15` 仅 openrouter/deepseek、`handler.ts:40` 的 `baseUrl` 为测试专用、`handler.ts:340-343` 的 `/companion/usage` 恒返回 0。§9 只要求「配置自配模型 + 1 次真实 AI 调用」，preset 凭据 + 真实账本已满足；设置页重组、任意端点与托管 Usage 不检验 M1 风险假设，属 Phase 1 / M4 |
| ② | `AC-CRT-04`（M2）与决策 4 要求文件夹建课（浏览器 zip 上传）；架构把 folder zip 上传列在 Phase 1 | **AC-CRT-04 移到 M4**（与 AC-SRC-06 同片）；多份单文件资料建课仍属 M2（AC-CRT-03） | 文件夹建课走独立旧流水线（ingest→outline→write→build，桌面 `dialog + utilityProcess`），不检验 M2「生成→改写→保存」核心假设；避免把 Phase 1 拆散到 M2/M4 两片 |
| ③ | `AC-CRT-06`（M2）要求官方全部 27 类内容块；但 `blocks.ts:16` 禁用 5 类、`writer.ts:28` 排除 3 类语音块、`useSpeech.ts:224-226` 硬禁用口语，架构 Phase 2 才启用（依赖决策 2 / Q3） | **拆分**：`AC-CRT-06` 留 M2，仅覆盖不依赖外部语音/图像/研究服务的 **19 类**；其余 **8 类**（audio/speaking/dialogue/illustration/annotated_media/video/resource/exam）→ **AC-CRT-13（M5）**，按 Phase 2 启用；未配置服务时明确说明原因，不出空块/死块 | M2 必须验证课时生成，但 Operator 自配服务是否具备 TTS/STT/图像/视觉未确认（Q3 unknown）；把不可验证项移出 M2 门槛，M2 仍覆盖全部无外部依赖块 |

> 逐条 AC 改动见 [验收标准](./bilimind-self-hosted-web-acceptance-criteria.md) 的「切片口径裁定」；需架构/RFC 同步的 Phase 0/1 条目由 DEV-37 评论列出（本 PRD 不改架构文档与 RFC）。

---

## 9. Thinnest testable slice

**M1 是最薄可交付切片：** 一个可部署实例 + 唯一账号登录 + 官方导出的 UI 壳与 Today + 本地持久化（至少 1 类真实对象写入并跨刷新/重启保留）+ 在设置中配置自配模型并完成 1 次真实 AI 调用且结果保存 + 第二台设备看到同一数据 + 抓包证明 0 官方业务请求。其中「配置自配模型」的 M1 口径为现有设置三节中的 `AI key` preset 凭据（OpenRouter / DeepSeek）与 `Spending` 真实费用账本/上限；自定义 provider 与托管式 Usage 页属 M4，见 §8.1。

**它切掉了什么、为什么安全：**
- 切掉课程生成、笔记、白板、练习、计划、集成、备份、托管独有 9 项——这些都不检验"官方 UI 能否在自托管后端无损运行 + 数据归自己 + AI 归自己"这三个前提；前提不成立，后面全白做。
- 切掉多用户/付款效果——DEV-33 不要求。
- 不切质量：M1 必须是真实鉴权、真实持久化、真实 AI 调用、真实多设备访问；不做静态演示或假数据。

---

## 10. Open questions

| # | 问题 | 影响 | Owner | Resolve by |
|---|---|---|---|---|
| Q1 | 能否提供 Operator 的官方托管账号做只读走查/截图（或录屏）以核对登录后的官方 Web UI？若不能，登录后页面以 `exported/` 为基准且无法核对项标 unknown | 决定"官方一致"的可验证程度与缺失页面（E6）的还原依据 | Operator | M2 开始前（不阻塞 M1） |
| Q2 | 单用户口径确认：套餐/额度/付款/Team/班级入口保留界面与入口，不发起真实扣费或多人协作，按真实自托管状态展示并对多人动作给出明确单用户说明（§6）。是否接受？ | 决定 AC-SU-09/10 与相关设置/页面验收口径 | Operator | 本 PRD 评审时 |
| Q3 | 架构与部署单向门：存储、鉴权、对外暴露方式（HTTPS/域名/网络范围）、升级方式 | 阻塞 M1 实现 | @void → Operator | M1 开始前 |
| Q4 | 第三方集成验证所需的 Operator 本人账号（Google、Moodle、Notion、Telegram 等）与可用范围 | 阻塞 M4 集成实网验收 | Operator | M4 开始前 |
| Q5 | 备份/恢复的目标位置与保留策略（本地磁盘/NAS 等） | 影响备份验收与恢复演练 | Operator | M4 开始前 |

> 本轮只向 Operator 提出 Q1、Q2 两个关键问题（见 issue 评论）；Q3–Q5 为后续里程碑的前置项，不阻塞本 PRD 定稿。

---

## 11. Kill criteria

在开工前定好；触发即停、上报 Operator、不硬推。

| # | 触发条件 | 动作 |
|---|---|---|
| K1 | M1 证明官方 `exported/` UI 无法在自托管 HTTP 后端上以不改官方 UI 的方式运行，必须重写或重新设计界面才能继续 | 停止后续切片，@void 给出替代方案与代价交 Operator 决定；不得以"重写一个相似页面"绕过 DEV-33 |
| K2 | M2 结束时核心闭环（建课→课时→检查→复习）仍无法完全运行在 Operator 自配 AI + 本地数据上，或仍有任何官方业务依赖 | 停止外围切片，回到架构/契约层修正；不继续做 UI 表面 |
| K3 | 任一范围内 AC 只能靠伪造数据、假按钮、模拟成功或未经授权的付费外部服务才能"通过" | 该面按真实阻塞状态呈现并记录证据，不得标记通过；若托管独有 9 项中任一无法真实实现，暂停"完整还原"声明并与 Operator 重定范围 |
| K4 | 任何往返测试出现数据丢失、跨设备分裂/重复、备份恢复不一致 | 立即冻结新功能开发，作为 stop-ship 缺陷修复并回归；未修复不发布 |
| K5 | 连续使用验证（S2）期间发生数据丢失、不可用或 AI 超支超出 Operator 上限 | 该版本不算完成；修复或回滚到上一可用版本（回滚路径由 @merge 发布前声明） |
| K6 | 任何"为方便实现而删改官方页面/入口/流程"的提案 | 直接否决；确需偏差须 Operator 书面批准并记 ADR |

---

## 12. Definition of Ready

- [x] Problem 与证据经得起一轮追问（证据带来源，假设已标注）
- [x] 验收标准已写成可观察、可测试的条目（配套 AC 文档，覆盖 DEV-33 §5–§9）
- [x] 成功指标 + 守卫条件已定义，采集方式写明（§4）
- [x] 非目标非空，且含 v2 candidates（§5）
- [x] 设计依赖已识别：官方 UI 还原需 @doop 先给出设计基线（以 `exported/` 与官方实站证据为准）；缺失官方页面需先补基准再交给 @palette
- [x] 架构依赖已识别：M1 需 DEV-34（@void）结论 + Operator 单向门决策 + @index 记录
- [ ] Operator 确认 §6 单用户口径（Q2）与验收基准（Q1）— 待回
