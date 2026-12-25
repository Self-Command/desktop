# ADR-009: Q3 能力边界 — 仅语言模型 + 读图；TTS / STT / 图像生成按未配置态验收（M5 P1）

- **Date:** 2026-12-25 · **Status:** Accepted
- **Deciders:** Operator（hualuo9700）· **Approval source:** DEV-33 评论 `01a2aba3-ec26-7988-afff-2bb8c564bcc6`（2026-12-25 05:19Z）
- **Informed by:** DEV-33 评论 `01a2aba1-1832-703e-afb9-af7dcb8c7e35`（05:16Z，@trigger 提问 Q3）· `01a2aba5-992f-75ad-939b-d6ebe118d191`（05:21Z，@trigger 验收口径）
- **Supersedes:** [ADR-008](008-m5-model-capability-boundary.md)（同题重复记录，2026-12-25 在其合入后去重） · **Superseded by:** —
- **Issue:** DEV-136（父 issue DEV-33）· **Implementation:** DEV-123（PR #103，main `a7f6c57`）· DEV-125（PR #107，在办）

## Context

RFC-0001 Open questions Q3（`docs/rfcs/0001-self-hosted-web-architecture.md`，PRD §8 / §8.1 引用为「决策 2 / Q3」）是决策 2 的执行前提：Operator 自配模型服务是否具备 TTS、STT、图像生成、视觉能力，决定 M5 哪些能力算「真实可用」、哪些显示「未配置 + 原因」。受影响的是 M5 的 P1 验收面：`AC-AI-12/14/15/16`、`AC-HOST-07/08/09/10`、`AC-CHAT-04` 图片路径、`AC-CRT-13` 中依赖语音/图像生成的块。

ADR-001 决策 2 规定：TTS / STT / 图像 / 视觉一律走 Operator 自配的 OpenAI 兼容服务，设置中逐项开关、默认禁止出境；Edge TTS（免费，会把课文文本发到 Microsoft）、本地 Whisper（首次从 Hugging Face 下载约 80–210 MB）等免费外部依赖须显式同意后启用。AC 文档 P1 规则要求：「必须有真实验证证据，或在发布记录中写明 `unknown` 与获取方式。不得用『未验证』冒充通过，不得伪造。」

2026-12-25 05:16Z @trigger 在 DEV-33 提出 Q3；Operator 05:19Z 回复（verified）：「**只有读图和语言大模型能力  tts stt 图像生成都没有**」。05:21Z @trigger 同步验收口径并提出两项可选免费替代，需 Operator 明示同意；截至决定时 Operator 未回复 → 按默认未配置处理（inferred：未同意即不启用，符合 ADR-001 决策 2）。

## Decision

1. **能力事实**：Operator 自配模型服务具备**读图（视觉）+ 语言大模型**；**不具备 TTS / STT / 图像生成**。
2. **M5 P1 验收口径**：
   - **读图 / 视觉**（`AC-AI-16`、`AC-HOST-10`、`AC-CHAT-04` 图片路径）：按「已配置 → 真实可用」验收；本环境无 Operator 真实 key 时，协议层用 fake provider 验证（`image_url` data URI、纯文本模型拒绝 + 切换模型 + 重试），真实调用记 `unknown`（获取方式：Operator 在 Settings → AI keys 配置读图模型后复跑）。
   - **TTS / STT / 图像生成**（`AC-AI-12/14/15`、`AC-HOST-07/08/09`、`AC-CRT-13` 中依赖它们的块，如 audio / speaking / dialogue / illustration）：按「**未配置 + 原因 + 可重试**」验收；真实能力记 `unknown`（获取方式：Operator 将来配置具备 TTS `/audio/speech`、STT `/audio/transcriptions`、图像生成 `/images/generations` 的 OpenAI 兼容服务后开启并复验）。**不得**以占位图、假音频、假转写冒充通过。
   - **不依赖外部服务的块**（如 `exam`）照常启用；端点与能力开关按此实现，配置对应服务即可开启。
3. **免费替代默认关闭**：Edge TTS 与本地 Whisper 在 Operator 明示同意前不启用、不下载。
4. **「完整还原」声明边界**：最终交付不得声称 TTS / STT / 图像生成「真实可用」。本环境未配置的真实调用能力统一按 `unknown` + 原因 + 获取方式记录；官方 UI 的入口、页面与未配置态（原因 + 重试）仍须存在且可用。改变该口径须由 Operator 配置服务或另立决策（见 Revisit triggers）。

### 被否决选项与理由

