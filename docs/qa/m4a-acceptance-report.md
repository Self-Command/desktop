# M4 验收 A 报告 — 搜索、导入、集成与文件夹建课（DEV-86）

- **日期**：2026-12-25（首轮验收）
- **验收人**：@filter（独立验收，未参与 M4 实现）
- **验收范围**：`docs/product/bilimind-self-hosted-web-acceptance-criteria.md` 中 M4 切片属于本包的 17 条 AC：`AC-SRC-01`..`AC-SRC-13`、`AC-HOST-02`、`AC-HOST-05`、`AC-CRT-04`、`AC-SET-05`。不含 DEV-87（M4 验收 B：导出/备份/恢复/设置与数据可靠性）。
- **验收对象**：**main `46399f7`**（`git log -1`：`ci(web): gate M3-A browser e2e in web smoke (DEV-83) (#60)`，2026-12-25T01:03Z 检出），加本 PR 仅测试/报告/证据文件（`apps/web/test/m4a-*.{ts,mjs}`、`docs/qa/m4a-*`；`exported/`、`overlay/`、`packages/`、`apps/web/src`、CI 0 改动）。
- **交付 PR**：https://github.com/Self-Command/desktop/pull/66（仅测试、证据与报告）。
- **环境**：Windows 11 Pro for Workstations 10.0.26200 · Node v24.22.2 · pnpm 10.18.1 · Chrome（playwright-core，headless）· 本地 fake 场景，无外部网络、无 Operator 账号/付费调用。
- **构建对象**：`apps/web/dist/main.cjs` 4823 KB（`pnpm --filter @bilimind/web spa && pnpm --filter @bilimind/web build`）。
- **前置说明（并行在办）**：M4 服务端缺口由 DEV-89（全局搜索、链接导入、自定义 provider、日历订阅 ICS）、DEV-90（备份/恢复/删除、升级迁移）、DEV-88（完整设置页 7 标签 + Integrations 设计）并行实现中；本报告按「当前 main」如实判定，缺失能力记为失败/部分通过/unknown，并标注归属，不重复实现。

## 结论

**M4-A 门槛：未达成（首轮基线，main `46399f7`）** — 17 条 AC：**通过 1 · 部分通过 6 · 失败 7 · unknown 3**。

| 判定 | 数量 | AC |
|---|---|---|
| 通过 | 1 | `AC-SRC-06` |
| 部分通过 | 6 | `AC-SRC-01`、`AC-SRC-02`、`AC-SRC-04`、`AC-SRC-11`、`AC-SRC-12`、`AC-HOST-02` |
| 失败 | 7 | `AC-SRC-03`、`AC-SRC-05`、`AC-SRC-07`、`AC-SRC-09`、`AC-SRC-10`、`AC-CRT-04`、`AC-SET-05` |
| unknown | 3 | `AC-SRC-08`（P1）、`AC-SRC-13`（P1）、`AC-HOST-05`（P1） |

**通过项（1）**
- `AC-SRC-06` 多份资料导入：composer 一次选 2 个文件（`lecture-1.md` + `diagram.png`）同时上传并落入 My notes，文件名保留；API 按 `subject_id` 归档到课程，`items?subject_id=` 列出，标题与 `meta.path` 可追溯。课程页上传经 `uploadWhere → uploadForm` 携带同一 payload（`apps/companion/overlay/app/pages/app/courses/[id].vue:1167`、`overlay/app/companion/upload.ts:20`、`overlay/app/companion/repo.http.ts:107`；API 用例按该 payload 验证）。

