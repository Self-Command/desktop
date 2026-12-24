# M2 验收报告 B — AI 对话与 AI 能力矩阵（DEV-46）

- **日期**：2026-12-23（初验与 DEV-49 R-1 补测）；**2026-12-24 终验更新**（#17/#18/#19/#21/#22/#24/#25 等入 main 后，对合并前 PR #22 head 复验）
- **验收人**：@filter（独立验收，未参与实现 PR）
- **验收范围**：`docs/product/bilimind-self-hosted-web-acceptance-criteria.md`（PR #4 已入 main，`00bc8b9`）中 M2 标签的 `AC-CHAT-01..12`（`AC-CHAT-04` 单列 P1）与 `AC-AI-01/02/03/07/10/11/13/18/20`，共 21 条 AC + 任务书横切项；DEV-49 补测 R-1（`AC-AI-01` 非对话 AI 入口）
- **终验对象**：main `a98e4c8` + PR #22 head `35974ee`（`agent/palette/dev-47-quiz-server`，已 merge main `a98e4c8`，3 个 add/add 冲突取 #22 版本）——D-1 服务端落库完成后的合并前候选
- **初验对象（历史）**：main `bfe8995`（产品代码与 `00bc8b9` 相同，仅文档 PR #5 更新）；初验结论与缺陷记录保留在 §2 备注与 §5

| 项 | 值 |
|---|---|
| main SHA（终验基线） | `a98e4c8`（含 #17/#18/#19/#20/#21/#23/#24/#25/#16 等合并） |
| 被验 head（终验候选） | PR #22 head `35974ee`（分支 `agent/palette/dev-47-quiz-server`；对 main 的 diff 仅 `quiz-marks.ts`、`ActionCard.vue`、`Quiz.vue`、`quiz-marks.test.ts` 4 文件 +673/−110） |
| 内容对齐（verified） | PR #22 的 4 个 quiz 文件与 2026-12-24 前一轮本地合并复验 `65dd592`（PR #22 `e1ada8e` + PR #21 `ddda472`，未推送）逐字节一致；`asker.ts` 的 `markQuiz` 与 `PUT /companion/ask/messages/:messageId/quiz` 在合并构建中生效 |
| 验证分支 | `agent/filter/dev-46-m2-chat-qa`（PR #15；终验报告、断言与证据提交于此） |
| 构建对象 | `apps/web/dist/main.cjs`（1.1.0，4786 KB）+ `pnpm --filter @bilimind/web spa` 生成的 SPA（`apiBase=/api`） |
| 环境 | Windows 11 Pro for Workstations 10.0.26200 · Node v24.22.2 · pnpm 10.18.1 · Chrome（playwright-core 1.64.1，headless） |
| 模型服务 | 仓库外本地 OpenAI 兼容 fake provider（`127.0.0.1`，不花钱、不出网）；host 进程经 preload 把 `api.deepseek.com` / `openrouter.ai` 重定向到 fake provider 并记录被请求的 host 名；`BILIMIND_LLM_TIMEOUT_MS=1500` 用于超时用例 |
| R-1 补测脚本（DEV-49 / DEV-52） | `apps/web/test/e2e-m2-nonchat-ai.mjs`（**23 项检查全 PASS**，含 D-4 修复后的文案断言；输出 `docs/qa/m2-b-evidence/e2e-m2-nonchat-ai-run.txt`；截图 18–27） |
| 未执行 | 真实 Operator provider key 实网调用与计费对账（U-1）；真实多模态 provider 图片理解（U-2）；幻灯片/录音时间点引用定位（U-3）——本轮环境无 Operator DeepSeek/OpenRouter key、线程内无 Operator 实测授权，保持 unknown，获取方式见 §7 |

## 结论

**本包 M2 门槛：达成（终验，2026-12-24）。**

- 21 条 AC：**通过 21 · 失败 0 · 部分 0 · unknown 0**（初验 `00bc8b9` 为通过 17 · 失败 2 · 部分 2；D-1..D-4 均已修复并在终验复跑）。
- **D-1 已关闭（P0，`AC-CHAT-08`）**：PR #17（`b03d324`）修 Vue 渲染崩溃；PR #21（`9c135ee`）提供 `PUT /companion/ask/messages/:messageId/quiz` 与 `messageWire` 的 `marks` / `score` / `answered_at`；PR #22 让 `Quiz.vue` 以服务端为准。终验：结束态评分文案、`Make cards of the one I missed`、`Again` 正常，无渲染崩溃与 console 错误；作答/得分落服务端，刷新、重开、`Again` 清空、全新设备（无 `localStorage`）与跨设备续答保持一致；保存失败回滚并 toast。
- **D-2 / D-3 已关闭**：PR #18（`19c3fb9`）把图片/音频作为 `image_url` / `input_audio` base64 多模态内容发送（不再 `COULD NOT BE READ`）；PR #18 + #19（`a98e4c8`）为不支持能力给出 `unsupported_capability` 错误类别、`Switch AI model` 入口与 `Try again`。
- **D-4 已关闭**：PR #25（`ca20c26`）将 Check 提示与置信按钮文案迁至 `selfhosted.check.*`；`e2e-m2-nonchat-ai.mjs` 断言提示 `In your own words` / `Work it out` 与 `Sure` / `Think so` / `Guessing`，无原始 i18n key（`raw=none`）。
- **终验结果（main `a98e4c8` + PR #22 `35974ee`，本分支复跑）**：
  - `node apps/web/test/e2e-m2-chat.mjs`（PR #15 head，122 项检查）→ **122 PASS / 0 FAIL / 0 SKIP**，连续 2 次；无 console error（`INFO` 0 行）。
  - `node apps/web/test/e2e-m2-nonchat-ai.mjs` → **23 PASS / 0 FAIL**（`INFO provider calls by kind: ask=5 map=1 gaps=1 check_write=1 check_grade=2`）。
  - `pnpm --filter @bilimind/companion test` **214/214**（7 files）· `pnpm --filter @bilimind/web test` **51/51**（4 files）· `node apps/web/test/smoke.mjs` **13/13** · `node apps/web/test/e2e-m1.mjs` **29/29**（含 #23 About 竞态修复）。
  - 无 `bilimind.com` 出站：host 仅请求 `api.deepseek.com`（被重定向到本地 fake provider）；浏览器外部请求 0；`no page errors across the chat flows`。
- **初验记录（历史，main `00bc8b9` / `bfe8995`）**：21 条 AC：通过 17 · 失败 2（`AC-CHAT-08` P0、`AC-CHAT-04` P1）· 部分 2（`AC-AI-18`、`AC-AI-20`）· unknown 0；`e2e-m2-chat.mjs` 95 PASS / 2 FAIL（均为 D-1）；`e2e-m2-nonchat-ai.mjs` 21/21 PASS（DEV-49，`AC-AI-01` 由部分更新为通过）；发现 D-1..D-4。缺陷复现与证据保留在 §5。

## 1. 验证环境与命令（终验：main `a98e4c8` + PR #22 `35974ee`）

