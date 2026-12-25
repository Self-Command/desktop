# 自托管 BiliMind Web：部署、升级与恢复

自托管 BiliMind Web 是一个由你自己运行的 BiliMind 实例：用浏览器打开你的域名，用唯一的密码登录，数据留在你的服务器上，AI 用你自己配置的 DeepSeek 或 OpenRouter key。

本指南带你完成首次部署，并覆盖 AI key 配置、备份、升级、恢复、回滚和常见故障排查。

**适用范围（M1）：** 自托管单用户基座——单用户登录、导出的 Web UI 与 Today、本地持久化、自配 AI key、本地日志，以及 Docker Compose + Caddy 的部署与运维脚本。`Build from a folder` 在 M1 不可用。完整范围见 [README](../README.md) 与 [PRD](product/bilimind-self-hosted-web-prd.md)。

**相关文档：**

- 运维 runbook（备份、恢复、回滚的完整操作细节）：[runbooks/self-hosted-web.md](runbooks/self-hosted-web.md)
- M1 部署演练记录：[runbooks/drills/2026-12-23-m1-deploy-drill.md](runbooks/drills/2026-12-23-m1-deploy-drill.md)
- 最终交付演练记录（部署、备份恢复、v2→v3 升级与回滚）：[runbooks/drills/2026-12-25-final-delivery-drill.md](runbooks/drills/2026-12-25-final-delivery-drill.md)
- 架构与决策：[ADR-001](adrs/001-self-hosted-web-architecture.md)、[RFC-0001](rfcs/0001-self-hosted-web-architecture.md)

## 前置条件

两种部署方式任选其一：

- **Docker Compose（推荐）**：Docker Engine + Compose v2；宿主机 80 和 443 端口空闲；DNS 的 A/AAAA 记录把域名指向这台机器（仅在本机试用时可用 `localhost`）。
- **Node 24 从源码运行**：Node 24（用 `node --version` 确认）、pnpm 10（`corepack enable`）、一个 HTTPS 反向代理（如 Caddy 或 nginx）。

另外需要：

- 一个至少 12 位的登录密码，这是实例的唯一账号。
- 一个 AI provider 的 API key：DeepSeek 或 OpenRouter。
- 本指南的命令都在仓库根目录执行。Windows 上请使用 Git Bash 或 WSL。

## 方式 A：用 Docker Compose 部署（推荐）

`bilimind` 容器只监听 Compose 内部网络，不发布宿主端口；`caddy` 容器是唯一入口，负责 80/443 和 HTTPS 证书。数据保存在命名卷 `bilimind-data`（容器内 `/data`）。

### 1. 填写 `.env`

```sh
cp deploy/.env.example .env
chmod 600 .env
```

生成密码哈希（从标准输入读入，不进 shell 历史；输出形如 `scrypt$32768$8$1$<salt>$<hash>`）：

```sh
printf '%s\n' '<你的密码>' | node deploy/scripts/hash-password.mjs
```

生成主密钥（32 字节 base64，共 44 个字符；另存一份到密码管理器——丢失后需要重新录入 AI key，业务数据不受影响）：

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
```

打开 `.env`，至少填写这四项：

| 变量 | 填写 |
|---|---|
| `BILIMIND_DOMAIN` | 你的域名；本机试用填 `localhost` |
| `BILIMIND_PASSWORD_HASH` | 上一步生成的 `scrypt$...` 整行，用单引号包住 |
| `BILIMIND_MASTER_KEY` | 上一步生成的 44 字符密钥 |
| `BILIMIND_IMAGE_TAG` | 版本号，例如 `1.1.0`。升级时换新值，旧镜像保留用于回滚 |

`.env` 已被 git 忽略，不要提交它。`BILIMIND_PASSWORD` 只在首次启动时用来生成 `/data/auth.json`；设置哈希后把它留空。

### 2. 构建并启动

```sh
docker compose build
docker compose up -d
docker compose ps
```

等 `bilimind` 显示 `healthy`（`caddy` 正常运行）。首次构建需要下载基础镜像和依赖，耗时数分钟。

### 3. 信任本地证书（仅 `BILIMIND_DOMAIN=localhost`）

公网域名由 Caddy 自动申请并续期证书，跳过这一步。使用 `localhost` 时 Caddy 签发内部 CA 证书，需要把它加入本机或浏览器的信任库：

```sh
docker compose cp caddy:/data/caddy/pki/authorities/local/root.crt ./caddy-root.crt
```

### 4. 校验并登录

公网域名：

```sh
BILIMIND_VERIFY_PASSWORD='<你的密码>' deploy/scripts/verify.sh https://bilimind.example.com
```

本机 `localhost`（内部 CA）：

```sh
BILIMIND_CA_CERT=./caddy-root.crt BILIMIND_VERIFY_PASSWORD='<你的密码>' deploy/scripts/verify.sh https://localhost
```

通过时输出 5 行 PASS：

```text
PASS GET /api/health is 200 ok
PASS GET /api/auth/me without a session is 401
PASS GET /app serves the SPA shell
PASS POST /api/auth/login returns a session token
PASS GET /api/companion/bootstrap returns data
verify: all checks passed
```

在浏览器打开 `https://<你的域名>`（或 `https://localhost`），会跳转到 `/login`。输入密码，进入 Today。

