# 自托管 BiliMind Web 运维 runbook

适用：M1 部署与发布路径；M4 起设置页提供应用内数据管理（备份下载、恢复、删除全部数据），宿主 CLI 增加
`--backup` / `--restore`。部署 = Docker Compose（`bilimind` + `caddy`）；备份/恢复/回滚脚本在
`deploy/scripts/`，镜像内同一份位于 `/app/ops/`。相关文件：

- `Dockerfile`、`deploy/Dockerfile.caddy`、`.dockerignore`、`docker-compose.yml`、`deploy/Caddyfile`、`deploy/.env.example`
- `deploy/scripts/{backup,restore,rollback,verify}.sh`、`sqlite-tool.mjs`、`hash-password.mjs`
- 演练记录：`docs/runbooks/drills/2026-12-23-m1-deploy-drill.md`（M1，Docker 路径）、
  `docs/runbooks/drills/2026-12-25-final-delivery-drill.md`（最终交付：Node 路径 + 升级 v2→v3 + 回滚）

## 0. 拓扑与边界

- `bilimind` 容器只监听 Compose 内部网络的 3000（不发布宿主端口）；`caddy` 容器是唯一入口，负责 80/443 与 HTTPS。
- `Caddyfile` 在构建 `caddy` 镜像时拷入镜像（不做宿主文件 bind mount）；改 `deploy/Caddyfile` 后执行
  `docker compose build caddy && docker compose up -d caddy`。
- 数据根 `/data` 在命名卷 `bilimind-data`：`companion.db`、`files/`、`config/`、`drafts/`、`logs/`、`backups/`，
  以及密钥文件 `auth.json`、`keys.json`、`master.key`。
- 镜像与仓库不含密钥。`BILIMIND_PASSWORD_HASH`（或首次启动的 `BILIMIND_PASSWORD`）与 `BILIMIND_MASTER_KEY`
  只放在 `.env`（git-ignored）或运行时注入；`.env` 权限建议 `chmod 600`。
- 备份默认不含密钥（`auth.json`、`keys.json`、`master.key`）。
- 数据管理有两条路径：**应用内**（设置页数据管理区，运行中的宿主 `/api/data/*`，无需停服；恢复为进程内短暂切换）与
  **运维脚本**（`deploy/scripts/`，恢复需停服）。部署清单与 CI 无新增必需环境变量；可选
  `BILIMIND_BACKUP_KEEP`（默认 7）与 `BILIMIND_RESTORE_MAX_BYTES`（默认 2 GiB）均有默认值。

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
- 数据与备份状态：设置页数据管理区，或 `GET /api/data/status`（`version`、`schema_version`、`storage` 的
  `free_bytes` / `total_bytes` / `writable`、`backups`、`database`、`active_job`）。
- 验收事件（`logs/acceptance.jsonl`）：`backup full ok|error`（含 CLI `--backup`）、`restore full ok|error`（含 CLI `--restore`）
  格式不变；M4 新增 `backup pre-migration ok|error`、`migration schema ok|error`、`data delete-all ok|error`，以及存储故障的
  `storage request error`（宿主路由）/ `storage api error`（companion API），kind 为 `storage`。

## 3. 备份

M4 起两种备份容器并存于 `/data/backups/`：文件名前缀相同（`bilimind-backup-<UTC>`）、扩展名不同，互不干扰；
保留份数都读 `BILIMIND_BACKUP_KEEP`（默认 7），但各自只清理自己格式的旧包。

| 路径 | 容器 | 触发 | 恢复方式 |
|---|---|---|---|
| 运维脚本 `backup.sh` | `.tar.gz` + `.sha256` | 容器内命令、crontab | `deploy/scripts/restore.sh` 或 `rollback.sh --restore`（停服，§4.2） |
| 应用内设置页 / CLI `--backup` | `.zip` + `.sha256`（格式 `bilimind-backup/1`，布局与 `backup.sh` 一致） | 设置页数据管理区、`node /app/main.cjs --backup` | 应用内恢复（不停服，§4.1）或 CLI `--restore`（停服，§4.3） |

两者默认都不含密钥；`backup.sh --include-secrets` 与应用内 `include_secrets: true` 都只额外加入 `auth.json` 与
`keys.json`，`master.key` 永不入包。`restore.sh` 只解 `.tar.gz`；应用内恢复只接受 `.zip`。