| 选项 | 否决理由 |
|---|---|
| 默认启用 Edge TTS / 本地 Whisper | 免费外部依赖 / 数据出境须 Operator 显式同意（ADR-001 决策 2）；未批准前不得启用。 |
| 把 TTS/STT/图像生成 AC 判通过 | AC 要求真实可用；缺服务应记 `unknown` 并验收明确的未配置态，不得把缺少能力当作通过（AC P1 规则）。 |
| 占位图 / 假音频 / 假转写 | 伪造证据，违反 Truth protocol 与 DEV-33 §9；`AC-CRT-13` 明确禁止。 |
| 为「完整还原」改称已全部实现 | 与 RFC-0001 kill criterion K3（无法真实实现 → 暂停「完整还原」声明并重定范围）冲突。 |

## Consequences

**Good**
- M5 验收口径与 Operator 真实环境一致，不靠假设或假资产过关；交付时能力边界清晰、可核对。
- 默认零外部调用；能力开关与「未配置 + 原因 + 可重试」状态已实现，将来配置服务即可启用，无需重写。
- 视觉读图协议链已用 fake provider 验证（`docs/qa/m5b-acceptance-report.md` §2）。

**Bad**（接受的代价）
- `AC-AI-12/14/15`、`AC-HOST-07/08/09` 与 `AC-CRT-13` 中依赖语音/图像生成的块在 Operator 配置对应服务前只能记未配置 / `unknown`，不能判通过；语音、口语、转写与插图生成端不可用（既有音频/视频附件渲染与手工挂载不受限）。
- 用户会看到「未配置」空态与原因；若 Operator 需要这些能力，须自备 provider 或另行批准免费替代。
- 「完整还原」交付声明带限定：语音 / 转写 / 图像生成的真实输出在本环境无证据，记 `unknown`，交付文档与验收报告必须逐项写明，不能表述为全部真实可用。
- 视觉真实调用在本环境同样记 `unknown`（无 Operator key；报告 U-1），须配置后复验。

**Neutral**
- 两项免费替代（Edge TTS、本地 Whisper）保持待 Operator 决定；选择任一项需另记决策并补外发合规说明与验证。
- 本条是能力事实与验收边界，不改变 ADR-001 决策 2 的默认禁出境原则。

## Revisit triggers

- Operator 配置具备 TTS / STT / 图像生成能力的模型服务 → 按「已配置 → 真实可用」重新验收相关 AC，将 `unknown` 更新为实测结果。
- Operator 明示同意启用 Edge TTS 或本地 Whisper → 另立决策记录并补外发合规与验证。
- Operator 的模型服务能力变化（新增或移除视觉）→ 重新核对 M5 验收边界。
- 需要离线 / 本地提供语音或图像能力，或交付要求把相关能力列为「完整还原」的必需实测项 → 重新评估免费替代、本地模型或重定范围（K3）。
- 依赖语音/图像生成的 AC 被判通过却无真实调用证据 → 立即纠正验收结果。

## 关联

- 来源：DEV-33 评论 `01a2aba3-ec26-7988-afff-2bb8c564bcc6`（Operator，05:19Z）· `01a2aba1-1832-703e-afb9-af7dcb8c7e35`（@trigger 提问，05:16Z）· `01a2aba5-992f-75ad-939b-d6ebe118d191`（@trigger 口径，05:21Z）
- 上层依据：[ADR-001](001-self-hosted-web-architecture.md) 决策 2（外部服务边界）· [RFC-0001](../rfcs/0001-self-hosted-web-architecture.md) Q3 / Phase 2 / K3 · [PRD](../product/bilimind-self-hosted-web-prd.md) §8（M5）· [AC 文档](../product/bilimind-self-hosted-web-acceptance-criteria.md) P1 规则、`AC-AI-12/14/15/16`、`AC-HOST-07/08/09/10`、`AC-CHAT-04`、`AC-CRT-13`
- 验收证据：`docs/qa/m5b-acceptance-report.md`（Q3 口径、§2、U-1 / U-2）
- 实现：DEV-123（端点与能力开关，PR #103，main `a7f6c57`）· DEV-125（配置与内联重试 UI，PR #107，在办）
- Issue：DEV-136（归档）· DEV-33（父 issue / 来源）· 验收 DEV-120 / DEV-121

### 归档说明（重复记录）

PR #108（DEV-129 周回补）的 `008-m5-model-capability-boundary.md` 记录同一条 Q3 决议，并于 2026-12-25 合入 main（`19bf1f8`）。按 @trigger 路由决定保留本 ADR-009（含 RFC Q3 映射与「完整还原」声明边界）为权威记录：ADR-008 仅标 `Superseded by: ADR-009`，正文不改；索引保留 ADR-008 行并显示 Superseded。
