# 自托管 BiliMind Web 运维 runbook

适用：M1 部署与发布路径。部署 = Docker Compose（`bilimind` + `caddy`）；备份/恢复/回滚脚本在
`deploy/scripts/`，镜像内同一份位于 `/app/ops/`。相关文件：

- `Dockerfile`、`deploy/Dockerfile.caddy`、`.dockerignore`、`docker-compose.yml`、`deploy/Caddyfile`、`deploy/.env.example`
- `deploy/scripts/{backup,restore,rollback,verify}.sh`、`sqlite-tool.mjs`、`hash-password.mjs`
- 本次演练记录：`docs/runbooks/drills/2026-12-23-m1-deploy-drill.md`

## 0. 拓扑与边界

- `bilimind` 容器只监听 Compose 内部网络的 3000（不发布宿主端口）；`caddy` 容器是唯一入口，负责 80/443 与 HTTPS。
- `Caddyfile` 在构建 `caddy` 镜像时拷入镜像（不做宿主文件 bind mount）；改 `deploy/Caddyfile` 后执行
  `docker compose build caddy && docker compose up -d caddy`。
- 数据根 `/data` 在命名卷 `bilimind-data`：`companion.db`、`files/`、`config/`、`logs/`、`backups/`。
- 镜像与仓库不含密钥。`BILIMIND_PASSWORD_HASH`（或首次启动的 `BILIMIND_PASSWORD`）与 `BILIMIND_MASTER_KEY`
  只放在 `.env`（git-ignored）或运行时注入；`.env` 权限建议 `chmod 600`。
- 备份默认不含密钥（`auth.json`、`keys.json`、`master.key`）。

## 1. 首次部署

前置：Docker Engine + Compose v2；域名 A/AAAA 记录指向本机（本机试用可用 `localhost`）；80/443 空闲；
`.env` 就绪。

```sh
cp deploy/.env.example .env
# 1) 密码哈希（至少 12 位；从 stdin 读入，不进 shell 历史）
printf '%s\n' '<你的密码>' | node deploy/scripts/hash-password.mjs   # 填入 BILIMIND_PASSWORD_HASH
# 2) 主密钥（32 字节，base64）
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"   # 填入 BILIMIND_MASTER_KEY
# 3) 设置 BILIMIND_DOMAIN 与 BILIMIND_IMAGE_TAG（版本号，如 1.1.0）

BILIMIND_IMAGE_TAG=1.1.0 docker compose build
docker compose up -d
docker compose ps
```

HTTPS 证书：

- 公网域名：Caddy 自动申请并续期证书（需 80/443 可达）。无需额外步骤。
- `BILIMIND_DOMAIN=localhost`：Caddy 使用内部 CA。导出根证书并信任它（系统或浏览器信任库）：
  ```sh
  docker compose cp caddy:/data/caddy/pki/authorities/local/root.crt ./caddy-root.crt
  ```
  之后把 `./caddy-root.crt` 加入信任库；脚本可传 `BILIMIND_CA_CERT=./caddy-root.crt`。

部署后校验（经 Caddy 的 HTTPS 入口）：

```sh
# 公网域名：
BILIMIND_VERIFY_PASSWORD='<密码>' deploy/scripts/verify.sh https://bilimind.example.com
# 本机 localhost（内部 CA）：
BILIMIND_CA_CERT=./caddy-root.crt BILIMIND_VERIFY_PASSWORD='<密码>' deploy/scripts/verify.sh https://localhost
```

Windows Git Bash / PowerShell 的 `curl` 走 schannel，会因本地 CA 没有吊销列表报 `revocation status is unknown`；脚本在
MINGW/MSYS/CYGWIN 下自动加 `--ssl-no-revoke`（仍校验证书链与主机名）。若想完全不校验证书（仅限本机调试）：
`BILIMIND_VERIFY_INSECURE=1`。

`verify.sh` 检查：`/api/health` 200 ok；未登录 `/api/auth/me` 401；`/app` 返回 SPA 外壳；可选地登录并拉取
`/api/companion/bootstrap`。`BILIMIND_PASSWORD` 明文只用于首次启动生成 `/data/auth.json`，之后从 `.env` 删除。

## 2. 日常检查

- 容器与健康：`docker compose ps`（镜像内 HEALTHCHECK 探 `/api/health`）。
- 日志：`docker compose logs -f --tail 100 bilimind caddy`（`bilimind` 每请求一行 JSON；不记录 key、密码、body）。
- 验收与用量：登录后 `GET /api/logs`（或设置页，DEV-41 提供 UI）；导出 `GET /api/logs/export`。