**应用内数据管理（`/api/data/*`）通用约定**（同样适用于 §4.1 恢复与 §7 删除）：

- 鉴权与现有 `/api/*` 相同：`Authorization: Bearer <token>`（SPA 自动携带）；下载也需带 Bearer（SPA 用 `fetch` + blob），
  不能把下载地址当裸链接打开；不接受 cookie。
- 成功返回 `200/202` + `{ "data": ... }`；失败返回 `{ "code", "message", "hint"?, "retryable", "errors"? }`，错误码见 §9.1。
- 长操作（backup / restore / delete）异步执行：`POST` 返回 `202 { data: Job }`，进度轮询 `GET /api/data/jobs/:id`；
  页面刷新后用 `GET /api/data/jobs`（最近任务，新→旧）恢复进度显示。`backup` 终态 `ready`（可下载），`restore` / `delete` 终态 `done`；
  失败终态 `failed`，`error = { code, message, hint, retryable }`。
- 同一时刻只允许一个数据操作；有运行中任务时新 `POST` 返回 `409 data_op_in_progress`（`retryable: true`）。
- Job 在内存中保留最近 50 个，宿主重启后历史 Job 查不到；磁盘上的备份仍可列出、下载、恢复。
- 服务器端备份列表：`GET /api/data/backups`（`backup_id`、`filename`、`size_bytes`、`created_at`、`sha256`，新→旧）。

### 3.1 运维脚本备份（`.tar.gz`）

```sh
docker compose exec -T bilimind /app/ops/backup.sh
```

- stdout 最后一行是备份路径；stderr 是过程日志；同时写入验收事件 `backup full ok`（失败写 `backup full error`）。
- 内容：`companion.db`（`VACUUM INTO` 一致性快照，在线可备）、`files/`、`config/`、`logs/`、`manifest.json`
  （`companion_db_sha256`、行数、`sqlite_user_version`、是否含密钥）。
- 默认**不含** `auth.json`、`keys.json`、`master.key`。`--include-secrets` 加入 `auth.json` 与 `keys.json`；
  `master.key` 永不入包，单独存放在密码管理器。
- 位置：`/data/backups/bilimind-backup-<UTC>.tar.gz` + `.sha256`；保留最近 N 份（`--keep N`，默认 7，
  环境变量 `BILIMIND_BACKUP_KEEP`）；只在成功后清理旧 `.tar.gz`。
- 每日定时（crontab 示例）：
  `0 3 * * * cd /opt/bilimind && docker compose exec -T bilimind /app/ops/backup.sh >> /var/log/bilimind-backup.log 2>&1`
- 离机副本：定期 `docker compose cp bilimind:/data/backups/<file>.tar.gz .` 并拷到另一台机器/NAS。

### 3.2 应用内备份与 CLI `--backup`（`.zip`）

- **设置页**：数据管理区触发 `POST /api/data/backup`（可选体 `{ "include_secrets": false }`；默认不含密钥）。
  任务 `ready` 后从 `GET /api/data/backups/:backup_id/download` 下载；响应带 `Content-Disposition: attachment`、
  `Content-Length`、`Cache-Control: no-store`。
- **服务端存放**：`<数据根>/backups/bilimind-backup-<UTC>.zip` + `.sha256`，先写 `.partial` 再原子改名；同一 UTC 秒内多份备份
  自动追加序号（`-2`、`-3`…，如 `bilimind-backup-<UTC>-2.zip`），列表与裁剪按时间 + 数值序号排序（`-10` 比 `-2` 新）；成功后只保留最近
  `BILIMIND_BACKUP_KEEP`（默认 7）份 `bilimind-backup-*.zip`。失败时 `.partial` 被清理、Job 为 `failed`、不产生备份条目
  （不把半截文件当成功）。
- **包内容**：`manifest.json`（`format: "bilimind-backup/1"`、`sqlite_user_version`、`secrets_included`、`stats`）、
  `companion.db`（`VACUUM INTO` 一致快照 + `PRAGMA integrity_check`）、`files/**`、`config/**`、`logs/acceptance.jsonl`；
  可选 `keys.json`、`auth.json`。不含 `master.key`、`backups/`、`drafts/`。