**主要缺口（详见 §3 缺陷清单）**
- **搜索**：`/api/search` 404；AC 元数据所指的 `components/shell/SearchPalette.vue` + `useSearch.ts` 在本构建未挂载（`useSearchHotkey` 在 `/app` 主动退让，`layouts/companion.vue:149-152` 的 Ctrl+K 打开 `CompanionPalette`）。可达的 `CompanionPalette` 是本地按标题/名称的搜索（分组、Ask Bili、最近搜索、空态均可用），**不搜内容块/正文、无 loading/slow/failed 状态与重试、无课程范围过滤**（D-1）。
- **链接导入**：链接条目本地可保存，但 `POST /companion/links/unfurl` 404 → 不抓取标题/图片/正文，无 SSRF 拒绝路径（D-2）。
- **集成与设置**：`/app/settings` 仅 4 个自托管标签；无 Integrations 页与清单；`?section=integrations` 静默回落 AI key；`/app/connect` 重定向后落空（D-3）。Classroom / MCP connections / YouTube 导入等 SPA 调用路由全部 404，连接无 Sync now/自动同步（D-4）。
- **文件夹建课**：web 端无 zip 上传与 `BILIMIND_IMPORT_ROOT` 服务端目录，`folders/pick` 返回 `null`，入口弹「暂不可用」对话框（D-5）。
- **P1 需 Operator 账号**：`AC-SRC-08`、`AC-SRC-13`、`AC-HOST-05` 记 unknown；且当前 main 连入口/后端都未接入（D-4）。

**未执行/边界**：真实 Operator 账号的第三方服务连接（无账号）；真实外网链接抓取（无外部网络）；三端视口本轮仅桌面 1440×900（AC-SRC 各条未指定移动端，跨端见 DEV-87）；`ci.yml` 未改，`e2e-m4a.mjs` 暂未接入 `web smoke`（待 M4 收敛后按 DEV-83 模式加门）。

## 1. 验证环境与命令

```sh
pnpm install --frozen-lockfile
pnpm --filter @bilimind/web spa && pnpm --filter @bilimind/web build   # dist/main.cjs 4823 KB
pnpm --filter @bilimind/web exec vitest run test/m4a-acceptance.test.ts   # 1 file · 6 passed | 7 expected fail (13)
TZ=UTC pnpm --filter @bilimind/web test                                # 8 files · 106 passed | 7 expected fail (113)
BILIMIND_E2E_STRICT=1 node apps/web/test/e2e-m4a.mjs                   # 27 PASS · 0 FAIL · 8 known-defect guard XFAIL · exit 0
node apps/web/test/m4a-probe.mjs                                       # M4-A 路由矩阵（只读探针）
pnpm typecheck                                                         # 6 包全部 Done
```

- **API 级守卫** `apps/web/test/m4a-acceptance.test.ts`：通过真实 web host（`createWebHost → createApi → SQLite store`），无外部网络。6 条通过断言当前可用行为（上传/下载/拒绝、链接条目持久化、多文件归档、Notion 503 + zip 回退、Notion 重复导入幂等、connections CRUD 与断开后数据保留）；7 条 `it.fails` 断言 M4 应有行为，当前 main 缺失（搜索契约、课程范围、HTML 上传、链接 unfurl/SSRF、`BILIMIND_IMPORT_ROOT`、Classroom/MCP 路由、Classroom connect 清晰错误）。每条 `it.fails` 在 DEV-88/89/90 落地后转 XPASS，届时改为普通 `it`。
- **浏览器 E2E** `apps/web/test/e2e-m4a.mjs`：启动构建产物 `dist/main.cjs`（真实 SPA + 真 Chromium 1440×900），0 外部请求断言、0 未捕获页面错误。截图写入 `docs/qa/m4a-evidence/`。8 条 XFAIL 为已知缺口守卫：正文/内容块搜索、`/api/search`、课程范围过滤、官方设置标签、Integrations 清单、`/app/connect` 目标页、文件夹 zip 选择、链接 unfurl 预览。
- **路由探针** `apps/web/test/m4a-probe.mjs`：只读打印 SPA 客户端实际调用的 M4-A 路由在构建产物上的响应（`docs/qa/m4a-evidence/m4a-probe-run.txt`）。
- **证据日志**：`docs/qa/m4a-evidence/m4a-acceptance-run.txt`、`e2e-m4a-run.txt`、`m4a-probe-run.txt`、`web-test-run.txt`；截图 10 张（§6）。

### 路由探针结果（verified，main `46399f7`）