## 3. 备份

```sh
docker compose exec -T bilimind /app/ops/backup.sh
```

- stdout 最后一行是备份路径；stderr 是过程日志；同时写入验收事件 `backup full ok`（失败写 `backup full error`）。
- 内容：`companion.db`（`VACUUM INTO` 一致性快照，在线可备）、`files/`、`config/`、`logs/`、`manifest.json`
  （`companion_db_sha256`、行数、`sqlite_user_version`、是否含密钥）。
- 默认**不含** `auth.json`、`keys.json`、`master.key`。`--include-secrets` 加入 `auth.json` 与 `keys.json`；
  `master.key` 永不入包，单独存放在密码管理器。
- 位置：`/data/backups/bilimind-backup-<UTC>.tar.gz` + `.sha256`；保留最近 N 份（`--keep N`，默认 7，
  环境变量 `BILIMIND_BACKUP_KEEP`）；只在成功后清理旧包。
- 每日定时（crontab 示例）：
  `0 3 * * * cd /opt/bilimind && docker compose exec -T bilimind /app/ops/backup.sh >> /var/log/bilimind-backup.log 2>&1`
- 离机副本：定期 `docker compose cp bilimind:/data/backups/<file>.tar.gz .` 并拷到另一台机器/NAS。

## 4. 恢复（停服）

**回滚路径（先读）**：恢复前脚本会把现存数据快照到 `/data/backups/pre-restore-<UTC>/`。若恢复结果不对，停服后把
该目录的 `companion.db`、`files/`、`config/` 移回 `/data` 再启动即可回到恢复前状态；`logs/` 在恢复时未被回滚（见下文）。

```sh
docker compose stop bilimind
docker compose run --rm --no-deps -T --entrypoint /app/ops/restore.sh \
  bilimind /data/backups/<name>.tar.gz
docker compose start bilimind
deploy/scripts/verify.sh https://<domain>
```

`restore.sh` 的顺序：校验 `.sha256` → 解包到临时目录 → `PRAGMA integrity_check` → 现存数据快照到
`pre-restore-<UTC>/`（`logs/` 保留原位并复制一份进快照）→ 安装 → 再次 `integrity_check` → 写验收事件 `restore full ok`。
脚本检测到 `companion.db` 仍被进程占用（有 `fuser` 时）会拒绝执行。

- **验收日志**：`logs/acceptance.jsonl` 是实例的实时追加记录，restore 不回滚它——备份点之后写入的事件（含
  `backup:full:ok`）保留，`restore:full:ok` 追加在其后。只有数据根没有现有日志（新环境）时才用归档内的 `logs/`。
  恢复前的日志副本在 `pre-restore-<UTC>/logs/`。
- **同环境恢复**：备份中没有的密钥文件（`auth.json`、`keys.json`、`master.key`）保持不动 → 登录密码与 AI key 无需重搭。
- **新环境恢复**：准备同一 `BILIMIND_MASTER_KEY` 与密码（hash 或首次明文）；用 `--include-secrets` 的备份可带回
  `keys.json` 与 `auth.json`（否则重新录入 AI key）。示例（`docker cp` 进容器，避免宿主目录 bind mount）：
  ```sh
  docker volume create bilimind-restore
  docker create --name bilimind-restore-apply --entrypoint /app/ops/restore.sh \
    -v bilimind-restore:/data bilimind-web:1.1.0 /tmp/backup.tar.gz
  docker cp ./billimind-backup-<ts>.tar.gz       bilimind-restore-apply:/tmp/backup.tar.gz
  docker cp ./billimind-backup-<ts>.tar.gz.sha256 bilimind-restore-apply:/tmp/backup.tar.gz.sha256
  docker start -a bilimind-restore-apply && docker rm bilimind-restore-apply
  docker run -d --name bilimind-restore -v bilimind-restore:/data -p 127.0.0.1:3001:3000 \
    -e BILIMIND_HOST=0.0.0.0 -e BILIMIND_DATA_DIR=/data -e BILIMIND_SPA_DIR=/app/spa \
    -e BILIMIND_PASSWORD_HASH='<hash>' -e BILIMIND_MASTER_KEY='<key>' \
    bilimind-web:1.1.0
  ```

## 5. 升级

**发布前必须在 issue 线程声明回滚路径**：升级前备份文件 `<pre-upgrade.tar.gz>` + 当前镜像 tag `<old-tag>`。