- **密钥**：默认不含；`include_secrets: true`（或 CLI `--include-secrets`）才带 `auth.json` + `keys.json`；
  `master.key` 永不入包。
- **验收日志**：`backup full ok|error`（格式不变）。
- **CLI（与 API 同一引擎，可在服务运行时执行）**：

  ```sh
  docker compose exec -T bilimind node /app/main.cjs --backup [--include-secrets] [--out /data/backups/<name>.zip]
  ```

  成功 stdout JSON `{ ok: true, path, backup_id, filename, size_bytes, sha256, created_at, manifest }`；失败 stderr JSON
  `{ ok: false, error: { code, message, hint, retryable } }`、退出码 1。源码运行用
  `node apps/web/dist/main.cjs --backup --data-dir <dir>`（同样支持 `--out FILE`）。`--out FILE` 写到指定路径时
  不写 `.sha256` 旁文件、不裁剪 `backups/` 里的旧包。
- **离机副本**：`docker compose cp bilimind:/data/backups/<file>.zip .`；下载到本机的备份文件由用户自行保管
  （§7 删除全部数据会清空服务器端 `backups/`）。

## 4. 恢复

**回滚路径（先读）**：两条恢复路径都会先把现存业务数据快照到 `/data/backups/pre-restore-<UTC>/`（`logs/` 保留原位并复制一份进快照；
应用内恢复还会保留原 `auth.json`、`keys.json` 的副本）。若恢复结果不对，停服后把该目录的 `companion.db`、`files/`、`config/`
（如快照中有 `auth.json`、`keys.json` 也一并）移回 `/data` 再启动即可回到恢复前状态；`logs/` 在恢复时未被回滚（见下文）。
注意 `backups/` 会被「删除全部数据」一并清空（§7）。

两条路径按容器区分：**应用内恢复只接受 `.zip`**（§4.1，走运行中的宿主，不停服，进程内短暂切换）；**`restore.sh` 只解 `.tar.gz`**（§4.2，停服）。
离线 CLI `--restore <archive.zip>` 是 `.zip` 的停服路径（§4.3）。

### 4.1 应用内恢复（`.zip`，不停服）

- **入口**：设置页数据管理区——选择服务器上的备份，或上传 `.zip`；都走 `POST /api/data/restore`（`202 { data: Job }`）。
  - 选择服务器备份：JSON `{ "backup_id": "bilimind-backup-<UTC>.zip" }`（来自 `GET /api/data/backups`）；`backup_id` 格式不对
    `422 invalid_request`，服务器上没有该文件 `404 backup_not_found`。
  - 上传 zip：原始 body（`Content-Type` 为 `application/zip`、`application/x-zip-compressed`、`application/octet-stream` 或省略）；
    先流式落盘并限额，成功后才创建 Job。不支持 multipart（`415 unsupported_media_type`）。上限 `BILIMIND_RESTORE_MAX_BYTES`
    （默认 2 GiB，超出 `413 archive_too_large`）；空上传 `422 invalid_request`。
- **只接受**应用内 / CLI `--backup` 产出的 `.zip`（`bilimind-backup/1`），不接受 `.tar.gz`。
- **流程**：解包到暂存目录（路径穿越 / 条目数 / 解压总量限制）→ 校验 `manifest.json`（格式、sha256、db 字节数）→
  对解出的 `companion.db` 做 `PRAGMA integrity_check` → 按 `user_version` 迁移到当前 schema（旧版备份可用；备份 schema
  高于本版则 `422 schema_newer`、不动现有数据）→ 现有业务数据移入 `backups/pre-restore-<UTC>/` 快照（`logs/` 复制一份进快照）→ 安装 → 重开。
- **同环境**：活日志 `logs/acceptance.jsonl` 不回滚；未在包内的 `auth.json` / `keys.json` / `master.key` 保持不动（包内带
  `auth.json` / `keys.json` 时覆盖当前文件）；发起恢复的会话保持有效。**全新环境（空数据根）**：采用包内 `logs/`（若有），其余同上。
- **失败**：安装前任何失败都不动现有数据；安装/重开失败会从 `pre-restore` 快照自动回滚，Job 为 `failed`（`restore_failed`）；
  连原库也重开不了时 `restore_failed` 为不可重试，需重启宿主。