```sh
pnpm install --frozen-lockfile
pnpm --filter @bilimind/web spa                  # nuxt generate, apiBase=/api
pnpm --filter @bilimind/web build                # dist/main.cjs 4786 KB
pnpm --filter @bilimind/web test                 # 51 passed / 4 files
pnpm --filter @bilimind/companion test           # 214 passed / 7 files
node apps/web/test/smoke.mjs                     # 13/13 PASS
node apps/web/test/e2e-m1.mjs                    # 29/29 PASS
node apps/web/test/e2e-m2-chat.mjs               # 122 PASS / 0 FAIL（含服务端落库与跨设备断言）
node apps/web/test/e2e-m2-nonchat-ai.mjs         # 23 PASS / 0 FAIL（含 D-4 文案断言）
```

初验基线（`00bc8b9`，历史对比）：web test 31/31 · smoke 13/13 · e2e-m1 29/29 · e2e-m2-chat 95 PASS / 2 FAIL · e2e-m2-nonchat-ai 21 PASS。

`e2e-m2-chat.mjs` 的驱动方式（与 `smoke.mjs` 同法）：启动真实 `apps/web/dist/main.cjs` + 构建 SPA；fake provider 负责按问题/系统提示返回流式回答、`actions` 块、课程草案、课时 JSON、SVG/3D 场景 JSON 与故障状态码；浏览器为真实 Chromium，桌面 1440×900、平板 768×1024、手机 390×844。脚本同时记录 host 进程尝试访问的全部 host 与浏览器的全部非本实例请求。

`e2e-m2-nonchat-ai.mjs`（DEV-49 / R-1）沿用同一驱动与假 provider，另在启动后用 `DELETE /companion/samples` 清空样例数据，再经 API 种子一门课程（`Databases`）、两个主题（`Joins and keys`、`Normalisation`）、一块白板、一节两天前的课（含 slides 与带 `transcript` 的录音，含 `0:47` 时间点）与一页课堂笔记；fake provider 按系统提示分别应答 `ask`、`gaps`、`map`、`check_write`、`check_grade` 五条模型的真实调用点，并用调用计数核对每个入口确实打到模型。

## 2. 21 条 AC 判定矩阵

图例：通过 / 失败 / 部分（有未满足子项）/ unknown。证据中的检查名均指 `apps/web/test/e2e-m2-chat.mjs` 的输出（完整输出见 `docs/qa/m2-b-evidence/e2e-m2-chat-run.txt`），截图位于 `docs/qa/m2-b-evidence/`。