```sh
# 1) 升级前备份（必须，先于任何镜像/数据变更）
docker compose exec -T bilimind /app/ops/backup.sh     # 记下 stdout 的路径
# 2) 构建（或 docker pull 并 tag）新版本镜像；版本号写进 tag，旧 tag 保留不动
BILIMIND_IMAGE_TAG=<new-tag> docker compose build
# 3) 切换：更新 .env 的 BILIMIND_IMAGE_TAG=<new-tag>，然后
unset BILIMIND_IMAGE_TAG    # 若当前 shell 已 export 同名变量，它会覆盖 .env
docker compose up -d --no-deps bilimind
# 4) 冒烟 + 观察（至少 30 分钟）
deploy/scripts/verify.sh https://<domain>
docker compose logs --tail 100 bilimind
```

升级后检查：`/api/health` 200；用原账号登录可见原数据；`/api/logs` 有 `server start ok` 且无持续 `error` 事件。
若未来版本包含 schema 迁移：迁移在宿主启动时执行，升级前备份是硬前提；迁移失败按 §6 回滚。

**触发回滚**：`/api/health` 非 200 持续 2 分钟；无法登录；日志持续 error；关键数据不可见或计数异常。

## 6. 回滚（上一版镜像 + 升级前备份）

```sh
deploy/scripts/rollback.sh --to-image <old-tag> --restore /data/backups/<pre-upgrade>.tar.gz
```

脚本步骤：`docker compose stop bilimind` → 用回滚镜像的 `restore.sh` 恢复升级前备份（`--restore` 可省略：只回镜像、
不动数据）→ `BILIMIND_IMAGE_TAG=<old-tag> docker compose up -d --no-build --no-deps bilimind` → 在容器内轮询
`/api/health`（≤60 s）→ 成功后把 `.env` 的 `BILIMIND_IMAGE_TAG` 改回 `<old-tag>`。

回滚后跑 `deploy/scripts/verify.sh`，并在 issue 线程贴出结果。前置条件：`bilimind-web:<old-tag>` 镜像仍在本地
（升级时不要覆盖旧 tag），且备份文件位于数据卷内 `/data/backups/`。

## 7. 账号与密钥

- **改密码**：生成新 hash → 更新 `.env` 的 `BILIMIND_PASSWORD_HASH` → `docker compose up -d --no-deps bilimind` →
  `docker compose exec -T bilimind node /app/main.cjs --revoke-sessions`（吊销全部会话）。注意 `BILIMIND_PASSWORD_HASH`
  优先级高于 `/data/auth.json`。
- **吊销所有会话（丢失设备）**：`docker compose exec -T bilimind node /app/main.cjs --revoke-sessions`。
- **主密钥轮换**：Vault 不做在线重加密。流程：备份 → 设新 `BILIMIND_MASTER_KEY` → 重启 → 在设置中重新录入 AI key
  （旧 `keys.json` 显示 unreadable，不丢其他数据）。`BILIMIND_MASTER_KEY` 丢失 = AI key 重填，课程/笔记等业务数据不受影响。
- **备份文件保密**：默认备份不含密钥；`--include-secrets` 的包按密钥级保管。

## 8. 故障排查

| 现象 | 检查 | 处理 |
|---|---|---|
| Caddy 502 | `docker compose ps`、`docker compose logs bilimind` | 等 `bilimind` 变 healthy；确认数据卷可写（容器 uid 10001） |
| `/api/health` 非 200 / 页面 503 | 镜像内 `/app/spa/200.html`、`/data` 权限 | 重新构建镜像；确认卷属主为 uid 10001 |
| 登录返回 503 | 未配置密码 | `.env` 设 `BILIMIND_PASSWORD_HASH` 或首次 `BILIMIND_PASSWORD` |
| 登录 429 | 连续失败退避 | 等待 `Retry-After` 秒；确认 `BILIMIND_TRUST_PROXY=1`（Compose 已设） |
| 备份失败 | 磁盘空间、`companion.db` 是否存在 | `df -h`；查看 `backup full error` 验收事件；修复后重跑 |
| 恢复后 401/无法登录 | `auth.json` 与 `BILIMIND_PASSWORD_HASH` | 同环境恢复保留 auth.json；env hash 优先于文件 |
| 回滚脚本报镜像不存在 | `docker image ls bilimind-web` | 升级前先 `docker image tag` 保留旧版本 tag |

## 9. 演练记录

`docs/runbooks/drills/2026-12-23-m1-deploy-drill.md`：本机 `docker compose up` + Caddy HTTPS、经反代登录与 SPA 加载、
备份 → 恢复（同环境 + 新环境）→ 升级/回滚，含命令与输出摘录。