| 方法 路径 | 状态 | 客户端调用点 |
|---|---|---|
| `GET /api/search?q=photosynthesis` | **404** | `exported/app/composables/useSearch.ts:243` |
| `POST /api/companion/links/unfurl`（公网/私网） | **404** | `exported/app/companion/imports/links.ts:86` |
| `POST /api/companion/imports/youtube` | **404** | `exported/app/companion/imports/links.ts:129` |
| `GET /api/companion/imports/classroom` / `POST …/connect` | **404** | `exported/app/companion/imports/classroom.ts:29,33,39` |
| `GET /api/companion/mcp/connections` | **404** | `exported/app/components/companion/settings/Assistants.vue:43` |
| `GET /api/companion/calendar/feed` | **404** | `exported/app/components/companion/settings/Calendar.vue`（`c.repo().calendarFeed()`） |
| `POST /api/companion/folders/pick` | 200 `{"data":null}` | `overlay/shell/src/api/handler.ts:254`；web 无 `FolderDeps` |
| `POST /api/companion/folders/upload` | **404** | 无客户端实现 |
| `POST /api/materials` | **404** | `exported/app/components/materials/DropBar.vue:134-180`（该组件未挂载） |
| `GET /api/companion/imports/notion` | 200 `available:false` | `overlay/shell/src/api/imports/notion.ts:36` |
| `POST /api/companion/imports/notion/connect` | 503 `Notion sign-in is not set up…Use the export .zip instead.` | `notion.ts:40` |
| `GET /api/companion/connections` | 200 `[]` | `rules.ts` `connections` 集合（无同步实现） |

### 上传类型矩阵（verified，`POST /api/companion/items/upload` + `GET /api/companion-files/:id`）

| 类型 | 结果 |
|---|---|
| PDF / DOCX / PPTX / XLSX / TXT / MD / CSV | 201，字节原样取回 |
| PNG / JPG（image） | 201 `kind=photo`，inline 取回 |
| MP3 / MP4（audio/video） | 201，可下载 |
| ZIP | 201（作为普通附件） |
| HTML（`.html` 或文本内容伪装 `.txt`）、SVG、EXE | 422 + `We cannot attach that kind of file…`（脚本型内容按 M3 安全口径拒绝；见 D-6） |

## 2. 17 条 AC 判定矩阵