| AC | 优先级 | 判定 | 证据 | 备注 |
|---|---|---|---|---|
| AC-CHAT-01 | P0 | 通过 | 检查：`AC-CHAT-01 rename persists after reload`、`history is grouped and lists the thread under Today`、`sidebar groups history into Today / This week / Earlier after restart`、`backdated threads land in the right groups`、`history and renames survive a host restart`、`a thread continues after relogin/restart`、`rename in place from the sidebar list works`；截图 02、14 | 新建→多轮→重命名→删除（Undo，见 O-1）→历史分组（Today/This week/Earlier，用 SQLite 回拨 3 天/20 天验证）→重启续聊；重启后同源（127.0.0.1 换端口）session 仍有效 |
| AC-CHAT-02 | P0 | 通过 | 检查：`scope=current course`（system 含 `THE COURSE IN FRONT OF THEM: Databases`，不含另一课程内容）、`scope=all material`（命中 Cooking 页面 `Salt the water before boiling.`）、`page context offers the "This page" scope chip`、`scope=current material (page)`、`scope switched to everything in the same dock`、`specified material`（上传文件进入 `WHAT THEY ATTACHED TO THIS CHAT`）、`scope=current lesson`（`WHAT IS OPEN ON THEIR SCREEN: Joins and keys (lesson)`）；截图 03、04 | 五种作用域全部实测：当前页面/当前课时（`here`）、当前课程（`course`）、指定资料（附件：文件与笔记/页面）、全部资料/整个学习空间（`everything`）；source chip 携带引用原文（`AC-CHAT-02/03 source chip carries the cited quote`） |
| AC-CHAT-03 | P0 | 通过 | 检查：`follow-up keeps the thread context`（provider 收到 `system,user,assistant,user` 且含上一轮回答）、`clicking a citation jumps to the source page`（`/app/courses/<id>?open=note:<itemId>`）、`quoted answer cites the exact source with a quote`；截图 03 | 引用点击定位到 page 级来源；幻灯片/录音时间点定位走同一 `cite` 路径（`material.ts` placeOf、`links.ts` lessonRoute），本轮未构造幻灯片/录音素材（U-3） |
| AC-CHAT-04 | P1 | 通过 | 检查：`specified material: uploaded file is read and sent to the model`、`attachment stays with the thread for later turns`、`note/page can be attached and ground the answer`、`image is accepted as an attachment and sent as MEDIA ATTACHED (not COULD NOT BE READ)`、`image is sent to the model as an image_url base64 content part`、`image flow shows no COULD NOT BE READ in the provider prompt or the chat UI`、`audio is accepted as an attachment and sent as input_audio base64 (not COULD NOT BE READ)`、`unsupported capability: the refused request still carried the image as image_url base64 and MEDIA ATTACHED prompt`；截图 05、12b | 文本/笔记/页面/链接附件参与回答；图片/音频以多模态内容块（`image_url` base64 / `input_audio` wav base64）发送给模型，不再出现 `COULD NOT BE READ`；模型不支持时显示 `Unsupported capability` 与 `Switch AI model`（见 AC-AI-20）。边界：真实多模态 provider 的理解能力仍为 U-2（fake provider 只验证载荷、UI 与管线）。（初验：失败，D-2） |
| AC-CHAT-05 | P0 | 通过 | 检查：`quoted passage reaches the model`（user prompt 含 `About this passage` 与原文）、`quoted answer cites the exact source with a quote`（citation `kind=item`、`id=<Joins>`、`quote` 为原句）；UI 引用入口见 `Composer.vue` quote chip 与 `Message.vue` | 通过 API 载荷 + 真实 host 管线验证；UI 选区引用入口为代码核对，用户路径与对话回复引用一致 |
| AC-CHAT-06 | P0 | 通过 | 检查：`create_page: Save note makes a real, reopenable page`、`saved note opens from the action card`、`create_cards`（3 张，due、归属 Databases）、`create_board`（白板 doc 有对象）、`create plan tasks`（2 条 own 计划任务）、`add_deadline`（`confirmed=true`、归属 Databases、到期 2026-12-25T01:00Z）、`write_lesson`（node 30 ready）、课程经 AC-CHAT-07 创建；截图 06、07 | 对话动作覆盖笔记/页面（同一 `create_page`，见 O-3）、闪卡、白板、任务、截止日期、课程、课时；每类均落库并可打开 |
| AC-CHAT-07 | P0 | 通过 | 检查：`course draft arrives as a card before anything is created`、`feedback sends the current draft and the requested change to the model`、`revised draft replaces the old one with the new topics`、`confirmed draft creates the real course with its topics`、`unconfirmed draft never polluted the course library`；截图 08 | 草案经 `propose_course` 生成，反馈触发 `revise:true` 并携带 `THE CURRENT DRAFT`/`THE CHANGE THEY ASKED FOR`；确认后创建 `Italian basics in 6 weeks` 及 5 个主题节点（含 `Final project`/`Ordering a full meal`） |
| AC-CHAT-08 | P0 | 通过 | 检查：`quiz card appears in the thread with its first question`、`marks and score are saved on the server`（`marks=["got","missed"]`、`score={got:1,total:2}`、`answered_at` ISO）、`quiz can be answered, marked and shows a score/feedback`（`buttons=Make cards of the one I missed|Again`）、`the thread keeps the quiz action after reload`、`the learner's answers and score survive a reload`、`a new device with no local data opens the quiz on the saved score`（`localStorage['bm:ai-quiz']` 为空）、`Again clears the saved marks on the server`、`after Again the quiz restarts at its first question`、`the original device opens the cleared quiz from the server`、`a failed save tells the learner and rolls back to the saved score`；截图 `09-chat-quiz.png`、`09b-chat-quiz-new-device.png`、`09c-chat-quiz-cross-device.png`、`09d-chat-quiz-save-failed.png` | 结束态无 `insertBefore` 崩溃、console 无 error（`INFO` 0 行）；评分文案 `1 of 2 · Half held. The rest is worth another look.` 与两枚按钮正常；作答/得分由服务端保存（`PUT /companion/ask/messages/:messageId/quiz`，`messageWire` 带回 `marks`/`score`/`answered_at`），刷新/重开/全新设备/跨设备一致；`Again` 清空服务端记录并回到第 1 题；保存失败回滚到已确认状态并 toast `Your answer wasn't saved`。（初验：失败，D-1；修复 PR #17 + #21 + #22） |
| AC-CHAT-09 | P0 | 通过 | 检查：`2D SVG drawing renders under the answer`、`drawing call disables provider thinking`、`drawing saves as a note and exposes Open`、`saved drawing reopens in the note`、`3D scene renders a canvas with labelled parts`、`3D drawing survives a reload`、`failed drawing explains itself and leaves no broken picture`、`mind map whiteboard document is stored` + `reopens`；截图 10、11、17 | 2D/3D 均渲染并可保存重开；模型返回不安全 SVG 时显示“That drawing didn't come out…”且不保留坏卡片；思维导图经 `create_board` 落为白板对象 |
| AC-CHAT-10 | P0 | 通过 | 检查：`a second device opens the same thread with its messages`、`thread has no horizontal overflow on 390px phone`、`the thread continues from the second device`、`deleting a chat offers the official Undo toast`、`after the Undo window the thread is deleted and not recoverable from the UI`（API 404）；跨设备测验：`a mark on the new device is saved on the server as a prefix`、`the original device resumes at the next question after a reload`、`finishing on the original device saves the full marks on the server`、`the new device reloads into the finished score saved from the other device`；截图 14、15、09b、09c | 删除为官方导出的 5 秒 Undo toast（非确认对话框，见 O-1）；窗口后服务端 404，UI 不可恢复；第二个设备（390px）与全新设备都能读到服务端保存的测验作答/得分，原设备刷新续答 |
| AC-CHAT-11 | P0 | 通过 | 检查：`no key`（不调用 provider，说明+设置链接）、`401 wrong key (retryable:false)`、`402 balance (retryable:false)`、`429 rate limit`、`5xx server error`、`400 content refusal`、`timeout / unreachable`、`empty answer`，每条均验证“类别标签 + 明确错误 + Try again + 问题保留 + 无假回答落库”；`auth/balance (retryable:false): SSE error carries the category and retryable flag`；`Try again re-asks the same question and stores the answer`；`a failed turn keeps the earlier answer and the sent question`；截图 12 | 7 类故障（401/402/429/5xx/400/超时/空回答）均有明确错误类别与可操作重试、问题保留；不返回固定/模拟回复；已有回答不丢 |
| AC-CHAT-12 | P0 | 通过 | 检查：`clicking a history row opens that chat`、`name sort orders chats A to Z`、`sort choice survives a reload`、`oldest sort puts the oldest thread first`、`newest sort restores Today first` | 历史条目点击打开；最新/最早/名称三种排序与持久化实测（localStorage `bm:chats-sort`） |
| AC-AI-01 | P0 | 通过 | 对话相关入口见 §3.0；R-1 非对话入口见 §3.1（`e2e-m2-nonchat-ai.mjs` **23 项全 PASS**；provider 调用 count：`ask=5 map=1 gaps=1 check_write=1 check_grade=2`）；截图 18–27 | 对话/助手/动作/草案/测验/绘图/课时入口由 DEV-46 实测；R-1 非对话入口（Today Ask / Plan my week / Ask for help、⌘K Ask Bili、白板 Map the topics、笔记 What did I miss? / 停靠栏询问、Check 出题与判分含 D-4 文案断言、Settings AI key / Spending）逐项真实调用自配模型并产出结果，未发现装饰或固定回复；AI-04/05/06 入口（粘贴/拍照解析、课时生成/改写）属 DEV-45 验收范围（边界见 §3.1） |
| AC-AI-02 | P0 | 通过 | 检查：`first answer streams and is stored on a new thread`、`provider called with stored key and stream`（`stream:true`，SSE `start/status/delta/done`）、`follow-up keeps the thread context`、`Try again re-asks the same question and stores the answer`；截图 02 | 流式输出、多轮上下文、失败重试实测 |
| AC-AI-03 | P0 | 通过 | 检查：`scope=current course`、`scope=all material`、`scope=current material (page)`、`answer shows a source chip and quote`、`source chip carries the cited quote`、`clicking a citation jumps to the source page` | 引用带来源、原文与可点击定位；资料未覆盖路径由 prompt 约束（`prompt.ts:31` “If the material does not say…” 与 `prompt.ts:162` “MATERIAL FOR THIS QUESTION: none was found…”），本轮未以真实模型做“无资料”回答走查 |
| AC-AI-07 | P0 | 通过 | 检查：`create_page`、`create_cards`、`quiz card`、`create plan tasks`、`write_lesson`（含测验块渲染）；截图 06、07、09 | 笔记/页面、闪卡、测验、计划任务、课时（含测验评估块）真实创建、可打开、可保存；评分标准/项目题/学习建议未以独立入口单独生成（属于课时生成 writer / planner 内的输出，随 DEV-45 课时生成 AC-CRT-06/07 验收），见 O-4 |
| AC-AI-10 | P0 | 通过 | 检查：`create_board: mind map becomes a whiteboard with stored objects`（`item_updates` 1 条）、`mind map whiteboard reopens`（canvas + 标题）；截图 17 | 思维导图真实写入白板对象并可重开；知识图谱/结构化学习内容以课程草案主题结构（AC-CHAT-07）与白板思维导图覆盖 |
| AC-AI-11 | P0 | 通过 | 检查：`2D SVG drawing renders`、`3D scene renders a canvas with labelled parts`、`drawing saves as a note and exposes Open`、`saved drawing reopens`、`3D drawing survives a reload`、`failed drawing explains itself`；截图 10、11 | 教学示意图/SVG/3D 场景渲染、保存、重开与失败原因实测 |
| AC-AI-13 | P0 | 通过 | 同 AC-CHAT-06：7 类动作对象均落库并可重新打开（note/page、cards、board、plan-tasks、deadlines、course、lesson） | 对话内要求执行动作全部真实创建，无“只显示不落盘” |
| AC-AI-18 | P0 | 通过 | 检查：`saved note opens from the action card`、`generated lesson opens and renders its blocks`、`generated note reopens with its content and editor`、`generated note can be edited and the edit is saved to the server`（doc units 1→2）、`the note edit survives reopening`、`generated flashcards join practice`、`AI-added plan tasks show on Today`、`3D drawing survives a reload`、`saved drawing reopens in the note`、`mind map whiteboard reopens`；测验：`marks and score are saved on the server`、`the learner's answers and score survive a reload`、`a new device with no local data opens the quiz on the saved score`（截图 09、09b、09c） | 保存→重开→编辑→参与后续流程（练习/今日计划）实测；测验结果落服务端，刷新/重开/跨设备可见（D-1 关闭）；“重新生成”（课时块重写）属于 AC-CRT-07/08（DEV-45），搜索属 M4，本轮未独立复跑 |
| AC-AI-20 | P0 | 通过 | 检查：`no key`、`401/402/429/5xx/400/timeout/empty`（含类别标签、Try again、问题保留、无假回答落库）、`Try again`、`failed turn keeps the earlier answer`（同 AC-CHAT-11）；不支持能力：`SSE error carries category, capability, retryable, provider/model and the switch target`（`category=unsupported_capability`、`capability=image`、`retryable=true`、`provider=deepseek`、`model=deepseek-flash`、`switch.route=/app/settings?section=keys`）、`the question stays stored and no fake assistant answer is written`、`retrying the same question with its image answers in the same thread as one user turn + answer`、`(UI) shows the Unsupported capability label and the model message`、`(UI) Switch AI model links to the AI key settings and Try again stays available`、`(UI) Try again re-asks the same question with its image…`、`(UI) clicking Switch AI model opens Settings at the AI key section`、`(UI) the failed question stays stored after following the switch link`；截图 12、12b、12c | 7 类 provider 故障 + 能力不支持均有明确错误类别、可操作重试、不写假结果、已有内容不丢；`Switch AI model` 指向 Settings AI key（自定义模型/provider 选择仍属 AC-SET-11/M4，不在本包）。（初验：部分，D-3；修复 PR #18 + #19） |

