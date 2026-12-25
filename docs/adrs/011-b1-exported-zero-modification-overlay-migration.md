# ADR-011: B-1 裁定 — `exported/` 零改动：5 个官方文件按原路径迁入 `overlay/`，`exported/` 还原上游 `5899658`（方案 A）

- **Date:** 2026-12-25 · **Status:** Accepted
- **Deciders:** Operator（hualuo9700）· **Ruling:** @trigger（DEV-145 代裁，Operator 授权）
- **Informed by:** DEV-145 终验报告（PR #135 `docs/qa/final-acceptance-report.md` §3 `AC-DEL-01` / `AC-DEL-10`、§7.1 B-1）· `docs/qa/final-evidence/exported-provenance.txt`
- **Supersedes:** — · **Superseded by:** —
- **Issue:** DEV-145（父 DEV-33）· **Implementation:** @palette（PR 回链 DEV-145，待合）· **Approval source:** DEV-145 评论 `01a2ad39-c9d3-75c1-96d4-395938540e91`（2026-12-25T12:42:55Z，Operator「批准你给我裁决」授权 @trigger 代裁；裁定记录 `01a2ad3b-32b2-7d6d-8791-02d57deeadd6`，12:44:27Z）

## Context

终验（DEV-145，被验 main `0f37abf`）发现：`apps/companion/exported/` 有 5 个官方文件被 PR #29（DEV-56，`51b0ab1`）与 PR #41（DEV-55，`a74db5c`）直接修改；相对上游 `bilimind/desktop` 的 merge-base `5899658` 为 5 文件 **+61/−20**（无增删文件）：

- `app/companion/checks.ts`
- `app/companion/types.ts`
- `app/composables/useNodePlayer.ts`
- `app/pages/app/check.vue`
- `app/sandbox/runner.worker.ts`

改动内容（verified，PR #135 报告 §7.1）：作答当场回显、单批次 check（`useNodePlayer.ts` / `check.vue` / `checks.ts`）、QuickJS dispose UAF（`runner.worker.ts`）、`moved_days` 字段声明（`types.ts`）。这 5 处改动无书面例外授权、无 ADR 记录，也没有 AGPL §5(a) 修改声明；违反 DEV-33 §2、ADR-001「不修改 `exported/`」、RFC-0001 C1 与 PRD G4「未授权改动数 = 0」，使 AC-DEL-01 / AC-DEL-10 停在部分通过（verified，`docs/qa/final-evidence/exported-provenance.txt`：`git diff 5899658 HEAD -- apps/companion/exported`）。

决策前两个真实选项：

- **A — 迁入 overlay 并还原**：5 文件当前内容按原路径放入 `apps/companion/overlay/…`，`apps/companion/exported/` 对应文件还原为上游 `5899658`。
- **B — 追认修改**：Operator 书面追认；@index 记 ADR 修改 ADR-001 的 `exported/` 零改动口径；5 文件补 AGPL §5(a) 修改声明；同步更新架构 C1 / PRD G4 口径。

## Decision

采用方案 A：5 个官方文件的当前内容按原路径迁入 `apps/companion/overlay/`（`apps/companion/scripts/merge.mjs` 先拷 `exported/` 再拷 `overlay/`，同名文件 overlay 胜），`apps/companion/exported/` 的 5 个文件还原为上游 `5899658` 原样。不改变产品逻辑；`exported/` 恢复零改动，ADR-001 / RFC-0001 C1 / PRD G4 口径维持不变，5 文件不再需要 AGPL §5(a) 修改声明。

### 被否决选项与理由

| 选项 | 否决理由 |
|---|---|
| **B 追认（改 ADR-001 + AGPL 声明）** | 永久放宽「官方 UI 零改动」不变量（ADR-001 / RFC-0001 C1 / PRD G4）；上游同步时 5 个修改点仍会被覆盖；还须补 AGPL §5(a) 修改声明并长期维护。 |
| **不裁定、维持现状** | 违反 DEV-33 §2 与架构固定约束，AC-DEL-01 / AC-DEL-10 保持部分通过；无授权记录即无例外。 |

## Consequences

**Good**

- `exported/` 回到上游 `5899658` 原样（零改动），守住 ADR-001 / RFC-0001 C1 / PRD G4 与 DEV-33 §2；上游同步不再冲突。
- 5 个改动点改由 overlay 同路径覆盖（`merge.mjs` 既定机制生效），无须在官方文件上加 AGPL 修改声明。

**Bad**（接受的代价）

- 5 个 overlay 文件成为长期上游漂移点：上游修改同路径文件时需人工核对/合入。
- 需要一次实现（@palette：迁移 + 还原 `exported/`）并复跑 `pnpm typecheck`、`pnpm test`、`e2e-m2a` / `e2e-m3a` / `e2e-m3b`；@filter 复验后更新终验报告（AC-DEL-01 / AC-DEL-10 → 通过）。
- PR #29 / #41 直接修改 `exported/` 的历史仍留在 git 历史；本 ADR 是唯一裁定记录。

**Neutral**

- 这 5 个路径在 `overlay/` 下此前不存在，无覆盖冲突（verified，分支 `66c0c2a` 核对）。
- 迁移不改产品行为：合并产物与迁移前一致（overlay 同路径文件覆盖 exported）。

## Revisit triggers

- 上游 `bilimind/desktop` 在 `5899658` 之后修改这 5 个文件 → 迁移 overlay 时按上游差异复核并同步。
- 迁移或复验发现合并结果与迁移前行为不一致 → 回退并重新裁定。
- 需要修改 `exported/` 本身才能修复问题 → 重新评估方案 B 并另立 ADR。

## 关联

- 终验与 B-1 详述：`docs/qa/final-acceptance-report.md` §3（AC-DEL-01 / AC-DEL-10）、§7.1 B-1（PR #135）· 证据：`docs/qa/final-evidence/exported-provenance.txt`
- 实现：@palette（DEV-145 裁定路由；PR 回链 DEV-145）· 复验：@filter（B-1 修复合入后更新终验报告）
- 相关记录：[ADR-001](001-self-hosted-web-architecture.md)（自托管架构与「不修改 `exported/`」）· [RFC-0001](../rfcs/0001-self-hosted-web-architecture.md) C1 · PRD G4
