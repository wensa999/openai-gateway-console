# OpenAI 兼容网关管理台

一个**轻量、可移植**的本地 AI 网关：把任意多个 OpenAI 兼容上游（以及每家上游的多把密钥）聚合成一条模型调用链，对本地 agent 暴露统一的 OpenAI 接口。单个 PocketBase 可执行文件 + 一份静态前端即可运行，不需要 MySQL / Redis / Docker。

## 特性

- **任意上游**：只要兼容 OpenAI 协议（`/chat/completions`、`/embeddings`、`/models` 等），填 Base URL 和密钥即可接入。
- **多密钥轮询**：同一上游可配置多把密钥，请求间自动轮换；某把失败立刻换同一上游的下一把，不会把偶发错误抛给调用方。
- **自定义模型链路**：按顺序排列节点，失败自动切换下一个；对外统一暴露为 `auto`（也可为链路设置别名）。
- **故障转移与智能封禁**：
  - 只有网络错误、5xx、429、408 这类**上游故障**才累计节点失败；
  - 400 / 404 / 422 等**请求本身被拒**不罚节点也不罚密钥，直接换下一个节点；
  - 401 / 403 **只记密钥失败**，不封节点；
  - 失败达到阈值后按「基础时长 × 倍数」递增封禁，封顶可配；封禁期间请求直接跳过，不再发起连接；
  - 测活成功自动解封、清零失败计数。
- **图片能力路由**：给节点标记是否支持视觉；带图请求自动跳过不支持图片的节点，且不计失败。
- **流式**：请求里写 `"stream": true` 即按 SSE 返回；另有总开关可整体关闭流式。
- **测试台**：直接发消息、上传图片/文件、逐跳查看每次尝试的状态与耗时。
- **可观测**：实时状态、请求日志、成功率、封禁倒计时；配置可导出 / 导入。
- **零外部依赖**：数据落在本地 SQLite（PocketBase 自带），没有第三方云服务。

## 技术栈

| 层 | 技术 |
|---|---|
| 前端 | React 19 · TypeScript · Vite · Tailwind CSS 3 · shadcn/ui |
| 后端 | PocketBase 0.38（单文件，内嵌 SQLite）· Goja JS 钩子 |
| 运行 | Node.js 18+（仅构建/静态服务）· 现代浏览器 |

## 快速开始（本地）

1. **准备 PocketBase**：从 [pocketbase.io](https://pocketbase.io/docs/) 下载 0.38.x 对应平台的压缩包，解压得到 `pocketbase` 可执行文件。

2. **放入后端逻辑**：把本仓库的 `server/pb_hooks/` 整个目录复制到 `pocketbase` 可执行文件同级目录。

3. **启动后端**：

   ```bash
   ./pocketbase serve --http=127.0.0.1:7000
   ```

   首次打开页面访问接口时会自动建表；不需要手动初始化。

4. **构建并启动前端**：

   ```bash
   pnpm install
   pnpm build
   node server/serve.mjs
   ```

   打开 <http://127.0.0.1:8080>。

5. **生成网关密钥**：进入右侧「网关设置」→ 生成访问密钥（形如 `sk-gw-...`）。发给 agent 的就是它。

## 接入 agent

任何支持 OpenAI 兼容接口的客户端都可以接入，无需 SDK：

```bash
curl http://127.0.0.1:8080/__pb/api/gw/v1/chat/completions \
  -H "Authorization: Bearer sk-gw-你的密钥" \
  -H "Content-Type: application/json" \
  -d '{"model":"auto","messages":[{"role":"user","content":"你好"}]}'
```

- Base URL：`http://127.0.0.1:8080/__pb/api/gw/v1`（或直连后端 `http://127.0.0.1:7000/api/gw/v1`）
- 模型名：`auto`，或你为链路设置的别名
- Python（openai SDK）：

  ```python
  from openai import OpenAI
  client = OpenAI(base_url="http://127.0.0.1:8080/__pb/api/gw/v1", api_key="sk-gw-你的密钥")
  print(client.chat.completions.create(model="auto", messages=[{"role": "user", "content": "你好"}]))
  ```

需要图片输入时，消息内容用 OpenAI 标准的 `image_url` 内容块；本地上传的图片会自动转成 base64 内联后转发，远端上游拉不到本地地址的问题已处理。

## 支持的接口

- `POST /api/gw/v1/chat/completions`
- `POST /api/gw/v1/completions`
- `POST /api/gw/v1/embeddings`
- `GET /api/gw/v1/models`
- 其余 OpenAI 路径（`images` / `audio` / `moderations` / `responses` / `rerank`）透传

管理接口（前端使用）：`/api/gw/state`、`/api/gw/settings`、`/api/gw/keys`、`/api/gw/test`、`/api/gw/origins/{id}/probe`、`/api/gw/nodes/{id}/probe`、`/api/gw/export`、`/api/gw/import`、`/api/gw/upload`、`/api/gw/logs/clear`。

## 目录结构

```
src/                 前端页面与组件
  pages/Home/        主工作台（数据层 + 视图）
  components/home/   六个可折叠面板、弹层、测试台
server/
  pb_hooks/          PocketBase 自定义路由与业务表钩子（网关核心）
  serve.mjs          零依赖静态服务器 + /__pb 代理
```

## 配置与数据安全

- 上游地址、密钥、网关密钥、策略配置全部保存在本地 PocketBase 数据目录的 SQLite 文件中，**不在前端代码里**。
- 本仓库已忽略 `pb_data/`、`node_modules/`、`dist/`、日志与本地环境文件；请勿把数据库文件提交到公开仓库（其中含上游密钥明文）。
- 网关密钥只用于本地/内网，请勿暴露到公网；如需公网访问，建议置于 HTTPS 反向代理之后。

## 说明

- 流式响应为兼容实现：上游完整返回后再按 SSE 格式输出，客户端格式与体验一致，但首字延迟取决于上游。
- 未知模型名会回落到默认链路（`auto`），方便本地 agent 随便填写模型名。