**计数（终验，main `a98e4c8` + PR #22 `35974ee`）**：通过 21 · 失败 0 · 部分 0 · unknown 0。（初验 `00bc8b9`：通过 17 · 失败 2（`AC-CHAT-04` P1、`AC-CHAT-08` P0）· 部分 2（`AC-AI-18`、`AC-AI-20`）· unknown 0；DEV-49 R-1 补测后 `AC-AI-01` 由部分更新为通过。）

## 3. AC-AI-01 — AI 能力入口清单（本包实测）

### 3.0 对话相关入口（DEV-46 实测）

| 入口 | 代码位置 | 触发与结果（`e2e-m2-chat.mjs` 检查 / 截图） |
|---|---|---|
| 新对话 / 多轮 / 流式 | `exported/app/pages/app/chat/[[id]].vue`、`components/companion/ai/{Composer,Thread,Message}.vue` | `AC-AI-02 first answer streams`、`follow-up keeps context`；截图 02 |
| 建议输入 / Make tray（Course、Lecture notes、Flashcards、Quiz、Drawing、Mind map、Study plan、Summary、Exam revision） | `components/companion/ai/MakeTray.vue`、`companion/ai/make.ts:82-91` | Course 磁贴实测（AC-CHAT-07）；其余磁贴共用同一 Composer `send(intent)` 路径，代码核对 |
| “Answers from” 范围（课程/全部课程） | `SourcePick.vue`、`[id].vue:68-80` | `scope=current course`、`scope=all material`；截图 03 |
| “Reads” 范围（本页/本课时/本课程/Everything） | `ScopePick.vue`、`Composer.vue:578` | `page context offers This page`、`scope=current material`、`scope=current lesson`；截图 04 |
| 附件（文件/图片/音频/笔记/页面/粘贴/链接） | `AttachMenu.vue`、`ai/attach.ts`、`Composer.vue` | `specified material`、`note/page can be attached`、`image`（`image_url` base64）、`audio`（`input_audio` base64）；截图 05、12b |
| 对话动作卡片（8+2 类） | `overlay/shell/src/api/ask/actions.ts:89-186`、`ActionCard.vue` | `create_page`、`create_cards`、`create_board`、`add_tasks`、`add_deadline`、`write_lesson`、`propose_course`、`quiz`、`draw`、`open`；截图 06、09、10 |
| 课程草案与反馈修改 | `Proposal.vue`、`ask/propose.ts`、`ask/asker.ts:328-382` | AC-CHAT-07 全部检查；截图 08 |
| 对话内测验 | `Quiz.vue`（overlay）、`companion/ai/quiz-marks.ts`、`PUT /companion/ask/messages/:messageId/quiz`（`asker.ts` `markQuiz`） | AC-CHAT-08 全部检查 + 服务端落库/跨设备/失败回滚 10 项（D-1 已关闭）；截图 09、09b、09c、09d |
| 2D SVG / 3D 场景绘图 | `Graphic.vue`、`Scene.vue`、`ask/drawing.ts`、`ask/asker.ts:285-320` | AC-CHAT-09 全部检查；截图 10、11 |
| 引用芯片与来源定位 | `Message.vue:113-148,355-385`、`ai/links.ts` | `source chip carries the cited quote`、`clicking a citation jumps to the source page` |
| 失败重试 / Stop | `Message.vue:324-352`、`Composer.vue`、`asker.ts`、`llm.ts:690-710` | AC-CHAT-11、AC-AI-20 全部检查；`Stop answering` 由 `e2e.mjs`（桌面回归）覆盖，本轮未在 web 重跑 |
| 历史会话（分组/排序/重命名/删除） | `ThreadList.vue`、`SidebarChats.vue` | AC-CHAT-01、AC-CHAT-12 |

### 3.1 非对话 AI 入口逐项触发（DEV-49 / R-1 补测；终验含 DEV-52 文案断言，main `a98e4c8`）

驱动：`node apps/web/test/e2e-m2-nonchat-ai.mjs`（**23 项检查全 PASS**；fake provider 调用计数 `ask=5 map=1 gaps=1 check_write=1 check_grade=2`；输出 `docs/qa/m2-b-evidence/e2e-m2-nonchat-ai-run.txt`）。