Windows 的 `curl`（schannel）在信任本地 CA 时可能报 `revocation status is unknown`；`verify.sh` 在 MINGW/MSYS/CYGWIN 下会自动加 `--ssl-no-revoke`。仅本机调试可用 `BILIMIND_VERIFY_INSECURE=1` 跳过证书校验，不要用于其他环境。

## 方式 B：用 Node 24 从源码运行

适合不使用 Docker 的机器或本地试用。供其他设备访问时，请把实例放在 HTTPS 反向代理之后。

### 1. 安装并构建

```sh
corepack enable
pnpm install --frozen-lockfile
pnpm --filter @bilimind/web spa     # 用 apiBase=/api 生成 Web UI 到 apps/companion/spa
pnpm --filter @bilimind/web build   # 打包宿主到 apps/web/dist/main.cjs
```

### 2. 设置环境变量并启动

先按方式 A 第 1 步生成密码哈希和主密钥，然后启动宿主：

```sh
BILIMIND_DATA_DIR="$HOME/bilimind-data" \
BILIMIND_HOST=127.0.0.1 \
BILIMIND_PORT=3000 \
BILIMIND_PASSWORD_HASH='scrypt$32768$8$1$...' \
BILIMIND_MASTER_KEY='<44 字符主密钥>' \
node apps/web/dist/main.cjs
```

启动成功后输出一行 JSON：

```json
{"ts":"2026-12-23T12:03:43.885Z","level":"info","msg":"listening","url":"http://127.0.0.1:3000","version":"1.1.0","data_dir":"...","spa_dir":"...","vault":"encrypted (env)","password":"configured (env)"}
```

`vault` 为 `encrypted (env)` 表示主密钥来自环境变量；`password` 为 `configured (env)` 表示登录密码已配置。数据目录由 `BILIMIND_DATA_DIR` 指定，未设置时使用 `./data`。

### 3. 校验

```sh
curl -sS http://127.0.0.1:3000/api/health
```

```json
{"ok":true,"version":"1.1.0","time":"2026-12-23T12:03:44.771Z"}
```

```sh
BILIMIND_VERIFY_PASSWORD='<你的密码>' deploy/scripts/verify.sh http://127.0.0.1:3000
```

输出与方式 A 相同的 5 行 PASS。仅本机调试时，可以在本机浏览器打开 `http://127.0.0.1:3000`（loopback 地址例外）；从其他设备访问必须经 HTTPS 反向代理，因为生产构建的会话 cookie 带 `Secure` 标记。

### 4. 放在 HTTPS 反向代理之后

让 HTTPS 反向代理指向 `127.0.0.1:3000`，并设置 `BILIMIND_TRUST_PROXY=1`，这样登录限速会按真实客户端 IP 计算。Caddy 的最小配置：

```text
bilimind.example.com {
	encode zstd gzip
	reverse_proxy 127.0.0.1:3000 {
		flush_interval -1
	}
}
```

`flush_interval -1` 让 `/api/companion/ask` 的 SSE 流式回答不被缓冲。不要直接对外暴露 3000 端口。Docker 部署的 `deploy/Caddyfile` 使用同样的 `reverse_proxy` 和 `flush_interval -1`，上游写成 `bilimind:3000`。

## 配置 AI key（OpenRouter / DeepSeek）

登录后进入 **Settings → AI key**：

1. 点 **Paste your own key**。
2. **Provider** 选 `DeepSeek` 或 `OpenRouter`。页面显示 **Sign in with OpenRouter** 按钮时，也可以点它。
3. 填入 key（以 `sk-` 开头）和可选的标签，点 **Save key**。