| AC | P | 判定 | 依据（verified） |
|---|---|---|---|
| `AC-SRC-01` 全局搜索 | P0 | **部分通过** | Ctrl+K 打开 `Search and ask` 面板并聚焦；输入 `photosynthesis` 命中种子笔记，分组（Ask / Notes / Create）；空查询命中提示 → 空态（`Nothing you keep is called …`）+ Ask/新建行；最近搜索保留并可复用；Escape 清空再关闭。缺口：正文/内容块不搜（搜 `chlorophyll` 0 命中）、无 loading/slow/failed 与重试、无服务端 `/api/search`（D-1）。 |
| `AC-SRC-02` 结果跳转定位 | P0 | **部分通过** | 选中 `Photosynthesis notes` 跳到 `/app/notes/<id>` 并显示笔记。缺口：仅标题级命中，无内容块/幻灯片/录音时间点定位（`#block-` 锚点不产生）（D-1）。 |
| `AC-SRC-03` 范围/过滤 | P0 | **失败** | 可达的 `CompanionPalette` 无范围切换/过滤；课程页 Ctrl+K 无 `Only <course>`/`In <course>` 范围控件（`scopeChips=0`，E2E XFAIL）。空态本身可用。 |
| `AC-SRC-04` 资料类型上传 | P0 | **部分通过** | 12 类上传/下载通过（见上传矩阵）；不支持格式（exe/svg/html）留在托盘并显示拒绝原因、不产生条目。缺口：HTML 被拒（AC 列入支持类型，与 M3 安全口径冲突，D-6）；上传后的「解析」不在上传链路暴露（PDF/Office 解析仅在引擎 ingest / chat 读材料时发生，本轮未测解析输出）。 |
| `AC-SRC-05` 网页链接导入 | P0 | **失败** | 页面可保存链接条目（`kind=link`、`meta.url`、标题取 `linkTitle`）且重启保留；但 `POST /companion/links/unfurl` 404 → 不抓取标题/图片/正文，无私有/本地地址拒绝规则（D-2）。浏览器实测：添加 `https://example.com/photosynthesis-article` 请求 unfurl 得 404，`meta.link` 为空；`http://127.0.0.1:9/secret` 仅本地保存无预览。 |
| `AC-SRC-06` 多份资料导入 | P0 | **通过** | 浏览器一次选 3 个文件（2 有效 + 1 拒）→ 2 个有效文件上传并落入 My notes、原文件名保留；API 多文件带 `subject_id` 归档课程并可按课程列出，`title` + `meta.path` 可追溯。 |
| `AC-SRC-07` Integrations 页清单 | P0 | **失败** | `/app/settings` 仅 4 个标签（AI key / Spending / Preferences / Local logs，`overlay/app/pages/app/settings.vue:10-15`），无 Integrations 标签与清单；`integrations.json` 的 20 个条目 / 7 分组（`exported/i18n/locales/en/integrations.json:1-38`）未渲染在任何页面；`/app/settings?section=integrations` 回落 AI key；`/app/connect` 重定向到该回落页（D-3）。 |
| `AC-SRC-08` 真实账号连接集成 | P1 | **unknown** | 需 Operator 本人账号/授权；当前 main 无集成入口与后端（D-4）。获取方式见 §5 U-1。 |
| `AC-SRC-09` 失败/未授权提示与重试 | P0 | **失败** | 部分机制通过：Notion picker 未配置时 `GET /companion/imports/notion → available:false`、`POST …/connect → 503` 明文提示改用 export `.zip`，Notion 页保留 zip 入口且可完成导入（API + E2E PASS）。其余集成无入口/无路由：`POST /companion/imports/classroom/connect` 返回 404 `Not found.`（非清晰提示），无重试（D-4）。 |
| `AC-SRC-10` 集成状态与 Sync now/自动同步 | P0 | **失败** | `connections` 集合 CRUD 可用（`kind` ics/moodle/email/teams、`status` ok/error/pending、`last_synced_at`），可 PATCH 状态并保持；但无任何同步实现、无 Sync now 路由、无自动同步、无集成 UI 展示状态（D-4）。 |
| `AC-SRC-11` 来源标记与重复导入去重 | P0 | **部分通过** | Notion export zip 导入：条目带 `source:'import'` + `source_ref:'notion:<id>'`；同一 zip 第二次导入 `pages:0, unchanged:1, items:[], signals:[]`，条目仍唯一（API + 浏览器 E2E 均 PASS）。缺口：仅 Notion 一路；Moodle/Classroom/Drive/Calendar/Quizlet 等无导入实现（D-4）。 |
| `AC-SRC-12` 断开集成后停止访问、数据保留 | P0 | **部分通过** | 数据层：`DELETE /api/companion/connections/:id` 204，列表清空，已导入条目仍在（API PASS）。缺口：无可断开的真实集成/授权，无 UI，MCP 连接断开路由 `/companion/mcp/connections/:id` 404，`Assistants.vue` 的断开调用无后端（D-4）。 |
| `AC-SRC-13` 邮件转发/Telegram 等消息类 | P1 | **unknown** | 需 Operator 的 Telegram 账号/bot 与转发邮箱；当前 main 无入口/后端（D-4）。获取方式见 §5 U-2。 |
| `AC-HOST-02` 全站完整搜索与定位 | P0 | **部分通过** | 同 `AC-SRC-01/02/03`：标题级全局搜索与跳转可用；内容块/正文搜索、范围过滤、服务端搜索缺失（D-1）。 |
| `AC-HOST-05` 真实第三方连接 | P1 | **unknown** | 同 `AC-SRC-08`；获取方式见 §5 U-3。 |
| `AC-CRT-04` 文件夹建课 | P0 | **失败** | `overlay/app/companion/folder.ts:6-8` `pickFolder()` 恒返回 `null`；composer「Build from a folder」打开「Build from a folder isn't available yet」对话框（文案+Upload files 按钮，E2E PASS，无死按钮）；`POST /companion/folders/pick → {data:null}`；无 zip 上传路由、无 `BILIMIND_IMPORT_ROOT`、无 ≤50 MB/≤500 文件/深度 ≤4/路径穿越/zip bomb 处理（D-5）。 |
| `AC-SET-05` 设置中管理第三方连接 | P0 | **失败** | 设置仅 4 标签，无 Integrations/连接管理（状态、连接/断开/重新授权）；`/app/connect` 重定向到 `section=integrations` 后显示 AI key 标签（D-3）。 |

