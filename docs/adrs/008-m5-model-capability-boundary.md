# ADR-008: M5 能力边界 — Operator 模型服务仅具读图与语言模型能力；TTS / STT / 图像生成按未配置态验收（Q3）

- **Date:** 2026-12-25 · **Status:** Superseded（被 ADR-009 取代：同题重复记录）
- **Deciders:** Operator（hualuo9700）· **Informed by:** DEV-33 评论 `01a2aba3-ec26-7988-afff-2bb8c564bcc6`（2026-12-25 05:19Z，Operator）；`01a2aba5-992f-75ad-939b-d6ebe118d191`（05:21Z，@trigger 口径）
- **Supersedes:** — · **Superseded by:** [ADR-009](009-q3-capability-boundary-m5-acceptance.md)（2026-12-25，同题重复记录去重）
- **Issue:** DEV-33 · **Acceptance:** DEV-120 / DEV-121（M5 验收 A / B）· **Implementation:** DEV-123（PR #103，merge `a7f6c57`）/ DEV-125（在办）

## Context

M5 的 P1 能力面（朗读 TTS / 口语 STT / 转写 / 图像生成 / 读图）依赖外部模型服务。ADR-001 决策 2 规定：TTS / STT / 图像 / 视觉一律走 Operator 自配的 OpenAI 兼容服务，设置中逐项开关、默认禁止出境；Edge TTS、Hugging Face 模型、jsdelivr 运行时等免费外部依赖须显式同意后启用。

DEV-33 线程 05:13Z 询问 Operator 自配模型服务具备哪些能力；Operator 05:19Z 回复：**「只有读图和语言大模型能力  tts stt 图像生成都没有」**。05:21Z @trigger 同步 M5 验收口径，并指出两项可选免费替代（Edge TTS；本地 Whisper 首次从 Hugging Face 下载约 80–210 MB）需 Operator 明示同意，未答复则按未配置态验收。截至 2026-12-25 07:00Z Operator 未答复该可选项。

## Decision

1. **能力事实**：Operator 自配模型服务具备**读图（视觉）+ 语言大模型**；**不具备 TTS / STT / 图像生成**。
2. **验收路径**：
   - 视觉（AC-AI-16 图片理解、AC-HOST-10、AC-CHAT-04 图片路径）：按「已配置 → 真实可用」验收；本环境无 Operator key 时真实调用记 `unknown`，协议层用 fake provider 验证（`image_url` data URI、纯文本模型拒绝 + 切换模型 + 重试）。
   - TTS / STT / 图像生成（AC-AI-12 / 14 / 15、AC-CRT-13、AC-HOST-07/08/09）：按「**未配置 + 原因 + 可重试**」验收，真实能力记 `unknown`（获取方式：Operator 将来配置具备该能力的模型服务）；**不得**以占位图、假音频、假转写冒充通过。
   - 不依赖外部服务的块（如 `exam`）照常启用；端点与能力开关按此实现，将来配置对应服务即可开启。
3. **免费替代默认关闭**：Edge TTS（会把课文文本发到 Microsoft）与本地 Whisper（从 Hugging Face 下载模型）在 Operator 明示同意前不启用、不下载；默认按未配置态验收。

### 被否决选项与理由

| 选项 | 否决理由 |
|---|---|
| 默认启用 Edge TTS / 本地 Whisper | 外部数据出境 / 外部下载须显式同意（ADR-001 决策 2）；Operator 未批准前不得启用。 |
| TTS/STT/图像生成直接判通过 | AC 要求真实可用；缺服务时应记 `unknown` 并验收明确的未配置态，不得把缺少能力当作通过。 |
| 占位图 / 假音频 / 假转写 | 伪造证据，违反 Truth protocol；明确禁止。 |

## Consequences

**Good**

- M5 验收口径与 Operator 真实环境一致，不靠假设或假资产过关；交付时能力边界清晰。
- 默认零外部调用；能力开关与「未配置 + 原因 + 可重试」状态可实现，将来配置服务即可启用。

**Bad**（接受的代价）

- AC-AI-12 / 14 / 15、AC-CRT-13 的语音 / 插图块、AC-HOST-07/08/09 在 Operator 配置对应服务前无法判通过，只能记未配置 / `unknown`；依赖语音 / 图像的生成端不可用（渲染侧与手工挂载不受限）。
- 用户会看到「未配置」的空态与原因；若 Operator 实际需要这些能力，须自备 provider 或后续批准免费替代。
- 视觉能力因本环境无真实 provider key，真实调用面仍记 `unknown`（`docs/qa/m5b-acceptance-report.md` U-1）。

**Neutral**

- 两项免费替代（Edge TTS、本地 Whisper）保持待 Operator 决定；选择任一项需另记决策并补外发合规说明与验证。
- Q3 是能力事实声明与验收边界，不改变 ADR-001 决策 2 的默认禁出境原则。

## Revisit triggers

- Operator 配置具备 TTS / STT / 图像生成能力的模型服务 → 按「已配置 → 真实可用」路径重新验收相关 AC。
- Operator 明示同意启用 Edge TTS 或本地 Whisper → 另立决策记录并补验证。
- Operator 的模型服务能力变化（新增或移除视觉）→ 重新核对 M5 验收边界。
- 出现必须离线 / 本地提供语音或图像能力的交付要求 → 重新评估免费替代或本地模型方案。

## 关联

- 来源：DEV-33 评论 `01a2aba3-…`（Operator，2026-12-25 05:19Z）；`01a2aba5-…`（@trigger 口径，05:21Z）
- 验收：`docs/qa/m5b-acceptance-report.md`（Q3 口径、U-1 / U-2）· DEV-121 / DEV-120
- 实现：DEV-123（端点与能力开关，PR #103）、DEV-125（未配置态 UI，在办）
- 相关记录：[ADR-001](001-self-hosted-web-architecture.md)（决策 2 外发边界）
