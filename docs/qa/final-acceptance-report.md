# 最终交付验收报告 — AC-DEL-01..13、AC-MET-02 与全量 AC 汇总矩阵（DEV-145）

- **日期**：2026-12-25（首轮终验 `2026-12-25T11:03:50Z`–`12:17:55Z`，被验 `0f37abf`，结论「有 blocker（3 项）」；**收尾终复验** 被验 `2930188`，完成 `2026-12-25T14:12:48Z`）
- **验收人**：@filter（独立验收，未参与实现）
- **父 issue**：DEV-33 · 本单 DEV-145（Operator 已于 2026-12-25T13:50Z 置 `done`；本报告为收尾核对后的最终判定）
- **被验 SHA（产品 / 复跑终态）**：`2930188ccab35742d130746630d2c90b6962a96f`（2026-12-25T13:50:05Z 合入 PR #139 / B-1 方案 A；审计时点 13:51Z：open PR = 0）。**审计结束后** PR #140 合入 → 当前 main head `6f4340cc53ebf05b9d213ce08b41e2fbe904ad94`（仅 `.github/workflows/ci.yml`：`e2e-final-del` 接入 web smoke；产品代码与 `2930188` 零差异；本报告 PR 创建前 open PR = 0）；本报告 PR 基于 `6f4340c`。
- **历史分层（verified，`git log`）**：`cdc4ec2`（首轮起点）→ `1ce009d`（#127）→ `1d14d1e`（#130）→ `3f3bf0a`（#125）→ `7d9e6f2`（#113）→ `0f37abf`（#131；首轮终验）→ `d4bb582`（#134）→ `f538ecb`（#132）→ `72b80a0`（#133）→ `eb8fc18`（#138）→ `119d977`（#137）→ `dde22d1`（#136）→ `4e3b4ab`（#135）→ **`2930188`**（#139，最终）。按 SHA 分层的复跑见 §2。
- **上游基准**：`bilimind/desktop` 的 `main` = `5899658b5b9251c9a1b349f6f52781d9d9c266fd`（= fork `merge-base`）；**`git diff 5899658 2930188 -- apps/companion/exported` 为空**（729 文件，0 增 / 0 删 / 0 改）
- **AC 口径**：`docs/product/bilimind-self-hosted-web-acceptance-criteria.md`（main，含 R1–R8、R3a/R3b/R4/R6b/R7 的 Operator 确认记录、ADR-009、DEV-122 D4）：**193 条 AC**（179 条属切片验收报告矩阵 + AC-DEL-01..13 + AC-MET-02）
- **环境**：Windows 11 Pro for Workstations 10.0.26200 · Node v24.22.2 · pnpm 10.18.1 · Chrome（playwright-core 1.64.1，headless）· 本地 OpenAI 兼容 fake provider（零花费、零外网）· **Docker daemon 不可用**（`docker info` → Docker Desktop unable to start）· 无 Operator 真实 provider key
- **构建对象**：`apps/web/dist/main.cjs`（5,354,186 B / 5229 KB，`2930188` 构建）+ `dist/folder-worker.cjs`（5,598,482 B）+ `pnpm --filter @bilimind/web spa` 生成的 SPA（`apiBase=/api`）；`merged/` 中 5 个迁移文件与迁移前导出内容一致（§7.1）
- **纪律**：结论基于本机真实运行（§2），不采信报告自述；在途未合项不计通过；测试侧修复 T-1/T-2 与首轮失败日志保留可核（§7.4）。

## 结论

**可交付（无 blocker）** —— 在最终 main `2930188` 上重建并独立复跑，功能面与交付面全部通过；首轮终验的 3 项 blocker 均已关闭并有可复核证据（§1.1、§7）：

| 首轮 blocker | 终态 | 关闭证据 |
|---|---|---|
| **B-1** `exported/` 5 文件被 PR #29/#41 直接修改 | **已关闭（方案 A）** | Operator 授权 @trigger 代裁（`01a2ad39` → `01a2ad3b`）；PR #139 `2930188`：`exported/` 还原上游 `5899658`，5 文件迁入 `overlay/`（blob == 迁移前 exported）；ADR-011 Accepted；重建复跑通过 → **AC-DEL-01 / AC-DEL-10 转「通过」** |
| **B-2** DEV-146 演练记录未合 | **已关闭** | PR #132 合入 `f538ecb`：`docs/runbooks/drills/2026-12-25-final-delivery-drill.md`（Node 干净部署、备份/恢复同/新环境、v2→v3 升级、`schema_newer`/旧版恢复回滚）；runbook/self-hosting/README 索引已更新 → **AC-DEL-11 / AC-SU-12 转「通过」**（Docker 级仍如实 unknown，获取方式见 §8；与记录 §13 互链） |
| **B-3** R3a/R6b 待确认 + R3b/R4 标注不一致 + ADR Proposed | **已关闭** | PR #136 `dde22d1`：AC 文档同步 R3b/R4 确认并写入 R3a/R6b/R7 确认（`docs/product` 中「Operator 待确认」= 0）；PR #137 `119d977`：ADR-002/005/007 → Accepted，ADR-003 修正，新增 ADR-011（B-1 方案 A） |

**全量 193 条 AC 终判**：**通过 188 · 部分通过 1（`AC-HOST-11`，7/9 通过 + 2 unknown）· accepted unknown 3（`AC-SRC-08/13`、`AC-HOST-05`）· unknown 1（`AC-SU-14` 真机 HTTPS）· 待复跑 0**。功能面与本轮复跑未发现阻塞缺陷；非阻塞遗留：ADR-009 真实 TTS/STT/图像生成与真实视觉调用 unknown、DEV-100（backlog，`/api/materials` 非 UI 死路径）、DEV-146 的 Docker 级演练项未知（§6）。

## 1. 被验对象、关闭记录与 delta

### 1.1 Blocker 关闭记录（首轮 `0f37abf` → 最终 `2930188`）

| 首轮项 | 处置 | 复核（本轮，verified） |
|---|---|---|
| **B-1** | Operator 「批准你给我裁决」（`01a2ad39`，12:42:55Z）授权 @trigger 代裁；裁定 `01a2ad3b`（12:44:27Z）→ 方案 A：5 文件当前内容按原路径迁入 `apps/companion/overlay/`，`exported/` 还原上游 `5899658`；@palette PR #139（`2930188`，13:50:05Z）；@index 记 ADR-011（Accepted） | `git diff --stat 5899658 2930188 -- apps/companion/exported` 为空（0 增/0 删/0 改；729 文件）；5 文件 `overlay` blob == 迁移前 `exported`（`0f37abf`）：`checks.ts` `0fe8b8a1…`、`types.ts` `f6067227…`、`useNodePlayer.ts` `15c614d9…`、`check.vue` `f77b4fb4…`、`runner.worker.ts` `cbe6e328…`；`merged/` 中 5 文件 LF 归一后与迁移前导出一致、工作树 `overlay==merged`；`exported` 5 文件 == 上游。证据：`final-evidence/final-main-2930188/b1-exported-proof.txt`。功能复跑：§2（typecheck、pnpm test、e2e-m2a、e2e-m3a、e2e-m3b、e2e-final-del、e2e-m4a 等）全部通过 → **AC-DEL-01 / AC-DEL-10 转通过** |
| **B-2** | @merge PR #132 合入 `f538ecb`：`docs/runbooks/drills/2026-12-25-final-delivery-drill.md` + runbook 修正（拼写、索引、示例）+ `self-hosting`/`README` 链接；DEV-146 → `done` | 演练记录在 main：被验 `1ce009d`，汇总表 10/10 步通过（干净 Node 部署 `verify.sh` 5/5 + Edge 登录；备份默认无密钥；同环境恢复；全新环境恢复 ×2；v2 `5d42499` → v3 升级 + 迁移前快照；旧版 `schema_newer` 拒绝 + 旧版恢复备份回滚；定向测试 35/35）；`Docker Compose/Caddy` 与 `rollback.sh` 仍如实 unknown（§8）。证据：`final-evidence/final-main-2930188/b2-drill-proof.txt` → **AC-DEL-11 / AC-SU-12 转通过**；与记录 §13 互链 |
| **B-3** | @wire PR #136 `dde22d1`（AC 文档同步 R3b/R4 确认；R3a/R6b/R7 确认，来源 `01a2ad39` / 裁定 `01a2ad3b`）；@index PR #137 `119d977`（ADR-002/005/007 → Accepted，ADR-003 修正，新增 ADR-011） | `git grep "Operator 待确认" -- docs/product` = **0**；AC 文档确认记录含 R3b（DEV-70 `01a2a853`）、R4（DEV-76 `01a2a881`）、R3a/R6b/R7（`01a2ad39`）；`docs/adrs/README.md`：ADR-002/005/007/011 Accepted；ADR-006 仅留一条历史说明（信息性，非待确认）。证据：`final-evidence/final-main-2930188/b3-ac-adr-proof.txt` |

### 1.2 Delta `0f37abf → 2930188`（按需复跑并写明）

| PR | 合入 SHA | 变更 | 本轮复验 |
|---|---|---|---|
| #134（DEV-116） | `d4bb582` | overlay `AttachMenu.vue` z-index + `Modal.vue` Esc 处理；`e2e-m4a` 增 3 项 DEV-116 检查 | `e2e-m4a` 64/64 PASS（含 DEV-116 3 项）；`e2e-m5a` 68/68 PASS（dialog/audit） |
| #132（DEV-146） | `f538ecb` | 最终演练记录 + runbook/索引/示例修正（docs-only） | 文档核对 + 互链（§1.1 B-2） |
| #133（DEV-144） | `72b80a0` | overlay `Transcript.vue`：capabilities 门控前不渲染、保存失败焦点 | `e2e-dev144` 23/23 PASS；`e2e-m5b` 78/78 PASS |
| #138（DEV-144 守卫） | `eb8fc18` | `e2e-dev144-transcript-nits.mjs` + `ci.yml` 新增该步 | 该脚本本轮在 `2930188` 实跑 23/23 PASS；`ci.yml` 已含该步 |
| #136（DEV-145） | `dde22d1` | AC 文档确认同步（docs-only） | §1.1 B-3 核验 |
| #137（DEV-145） | `119d977` | ADR 状态 + ADR-011（docs-only） | §1.1 B-3 核验 |
| #135（DEV-145） | `4e3b4ab` | 本终验报告 + 证据 + `e2e-final-del.mjs` + T-1/T-2 入 main | 本报告基线与 §2 复跑 |
| #139（DEV-145 B-1） | `2930188` | 5 文件迁入 overlay + `exported/` 还原上游（overlay-only，不改产品逻辑） | §1.1 B-1 + §2 全套复跑 |

### 1.3 时间线（UTC）

| 步骤 | 时间 |
|---|---|
| 首轮审计开始（`cdc4ec2`）→ 首轮终验完成（`0f37abf`） | `11:03:50Z`–`12:17:55Z` |
| Operator 授权代裁 B-1/B-3（`01a2ad39` / `01a2ad3b`） | `12:42:55Z` / `12:44:27Z` |
| PR #132 / #133 / #134 / #136 / #137 / #138 依次合入 | `12:47Z`–`13:22Z` |
| PR #135 → #139 合并（main `2930188`；open PR = 0） | `13:40:12Z` / `13:50:05Z` |
| 收尾终复验：重建 + 复跑（`2930188`） | `13:52Z–14:12Z` |
| 报告更新完成 | `2026-12-25T14:12:48Z` |
| PR #140 合入 → main `6f4340c`（CI-only：`e2e-final-del` 接入 `web smoke`） | `14:03:55Z`（22:03:55+08:00） |

### 1.4 已知环境限制（如实标注）

- Docker daemon 不可用（`docker info` → Docker Desktop unable to start）：Docker Compose/Caddy HTTPS、镜像级升级与 `rollback.sh` 未实测；由 DEV-146 演练记录（`f538ecb`，被验 `1ce009d`；Node 路径 + 旧版恢复备份回滚）互证；Docker 级项保持 unknown 并写明获取方式（§8）。
- 无 Operator 真实 provider/第三方账号：AI 与第三方集成按各切片既有口径以 fake provider / mock 验证；真实服务项为 unknown（§8）。
- 未访问 bilimind.com 官方实站（无账号）：以仓库 `exported/` 与 AC 裁定（PRD §7）为基线（Q1 既有 unknown）。

## 2. 终验复跑结果（最终 main `2930188`）

> 全部在 `2930188` 上重建后实跑（`main.cjs` 5,354,186 B；SPA 重建）。日志：`docs/qa/final-evidence/final-main-2930188/logs/`。首轮分层记录（`cdc4ec2` / `1d14d1e` / `7d9e6f2` / `0f37abf`）保留于 §2.2 与 `docs/qa/final-evidence/`。

### 2.1 最终 head 复跑（`2930188`）

| # | 检查 | 命令 | 结果 | 日志 |
|---|---|---|---|---|
| 1 | 类型检查 | `pnpm typecheck` | 6 包全部 Done，exit 0 | `final-main-2930188/logs/typecheck.txt` |
| 2 | 全量单测 | `TZ=UTC pnpm test` | exit 0：core 58 · player 73 · engine 224 passed / 3 skipped · cli 12 · companion 327 · web 319（0 failed，0 expected fail） | `final-main-2930188/logs/pnpm-test.txt` |
| 3 | Web host 冒烟 | `node apps/web/test/smoke.mjs` | 13/13 PASS | `.../logs/smoke.txt` |
| 4 | M1 E2E | `e2e-m1.mjs`（strict） | 30/30 PASS | `.../logs/e2e-m1.txt` |
| 5 | M2-A E2E | `e2e-m2a.mjs`（strict） | 44/44 PASS | `.../logs/e2e-m2a.txt` |
| 6 | M2-B 对话 E2E | `e2e-m2-chat.mjs`（strict，`M2_SCREENSHOTS=0`） | 122/122 PASS | `.../logs/e2e-m2-chat.txt` |
| 7 | M3-A E2E | `e2e-m3a.mjs`（strict） | 146/146 PASS | `.../logs/e2e-m3a.txt` |
| 8 | M3-B E2E | `e2e-m3b.mjs`（strict，`M3B_SCREENSHOTS=0`） | 首跑 163 PASS / 1 FAIL（日历 Peek 超时，T-3 测试时序竞争，§7.4）；**复跑 165/165 PASS** | `.../logs/e2e-m3b.txt`（首跑）、`e2e-m3b-rerun1.txt`、`e2e-m3b-rerun2.txt` |
| 9 | 终验全流程 E2E（AC-DEL-07/08） | `e2e-final-del.mjs`（strict） | **37/37 PASS**（桌面 1440×900 + 手机 390×844 各一轮完整流程） | `.../logs/e2e-final-del.txt`、截图 `.../del07/` |
| 10 | M4-A E2E（含 DEV-116 3 项） | `e2e-m4a.mjs`（strict） | 64/64 PASS | `.../logs/e2e-m4a.txt` |
| 11 | DEV-144 回归守卫 | `e2e-dev144-transcript-nits.mjs`（strict） | 23/23 PASS | `.../logs/e2e-dev144.txt` |
| 12 | M5-A E2E + **AC-UI-07 全站控件审计** | `e2e-m5a.mjs`（strict；`M5A_EVIDENCE_DIR=.../final-main-2930188/ui07`） | 68/68 PASS；审计 JSON：33 路由 / 1595 可交互控件 / 12 内部链接 / 断链 0 / stub 文案 0 | `.../logs/e2e-m5a.txt`、`final-main-2930188/ui07/ui07-audit.json` |
| 13 | M5-B E2E | `e2e-m5b.mjs`（strict，`M5B_SCREENSHOTS=0`） | 78/78 PASS | `.../logs/e2e-m5b.txt` |
| 14 | B-1 来源/基线核验 | `git diff 5899658 2930188 -- apps/companion/exported` + overlay blob 比较 + `merged/` 比较 | diff 空（0/0/0）；5 文件 overlay blob == 迁移前 exported、`exported` == 上游；`merged/` 内容一致 | `final-main-2930188/b1-exported-proof.txt` |
| 15 | B-3 文档/ADR 核验 | `git grep "Operator 待确认" -- docs/product` + ADR Status | `docs/product` 0 命中；ADR-002/005/007/011 Accepted | `final-main-2930188/b3-ac-adr-proof.txt` |
| 16 | B-2 演练记录核验 | 记录路径/汇总/互链 | `docs/runbooks/drills/2026-12-25-final-delivery-drill.md` 在 main（`f538ecb`）；10/10 步通过；runbook/self-hosting/README 已链 | `final-main-2930188/b2-drill-proof.txt` |
| 17 | 出站审计 | `e2e-final-del` host 外发日志 + 浏览器断言 | host 仅 `api.deepseek.com`（fake provider）；浏览器 0 外部请求；0 `bilimind.com` | `.../logs/e2e-final-del.txt` |

### 2.2 首轮分层复跑记录（保留为历史证据，详见证据目录）

- 首轮（`cdc4ec2` → `0f37abf`）：`e2e-m1` 30/30、`smoke` 13/13、`e2e-m2a` 44/44、`e2e-m2-chat` 122/122、`e2e-m2-nonchat-ai` 23/23、`e2e-m3a` 146/146、`e2e-m3a-defects` 10 FIXED、`e2e-m3a-u2` 10/10、`e2e-m3b` 165/165、`e2e-m4a` 61/61（后于 `7d9e6f2` 复跑）、`e2e-m4-settings` 80/80、`e2e-m4b` 113/113、`m4b-export-ui-probe` 77/77、`e2e-m4b-storage-paths` 26/26、`offline-open` 14/14、`e2e-m5a` 68/68、`e2e-m5b` 78/78、`e2e-d9-consent` 75/75、`e2e-dev110` 26/26、`e2e-dev112` 28/28、`e2e-final-del` 37/37；`pnpm typecheck` ✓、`pnpm test`（0f37abf：core 58 / player 73 / engine 224+3 skipped / cli 12 / companion 327 / web 319）；文档 Node 部署路径 `verify.sh` 5/5×2 + `backup.sh`/`restore.sh`；DEV-113 F-1/F-2 修复复现。
- 证据：`docs/qa/final-evidence/logs/`（首轮各 head 日志）、`docs/qa/final-evidence/exported-provenance.txt`（首轮 exported 改动 repro，保留为 B-1 历史记录）、`docs/qa/final-evidence/ui07/`（`1d14d1e` 审计）、`docs/qa/final-evidence/del07/`（`1d14d1e` 截图）。

## 3. AC-DEL-01..13 逐条判定（被验 SHA `2930188`）