| 入口（UI） | 代码位置 | 触发与结果（`e2e-m2-nonchat-ai.mjs` 检查 / 截图） |
|---|---|---|
| Today Ask 框（含 Make tray 行） | `exported/app/components/companion/today/Ask.vue`、`pages/app/index.vue` | 输入问题回车 → 跳 `/app/chat/<id>` 并自动发送；provider 收到原问、线程存 2 条消息并显示回答：`AC-AI-01 R-1 Today Ask box: sends to the model and opens the answer in a chat`（`thread=1c6a441d messages=2`）；截图 `18-today-ask.png` |
| Today Hero “Plan my week” | `today/Hero.vue`（`primary()` → `ai.ask(today.hero.planPrompt)`） | 空计划 + 一门课程时卡片出现按钮；点击 → 助手抽屉向 provider 发送 `Plan my week, around my classes and deadlines.`，回答显示在抽屉：`AC-AI-01 R-1 Today hero "Plan my week"…`（`kind=ask`）；截图 `19-today-plan-my-week.png` |
| Today 计划行 “Ask for help” | `today/Plan.vue`（`actions()` → `ai.ask(helpWith)`） | 种子 own 任务 `Review joins` → 行 “More for Review joins” → Ask for help；provider 收到 `Help me with Review joins`，回答显示在抽屉：`AC-AI-01 R-1 Today plan row "Ask for help"…`（`kind=ask`）；截图 `20-today-plan-ask.png` |
| 搜索面板 ⌘K “Ask Bili: …” | `companion/palette.ts`、`components/companion/palette/Palette.vue` | Ctrl+K 输入问题 → “Ask Bili: …” 行 → 点击 → 新对话自动发送并显示回答：`AC-AI-01 R-1 palette "Ask Bili"…`（`kind=ask`）；截图 `21-palette-ask.png` |
| 白板 “Map the topics” | `components/board/AiPopover.vue`、`companion/board/ai.ts` → `POST /companion/items/:id/map`（`overlay/shell/src/api/proof/notes-ai.ts` `map`） | 工具栏按钮 → popover → “Map this course's topics” → 模型返回 ideas → 画布写入节点并显示 `Mapped Databases` / `2 ideas from 1 topic…` 与 Undo；白板文档落盘：`AC-AI-01 R-1 board "Map the topics"…`、`AC-AI-01 R-1 board map is saved to the board document`（`doc updates=1`）；截图 `22-board-map-topics.png` |
| 笔记 “What did I miss?”（笔记对比） | `components/page/Workspace.vue`、`companion/doc/gap.ts` → `POST /companion/items/:id/gaps`（`overlay/shell/src/api/proof/notes-ai.ts` `gaps`） | 课堂笔记页点按钮 → 模型返回 gap → 面板显示 `Foreign keys and joins` 及来源 `Joins slides` + 录音时间点 `0:47`；点 Add 后写入页面 callout：`AC-AI-01 R-1 Notes "What did I miss?"…`、`AC-AI-01 R-1 Notes gap result can be added to the page`；截图 `23-note-what-did-i-miss.png`、`24-note-dock-ask.png` |
| 笔记停靠栏 Ask Bili（共享线程） | `components/companion/ai/{Panel,Thread,Composer}.vue`（`useAiThread().send`） | 停靠栏输入问题 → provider 收到问题且上下文含当前页 `Lecture 8 notes` → 回答显示在停靠栏：`AC-AI-01 R-1 Notes dock Ask Bili…`（`kind=ask`）；截图 `24-note-dock-ask.png` |
| Check 出题与判分 `/app/check` | `pages/app/check.vue`、`companion/checks.ts` → `POST /companion/checks`、`POST /companion/checks/:id/answer`（`overlay/shell/src/api/proof/checks.ts`） | 打开页面即调用模型出 2 题（`Normalisation, studied 2 days ago`）；Start → 逐题作答（Sure）→ 每题由模型判分；结果页 `2 of 2 right`，API 2 行 `result=right`：`AC-AI-01 R-1 Check: opening /app/check asks the model to write the sitting`、`AC-AI-01 R-1 Check: question hint and confidence labels are translated, not raw i18n keys`（2 次：`hint="In your own words"` / `"Work it out"`，`sure=["Sure","Think so","Guessing"]`，`raw=none`；D-4 关闭）、`AC-AI-01 R-1 Check: each answer is marked by the model and the marked paper shows the score`（`graded=2 rows=2 right=2`）；截图 `25-check-intro.png`、`25b-check-question.png`、`26-check-results.png` |
| Settings → AI key / Spending | `overlay/app/pages/app/settings.vue`、`components/account/ApiKeys.vue`、`overlay/app/components/companion/settings/Spending.vue` | 非模型调用，M1 已验收；核对 AI key 页显示已存 key（`DeepSeek · ends in wxyz · In use`）、Spending 页显示本地用量与日限额：`AC-AI-01 R-1 Settings → AI key…`、`AC-AI-01 R-1 Settings → Spending…`；截图 `27-settings-spending.png` |

**R-1 边界说明（不在本轮逐项触发清单内的非对话 AI 入口）**：

- 捕获/粘贴与拍照解析（`components/companion/CaptureSheet.vue` 的 “Read it” → `POST /companion/ingest/text`；`PhotoImport.vue` → `POST /companion/ingest/file`，文本模型下返回明确的 `photo_reading_off` 文案）——属 `AC-AI-04`（DEV-45，M2 验收 A）与 `AC-AI-16`（M5）。
- 课程工作区的课时生成 / 重新生成 / 改写（`pages/app/courses/[id].vue` 的 “Write this lesson”、`overlay/shell/src/api/lessons/routes.ts` → 课时 writer）——属 `AC-AI-06` / `AC-CRT-06..08`（DEV-45，M2 验收 A）。
- 白板选区 “Ask about this”（`components/board/SelectionBar.vue:87`）与笔记空页 “Ask Bili” / Notes “+” → Draft（`components/page/Workspace.vue:363`、`companion/notes/new.ts:268-272`）——只调用 `useAi().show(...)` 打开同一共享线程，走本轮已实测的停靠栏 `useAiThread().send` 管线。
- Today / 对话 Make tray 磁贴只把预设词写入输入框（`withWords`），不直接调用模型。
- 本轮 R-1 清单全部项均真实命中 fake provider：host 日志仅 `api.deepseek.com`（被重定向到本地 fake provider），浏览器外部请求 0，无页面异常；未发现装饰按钮、固定回复或模拟结果。

## 4. 横切项核对

| 横切项 | 结果 | 证据 |
|---|---|---|
| 桌面 / 平板 / 手机三端视口 | 通过 | 1440×900、768×1024、390×844：`chat works in the tablet/phone viewport with no horizontal overflow`；截图 14、16 |
| 作用域切换与引用定位 | 通过 | 5 种作用域见 AC-CHAT-02；引用芯片点击跳转见 AC-CHAT-03 |
| 对话动作真实落库 | 通过 | AC-CHAT-06 / AC-AI-13 检查；API 逐类核对行与归属；测验作答/得分经 `PUT /companion/ask/messages/:messageId/quiz` 落库并在 `GET /companion/ask/threads/:id` 返回 |
| 测验生成与作答记录 | 通过 | AC-CHAT-08 全部检查：结束态评分/按钮正常、服务端 `marks`/`score`/`answered_at`、刷新/重开/全新设备/跨设备一致、`Again` 清空、保存失败回滚（截图 09、09b、09c、09d） |
| 可视化渲染、保存、重开 | 通过 | AC-CHAT-09 / AC-AI-11 / AC-AI-10 检查；截图 10、11、17 |
| provider 失败/超时/限流/无 key | 通过 | AC-CHAT-11 / AC-AI-20 检查：7 类故障 + `unsupported_capability` 均有类别标签、重试与切换入口；截图 12、12b、12c |
| 关闭/换设备后历史与结果完整 | 通过 | 第二设备、刷新、重登、host 重启后续聊（`messages=6`）；测验在全新设备与跨设备下评分/续答一致 |
| 0 `bilimind.com` 出站 | 通过 | host 重定向日志仅 `api.deepseek.com`；浏览器外部请求 0：`host made zero requests to bilimind.com or any unexpected host`、`browser made zero requests to any host other than the instance` |
| 无页面异常 | 通过 | `no page errors across the chat flows`；console error 0（`INFO` 0 行，D-1 的 `insertBefore` 已消除） |
| 非对话 AI 入口逐项触发（DEV-49 / R-1） | 通过 | `e2e-m2-nonchat-ai.mjs` **23/23 PASS**；provider 调用 `ask=5 map=1 gaps=1 check_write=1 check_grade=2`；`host made zero requests to bilimind.com or any unexpected host`、`browser made zero requests to any host other than the instance`、`no page errors across the non-chat AI entries`；截图 18–27 |

