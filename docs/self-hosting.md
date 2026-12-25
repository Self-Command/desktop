# 自托管 BiliMind Web：部署、升级与恢复

自托管 BiliMind Web 是一个由你自己运行的 BiliMind 实例：用浏览器打开你的域名，用唯一的密码登录，数据留在你的服务器上，AI 用你自己配置的模型服务 key。

本指南带你完成首次部署，并覆盖 AI key 与能力开关、只读分享页、单用户表面、长任务、备份、升级、恢复、回滚和常见故障排查。

**适用范围（M5 已交付，2026-12-25）：** 自托管单用户实例的部署与运维——单用户登录、官方导出的 Web UI 及 M2–M4 补全的功能、本地持久化与备份恢复、自配 AI key、本地日志、Docker Compose + Caddy 部署脚本，以及 M5 的能力开关与端点、只读分享页、课程封面、单用户表面和长任务持久化。完整范围见 [README](../README.md) 与 [PRD](product/bilimind-self-hosted-web-prd.md)。

**相关文档：**

- 运维 runbook（备份、恢复、回滚的完整操作细节）：[runbooks/self-hosted-web.md](runbooks/self-hosted-web.md)
- M1 部署演练记录：[runbooks/drills/2026-12-23-m1-deploy-drill.md](runbooks/drills/2026-12-23-m1-deploy-drill.md)
- 最终交付演练记录（部署、备份恢复、v2→v3 升级与回滚）：[runbooks/drills/2026-12-25-final-delivery-drill.md](runbooks/drills/2026-12-25-final-delivery-drill.md)
- M5 分享与单用户接口契约：[api/m5-shares-and-single-user.md](api/m5-shares-and-single-user.md)
- M5 长任务契约：[api/jobs.md](api/jobs.md)
- M5 设计基线：[design/m5-hosted-surfaces-baseline.md](design/m5-hosted-surfaces-baseline.md)
- M5 验收报告：[qa/m5a-acceptance-report.md](qa/m5a-acceptance-report.md) · [qa/m5b-acceptance-report.md](qa/m5b-acceptance-report.md)
- 架构与决策：[ADR-001](adrs/001-self-hosted-web-architecture.md)、[ADR-009](adrs/009-q3-capability-boundary-m5-acceptance.md)（Q3 能力边界，Supersedes [ADR-008](adrs/008-m5-model-capability-boundary.md)）、[ADR 索引](adrs/README.md)、[RFC-0001](rfcs/0001-self-hosted-web-architecture.md)

## M5 交付内容与当前状态（2026-12-25）

M5 的四个切片已全部合入 `main`（`cdc4ec2`）。下表与本文所有 M5 命令、输出与链接均按该版本实测。

| 切片 | 当前 `main` | 内容 |
|---|---|---|
| 能力开关与语音、转写、插图、视觉端点（DEV-123，PR #103） | 已合入 | `GET/PUT /api/capabilities`（`config/capabilities.json`）、`/api/audio/*`、`/api/speech/*`、`/api/blocks/:id/illustration`、`exam` 与 `illustration` 块启用、视觉读图 |
| 只读分享接口、公开页数据、课程封面、单用户表面数据（DEV-124，PR #105） | 已合入 | `course_shares` 表（schema v2）、`/api/companion/shares/*`、`/api/public/shares/<code>`、课程封面、`/api/companion/single-user` |
| M5 Web UI（DEV-125，PR #107） | 已合入 | Settings → API keys → **AI capabilities** 开关、块内「未配置 / 已关闭 + 原因 + 去设置 + Try again」、分享面板与 `/shared/<code>`、`/join/<code>` 公开只读页、`/app/class/<id>` 兜底页、照片或 PDF 课表导入、Plan & billing 补充 |
| 长任务持久化（DEV-127，PR #110） | 已合入 | `jobs` 表（schema v3）、`GET /api/jobs` 与 `GET /api/jobs/:id`、重启后未完成任务记为 `failed` / `interrupted`（可重试）；界面重启提示不在本切片 |

Q3 能力边界以 [ADR-009](adrs/009-q3-capability-boundary-m5-acceptance.md) 为准（Supersedes [ADR-008](adrs/008-m5-model-capability-boundary.md)）。

## 前置条件

两种部署方式任选其一：