| AC | 判定 | 证据 / 实际结果 | 备注 |
|---|---|---|---|
| **AC-DEL-01** 基于官方仓库、沿用 `exported/` 的交付物 | **通过** | verified：fork `parent=bilimind/desktop`，merge-base `5899658`；`git diff 5899658 2930188 -- apps/companion/exported` 为空（729 文件、20 个 `/app/*` 路由 + `/sandbox`，0 增/0 删/0 改）；5 个历史改动文件以同路径 overlay 承载（blob == 迁移前 exported）；构建与全流程真实运行（§2）→ 移植的完整 Web 成品，非重制/桌面移植/静态原型 | 首轮 B-1 已按 Operator 裁定方案 A 关闭（ADR-011）；`exported/` 零改动恢复 |
| **AC-DEL-02** 官方全部页面/路由/入口/交互存在（`AC-UI-01`） | **通过** | M1 §2 `AC-UI-01`；终验 `2930188`：`e2e-m1` 30/30 PASS、`e2e-m5a` AC-UI-07 33 路由 / 0 断链 / 0 404 / 0 空白 | D4：非 exported 的 hosted 路由按基线不新造，优雅 not-found |
| **AC-DEL-03** 单用户学习功能真实可用 | **通过** | `AC-HOME/CRS/CRT/CHAT/NOTE/BRD/PRC/PLN/SRC/EXP/SET` 共 115 条：全部 P0 通过；`AC-CRT-13` 按 ADR-009 通过（未配置态）；`AC-SRC-08/13` 为 accepted unknown（P1）；`AC-SRC-04/AC-NOTE-09/11` 已复验通过（#125 `3f3bf0a`） | R3a / R6b / R7 已获 Operator 确认（`01a2ad39` / `01a2ad3b`）；R3b / R4 确认记录已同步（#136）；ADR-009 真实能力 unknown（§8） |
| **AC-DEL-04** 全部 AI 功能真实可用并能保存 | **通过（ADR-009 边界）** | `AC-AI-01..20`：文本对话/建课生成/改写/判分/笔记动作/闪卡/测验/白板/可视化/视觉协议全部经 fake provider 实测落盘并可重开编辑；`AC-AI-12/14/15` 未配置态「原因+重试+设置链接」通过、配置态协议与 UI 以 fake provider 通过 | 按 ADR-009：真实 TTS/STT/图像生成与真实 Operator 视觉调用为 unknown（§8）；不声称真实可用；未用官方服务（AC-DEL-08） |
| **AC-DEL-05** 白板单用户功能真实可用并持久保存 | **通过** | M3-A §2 `AC-BRD-01..10` 全通过（含 R1 荧光笔/直线、AI map/retry、两设备 CRDT）；`2930188` 复跑 `e2e-m3a` 146/146 PASS | — |
| **AC-DEL-06** 搜索/导入/第三方/导出/备份恢复真实可用 | **通过** | M4-A 14 通过 + 3 accepted unknown；M4-B 25/25；`2930188`：`e2e-m4a` 64/64 PASS、`e2e-m5a` 68/68 PASS；历史 head：`e2e-m4b` 113/113、probe 77/77、storage 26/26、offline-open 14/14（0f37abf→`2930188` 未触及导出/备份路径；`merged/` 等价） | `AC-SRC-10` 按 R8 收窄（Operator 已批准）；3 条 P1 accepted unknown；`AC-SRC-04` F-1/F-2 已修复复验 |
| **AC-DEL-07** 电脑 + 手机各完整走通端到端流程 | **通过** | `apps/web/test/e2e-final-del.mjs` 于 `2930188`：**37/37 PASS**（桌面 1440×900 与手机 390×844 各独立完整流程：登录 → 聊天起草并确认建课 → 生成/学课时 → 4 题检查 4/4 → 复习闪卡 → 笔记（标题+正文自动保存）→ 白板放置便签并落盘 → 新建任务并刷新保留 → 日历周/月视图 → Ctrl+K 搜索定位到笔记 → Markdown 导出下载 → Full backup zip 下载）；全程 0 外部请求、0 页面错误、0 意外控制台错误、无失败 API | 证据：`final-main-2930188/logs/e2e-final-del.txt`；截图 `final-main-2930188/del07/{desktop,phone}-*.png` |
| **AC-DEL-08** 数据自控、0 官方业务请求 | **通过** | `e2e-final-del`：浏览器 0 外部请求；host 外发仅 `api.deepseek.com`（fake provider，0 `bilimind.com`/官方域）；各 E2E 均断言 0 外部请求；M1 `AC-SU-04..07` + egress guard；数据位于 `BILIMIND_DATA_DIR` | 真实 provider 调用走 Operator 自配 key；未接触官方账号/额度 |
| **AC-DEL-09** 全站无假按钮/占位/模拟/未说明缺失 | **通过（附非阻塞未知）** | `2930188`：`e2e-m5a` AC-UI-07 重跑：33 路由 / 1595 可交互控件 / 12 内部链接 / 断链 0 / stub 文案 0；9 个 Settings 标签、主题、Activity/Mark all read、Ctrl+K 搜索、Integrations 筛选与诚实状态、AI capabilities 4 行状态+开关（无假成功）；三端视口无溢出/空白；`e2e-final-del` 无假控件 | DEV-138（#131）、DEV-116（#134）、DEV-144（#133/#138）已修并合入；仅余 DEV-100（backlog，`/api/materials` 404 死路径，非 UI）与 D4 优雅 not-found；非「未说明缺失」 |
| **AC-DEL-10** 许可与来源合规 | **通过** | `LICENSE` AGPL-3.0；根/`apps/web`/`apps/companion` `package.json` `AGPL-3.0-only`；`Dockerfile:35-36` 复制 LICENSE/README；登录页/About 声明 non-official 并保留上游链接与 AGPL-3.0；README「Self-hosted BiliMind Web (this fork)」明示来源 | `exported/` 已还原上游（0 修改官方文件 → 无需 AGPL §5(a) 官方文件修改声明）；B-1 关闭 |
| **AC-DEL-11** 干净环境按文档部署/配置/升级/备份恢复 | **通过** | DEV-146 演练记录（`docs/runbooks/drills/2026-12-25-final-delivery-drill.md`，`f538ecb`）实测：干净 Node 部署 `verify.sh` 5/5 + 浏览器登录、备份/恢复（同环境 + 全新环境 ×2）、v2→v3 升级与回滚；本机另按 `docs/self-hosting.md` 方式 B 实测 `verify.sh` 5/5 ×2 + `backup.sh`/`restore.sh`（`deploy-path-verify.txt`）；M5 文档 PR #113 已合 | **Docker 级仍如实 unknown**（Docker daemon 不可用：Compose+Caddy、`rollback.sh --to-image`；获取方式见 §8）；演练记录 §13 互链见 §7.2 |
| **AC-DEL-12** 验收证据完整 | **通过** | 本报告 §3–§5 + 9 份切片报告 + `final-main-2930188/`（日志、B-1/B-2/B-3 proof、`ui07-audit.json`、`del07/` 截图）+ 首轮 `final-evidence/`（历史日志、`exported-provenance.txt`、`deploy-path-verify.txt`、`dev113-repro-*.txt`） | 全部 193 条有终判与证据；unknown 均附获取方式（§8） |
| **AC-DEL-13** 所有完成声明基于真实运行，无伪造 | **通过** | 在 `2930188` 上独立复跑 §2 全部套件并对照报告/裁定声明；抽查 B-1 exported/overlay/merged 等价、B-2 演练记录、B-3 AC/ADR、UI-07 审计重跑、DEV-113 修复前后复现；首轮发现并修复 2 处测试侧守卫（T-1/T-2），本轮记录 1 处测试侧偶发（T-3，复跑通过） | 未发现伪造测试结果或仅凭代码推断通过；首轮 B-1 记录与最终关闭证据均保留 |

**AC-DEL 计数**：通过 **13** · 部分通过 0 · 待复跑 0。

## 4. AC-MET-02：切片/版本矩阵齐备性与 unknown 汇总

**判定：通过**（本报告给出最终 main `2930188` 的全量 193 条矩阵与各切片复跑证据；无未记录项）。

### 4.1 切片验收报告矩阵

| 切片 | 报告 | 条数 | 报告终判 | 终验复跑（`2930188` 本轮；其余为历史 head，注于备注） |
|---|---|---|---|---|
| M1 | [`m1-acceptance-report.md`](m1-acceptance-report.md) | 26 | 通过 24 · unknown 2（AC-SU-12、AC-SU-14） | `e2e-m1` 30/30 PASS、`smoke` 13/13 PASS、`e2e-final-del` 37/37 PASS；**AC-SU-12 经 DEV-146 记录互证转通过**，AC-SU-14 保持 unknown |
| M2-A | [`m2a-acceptance-report.md`](m2a-acceptance-report.md) | 23 | 通过 23 | `e2e-m2a` 44/44 PASS |
| M2-B | [`m2-acceptance-report-b.md`](m2-acceptance-report-b.md) | 21 | 通过 21 | `e2e-m2-chat` 122/122 PASS；`e2e-m2-nonchat-ai` 23/23（`cdc4ec2`，该路径未变） |
| M3-A | [`m3a-acceptance-report.md`](m3a-acceptance-report.md) | 24 | 通过 24 | `e2e-m3a` 146/146 PASS；`e2e-m3a-defects` 10 FIXED、`e2e-m3a-u2` 10/10（`cdc4ec2`/`1d14d1e`） |
| M3-B | [`m3-acceptance-report-b.md`](m3-acceptance-report-b.md) | 24 | 通过 24 | `e2e-m3b` 复跑 165/165 PASS（T-1 修复后；首跑 1 次 T-3 测试时序竞争，§7.4） |
| M4-A | [`m4a-acceptance-report.md`](m4a-acceptance-report.md) | 17 | 通过 14 · accepted unknown 3 | `e2e-m4a` 64/64 PASS（含 DEV-116 3 项） |
| M4-B | [`m4b-acceptance-report.md`](m4b-acceptance-report.md) | 25 | 通过 25 | `e2e-m4b` 113/113、probe 77/77、storage 26/26、offline 14/14（`7d9e6f2`；此后未改动导出/备份路径） |
| M5-A | [`m5a-acceptance-report.md`](m5a-acceptance-report.md) | 5 | 通过 5 | `e2e-m5a` 68/68 PASS；**AC-UI-07 审计重跑**：33 路由 / 1595 可交互控件 / 12 内部链接 / 断链 0 / stub 文案 0 |
| M5-B | [`m5b-acceptance-report.md`](m5b-acceptance-report.md) | 14 | 通过 13 · 部分通过 1（AC-HOST-11） | `e2e-m5b` 78/78 PASS；`e2e-dev144` 23/23 PASS；`e2e-m4-settings` 80/80（`1d14d1e`） |
| **合计** | — | **179** | 通过 173 · 部分 1 · accepted unknown 3 · unknown 2 | 本轮 179 条均有终验复跑或等价证明（明细见 §5） |

### 4.2 unknown / accepted unknown 汇总（含获取方式）

| # | 关联 AC | 事项 | 状态 | 获取方式 |
|---|---|---|---|---|
| U-1 | AC-SU-14 | 真机浏览器 + HTTPS 实例地址登录与主流程 | **unknown**（Docker 不可用；本轮未执行） | 启动 Docker → `docker compose up -d --build` 按 runbook 访问 `https://<domain>/login` 走登录/Today/设置/退出 |
| U-2 | AC-DEL-11、AC-SU-12、AC-DATA-07（Docker 级） | Docker Compose/Caddy 部署、镜像级升级、`rollback.sh --to-image` | **unknown**（Node 路径与旧版恢复备份回滚已由 DEV-146 记录实测通过 → AC-DEL-11 / AC-SU-12 按记录互证判通过） | Docker 可用时按 `docs/runbooks/self-hosted-web.md` §1/§5/§6 执行 `docker compose build && up -d`、`verify.sh https://localhost`、`rollback.sh --to-image <old> --restore <pre-upgrade.tar.gz>` |
| U-3 | AC-AI-19 备注、M2-A/B U-1、M3-A U-1、M3-B U-1、M4-B U-8 | Operator 真实 DeepSeek/OpenRouter key 下的输出质量、判分与计费对账 | **unknown**（无 key；不产生费用） | 在 Settings → AI key 录入真实 key，走建课/生成/改写/对话/检查，核对 Spending 账本与 provider 账单 |
| U-4 | AC-UI-02 备注（Q1）、M3-B U-3、M4-B U-5 | 与 bilimind.com 官方实站交接日对照 | **unknown**（无官方账号） | Operator 用官方账号只读对照；按 PRD §7 以 `exported/` 为基线 |
| U-5 | AC-AI-16 / AC-HOST-10 | 真实 Operator 视觉模型调用（读图） | **unknown**（实网；协议+UI 已用 fake 视觉 provider 全链路验证） | 配置读图模型后用课表照片与聊天附件各复跑一次 |
| U-6 | AC-AI-12/14/15、AC-HOST-07/08/09、AC-HOST-11 #9 | 真实 TTS / STT / 图像生成能力 | **unknown**（ADR-009：Operator 当前服务不具备）；未配置态「原因+重试+设置链接」全部通过；已配置路径 fake 验证 | 配置具备 `/audio/speech`、`/audio/transcriptions`、`/images/generations` 的兼容服务 → 开启能力开关 → 复验并更新 unknown |
| U-7 | AC-SRC-08、AC-SRC-13、AC-HOST-05 | 第三方真实账号连接（Classroom/Drive/Moodle/Telegram/邮箱） | **accepted unknown**（Operator 已接受为已知缺口：目前无账号，2026-12-25，DEV-86） | 账号就绪后按 M4-A §5 U-1..U-3 获取方式补验 |
| U-8 | AC-EXP-08、AC-DATA-08 | 真实 ENOSPC/磁盘损坏注入 | **unknown**（以目录拒写 + 合同体拦截代理） | Linux 小分区/配额制造 ENOSPC 复跑故障注入 |
| U-9 | AC-HOST-04、M4-B U-1 | 真实 Google/Apple/Outlook 日历客户端订阅 `.ics` | **unknown**（服务端 feed 与 ICS 抓取已验） | 在真实日历客户端「从 URL 添加」设置页链接，确认事件出现与旧链失效 |
| U-10 | AC-EXP-09 / AC-NOTE-10、M4-B U-4 | 真机 iOS/Android 打印/下载与手机其余导出格式 | **unknown**（390×844 Chromium 已验证 Markdown/离线页/`.ics`/全量备份下载） | 真机 Safari/Chrome 手测 |
| U-11 | AC-BRD-05/09、M3-A U-4 | 白板 Revision map 打开内容、Turn this board into notes | **unknown**（菜单存在 + 同通道；未单独打开断言） | 快速补测或复验时顺带执行 |
| U-12 | AC-CRT-13 / M5-B O-1 | 口语尝试/对话记录跨刷新持久化 | 非 AC 缺口（官方组件同为会话内状态）；产品增强候选 | 需 @wire 立项 |
| U-13 | DEV-100 | `DropBar` / `/api/materials` 死路径（非 UI） | `backlog`（非阻塞） | 按 DEV-100 单据处理 |
| — | R3a / R6b / R7 / R3b / R4 / R8 | 产品口径 Operator 确认 | **已确认**（`01a2ad39`/`01a2ad3b`；R3b DEV-70；R4 DEV-76；R8 DEV-86） | 已收口：AC 文档（#136）、ADR（#137） |

## 5. 全量 AC 汇总矩阵

### 5.1 按 AC 系列统计（193 条：验收报告矩阵 179 条 + 本报告 AC-DEL/AC-MET 14 条）

| AC 系列 | 条数 | 通过 | 部分通过 | accepted unknown | unknown | 待复跑 |
|---|---|---|---|---|---|---|
| AC-UI | 8 | 8 | 0 | 0 | 0 | 0 |
| AC-SU | 14 | 13 | 0 | 0 | 1 | 0 |
| AC-MET | 2 | 2 | 0 | 0 | 0 | 0 |
| AC-HOME | 6 | 6 | 0 | 0 | 0 | 0 |
| AC-CRS | 8 | 8 | 0 | 0 | 0 | 0 |
| AC-CRT | 13 | 13 | 0 | 0 | 0 | 0 |
| AC-CHAT | 12 | 12 | 0 | 0 | 0 | 0 |
| AC-NOTE | 11 | 11 | 0 | 0 | 0 | 0 |
| AC-BRD | 10 | 10 | 0 | 0 | 0 | 0 |
| AC-PRC | 12 | 12 | 0 | 0 | 0 | 0 |
| AC-PLN | 9 | 9 | 0 | 0 | 0 | 0 |
| AC-SRC | 13 | 11 | 0 | 2 | 0 | 0 |
| AC-EXP | 9 | 9 | 0 | 0 | 0 | 0 |
| AC-SET | 12 | 12 | 0 | 0 | 0 | 0 |
| AC-AI | 20 | 20 | 0 | 0 | 0 | 0 |
| AC-HOST | 11 | 9 | 1 | 1 | 0 | 0 |
| AC-DATA | 10 | 10 | 0 | 0 | 0 | 0 |
| AC-DEL | 13 | 13 | 0 | 0 | 0 | 0 |
| **合计** | **193** | **188** | **1** | **3** | **1** | **0** |

> 终判口径：`通过` = 切片验收报告终判通过且终验在 main `2930188`（或注明的历史 head）上复跑无回退；`待复跑` = 受在途未合 PR 影响（本终态为 0）；`部分通过` = 主路径通过但含未闭合的口径/边缘项或外部未知；`accepted unknown` = Operator 已接受为已知缺口（2026-12-25，DEV-86）；`unknown` = 真实验证需要 Operator 账号/环境，已写明获取方式（§8）。

### 5.2 全量 AC 映射矩阵（193 条，按 AC 文档顺序）