## 3. 缺陷清单（不修根因；复现与证据）

> 均为「缺失能力/缺口」类发现，按 triage 口径记录并由 @trigger 路由；其中 D-1/D-2/D-4/D-5 与并行中的 DEV-89/DEV-90/DEV-88 范围重叠，标注供 owner 去重。

### D-1（P0，建议 owner @valve；与 DEV-89「全局搜索」重叠）— 搜索服务端契约缺失，内容块搜索与网络状态无实现

- **复现**：`POST /api/auth/login` 后 `GET /api/search?q=photosynthesis` → `404 {"message":"Not found."}`（`m4a-probe-run.txt` 第 1 行；`m4a-acceptance.test.ts` 2 条 `it.fails`）。浏览器：`/app/notes` Ctrl+K → 输入 `photosynthesis` 命中笔记分组；输入正文词 `chlorophyll` → 0 命中；课程页 Ctrl+K 无范围控件（`e2e-m4a-run.txt` 3 条 XFAIL）。
- **期望**：`GET /api/search` 按 `useSearch.ts` 的 `SearchResponse`（`groups[].results[]`、`retrieval`、`degraded`）返回课程/课时/内容块/笔记/文档/资料命中及定位信息；支持 `course_id` 范围；palette 具备 idle/short/loading/slow/ready/empty/failed 与重试。
- **实际**：`/api/search` 未实现（404）；AC 元数据指向的 `components/shell/SearchPalette.vue` + `useSearch.ts` 在本构建未挂载（`app.vue` 未渲染 `ShellSearchPalette`；`useSearch.ts:522-543` 在 `/app` 让位；`layouts/companion.vue:149-152` Ctrl+K 打开 `CompanionPalette`）；`CompanionPalette` 仅本地按标题/标签匹配（`companion/palette.ts:892-980`），不搜正文/内容块，无网络态、无范围过滤。
- **建议**：由 DEV-89 落 `/api/search` 与前端接线（或由 @wire 裁定 `/app` 下以 `CompanionPalette` 为官方全局搜索、把内容块/正文纳入其数据源并补充状态口径）。

### D-2（P0，建议 owner @valve；与 DEV-89「链接导入」重叠）— 链接 unfurl/SSRF 路由缺失，链接只有本地标题

- **复现**：浏览器 `/app/notes/<id>` → `…` → Add a link → 输入 `https://example.com/photosynthesis-article` → Add link：页面请求 `POST /api/companion/links/unfurl` 得 **404**，条目保存成功但 `meta.link` 为空（E2E `50-link-added-to-page.png`）；`http://127.0.0.1:9/secret` 同样 404（API `it.fails`：期望公网 200/非 404、私网/回环/`file:` 400/422 + 说明）。`POST /companion/imports/youtube` 亦 404。
- **期望**：服务端抓取保存标题、图片、正文/摘要（`POST /companion/links/unfurl`，`exported/app/companion/imports/links.ts:8,86`）；拒绝无效链接与私有/本地/元数据地址并给出提示；YouTube 播放列表可导入。
- **实际**：路由不存在；链接仅保存 `kind=link` + `meta.url` + 由 URL 生成的标题（`capture.ts: linkTitle`）；无任何服务端抓取与 SSRF 规则。
- **建议**：DEV-89 实现 unfurl（含 SSRF 拒绝与 oEmbed/OG 解析），本 PR 的 `it.fails` 转普通用例。

### D-3（P0，建议 owner @palette + @valve；与 DEV-88 设计基线 + DEV-89/90 重叠）— 设置页无 Integrations，官方 7 标签缺 5，深链接静默回落

