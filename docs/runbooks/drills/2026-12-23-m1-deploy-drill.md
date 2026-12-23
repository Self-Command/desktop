# M1 部署演练记录 — 2026-12-23（DEV-42）

- **环境**：Windows 11 Pro for Workstations + Docker Desktop 4.100.0（Linux engine 29.9.3，Hyper-V VM）。
  演练时主机空闲物理内存不足，默认 4096 MB VM 无法启动，临时把 VM 内存调为 2048 MB（演练后恢复原设置）。
- **镜像**：`bilimind-web:1.1.0`（466 MB）、`bilimind-caddy:local`（92 MB），均由仓库 Dockerfile 在本机构建。
- **入口**：全部经 Caddy HTTPS（`https://localhost`，Caddy 内部 CA，`--cacert` 校验链）或容器内 `/app/ops/`。
- **结论**：首次部署、经反代登录见 Today、备份（默认 / 含密钥 / 保留策略）、同环境恢复、新环境恢复、
  升级切换、回滚（上一版镜像 + 升级前备份）全部通过。

## 1. compose up + Caddy HTTPS + 登录 Today

- `docker compose up -d` → `bilimind` 变 healthy（镜像内 HEALTHCHECK 探 `/api/health`），`caddy` 监听 80/443；
  `bilimind` 不发布宿主端口（`expose: 3000`）。
- `docker compose cp caddy:/data/caddy/pki/authorities/local/root.crt ./caddy-root.crt` 后：
  `BILIMIND_CA_CERT=./caddy-root.crt BILIMIND_VERIFY_PASSWORD=... sh deploy/scripts/verify.sh https://localhost`
  → 5/5 PASS：`GET /api/health` 200 ok；未登录 `/api/auth/me` 401；`/app` 返回 SPA 外壳；
  `POST /api/auth/login` 返回 token；`GET /api/companion/bootstrap` 返回数据。
- 浏览器（headless Edge，经 Caddy HTTPS；该分支尚无 DEV-41 登录页，用登录 API 写入 `bilimind_token`
  会话 cookie 后打开 `https://localhost/app`）：渲染 Today — "Good evening, Operator"、侧栏
  Today/Tasks/Courses/Notes/Calendar、Get set up 引导、示例课程卡片；无 console / page 错误。
  截图 `today.png` 随 issue 评论附件。

## 2. 备份（默认不含密钥）

- `docker compose exec -T bilimind /app/ops/backup.sh`
  → `/data/backups/bilimind-backup-20261223T103849Z.tar.gz`；stderr `backup ok (secrets_included=0, integrity=ok)`；
  验收日志 `backup:full:ok`。
- 归档：`companion.db`（`VACUUM INTO` 快照；`stats` rows 25 / records 28 / sessions 8）、`files/`（2 个上传文件）、
  `config/`、`logs/`、`manifest.json`（`companion_db_sha256`、`stats`、`secrets_included: false`）。
- 归档中**不含** `auth.json`、`keys.json`、`master.key`（数据根中三者均存在）。
- 保留策略：`--backup-dir /data/backups/keep-test --keep 2` 连续 3 次 → 第 3 次后自动清理最旧一份
  （`pruned old backup: ...103858Z.tar.gz`），只留最新 2 份及其 `.sha256`。
- `--include-secrets`：归档增加 `auth.json`、`keys.json`，`secrets_included: true`；仍不含 `master.key`。

## 3. 恢复（同环境）

- 备份后新增 subject "Drill Subject Beta"，随后：
  ```sh
  docker compose stop bilimind
  docker compose run --rm --no-deps -T --entrypoint /app/ops/restore.sh \
    bilimind /data/backups/bilimind-backup-20261223T103849Z.tar.gz
  docker compose start bilimind
  ```
- 输出：`checksum ok`；`backup verified: {"ok":true,"integrity":"ok","user_version":0,"stats":{"rows":25,"records":28,"sessions":8}}`；
  `restore ok; previous data kept in /data/backups/pre-restore-20261223T104153Z`；重启后 healthy。
- 验证：subjects 回到 [sample, Drill Subject Alpha]（Beta 消失）；AI key 仍在（`deepseek` / `dddd`）；
  上传文件下载 sha256 与上传前一致（`d6941cd0…`）；`/api/logs?kind=restore` 有 `restore:full:ok`。
