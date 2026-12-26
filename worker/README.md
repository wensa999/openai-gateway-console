# Cloudflare Workers 后端

纯 Cloudflare 部署：一个 Worker 同时承载静态页面、管理接口与 OpenAI 兼容网关，数据在 D1，附件可选放 R2。

## 一键部署

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/wensa999/openai-gateway-console)

点按钮授权 GitHub 后直接 Deploy：Cloudflare 会自动创建 D1 并绑定，构建时先打包前端再部署 Worker。首次请求会自动建表，不需要执行任何迁移命令。部署完成后第一次打开管理台，会让你设置一个管理口令（只保存哈希）；也可以在部署页面填 `ADMIN_TOKEN` 预先指定。

默认不创建 R2，测试台上传会提示未配置；需要附件时在根目录 `wrangler.toml` 取消 R2 三行注释后重新部署。

## 它做了什么

- 与前端**完全兼容**：保留 `/__pb` 前缀、全部 `/api/gw/*` 管理接口与集合接口，页面代码一行不用改。
- **密钥轮询**：按入池顺序与 D1 原子计数器轮换；管理台展示下一把。HTML 入口错误直接切换节点，避免反复请求同一入口。
- **额度清理**：`origins.auto_remove_exhausted`（迁移版本 2，默认 `0`）。管理接口 `PATCH /api/gw_origins/{id}` 接受布尔值 `true` / `false`。只有开启时才对明确的额度错误执行有条件删除，语句中复查上游开关、地址、密钥原值、启用状态。`server/pb_hooks/quota.cjs` 是两套后端共用的判定规则，构建 Worker 时需要保留该文件。正常限流不删，网关日志的 `quotaEvents` 只记录掩码和处理结果。
- **密钥复制**：`POST /api/gw/keys/{id}/copy` 校验管理口令，浏览器跨域请求被拒绝。只返回所选密钥，响应 `private, no-store`。列表与普通 CRUD 响应不含上游密钥明文，导出配置包含明文。
- **首屏**：`GET /api/gw/dashboard` 合并配置和实时状态；`?live=1&chain_id=…` 只取动态信息。`gw_migrations` 标记成功升级的版本，避免每个新实例重复迁移。
- **故障转移**：按链路节点顺序逐跳尝试，`max_attempts` 封顶。
- **智能封禁**：网络错误 / 5xx / 429 / 408 才累计节点失败；400 类请求不罚任何一方；401/403 只罚密钥；封禁时长按倍数递增并封顶。
- **图片路由**：带图请求跳过未标记视觉的节点；`/gw_uploads/` 附件出站前转公网地址或 base64。
- **真流式**：`stream: true` 时直接把上游 SSE 流回传给调用方，不做缓冲。
- **测试台 / 测活 / 导出导入 / 日志**：与本地版行为一致。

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

# 部署；首次请求会自动建表，不需要手动执行 schema
npm run deploy
```

## 部署

```bash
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

## 安全建议

管理接口（`/api/gw/*`、`/api/gw_*`）默认要求口令：首次打开管理台时设置，口令只以 SHA-256 哈希存在 D1。也可以设置 Worker 变量 `ADMIN_TOKEN` 预先指定，它优先级最高，可用来覆盖忘记的口令。

1. **管理口令**：首次访问自行设置，或在 Worker 的变量与密钥里添加 `ADMIN_TOKEN`。网关 `/v1/*` 不受影响。
2. **Cloudflare Access**：给整个域名加访问策略，只允许自己的邮箱登录。可以和口令一起用。

注意：首次访问谁先设置谁就成为管理员；公网正式使用建议直接用 `ADMIN_TOKEN` 指定，避免被别人抢先设置。想让 `/v1/*` 完全公开、只保护管理台时，用口令最省事；需要浏览器层面的登录页时用 Access。

网关自身的访问密钥在「网关设置」里生成（`sk-gw-...`），它只保护 `/v1/*` 调用，不保护管理接口。

## 免费额度参考（以 Cloudflare 官方为准）

- Workers：每天 10 万次请求（免费计划）。
- D1：免费额度足够个人网关使用；每次正常调用会写 1 条日志与若干计数。
- R2：10GB 存储 + 每月免费出网额度。

请求量大时可以：关闭请求日志、缩短日志保留、或把日志表定期清理（管理台已有「清空日志」）。

## 与本地 PocketBase 版的差异

| 项目 | Cloudflare 版 | 本地版 |
|---|---|---|
| 流式 | 真流式逐块转发 | 上游完整返回后按 SSE 输出 |
| 附件 | R2，未配置则不可用 | 本地 `pb_public/gw_uploads` |
| 数据库 | D1 | 本地 SQLite 文件 |
| 管理接口保护 | 管理口令，可叠加 Cloudflare Access | 仅限可信环境，复制仅限本机 |
| 轮询游标 | `counters` 原子自增 | `req_count` 取模 |