- **复现**：`/app/settings` 标签为 `AI key | Spending | Preferences | Local logs`（`overlay/app/pages/app/settings.vue:10-15`）；`/app/settings?section=integrations` 显示 AI key 内容（`active` 未命中时回落 `'keys'`，`settings.vue:18`）；`/app/connect` 中间件重定向到该 URL，落点非 Connected apps（截图 `20-settings-tabs.png`、`21-settings-integrations-fallback.png`）。
- **期望**：设置含官方标签（Usage / Preferences / Integrations / Account / Plan & billing / API keys / Team）与 Integrations 清单（`integrations.json` 20 项 / 7 组：Moodle、Google Classroom、Timetable link、Teams、Google Calendar/Drive/Docs、Notion、Obsidian、Dropbox、YouTube、Khan Academy、Coursera、Quizlet、ChatGPT、Claude、OpenRouter/自有 key、Telegram、WhatsApp、Gmail）；未知 `section` 不应显示别的内容。
- **实际**：无 Integrations 组件/路由；`section=integrations` 静默显示 AI key。
- **建议**：@palette 按 DEV-88 设计落完整 Settings/Integrations；@valve 补 `/companion/mcp/connections`、Classroom 状态等后端路由；未知 section 给出明确空态/回退到默认标签（见 D-8）。

### D-4（P0，建议 owner @valve（后端）+ @palette（入口）；与 DEV-89 重叠）— 第三方集成后端与入口缺失，失败态与同步无实现

- **复现**：`m4a-probe-run.txt`：`GET /companion/imports/classroom`、`POST …/connect`、`GET /companion/mcp/connections`、`POST /companion/imports/youtube`、`GET /companion/calendar/feed` 均 404；`POST /companion/imports/classroom/connect` 返回 404 `Not found.`（AC-SRC-09 要求清晰错误、保留入口、可重试）。Notion 是唯一有服务端回退的集成（503 + zip 门）。
- **期望**：各官方集成入口/状态/未授权/认证失败/服务不可用/网络失败提示、保留入口与重试；连接状态（未连接/已连接/工作中/已检查/等待首次检查/停止工作）与 Sync now、自动同步；断开后停止访问并说明已导入数据。
- **实际**：路由与 UI 均无；`connections` 集合仅能存 `kind/label/url/site_url/token/status/last_synced_at/error/meta`（`rules.ts` connections），无同步、无 token 获取/撤销、无状态检查；`Assistants.vue` 的 MCP 连接列表/断开调用无后端。
- **建议**：按 DEV-89 契约先行逐项接入；Notion 部分（503 文案 + zip 回退）可作为其他集成失败态的实现范式（已由 `m4a-acceptance.test.ts` 与 `e2e-m4a.mjs` 守卫）。

### D-5（P0，建议 owner @valve + @palette；创建课程缺口）— `AC-CRT-04` 文件夹建课整体缺失

- **复现**：浏览器 `/app` → `+` → `Build from a folder` → 对话框标题 `Build from a folder isn't available yet`，正文 `This self-hosted build cannot build a course from a folder yet. Upload files or paste text instead.`（截图 `30-folder-unavailable.png`）；`POST /companion/folders/pick → 200 {"data":null}`（web host 无 `FolderDeps`，`handler.ts:254`）；`POST /companion/folders/upload` 404；`apps/web/src/main.ts` 不读取 `BILIMIND_IMPORT_ROOT`。
- **期望**：浏览器上传文件夹 zip（≤50 MB、≤500 文件、深度 ≤4）或选择配置的服务端只读目录（`BILIMIND_IMPORT_ROOT`）建课；生成课程并保留每份资料与来源关联；拒绝路径穿越与 zip bomb。
- **实际**：入口以诚实的「暂不可用」弹窗呈现（非死按钮，可转 Upload files）；无 zip 解析、无安全校验、无服务端目录、无来源映射。桌面 `overlay/shell/src/api/lessons/folder.ts` 的 `FolderDeps`（dialog/utilityProcess）未在 web 端替换（AC 元数据已标注）。
- **建议**：由 @valve 在 Web host 提供 zip 上传 + 解包校验（复用引擎 ingest），@palette 接入口与进度/失败态；`it.fails` 的 `BILIMIND_IMPORT_ROOT` 守卫在实现后转正。

### D-6（P1，建议 @wire 裁定 + @valve/@palette 执行）— HTML 资料被拒，与 `AC-SRC-04` 的类型清单冲突