- **结果**（`done` 后）：`{ source, backup_id, restored_at, files_restored, bytes_restored, schema_version, migrated_from, pre_restore_snapshot }`
  （`source` 为 `backup_id` 或 `upload`；`pre_restore_snapshot` 为快照目录名 `pre-restore-<UTC>`）。
- **验收日志**：`restore full ok|error`。

### 4.2 运维脚本恢复（`.tar.gz`，停服）

```sh
docker compose stop bilimind
docker compose run --rm --no-deps -T --entrypoint /app/ops/restore.sh \
  bilimind /data/backups/<name>.tar.gz
docker compose start bilimind
deploy/scripts/verify.sh https://<domain>
```

`restore.sh` 的顺序：校验 `.sha256` → 解包到临时目录 → `PRAGMA integrity_check` → 现存数据快照到
`pre-restore-<UTC>/`（`logs/` 保留原位并复制一份进快照）→ 安装 → 再次 `integrity_check` → 写验收事件 `restore full ok`。
脚本检测到 `companion.db` 仍被进程占用（有 `fuser` 时）会拒绝执行。它只解 `.tar.gz`；`.zip` 用应用内恢复（§4.1）或 CLI `--restore`（§4.3）。

- **验收日志**：`logs/acceptance.jsonl` 是实例的实时追加记录，restore 不回滚它——备份点之后写入的事件（含
  `backup:full:ok`）保留，`restore:full:ok` 追加在其后。只有数据根没有现有日志（新环境）时才用归档内的 `logs/`。
  恢复前的日志副本在 `pre-restore-<UTC>/logs/`。
- **同环境恢复**：备份中没有的密钥文件（`auth.json`、`keys.json`、`master.key`）保持不动 → 登录密码与 AI key 无需重搭。
  `--include-secrets` 的归档带有 `auth.json` 时会替换当前文件（登录密码回到备份时的 hash；`.env` 的 `BILIMIND_PASSWORD_HASH` 仍优先）。
- **会话回滚（需重新登录）**：恢复的 `companion.db` 含备份时刻的 `sessions` 表——备份之后签发的浏览器会话在恢复后失效，
  页面返回 401，重新登录即可（业务数据不受影响）。`restore.sh` 不保留当前会话；只有应用内恢复保留发起恢复的会话（§4.1）。
- **新环境恢复**：准备同一 `BILIMIND_MASTER_KEY` 与密码（hash 或首次明文）；用 `--include-secrets` 的备份可带回
  `keys.json` 与 `auth.json`（否则重新录入 AI key）。示例（`docker cp` 进容器，避免宿主目录 bind mount）：
  ```sh
  docker volume create bilimind-restore
  docker create --name bilimind-restore-apply --entrypoint /app/ops/restore.sh \
    -v bilimind-restore:/data bilimind-web:1.1.0 /tmp/backup.tar.gz
  docker cp ./bilimind-backup-<ts>.tar.gz       bilimind-restore-apply:/tmp/backup.tar.gz
  docker cp ./bilimind-backup-<ts>.tar.gz.sha256 bilimind-restore-apply:/tmp/backup.tar.gz.sha256
  docker start -a bilimind-restore-apply && docker rm bilimind-restore-apply
  docker run -d --name bilimind-restore -v bilimind-restore:/data -p 127.0.0.1:3001:3000 \
    -e BILIMIND_HOST=0.0.0.0 -e BILIMIND_DATA_DIR=/data -e BILIMIND_SPA_DIR=/app/spa \
    -e BILIMIND_PASSWORD_HASH='<hash>' -e BILIMIND_MASTER_KEY='<key>' \
    bilimind-web:1.1.0
  ```

### 4.3 CLI 离线恢复（`.zip`，停服）

```sh
docker compose stop bilimind
docker compose run --rm --no-deps -T bilimind --restore /data/backups/<name>.zip
docker compose start bilimind
deploy/scripts/verify.sh https://<domain>
```

- 需先停服；检测到运行中的宿主即报 `db_in_use`（`retryable: true`）、退出码 1。
- 流程：校验 → 在暂存区把库迁移到当前 schema → 快照现有数据 → 安装；校验/迁移阶段失败不改现有数据，安装失败自动回滚
  `pre-restore-<UTC>` 快照。成功 stdout `{ "ok": true, ...restore result }`（字段同 §4.1，`source: "cli"`、`backup_id: null`）；
  失败 stderr `{ "ok": false, "error": ... }`、退出码 1。