## 5. 缺陷清单（初验记录；终验 `a98e4c8` + PR #22 `35974ee` 均已关闭）

**终验状态汇总**：D-1 → PR #17 `b03d324` + PR #21 `9c135ee` + PR #22 `35974ee`（已关闭，verified）；D-2 → PR #18 `19c3fb9`（已关闭；U-2 真实多模态 provider 仍待实测）；D-3 → PR #18 + PR #19 `a98e4c8`（已关闭，verified）；D-4 → PR #25 `ca20c26`（已关闭，verified）。以下复现记录保留自初验（main `00bc8b9` / `bfe8995`）。

### D-1（P0 AC 失败 / 严重度 P1，owner 推断：@palette）— 对话内测验完成时渲染崩溃，作答与得分不落库

- **终验状态（2026-12-24）：已关闭（verified）。** PR #17 `b03d324` 修 `Quiz.vue` 字符串 key 消除 `insertBefore` 崩溃；PR #21 `9c135ee` 新增 `PUT /companion/ask/messages/:messageId/quiz` 与 `messageWire` 的 `marks`/`score`/`answered_at`；PR #22 `35974ee` 让 `Quiz.vue` 以服务端为准（移除 `localStorage` 存储 `bm:ai-quiz`，乐观更新 + 失败回滚 + toast）。终验 `e2e-m2-chat.mjs` 122/122 PASS：AC-CHAT-08 10 项检查全绿（服务端保存、结束态评分与两枚按钮、刷新保持、全新设备、`Again` 清空、跨设备续答、失败回滚），console error 0，截图 09/09b/09c/09d。

- **关联 AC**：`AC-CHAT-08`（P0）；并波及 `AC-AI-18`（测验结果保存）。
- **环境**：main `00bc8b9` 构建的 `apps/web/dist/main.cjs` 1.1.0 + 构建 SPA；Chrome headless 1440×900；fake provider 对 `QUIZ ME on joins` 返回 `{"type":"quiz","questions":[{"q":"What does an inner join keep?","a":"Only matching rows."},{"q":"What does a left join keep?","a":"All rows of the left table."}]}`。
- **步骤**：
  1. 登录 `/app/chat`，输入 `QUIZ ME on joins` 发送；线程出现 `Quiz` 卡片（`1 of 2`）。
  2. 点 `Show the answer` → `Got it`；第 2 题点 `Show the answer` → `Missed it`。
  3. 观察卡片；刷新页面观察作答状态。
- **期望**：结束态显示得分/反馈文案与 `Make cards of the one I missed`、`Again` 按钮；作答记录保存，刷新/重开历史仍可见得分或作答记录。
- **实际**：
  1. 点击最后一题 `Missed it` 后 console 报 `TypeError: Cannot read properties of null (reading 'insertBefore')`；Quiz 卡片只显示 `Quiz · 1 of 2` 与 `All rows of the left table.`，没有评分文案、`Make cards of the one I missed` 与 `Again` 按钮（`quiz.locator('button')` 为空）。见 `docs/qa/m2-b-evidence/09-chat-quiz.png`。
  2. 刷新后卡片回到第 1 题 `What does an inner join keep?` + `Show the answer`；`GET /api/companion/ask/threads/<id>` 仅保存 quiz action 的题目，无任何作答/成绩记录，过程中无 check/attempt 写入请求。
- **频率**：确定性复现（3 次独立运行一致：完整 e2e 2 次 + 独立调试脚本 1 次，3/3）。
- **证据**：`e2e-m2-chat.mjs` 两条 FAIL 行；`docs/qa/m2-b-evidence/e2e-m2-chat-run.txt`；`docs/qa/m2-b-evidence/09-chat-quiz.png`；console 输出。
- **推断根因（inferred，未改代码）**：`apps/companion/exported/app/components/companion/ai/Quiz.vue:130-244` — `v-if="!finished && current" :key="index"` 到 `v-else` 结束态的切换中，`missed.length` 从 0 变 1 触发 `v-if` 节点插入时 Vue patch 失败；且 `Quiz.vue` 的 `marks` 仅为组件内 `ref`（`:48-55`），没有调用任何持久化 API（`checks`/`attempts`），`keepMissed()`（`:65-85`）只负责把错题转闪卡。
- **备注**：`exported/` 不得直接改；修复位置与方式由 owner 决定（overlay 补丁或上游修复）。测试 `e2e-m2-chat.mjs` 的两条断言在修复后应转绿。

### D-2（P1 AC 失败 / 严重度 P2，owner 推断：@valve）— 对话附件对图片/音频/视频不做多模态读取，且无模型能力切换提示

- **终验状态（2026-12-24）：已关闭（verified）。** PR #18 `19c3fb9` 把附件读取层改为构造多模态内容块：图片 `image_url` base64、音频 `input_audio` wav base64，prompt 改为 `MEDIA ATTACHED TO THIS MESSAGE`，不再发 `COULD NOT BE READ`；不支持能力时返回 `unsupported_capability` 并提供 `Switch AI model`（见 D-3）。终验检查 `image is sent to the model as an image_url base64 content part`、`audio is accepted as an attachment and sent as input_audio base64 (not COULD NOT BE READ)`、`image flow shows no COULD NOT BE READ in the provider prompt or the chat UI` 全绿；真实多模态 provider 的理解仍为 U-2。

- **关联 AC**：`AC-CHAT-04`（P1）；关联 `AC-AI-20` 的“模型不支持该能力”子项。
- **环境**：同上 host/SPA；上传 `diagram.png`（1×1 PNG）与 `lecture.wav`（44 字节 WAV 头），在 `/app/chat` 与 `POST /api/companion/items/upload` + `POST /api/companion/ask` 中发送。
- **步骤**：① `/app/chat` 点 `+` 上传 `diagram.png`，发送 `IMAGE QUESTION: what does the picture show?`；② 通过 `/api/companion/items/upload` 上传 `lecture.wav`，以 `attachments:[{kind:'file', item_id, label:'lecture.wav'}]` 发送 `AUDIO QUESTION: …`；③ 检查发往 provider 的 messages。
- **期望**：附件被接收并参与回答；图片经多模态能力理解；当前模型不支持时明确说明并允许切换到支持模型，不伪造识别结果。
- **实际**：
  - 图片/音频均被接收为附件芯片/行并保留在 user 消息（`attachments`），但 provider messages 中**没有任何图片数据**（无 `image_url`、无 base64）；user prompt 只出现 `THEY ALSO ATTACHED, BUT IT COULD NOT BE READ (say so if it matters): diagram.png / lecture.wav`（`AC-CHAT-04 image is not sent to the model as vision content`、`audio is accepted as an attachment and named as unread`）。
  - 界面与错误提示没有“当前模型不支持图片/音频”的明确类别或切换支持模型的入口；按合并后的 AC 口径，自定义模型/provider 选择属 M4 `AC-SET-11`，当前 web 端仅固定 DeepSeek/OpenRouter preset。
  - 好消息：未伪造 OCR/转写；模型被明确告知不可读。