- **复现**：`POST /companion/items/upload` 上传 `lecture.html`（或内容为 HTML 的 `.txt`）→ 422 `We cannot attach that kind of file. PDFs, images, audio, video, Office documents, text and zip files are fine.`（`m4a-acceptance.test.ts` `it.fails`；截图 `40-composer-tray.png` 中 `page.html` 留在托盘显示该原因）。M3 既有守卫 `m3a-acceptance.test.ts:577` 明确断言 HTML/SVG 必须 422。
- **期望**：`AC-SRC-04` 列出 HTML 为官方支持类型，要求「可上传、解析、预览/下载」。安全约束（同源不承载脚本型文件）与 AC 文本冲突。
- **实际**：HTML 作为脚本型内容被拒，原因清晰；上传链路无 HTML 解析。
- **建议**：@wire 裁定：以「文本提取后作为纯文本资料保存（`text/html` → 解析正文，不提供同源预览）」满足 AC，或在 AC 中把 HTML 标为不支持并说明；裁定前保留 422 守卫。

### D-7（P2，janitor，建议 owner @valve）— `DropBar.vue` 与 `/api/materials` 为未接线/未实现路径

- **复现**：`exported/app/components/materials/DropBar.vue:134-180` 向 `POST /api/materials` 提交，但该组件在 `exported/`+`overlay/` 无任何挂载点（全仓 grep 无引用）；路由探针 `POST /api/materials → 404`。
- **期望**：无死代码或死路由；当前课程/笔记上传统一走 `/companion/items/upload`（`overlay/app/companion/upload.ts` + `repo.http.ts:107`）。
- **实际**：组件与 `useMaterialQuota`（`GET /materials/quota`）仍留在导出树中，构成误导性半成品。
- **建议**：@valve/@palette 确认无后续用途后按 janitor 清理（单 PR），或接入为真实材料库接口。

### D-8（P3，建议 owner @palette）— 设置页未知 `section` 静默回落 AI key

- **复现**：`/app/settings?section=integrations`（或任意未知值）渲染 AI key 内容（`overlay/app/pages/app/settings.vue:18` `active` 回落 `'keys'`）；`/app/connect` 重定向到此 URL（截图 `21-settings-integrations-fallback.png`）。
- **期望**：未知 section 给出明确空态或回退到默认标签并规范 URL，不把别的内容当目标页展示。
- **实际**：静默显示 AI key。
- **建议**：@palette 在 D-3 落地时一并处理。

## 4. 观察项与口径（不阻塞为独立缺陷）

- **O-1（搜索入口口径）**：本构建 `/app` 下的实际全局搜索是 `CompanionPalette`（Ctrl+K / rail 搜索 / `/` / 手机搜索条，`layouts/companion.vue:40-47,149-152`），数据源为本地 store 的课程、主题、笔记/白板/文件/链接条目、截止、课程表、聊天与命令；`components/shell/SearchPalette.vue` + `useSearch.ts`（调用 `/api/search`）在本构建未挂载且热键在 `/app` 主动退让。`AC-SRC-01/02/03` 的元数据指向后者，建议 @wire 明确以哪个入口作为 AC 验收对象（见 D-1 建议）。
- **O-2（Notion 无凭据时的入口）**：实例无 Notion app 凭据时 `/app/notion` 隐藏「Pick pages in Notion」区，只保留 export `.zip` 入口（`overlay/app/pages/app/notion.vue` `v-if="available"`）——这是有意的降级且信息诚实，不计为缺陷；若按 AC-SRC-07 要求「入口不删」，可在 Integrations 清单里保留 Notion 条目并显示「需配置」状态。
- **O-3（connections 数据层）**：`connections` 集合支持 `kind` ics/moodle/email/teams、`status` ok/error/pending、`last_synced_at`、`error`、`meta`，`wire()` 去除 `token` 只回 `has_token`（`rows.ts:57-60`），可作为 DEV-89/90 的现成承载。
- **O-4（上传安全口径）**：`files.ts:26-47` 按字节嗅探，拒绝 SVG/HTML（脚本型）；`MAX_UPLOAD_BYTES = 50 MiB`（`files.ts:9`）；PNG/JPEG/GIF/WebP/WAV/PDF/MP3/OGG/WebM/M4A/MP4/Office/ZIP/TXT/MD/CSV 可入。50 MB 超限文案存在（`handler.ts:366`），本轮未发超大文件。
- **O-5（测试侧）**：`apps/web/test/m4a-acceptance.test.ts` 里针对 HTML 的 `it.fails` 与 M3 守卫（`m3a-acceptance.test.ts:577` 断言 HTML 422）在 D-6 裁定前形成双向约束：任一方改动都会触发另一侧失败，确保口径变更必须显式处理。