- 会话同 `restore.sh` 回滚到备份点（不保留当前会话）：恢复后原浏览器会话失效，需重新登录（§4.2）。
- 验收日志：`restore full ok|error`（`source: "cli"`）。
- 源码运行：`node apps/web/dist/main.cjs --restore <archive.zip> --data-dir <dir>`。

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

**启动迁移与自动快照**（M4 起）：

- 宿主启动读取 `PRAGMA user_version`；当前 `main` 的 `schema_version = 3`（v1 基线：现有 schema + 历史 `finish_kind` 归一化；v2
  仅新增 `course_shares` 分享表；v3 仅新增 `jobs` 长任务表与两个索引）。旧数据根 `user_version = 0`、`1` 或 `2` 走同一路径迁移到 3。
- `user_version < 当前`：先 `VACUUM INTO` 写 `backups/pre-migration-v<from>-<UTC>.db`（**仅数据库**，验收事件
  `backup pre-migration ok`；同秒重名追加 `-2`…），再按顺序迁移；每个迁移单独事务，成功后记 `migration schema ok`。
  自动快照写不出则记 `backup pre-migration error`、拒绝迁移、启动失败（`storage_*`），数据不动。
- 迁移失败：事务回滚，DB 保持上一版本且数据完好；启动失败并给出 `migration_failed`（含快照路径），记 `migration schema error`。
  回滚 = 用上一版镜像启动，或恢复该快照 / 升级前备份（§6）。
- `user_version > 当前`（数据由更新版本创建）：拒绝启动（`schema_newer`），不碰数据。
- 与本节「升级前必须备份」的关系：自动快照只包含 `companion.db`，不含 `files/`、`config/`；
  升级前全量备份（§3）仍是硬前提，两者互补。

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

- 若数据已被新版本迁移到更高的 `user_version`，旧镜像会以 `schema_newer` 拒绝启动（不碰数据）；此时按本节用 `--restore`
  恢复升级前 `.tar.gz` 全量备份。`backups/pre-migration-v<from>-<UTC>.db` 只是仅数据库快照，不是 `rollback.sh --restore` 的输入格式。

## 7. 删除全部数据（不可恢复）

设置页数据管理区的删除入口走运行中的宿主：`POST /api/data/delete`，请求体必须为 `{ "confirm": "delete-all" }`
（也接受 `"DELETE"`；缺失或值不对返回 `422 confirm_required`）。后果说明、二次确认与「先备份」由设置页呈现
（界面需提示：下载到本机的备份文件由用户自行保管）。无需停服；同一时刻只允许一个数据操作。

- **清除**：`companion.db` 全部业务表行（含 Yjs 文档、聊天、记录、通知、会话；`secure_delete` + `VACUUM` + 截断 WAL；
  保留发起删除的当前会话；`meta.starter_seeded=true` 防止示例数据回种，并写 `meta.data_deleted_at`）、`files/`、`config/`、
  `drafts/`、`keys.json`、`backups/`（整个目录内容：服务器端 `.tar.gz` / `.zip` 备份、`pre-restore-*` 与 `pre-migration-*` 快照）、
  `logs/acceptance.jsonl`（重置为空）。
- **保留**：`auth.json`（登录不被锁死）、`master.key`（保险库密钥）。
- **验收日志**：`logs/acceptance.jsonl` 重置为空后，删除 Job 只追加一条 `data delete-all ok`（kind `data`、action `delete-all`、
  outcome `ok`，即 `data:delete-all:ok`）。
- **结果**：`{ deleted_at, deleted: { files, bytes, backups }, kept: ["auth.json", "master.key"], irreversible: true }`
  （`kept` 不含日志）；完成后各集合为空（`GET /api/companion/bootstrap` 返回空数组）。
- **失败**：Job 终态 `failed`（`delete_failed`，可重试，安全重复执行以清除剩余项）；验收日志 `data delete-all error`。
  表未被清除（事务回滚或未开始）时，在飞写手/文件夹构建不会过期，照常完成或失败，不残留 `running` 任务；表已清后的失败步骤之后，在飞工作不再写入空库。
