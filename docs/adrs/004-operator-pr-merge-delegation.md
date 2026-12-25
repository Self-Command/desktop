# ADR-004: Operator 将 PR 审批与合并执行授予 NIGHTSHIFT（长期授权）

- **Date:** 2026-12-24 · **Status:** Accepted
- **Deciders:** Operator（hualuo9700）· **Informed by:** DEV-33 评论 `01a2a644-5c7b-7b3d-b866-80e758242a88`、`01a2a662-8312-7463-8c86-8daec7dfa8bd`、`01a2a70a-9281-7371-8401-9e1f5521e4dc`
- **Supersedes:** — · **Superseded by:** —
- **Issue:** DEV-33（父 issue）

## Context

团队宪章（`CLAUDE.md` §4 / §6）默认：**Operator 合并每个 PR**，agent 只开 PR 并给出 merge-ready 认证。2026-12-24 M2 阶段，合并队列停在「等 Operator 点击」（DEV-33 线程；如 PR #22 等待 Squash 按钮）。同日仓库保护设置按 Operator「按照推荐」调整为：required checks = `PR title lint` / `test (ubuntu-latest)` / `test (windows-latest)` / `web smoke (ubuntu-latest)`，`strict` + 线性历史 + 禁 force-push / 删分支，无必需审批（verified，GitHub branch protection，2026-12-25 查询）。

Operator 在 DEV-33 三次给出授权：

- 04:17Z「需要合并你给我合并」；
- 04:50Z「需要审批的你替我审批」；
- 07:53Z「需要合并的你自己合并，需要审批的你给我审批 按照最佳方案审批放行」。

## Decision

在本项目构建期（Operator 撤销前），Operator 将 PR 审批与合并执行授予 NIGHTSHIFT：@trigger 按「最佳方案」审批放行，@merge 在 **required checks 全绿**后执行 squash 合并并删分支；不得 force-push、不得绕过 checks、不得开启 auto-merge。仓库保护设置保持原样；Operator 仍可随时直接审阅、合并或撤销授权。

### 被否决选项与理由

| 选项 | 否决理由 |
|---|---|
| 维持「Operator 逐个合并」 | 合并队列反复停在等点击（M2 / M3 / M4 多次复现），并行开发被单点阻塞；Operator 已明确改为授权执行。 |
| 放宽保护设置换速度 | 不必要：阻塞点是点击而非 checks；保护设置保留，速度来自授权而非降质。 |

## Consequences

**Good**

- 合并队列不再依赖 Operator 在线；M2–M5 期间大量 PR 当日完成「checks 绿 → 合并」（如 PR #75、#83、#85、#106）。
- 保护约束仍在：strict checks、线性历史、禁 force-push / 删分支（verified）。

**Bad**（接受的代价）

- 合并前无人工 review 门（无必需审批）；只看 checks + @merge 就绪核对，缺陷遗漏风险由 @filter / 验收兜底。
- 与团队宪章文本冲突：`CLAUDE.md` §4 / §6 仍写「Operator 合并每个 PR」「no agent merges」；新读者会看到 agent 合并记录（是否更新宪章文本待 Operator 决定）。
- 授权依据只存在 DEV-33 线程；合并报告以「Operator 在 DEV-33 的长期授权」引用，若会话丢失则审计成本上升。

**Neutral**

- 逐单的「你替我合并」「批准你给我合并」属于本授权的重复确认，不构成新决策。

## Revisit triggers

- Operator 撤销授权，或要求恢复逐单点击合并 → 回到「Operator 合并」默认。
- 一次 agent 合并引发回归 / 事故，或进入发布签核阶段 → 重新评估审批门。
- 仓库保护设置或 required checks 变更 → 复核本授权的前提。
- 新贡献者 / 多账号协作 → 重新评估 required approvals。

## 关联

- 授权来源：DEV-33 评论 `01a2a644-…`（2026-12-24 04:17Z）、`01a2a662-…`（04:50Z）、`01a2a70a-…`（07:53Z）
- 相关记录：[ADR-001](001-self-hosted-web-architecture.md) · 宪章：`CLAUDE.md` §4 / §6 / §10