- **Docker Compose（推荐）**：Docker Engine + Compose v2；宿主机 80 和 443 端口空闲；DNS 的 A/AAAA 记录把域名指向这台机器（仅在本机试用时可用 `localhost`）。
- **Node 24 从源码运行**：Node 24（用 `node --version` 确认）、pnpm 10（`corepack enable`）、一个 HTTPS 反向代理（如 Caddy 或 nginx）。

另外需要：

- 一个至少 12 位的登录密码，这是实例的唯一账号。
- 一个 AI 服务的 API key：DeepSeek、OpenRouter，或自定义的 OpenAI 兼容服务。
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

## 配置 AI key（OpenRouter / DeepSeek / 自定义服务）

登录后进入 **Settings → AI key**：

1. 点 **Paste your own key**。
2. **Provider** 选 `DeepSeek`、`OpenRouter` 或自定义的 OpenAI 兼容服务。页面显示 **Sign in with OpenRouter** 按钮时，也可以点它。
3. 填入 key（以 `sk-` 开头）和可选的标签，点 **Save key**。选自定义服务时，另填 Base URL 与 fast / smart 模型名。

保存后列表只显示末四位，并给当前使用的 key 标上 **In use**。有多把 key 时用 **Use this key** 切换；用 **Key options → Remove key** 删除。

- 每把 key 只用于对应的 provider：DeepSeek 预设调用 `https://api.deepseek.com`，OpenRouter 预设调用 `https://openrouter.ai/api/v1`，自定义服务调用你填写的 Base URL。
- key 保存在数据目录的 `keys.json`。默认用主密钥加密（启动日志显示 `vault: encrypted`）。没有配置主密钥时，文件以 `0600` 权限明文保存，Settings 会显示提示；设置 `BILIMIND_MASTER_KEY`，或把主密钥写入 `<数据目录>/master.key` 后重启即可启用加密。
- 费用与上限在 **Settings → Spending**：默认每门课程 $1、每天 $2，可以修改。达到上限的调用会被阻止并提示。
- 这个实例不会调用 `bilimind.com` 及其子域名，「BiliMind free」预设已禁用。如果日志里出现 `egress_blocked`（界面显示 Outbound request blocked），说明有请求试图访问这些域名，已被拦截。

## AI 能力开关与 Q3 能力边界

朗读（TTS）、转写（STT）、图像生成和读图（视觉）都复用当前生效的 OpenAI 兼容服务，不另存凭据。每项能力有独立开关（**Settings → API keys → AI capabilities**，或 `PUT /api/capabilities`），状态与原因由 `GET /api/capabilities` 返回，开关保存在数据目录的 `config/capabilities.json`。

**Q3 能力边界（Operator 2026-12-25 确认，[ADR-009](adrs/009-q3-capability-boundary-m5-acceptance.md)）。** 当前配置的模型服务只有语言大模型和读图（视觉），没有 TTS、STT 和图像生成：

- **读图（`vision`）真实可用。** 对话里的图片附件和课表照片（照片或 PDF）按模型是否支持读图工作；文本模型会明确拒绝，并给出原因和设置入口。
- **朗读、口语、转写、图像生成按「未配置 + 原因 + 可切换/重试」呈现。** 界面不生成假音频、假图片或假转写；课程也不会写入依赖这些能力的空块（`audio`、`speaking`、`dialogue` 只在对应能力就绪时生成）。
- **真实能力记为 unknown。** 这些能力的真实输出要等你配置了提供 `/audio/speech`、`/audio/transcriptions`、`/images/generations` 的服务后再验证；在那之前只验证「未配置 → 原因」的状态路径。
- **免费替代默认不启用。** Edge TTS（会把课文文本发到 Microsoft）和浏览器本地 Whisper（首次从 Hugging Face 下载模型）属于可选扩展，当前未启用；启用前需要你明示同意（见 [ADR-001](adrs/001-self-hosted-web-architecture.md) 决策 2 与 [ADR-009](adrs/009-q3-capability-boundary-m5-acceptance.md)，后者 Supersedes [ADR-008](adrs/008-m5-model-capability-boundary.md)）。
- **外部研究恒不可用。** `research` 状态为 `unavailable`，`annotated_media`、`video`、`resource` 三类块不会生成。

开关语义（实测，`main` `cdc4ec2`）：