- **不可回滚**：删除前先按 §3 备份并把文件下载到本机（删除会清空服务器上的 `backups/` 与历史验收日志）。
  需要恢复时按 §4（同环境用应用内恢复 / `restore.sh`；新环境按 §4.2 示例）。

## 8. 账号与密钥

- **改密码**：生成新 hash → 更新 `.env` 的 `BILIMIND_PASSWORD_HASH` → `docker compose up -d --no-deps bilimind` →
  `docker compose exec -T bilimind node /app/main.cjs --revoke-sessions`（吊销全部会话）。注意 `BILIMIND_PASSWORD_HASH`
  优先级高于 `/data/auth.json`。
- **吊销所有会话（丢失设备）**：`docker compose exec -T bilimind node /app/main.cjs --revoke-sessions`。
- **主密钥轮换**：Vault 不做在线重加密。流程：备份 → 设新 `BILIMIND_MASTER_KEY` → 重启 → 在设置中重新录入 AI key
  （旧 `keys.json` 显示 unreadable，不丢其他数据）。`BILIMIND_MASTER_KEY` 丢失 = AI key 重填，课程/笔记等业务数据不受影响。
- **备份文件保密**：两种容器的备份默认都不含密钥；`backup.sh --include-secrets` 或应用内 `include_secrets: true` 的包按密钥级保管。

## 9. 故障排查

| 现象 | 检查 | 处理 |
|---|---|---|
| Caddy 502 | `docker compose ps`、`docker compose logs bilimind` | 等 `bilimind` 变 healthy；确认数据卷可写（容器 uid 10001） |
| `/api/health` 非 200 / 页面 503 | 镜像内 `/app/spa/200.html`、`/data` 权限 | 重新构建镜像；确认卷属主为 uid 10001 |
| 登录返回 503 | 未配置密码 | `.env` 设 `BILIMIND_PASSWORD_HASH` 或首次 `BILIMIND_PASSWORD` |
| 登录 429 | 连续失败退避 | 等待 `Retry-After` 秒；确认 `BILIMIND_TRUST_PROXY=1`（Compose 已设） |
| 备份失败 | 磁盘空间、`companion.db` 是否存在 | `df -h`；查看 `backup full error` 验收事件；修复后重跑 |
| 恢复后 401/无法登录 | `auth.json`、`BILIMIND_PASSWORD_HASH`、`sessions` 表 | 默认归档不动 auth.json（env hash 优先于文件）；`--include-secrets` 归档会替换 auth.json。`restore.sh` / CLI `--restore` 会回滚 sessions：备份后签发的会话重新登录即可（§4.2） |
| 回滚脚本报镜像不存在 | `docker image ls bilimind-web` | 升级前先 `docker image tag` 保留旧版本 tag |
| 备份/恢复/删除任务失败或冲突 | `GET /api/data/jobs/:id` 的 `error.code`；`GET /api/data/status` 的 `active_job` | 按 §9.1 处理；`data_op_in_progress`（409）等当前任务结束后重试 |
| 存储失败（磁盘满 / 写入失败 / 损坏） | `GET /api/data/status` 的 `storage.free_bytes` / `writable`；`df -h`；数据卷权限（uid 10001）；`storage request error` / `storage api error` 验收事件 | 按 §9.1：`storage_full` 清出空间后重试；`storage_denied` 修正数据目录权限；`storage_io` 检查磁盘后重试；`storage_corrupt` 从备份恢复 |
| 应用内恢复拒绝上传或不接受归档 | 归档格式、大小、`Content-Type`；`GET /api/data/jobs/:id` 的 `error.code` | `.tar.gz` 改用 §4.2；超过 `BILIMIND_RESTORE_MAX_BYTES` 时调大上限或改选服务器端备份（`archive_too_large`）；multipart 改用 JSON `backup_id` 或原始 zip body（`unsupported_media_type`）；条目/校验失败见 §9.1 的 `invalid_archive` / `integrity_failed` |
| 升级后启动失败 | `docker compose logs bilimind` 中的 `migration_failed` / `schema_newer` / `storage_*` | 迁移失败：用上一版镜像启动或恢复升级前备份（§5、§6）；`schema_newer` 换回对应版本镜像；`storage_full` 清空间后重试 |
| CLI `--restore` 报 `db_in_use` | 宿主是否仍在运行 | 先 `docker compose stop bilimind` 再执行（§4.3） |