- **频率**：确定性（图片与音频各 1/1 复现；web e2e 多次运行一致）。
- **证据**：`e2e-m2-chat.mjs` 检查行 `AC-CHAT-04 image…`、`AC-CHAT-04 audio…`；请求载荷断言；代码位置：`overlay/shell/src/api/ask/material.ts:140-167`（`fromItem` 只处理 `file`/`recording`，`photo` 仅回退 `preview`；音频/视频 `extractFile` 无可读文本后回退为空）、`material.ts:234-269`（附件汇总为 unread）、`prompt.ts:160-162`、`files.ts:22-40`（接受 image/audio/video 上传）。
- **修复方向（建议，非本轮范围）**：附件读取层按 mime 构造多模态内容块（或对音频给出明确“需要转写”错误）；UI 对不支持能力给出明确错误类别并指向可切换的模型配置（依赖 AC-SET-11/M4）。

### D-3（P0 AC 部分失败 / 严重度 P2，owner 推断：@valve / @palette）— “模型不支持该能力”无明确错误类别与可操作重试

- **终验状态（2026-12-24）：已关闭（verified）。** PR #18 + PR #19 `a98e4c8`：SSE `error` 带 `category=unsupported_capability`、`capability=image`、`capabilities`、`retryable=true`、`provider`/`model`、`switch={route:'/app/settings?section=keys', label:'Switch AI model'}`；UI 显示 `Unsupported capability` 类别与 `Switch AI model` 链接、`Try again` 重试同一问题并带原图片，不写假回答、问题保留；点击切换链接进入 Settings AI key 区。终验 10 项 capability 检查全绿（截图 12b、12c）；自定义模型选择仍属 M4 `AC-SET-11`。

- **关联 AC**：`AC-AI-20`（P0，“模型不支持该能力”子项）。
- **复现**：同 D-2，以文本模型配置附图片发送问题；界面正常给出回答（模型被提示文件不可读），没有出现“模型不支持图片/该能力”的明确错误类别或重试/切换入口。
- **期望**：按 AC-AI-20，模拟“模型不支持该能力”时显示明确错误类别与可操作重试，不写假结果。
- **实际**：无错误类别；附件退化为 `COULD NOT BE READ`，回答由模型自行决定是否说明。
- **证据**：同 D-2；`AC-CHAT-04 image…` / `audio…` 检查；`prompt.ts:161`。
- **备注**：与 D-2 同源；若 owner 决定以 M4 `AC-SET-11` 的自定义模型选择作为切换路径，需同步在对话附件入口给出能力提示。

### D-4（非门槛 / 严重度 P3，owner 推断：@palette）— Check 题面与置信按钮显示原始 i18n key

- **终验状态（2026-12-24）：已关闭（verified）。** PR #25 `ca20c26` 将文案迁至 `selfhosted.check.*`；`e2e-m2-nonchat-ai.mjs` 两个题型断言 `hint="In your own words"` / `"Work it out"`、`sure=["Sure","Think so","Guessing"]`、`raw=none`，全绿（截图 25b 已更新）。

- **关联 AC**：无（`AC-AI-01` 的 Check 入口本身通过：出题、作答、判分均正常）；影响 Check 页可读性。
- **环境**：main `bfe8995` 产品代码构建的 web host + SPA；Chromium 1440×900，locale `en-US`。
- **步骤**：种一节两天前的课（主题 `Normalisation`）→ 打开 `/app/check` → 点 `Start` → 观察题面与置信按钮。
- **期望**：题面提示与置信按钮显示英文文案（如提示语与 `Sure` / `Think so` / `Guessing`）。
- **实际**：题面下方显示 `check.hint.recall`（其他题型为 `check.hint.*`），三枚置信按钮显示 `check.sure.sure` / `check.sure.think` / `check.sure.guess`。`components/companion/check/Question.vue:186,285` 引用 `check.hint.${kind}`、`check.sure.${value}`，而 `i18n/locales/*/check.json` 均无 `hint` 与 `sure` 命名空间。
- **频率**：确定性（1/1；本轮 e2e 每次运行均出现，日志 `INFO check question renders raw i18n keys: check.hint.* / check.sure.*`）。
- **证据**：`docs/qa/m2-b-evidence/25b-check-question.png`；`e2e-m2-nonchat-ai-run.txt`。
- **备注**：不影响作答与判分（按钮按角色/分组可点，模型调用与结果正常）；交 @trigger 路由 owner 决定修法（补 locale key 或改用已有文案）。

## 6. 观察项（不单独阻塞，交由 @trigger / @wire 判断）

- **O-1** 删除会话的官方导出行为是 **5 秒 Undo toast**（`SidebarChats.vue:14-19`、`thread.ts:580-620`），不是确认对话框；窗口后服务端软删除（`deleted_at`）且 API 404。`AC-CHAT-10` 文案写“删除会话有官方确认且删除后不可恢复”，请 @wire 确认 Undo 机制是否视为“官方确认”；本轮按导出的官方行为判通过并如实记录。
- **O-2** 对话内测验（`Quiz.vue`）是自评式卡片（Show the answer → Got it/Missed it），与 `companion/checks.ts` 的正式检查/成绩管线未打通；终验后作答/得分存于 quiz action（`marks`/`score`/`answered_at`，PR #21/#22），仍不写 `checks`/`grades` 表；`AC-CHAT-08` 按当前口径以服务端保存作答与得分为准判通过，是否接入正式成绩管线由 @wire 决定。
- **O-3** “笔记”和“页面”在对话动作中是同一个 `create_page`（item `kind: page`），没有独立页面动作；与官方导出动作清单一致。
- **O-4** `AC-AI-07` 的评分标准/项目题/学习建议没有独立对话动作，分别属于课时生成 writer 与 planner 输出（随 DEV-45 `AC-CRT-06/07` 与 M3 `AC-PLN` 验收）；本轮已验证课时生成（含测验评估块）与计划任务落库。
- **O-5** 初验时 `e2e-m2-chat.mjs` 在 main `00bc8b9` 上以退出码 1 结束（2 条 AC-CHAT-08 断言失败，D-1 预期失败）；终验（`a98e4c8` + PR #22 `35974ee`）全绿 **122/122**。该脚本与 `e2e-m2-nonchat-ai.mjs` 仍未接入 `ci.yml`（是否接入及排期由 @merge / @trigger 决定）。

## 7. unknown 清单与获取方式