- **设置页与接口是同一份状态。** **Settings → API keys → AI capabilities** 列出四项能力：`ready` / `disabled` 的开关可切换，`not_configured` / `unavailable` 的开关禁用并显示原因；保存失败会回滚开关并弹 toast。块内提示的 **Try again** 会重新读取 `GET /api/capabilities`，所以在别处改完设置后不需要刷新页面。
- **预置提供商**（DeepSeek、OpenRouter）按纯文本处理：TTS / STT / 图像生成即使打开开关也报 `not_configured`（`reason: "text_only_provider"`）；`vision` 默认 `not_configured`，需要手动打开并选择支持读图的模型。
- **自定义 OpenAI 兼容服务**：`vision` 默认自动开启；TTS / STT / 图像生成默认关闭，打开开关即声明「此服务提供该端点」。调用失败时按上游错误如实返回，不会伪造输出。
- 没有配置任何 AI key 时，包括 `vision` 在内的四项能力都是 `not_configured`（`reason: "no_provider"`）。

**转写编辑（STT 已就绪时）。** 网页录音已有转写且 STT 就绪时，录音笔记的 Transcript 面板在 **Transcribe again** 旁显示 **Edit transcript**：按时间码逐行编辑，保存时删除空行；全部为空时阻止保存并提示。保存通过 `PATCH /api/companion/items/:id` 写入完整 `meta.transcript` 与新的 `preview`，搜索结果和重新打开都会显示修改后的文本；保存失败会显示原因与 **Try again**。

查看当前状态（先登录拿会话 token）：

```sh
TOKEN=$(curl -sS -X POST https://<你的域名>/api/auth/login \
  -H 'content-type: application/json' \
  -d '{"password":"<你的密码>"}' | sed -n 's/.*"token":"\([0-9a-f]\{64\}\)".*/\1/p')

curl -sS -H "Authorization: Bearer $TOKEN" https://<你的域名>/api/capabilities
```

自定义服务、开关保持默认时，`capabilities` 的关键字段如下（实测输出节选，省略 `config` 与 `voices` 列表）：

```json
{
  "provider": { "active": "custom", "label": "Custom provider", "configured": true },
  "capabilities": {
    "vision": { "status": "ready", "enabled": true, "reason": null, "model": "vision-llm" },
    "tts": { "status": "disabled", "enabled": false, "reason": "disabled", "message": "Speech synthesis (TTS) is turned off here. Turn it on in Settings to use it." },
    "stt": { "status": "disabled", "enabled": false, "reason": "disabled", "message": "Speech transcription (STT) is turned off here. Turn it on in Settings to use it." },
    "image_generation": { "status": "disabled", "enabled": false, "reason": "disabled", "message": "Image generation is turned off here. Turn it on in Settings to use it." },
    "research": { "status": "unavailable", "enabled": false, "reason": "not_supported", "message": "This self-hosted build runs no external research stage, so annotated image, video and resource blocks are not generated." }
  }
}
```

在 **Settings → API keys → AI capabilities** 中切换，或直接调用接口（部分更新）：

```sh
curl -sS -X PUT -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -d '{"tts":{"enabled":true}}' https://<你的域名>/api/capabilities
```

每次 `PUT` 把配置写入 `<数据根>/config/capabilities.json`（权限 `0600`），重启后保留。

## 只读分享页与课程封面（M5）

在课程页的 **Path** 视图（周计划课程为 **Weeks** 视图，URL 带 `?tab=path` / `?tab=weeks`）底部，**Share this course as a read-only page** 面板点 **Create share link** 生成链接，再点 **Copy link**。链接形如 `https://<你的域名>/shared/<code>`，任何人（无需登录）都能只读打开；`/join/<code>` 是官方邀请链接的形态，打开同一页面并多一行「本实例只有一个账号，不能加入班级」的说明。分享面板还提供 **New link…**（旧链接立即失效）和 **Turn off sharing…**（关闭分享），都带确认弹层；加载失败会显示错误和重试，不会把失败显示成「没有链接」。课程菜单的 **Invite coursemates** 也会创建并复制同一条只读链接。

公开只读页显示课程的主题、课时（去掉答案；语音类块只显示文字，不提供播放或录音）、日期和文件列表，文件可下载。页面有加载、空内容、链接不可用（404）、请求被限速（429）和网络失败（可重试）状态，且带 `noindex`。

课程封面在课程外观里上传：PNG、JPEG 或 WebP，最大 2 MB。服务端按文件字节判断类型，SVG、GIF 等会被拒绝；文件存为 `<数据根>/files/logo-<28 位十六进制>.<png|jpg|webp>`，通过 `/api/companion-logos/<id>`（需登录）或公开分享的 `/api/public/shares/<code>/logo` 读取。