保存后列表只显示末四位，并给当前使用的 key 标上 **In use**。有多把 key 时用 **Use this key** 切换；用 **Key options → Remove key** 删除。

- 每把 key 只用于对应的 provider：DeepSeek 预设调用 `https://api.deepseek.com`，OpenRouter 预设调用 `https://openrouter.ai/api/v1`。
- key 保存在数据目录的 `keys.json`。默认用主密钥加密（启动日志显示 `vault: encrypted`）。没有配置主密钥时，文件以 `0600` 权限明文保存，Settings 会显示提示；设置 `BILIMIND_MASTER_KEY`，或把主密钥写入 `<数据目录>/master.key` 后重启即可启用加密。
- 费用与上限在 **Settings → Spending**：默认每门课程 $1、每天 $2，可以修改。达到上限的调用会被阻止并提示。
- 这个实例不会调用 `bilimind.com` 及其子域名，「BiliMind free」预设已禁用。如果日志里出现 `egress_blocked`（界面显示 Outbound request blocked），说明有请求试图访问这些域名，已被拦截。

## 备份

**默认备份不含密钥。** 归档包含 `companion.db` 的一致性快照、`files/`、`config/`、`logs/` 和 `manifest.json`，不包含 `auth.json`、`keys.json`、`master.key`。

Docker 部署：

```sh
docker compose exec -T bilimind /app/ops/backup.sh
```

stderr 输出过程日志，stdout 最后一行是备份路径：

```text
2026-12-23T11:57:56Z backup ok (secrets_included=0, integrity=ok)
/data/backups/bilimind-backup-20261223T115754Z.tar.gz
```

- 归档与 `.sha256` 位于 `/data/backups/`，默认保留最近 7 份（用 `BILIMIND_BACKUP_KEEP` 或 `--keep N` 修改）。旧备份只在本次备份成功后清理。
- 需要把登录状态和 AI key 一起迁移到新环境时，加 `--include-secrets`：

  ```sh
  docker compose exec -T bilimind /app/ops/backup.sh --include-secrets
  ```

  `master.key` 永远不会进入备份，请单独保管。
- 每日备份（crontab 示例）：

  ```text
  0 3 * * * cd /opt/bilimind && docker compose exec -T bilimind /app/ops/backup.sh >> /var/log/bilimind-backup.log 2>&1
  ```

- 把备份拷到另一台机器或 NAS：

  ```sh
  docker compose cp bilimind:/data/backups/<备份文件名>.tar.gz .
  ```

从源码运行时也可以使用同一脚本。设置 `BILIMIND_MAIN` 指向宿主脚本，让 `backup full ok` 记入本地日志：

```sh
BILIMIND_MAIN="$PWD/apps/web/dist/main.cjs" sh deploy/scripts/backup.sh --data-dir "$HOME/bilimind-data"
```

## 升级

**升级前必须备份，并保留旧镜像 tag。** 这两样是回滚的依据。

1. 先备份，记下输出里的备份路径（回滚时要用）：

   ```sh
   docker compose exec -T bilimind /app/ops/backup.sh
   ```

2. 记下 `.env` 里当前的 `BILIMIND_IMAGE_TAG`（例如 `1.1.0`）。不要覆盖这个旧 tag。
3. 把 `.env` 的 `BILIMIND_IMAGE_TAG` 改为新版本号，然后构建并切换：

   ```sh
   docker compose build bilimind
   docker compose up -d --no-deps bilimind
   ```

4. 校验并观察：

   ```sh
   BILIMIND_VERIFY_PASSWORD='<你的密码>' deploy/scripts/verify.sh https://<你的域名>
   docker compose logs --tail 100 bilimind
   ```

   用原密码登录，确认原有数据可见。**Settings → Local logs** 中应出现 `Server started`，并且没有持续的错误事件。

出现以下任一情况时，按下一节回滚：

- `/api/health` 连续 2 分钟不是 200
- 无法登录
- 日志持续报错
- 关键数据不可见或数量异常

## 恢复与回滚

### 恢复备份（同一环境）

恢复会把课程、笔记等业务数据带回备份时的状态，因此先停服。恢复脚本会把现存业务数据快照到 `backups/pre-restore-<UTC>/`，必要时可以再移回去；本地验收日志不回滚（见下）。