- **演练中发现并修复**：初版 `restore.sh` 把默认备份中没有的 `auth.json`/`keys.json` 一并移入
  `pre-restore/`，首轮实测 `credentials: []`（AI key 丢失）。已改为归档不含密钥时保持现有密钥不动，复测通过。

## 4. 恢复（新环境）

- 取 `--include-secrets` 备份 `bilimind-backup-20261223T104218Z.tar.gz`（含 `auth.json`、`keys.json`）。
- `docker volume create bilimind-drill-fresh` → 一次性容器 `--entrypoint /app/ops/restore.sh`
  解包（`docker cp` 归档与 `.sha256` 进容器，不 bind mount 宿主目录）→ `checksum ok`、
  `integrity ok`、`stats sessions 12`、`restore ok`，exit 0。
- 以同一 `BILIMIND_MASTER_KEY` 启动 `bilimind-web:1.1.0` 于 `127.0.0.1:3001`：health healthy；
  用原密码登录成功（来自恢复的 `auth.json`）；subjects = [sample, Alpha]；
  `credentials` 显示 `deepseek` / `dddd`（`keys.json` 用同一主密钥解密）；文件 sha256 一致。
- **演练中发现并修复**：重命名后的归档（`/tmp/backup.tar.gz`）校验失败，因为 `.sha256` 内嵌原文件名；
  `restore.sh` 改为比较文件哈希值后通过。

## 5. 升级与回滚

- 升级前备份：`bilimind-backup-20261223T104421Z.tar.gz`（sessions 12）。
- 模拟新版本：`docker tag bilimind-web:1.1.0 bilimind-web:1.1.1-drill`；`.env` 改
  `BILIMIND_IMAGE_TAG=1.1.1-drill`；`docker compose up -d --no-deps --no-build bilimind`
  → 容器重建为 `bilimind-web:1.1.1-drill`，healthy，verify 5/5，数据完整（sample/Alpha/Gamma）。
- 升级后新增 "Drill Subject Gamma" 模拟数据变化。
- 回滚（命令已在 runbook §6 预先声明）：
  ```sh
  deploy/scripts/rollback.sh --to-image 1.1.0 --restore /data/backups/bilimind-backup-20261223T104421Z.tar.gz
  ```
  输出：停服 → 用 1.1.0 镜像的 `restore.sh` 恢复升级前备份（`checksum ok`、`integrity ok`、`restore ok`）→
  启动 `bilimind-web:1.1.0` → `/api/health` green → `.env` 的 `BILIMIND_IMAGE_TAG` 改回 `1.1.0`。
- 验证：verify 5/5；subjects = [sample, Alpha]（Gamma 消失）；AI key 仍在；文件 sha256 一致；
  `/api/logs?kind=restore` 记录升级前备份的 `restore:full:ok`。
- **演练中发现并修复**：caddy 镜像 tag 原本跟随 `BILIMIND_IMAGE_TAG`，升级时 `docker compose up`
  找不到对应 caddy 镜像；已固定为 `bilimind-caddy:local`。`Caddyfile` 改为构建进 caddy 镜像
  （不再 bind mount 单文件：Docker Desktop Hyper-V 会弹文件共享授权并卡住建容器）。

## 6. CI 冒烟（本地）

`node apps/web/test/smoke.mjs`（编译产物 `apps/web/dist/main.cjs` + `apps/companion/test/fake-provider.ts`；
仅用 preload 把发往 `api.deepseek.com` 的 fetch 重定向到本地 fake provider）→ **13/13 PASS**：
health、未登录 401、错误密码 401、登录、bootstrap、SPA 外壳、存 fake key、SSE（start/delta/done，
文本 "Hello from the web"）、fake provider 收到 Bearer key、验收日志、logout 吊销。
同一脚本在 PR 的 `web smoke (ubuntu-latest)` job 中运行。

## 备注

- 演练用的 `.env`（临时密码/主密钥）、卷与镜像均为本机临时物，未入库；演练后已清理卷与容器。
- 未覆盖：登录页 UI（DEV-41 @palette）；真实公网域名 ACME 签发（需 Operator 域名与 80/443）；
  真实 AI provider 调用（CI 与演练均用 fake provider）。