只读分享的规则（接口全文见 [docs/api/m5-shares-and-single-user.md](api/m5-shares-and-single-user.md)）：

- 每门课程同时只有一条有效链接；重复创建返回同一条。
- 链接 token 是 32 位随机字符（192 位），默认 30 天过期；创建或换链接时可用 `expires_in_days` 指定 1–365 天，或设 `null` 永不过期。
- 公开页 `GET /api/public/shares/<code>` 不需要登录，只读返回该课程的目录、课时（去掉答案）、日期、上课时间与文件元数据；不含其他课程、笔记、白板、闪卡、聊天或成绩。
- 换新链接（rotate）或关闭分享（revoke）立即生效，旧链接马上失效；失效、过期、已撤销和不存在统一返回 `404`。
- 公开读取有限速：每个客户端 IP 每 60 秒 60 次请求；短时间内大量无效 token 会让该客户端暂时被锁定（`429`，响应带 `retry-after`）。分享 token 不会写入日志。
- 加入班级、成员关系、添加内容等多人动作返回 `403` 和 `code: "single_user"`，不写入任何数据。
- 分享 token 存在数据库里，所以备份会包含仍然有效的链接。把备份交给别人之前，先关闭分享。

创建链接、匿名读取、换链接与关闭分享（需会话 token，见上一节）：

```sh
# 为课程创建只读链接（重复调用返回同一条）
curl -sS -X POST -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -d '{"expires_in_days":30}' \
  "https://<你的域名>/api/companion/subjects/<课程ID>/share"

# 匿名读取公开数据（不需要 token）；失效链接返回 404
curl -sS https://<你的域名>/api/public/shares/<code>

# 换一条新链接（旧链接立即失效）
curl -sS -X POST -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -d '{"expires_in_days":30}' "https://<你的域名>/api/companion/shares/<share_id>/code"

# 关闭分享
curl -sS -X DELETE -H "Authorization: Bearer $TOKEN" \
  "https://<你的域名>/api/companion/shares/<share_id>"
```

实测输出（本机 `http://127.0.0.1:39136` 上的空测试课；分享 token 以 `<32 位分享 token>` 代替，部署后 `url` 使用你的域名）：

```json
{
  "data": {
    "id": "652eca9c-d7b7-45d8-a68e-6074741ffe7e",
    "code": "<32 位分享 token>",
    "url": "http://127.0.0.1:39136/shared/<32 位分享 token>",
    "title": "M5 docs probe",
    "role": "owner",
    "members_count": 1,
    "read_only": true,
    "single_user": true,
    "created_at": "2026-12-25T11:03:44+00:00",
    "expires_at": "2027-01-24T11:03:44+00:00"
  }
}
```

匿名 `GET /api/public/shares/<code>` 返回同一条链接的只读数据（实测节选）：

```json
{
  "data": {
    "code": "<32 位分享 token>",
    "title": "M5 docs probe",
    "course_code": "M5DOC",
    "color": "c8",
    "by": "Ada",
    "topics": 0, "files": 0, "dates": 0, "members": 1,
    "read_only": true,
    "expires_at": "2027-01-24T11:03:44+00:00",
    "logo_url": null,
    "course": { "title": "M5 docs probe", "code": "M5DOC", "color": "c8", "icon": null, "lecturer": null, "format": "weeks", "updated_at": "2026-12-25T11:03:44+00:00", "topics": [], "deadlines": [], "sessions": [], "materials": [] }
  }
}
```

实测结果：重启宿主后同一链接继续可读；换新链接后旧 token 返回 `404`、新 token 返回 `200`；关闭分享返回 `204`，原 token 立即返回 `404`。

## 单用户表面：Team、套餐与班级（M5）

实例只有一个账号。相关页面显示真实单用户状态，不生成成员、订单、订阅或 credits：

- **Settings → Team**：只列出唯一的账号（部署时设置的显示名），没有邀请或添加成员按钮。
- **Settings → Plan & billing / Usage**：显示 Plan `Local (single user)`、Payment `None — nothing is billed here.`、真实 AI 用量账本（Today / This week）、每日与单次上限、`Orders and invoices`（`None — this instance makes no charges.`），以及「Upgrades and credit packs 属于 BiliMind 托管服务，不适用于本实例」的说明和 **AI keys and models** 链接；没有购买、升级、充值或结算控件。
- **Settings → Preferences / Account**：说明本实例没有班级、不共享任何数据；头像显示首字母，没有头像上传控件。
- **接口**：`GET /api/companion/single-user` 返回 `classes: []`、`institutions: []`、`invites: []`，`capabilities` 全部为 `false`；`POST /api/billing/topup` 返回 `403 single_user`；billing、subscription、orders、invoices、credits 路由返回 `404`，不返回假成功。