```sh
docker compose stop bilimind
docker compose run --rm --no-deps -T --entrypoint /app/ops/restore.sh \
  bilimind /data/backups/<备份文件名>.tar.gz
docker compose start bilimind
BILIMIND_VERIFY_PASSWORD='<你的密码>' deploy/scripts/verify.sh https://<你的域名>
```

恢复脚本依次校验 `.sha256`、解包并执行 `PRAGMA integrity_check`、把现存业务数据快照到 `backups/pre-restore-<UTC>/`、安装、再次校验，然后写入 `restore full ok` 事件。输出示例：

```text
checksum ok: bilimind-backup-20261223T115754Z.tar.gz
backup verified: {"ok":true,"integrity":"ok","user_version":3,"stats":{"rows":22,"records":28,"sessions":2}}
restore ok; previous data kept in /data/backups/pre-restore-20261223T115801Z
{"ok":true,"integrity":"ok","user_version":3,"stats":{"rows":22,"records":28,"sessions":2}}
```

- **验收日志**：`logs/acceptance.jsonl` 是实例的实时追加记录，恢复不会回滚它。备份之后写入的事件（含 `backup full ok`）保留，`restore full ok` 追加在其后。只有数据根还没有日志（新环境）时才装入归档内的 `logs/`；恢复前的日志副本在 `pre-restore-<UTC>/logs/`。
- **同环境恢复**：备份里没有的 `auth.json` 和 `keys.json` 保持不动，登录密码和 AI key 无需重配。
- **恢复到新环境**：使用 `--include-secrets` 的备份带回 `auth.json` 与 `keys.json`，并沿用同一个 `BILIMIND_MASTER_KEY`；`master.key` 需要单独拷贝。新数据卷、`docker cp` 与启动检查的完整步骤见 [runbook](runbooks/self-hosted-web.md) 第 4 节。

从源码运行时，先停掉宿主进程，再执行恢复：

```sh
BILIMIND_MAIN="$PWD/apps/web/dist/main.cjs" sh deploy/scripts/restore.sh <备份文件路径> --data-dir "$HOME/bilimind-data"
```

### 回滚到上一版本（旧镜像 + 升级前备份）

```sh
deploy/scripts/rollback.sh --to-image <旧版本tag> --restore /data/backups/<升级前备份>.tar.gz
```

脚本会停服，用旧镜像的 `restore.sh` 恢复升级前备份，再以旧 tag 启动，轮询 `/api/health` 直到通过，最后把 `.env` 的 `BILIMIND_IMAGE_TAG` 改回旧值。省略 `--restore` 时只回镜像、不动数据。回滚完成后运行 `deploy/scripts/verify.sh https://<你的域名>` 并登录确认。

前提：旧镜像 `bilimind-web:<旧版本tag>` 仍在本地，备份文件位于数据卷的 `/data/backups/` 下。

## 账号与密钥

- **改密码**：重新生成哈希（`printf '%s\n' '<新密码>' | node deploy/scripts/hash-password.mjs`），更新 `.env` 的 `BILIMIND_PASSWORD_HASH`，执行 `docker compose up -d --no-deps bilimind`，然后吊销全部会话。环境变量里的哈希优先于 `/data/auth.json`。
- **会话**：登录会话有效期 30 天，退出登录会吊销当前会话。
- **吊销所有会话（设备丢失）**：

  ```sh
  docker compose exec -T bilimind node /app/main.cjs --revoke-sessions
  ```

  之后的请求返回 401，需要重新登录。
- **轮换主密钥**：先备份，在 `.env` 设置新的 `BILIMIND_MASTER_KEY`，重启实例，再到 **Settings → AI key** 重新录入 AI key。旧 `keys.json` 会显示为不可读；课程、笔记等业务数据不受影响。`BILIMIND_MASTER_KEY` 丢失时只需要重填 AI key。
- **备份保密**：默认备份不含密钥；带 `--include-secrets` 的归档按密钥级别保管。

## 故障排查