### 9.1 错误码

应用内 `/api/data/*` 的统一错误形状为 `{ "code", "message", "hint"?, "retryable", "errors"? }`；`retryable: true` 表示稍后原样重试可能成功。
现有 `/api/*` 路由的 SQLite / 文件系统存储错误不再回落通用 500，而是按此形状返回；宿主路由记 `storage request error`，
companion API 记 `storage api error`（kind `storage`，带 `code`、`path`）。上传改为临时文件 + `fsync` + 原子改名，
写失败不留半截文件、不建行，`keys.json`、`config.json` 写入同样原子化。

| code | HTTP | retryable | 含义 / 处理 |
|---|---|---|---|
| `confirm_required` | 422 | 否 | 删除确认不是 `{"confirm":"delete-all"}` 或 `"DELETE"` |
| `invalid_request` | 422 | 否 | 请求体 / 参数无效（如 `backup_id` 格式错、空上传） |
| `unsupported_media_type` | 415 | 否 | restore 用了 multipart；改用 JSON `backup_id` 或原始 zip body |
| `data_op_in_progress` | 409 | 是 | 有 backup / restore / delete 正在运行；等待结束后重试 |
| `job_not_found` | 404 | 否 | 未知或已过期（宿主重启后）的 job id |
| `backup_not_found` | 404 | 否 | 服务器上不存在该备份 |
| `archive_too_large` | 413 | 否 | 上传归档超过 `BILIMIND_RESTORE_MAX_BYTES`（默认 2 GiB） |
| `invalid_archive` | 422 | 否 | 不是 zip / 条目名不安全 / 未知条目 / manifest 无效（Job 失败） |
| `integrity_failed` | 422 | 否 | `PRAGMA integrity_check` 失败或 manifest 哈希不符（Job 失败） |
| `schema_newer` | 422 / 启动失败 | 否 | 数据或备份由更新版本创建；回滚到对应镜像或换用匹配版本 |
| `migration_failed` | 500 / 启动失败 | 否 | 迁移事务已回滚，数据保持旧版本完好；用上一版镜像启动或恢复升级前备份 |
| `storage_full` | 507 | 是 | 磁盘满 / 配额（ENOSPC、EDQUOT、SQLITE_FULL、空间预检不足）；清出空间后重试 |
| `storage_denied` | 500 | 否 | 权限 / 只读（EACCES、EPERM、EROFS、SQLITE_READONLY）；修正数据目录权限 |
| `storage_io` | 500 | 是 | I/O 错误（EIO、ENOTDIR、SQLITE_IOERR）；检查磁盘与数据目录后重试 |
| `storage_corrupt` | 500 | 否 | 数据库损坏（SQLITE_CORRUPT / NOTADB、完整性失败）；从备份恢复 |
| `restore_failed` | 500 | 是 | 安装 / 重开失败，已回滚到 `pre-restore` 快照（Job 失败；连原库也重开失败时为否，需重启） |
| `delete_failed` | 500 | 是 | 清空过程失败（Job 失败）；可重试（安全重复执行以清除剩余项） |
| `db_in_use` | 409（CLI） | 是 | 服务运行时执行 CLI `--restore`；先停服 |
| `internal` | 500 | 是 | 未预期错误（日志有 request id） |

## 10. 演练记录

`docs/runbooks/drills/2026-12-23-m1-deploy-drill.md`：本机 `docker compose up` + Caddy HTTPS、经反代登录与 SPA 加载、
备份 → 恢复（同环境 + 新环境）→ 升级/回滚，含命令与输出摘录。

`docs/runbooks/drills/2026-12-25-final-delivery-drill.md`：最终交付演练（Node 24 源码路径，因本机 Docker daemon 不可用）——
干净部署与浏览器登录、备份 → 同环境/全新环境恢复（含 `--include-secrets` 带回 `auth.json`）、旧版 schema v2 → 当前 v3 升级迁移、
`schema_newer` 拒绝与旧版恢复备份回滚；Docker 项标 `unknown` 并列获取方式。