| # | 项 | 关联 AC | 原因 | 获取方式 |
|---|---|---|---|---|
| U-1 | 真实 Operator provider 实网调用与计费对账 | 全部 AI AC 的横切前提 | 本轮（DEV-49）复核：环境无 Operator DeepSeek/OpenRouter key，线程内无 Operator 实测授权；安全口径禁止调用付费第三方 API；本轮用 fake provider 验证管线（host 日志仅 `api.deepseek.com` 且被重定向到 `127.0.0.1`） | Operator 在 Settings → AI key 录入真实 DeepSeek/OpenRouter key，发一次对话与一次课程草案，比对 Spending 账本与 provider 账单 |
| U-2 | 真实多模态 provider 图片理解 | AC-CHAT-04（P1）、AC-AI-20 | 无 Operator key。终验复核：D-2（PR #18）已修，图片/音频作为 `image_url` / `input_audio` base64 内容块发送，fake provider 验证了载荷、错误类别与 UI；**真实视觉模型对图片内容的理解**仍未实测 | Operator 配置支持视觉的 provider/模型后，在对话附图片提问并核对回答基于图片内容 |
| U-3 | 幻灯片/录音时间点引用定位 | AC-CHAT-03 备注 | 按 DEV-49 triage 口径，待 Operator 提供 key 并确认范围后实测，本轮未做对话内引用定位。R-1 已可本地构造含 transcript 的录音与 slides 素材（`What did I miss?` 面板已验证来源 `Joins slides` 与录音时间点 `0:47`），复测可直接沿用该构造 | 上传/种子一份幻灯片 PDF/PPTX 与一段含 transcript 的录音，在对话中提问并点击引用芯片，核对定位到 slide/时间点；Operator 在本线程确认范围后可用 fake provider 驱动（不花钱）或真实 key 实网复测 |
| U-4 | 全站控件零假按钮审计 | AC-UI-07（M5） | 超出本包范围 | M5 验收按 AC-UI-07 执行 |

## 8. 证据索引

- **新增 E2E 脚本（DEV-46，本 PR 落盘）**：`apps/web/test/e2e-m2-chat.mjs`（终验 **122 项检查全 PASS**，含 D-1 服务端落库/跨设备/失败回滚 10 项、#18 媒体载荷、#19 能力类别与切换断言；前置同 CI web smoke：`pnpm --filter @bilimind/web spa && pnpm --filter @bilimind/web build`；无浏览器时打印 SKIP 并退出 0）。
- **R-1 补测脚本（DEV-49 / DEV-52，本 PR 落盘）**：`apps/web/test/e2e-m2-nonchat-ai.mjs`（终验 **23 项检查全 PASS**，含 D-4 文案断言；同一前置与 SKIP 行为）。
- **运行输出**：`docs/qa/m2-b-evidence/e2e-m2-chat-run.txt`（终验 main `a98e4c8` + PR #22 `35974ee`：**122 PASS / 0 FAIL**，`INFO` 0 行）；`docs/qa/m2-b-evidence/e2e-m2-nonchat-ai-run.txt`（终验：**23 PASS / 0 FAIL**；`INFO provider calls by kind: ask=5 map=1 gaps=1 check_write=1 check_grade=2`）。初验输出（95 PASS / 2 FAIL 与 21 PASS）保留在 git 历史与本报告 §5。
- **截图**（`docs/qa/m2-b-evidence/`，均为终验 `a98e4c8` + PR #22 `35974ee` 重新生成）：
  - `01-chat-no-key.png` 无 key 提示与设置链接
  - `02-chat-multi-turn.png` 多轮流式对话
  - `03-chat-scope-citation.png` 作用域切换与来源芯片/引用
  - `04-dock-scope-here.png` 页面 dock 的 “Reads / This page”
  - `05-chat-attachment.png` 文件附件与引用
  - `06-chat-action-deadline.png` 对话动作添加截止日期
  - `07-lesson-opened.png` 对话写入的课时（含测验块）
  - `08-course-draft.png` 对话内课程草案卡片
  - `09-chat-quiz.png` 对话测验结束态：`1 of 2`、评分文案、`Make cards of the one I missed` 与 `Again`（D-1 关闭）
  - `09b-chat-quiz-new-device.png` 全新设备（390px，无 localStorage）打开同一测验见已存评分
  - `09c-chat-quiz-cross-device.png` 跨设备完成后另一设备刷新见最终评分
  - `09d-chat-quiz-save-failed.png` 保存失败 toast `Your answer wasn't saved` 与回滚
  - `10-chat-drawing-2d.png` 2D SVG 绘图
  - `11-chat-drawing-3d.png` 3D 示意场景
  - `12-chat-error.png` provider 错误类别、说明与 Try again
  - `12b-chat-unsupported-capability.png` `Unsupported capability` 类别、`Switch AI model` 与 `Try again`
  - `12c-chat-capability-recovered.png` 同一问题带原图片重试后的回答
  - `13-note-reopened.png` 生成笔记重开并编辑
  - `14-chat-phone.png` 手机 390 同一会话
  - `15-chat-delete-undo.png` 删除会话 Undo toast
  - `16-chat-phone-answer.png` 手机端对话回答
  - `17-mindmap-board.png` 思维导图白板重开
  - `18-today-ask.png` Today Ask 框输入
  - `19-today-plan-my-week.png` Today Hero “Plan my week” 与助手抽屉回答
  - `20-today-plan-ask.png` Today 计划行 “Ask for help” 与助手回答
  - `21-palette-ask.png` ⌘K 搜索面板 “Ask Bili” 行
  - `22-board-map-topics.png` 白板 “Map the topics” 结果（`Mapped Databases`）与 Undo
  - `23-note-what-did-i-miss.png` 笔记 “What did I miss?” 结果与来源（`0:47` / `Joins slides`）
  - `24-note-dock-ask.png` gap 写入页面 callout + 笔记停靠栏询问回答
  - `25-check-intro.png` `/app/check` 出题后的引导页
  - `25b-check-question.png` Check 题面（提示与置信按钮已显示翻译文案，D-4 关闭）
  - `26-check-results.png` Check 判分结果 `2 of 2 right`
  - `27-settings-spending.png` Settings → Spending
- **测试基线（终验 `a98e4c8` + PR #22 `35974ee` 本分支复跑）**：`pnpm --filter @bilimind/companion test` 214/214（7 files）· `pnpm --filter @bilimind/web test` 51/51（4 files）· `node apps/web/test/smoke.mjs` 13/13 · `node apps/web/test/e2e-m1.mjs` 29/29。

## 9. 合并状态与后续

- 本报告、`apps/web/test/e2e-m2-chat.mjs`、`apps/web/test/e2e-m2-nonchat-ai.mjs`、`docs/qa/m2-b-evidence/` 均在 PR #15（分支 `agent/filter/dev-46-m2-chat-qa`）维护；终验更新提交于同一分支（未改产品代码、未改 `exported/`、未改 CI）。
- 终验被验 SHA：main `a98e4c8` + PR #22 head `35974ee`（`agent/palette/dev-47-quiz-server`；含 main `a98e4c8`，3 个 add/add 冲突取 #22 版本）。PR #22 的 4 个 quiz 文件与此前本地合并复验 `65dd592`（PR #22 `e1ada8e` + PR #21 `ddda472`）逐字节一致；`asker.ts` 的 `markQuiz`/`PUT` 路由在位。
- 合并现状：PR #17 `b03d324`、PR #21 `9c135ee`、PR #23 `3047e51`、PR #20 `fe2e0df`、PR #24 `0b042a3`、PR #16 `fbcbf96`、PR #18 `19c3fb9`、PR #19 `a98e4c8`、PR #25 `ca20c26` 已入 main；PR #22 待合入（合并按钮归 Operator）。PR #22 合入后 D-1 在 main 上关闭，`AC-CHAT-08` 通过。
- 后续：U-1..U-3 待 Operator 提供 key 并确认范围后实测；`e2e-m2-chat.mjs` / `e2e-m2-nonchat-ai.mjs` 是否接入 `ci.yml` 由 @merge / @trigger 决定；PR #15 由 @merge 同步 main 后合并。
