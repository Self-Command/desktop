# ADR-006: 跨设备并发写策略 — 文档 CRDT 合并、行字段级合并、同字段后写胜（R4）

- **Date:** 2026-12-24 · **Status:** Accepted
- **Deciders:** Operator（hualuo9700）· **Ruling:** @wire（DEV-76 · R4）
- **Informed by:** [`docs/product/m3a-ac-rulings.md`](../product/m3a-ac-rulings.md) §9（R4，PR #56）
- **Supersedes:** — · **Superseded by:** —
- **Issue:** DEV-76（父 DEV-53；实现 DEV-67）· **Approval source:** DEV-76 评论 `01a2a881-70b3-7cd1-a19e-b9caa7e7912d`（2026-12-24 14:43Z，Operator「接受」）

## Context

AC-DATA-03 原文要求并发编辑「冲突按明确定义策略处理且结果可见、可恢复，不静默覆盖」，而 DEV-33 §8 原文只要求「不出现数据分裂、重复、丢失或不同步」。D-5 修复（DEV-67 / PR #38）把行写改为字段级 PATCH（`overlay/app/companion/row-patch.ts` `editFields`；服务端 `rows.ts:209-231` `updateRow` `{...row, ...fields}`）后，不同字段并发互不覆盖；剩余面是**同一行同一字段**并发：到达顺序后写胜，无版本校验 / 409 / 冲突提示 / 行历史 UI。

决策前两个真实选项：① 接受该策略为「明确定义策略」，把 AC 措辞收窄回 DEV-33 §8 语义；② 新增严格冲突协议（版本前置条件 → 409 +「保留我的 / 采用另一台」冲突 UI + outbox 冲突提示 + 行历史）。选项 ② 的最小规格保留在 `m3a-ac-rulings.md` §9.9。

## Decision

接受「文档正文与白板经 Yjs CRDT 合并 + 行字段字段级合并（不同字段互不覆盖）+ 同一行同一字段并发按到达顺序后写胜（重新操作恢复）」为 AC-DATA-03 的「明确定义策略」；**不新增**版本校验 / 409 / 合并 UI / 冲突提示 / 行级历史 UI。按对象口径见 `m3a-ac-rulings.md` §9.5（含删除拒绝旧副本重建、卡片复习按 `reviewed_at` 只接受较新复习、课时 `time_spent_seconds` 服务端累加）。同步修订 AC-DATA-03 措辞与 `docs/architecture/self-hosted-web.md:137`（行级后写胜 → 文档 CRDT + 行字段级合并 + 同字段到达序后写胜）。

### 被否决选项与理由

| 选项 | 否决理由 |
|---|---|
| ② 严格冲突可见、可恢复（§9.9） | 需新增同步协议：触及全部行写路径、离线 outbox 重放、每个官方写交互的失败分支，并在官方 UI 上新增非官方冲突交互（DEV-33 §2）；单用户自托管，同字段并发只发生在 ≤60s 同步窗口或离线时同一字段改两次，恢复 = 重做一次，成本不成比例。 |
| 不裁定、维持 AC 字面「不静默覆盖」 | 行路径无版本机制，AC-DATA-03 无法收敛，验收长期停在「部分通过」。 |

## Consequences

**Good**

- 不引入新同步协议、不改 `exported/`、不加非官方 UI；两设备在下次同步（focus / online / ≤60s）或刷新后收敛为同一最终值，无副本 / 重复。
- 既有保护兜底：期限 `TRACKED` 字段保留 `sources` 变更记录（from / to）；卡片按 `reviewed_at` 时间序；课时时长累加；删除胜出（旧副本 PATCH 404 → POST 409 `This was deleted.` 并回滚）。
- 文档正文与白板并发编辑零丢失（Yjs CRDT + 追加式 `item_updates` 日志）。

**Bad**（接受的代价）

- 同一行同一字段的并发写入**静默保留最后一次到达的值**：没有通知、没有行历史；被覆盖的值只能由用户重新操作恢复。
- AC-DATA-03 措辞被收窄（去掉「不静默覆盖」对同字段行元数据的字面要求）。
- 若未来要求多用户协作、冲突提示或行级时间线 → 需按 §9.9 重做。

**Neutral**

- 判定口径与 6 条 @filter 判据见 `m3a-ac-rulings.md` §9.7；M5-B `AC-HOST-01` 已按 R4 口径判通过。
- `docs/product/` 中 R4 的「Operator 待确认」标注已由 @wire 在 PR #136 同步为「Operator 已接受（2026-12-24，DEV-76）」（verified，PR #136 diff：`bilimind-self-hosted-web-acceptance-criteria.md` R4 行 / Operator 确认记录 / AC-DATA-03 行；`m3a-ac-rulings.md` §0 / §6 / §9；docs-only；本记录写入时 PR #136 open，合入后 main 生效）；以本 ADR 与 DEV-76「接受」为准。

## Revisit triggers

- Operator 改判严格冲突可见 / 可恢复 → 按 `m3a-ac-rulings.md` §9.9 路由 @valve + @palette。
- 真实多设备使用中出现同字段并发覆盖造成可感知损失（用户反馈、缺陷）→ 重新评估通知或版本校验。
- 需求扩展到多用户 / 实时协作 / 行级历史 → 重新评估策略。
- 删除被旧副本复活、文档并发丢内容或两设备不收敛 → 本裁定对该情形作废（§9.11 kill criteria）。
- 出现「≤60s 同步窗口 + 同一人」之外的实际并发场景（如自动化写入）→ 重新评估。

## 关联

- 裁定全文：[`docs/product/m3a-ac-rulings.md`](../product/m3a-ac-rulings.md) §9（R4）· AC 文档 `AC-DATA-03` · 架构：[`docs/architecture/self-hosted-web.md`](../architecture/self-hosted-web.md) §4-6
- DEV-76（PR #56，`9343d11`）· DEV-67 / PR #38（D-5 字段级 PATCH）· DEV-53（M3 验收 A）· 验收：`docs/qa/m5b-acceptance-report.md` `AC-HOST-01` · 产品文档同步：PR #136（@wire，docs-only）
- 相关记录：[ADR-001](001-self-hosted-web-architecture.md)
