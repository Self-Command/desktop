# Design baselines

设计基线文档：以仓库既有官方导出（`apps/companion/exported/`）的组件、令牌与文案为准，记录新表面的组件映射、状态、响应式与无障碍要求。基线不写实现代码；实现改动只进 `overlay/`。

| 文件 | 范围 | Issue |
|---|---|---|
| [`m1-overlay-design-baseline.md`](m1-overlay-design-baseline.md) | M1 overlay 表面：登录页、自托管标识、`Build from a folder` 不可用态、设置内本地日志 | DEV-40 |
| [`m4-settings-integrations-baseline.md`](m4-settings-integrations-baseline.md) | M4 新增/重组界面：完整设置页（官方 7 标签 + Spending + Local logs）、Integrations、Account 数据管理（备份/恢复/删除）、自定义 OpenAI 兼容 provider、Plan & billing / Team 单用户状态、搜索面板状态要求 | DEV-88 |
| [`m5-hosted-surfaces-baseline.md`](m5-hosted-surfaces-baseline.md) | M5 托管独有表面：单用户 classes/小组入口与分享链接、Plan & billing 补充（升级/订单/上限说明）、公开/只读分享页（`/shared`、`/join`）、AI 能力设置（语音/转写/插图未配置态、读图可用态）、能力门控组件与 8 类内容块 UI 态、M5 手机流程修正 | DEV-122 |