| AC | 优先级 | 终判 | 证据（报告 / 关键证据） | 终验备注 |
|---|---|---|---|---|
| AC-UI-01 | P0 | 通过 | [m1](m1-acceptance-report.md)：`apps/companion/exported/` 未被 M1 改动（首轮 `git diff main...集成分支 -- apps/companion/exported` = 0 行）；`nuxt generate` 编译全部页面；浏览器实测 25 条路由均渲染（`/app`、`/app/c… | `/app/openrouter`、`/app/notion`、`/app/class`、`/app/messages` 落到 SPA 错误页（exporte…；终验复跑（2930188）：e2e-m1 30/30 PASS · smoke 13/13 PASS |
| AC-UI-02 | P0 | 通过 | [m1](m1-acceptance-report.md)：基准即 `exported/`（原样沿用）；截图 04（亮）、06（暗）；主题切换 `system → dark`，reload 后 `data-theme=dark` 保持（e2e-m1「theme switch applies and persists across a reload」） | 与 bilimind.com 官方实站截图对照未做（Q1，全切片 unknown）；终验复跑（2930188）：e2e-m1 30/30 PASS · smoke 13/13 PASS |
| AC-UI-03 | P0 | 通过 | [m1](m1-acceptance-report.md)：1440 / 768 / 390 三视口：`scrollWidth == innerWidth`（无横向溢出）；≤768 显示 4 项底部导航（命中区 ≥44px），1440 显示侧栏；截图 04/07/08；e2e-m1「phone viewport…」「login page at 320px…」 | 真机见 AC-SU-14；终验复跑（2930188）：e2e-m1 30/30 PASS · smoke 13/13 PASS |
| AC-UI-04 | P0 | 通过 | [m1](m1-acceptance-report.md)：实测：点击、设置内切 tab、Esc 关对话框并回焦 `+`、主题与语言切换、表单校验（错误密码提示）、提交/加载/成功 toast/失败、空数据（Today 空态）、深链接、前进后退、刷新；e2e-m1 共 29 项 | M1 只新增 4 处 overlay UI；完整逐控件审计属 M5 AC-UI-07；终验复跑（2930188）：e2e-m1 30/30 PASS · smoke 13/13 PASS |
| AC-UI-05 | P1 | 通过 | [m1](m1-acceptance-report.md)：语言下拉含 7 种（en/ru/uz/es/pt/fr/tr）；切 `es` 即时生效（`html[lang=es]`、Preferences 文案「IA discreta」），reload 后保持（e2e-m1）；Local logs 按所选格式显示「23 Dec, 20:01」；时区显示 `A… | O-1：Spending 日期用浏览器 locale；O-5：overlay 新文案 7 语种均英文占位（PR #9 设计）；终验复跑（2930188）：e2e-m1 30/30 PASS · smoke 13/13 PASS |
| AC-UI-06 | P0 | 通过 | [m1](m1-acceptance-report.md)：登录页页脚「Self-hosted BiliMind — an unofficial build based on the open-source BiliMind repository.」+ Source code → `github.com/bilimind/desktop` + AGPL-3… | —；终验复跑（2930188）：e2e-m1 30/30 PASS · smoke 13/13 PASS |
| AC-UI-07 | P0 | 通过 | [m5a](m5a-acceptance-report.md)：自动爬取 33 条可达路由（新增 `/app/class/[id]`、`/shared/[code]`、`/join/[code]`、课程 `?tab=path`、Settings AI capabilities 块）：1595 个可交互控件、12 条内部链接 0 断链、0 占位/「coming… | 终验复跑（2930188）：e2e-m5a 68/68 PASS（含 AC-UI-07 全站控件审计重跑） |
| AC-UI-08 | P0 | 通过 | [m1](m1-acceptance-report.md)：未登录 `/app/settings?section=logs` → `/login?next=/app/settings?section=logs`，登录后回到原页（e2e-m1）；已登录直接加载并刷新 `/app/settings?section=logs`、`/app/courses/:id… | —；终验复跑（2930188）：e2e-m1 30/30 PASS · smoke 13/13 PASS |
| AC-SU-01 | P0 | 通过 | [m1](m1-acceptance-report.md)：未认证 `/api/auth/me`、`/api/companion/bootstrap`、`/spending`、`/credentials`、`/logs`、`/logs/export`、`/api/companion/ask` 全部 401（e2e-m1）；错密码 401 →「Those s… | host.test「refuses sign-up…」「401s every protected route…」；终验复跑（2930188）：e2e-m1 30/30 PASS · smoke 13/13 PASS |
| AC-SU-02 | P0 | 通过 | [m1](m1-acceptance-report.md)：退出：cookie 清空、旧 token `/api/auth/me` 401、浏览器后退 → `/login?next=/app`、直达 `/app` 被拦（e2e-m1）；重启服务后仍登录且数据在（12:04:51 手动重启后 reload 仍在 `/app`）；会话 30 天过期 + 重启恢… | —；终验复跑（2930188）：e2e-m1 30/30 PASS · smoke 13/13 PASS |
| AC-SU-03 | P0 | 通过 | [m1](m1-acceptance-report.md)：两个隔离浏览器上下文（桌面 A + 390 手机 B）同账号登录；B 勾选「Review 5 flashcards」→ A 刷新后 `aria-checked=true`，剩余时间 19→15 min（e2e-m1「a change made on device B is visible on d… | 真正并发写冲突矩阵属 M3 AC-DATA-03；终验复跑（2930188）：e2e-m1 30/30 PASS · smoke 13/13 PASS |
| AC-SU-04 | P0 | 通过 | [m1](m1-acceptance-report.md)：数据全部在本地 data root（`companion.db`、`files/`、`config/`、`logs/`、`backups/`）；浏览器抓包全程 0 个非本实例请求（e2e-m1 + 手动 network 列表）；响应头 `Content-Security-Policy: … con… | —；终验复跑（2930188）：e2e-m1 30/30 PASS · smoke 13/13 PASS |
| AC-SU-05 | P0 | 通过 | [m1](m1-acceptance-report.md)：0 外部请求（浏览器 + CSP + egress guard）；非 AI 页面 Today/Courses/Notes/Calendar/Practice/Settings/登录/错误页均正常渲染（截图 04/07/08/12）；备份/恢复脚本离线执行通过（§4） | 全站搜索、导出、第三方连接属 M4 切片（AC-SRC/AC-EXP）；终验复跑（2930188）：e2e-m1 30/30 PASS · smoke 13/13 PASS |
| AC-SU-06 | P0 | 通过 | [m1](m1-acceptance-report.md)：全程仅密码登录；无 BiliMind 账号/额度请求；harness：2 次 ask 仅到 `api.deepseek.com`、`openrouter.ai` 且带 Operator key；页面无购买官方套餐/额度阻断 | 完整学习流程（建课→课时→检查）属 M2；终验复跑（2930188）：e2e-m1 30/30 PASS · smoke 13/13 PASS |
| AC-SU-07 | P0 | 通过 | [m1](m1-acceptance-report.md)：浏览器抓包 0 外部请求；CSP `script-src 'self'` + 3 个 hash（无内联/第三方脚本）；源码扫描无 analytics/telemetry 库（仅 `plausible`/音频 `Amplitude` 误报）；构建产物 `200.html` 无外部 URL；accep… | —；终验复跑（2930188）：e2e-m1 30/30 PASS · smoke 13/13 PASS |
| AC-SU-08 | P0 | 通过 | [m1](m1-acceptance-report.md)：harness hosts log：仅 `api.deepseek.com`、`openrouter.ai`，无 `OTHER`、无 `bilimind.com`；对 bilimind 域名的 fetch 在触网前被拒并记 `server:egress_blocked`（unit.test「rej… | 链接抓取拒绝私有/本地地址属 M4 AC-SRC-05；终验复跑（2930188）：e2e-m1 30/30 PASS · smoke 13/13 PASS |
| AC-SU-09 | P0 | 通过 | [m5a](m5a-acceptance-report.md)：通过部分：`/app/class/:id` 兜底页（`Your class`、`Classes are hosted`、单用户说明、Back to Today / Open courses，无假动作；`11-class-fallback.png`）；Settings → Team 1 名真实成员（… | 终验复跑（2930188）：e2e-m5a 68/68 PASS（含 AC-UI-07 全站控件审计重跑） |
| AC-SU-10 | P0 | 通过 | [m5a](m5a-acceptance-report.md)：Plan & billing 页存在且可直达（`?section=plan`）：自托管单用户明示 + 真实 `Plan / Payment / AI spend / Limits / Orders and invoices` 行 + `Upgrades and credit packs` 不适用说… | 终验复跑（2930188）：e2e-m5a 68/68 PASS（含 AC-UI-07 全站控件审计重跑） |
| AC-SU-11 | P1 | 通过 | [m5a](m5a-acceptance-report.md)：本人课程 `Biology` 经 Invite 生成 `/shared/<code>`；未登录 `/shared/<code>` 渲染只读页（标题、`Shared by Operator`、Topics `Cells`、Dates `Cells quiz`、`Read-only page. Not… | 终验复跑（2930188）：e2e-m5a 68/68 PASS（含 AC-UI-07 全站控件审计重跑） |
| AC-SU-12 | P0 | 通过 | [m1](m1-acceptance-report.md)：重启：已通过（session + 数据保留，见 AC-SU-02；B-1 复验中 main 重启后 session/数据/日志均保留）。版本升级：未独立复跑 | 本机 Docker daemon 两轮均不可用（2026-12-23 复查）；PR #10 drill 记录（`docs/runbooks/drills/20…；终验：DEV-146 演练记录 `docs/runbooks/drills/2026-12-25-final-delivery-drill.md`（f538ecb，被验 1ce009d）实测 v2→v3 升级、旧版 `… |
| AC-SU-13 | P0 | 通过 | [m1](m1-acceptance-report.md)：`LICENSE` 为 AGPL-3.0 全文；根 / `apps/web` / `apps/companion` 的 `package.json` 均 `AGPL-3.0-only`；登录页与 About 明示 unofficial 与非官方；`Dockerfile` 运行时镜像复制 LICEN… | 自托管 README/部署文档由 DEV-43（in_progress）补齐（O-6）；终验复跑（2930188）：e2e-m1 30/30 PASS · smoke 13/13 PASS |
| AC-SU-14 | P0 | unknown | [m1](m1-acceptance-report.md)：桌面 Chrome 1440：登录、主要流程、退出、401 门全通过；手机视口 390×844：登录 → Today → 设置/Local logs → 退出 通过（e2e-m1、截图 07/09）；未授权者 API 全 401 | 真机浏览器 + 配置的 HTTPS 地址未验证（Docker/Caddy 仍不可用）；获取方式见 §6 U-1；终验：本机 Docker daemon 不可用；真机浏览器 + HTTPS 实例地址未验证。获取方式见 §4.2 U-1。 |
| AC-MET-01 | P0 | 通过 | [m1](m1-acceptance-report.md)：Settings → Local logs 列出 Sign-in（含 Failed 徽标）/ Server started / 备份 / 恢复（截图 02/09）；Export logs 触发下载 `bilimind-logs-2026-12-23.jsonl` 并提示「Log file down… | B-1 已修复并复验通过（§5）；M1 报告的缺陷编号 B-1（restore 后 live 日志缺 backup:full:ok）已修复并复验；与本报告首轮 blocker B-1（exported 改动）无关。终验（2930188）：e2e-m1… |
| AC-HOME-01 | P0 | 通过 | [m1](m1-acceptance-report.md)：有数据（种子样例）：问候、Ask 框、10 个快捷制作入口、Get set up 3 项、Look around（样例课程/页面/白板）、Today 任务列表、周计划（截图 04/06/07/08）；空态（Remove samples 后）：Your first course + Get set… | 卡片随真实数据出现（Grades/Classes 无数据时不显示）；终验复跑（2930188）：e2e-m1 30/30 PASS · smoke 13/13 PASS |
| AC-HOME-02 | P0 | 通过 | [m2a](m2a-acceptance-report.md)：`e2e-m2a`（new task appears；completed task + due deadline after refresh；postponing removes it）；`api-m2a`「Today reflects a created, completed and postp… | 新建→勾选完成→刷新仍在→延期到明天后从今日移除；到期截止 `Quiz 1` 出现在 Today；终验复跑（2930188）：e2e-m2a 44/44 PASS |
| AC-HOME-03 | P0 | 通过 | [m3b.md](m3-acceptance-report-b.md)：`e2e`（完成课时 + 检查 + 复习后 Today：Hero 指向下一对象、Week 含班级/计划块、`74%` 成绩与所需分数、`Coming up` 含 Final 与准备度 20%）；`api`（readiness/成绩真实写入） | 截图 19、21；终验复跑（2930188）：e2e-m3b 复跑 165/165 PASS（首跑 1 次 163 PASS/1 FAIL，T-3 测试时序竞争，§7.4） |
| AC-HOME-04 | P0 | 通过 | [m3b.md](m3-acceptance-report-b.md)：`e2e`（`Coming up` → `/app/d/<finalId>`；Today pick → 课程/课时；Week 标题 → `/app/calendar`；班级块 → `/app/courses/<id>` 并打开该班 lecture note（地址规范为 `?open=note:<i… | 自建任务行按官方设计不跳转（O-3）。截图 21、22；终验复跑（2930188）：e2e-m3b 复跑 165/165 PASS（首跑 1 次 163 PASS/1 FAIL，T-3 测试时序竞争，§7.4） |
| AC-HOME-05 | P0 | 通过 | [m1](m1-acceptance-report.md)：全新实例 Today 显示「Get set up 0 of 3 done」：Ask（聚焦 Ask 框）、Make a course（`/app/chat?intent=course`）、Add notes（`/app/notes`）；Look around 样例课程可点开 `/app/course… | —；终验复跑（2930188）：e2e-m1 30/30 PASS · smoke 13/13 PASS |
| AC-HOME-06 | P0 | 通过 | [m2a](m2a-acceptance-report.md)：`e2e-m2a`（Today Ask Bili returns an answer；answer saved and reopens；provider failure shows error + retry action；retry returns real answer）；截图 23–25 | 经 fake provider；Today 的 Ask 进入 `/app/chat?q=…`，刷新后回答仍在；provider 500 → 错误 + Try…；终验复跑（2930188）：e2e-m2a 44/44 PASS |
| AC-CRS-01 | P0 | 通过 | [m2a](m2a-acceptance-report.md)：`e2e-m2a`（library lists cover/group/status；list↔cards view switch；search filters；no-match empty state；group by group name）；截图 01、02、06 | 搜索框按官方规则仅在课程数 >6 时出现（`courses/index.vue:256`），用例用 7 门课验证过滤/空态；终验复跑（2930188）：e2e-m2a 44/44 PASS |
| AC-CRS-02 | P0 | 通过 | [m2a](m2a-acceptance-report.md)：`e2e-m2a`（course home renders title/summary/path/topics；path shows completed lesson state）；`api-m2a`「a completed lesson marks the course path state…」… | 课程首页 Progress（0/3 → 1 of 3 lessons done）、Path/List 视图、主题顺序与时长；终验复跑（2930188）：e2e-m2a 44/44 PASS |
| AC-CRS-03 | P0 | 通过 | [m3a](m3a-acceptance-report.md)：`e2e-m3a`（官方视图 Path/Grades/Notes/Materials/Practice；Path 打开课时 tab 并 Mark complete → 1 of 6 lessons done；Grades 读 85/30%；Notes 新建页面并写入保存、新建白板并在工作区打开；刷… | 官方课程页实际结构：固定 home tab + 打开的文档 tab（lesson/note/board），home 内视图 Path/Grades/Notes…；终验复跑（2930188）：e2e-m3a 146/146 PASS；e2e-m3a-defects 10 FIXED · e2e-m3a-u2 10/10（早前 head） |
| AC-CRS-04 | P0 | 通过 | [m2a](m2a-acceptance-report.md)：`e2e-m2a`（Edit 草案对话框；rename persists across reload）；`api-m2a`「creates a course from scratch, edits fields, groups, archives/restores and deletes it c… | 重命名 → 刷新保留；API 验证 title/color/group_name 写入与持久化；终验复跑（2930188）：e2e-m2a 44/44 PASS |
| AC-CRS-05 | P0 | 通过 | [m2a](m2a-acceptance-report.md)：`e2e-m2a`（archive removes from active shelf；kept under Archived；restore puts back；delete removes from library and server）；`api-m2a` 同上（archive/restor… | 归档默认折叠在 Archived 分组下，展开后可找回；删除后服务端 subjects 列表无残留；终验复跑（2930188）：e2e-m2a 44/44 PASS |
| AC-CRS-06 | P0 | 通过 | [m2a](m2a-acceptance-report.md)：`e2e-m2a`（delete opens official confirm dialog；cancelling keeps the course）；截图 19 | 对话框列出将随之删除/保留的内容；Keep it 后课程与数据不变；终验复跑（2930188）：e2e-m2a 44/44 PASS |
| AC-CRS-07 | P0 | 通过 | [m2a](m2a-acceptance-report.md)：`e2e-m2a`（course path shows completed lesson state after refresh）；`api-m2a`「course path status marks and lesson progress/time persist across reload,… | 完成课时后课程路径 `1 of 3 lessons done` + 状态词（Read/Checked）；`skipped`/`completed` 经重登与…；终验复跑（2930188）：e2e-m2a 44/44 PASS |
| AC-CRS-08 | P0 | 通过 | [m2a](m2a-acceptance-report.md)：`e2e-m2a`（12 blocks render；10 blocks incl. code render；completion + blocks persist after reload；phone sees same blocks and Completed）；`api-m2a` 同上进度用… | 学时进度、学习时间（`time_spent_seconds`）、完成状态写入并在刷新/重登/重启/多端保留；M2 已启用 19 类块完整渲染；终验复跑（2930188）：e2e-m2a 44/44 PASS |
| AC-CRT-01 | P0 | 通过 | [m2a](m2a-acceptance-report.md)：`e2e-m2a`（chat drafts course with path/topics/pace；draft not a course until confirmed；Edit dialog；confirming creates course）；`api-m2a`「a chat proposa… | 确认前课程库只有样例；`message_id` 重复确认返回同一课程；草案可继续编辑/放弃；修改后重新起草替换草案；终验复跑（2930188）：e2e-m2a 44/44 PASS |
| AC-CRT-02 | P0 | 通过 | [m2a](m2a-acceptance-report.md)：`e2e-m2a`（sentence 含水平/截止/周时长 → 草案含 pace "…min a week"）；`api-m2a`「the generated plan and pace follow the parameters…」（120 vs 300 分钟 → `5 × 25` vs `12… | 路径/天数/时长随参数由模型输出；步伐句与修订链路为本端真实逻辑；终验复跑（2930188）：e2e-m2a 44/44 PASS |
| AC-CRT-03 | P0 | 通过 | [m2a](m2a-acceptance-report.md)：`api-m2a`「uploads parseable material types, reads them when proposing, and refuses unreadable types with a reason」 | PDF/DOCX/PPTX/MD/TXT 上传后被 propose 读取并进入模型 prompt（`source.read=true`）；图片/音频/视频/X…；终验复跑（2930188）：e2e-m2a 44/44 PASS |
| AC-CRT-04 | P0 | 通过 | [m4a](m4a-acceptance-report.md)：`e2e`：对话框显示 zip 上传与上限（`Up to 50 MB…`），无 `BILIMIND_IMPORT_ROOT` 时只给 zip 路径并诚实提示；上传 zip 后列出可读文件（2 个）；聊天发起建课并给出来源入口；课程页 source-files 链接打开 Materials 标签并列… | 终验复跑（2930188）：e2e-m4a 64/64 PASS（含 DEV-116 3 项） |
| AC-CRT-05 | P0 | 通过 | [m2a](m2a-acceptance-report.md)：`e2e-m2a`（drafting steps + 进度态；failed state 保留可重试；interrupt 恢复）；`api-m2a`（`message_id` 幂等；revision；interrupted restart）；截图 03、08、09、13 | 引导→草案→编辑→确认→生成→失败重试全链路可交互；刷新/中断不重复创建课程、不丢已确认内容；终验复跑（2930188）：e2e-m2a 44/44 PASS |
| AC-CRT-06 | P0 | 通过 | [m2a](m2a-acceptance-report.md)：`api-m2a`「generates every enabled non-voice block type across lessons and delivers their data intact」（`ALL_BLOCK_TYPES` 19/19）；`api-m2a`「generates a… | 首轮 18/19 → 复验 19/19；`allows_code=true` 且非编程课 `code_language=null` 时 `code` 作为可选…；终验复跑（2930188）：e2e-m2a 44/44 PASS |
| AC-CRT-07 | P0 | 通过 | [m2a](m2a-acceptance-report.md)：`e2e-m2a`（Edit；rewrite；History lists generated + rewritten；preview diff；restore persists）；`api-m2a`「rewriting one block…records history…restore」「edit… | 查看/编辑/重写/重新生成/历史差异/恢复均生效并持久化；终验复跑（2930188）：e2e-m2a 44/44 PASS |
| AC-CRT-08 | P0 | 通过 | [m2a](m2a-acceptance-report.md)：`e2e-m2a`（RewriteDialog 打开；仅该块变化；保存并跨刷新保留）；`api-m2a`「rewriting one block changes only that block…」「D-2 guard」（改写后仍携带 `MATERIAL EXCERPTS` 且保留 `source_… | 改写 analogy 块后其余块逐字段相等；`instructions` 进入改写记录（summary 含 "simpler"）；终验复跑（2930188）：e2e-m2a 44/44 PASS |
| AC-CRT-09 | P0 | 通过 | [m2a](m2a-acceptance-report.md)：`api-m2a`「lesson attachments and annotations persist and can be downloaded after a restart」（附件上传/下载/标注跨重启保留）；「a course made from an uploaded PDF grou… | 首轮失败点为引用子项；复验中上传资料→建课→生成/改写→引用保留全链路通过；audio/video/illustration 等属 AC-CRT-13（M5）；终验复跑（2930188）：e2e-m2a 44/44 PASS |
| AC-CRT-10 | P0 | 通过 | [m2a](m2a-acceptance-report.md)：`e2e-m2a`（reload、re-login 后完成态保留；phone/tablet 同课程同课时同完成态）；`api-m2a` 进度跨 host 重启；截图 16、16b、17 | 两设备同一实例；完成态、块内容、学习时间一致；终验复跑（2930188）：e2e-m2a 44/44 PASS |
| AC-CRT-11 | P0 | 通过 | [m2a](m2a-acceptance-report.md)：`e2e-m2a`（in-progress state；failure reason "Needs another go" + DeepSeek HTTP 500；steer 重试成功并得到含 code 的 10 块课时）；`api-m2a`「a failed generation says wh… | 耗时显示真实进行态（Writing/进度）；失败给明确原因、旧课时不丢；O-1 记录"Try again"按钮被 `Write it yourself` 分支…；终验复跑（2930188）：e2e-m2a 44/44 PASS |
| AC-CRT-12 | P0 | 通过 | [m2a](m2a-acceptance-report.md)：`e2e-m2a`（reload mid-generation recovers；服务端 node ready 12 blocks）；`api-m2a`「an interrupted generation is recovered after a restart and can be retrie… | 刷新/断流中断后可恢复或重试，不产生损坏结构；终验复跑（2930188）：e2e-m2a 44/44 PASS |
| AC-CRT-13 | P1 | 通过 | [m5b](m5b-acceptance-report.md)：`api`（Web 宿主启用 exam+illustration，research 3 类关闭并报 `research: unavailable/not_supported`；文本服务过滤语音块、课时非空；exam 生成 payload+assessment；配置 TTS+STT 后生成 audi… | 残留 UX 观察 O-2 裁定为非 AC 缺口（原因在能力设置页 + 块级 notice 呈现，无空块/死块/伪造）；终验复跑（2930188）：e2e-m5b 78/78 PASS · e2e-dev144 23/23 PASS；e2e-m4-settings 80/80（1d14d1e） |
| AC-CHAT-01 | P0 | 通过 | [m2-acceptance-report-b.md](m2-acceptance-report-b.md)：检查：`AC-CHAT-01 rename persists after reload`、`history is grouped and lists the thread under Today`、`sidebar groups history into Today / This week / E… | 新建→多轮→重命名→删除（Undo，见 O-1）→历史分组（Today/This week/Earlier，用 SQLite 回拨 3 天/20 天验证）→重…；终验复跑（2930188）：e2e-m2-chat 122/122 PASS；e2e-m2-nonchat-ai 23/23（cdc4ec2，路径未变） |
| AC-CHAT-02 | P0 | 通过 | [m2-acceptance-report-b.md](m2-acceptance-report-b.md)：检查：`scope=current course`（system 含 `THE COURSE IN FRONT OF THEM: Databases`，不含另一课程内容）、`scope=all material`（命中 Cooking 页面 `Salt the water before boili… | 五种作用域全部实测：当前页面/当前课时（`here`）、当前课程（`course`）、指定资料（附件：文件与笔记/页面）、全部资料/整个学习空间（`every…；终验复跑（2930188）：e2e-m2-chat 122/122 PASS；e2e-m2-nonchat-ai 23/23（cdc4ec2，路径未变） |
| AC-CHAT-03 | P0 | 通过 | [m2-acceptance-report-b.md](m2-acceptance-report-b.md)：检查：`follow-up keeps the thread context`（provider 收到 `system,user,assistant,user` 且含上一轮回答）、`clicking a citation jumps to the source page`（`/app/course… | 引用点击定位到 page 级来源；幻灯片/录音时间点定位走同一 `cite` 路径（`material.ts` placeOf、`links.ts` less…；终验复跑（2930188）：e2e-m2-chat 122/122 PASS；e2e-m2-nonchat-ai 23/23（cdc4ec2，路径未变） |
| AC-CHAT-04 | P1 | 通过 | [m2-acceptance-report-b.md](m2-acceptance-report-b.md)：检查：`specified material: uploaded file is read and sent to the model`、`attachment stays with the thread for later turns`、`note/page can be attached an… | 文本/笔记/页面/链接附件参与回答；图片/音频以多模态内容块（`image_url` base64 / `input_audio` wav base64）发送…；终验复跑（2930188）：e2e-m2-chat 122/122 PASS；e2e-m2-nonchat-ai 23/23（cdc4ec2，路径未变） |
| AC-CHAT-05 | P0 | 通过 | [m2-acceptance-report-b.md](m2-acceptance-report-b.md)：检查：`quoted passage reaches the model`（user prompt 含 `About this passage` 与原文）、`quoted answer cites the exact source with a quote`（citation `kind=item… | 通过 API 载荷 + 真实 host 管线验证；UI 选区引用入口为代码核对，用户路径与对话回复引用一致；终验复跑（2930188）：e2e-m2-chat 122/122 PASS；e2e-m2-nonchat-ai 23/23（cdc4ec2，路径未变） |
| AC-CHAT-06 | P0 | 通过 | [m2-acceptance-report-b.md](m2-acceptance-report-b.md)：检查：`create_page: Save note makes a real, reopenable page`、`saved note opens from the action card`、`create_cards`（3 张，due、归属 Databases）、`create_board`… | 对话动作覆盖笔记/页面（同一 `create_page`，见 O-3）、闪卡、白板、任务、截止日期、课程、课时；每类均落库并可打开；终验复跑（2930188）：e2e-m2-chat 122/122 PASS；e2e-m2-nonchat-ai 23/23（cdc4ec2，路径未变） |
| AC-CHAT-07 | P0 | 通过 | [m2-acceptance-report-b.md](m2-acceptance-report-b.md)：检查：`course draft arrives as a card before anything is created`、`feedback sends the current draft and the requested change to the model`、`revised draf… | 草案经 `propose_course` 生成，反馈触发 `revise:true` 并携带 `THE CURRENT DRAFT`/`THE CHANGE…；终验复跑（2930188）：e2e-m2-chat 122/122 PASS；e2e-m2-nonchat-ai 23/23（cdc4ec2，路径未变） |
| AC-CHAT-08 | P0 | 通过 | [m2-acceptance-report-b.md](m2-acceptance-report-b.md)：检查：`quiz card appears in the thread with its first question`、`marks and score are saved on the server`（`marks=["got","missed"]`、`score={got:1,total:2… | 结束态无 `insertBefore` 崩溃、console 无 error（`INFO` 0 行）；评分文案 `1 of 2 · Half held. Th…；终验复跑（2930188）：e2e-m2-chat 122/122 PASS；e2e-m2-nonchat-ai 23/23（cdc4ec2，路径未变） |
| AC-CHAT-09 | P0 | 通过 | [m2-acceptance-report-b.md](m2-acceptance-report-b.md)：检查：`2D SVG drawing renders under the answer`、`drawing call disables provider thinking`、`drawing saves as a note and exposes Open`、`saved drawing reop… | 2D/3D 均渲染并可保存重开；模型返回不安全 SVG 时显示“That drawing didn't come out…”且不保留坏卡片；思维导图经 `cr…；终验复跑（2930188）：e2e-m2-chat 122/122 PASS；e2e-m2-nonchat-ai 23/23（cdc4ec2，路径未变） |
| AC-CHAT-10 | P0 | 通过 | [m2-acceptance-report-b.md](m2-acceptance-report-b.md)：检查：`a second device opens the same thread with its messages`、`thread has no horizontal overflow on 390px phone`、`the thread continues from the second… | 删除为官方导出的 5 秒 Undo toast（非确认对话框，见 O-1）；窗口后服务端 404，UI 不可恢复；第二个设备（390px）与全新设备都能读到服…；终验复跑（2930188）：e2e-m2-chat 122/122 PASS；e2e-m2-nonchat-ai 23/23（cdc4ec2，路径未变） |
| AC-CHAT-11 | P0 | 通过 | [m2-acceptance-report-b.md](m2-acceptance-report-b.md)：检查：`no key`（不调用 provider，说明+设置链接）、`401 wrong key (retryable:false)`、`402 balance (retryable:false)`、`429 rate limit`、`5xx server error`、`400 content… | 7 类故障（401/402/429/5xx/400/超时/空回答）均有明确错误类别与可操作重试、问题保留；不返回固定/模拟回复；已有回答不丢；终验复跑（2930188）：e2e-m2-chat 122/122 PASS；e2e-m2-nonchat-ai 23/23（cdc4ec2，路径未变） |
| AC-CHAT-12 | P0 | 通过 | [m2-acceptance-report-b.md](m2-acceptance-report-b.md)：检查：`clicking a history row opens that chat`、`name sort orders chats A to Z`、`sort choice survives a reload`、`oldest sort puts the oldest thread first… | 历史条目点击打开；最新/最早/名称三种排序与持久化实测（localStorage `bm:chats-sort`）；终验复跑（2930188）：e2e-m2-chat 122/122 PASS；e2e-m2-nonchat-ai 23/23（cdc4ec2，路径未变） |
| AC-NOTE-01 | P0 | 通过 | [m3a](m3a-acceptance-report.md)：`e2e-m3a`（notes home groups…；sidebar note search filters…；no match；renaming updates row；moving to course；pinning persists；page added inside is nested… | 列表/分组（Recent、Pinned、My notes、课程文件夹）/搜索（含空态）/新建/编辑/删除+Undo/移动到课程/置顶/嵌套全部生效并在刷新与服…；R3a 已获 Operator 确认（`01a2ad39` / 裁定 `01a2ad3b`；AC 文档 #136 同步；ADR-005 Accepted）；无「Operator 待确认」。 |
| AC-NOTE-02 | P0 | 通过 | [m3a](m3a-acceptance-report.md)：`e2e-m3a`（link applied…；Make a card…；every official block type is stored… missing=；all inserted blocks render again… dom 16/16 全有）；`defects` D-1c/D-1… | 16 类节点逐项插入、保存、重开保持：paragraph、heading、bulletList、orderedList、taskList、blockquote…；终验复跑（2930188）：e2e-m3a 146/146 PASS；e2e-m3a-defects 10 FIXED · e2e-m3a-u2 10/10（早前 head） |
| AC-NOTE-03 | P0 | 通过 | [m3a](m3a-acceptance-report.md)：`e2e-m3a`（Lecture notes template seeded；Blank page autosaves；an AI-drafted note is saved as a new page）；`api-m3a` chat「create_page」action；截图 03、04、53 | 四条路径：笔记模板（Lecture notes 等模板 → 真实 seeded 页面）、空白页面手动编辑、从资料/AI 生成笔记（assistant 读取当前…；终验复跑（2930188）：e2e-m3a 146/146 PASS；e2e-m3a-defects 10 FIXED · e2e-m3a-u2 10/10（早前 head） |
| AC-NOTE-04 | P0 | 通过 | [m3a](m3a-acceptance-report.md)：`e2e-m3a`（autosaves without Save；failed save shows visible warning；retried edit lands and returns Saved；full note still there after reload；identical… | 拦截 `POST /items/:id/updates` 模拟保存失败：状态显示 "Offline, kept on this device"（`notes.…；终验复跑（2930188）：e2e-m3a 146/146 PASS；e2e-m3a-defects 10 FIXED · e2e-m3a-u2 10/10（早前 head） |
| AC-NOTE-05 | P0 | 通过 | [m3a](m3a-acceptance-report.md)：`e2e-m3a`（topic mention offered and inserted；Page block creates nested page and links to it；topic mention navigates to its topic；PageLink opens neste… | 关联课程/主题（`@` 提及，9 个候选含 deadline/topic/date）、嵌套页面（Page block + PageLink 打开）；删除被引用…；终验复跑（2930188）：e2e-m3a 146/146 PASS；e2e-m3a-defects 10 FIXED · e2e-m3a-u2 10/10（早前 head） |
| AC-NOTE-06 | P0 | 通过 | [m3a](m3a-acceptance-report.md)：`e2e-m3a`（assistant offers flashcards → 4 cards；mind map whiteboard；quiz；AI-drafted note saved、contains model words、editable and saves；R2 新增 7 项：Cont… | 经自配 fake provider 真实调用：生成（「Save note」→ 新页面）、补全（「Continue writing」→ 新页面可重开/编辑）、改…；终验复跑（2930188）：e2e-m3a 146/146 PASS；e2e-m3a-defects 10 FIXED · e2e-m3a-u2 10/10（早前 head） |
| AC-NOTE-07 | P0 | 通过 | [m3a](m3a-acceptance-report.md)：`e2e-m3a`（gap with source；fabricated gap discarded；Add inserts callout with citation；callout+source survive reload；no material says so and no model c… | 有效缺口带真实引用（`photosynthesis.md · in the reading, not in your notes`），编造引用的缺口与“已在笔…；终验复跑（2930188）：e2e-m3a 146/146 PASS；e2e-m3a-defects 10 FIXED · e2e-m3a-u2 10/10（早前 head） |
| AC-NOTE-08 | P0 | 通过 | [m3a](m3a-acceptance-report.md)：`e2e-m3a`（flashcards → 4 card rows due now；Make whiteboard creates real board；mind board 5 editable mind nodes；quiz renders/answerable；server saved s… | 从笔记：闪卡（4 张进入复习队列、due now，subject=当前课程）、思维导图（白板 5 个 mind 节点可编辑）、测验（3 题渲染、作答、得分 3…；终验复跑（2930188）：e2e-m3a 146/146 PASS；e2e-m3a-defects 10 FIXED · e2e-m3a-u2 10/10（早前 head） |
| AC-NOTE-09 | P0 | 通过 | [m3a](m3a-acceptance-report.md)：`e2e-m3a`（menu offers Word/Markdown/plain text/print；docx opens and carries page text；md/txt match；print dialog gets page alone；D-2 复验新增：Notes "From… | 导出全部通过：docx（解压 `word/document.xml` 校验正文与标题，9.6 KB）、Markdown、纯文本、打印/存 PDF（打印根 `.…；终验：#125（3f3bf0a）修复 F-1/F-2 后复验通过；R3b 已确认（Operator，DEV-70 `01a2a853`；AC 文档 #136 同步；ADR-005 Accepted）；2930188 上… |
| AC-NOTE-10 | P1 | 通过 | [m3a](m3a-acceptance-report.md)：`e2e-m3a`（phone menu offers downloads+print；phone Download as Markdown；phone Print triggers print flow）；截图 61 | 390×844 手机视口下 `…` 打开底部 sheet，Word/Markdown/纯文本/打印均存在；Markdown 下载成功；打印触发打印流程且页面已…；终验复跑（2930188）：e2e-m3a 146/146 PASS；e2e-m3a-defects 10 FIXED · e2e-m3a-u2 10/10（早前 head） |
| AC-NOTE-11 | P0 | 通过 | [m3a](m3a-acceptance-report.md)：`e2e-m3a`（uploaded image/file become items + blocks；600-paragraph note opens/scrolls/edits/reopens：open=983ms，600 段，无丢失）；`defects` D-1c/D-1d FIXED（D-… | 长文档：600 段 ~66k 字符 Yjs 文档 983ms 打开、可滚动、尾部追加后保存并重开完整；图片/文件经 slash 菜单上传入页；链接经 Bubb…；终验：#125（3f3bf0a）修复 F-1/F-2 后复验通过；U-2 粘贴/拖拽 e2e-m3a-u2 10/10；R3b 已确认（DEV-70）。 |
| AC-BRD-01 | P0 | 通过 | [m3a](m3a-acceptance-report.md)：`e2e-m3a` 既有（toolbar exposes official tools；shape tool offers box/circle/diamond；every tool produced real object or stroke kinds=sticky,shape,connect… | 既有 10 个官方白板工具行为不变，另含 `ai` 入口；按 DEV-68 R1 补齐 `[data-tool=highlighter]`（#ffd447、α…；终验复跑（2930188）：e2e-m3a 146/146 PASS；e2e-m3a-defects 10 FIXED · e2e-m3a-u2 10/10（早前 head） |
| AC-BRD-02 | P0 | 通过 | [m3a](m3a-acceptance-report.md)：`e2e-m3a`（select+selection bar；drag moves x 40→100；resize 100x80→160x140；duplicate 9→10；Delete removes；edit text；colour change；Shift-click multi-sele… | 选择/移动/复制/删除/手柄缩放/双击编辑文本/换色/Shift 多选与批量操作（SelectionBar：单 sticky 出颜色，多选出批量删除；附着连接…；终验复跑（2930188）：e2e-m3a 146/146 PASS；e2e-m3a-defects 10 FIXED · e2e-m3a-u2 10/10（早前 head） |
| AC-BRD-03 | P0 | 通过 | [m3a](m3a-acceptance-report.md)：`e2e-m3a`（space-drag pans 367px 417.5px → 447px 467.5px；zoom 100%→125%；minimap click moves view；objects never move or lose）；截图 82 | 空格拖拽平移、缩放按钮/滚轮（`.pct` 变化）、小地图点击定位、Show all 复位；相机变换前后对象位置/尺寸逐字段一致，无丢失；终验复跑（2930188）：e2e-m3a 146/146 PASS；e2e-m3a-defects 10 FIXED · e2e-m3a-u2 10/10（早前 head） |
| AC-BRD-04 | P0 | 通过 | [m3a](m3a-acceptance-report.md)：`e2e-m3a`（undo/redo 9→10→9(2u)→10(1r)；saved state before/after reload 由 AC-BRD-08 校验） | 连续编辑（新建便签+编辑文本）多次 Undo 正确回退对象数，Redo 恢复；UndoManager 按 `captureTimeout` 合并步骤行为与官方…；终验复跑（2930188）：e2e-m3a 146/146 PASS；e2e-m3a-defects 10 FIXED · e2e-m3a-u2 10/10（早前 head） |
| AC-BRD-05 | P0 | 通过 | [m3a](m3a-acceptance-report.md)：`e2e-m3a`（Mind map start → root；Concept map → linked shapes ≥4；Whiteboard menu lists Mind map/Concept map/Revision map/Kanban；Kanban → 3 frames + sti… | 模板来自官方入口：Notes 首页 tile（Mind map、Concept map）、`New note → Whiteboard` 子模板（含 Revi…；终验复跑（2930188）：e2e-m3a 146/146 PASS；e2e-m3a-defects 10 FIXED · e2e-m3a-u2 10/10（早前 head） |
| AC-BRD-06 | P0 | 通过 | [m3a](m3a-acceptance-report.md)：`e2e-m3a`（board image stored in document with data:image/png + item_id；mind map tool；page card picker；reload doc equality）；`defects` D-1a/b/d FIXED（D… | 思维导图工具+AI 映射、PagePicker 页面卡、图片上传（真实 PNG 转为 data URL 存 doc 并关联 item_id，重开后文档与画面一…；终验复跑（2930188）：e2e-m3a 146/146 PASS；e2e-m3a-defects 10 FIXED · e2e-m3a-u2 10/10（早前 head） |
| AC-BRD-07 | P0 | 通过 | [m3a](m3a-acceptance-report.md)：`e2e-m3a`（AI map: mind=8 mapCalls=1 roots=1，含 Working memory limits，丢弃 Invented branch 与回显标题，root=Learning how to learn，占位 root `Biology map` 已消失；fai… | 白板 AI「Map the topics」经 fake provider 真实调用：把课程主题写为可编辑 mind 节点（引用必须逐字命中资料，编造/回显被丢…；终验复跑（2930188）：e2e-m3a 146/146 PASS；e2e-m3a-defects 10 FIXED · e2e-m3a-u2 10/10（早前 head） |
| AC-BRD-08 | P0 | 通过 | [m3a](m3a-acceptance-report.md)：`e2e-m3a`（board doc 对象/位置/尺寸/颜色/笔迹 reload 前后逐项一致）；`api-m3a`「page documents merge … compact … survive a restart」（同一 `/items/:id/doc` 通道，覆盖服务重启）；平板新 co… | 刷新：对象数、strokes 数、指定 sticky 的 x/y/w/h/color/text 完全一致（含 ink 与 data URL 图片）；新设备 c…；终验复跑（2930188）：e2e-m3a 146/146 PASS；e2e-m3a-defects 10 FIXED · e2e-m3a-u2 10/10（早前 head） |
| AC-BRD-09 | P0 | 通过 | [m3a](m3a-acceptance-report.md)：`e2e-m3a`（board menu PNG/PDF；PNG 真头 `89 50` 97853B；PDF `%PDF-` 63863B；board opened from a page filed as its whiteboard `parent_id`）；截图 87 | PNG/PDF 为客户端按白板 primitives 重绘（真实文件头与体积，全量白板内容）；页面「Whiteboard」按钮创建/打开挂在页面下的白板并可从…；终验复跑（2930188）：e2e-m3a 146/146 PASS；e2e-m3a-defects 10 FIXED · e2e-m3a-u2 10/10（早前 head） |
| AC-BRD-10 | P0 | 通过 | [m3a](m3a-acceptance-report.md)：`e2e-m3a`（avatars=O；no invite/members UI：top bar 仅 `O · Present · Share`）；API 层 `presence.ts` 本地单人实现；截图 80–87 | 单人状态：头像栈仅 1 个真实本人（Operator，`O`），无伪造成员/光标（`.board-cursor` 0）；无邀请/成员管理 UI；Share 仅…；终验复跑（2930188）：e2e-m3a 146/146 PASS；e2e-m3a-defects 10 FIXED · e2e-m3a-u2 10/10（早前 head） |
| AC-PRC-01 | P0 | 通过 | [m3b.md](m3-acceptance-report-b.md)：`e2e`（十种官方题型均渲染并 `POST /assessments/:id/attempt` 201；刷新后逐项回显 2 attempts/1 attempt；`all eight quiz checks pass and show 8/8 passed`）；`api`「a generated… | D-1、D-12 已修：提交当场显示 `Passed/Not yet`、代码题 `1/1 passing`。截图 01、03、03b、04；终验复跑（2930188）：e2e-m3b 复跑 165/165 PASS（首跑 1 次 163 PASS/1 FAIL，T-3 测试时序竞争，§7.4） |
| AC-PRC-02 | P0 | 通过 | [m3b.md](m3-acceptance-report-b.md)：`e2e`（Practice `Check now` → `/app/check?subject=…&from=…`；Deadlines 入口 → `/app/check?deadline=…`；课时 `Explain it back` → `/app/check?purpose=teach&to… | 入口与范围均正确；跨入口复用同一开放 sitting（D-15 已修，见 AC-PRC-03/11）；终验复跑（2930188）：e2e-m3b 复跑 165/165 PASS（首跑 1 次 163 PASS/1 FAIL，T-3 测试时序竞争，§7.4） |
| AC-PRC-03 | P0 | 通过 | [m3b.md](m3-acceptance-report-b.md)：`e2e`（整页加载 `POST /checks=1 check_write=1`，显示 `4 questions`；课时内点 `Explain it back` 单次进入 `POST /checks=1 check_write=1`，`explain rows=1`；刷新续答 `2 of 4`；… | D-11、D-15 已修：同一批到期主题在任意入口复用同一 sitting；终验复跑（2930188）：e2e-m3b 复跑 165/165 PASS（首跑 1 次 163 PASS/1 FAIL，T-3 测试时序竞争，§7.4） |
| AC-PRC-04 | P0 | 通过 | [m3b.md](m3-acceptance-report-b.md)：`e2e`（wrong → 当场 `Not yet` + `Try again`；right → 当场 `Passed` + `Try a different answer`；刷新显示 `2 attempts` 与解析；单批次 `rows=4 batches=1 answered=4`）；`api… | D-1、D-15 已修。截图 02、04；终验复跑（2930188）：e2e-m3b 复跑 165/165 PASS（首跑 1 次 163 PASS/1 FAIL，T-3 测试时序竞争，§7.4） |
| AC-PRC-05 | P0 | 通过 | [m3b.md](m3-acceptance-report-b.md)：`e2e`（客观题程序判定；rubric 短答 `80 / 100` + 引用原文反馈 + `Motion verbs`/`Agreement` 逐条；essay/project 同；自评 `Marked complete by you` 且无分数；`Couldn't mark this one`… | D-1/D-12 已修，课内反馈即时可见、代码题 `Passed`。截图 03b、11、14、15；终验复跑（2930188）：e2e-m3b 复跑 165/165 PASS（首跑 1 次 163 PASS/1 FAIL，T-3 测试时序竞争，§7.4） |
| AC-PRC-06 | P0 | 通过 | [m3b.md](m3-acceptance-report-b.md)：`e2e`（试卷 `You wrote:`/`The answer:`/反馈；来源 chip 标题 `Lesson · Passato prossimo: “Essere pairs with verbs of motion.”`；点击来源打开课时）；`api`（`source.node_id`/… | 截图 11；终验复跑（2930188）：e2e-m3b 复跑 165/165 PASS（首跑 1 次 163 PASS/1 FAIL，T-3 测试时序竞争，§7.4） |
| AC-PRC-07 | P0 | 通过 | [m3b.md](m3-acceptance-report-b.md)：`e2e`（评分预览 `Again in 1 min · Hard in 6 min · Good in 10 min · Easy in 8 d`；`2 answers … 2 remembered`；服务端 `fsrs`/`due_at`/`last_review_at`；Due 2→0 且… | 截图 06–08；终验复跑（2930188）：e2e-m3b 复跑 165/165 PASS（首跑 1 次 163 PASS/1 FAIL，T-3 测试时序竞争，§7.4） |
| AC-PRC-08 | P0 | 通过 | [m3b.md](m3-acceptance-report-b.md)：`api`（readiness 仅由冷检查计算、错误主题回计划、`readiness_said` 写入）；`e2e`（`Readiness said 50%. You got 74%.`、`Checked · N of N right`/`Missed in …`、Today 成绩卡） | 截图 16、19、20；终验复跑（2930188）：e2e-m3b 复跑 165/165 PASS（首跑 1 次 163 PASS/1 FAIL，T-3 测试时序竞争，§7.4） |
| AC-PRC-09 | P0 | 通过 | [m3b.md](m3-acceptance-report-b.md)：`e2e`（JS 代码题 `Run 1 check` → `1/1 passing`，提交 `Passed`，`10/10 passed` 课时自动完成；`AC-PRC-09 boundary` Python 代码块保留 tests + code item）；`d9` 75 PASS（同意前 0… | D-9、D-12 已修；首次下载提示/同意与失败原因已验证（原 U-2 关闭）。截图 03、04；日志 `d9-consent-e2e-run.txt`；终验复跑（2930188）：e2e-m3b 复跑 165/165 PASS（首跑 1 次 163 PASS/1 FAIL，T-3 测试时序竞争，§7.4） |
| AC-PRC-10 | P0 | 通过 | [m3b.md](m3-acceptance-report-b.md)：`e2e`（check 页 `{dock:false, askBox:false, askLink:false}`；离开后恢复）；`api`（check wire 不含 `expected`/`rubric`/`material`，`revealed` 仅判分后出现） | 截图 09、12；终验复跑（2930188）：e2e-m3b 复跑 165/165 PASS（首跑 1 次 163 PASS/1 FAIL，T-3 测试时序竞争，§7.4） |
| AC-PRC-11 | P0 | 通过 | [m3b.md](m3-acceptance-report-b.md)：`e2e`（刷新 `2 of 4` 从下一题续答；离线保留答案 + `Couldn't mark this one`+`Try again`；恢复后同题只判一次 `answered=1 result=right`；`explain rows=1`；单批次断言 `AC-PRC-04/PRC-11 t… | 刷新/断网/失败重试/不重复计分/跨入口单批次全部通过（D-15 已修）；终验复跑（2930188）：e2e-m3b 复跑 165/165 PASS（首跑 1 次 163 PASS/1 FAIL，T-3 测试时序竞争，§7.4） |
| AC-PRC-12 | P0 | 通过 | [m3b.md](m3-acceptance-report-b.md)：`e2e`（权重 30% + 分数 74 → `74% so far`、`70% still to come: Final.`、`you need about 69% on what's left`；目标分输入 85 刷新后保持，`To finish on 85% overall, you nee… | D-5 已修。截图 16–19；终验复跑（2930188）：e2e-m3b 复跑 165/165 PASS（首跑 1 次 163 PASS/1 FAIL，T-3 测试时序竞争，§7.4） |
| AC-PLN-01 | P0 | 通过 | [m3b.md](m3-acceptance-report-b.md)：`e2e`（移除样例后 `GET /today` 自动生成真实计划；显式 rebuild 得 `check/lesson/prepare/review` 4 项；`Add a task`、`Mark done` 刷新保持、`Move to tomorrow` 保持、逾期 nudge `1 task… | D-10 已修（墓碑行不再冻结当日计划）。截图 21、22、22b；终验复跑（2930188）：e2e-m3b 复跑 165/165 PASS（首跑 1 次 163 PASS/1 FAIL，T-3 测试时序竞争，§7.4） |
| AC-PLN-02 | P0 | 通过 | [m3b.md](m3-acceptance-report-b.md)：`e2e`（pace 卡 `Move to` 保存 `ends_on 2027-01-24 -> 2027-02-07`；`Add …` 新 slot `slots 0 -> 1`；计划重绘 `plan tasks=5`；周/月视图）；`api`「study slots and the goal… | D-13 已修。说明：目标完成日/可用时间的 UI 入口仍是“落后”时的 pace 卡（O-2）；终验复跑（2930188）：e2e-m3b 复跑 165/165 PASS（首跑 1 次 163 PASS/1 FAIL，T-3 测试时序竞争，§7.4） |
| AC-PLN-03 | P0 | 通过 | [m3b.md](m3-acceptance-report-b.md)：`e2e`（周视图含 classes/deadlines/plan 块；翻周与回位；月视图含截止日期与班级/学习计数、点日进周；`All deadlines` 列表；点条目 → 截止日期对象）；`api`（session/deadline/plan 数据源） | 截图 28–31；终验复跑（2930188）：e2e-m3b 复跑 165/165 PASS（首跑 1 次 163 PASS/1 FAIL，T-3 测试时序竞争，§7.4） |
| AC-PLN-04 | P0 | 通过 | [m3b.md](m3-acceptance-report-b.md)：`e2e`（看板三列；清单步骤保存；优先级/清单/备注刷新保持；`Move to Doing` 刷新保持；列表视图；搜索过滤与空态；删除）；`api`（`priority`/`started_at`/`checklist`/`starts_at` 持久化） | D-4 已修。截图 23–27；终验复跑（2930188）：e2e-m3b 复跑 165/165 PASS（首跑 1 次 163 PASS/1 FAIL，T-3 测试时序竞争，§7.4） |
| AC-PLN-05 | P0 | 通过 | [m3b.md](m3-acceptance-report-b.md)：`e2e`（截止日期页 `Edit deadline` / `Delete deadline` 控件；课程 Deadlines 视图权重/日期/standing；跨页一致）；`api`（create/edit/delete + `Changed by you.` 溯源 + 删除 404） | D-6 已修。截图 33、34；终验复跑（2930188）：e2e-m3b 复跑 165/165 PASS（首跑 1 次 163 PASS/1 FAIL，T-3 测试时序竞争，§7.4） |
| AC-PLN-06 | P0 | 通过 | [m3b.md](m3-acceptance-report-b.md)：`e2e`（`Plan my week` 保留手工移动块：`re-planned=0 tomorrow=1`；pace 卡改目标/加时段后重绘）；`api`「rebuild after moving a planned block does not plan a second copy …」 | D-3、D-13 已修。截图 32；终验复跑（2930188）：e2e-m3b 复跑 165/165 PASS（首跑 1 次 163 PASS/1 FAIL，T-3 测试时序竞争，§7.4） |
| AC-PLN-07 | P0 | 通过 | [m3b.md](m3-acceptance-report-b.md)：`e2e`（Settings 时区可修改 `controls=2`；日期格式设置可修改 `controls=1`）；`api`（Kiritimati/Pago Pago 边界决定卡片归属日；非法时区 422；周重复学习时段）；`companion` `zone.test.ts` + `startu… | D-7、D-14 已修。截图 35；终验复跑（2930188）：e2e-m3b 复跑 165/165 PASS（首跑 1 次 163 PASS/1 FAIL，T-3 测试时序竞争，§7.4） |
| AC-PLN-08 | P0 | 通过 | [m3b.md](m3-acceptance-report-b.md)：`e2e`（昨日未完成任务 `1 task is behind` + `Move one` 修复并并入今日；逾期截止日期 rose 标记；Today/Week/Coming up/逾期四态区分）；`api`（逾期截止日期口径） | 截图 22b、23；终验复跑（2930188）：e2e-m3b 复跑 165/165 PASS（首跑 1 次 163 PASS/1 FAIL，T-3 测试时序竞争，§7.4） |
| AC-PLN-09 | P1 | 通过 | [m3b.md](m3-acceptance-report-b.md)：`e2e`（Settings 两个旧开关 + 四个提醒开关与默认值（Share 行为 DEV-93 后的单用户事实行）；保存完整四键对象、刷新与第二会话一致；失败回滚；铃铛未读点、Activity 列表与已读持久化、Mark all read、404；N1/N2/reminders off 文案；… | D-8 已修（#27/#32/#45/#46）。截图 35、42 及运行日志；终验复跑（2930188）：e2e-m3b 复跑 165/165 PASS（首跑 1 次 163 PASS/1 FAIL，T-3 测试时序竞争，§7.4） |
| AC-SRC-01 | P0 | 通过 | [m4a](m4a-acceptance-report.md)：R7/ADR-002 口径：官方 `ShellSearchPalette` + `useSearch.ts` + `GET /api/search` 挂载于 `/app`。`e2e`：Ctrl+K 打开并聚焦输入框；idle 提示（`Search across every course…`）；单字… | R7 已获 Operator 确认（`01a2ad39`；ADR-002 Accepted）；2930188 复跑 e2e-m4a 含 DEV-116 3 项通过。 |
| AC-SRC-02 | P0 | 通过 | [m4a](m4a-acceptance-report.md)：`e2e`：course → `/app/courses/<id>`；lesson → `?open=lesson:<nodeId>` 可读；block → `?open=lesson:<nodeId>#block-<blockId>` 滚动到块并闪锚环；冷打开深链同样定位；同路由重复选择再次闪烁… | R7 已获 Operator 确认（`01a2ad39`；ADR-002 Accepted）；2930188 复跑 e2e-m4a 通过。 |
| AC-SRC-03 | P0 | 通过 | [m4a](m4a-acceptance-report.md)：R7.3 口径。`e2e`：课程页打开搜索默认收窄并显示 `In Biology` chip；范围查询带 `course_id` 且排除他课；`×` 放宽并出现 `Only Biology`，点击恢复收窄；空查询 Backspace 放宽；范围内无结果显示官方空态 + `Search everyw… | R7 已获 Operator 确认（`01a2ad39`；ADR-002 Accepted）；2930188 复跑 e2e-m4a 通过。 |
| AC-SRC-04 | P0 | 通过 | [m4a](m4a-acceptance-report.md)：按 R5.5 逐项：`api` 上传 PDF/PPTX/XLSX/TXT/图片/音频/视频均 201 并原字节取回；`e2e` 追加 MD 与 HTML；不支持类型（`.exe`、SVG、`<script>` 开头、仅脚本/无可读正文/不可解码 HTML）422 + 明确原因且不产生条目；HTML… | 终验：#125（3f3bf0a）修复 F-1/F-2 后复验；2930188 上 pnpm test（含 api 测试）与 e2e-m4a 通过。基础路径见报告。 |
| AC-SRC-05 | P0 | 通过 | [m4a](m4a-acceptance-report.md)：`api`/`gaps`：`POST /api/companion/links/unfurl` 存在；私网/回环/元数据/`file:`/BiliMind 域名 422 且不触网；重定向进私网拒绝；无限/非法/PDF 等非 HTML → 422/502；公网页成功提取 title/image/de… | 终验复跑（2930188）：e2e-m4a 64/64 PASS（含 DEV-116 3 项） |
| AC-SRC-06 | P0 | 通过 | [m4a](m4a-acceptance-report.md)：`e2e`：composer 一次选 3 个文件（2 有效 + HTML 提取）→ 全部落入 My notes，原文件名保留，Notes 列表可见；`api`：多文件带 `subject_id` 归档课程，`items?subject_id=` 列出，`title` + `meta.path` 可… | 终验复跑（2930188）：e2e-m4a 64/64 PASS（含 DEV-116 3 项） |
| AC-SRC-07 | P0 | 通过 | [m4a](m4a-acceptance-report.md)：`e2e`：`/app/settings` 9 标签（官方 7：Usage/Preferences/Integrations/Account/Plan & billing/API keys/Team，顺序一致，+ Spending/Local logs）；`/app/settings?sectio… | 终验复跑（2930188）：e2e-m4a 64/64 PASS（含 DEV-116 3 项） |
| AC-SRC-08 | P1 | accepted unknown | [m4a](m4a-acceptance-report.md)：Operator 已接受为已知缺口（目前无账号，2026-12-25，DEV-86）。需 Operator 本人账号/授权（目前无账号）。后端已就绪：Classroom 源接口/失败词表/去重、YouTube API key、MCP 记录、timetable ICS；真实 OAuth 客户端未随本… | 终验复跑（2930188）：e2e-m4a 64/64 PASS（含 DEV-116 3 项） |
| AC-SRC-09 | P0 | 通过 | [m4a](m4a-acceptance-report.md)：`e2e`：Classroom connect 未配置 → 错误提示（`Google Classroom sign-in is not set up on this instance…`）+ 保留入口 + `Try again`；`api`/`integrations`：`503 not_conf… | 终验复跑（2930188）：e2e-m4a 64/64 PASS（含 DEV-116 3 项） |
| AC-SRC-10 | P0 | 通过 | [m4a](m4a-acceptance-report.md)：按 R8（AC 文档 R8.2，PR #116；ADR-010，PR #117）：M4 判定 = 连接状态词表 + 手动 `Sync now`（含失败态、重试与并发保护）；「按官方节奏自动同步（后台定时拉取）」移入 v2（启动条件见 R8.3），不计入 M4 判定。状态词表：connection… | 终验复跑（2930188）：e2e-m4a 64/64 PASS（含 DEV-116 3 项） |
| AC-SRC-11 | P0 | 通过 | [m4a](m4a-acceptance-report.md)：`e2e`：Notion zip 页面 `source:'import'` + `source_ref:'notion:<id>'`，同 zip 第二次导入 `already here`，条目仍唯一；`api`：同一断言；`integrations`：Classroom 课程/截止按 `sourc… | 终验复跑（2930188）：e2e-m4a 64/64 PASS（含 DEV-116 3 项） |
| AC-SRC-12 | P0 | 通过 | [m4a](m4a-acceptance-report.md)：`integrations`：Classroom 断开先 best-effort `revoke()`（revoke 失败不阻塞本地断开）→ 删除连接行 → 已导入 classes/deadlines 保留，之后 `connected:false`、sync `409 not_connected`… | 终验复跑（2930188）：e2e-m4a 64/64 PASS（含 DEV-116 3 项） |
| AC-SRC-13 | P1 | accepted unknown | [m4a](m4a-acceptance-report.md)：Operator 已接受为已知缺口（目前无账号，2026-12-25，DEV-86）。需 Operator 的 Telegram bot token / 转发邮箱（目前无账号）；DEV-94 文档明确此类为 hosted/M5 后端范围。获取方式见 §5 U-2。 | 终验复跑（2930188）：e2e-m4a 64/64 PASS（含 DEV-116 3 项） |
| AC-EXP-01 | P0 | 通过 | [m4b](m4b-acceptance-report.md)：`e2e`（✅ final 113 PASS：页面菜单 Word / Markdown / plain text / Print or save as PDF（R6a）；白板菜单 PNG / PDF；课程菜单 `Download this course` + `Download offline c… | 已覆盖：`.docx`、Markdown、纯文本、页面打印 PDF（R6a）、白板 PNG/PDF、闪卡 CSV+Anki 文本、`.xlsx`、CSV、课程…；终验复跑（7d9e6f2，当时最终 head）：e2e-m4b 113/113 PASS（T-2 修复后）· probe 77/77 · storage-paths 26/26 · offline-open 14/14… |
| AC-EXP-02 | P0 | 通过 | [m4b](m4b-acceptance-report.md)：`e2e`（页面标题+正文与 md/docx/txt 比对；课程 zip 页面 md 含 preview；Cards.csv 含 front/back；Anki txt 含表头与卡片；xlsx 含 `M4 Quiz`；截止日期 CSV/xlsx 含 `M4 Quiz`；任务 CSV 含 `M4 t… | 全部导出格式内容与页面当前数据一致、无截断；课时内容随离线课程页导出（官方 UI 无独立课时导出入口）；日历文件已补齐；终验复跑（7d9e6f2，当时最终 head）：e2e-m4b 113/113 PASS（T-2 修复后）· probe 77/77 · storage-paths 26/26 · offline-open 14/14… |
| AC-EXP-03 | P0 | 通过 | [m4b](m4b-acceptance-report.md)：`e2e`（✅ final：课程菜单 `Download offline course page` 真实下载 `Learning how to learn – offline.html` 1,386,423 B — `#bm-assets` data URI、无外链、无 `__BM_COURSE_… | 断服务后可读、可导航、可交互，0 外网；D-M4B-7 关闭；终验复跑（7d9e6f2，当时最终 head）：e2e-m4b 113/113 PASS（T-2 修复后）· probe 77/77 · storage-paths 26/26 · offline-open 14/14… |
| AC-EXP-04 | P0 | 通过 | [m4b](m4b-acceptance-report.md)：`api`（`POST /api/data/backup {}` → 202 job → 轮询 `ready`/`phase:'done'`/`progress.percent:100`；`result.backup_id` 匹配 `bilimind-backup-<UTC>.zip`、`sha2… | 按 O-11 口径：官方 `Download everything` 是阅读/交换 archive（不含上传件/聊天/设置，文案已明示）；含软件设置的完整备份…；终验复跑（7d9e6f2，当时最终 head）：e2e-m4b 113/113 PASS（T-2 修复后）· probe 77/77 · storage-paths 26/26 · offline-open 14/14… |
| AC-EXP-05 | P0 | 通过 | [m4b](m4b-acceptance-report.md)：`api`（下载 zip 含 `manifest.json` + `companion.db`（integrity_check ok、user_version 1）+ `files/<uploaded>` + `config/config.json` + `logs/acceptance.json… | 业务数据与必要文件齐全，可完整恢复；密钥策略符合文档（O-2）；终验复跑（7d9e6f2，当时最终 head）：e2e-m4b 113/113 PASS（T-2 修复后）· probe 77/77 · storage-paths 26/26 · offline-open 14/14… |
| AC-EXP-06 | P0 | 通过 | [m4b](m4b-acceptance-report.md)：`api`（同环境：`POST /api/data/restore {backup_id}` → job `done`，`source:'backup_id'`/`schema_version:1`/`migrated_from:null`/`pre_restore_snapshot`；变更（改名… | 同环境/全新环境/迁移后数据一致；in-app 恢复保持发起会话有效（运维脚本与 `--restore` 仍回滚 sessions，runbook 已注明，O…；终验复跑（7d9e6f2，当时最终 head）：e2e-m4b 113/113 PASS（T-2 修复后）· probe 77/77 · storage-paths 26/26 · offline-open 14/14… |
| AC-EXP-07 | P0 | 通过 | [m4b](m4b-acceptance-report.md)：`api`（`POST /api/data/delete` 缺/错 confirm → 422 `{code:'confirm_required',retryable:false,errors.confirm}`；`{confirm:'delete-all'}` → 202 job → `done… | 导出全部（archive + Full backup）与删除全部均实测；无专有格式锁定（开放 zip/Word/Markdown/CSV/Anki/xlsx）…；终验复跑（7d9e6f2，当时最终 head）：e2e-m4b 113/113 PASS（T-2 修复后）· probe 77/77 · storage-paths 26/26 · offline-open 14/14… |
| AC-EXP-08 | P0 | 通过 | [m4b](m4b-acceptance-report.md)：`e2e`（延迟 `/items/*/doc`→`Getting … ready…` 进度 toast；注入 `URL.createObjectURL` 抛错→`Couldn't make Welcome to BiliMind.md` 错误 toast、无下载事件、重试成功；课程菜单离线页 42… | 导出/备份/恢复/上传的失败路径、重试、进度与不把半截当成功均验证；轮询进度字段（percent/phase）由 job 契约断言；真实 ENOSPC 未注入…；终验复跑（7d9e6f2，当时最终 head）：e2e-m4b 113/113 PASS（T-2 修复后）· probe 77/77 · storage-paths 26/26 · offline-open 14/14… |
| AC-EXP-09 | P1 | 通过 | [m4b](m4b-acceptance-report.md)：`e2e`（390×844：笔记页 `More for this page` → `Download as Markdown` 真实下载 `Welcome to BiliMind.md`；课程 actions sheet → `Download calendar (.ics)` 真实下载 `Lea… | 三端导出入口与手机下载已补验；其余格式在手机视口未逐一代入执行（共用 `downloadFile`，U-4）；终验复跑（7d9e6f2，当时最终 head）：e2e-m4b 113/113 PASS（T-2 修复后）· probe 77/77 · storage-paths 26/26 · offline-open 14/14… |
| AC-SET-01 | P0 | 通过 | [m4b](m4b-acceptance-report.md)：`e2e`（Account → Profile 显示首字母 `O` 与 `Avatar pictures aren't supported on this self-hosted instance; your initials are shown.`；`Display name` 改为 `Ada… | R6b 已获 Operator 确认（`01a2ad39` / 裁定 `01a2ad3b`；AC 文档 #136；ADR-007 Accepted）；R6c `avatar_url` 422 已验。 |
| AC-SET-02 | P0 | 通过 | [m4b](m4b-acceptance-report.md)：`e2e`（主题 Light/Dark/System 切换并刷新保持；阅读设置 Text size/Typeface/Width/Background → Larger → `Set as default` → 刷新后 105%；课程侧栏折叠 `bm:course-sidebar=closed`… | 侧栏拖拽宽度未逐一操作（走查 `panel-width.ts` localStorage `bm:panel:*`）；终验复跑（7d9e6f2，当时最终 head）：e2e-m4b 113/113 PASS（T-2 修复后）· probe 77/77 · storage-paths 26/26 · offline-open 14/14… |
| AC-SET-03 | P0 | 通过 | [m1](m1-acceptance-report.md)：Settings → AI key：OpenRouter/DeepSeek 列表、当前「In use」、仅末四位（`ends in dddd` / `ends in oooo`）、「Use this key」切换、无完整明文（截图 10）；API `POST /api/credentials` 2… | 无 master key 时 `keys.json` 0600 明文，页面顶部有明确提示（截图 10）；设 `BILIMIND_MASTER_KEY` 时 A…；终验复跑（2930188）：e2e-m1 30/30 PASS · smoke 13/13 PASS |
| AC-SET-04 | P0 | 通过 | [m1](m1-acceptance-report.md)：Settings → Spending：今日 `$0.02 / $2.00` 日上限、Limits 两个输入 + Save limits、Lately 3 条真实调用（截图 11）；harness：`config/ledger.jsonl` 逐笔入账，PUT caps 生效，超限 ask 被阻断并… | 阻断验证以注入一条 $0.02 账本条目达到阈值（fake provider 单次成本 ≈$0.000007，上限下限 $0.01；同 `host.test.…；终验复跑（2930188）：e2e-m1 30/30 PASS · smoke 13/13 PASS |
| AC-SET-05 | P0 | 通过 | [m4a](m4a-acceptance-report.md)：`e2e`：Settings 官方 7 标签 + Spending + Local logs；Integrations 目录 20 项 7 组、连接状态与动作（Timetable `Not connected`/`Add a link`、Classroom `Not available on th… | 终验复跑（2930188）：e2e-m4a 64/64 PASS（含 DEV-116 3 项） |
| AC-SET-06 | P0 | 通过 | [m4b](m4b-acceptance-report.md)：`e2e`（Settings → Account：`Download everything`（archive 真实下载）、`Download full backup`（真实 job + zip 下载）、`Restore from a backup…`（真实上传恢复 + 失败可见可重试）、`Dele… | D-M4B-4 关闭（DEV-90 + DEV-93）；终验复跑（7d9e6f2，当时最终 head）：e2e-m4b 113/113 PASS（T-2 修复后）· probe 77/77 · storage-paths 26/26 · offline-open 14/14… |
| AC-SET-07 | P0 | 通过 | [m4b](m4b-acceptance-report.md)：`e2e`（Preferences 含 REMINDERS 三开关 + Browser notifications 通道说明；Today's plan 关闭→保存→刷新保持；共 6 开关 = Quiet AI + Make me try first + 4 提醒）；既有 `reminders-no… | 浏览器通知通道在 `127.0.0.1` 安全上下文可用；不支持/拒绝态文案走查 `reminders.ts`；终验复跑（7d9e6f2，当时最终 head）：e2e-m4b 113/113 PASS（T-2 修复后）· probe 77/77 · storage-paths 26/26 · offline-open 14/14… |
| AC-SET-08 | P0 | 通过 | [m4b](m4b-acceptance-report.md)：`e2e`（9 标签官方顺序 `Usage｜Spending｜Preferences｜Integrations｜Account｜Plan & billing｜API keys｜Team｜Local logs`；默认 Usage；未知 `?section` 回退 Usage；8 个深链正确；Plan… | 对照 `exported/i18n/locales/en/settings.json:5-12`；D-M4B-6 关闭；终验复跑（7d9e6f2，当时最终 head）：e2e-m4b 113/113 PASS（T-2 修复后）· probe 77/77 · storage-paths 26/26 · offline-open 14/14… |
| AC-SET-09 | P0 | 通过 | [m4b](m4b-acceptance-report.md)：`e2e`（Sign out → `/login`、旧 token 401、重新登录数据在；Account `Delete my account` 真实执行：确认流 → 删除全部业务数据/文件/设置/密钥/备份，保持登录可用并落到空应用；账户菜单提供 Settings/Sign out）；`api… | “Delete account＝删除 Operator 全部数据”已真实执行；D-M4B-4 关闭。注：delete-all 只保留发起删除的会话，其它 AP…；终验复跑（7d9e6f2，当时最终 head）：e2e-m4b 113/113 PASS（T-2 修复后）· probe 77/77 · storage-paths 26/26 · offline-open 14/14… |
| AC-SET-10 | P0 | 通过 | [m4b](m4b-acceptance-report.md)：`e2e`（Quiet AI 开：笔记页 `[aria-label="Ask Bili"]` 2→0 且刷新保持，关：恢复；Make me try first 保存并保持；Share 行为静态诚实行 `No classes on this self-hosted instance. Nothing… | Quiet AI 隐藏 AI 入口（设备级）；try-first 真实改变对话 grounding；Share 不伪造共享；终验复跑（7d9e6f2，当时最终 head）：e2e-m4b 113/113 PASS（T-2 修复后）· probe 77/77 · storage-paths 26/26 · offline-open 14/14… |
| AC-SET-11 | P0 | 通过 | [m4b](m4b-acceptance-report.md)：`api`（`{provider:'custom', base_url, models:{fast,smart}, key}` → 201 `id:3`/active/仅末四位；后续 ask 发往 `base_url` 且 `model='custom-fast'`；无效配置/bilimind 端… | D-M4B-2 关闭；终验复跑（7d9e6f2，当时最终 head）：e2e-m4b 113/113 PASS（T-2 修复后）· probe 77/77 · storage-paths 26/26 · offline-open 14/14… |
| AC-SET-12 | P0 | 通过 | [m4b](m4b-acceptance-report.md)：`api`（真实 ask 后 `usage.today_usd === spending.today_usd > 0`、`week_usd`、`on[]` 和 = `week_usd`、`plan:'local'`、`self_hosted:true`、`credits:0`、`packs:[]`… | D-M4B-1 关闭；终验复跑（7d9e6f2，当时最终 head）：e2e-m4b 113/113 PASS（T-2 修复后）· probe 77/77 · storage-paths 26/26 · offline-open 14/14… |
| AC-AI-01 | P0 | 通过 | [m2-acceptance-report-b.md](m2-acceptance-report-b.md)：对话相关入口见 §3.0；R-1 非对话入口见 §3.1（`e2e-m2-nonchat-ai.mjs` 23 项全 PASS；provider 调用 count：`ask=5 map=1 gaps=1 check_write=1 check_grade=2`）；截图 18–27 | 对话/助手/动作/草案/测验/绘图/课时入口由 DEV-46 实测；R-1 非对话入口（Today Ask / Plan my week / Ask for…；终验复跑（2930188）：e2e-m2-chat 122/122 PASS；e2e-m2-nonchat-ai 23/23（cdc4ec2，路径未变） |
| AC-AI-02 | P0 | 通过 | [m2-acceptance-report-b.md](m2-acceptance-report-b.md)：检查：`first answer streams and is stored on a new thread`、`provider called with stored key and stream`（`stream:true`，SSE `start/status/delta/done`）、`fo… | 流式输出、多轮上下文、失败重试实测；终验复跑（2930188）：e2e-m2-chat 122/122 PASS；e2e-m2-nonchat-ai 23/23（cdc4ec2，路径未变） |
| AC-AI-03 | P0 | 通过 | [m2-acceptance-report-b.md](m2-acceptance-report-b.md)：检查：`scope=current course`、`scope=all material`、`scope=current material (page)`、`answer shows a source chip and quote`、`source chip carries the cited… | 引用带来源、原文与可点击定位；资料未覆盖路径由 prompt 约束（`prompt.ts:31` “If the material does not say……；终验复跑（2930188）：e2e-m2-chat 122/122 PASS；e2e-m2-nonchat-ai 23/23（cdc4ec2，路径未变） |
| AC-AI-04 | P0 | 通过 | [m2a](m2a-acceptance-report.md)：`api-m2a`「uploads parseable material types…」（5 类文件内容提取进入 prompt）；「extracts a date from pasted text only after the user confirms…」；「reads an exam time… | 贴文/考试时间表 PDF → 待确认 signal（`inbox_count` 计入）；`signals/:id/apply` 前 deadlines 为空，…；终验复跑（2930188）：e2e-m2a 44/44 PASS |
| AC-AI-05 | P0 | 通过 | [m2a](m2a-acceptance-report.md)：同 AC-CRT-01 / AC-CRT-02 证据（草案→可编辑→确认创建；参数变化与修订重生成） | —；终验复跑（2930188）：e2e-m2a 44/44 PASS |
| AC-AI-06 | P0 | 通过 | [m2a](m2a-acceptance-report.md)：同 AC-CRT-07 / AC-CRT-08 证据（单块改写、整课重新生成、手改、历史恢复；含 `code` 块可生成、D-2 改写保留引用）；E2E 与 API | 首轮 `code` 改写不可达由 D-1 修复解除；终验复跑（2930188）：e2e-m2a 44/44 PASS |
| AC-AI-07 | P0 | 通过 | [m2-acceptance-report-b.md](m2-acceptance-report-b.md)：检查：`create_page`、`create_cards`、`quiz card`、`create plan tasks`、`write_lesson`（含测验块渲染）；截图 06、07、09 | 笔记/页面、闪卡、测验、计划任务、课时（含测验评估块）真实创建、可打开、可保存；评分标准/项目题/学习建议未以独立入口单独生成（属于课时生成 writer /…；终验复跑（2930188）：e2e-m2-chat 122/122 PASS；e2e-m2-nonchat-ai 23/23（cdc4ec2，路径未变） |
| AC-AI-08 | P0 | 通过 | [m3b.md](m3-acceptance-report-b.md)：`e2e`/`api` 同 `AC-PRC-05`：选择/多选/填空/数字/排序程序判定；简答/论述/项目 rubric 分项+分数+通过状态+引用原文反馈；重提交重新判分；teach-back 追问后判分；`Ask about what I missed` 带入错题与作答；判分失败（无 key… | D-1/D-12 已修。口语题判分按 AC 归属 M5（AC-CRT-13）。截图 03b、11、12–15；终验复跑（2930188）：e2e-m3b 复跑 165/165 PASS（首跑 1 次 163 PASS/1 FAIL，T-3 测试时序竞争，§7.4） |
| AC-AI-09 | P0 | 通过 | [m3a](m3a-acceptance-report.md)：`e2e-m3a` AC-NOTE-07 组（引用带真实资料、编造引用丢弃、无资料明说且不调用模型）；`api-m3a` gaps 用例（prompt 含 `THE STUDENT'S NOTES`、`[E1 · photosynthesis.md]` 与原文）；`defects` D-4（FIX… | 与 NOTE-07 同源：输出带可定位引用（file 项 `item_id` + 标签 `photosynthesis.md`），无足够资料时 `no-mat…；终验复跑（2930188）：e2e-m3a 146/146 PASS；e2e-m3a-defects 10 FIXED · e2e-m3a-u2 10/10（早前 head） |
| AC-AI-10 | P0 | 通过 | [m2-acceptance-report-b.md](m2-acceptance-report-b.md)：检查：`create_board: mind map becomes a whiteboard with stored objects`（`item_updates` 1 条）、`mind map whiteboard reopens`（canvas + 标题）；截图 17 | 思维导图真实写入白板对象并可重开；知识图谱/结构化学习内容以课程草案主题结构（AC-CHAT-07）与白板思维导图覆盖；终验复跑（2930188）：e2e-m2-chat 122/122 PASS；e2e-m2-nonchat-ai 23/23（cdc4ec2，路径未变） |
| AC-AI-11 | P0 | 通过 | [m2-acceptance-report-b.md](m2-acceptance-report-b.md)：检查：`2D SVG drawing renders`、`3D scene renders a canvas with labelled parts`、`drawing saves as a note and exposes Open`、`saved drawing reopens`、`3D dr… | 教学示意图/SVG/3D 场景渲染、保存、重开与失败原因实测；终验复跑（2930188）：e2e-m2-chat 122/122 PASS；e2e-m2-nonchat-ai 23/23（cdc4ec2，路径未变） |
| AC-AI-12 | P1 | 通过 | [m5b](m5b-acceptance-report.md)：`api`（未配置 `unavailable/disabled` + message + allowance，不调图像端点；配置后生成一次、`files/` 落盘、`/api/illustration-files/<id>.png` 字节一致、块水合、账本 $0.0387、`plan_cap`、失… | 按 ADR-009：真实图像生成未配置记 unknown，不声称「真实可用」；获取方式见 U-2；终验复跑（2930188）：e2e-m5b 78/78 PASS · e2e-dev144 23/23 PASS；e2e-m4-settings 80/80（1d14d1e） |
| AC-AI-13 | P0 | 通过 | [m2-acceptance-report-b.md](m2-acceptance-report-b.md)：同 AC-CHAT-06：7 类动作对象均落库并可重新打开（note/page、cards、board、plan-tasks、deadlines、course、lesson） | 对话内要求执行动作全部真实创建，无“只显示不落盘”；终验复跑（2930188）：e2e-m2-chat 122/122 PASS；e2e-m2-nonchat-ai 23/23（cdc4ec2，路径未变） |
| AC-AI-14 | P1 | 通过 | [m5b](m5b-acceptance-report.md)：`api`（TTS 503 结构化 `retryable:false`+`switch`；配置后 voices 200、合成 `{url,seconds,voice,cached}`、clip Bearer+cookie `audio/mpeg` 字节一致、缓存命中、上游 502 `retryab… | O-1 裁定不构成 AC 缺口（官方组件同为会话内状态）；DEV-138 关闭态 P3 文案范围外；终验：DEV-138（#131，0f37abf）补正「已配置但开关 off」文案；2930188 上 e2e-m5b 78/78 通过（含 DEV-138 2 项）；真实 TTS/STT unknown（ADR-009… |
| AC-AI-15 | P1 | 通过 | [m5b](m5b-acceptance-report.md)：`api`（未配置 503 `capability:'stt'`；配置后 multipart → `{text,language,cached}`、转发 `/audio/transcriptions`、内容缓存、空录音 422；转写写入录音 `meta.transcript`+`preview`… | 「结果编辑入口」由 DEV-134 跟踪（范围外）；「可重开/可搜索/可重新转写」本轮已验证；终验复跑（2930188）：e2e-m5b 78/78 PASS · e2e-dev144 23/23 PASS；e2e-m4-settings 80/80（1d14d1e） |
| AC-AI-16 | P1 | 通过 | [m5b](m5b-acceptance-report.md)：`api`（对话附件 `image_url` data URI + 回答落线程；文本模型 400 → `unsupported_capability` `retryable:true`+`switch` 重试成功；文本服务课表照片 422 结构化 vision 拒绝；视觉 custom 服务 20… | 真实 Operator 视觉模型调用本环境无 key，记 unknown（U-1，获取方式见 §5）；Q3 已确认视觉为已配置能力；终验复跑（2930188）：e2e-m5b 78/78 PASS · e2e-dev144 23/23 PASS；e2e-m4-settings 80/80（1d14d1e） |
| AC-AI-17 | P0 | 通过 | [m1](m1-acceptance-report.md)：同 AC-SET-04：3 次调用入账（0.000007 / 0.000003 / 注入 0.02），超限 `blocked`；log summary `calls=3 blocked=1 cost_usd=0.02001`；阻断消息：「Today's model spend is $0.0200… | 同上，无真实付费调用；终验复跑（2930188）：e2e-m1 30/30 PASS · smoke 13/13 PASS |
| AC-AI-18 | P0 | 通过 | [m2-acceptance-report-b.md](m2-acceptance-report-b.md)：检查：`saved note opens from the action card`、`generated lesson opens and renders its blocks`、`generated note reopens with its content and editor`、`gene… | 保存→重开→编辑→参与后续流程（练习/今日计划）实测；测验结果落服务端，刷新/重开/跨设备可见（D-1 关闭）；“重新生成”（课时块重写）属于 AC-CRT-…；终验复跑（2930188）：e2e-m2-chat 122/122 PASS；e2e-m2-nonchat-ai 23/23（cdc4ec2，路径未变） |
| AC-AI-19 | P0 | 通过 | [m1](m1-acceptance-report.md)：harness：DeepSeek 与 OpenRouter preset 分别配置、切换后 ask 经 SSE 成功返回；请求分别到 `api.deepseek.com` / `openrouter.ai` 且带各自 key；egress guard 阻止 `bilimind.com/*`；`BI… | 未用真实 Operator key 实网调用（无 key、不产生费用）；获取方式见 §6 U-3；终验复跑（2930188）：e2e-m1 30/30 PASS · smoke 13/13 PASS |
| AC-AI-20 | P0 | 通过 | [m2-acceptance-report-b.md](m2-acceptance-report-b.md)：检查：`no key`、`401/402/429/5xx/400/timeout/empty`（含类别标签、Try again、问题保留、无假回答落库）、`Try again`、`failed turn keeps the earlier answer`（同 AC-CHAT-11）；不支持能力：`… | 7 类 provider 故障 + 能力不支持均有明确错误类别、可操作重试、不写假结果、已有内容不丢；`Switch AI model` 指向 Setting…；终验复跑（2930188）：e2e-m2-chat 122/122 PASS；e2e-m2-nonchat-ai 23/23（cdc4ec2，路径未变） |
| AC-HOST-01 | P0 | 通过 | [m5b](m5b-acceptance-report.md)：`api` + `e2e`（三端视口互写、并发字段合并/同字段后写胜/单行/时长累加/文档 CRDT/偏好/`changes`；0 外网、0 错误；截图 02–04） | 同 round 1/2（R4 口径）；终验复跑（2930188）：e2e-m5b 78/78 PASS · e2e-dev144 23/23 PASS；e2e-m4-settings 80/80（1d14d1e） |
| AC-HOST-02 | P0 | 通过 | [m4a](m4a-acceptance-report.md)：同 `AC-SRC-01/02/03`：官方 `/api/search` 覆盖课程/课时/内容块/资料/笔记并返回可跳转 `hit.url`；内容块定位到 `#block-` 并可见高亮；`e2e` 全链路通过。 | R7 已获 Operator 确认（`01a2ad39`；ADR-002 Accepted）；2930188 复跑 e2e-m4a 通过。 |
| AC-HOST-03 | P0 | 通过 | [m4b](m4b-acceptance-report.md)：`api`（默认备份 zip 含 `companion.db` + `files/` + `config/` + `manifest.json`；同环境与全新环境恢复后上传文件字节、页面/白板、设置与偏好一致；运维脚本 `backup.sh`/`restore.sh` 往返同样通过）；`e2e`（… | 设置内与运维脚本两条路径均实测；D-M4B-4/5 关闭；终验复跑（7d9e6f2，当时最终 head）：e2e-m4b 113/113 PASS（T-2 修复后）· probe 77/77 · storage-paths 26/26 · offline-open 14/14… |
| AC-HOST-04 | P0 | 通过 | [m4b](m4b-acceptance-report.md)：`api`（`{url:null}`→POST 签发 `/api/companion/feed/<token>.ics`→无会话 GET 200 `text/calendar; charset=utf-8`/`no-store`/`BEGIN:VCALENDAR`+截止日期事件、HEAD 200、… | D-M4B-3 关闭；真实 Google/Apple/Outlook 客户端订阅未执行（U-1）；终验复跑（7d9e6f2，当时最终 head）：e2e-m4b 113/113 PASS（T-2 修复后）· probe 77/77 · storage-paths 26/26 · offline-open 14/14… |
| AC-HOST-05 | P1 | accepted unknown | [m4a](m4a-acceptance-report.md)：同 `AC-SRC-08`；Operator 已接受为已知缺口（目前无账号，2026-12-25，DEV-86）。获取方式见 §5 U-3。 | 终验复跑（2930188）：e2e-m4a 64/64 PASS（含 DEV-116 3 项） |
| AC-HOST-06 | P1 | 通过 | [m5a](m5a-acceptance-report.md)：入口存在（课程菜单 `Invite coursemates` + 课程 Class 面板 `Create share link` / `Read-only link is on`）；`/shared/<code>` 与官方邀请 URL 形态 `/join/<code>` 未登录可读、内容正确（主题… | 终验复跑（2930188）：e2e-m5a 68/68 PASS（含 AC-UI-07 全站控件审计重跑） |
| AC-HOST-07 | P1 | 通过 | [m5b](m5b-acceptance-report.md)：同 `AC-AI-14`（音频/口语/对话交互与未配置态；`e2e` 截图 05/16） | 同 AI-14 备注；终验复跑（2930188）：e2e-m5b 78/78 PASS · e2e-dev144 23/23 PASS；e2e-m4-settings 80/80（1d14d1e） |
| AC-HOST-08 | P1 | 通过 | [m5b](m5b-acceptance-report.md)：同 `AC-AI-12`（生成/存储/水合/账本 + 未配置态；`e2e` 截图 15/16） | 同 AI-12 备注；终验复跑（2930188）：e2e-m5b 78/78 PASS · e2e-dev144 23/23 PASS；e2e-m4-settings 80/80（1d14d1e） |
| AC-HOST-09 | P1 | 通过 | [m5b](m5b-acceptance-report.md)：同 `AC-AI-15`（转写缓存/保留/重转写/编辑入口范围外；`e2e` 截图 17/18） | 同 AI-15 备注；终验复跑（2930188）：e2e-m5b 78/78 PASS · e2e-dev144 23/23 PASS；e2e-m4-settings 80/80（1d14d1e） |
| AC-HOST-10 | P1 | 通过 | [m5b](m5b-acceptance-report.md)：同 `AC-AI-16`（图片理解与导入全链路；音频/视频理解取决于 provider 能力，当前 Operator 服务无音频/视频模型，走明确拒绝；`m5a-api` 覆盖照片资料建课与关闭拒绝） | 真实视觉调用 unknown（U-1）；终验复跑（2930188）：e2e-m5b 78/78 PASS · e2e-dev144 23/23 PASS；e2e-m4-settings 80/80（1d14d1e） |
| AC-HOST-11 | P0 | 部分通过 | [m5b](m5b-acceptance-report.md)：9 项逐条见 §4（`api` HOST-11、`e2e` 搜索/手机/分享、`m5a` final 68 PASS·0 XFAIL、`m4b`、`m4-gaps`） | 6 通过（含 classes，按 DEV-120 终验 / DEV-122 D4 口径，DEV-120 done）· 1 部分（mobile 属最终审计）·…；终验：9 项中 7 项通过（#2 mobile 由 `e2e-final-del` 桌面 1440×900 + 手机 390×844 全流程补证）、2 项 unknown（#4 Moodle 真实连接；#9 零配置 A… |
| AC-DATA-01 | P0 | 通过 | [m5b](m5b-acceptance-report.md)：`api`（13 类对象重启后逐项读回 + SQLite 表计数 + `files/` 文件数）；全 web 套件（`data-management` 等）通过 | 同 round 1/2；终验复跑（2930188）：e2e-m5b 78/78 PASS · e2e-dev144 23/23 PASS；e2e-m4-settings 80/80（1d14d1e） |
| AC-DATA-02 | P0 | 通过 | [m5b](m5b-acceptance-report.md)：`api`（13 类对象生命周期矩阵：写入→读取→重登→退出重登→重启→`user_version=0→SCHEMA_VERSION`（v2，DEV-124）迁移，每步全通过；迁移快照存在）+ `e2e`（刷新 / 关浏览器重开 / 退出重登 / 重启四步；截图 01） | DEV-124 引入 schema v2 后断言随 `SCHEMA_VERSION` 更新；终验复跑（2930188）：e2e-m5b 78/78 PASS · e2e-dev144 23/23 PASS；e2e-m4-settings 80/80（1d14d1e） |
| AC-DATA-03 | P0 | 通过 | [m3a](m3a-acceptance-report.md)：`e2e-m3a`（两设备并发编辑同一笔记：Alpha/Beta 均保留、两设备刷新一致、无重复笔记；同一白板并发：两 sticky 均存活、两设备刷新恢复；stale device's row-menu move keeps the pin the other device just set；终… | §9.7 判据 1–6 全部满足（逐条见 §12.3）：1 文档面 Yjs CRDT，两设备并发零丢失、无分裂副本、刷新一致；2 行面不同字段字段级合并（`e…；R4 Operator 已接受（DEV-76 `01a2a881`；AC 文档 #136 同步；ADR-006 Accepted）；R4-3..6 守卫通过。 |
| AC-DATA-04 | P0 | 通过 | [m4b](m4b-acceptance-report.md)：`api`（上传 PNG → Bearer 200 字节一致、cookie 200、Range 206；host 重启+重登后同文件可取回；复制数据根到新路径后新 host 可取回）；`e2e`（课程 `Add materials → Upload files` 成功、`Filed under`… | 可下载/预览，可迁移存储目录；终验复跑（7d9e6f2，当时最终 head）：e2e-m4b 113/113 PASS（T-2 修复后）· probe 77/77 · storage-paths 26/26 · offline-open 14/14… |
| AC-DATA-05 | P0 | 通过 | [m5b](m5b-acceptance-report.md)：`api`（课程生成 `queued/generating`+`draft`→`ready`、失败原因+重试、已完成不丢；对话 SSE `start/delta/done`、失败 `retryable:true` 后重试保存；转写一次性 `{text,language,cached}`+缓存（DE… | 转写无伪造进度，按契约一次性 + UI busy 态；终验复跑（2930188）：e2e-m5b 78/78 PASS · e2e-dev144 23/23 PASS；e2e-m4-settings 80/80（1d14d1e） |
| AC-DATA-06 | P0 | 通过 | [m4b](m4b-acceptance-report.md)：`api`（in-app `/api/data/*`：同环境 `backup_id` 与全新环境 raw zip 恢复后 `bootstrap` 行集、页面/白板文档、上传字节、偏好、caps、凭据、聊天与备份点一致；运维脚本 `backup.sh`/`restore.sh` 往返：`--incl… | 两条备份路径均验证；默认归档不含 `auth.json`/`keys.json`，全新环境需 `--include-secrets`+同主密钥（O-2）；终验复跑（7d9e6f2，当时最终 head）：e2e-m4b 113/113 PASS（T-2 修复后）· probe 77/77 · storage-paths 26/26 · offline-open 14/14… |
| AC-DATA-07 | P0 | 通过 | [m4b](m4b-acceptance-report.md)：`api`（unversioned `user_version=0` 数据根启动时自动 `VACUUM INTO backups/pre-migration-v0-<UTC>.db`（integrity ok、user_version 0、行在）并迁移到 v1，数据保留、登录可用，事件 `back… | 迁移前自动快照满足“升级前自动或提示备份”；失败可回滚且数据完好；回滚路径已声明。Docker 真实镜像升级/回滚未执行（Docker 不可用，U-2）。D-…；终验复跑（7d9e6f2，当时最终 head）：e2e-m4b 113/113 PASS（T-2 修复后）· probe 77/77 · storage-paths 26/26 · offline-open 14/14… |
| AC-DATA-08 | P0 | 通过 | [m4b](m4b-acceptance-report.md)：`api`（`files/` 拒写 → 上传 500 `{code:'storage_io',message:'…Nothing was saved…',hint,retryable:true}`、无新行、无 tmp 残留、`storage` 日志事件；修复后重试 201；删除 blob 后 GE… | D-M4B-10 关闭（DEV-108 `02e5ac3` 已入基线）。真实 ENOSPC/存储损坏未注入（U-3，以目录拒写与合同体拦截代理）；DEV-10…；终验复跑（7d9e6f2，当时最终 head）：e2e-m4b 113/113 PASS（T-2 修复后）· probe 77/77 · storage-paths 26/26 · offline-open 14/14… |
| AC-DATA-09 | P0 | 通过 | [m1](m1-acceptance-report.md)：退出后 cookie 清空、旧 token 401、后退与直达均回 `/login`（e2e-m1）；重新登录后数据完整（Review done 状态保留） | —；终验复跑（2930188）：e2e-m1 30/30 PASS · smoke 13/13 PASS |
| AC-DATA-10 | P0 | 通过 | [m4b](m4b-acceptance-report.md)：`api`（delete-all job `done`：12 个集合全空、凭据/备份为空、`files/` 空、`config/config.json` 与 `keys.json` 不存在、`backups/` 空、`auth.json` 保留、日志重置仅 `delete-all ok`、mark… | D-M4B-4 关闭；终验复跑（7d9e6f2，当时最终 head）：e2e-m4b 113/113 PASS（T-2 修复后）· probe 77/77 · storage-paths 26/26 · offline-open 14/14… |
| AC-DEL-01 | P0 | 通过 | DEV-33 §2/§9；`git diff 5899658 2930188 -- apps/companion/exported` 为空（729 文件 0/0/0，`final-main-2930188/b1-exported-proof.txt`）；5 文件 overlay blob == 迁移前 exported；ADR-011；fork 元数据 parent `bilimind/desktop` | 首轮 B-1 已按 Operator 裁定方案 A 关闭（PR #139 `2930188`）；`exported/` 零改动恢复；2930188 重建复跑 typecheck/test/e2e-m2a/m3a/m3b/e2e-final-del 等通过 |
| AC-DEL-02 | P0 | 通过 | M1 §2 `AC-UI-01`；终验（2930188）：`e2e-m1` 30/30 PASS、`e2e-m5a` AC-UI-07 33 路由 / 0 断链 / 0 404 / 0 空白 | D4：非 exported 的 hosted 路由按基线不新造，优雅 not-found |
| AC-DEL-03 | P0 | 通过 | `AC-HOME/CRS/CRT/CHAT/NOTE/BRD/PRC/PLN/SRC/EXP/SET` 共 115 条：全部 P0 通过；`AC-CRT-13` 按 ADR-009 通过（未配置态）；`AC-SRC-08/13` 为 accepted unknown（P1） | R3a/R6b/R7 已确认（01a2ad39）、R3b/R4 已同步（#136）；ADR-009 真实能力 unknown（§8） |
| AC-DEL-04 | P0 | 通过 | `AC-AI-01..20`：文本对话/建课生成/改写/判分/笔记动作/闪卡/测验/白板/可视化/视觉协议全部经 fake provider 实测落盘并可重开编辑；`AC-AI-12/14/15` 未配置态「原因+重试+设置链接」通过、配置态协议与 UI 以 fake provider 通过 | 按 ADR-009：真实 TTS/STT/图像生成与真实 Operator 视觉调用为 unknown（§8）；不声称真实可用；未用官方服务 |
| AC-DEL-05 | P0 | 通过 | M3-A §2 `AC-BRD-01..10` 全通过；终验（2930188）`e2e-m3a` 146/146 PASS；`e2e-m3a-defects` 10 FIXED（早前 head） | 含 R1 荧光笔/直线、AI map/retry、两设备 CRDT |
| AC-DEL-06 | P0 | 通过 | M4-A 14 通过 + 3 accepted unknown；M4-B 25/25；终验（2930188）`e2e-m4a` 64/64 PASS、`e2e-m5a` 68/68 PASS；历史 head：`e2e-m4b` 113/113、probe 77/77、storage 26/26、offline 14/14 | `AC-SRC-10` 按 R8 收窄（Operator 已批准）；3 条 P1 accepted unknown；`AC-SRC-04` F-1/F-2 已修复 |
| AC-DEL-07 | P0 | 通过 | `apps/web/test/e2e-final-del.mjs` 于 2930188：**37/37 PASS**，桌面 1440×900 与手机 390×844 各完整走通一次（登录→建课→学课时→检查 4/4→复习→笔记→白板→任务→日历→搜索→Markdown 导出→Full backup） | 0 外部请求 / 0 页面错误 / 0 意外控制台错误 / 无失败 API；截图 `final-main-2930188/del07/` |
| AC-DEL-08 | P0 | 通过 | `e2e-final-del`：浏览器 0 外部请求；host 外发仅 `api.deepseek.com`（fake provider，0 `bilimind.com`/官方域）；各 E2E 断言 0 外部请求；M1 `AC-SU-04..07` + egress guard | 数据位于 `BILIMIND_DATA_DIR`；真实 provider 走 Operator 自配 key |
| AC-DEL-09 | P0 | 通过 | 终验（2930188）`e2e-m5a` AC-UI-07 重跑：33 路由 / 1595 可交互控件 / 12 内部链接 / 断链 0 / stub 文案 0；9 个 Settings 标签、主题、Activity、Ctrl+K 搜索、Integrations、AI capabilities、三端视口无溢出/空白；`e2e-final-del` 无假控件 | DEV-138（#131）、DEV-116（#134）、DEV-144（#133/#138）已修并合入；仅余 DEV-100（backlog，`/api/materials` 非 UI 死路径）与 D4 优雅 not-found |
| AC-DEL-10 | P0 | 通过 | `LICENSE` AGPL-3.0；根/web/companion `package.json` `AGPL-3.0-only`；`Dockerfile:35-36` 复制 LICENSE/README；登录页/About 非官方声明与上游链接；README「Self-hosted BiliMind Web (this fork)」明示来源 | `exported/` 已还原上游（0 修改官方文件 → 无需 AGPL §5(a) 修改声明）；首轮 B-1 关闭 |
| AC-DEL-11 | P0 | 通过 | DEV-146 演练记录 `docs/runbooks/drills/2026-12-25-final-delivery-drill.md`（f538ecb，被验 1ce009d）实测干净 Node 部署 `verify.sh` 5/5、备份/恢复（同/新环境 ×2）、v2→v3 升级与回滚；本机另测 `verify.sh` 5/5 ×2 + `backup.sh`/`restore.sh`（`deploy-path-verify.txt`）；M5 文档 #113 已合 | **Docker 级仍如实 unknown**（Docker daemon 不可用：Compose+Caddy、`rollback.sh --to-image`；§8 U-1/U-2）；与演练记录 §13 互链 |
| AC-DEL-12 | P0 | 通过 | 本报告 §3–§5 + 9 份切片报告 + `final-main-2930188/`（日志、B-1/B-2/B-3 proof、`ui07-audit.json`、`del07/`）+ 首轮 `final-evidence/`（历史日志、provenance、deploy-path、dev113 复现） | 193 条均有终判与证据；unknown 均附获取方式（§8） |
| AC-DEL-13 | P0 | 通过 | 在 2930188 上独立复跑 §2 全部套件并对照报告/裁定声明；抽查 B-1 exported/overlay/merged 等价、B-2 演练记录、B-3 AC/ADR、UI-07 审计重跑、DEV-113 修复前后复现；首轮发现并修复 T-1/T-2 | 未发现伪造测试结果或仅凭代码推断通过；首轮 B-1 记录与最终关闭证据均保留 |
| AC-MET-02 | P0 | 通过 | 切片报告矩阵（`m1`/`m2a`/`m2b`/`m3a`/`m3b`/`m4a`/`m4b`/`m5a`/`m5b`）179 条 + 本报告 §3/§5 的 AC-DEL/MET 14 条；最终 main `2930188` 全量矩阵与 `final-main-2930188/` 证据索引 | 逐条列出通过/失败/unknown 及证据；unknown 均单列并写明获取方式；无待复跑、无未记录项 |

## 6. 交付收尾状态与未决项（非阻塞）

- **DEV-145 / DEV-33**：Operator 已于 2026-12-25T13:50Z 置 `done`；本轮为收尾核对——在 `2930188` 上重建复跑并更新本报告。
- **交付状态**：`2930188` 时点 open PR = 0；follow-up（§1.2）中 #132/#133/#134/#135/#136/#137/#138/#139 均已合入 main；本报告更新以 docs-only PR 提交（回链 DEV-145 / DEV-33），不改变产品行为。
- **`e2e-final-del` 接入 CI**：PR #140（`ci(web): gate final delivery acceptance e2e in web smoke (DEV-145)`）已合入 `6f4340c`：`ci.yml` web smoke 在 `e2e-m5b` 后 / DEV-110 前新增 step（`BILIMIND_E2E_STRICT=1` + `FINAL_DEL_EVIDENCE_DIR`，timeout 15 min 不变）；本报告 PR 创建前 open PR = 0，PR #141 为本轮唯一 open PR。
- **非阻塞遗留**：
  1. DEV-146 演练记录的 Docker 级项（Compose+Caddy 干净部署、`rollback.sh --to-image`、公网域名 ACME/真机 HTTPS）保持 unknown，获取方式见 §8 U-1/U-2；Node 路径与升级/回滚已实测。
  2. ADR-009 能力边界：真实 TTS/STT/图像生成与真实视觉调用 unknown（Operator 当前服务不具备），未配置态与 fake 配置态已验（U-5/U-6）。
  3. `AC-HOST-11` 保持「部分通过」：9 项中 7 项通过（含 mobile 由 `e2e-final-del` 桌面+手机全流程补证）、2 项 unknown（Moodle 真实连接、零配置 AI 全能力按 ADR-009）。
  4. `AC-SU-14` 保持 unknown（真机 HTTPS，U-1）；DEV-100 保持 `backlog`（非 UI 死路径，U-13）。
  5. 真实 provider 质量/计费与官方实站对照 unknown（U-3/U-4），获取方式已列。
  6. 测试侧偶发 T-3（`e2e-m3b` 日历 Peek，1/3 次；复跑通过，非产品回归，§7.4）——建议另立测试稳定性单；不影响最终判定。

## 7. 验收过程、blocker 关闭记录与缺陷

### 7.1 B-1 关闭记录（首轮发现 → 方案 A → 复核通过）

- **首轮发现（`0f37abf`，verified）**：相对上游 `5899658`，`apps/companion/exported/` 5 文件被 PR #29（`51b0ab1`）/ #41（`a74db5c`）直接修改：`checks.ts`、`types.ts`、`useNodePlayer.ts`、`check.vue`、`runner.worker.ts`（+61/−20，无增删文件）；无例外授权/ADR，违反 ADR-001 / RFC-0001 C1 / PRD G4。首轮证据：`docs/qa/final-evidence/exported-provenance.txt`。
- **Operator 裁定（`01a2ad39` → `01a2ad3b`）**：授权 @trigger 代裁，选 **方案 A**：5 文件当前内容按原路径迁入 `apps/companion/overlay/`；`exported/` 还原上游 `5899658`；理由：守住 `exported/` 零改动不变量、官方文件不需要 AGPL §5(a) 修改声明；`merge.mjs` 先拷 exported 后拷 overlay（overlay 胜）为既定机制。@index 归档 **ADR-011**（Accepted）。
- **实现与合入**：PR #139（@palette）→ `2930188`（10 文件：5 exported 还原 + 5 overlay 新增，+2777/−61；不改产品逻辑）。
- **收尾复核（`2930188`，verified）**：
  - `git diff --stat 5899658 2930188 -- apps/companion/exported` **为空**；`exported/` = 729 文件，0 增 / 0 删 / 0 改（相对上游）。
  - 5 文件：`overlay` blob == 迁移前 exported（`0f37abf`）blob；`exported` blob == 上游 `5899658` blob。
  - `merged/`（合并构建产物）5 文件：工作树 `overlay==merged`、LF 归一后 == 迁移前 exported（工作树 CRLF 来自 `core.autocrlf=true`）。
  - 重建后复跑通过（§2）：`pnpm typecheck`、`pnpm test`、`e2e-m2a`、`e2e-m3a`、`e2e-m3b`、`e2e-final-del`、`e2e-m4a`、`e2e-m5a`、`e2e-m5b`、`e2e-m1`、`e2e-m2-chat`。
  - **结论**：B-1 关闭；**AC-DEL-01 / AC-DEL-10 转「通过」**。证据：`docs/qa/final-evidence/final-main-2930188/b1-exported-proof.txt`、`docs/adrs/011-b1-exported-zero-modification-overlay-migration.md`。

### 7.2 B-2 关闭记录（DEV-146 演练记录）

- PR #132 合入 `f538ecb`：新增 `docs/runbooks/drills/2026-12-25-final-delivery-drill.md`（被验 `1ce009d`；Node 24 源码路径），并修正 runbook/self-hosting/README 的索引、拼写与恢复示例。
- 记录结果：干净部署 `verify.sh` 5/5 + Edge 登录 Today；备份默认不含密钥（`secrets_included=0, integrity=ok`）；同环境/全新环境 ×2 恢复；v2（`5d42499`）→ v3 升级（`backup:pre-migration:ok` + `migration:schema:ok(from:2,to:3)` + 快照 `pre-migration-v2-*.db`）；回滚（旧版 `schema_newer` 拒绝且不改数据；旧版 `restore.sh` + 旧版代码恢复 v2 成功）；定向迁移/jobs 测试 35/35。
- **互链**：演练记录 §13 指向 `docs/qa/final-acceptance-report.md`；本报告在 AC-DEL-11 / AC-SU-12 与 U-2 引用该记录（`docs/runbooks/drills/2026-12-25-final-delivery-drill.md`）。
- **结论**：B-2 关闭；**AC-DEL-11 / AC-SU-12 以记录互证转「通过」**；Docker 级项保持 unknown（§8 U-1/U-2）。证据：`docs/qa/final-evidence/final-main-2930188/b2-drill-proof.txt`。

### 7.3 B-3 关闭记录（产品口径与决策记录）

- **确认来源**：Operator 评论 `01a2ad39`（12:42:55Z「批准你给我裁决」）授权 @trigger 代裁；裁定 `01a2ad3b`（12:44:27Z）：R3a / R6b / R7 全部确认；既有的 R3b（DEV-70 `01a2a853`）/ R4（DEV-76 `01a2a881`）/ R8（DEV-86）确认记录保留。
- **文档同步（PR #136 `dde22d1`）**：`docs/product/bilimind-self-hosted-web-acceptance-criteria.md` 与 `m3a-ac-rulings.md`：R3a / R6b / R7 标「Operator 已确认」、确认记录表与 AC 行同步；`git grep "Operator 待确认" -- docs/product` = **0**。
- **ADR 同步（PR #137 `119d977`）**：ADR-002（R7）/ ADR-005（R3a+R3b）/ ADR-007（R6b）→ **Accepted**；ADR-003 过时一行修正；新增 ADR-011（B-1 方案 A，Accepted）；ADR README 索引同步。ADR-006 保留一条历史说明（记录 PR #136 同步 R4，非待确认）。
- **结论**：B-3 关闭；AC-NOTE-01、AC-SET-01、AC-SRC-01..03、AC-HOST-02 按已确认口径判通过。证据：`docs/qa/final-evidence/final-main-2930188/b3-ac-adr-proof.txt`。

### 7.4 首轮 D-1 / D-2、T-1 / T-2 与本轮 T-3（测试侧记录）

- **D-1（P3，PR #125 `3f3bf0a`）**：HTML 提取 F-1（未闭合 `<svg>` 文本漏入正文）/ F-2（UTF-16LE HTML 误判 `audio/mpeg`）——首轮在 `cdc4ec2` 复现（`docs/qa/final-evidence/dev113-repro-main.txt`），修复后复测（`dev113-repro-final.txt`）：F-1 保存正文 `"Visible"`、F-2 → 201 `text/plain`、正常 HTML `"Normal body"`；AC-SRC-04 / AC-NOTE-09 / AC-NOTE-11 通过。`2930188` 上 `pnpm test`（含新增 api 测试）与 `e2e-m4a` 通过。
- **D-2（P3，PR #126/#127 `1ce009d`）**：未知 settings `?section=` 归一 URL；`e2e-m4-settings` 80/80、`e2e-m5a` 68/68（`1d14d1e`）；`2930188` 上 `e2e-m5a` 68/68 PASS。
- **T-1（测试侧，`e2e-m3b.mjs`）**：AC-PRC-08 断言在 `Readiness said…` 头部出现后立即读 body，而「What it covers」主题行二次异步加载（`d/[id].vue:60-72,472`）；`cdc4ec2` 首跑 164 PASS / 1 FAIL；修复为等待 `Checked ·` 与 `Missed in` 两行（真实数据信号，非 sleep）后 `1d14d1e` 165/165；`2930188` 165/165 PASS。失败日志保留：`docs/qa/final-evidence/logs/e2e-m3b-cdc4ec2-first-run.txt`。
- **T-2（测试侧，`e2e-m4b.mjs`）**：AC-SET-08 旧正则 `!/Upgrade|…/i` 命中 DEV-125 的诚实说明 `Upgrades and credit packs…`；`1d14d1e` 首跑 112 PASS / 1 FAIL；按 `e2e-m4-settings.mjs` 同口径改为检查控件文本与价格（含说明文案存在）；`7d9e6f2` 113/113。失败日志保留：`docs/qa/final-evidence/logs/e2e-m4b-1d14d1e-stale-guard.txt`。
- **首轮测试侧环境观察**：`TZ=UTC pnpm test` 在 `7d9e6f2` 首跑中 `packages/core` 的 esbuild-bundle 用例 5s 超时（并发负载），复跑全绿（`logs/pnpm-test-7d9e6f2-core-timeout.txt`）；`2930188` 本轮 `pnpm test` 一次通过。

**T-3（测试侧偶发，未改测试/产品；记录并建议后续单）— `e2e-m3b` 日历 Peek 对话框偶发未打开**

- **现象（verified）**：`2930188` 首跑 `e2e-m3b.mjs` **163 PASS / 1 FAIL**：`calendar` 段在点击 week 网格的 `Final` chip 后 `getByRole('dialog')` 等待 10s 超时（`section` 中止，该段后续 2 项未执行；日志 `final-main-2930188/logs/e2e-m3b.txt`）。随后两次复跑：165/165 PASS / 165/165 PASS（`e2e-m3b-rerun1.txt`、`e2e-m3b-rerun2.txt`）。
- **根因（inferred，代码对照）**：`exported/app/components/companion/calendar/WeekGrid.vue:175-179` 在挂载时 `scroller.scrollTo({ top: px(firstView(starts)) })` 产生异步 `scroll` 事件；`exported/app/components/companion/calendar/Peek.vue:64-71` 在 capture 阶段监听 `window` 的 `scroll`，凡不在卡片内的滚动即 `emit('close')`。测试在网格刚渲染即点击 `Final` chip；若挂载滚动事件在 Peek 挂载之后到达，Peek 立即关闭 → dialog 永不出现。`calendar` 相关代码自首轮至 `2930188` 未变更 → 非产品回归（官方 `exported/` 行为；Peek 注释「a scroll of the grid closes it」）。
- **频率**：`2930188` 上 3 次运行 1 次失败（1/3）；首轮历史（`1d14d1e`）165/165。
- **建议（后续测试稳定性单，@filter lane）**：点击前等待网格挂载滚动稳定（等待 `main .om-scroll` 的 `scrollTop` 连续帧不变后再点击，无需 sleep）；或（需上游/overlay 评估）把 Peek 的 scroll 关闭限定在网格滚动容器内。本轮按 docs-only 范围不改测试与产品；不影响 AC-PLN-03 判定（同一套件复跑 165/165 通过，且 `AC-PLN-03` 其余断言与历史多轮通过）。

### 7.5 P3 后续项关闭状态

| 项 | 内容 | 状态 |
|---|---|---|
| DEV-116 | Today Ask Bili 抽屉内 composer「+」菜单被遮挡（z-index）+ Esc 关闭抽屉 | **已修并合入** `d4bb582`（#134）；`e2e-m4a` 3 项 DEV-116 检查本轮通过 |
| DEV-138 | Speaking/Dialogue「已配置但开关 off」文案 | **已修并合入** `0f37abf`（#131）；`e2e-m5b` 78/78（含 2 项）本轮通过 |
| DEV-144 | Transcript 保存失败焦点 + capabilities 加载前控件闪现 | **已修并合入** `72b80a0`（#133）+ 回归探针 `eb8fc18`（#138）；本轮 `e2e-dev144` 23/23 PASS |
| DEV-100 | `DropBar` / `/api/materials` 死路径（非 UI，`m4a-probe` 404） | `backlog`（非阻塞；§8 U-13） |
| M4-B O-19 | 少量次要写路径不展示存储 `hint`（对话附件托盘等） | 记录在案，非阻塞 |

## 8. unknown / accepted unknown 清单与获取方式

见 §4.2（U-1..U-13）。共 **unknown 1 条**（`AC-SU-14`）与 **accepted unknown 3 条**（`AC-SRC-08/13`、`AC-HOST-05`，Operator 已接受：目前无账号，2026-12-25，DEV-86）；另列非 AC 的真实能力/环境 unknown（U-2..U-12）与 backlog 项（U-13）。所有 unknown 均写明获取方式。

## 9. 证据索引

- **本报告与矩阵**：`docs/qa/final-acceptance-report.md`（本文件）
- **最终 head `2930188` 复跑证据**：`docs/qa/final-evidence/final-main-2930188/`
  - `tested-sha.txt`、`verified-at-start.txt`、`logs/summary.txt`
  - `logs/typecheck.txt`、`logs/pnpm-test.txt`、`logs/smoke.txt`、`logs/e2e-m1.txt`、`logs/e2e-m2a.txt`、`logs/e2e-m2-chat.txt`、`logs/e2e-m3a.txt`、`logs/e2e-m3b.txt`、`logs/e2e-final-del.txt`、`logs/e2e-m4a.txt`、`logs/e2e-dev144.txt`、`logs/e2e-m5a.txt`、`logs/e2e-m5b.txt`
  - `b1-exported-proof.txt`（`exported` diff 空、overlay 5 文件 blob、`merged/` 等价、ADR-011）、`b2-drill-proof.txt`、`b3-ac-adr-proof.txt`、`delta-proof.txt`
  - `ui07/ui07-audit.json` + 截图（AC-UI-07 最终 head 重跑）、`del07/{desktop,phone}-*.png`（AC-DEL-07 最终 head 截图）
- **首轮分层证据（历史）**：`docs/qa/final-evidence/logs/`（`cdc4ec2`/`1d14d1e`/`7d9e6f2`/`0f37abf` 日志与 T-1/T-2 首跑失败日志）、`docs/qa/final-evidence/exported-provenance.txt`（B-1 首轮 repro）、`deploy-path-verify.txt`、`dev113-repro-main.txt`/`dev113-repro-final.txt`、`ui07/`（`1d14d1e`）、`del07/`（`1d14d1e`）、`tested-sha*.txt`
- **DEV-146 演练记录**：`docs/runbooks/drills/2026-12-25-final-delivery-drill.md`
- **决策记录**：`docs/adrs/011-b1-exported-zero-modification-overlay-migration.md`、`docs/adrs/README.md`、`docs/product/bilimind-self-hosted-web-acceptance-criteria.md`、`docs/product/m3a-ac-rulings.md`
- **切片验收报告**：`docs/qa/m1-acceptance-report.md`、`m2a-acceptance-report.md`、`m2-acceptance-report-b.md`、`m3a-acceptance-report.md`、`m3-acceptance-report-b.md`、`m4a-acceptance-report.md`、`m4b-acceptance-report.md`、`m5a-acceptance-report.md`、`m5b-acceptance-report.md` 及各自证据目录
- **新增守卫**：`apps/web/test/e2e-final-del.mjs`（AC-DEL-07；已随 #135 入 main）；`apps/web/test/e2e-dev144-transcript-nits.mjs`（#138）

## 10. 最终判定与交接

- **最终判定：可交付（无 blocker）**。被验 SHA `2930188`：`AC-DEL-01..13` 全部通过、`AC-MET-02` 通过；全量 193 条 AC：**通过 188 · 部分通过 1（`AC-HOST-11`）· accepted unknown 3 · unknown 1（`AC-SU-14`）· 待复跑 0**。首轮 3 项 blocker（B-1 / B-2 / B-3）均已关闭并附复核证据（§1.1、§7）。
- **告知 Operator**：`AC-HOST-11` 的 2 个 unknown 与 `AC-SU-14`、ADR-009 真实能力、Docker 级演练属于外部账号/环境缺口；获取方式见 §8。`e2e-final-del` 接入 `ci.yml` web smoke 的 PR #140 已合入 `6f4340c`；本报告更新为 docs-only PR（基于 `6f4340c`，回链 DEV-145 / DEV-33）。
- **报告状态**：本轮 docs-only PR（回链 DEV-145 / DEV-33），不改变产品行为；`docs/qa/final-evidence/final-main-2930188/` 为本轮新增证据。