关于官方班级、教师端与机构页面：导出的官方 Web UI 不包含这些页面组件（见 [M5 设计基线](design/m5-hosted-surfaces-baseline.md) §1.4），本版本不新建虚构页面。直接打开 `/app/class/<id>`（`/app/class/` 下任意 id 都一样）显示 **Your class · Classes are hosted** 兜底页，提供 **Back to Today** 与 **Open courses**，不 404、不空白。

实测输出（`GET /api/companion/single-user`，节选）：

```json
{
  "data": {
    "single_user": true,
    "organization": { "name": "This computer", "type": "individual", "role": "owner", "plan": "local", "members_count": 1 },
    "team": { "members": [{ "name": "Ada", "role": "owner", "you": true, "initials": "A" }], "members_count": 1, "invites": [], "invite_enabled": false },
    "classes": [],
    "institutions": [],
    "billing": { "enabled": false, "plan": "local", "orders": [], "invoices": [], "credits": 0, "packs": [] },
    "capabilities": { "invite": false, "join_share": false, "collaborate": false, "purchase": false, "billing": false }
  }
}
```

## 长任务与重启（M5）

长任务记录在 `companion.db` 的 `jobs` 表中（schema v3，仅新增表；保留最近 50 条已结束任务，运行中的任务不裁剪），契约全文见 [docs/api/jobs.md](api/jobs.md)。覆盖七类任务：`backup`、`restore`、`delete`、`lesson.generate`、`lesson.regenerate`、`block.rewrite`、`folder.build`。

- **查询（只读，需要会话 token）**：`GET /api/jobs` 按时间从新到旧列出全部任务，支持 `kind`、`state`（`running` / `ready` / `done` / `failed`）和 `limit`（1–200，默认 50）过滤；`GET /api/jobs/:id` 读取单个任务。参数非法返回 `422`，未知 id 返回 `404 job_not_found`，无 token 返回 `401`。`GET /api/data/jobs` 与 `GET /api/data/jobs/:id` 仍只返回 `backup` / `restore` / `delete` 三类，现在重启后也保留。
- **重启时**：宿主启动时把仍为 `running` 的任务改为 `failed`，`error.code` 为 `"interrupted"`、`retryable: true`，保留最后阶段，并按任务类型给出 `message` 与 `hint`（例如 `lesson.generate`：已保存的内容保留，重新生成即可；`backup`：没有生成备份，重新开始备份）。同时在本地日志写入 `jobs:interrupt` 事件。原有行为不变：未完成的课时回到可重试状态，已写出的块保留，局部改写提示重新尝试。
- **备份、恢复与删除**：备份包含 `jobs` 表，但去掉备份自身那条运行中记录；恢复会迁移 v2 归档并带回备份时间点的任务历史，再把本次恢复任务记为 `done`；删除全部数据会清空 `jobs` 表，只保留已完成的删除任务。删除失败时：若数据表尚未清空（回滚或未提交），进行中的课时写入、块改写和文件夹构建不会失效，会照常完成或失败，不留下卡在 `running` 的任务；若失败发生在清空提交之后，在飞工作不再写入空库，只留下失败的删除任务。
- **界面**：目前没有读取 `/api/jobs` 的重启提示界面；重试走原有入口（课时页重新生成、Settings → Account 重新备份/恢复/删除）。

查看任务列表：

```sh
curl -sS -H "Authorization: Bearer $TOKEN" "https://<你的域名>/api/jobs?state=failed"
```

没有失败任务时返回 `{"data":[]}`。通过 `POST /api/data/backup` 运行一次备份后，`GET /api/jobs?kind=backup` 返回该任务（实测节选；重启宿主后再次查询仍是同一状态）：

