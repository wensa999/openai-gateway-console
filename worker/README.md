# Cloudflare Workers 后端

纯 Cloudflare 部署：一个 Worker 同时承载静态页面、管理接口与 OpenAI 兼容网关，数据在 D1，附件可选放 R2。

## 一键部署

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/wensa999/openai-gateway-console)

点按钮授权 GitHub 后直接 Deploy：Cloudflare 会自动创建 D1 并绑定，构建时先打包前端再部署 Worker。首次请求会自动建表，不需要执行任何迁移命令。部署完成后第一次打开管理台，会让你设置一个管理口令（只保存哈希）；也可以在部署页面填 `ADMIN_TOKEN` 预先指定。

默认不创建 R2，测试台上传会提示未配置；需要附件时在根目录 `wrangler.toml` 取消 R2 三行注释后重新部署。

## 它做了什么

- **路由快照**：`POST /v1/*` 通过 D1 批量读取设置、链路和节点，再读取候选上游及密钥。配置、密钥与健康状态不跨请求缓存。保留 `/api/gw/v1`、`/__pb` 前缀及旧管理接口。
- **密钥轮询**：按入池顺序与 D1 原子计数器轮换。单节点把取号和密钥池查询合批，多节点只为实际选中的多密钥上游取号，避免节点轮询和密钥轮询相互干扰。关闭轮询时从首选密钥开始。
- **额度清理**：`origins.auto_remove_exhausted`（迁移版本 2，默认 `0`）。管理接口 `PATCH /api/gw_origins/{id}` 接受布尔值 `true` / `false`。只有开启时才对明确的额度错误执行有条件删除，语句中复查上游开关、地址、密钥原值、启用状态。`server/pb_hooks/quota.cjs` 是两套后端共用的判定规则，构建 Worker 时需要保留该文件。正常限流不删，网关日志的 `quotaEvents` 只记录掩码和处理结果。
- **模型对话测活**：管理接口 `POST /api/gw/origins/{id}/models/probe` 接受 `{ model, keyId? }`，只调用选定上游一次，响应为 `{ ok, status, elapsedMs, error }`；不回传上游正文、不触发额度清理。构建也需要保留 `server/pb_hooks/model-probe.cjs`。
- **删除链路**：管理接口 `DELETE /api/gw_chains/{id}?expected_nodes=N` 在同一 D1 批处理中校验节点数、保护最后一条链路、保留隐式别名、清理所属节点和轮询游标。未提供节点数的旧调用仍受最后一条保护。
- **密钥复制**：`POST /api/gw/keys/{id}/copy` 校验管理口令，浏览器跨域请求被拒绝。只返回所选密钥，响应 `private, no-store`。列表与普通 CRUD 响应不含上游密钥明文，导出配置包含明文。
- **管理台**：已登录的根入口与静态资源并行加载一次 `GET /api/gw/dashboard`，返回配置、当前链路节点和实时状态。`?live=1&chain_id=…` 只取动态信息；游标的 `enabled` 表示上游开关，`keyCount` 表示自身启用的密钥数。`gw_migrations` 记录已完成的迁移。
- **节点调度**：跳过停用、封禁、缺钥和不符合图片能力的节点，冷却节点最后兜底。`health_rr` 在同一健康分组内轮询，`round_robin` 轮询正常节点，`weighted` 按权重分配首选机会，`fallback` 按链路顺序尝试。直接指定可用且未冷却的具体模型时优先用它。策略对所有链路生效。
- **尝试预算**：空池不占 `max_attempts` 的节点名额，包括请求中途耗尽的共享密钥池。每次等待取上游超时、`node_timeout_sec` 与剩余 `request_budget_sec` 的最小值。超时或 HTTP 408 不原地重试；有正常备选且允许切换时，网络错误和 5xx 优先换节点。`retry_same_node` 只在没有可用备选且预算足够时允许有限重试，详见[路由与重试](../README.md#特性)。
- **故障分类**：401、带结构化错误的 JSON 403 只记密钥失败。429 优先尝试其他密钥。网络错误、5xx、408、429 或入口拦截造成节点失败时，D1 在更新时累计失败并判断冷却或封禁。HTML 403 和伪成功的 HTML 2xx 属于入口拦截，不遍历同站全部密钥。普通请求参数错误不处罚节点或密钥。
- **图片路由**：带图请求跳过未标记视觉的节点；`/gw_uploads/` 附件出站前转公网地址或 base64。
- **流式与二进制**：允许流式、请求 `stream: true` 且上游返回 SSE 时，`/v1` 逐块转发；开启额度清理时先有限检查首个数据事件。已经开始的流不重新请求。SSE 与二进制流均有空闲超时 `stream_idle_sec`，收到客户端取消信号后中止上游。保留 Wrangler 的 `enable_request_signal`。
- **请求测试**：`POST /api/gw/test` 记录跳过原因和逐跳结果，返回汇总 JSON，`stream` 标明实际收到的 SSE。它不是逐块转发接口；请用 `/v1/chat/completions` 验证首块时间。
- **计时与日志**：成功响应返回 `x-gateway-node`、`x-gateway-attempts` 和 `Server-Timing`。`dispatch` 截止首次发出上游请求，`gateway` 截止准备返回响应，不含后续流传输。`ctx.waitUntil()` 后台写入成功计数和日志，查询时可能短暂滞后。

## 手动部署

在项目根目录先构建前端：

```bash
pnpm install
pnpm build
```

然后：

```bash
cd worker
npm install
npx wrangler login

# D1
npx wrangler d1 create openai-gateway
# 把输出的 database_id 填进 worker/wrangler.toml

# 可选：R2（附件上传用；不需要上传可以删掉 worker/wrangler.toml 里的 r2_buckets）
npx wrangler r2 bucket create openai-gateway-uploads

# 可选：预设管理台口令（不设置则首次打开管理台时自行设置）
npx wrangler secret put ADMIN_TOKEN

# 先预检，确认资源绑定后部署。首次请求自动建表。
npx wrangler deploy --dry-run
npm run deploy
```

Wrangler 会把 `../dist` 作为静态资源一起上传。部署后：

| 用途 | 地址 |
|---|---|
| 管理台 | `https://<worker 域名>/` |
| 网关 Base URL | `https://<worker 域名>/v1` |
| 兼容旧前缀 | `https://<worker 域名>/__pb/api/gw/v1` |
| 附件 | `https://<worker 域名>/gw_uploads/<文件名>` |

## 本地开发

```bash
# 先在项目根目录执行 pnpm build
cd worker
npm install
npm run dev         # wrangler dev，默认 http://localhost:8787
```

首次请求会自动建表。`wrangler dev` 会读取 `worker/wrangler.toml` 里的绑定；R2 在本地是模拟存储。

以上是日常开发环境。回归和测速会重置配置、修改统计，请另起带独立 `--local --persist-to` 的测试 Worker，按[本地回归和对照步骤](../tests/README.md)运行。不要在测试期间构建前端，`dist` 变化会触发 Wrangler 热重载。

## 安全建议

管理接口（`/api/gw/*`、`/api/gw_*`）默认要求口令：首次打开管理台时设置，口令只以 SHA-256 哈希存在 D1。也可以设置 Worker 变量 `ADMIN_TOKEN` 预先指定，它优先级最高，可用来覆盖忘记的口令。

1. **管理口令**：首次访问自行设置，或在 Worker 的变量与密钥里添加 `ADMIN_TOKEN`。网关 `/v1/*` 不受影响。
2. **Cloudflare Access**：给整个域名加访问策略，只允许自己的邮箱登录。可以和口令一起用。

注意：首次访问谁先设置谁就成为管理员；公网正式使用建议直接用 `ADMIN_TOKEN` 指定，避免被别人抢先设置。想让 `/v1/*` 完全公开、只保护管理台时，用口令最省事；需要浏览器层面的登录页时用 Access。

在「网关设置」生成网关访问密钥，用于 `/v1/*` 及其兼容前缀下的 POST 调用。未设置时调用无需密钥；`GET /v1/models` 默认公开。网关访问密钥不授予管理权限。

## 免费额度参考（以 Cloudflare 官方为准）

- Workers：每天 10 万次请求（免费计划）。
- D1：免费额度足够个人网关使用；每次正常调用会写 1 条日志与若干计数。
- R2：10GB 存储 + 每月免费出网额度。

可在「请求日志」中使用「清空日志」清理历史记录。

## 与本地 PocketBase 版的差异

| 项目 | Cloudflare 版 | 本地版 |
|---|---|---|
| 网关流式 | SSE 逐块转发 | 上游完整返回后按 SSE 输出 |
| 请求测试 | 汇总后返回 JSON | 汇总后返回 JSON |
| 节点调度 | 四种路由、节点权重、共享总预算 | 顺序尝试，冷却节点最后兜底 |
| 附件 | R2，未配置则不可用 | 本地 `pb_public/gw_uploads` |
| 数据库 | D1 | 本地 SQLite 文件 |
| 管理接口保护 | 管理口令，可叠加 Cloudflare Access | 仅限可信环境，复制仅限本机 |
| 轮询游标 | `counters` 原子自增 | `req_count` 取模 |