| 现象 | 检查 | 处理 |
|---|---|---|
| 浏览器 502 Bad Gateway | `docker compose ps`、`docker compose logs bilimind` | 等 `bilimind` 变为 `healthy`；确认数据卷可写 |
| 登录提示未设置密码（503） | `.env` 是否有 `BILIMIND_PASSWORD_HASH` 或 `BILIMIND_PASSWORD` | 设置后执行 `docker compose up -d --no-deps bilimind` |
| 登录提示密码错误，多次失败后变为 429 | 密码是否正确；是否触发登录限速 | 等待提示的秒数再试。连续失败 5 次开始退避，最长 15 分钟 |
| 页面 503 / 提示 SPA 未构建（源码运行） | 是否执行过 `pnpm --filter @bilimind/web spa` | 重新执行 `spa` 和 `build`，再启动宿主 |
| 其他设备打不开，或一直跳回登录页 | DNS 是否指向本机、80/443 是否可达、是否仍在使用 `localhost` 内部 CA | 改用已解析的域名并放行端口；`localhost` 的证书需要在设备上信任 `caddy-root.crt`；不要用 HTTP 访问非本机地址 |
| 恢复后无法登录（401） | `.env` 的 `BILIMIND_PASSWORD_HASH` 优先于 `auth.json` | 用当前 `.env` 对应的密码登录，或生成新哈希更新 `.env`；新环境恢复可用 `--include-secrets` 备份带回 `auth.json` |
| Settings 显示 key 不可读 / AI 要求重新填写 | 主密钥是否已变更或丢失 | 在 **Settings → AI key** 重新录入；业务数据不受影响 |
| 备份失败 | 磁盘空间、`companion.db` 是否存在 | 用 `df -h` 查看空间；确认实例至少启动过一次；查看 `backup full error` 事件后重跑 |
| 回滚脚本报镜像不存在 | 本地是否还有旧 tag（`docker image ls`） | 升级前用版本号做 tag，不要覆盖旧 tag |
| `verify.sh` 报证书吊销状态未知（Windows） | 本地 CA 没有吊销列表 | 在 Git Bash 中脚本会自动处理；确认传了 `BILIMIND_CA_CERT`。仅本机调试可设 `BILIMIND_VERIFY_INSECURE=1` |
| 菜单里 `Build from a folder` 不可用 | M1 尚未包含该功能 | 改用 **Upload files** 或直接粘贴文本 |

更多细节和日志字段说明见 [runbook](runbooks/self-hosted-web.md)。

## 数据与文件位置

| 内容 | Docker 容器内 | 源码运行 |
|---|---|---|
| 数据根 | `/data`（卷 `bilimind-data`） | `$BILIMIND_DATA_DIR`，默认 `./data` |
| 数据库 | `/data/companion.db` | `<数据根>/companion.db` |
| 上传文件 | `/data/files/` | `<数据根>/files/` |
| AI key | `/data/keys.json` | `<数据根>/keys.json` |
| 密码哈希文件 | `/data/auth.json` | `<数据根>/auth.json` |
| 本地日志 | `/data/logs/acceptance.jsonl` | `<数据根>/logs/acceptance.jsonl` |
| 备份 | `/data/backups/` | `<数据根>/backups/` |
| 运维脚本 | `/app/ops/` | `deploy/scripts/` |
| 配置 | `.env`（仓库根，git 忽略） | 进程环境变量 |
| 反向代理配置 | `deploy/Caddyfile`（构建进 `caddy` 镜像） | 自备 |

常用环境变量：`BILIMIND_DATA_DIR`、`BILIMIND_HOST`（默认 `127.0.0.1`）、`BILIMIND_PORT`（默认 `3000`）、`BILIMIND_PASSWORD_HASH`、`BILIMIND_PASSWORD`、`BILIMIND_MASTER_KEY`、`BILIMIND_TRUST_PROXY`、`BILIMIND_USER_NAME`、`BILIMIND_SPA_DIR`。完整列表和注释见 `deploy/.env.example`。

## 下一步

- 运维细节与演练记录：[runbook](runbooks/self-hosted-web.md) · [2026-12-23 M1 部署演练](runbooks/drills/2026-12-23-m1-deploy-drill.md) · [2026-12-25 最终交付演练](runbooks/drills/2026-12-25-final-delivery-drill.md)
- 产品范围与验收：[PRD](product/bilimind-self-hosted-web-prd.md) · [验收标准](product/bilimind-self-hosted-web-acceptance-criteria.md)
- 架构与决策：[架构方案](architecture/self-hosted-web.md) · [ADR-001](adrs/001-self-hosted-web-architecture.md) · [RFC-0001](rfcs/0001-self-hosted-web-architecture.md)
- 变更记录：[CHANGELOG](../CHANGELOG.md)
- 遇到问题：收集 `docker compose logs bilimind` 与 **Settings → Local logs** 的记录（不要包含密码或密钥）后交给实例维护者。这套文档属于非官方自托管构建，不是 BiliMind 官方产品。