```json
{
  "id": "baf0755a-b960-4828-b094-ae9748f291e9",
  "kind": "backup",
  "state": "ready",
  "phase": "done",
  "progress": { "percent": 100, "bytes_done": 214455, "bytes_total": 214455, "files_done": 1, "files_total": 1 },
  "started_at": "2026-12-25T11:03:44.959Z",
  "finished_at": "2026-12-25T11:03:45.206Z",
  "result": {
    "backup_id": "bilimind-backup-20261225T110344Z.zip",
    "filename": "bilimind-backup-20261225T110344Z.zip",
    "size_bytes": 19670,
    "download_url": "/api/data/backups/bilimind-backup-20261225T110344Z.zip/download",
    "manifest": { "sqlite_user_version": 3, "secrets_included": false }
  },
  "error": null,
  "detail": { "include_secrets": false }
}
```

## 备份

**默认备份不含密钥。** 归档包含 `companion.db` 的一致性快照、`files/`、`config/`、`logs/` 和 `manifest.json`，不包含 `auth.json`、`keys.json`、`master.key`。

**M5 数据也在备份里。** `files/` 包含 TTS 缓存（`files/tts/`）、转写缓存（`files/transcripts/`）、生成的插图（`files/illustrations/`）和课程封面（`files/logo-*`）；`config/` 包含能力开关（`config/capabilities.json`）和费用账本；`companion.db` 里有 `course_shares`（分享链接）与 `jobs`（长任务记录），所以备份会保留仍然有效的链接和任务历史（备份自身那条运行中记录会被去掉）——把备份交给别人前先关闭分享。实测归档内容：`companion.db`、`config/capabilities.json`、`files/`、`logs/acceptance.jsonl`、`manifest.json`（`manifest.sqlite_user_version = 3`）。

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

**M5 数据库迁移（schema v2 与 v3）。** 当前 `main` 的 schema 是 v3，两次迁移都只新增表、不改写现有数据：v2 新增 `course_shares`（分享链接），v3 新增 `jobs`（长任务记录，含两个索引）。升级时宿主启动会先把数据库快照到 `backups/pre-migration-v<旧版本>-<UTC>.db`（从 v1 或 v2 升级分别得到 `pre-migration-v1-*` / `pre-migration-v2-*`；从 v1 会连续迁移 1 → 2 → 3），再执行迁移；迁移失败会回滚事务并拒绝启动，数据保持原样。升级前的全量备份仍是硬前提——自动快照只含 `companion.db`，不含 `files/` 与 `config/`。降级到不认识当前 schema 的旧版本前，旧版本会以 `schema_newer` 拒绝启动；按下一节用旧镜像加升级前备份恢复。`GET /api/data/status` 的 `schema_version` 可用于核对当前版本（实测 `3`）。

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
| 菜单里 `Build from a folder` 选不了文件夹或报错 | 浏览器上传需要文件夹 `.zip`（≤50 MB、≤500 个文件、深度 ≤4）；选择服务端目录需要设置 `BILIMIND_IMPORT_ROOT` | 超出限制的 zip 先拆分；使用服务端目录时设置 `BILIMIND_IMPORT_ROOT` 并重启。详见 [docs/api/folder-import.md](api/folder-import.md) |
| 朗读、口语、转写或插图显示「…isn't set up here」或「…is off」 | `GET /api/capabilities` 的 `status` 与 `reason`；**Settings → API keys → AI capabilities** 的开关状态 | Q3 下当前服务没有 TTS / STT / 图像生成，这是正常状态。配置了提供 `/audio/speech`、`/audio/transcriptions`、`/images/generations` 的自定义服务后打开开关；块内 **Try again** 会重读能力状态。未明确同意前不要启用 Edge TTS 或本地 Whisper |
| `AI capabilities` 加载失败或保存失败 | 网络/服务是否可用；保存失败时开关会回滚并弹 toast | 按块内 **Retry** 重新加载；确认服务可达 |
| 分享链接返回 404 | 链接是否已过期（默认 30 天）、换过新链接或关闭过分享；`GET /api/companion/shares/<id>` 对已过期/已撤销返回 `410` | 在课程首页分享面板重新创建或点 **New link…**。对外部访问者，失效、过期、已撤销和不存在统一返回 404，不区分原因 |
| 公开分享返回 429 | 同一 IP 访问过于频繁，或短时间内有大量无效 token | 按响应里的 `retry-after` 秒数等待后再试 |
| 打开 `/app/class/<id>` 显示「Classes are hosted」 | 单用户实例没有班级、教师端或机构页面 | 这是预期的兜底页，用 **Back to Today** 或 **Open courses** 返回 |
| 升级或降级后启动失败，日志为 `schema_newer` | 数据库的 schema 比当前版本新 | 换回匹配版本，或按「恢复与回滚」用旧镜像加升级前备份恢复；见「升级 → M5 数据库迁移」 |
| 重启后任务显示 `failed` / `interrupted`，或课时生成没有失败原因 | `GET /api/jobs?state=failed` 的 `error.code` 与 `hint` | 这是如实记录：进程在任务完成前退出。按提示重试原操作（重新生成课时、重新备份等）；已保存的内容保留。界面目前没有单独的重启提示页，按任务的 `detail` 回到对应页面 |