## 5. unknown 清单与获取方式

- **U-1 `AC-SRC-08`（P1）**：需 Operator 本人账号授权的集成（Moodle web service key/SSO；Google OAuth client + Classroom/Drive/Calendar 授权；Notion integration；Quizlet 导出文本等）。获取方式：Operator 在自托管实例配置对应凭据/授权（并在部署环境放行出网），随后按 AC 逐项执行 OAuth/粘贴链接/导入 zip/提供 key 与核心动作。**当前 main 入口与后端均未实现（D-3/D-4），账号就绪前记 unknown。**
- **U-2 `AC-SRC-13`（P1）**：需 Operator 的 Telegram 账号与 bot token（及转发邮箱地址）。获取方式：Operator 提供 bot token 并在实例配置转发地址；当前 main 无入口/后端（D-4），记 unknown。
- **U-3 `AC-HOST-05`（P1）**：同 U-1（Google Drive / Google Classroom / Moodle 真实连接并导入）。

## 6. 证据索引（`docs/qa/m4a-evidence/`）

- `m4a-acceptance-run.txt` — `vitest run test/m4a-acceptance.test.ts`：1 file · 6 passed | 7 expected fail (13)
- `web-test-run.txt` — `TZ=UTC pnpm --filter @bilimind/web test`：8 files · 106 passed | 7 expected fail (113)
- `e2e-m4a-run.txt` — `BILIMIND_E2E_STRICT=1 node apps/web/test/e2e-m4a.mjs`：27 PASS · 0 FAIL · 8 XFAIL · exit 0（含 0 外部请求、0 页面错误）
- `m4a-probe-run.txt` — 14 条 M4-A 路由矩阵
- 截图：`10-search-results.png`（搜索分组命中）、`20-settings-tabs.png`（4 标签）、`21-settings-integrations-fallback.png`（section 回落）、`30-folder-unavailable.png`（文件夹不可用对话框）、`40-composer-tray.png`（多文件托盘 + HTML 拒因）、`41-notes-uploads.png`（上传后 Notes）、`50-link-added-to-page.png`（链接已保存、无预览）、`60-notion-page.png`（zip 门）、`61-notion-imported.png`（导入结果）、`62-notion-repeat-import.png`（重复导入「already here」）

## 7. 守卫落点与后续

- **回归/E2E 守卫**（本 PR，不改产品代码）：
  - `apps/web/test/m4a-acceptance.test.ts` — API 级：6 通过（当前可用行为）+ 7 `it.fails`（M4 缺口，DEV-88/89/90 落地后转 `it`）。
  - `apps/web/test/e2e-m4a.mjs` — 浏览器级：27 项检查 + 8 条 XFAIL 缺口守卫；strict 模式 SKIP 即失败；暂未加入 `.github/workflows/ci.yml` 的 `web smoke`（待 DEV-88/89/90 合入、缺口转 XPASS/普通 check 后按 DEV-83 模式接门）。
  - `apps/web/test/m4a-probe.mjs` — 只读路由矩阵，便于复验时对比前后状态。
- **复验计划**：DEV-88/89/90 及后续修复合入 main 后，@filter 在本包执行：`it.fails` / XFAIL 逐条转正 → 重跑 `m4a-acceptance` / `e2e-m4a` / 全量 web 测试 → 按 U-1..U-3 获取账号后补验 P1 三项 → 更新本报告矩阵与门槛结论（M4-A 门槛达成需 17 条全部通过或 Operator 接受 unknown）。
- **本包门槛结论**：**未达成**（main `46399f7`）；主缺口集中在搜索服务端/内容块、链接 unfurl、Integrations 设置与后端、文件夹建课，均与并行中的 DEV-88/89/90 范围对应；待其落地后复验。