更多细节和日志字段说明见 [runbook](runbooks/self-hosted-web.md)。

## 数据与文件位置

| 内容 | Docker 容器内 | 源码运行 |
|---|---|---|
| 数据根 | `/data`（卷 `bilimind-data`） | `$BILIMIND_DATA_DIR`，默认 `./data` |
| 数据库 | `/data/companion.db` | `<数据根>/companion.db` |
| 上传文件 | `/data/files/` | `<数据根>/files/` |
| 能力开关与费用账本 | `/data/config/`（`capabilities.json`、`ledger.jsonl`） | `<数据根>/config/` |
| TTS / 转写缓存、生成的插图 | `/data/files/tts/`、`/data/files/transcripts/`、`/data/files/illustrations/` | `<数据根>/files/tts/` 等 |
| 课程封面 | `/data/files/logo-<id>.<ext>` | `<数据根>/files/logo-<id>.<ext>` |
| 分享链接、长任务记录 | `/data/companion.db` 的 `course_shares` 与 `jobs` 表 | 同左 |
| AI key | `/data/keys.json` | `<数据根>/keys.json` |
| 密码哈希文件 | `/data/auth.json` | `<数据根>/auth.json` |
| 本地日志 | `/data/logs/acceptance.jsonl` | `<数据根>/logs/acceptance.jsonl` |
| 备份 | `/data/backups/` | `<数据根>/backups/` |
| 运维脚本 | `/app/ops/` | `deploy/scripts/` |
| 配置 | `.env`（仓库根，git 忽略） | 进程环境变量 |
| 反向代理配置 | `deploy/Caddyfile`（构建进 `caddy` 镜像） | 自备 |

常用环境变量：`BILIMIND_DATA_DIR`、`BILIMIND_HOST`（默认 `127.0.0.1`）、`BILIMIND_PORT`（默认 `3000`）、`BILIMIND_PASSWORD_HASH`、`BILIMIND_PASSWORD`、`BILIMIND_MASTER_KEY`、`BILIMIND_TRUST_PROXY`、`BILIMIND_USER_NAME`、`BILIMIND_SPA_DIR`、`BILIMIND_IMPORT_ROOT`（可选：服务端文件夹建课的只读目录）。完整列表和注释见 `deploy/.env.example`。

## 下一步

- 运维细节与演练记录：[runbook](runbooks/self-hosted-web.md) · [2026-12-23 M1 部署演练](runbooks/drills/2026-12-23-m1-deploy-drill.md) · [2026-12-25 最终交付演练](runbooks/drills/2026-12-25-final-delivery-drill.md)
- 产品范围与验收：[PRD](product/bilimind-self-hosted-web-prd.md) · [验收标准](product/bilimind-self-hosted-web-acceptance-criteria.md)
- M5 接口与设计：[分享与单用户契约](api/m5-shares-and-single-user.md) · [长任务契约](api/jobs.md) · [M5 设计基线](design/m5-hosted-surfaces-baseline.md) · [M5-A 验收报告](qa/m5a-acceptance-report.md) · [M5-B 验收报告](qa/m5b-acceptance-report.md)
- 架构与决策：[架构方案](architecture/self-hosted-web.md) · [ADR-001](adrs/001-self-hosted-web-architecture.md) · [ADR-009](adrs/009-q3-capability-boundary-m5-acceptance.md)（Q3 能力边界）· [ADR 索引](adrs/README.md) · [RFC-0001](rfcs/0001-self-hosted-web-architecture.md)
- 变更记录：[CHANGELOG](../CHANGELOG.md)
- 遇到问题：收集 `docker compose logs bilimind` 与 **Settings → Local logs** 的记录（不要包含密码或密钥）后交给实例维护者。这套文档属于非官方自托管构建，不是 BiliMind 官方产品。
