# OpenAI 兼容网关管理台

一个**轻量、可移植**的 AI 网关：把任意多个 OpenAI 兼容上游（以及每家上游的多把密钥）聚合成一条模型调用链，对 agent 暴露统一的 OpenAI 接口。

支持两种部署方式：

- **纯 Cloudflare（推荐）**：一个 Worker + D1（可选 R2），静态页面与接口同域，全球边缘节点，**支持真正的逐字流式输出**，无需服务器。
- **本地单机**：PocketBase 单文件 + 静态前端，数据落在本地 SQLite，适合内网或个人机器。

## 一键部署到 Cloudflare

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/wensa999/openai-gateway-console)

1. 点上面的按钮，授权 GitHub；Cloudflare 会把仓库复制一份到你的账号。
2. 直接点 **Deploy**。D1 数据库会自动创建并绑定，不需要手动建表。
3. 部署完成后打开分配的域名：首次访问会让你设置一个管理口令（只存哈希），之后每次进入都要输入。也可以在部署页面填 `ADMIN_TOKEN`，或部署后在 Worker 的变量与密钥里补上，效果相同且优先级更高（设置后跳过首次设置）。
4. 进入管理台后，在「网关设置」生成访问密钥、添加上游即可。

默认不创建 R2，测试台的附件上传会提示未配置；需要上传图片/文件时，在根目录 `wrangler.toml` 里取消 R2 三行注释并重新部署即可。管理口令只保护管理台，给 agent 用的网关密钥是另一把（`sk-gw-...`）。

## 管理台与性能

- **墨驿 Relay · 中国风界面**：浅色「宣纸青绿」与深色「夜墨」主题，搭配朱砂印章、远山纹样、宋体标题与楷体标识。登录页、概览、控制面板和弹窗统一配色；字体取自系统，山水由内联 SVG 绘制，不新增外部字体、图片服务或请求。主题沿用 `gw_theme` 偏好，密钥收起 / 展开、复制、测活和路由逻辑不变。
- **山水小卷 · 互动小景**：概览下方新增可收卷的原创中国风小品，桌面默认展卷、窄屏默认收卷。含青绿小屋、木舟、飞鹤、朱梅与廊灯；可切换 **晴山 / 烟雨 / 霁雪**、**掌灯 / 熄灯** 与 **动景 / 静景**，点「换一笺」阅读六首原创短诗，点闲章依次刻「墨驿、清欢、自得、随喜」，还有本机十二时辰提示。偏好只保存在浏览器 `gw_ink_garden_v1`，不调用网关写接口；会遵循系统 `prefers-reduced-motion`，页面不可见或景致离开视口时暂停动画。
- 概览展示接入地址、今日请求数、上游数量、链路和节点健康度；支持浅色 / 深色、上游搜索和移动端分区导航。
- **密钥池收起 / 展开**：上游卡片与「编辑上游 → 当前密钥池」均支持独立收起和展开；超过 5 把默认收起，5 把及以下默认展开。收起后仍显示数量，编辑弹窗的追加入口始终保留；只改变显示，不影响密钥启停或轮询。
- **复制上游密钥**：在「上游与密钥」或「编辑上游 → 当前密钥池」点击对应行的「复制」。Cloudflare 版按管理口令校验，只读取所选的一把，不把明文存入页面状态或浏览器存储。需要 HTTPS 或 localhost 和剪贴板权限。导出文件仍包含全部密钥，请妥善保管。PocketBase 版的复制按钮仅供本机管理台使用。
- 已登录且有链路时，Cloudflare 版用一次 `/api/gw/dashboard` 完成鉴权与首屏读取，日志及弹窗按需加载。可见时每 12 秒刷新一次动态状态，隐藏时暂停，失败保留上次数据。带哈希的 `/assets/*` 静态资源可长期缓存，HTML 重新验证，管理 API 禁止缓存。
- **高延迟网络**：网关用 D1 批处理读取路由、上游和密钥，成功统计在后台写入，不阻塞 SSE。工作台和接口同域，不依赖第三方字体或外部脚本。生产环境建议绑定可稳定访问的自定义域名，不对 `/api/*`、`/__pb/*` 和 `/v1/*` 配置 Cache Everything。中国大陆实际延迟取决于运营商、Cloudflare 入口、D1 和上游位置。
- `Server-Timing` 成功响应头：`dispatch` 是进入网关处理函数至首次发送上游前的毫秒数，`gateway` 是进入处理函数至返回响应前的毫秒数（SSE 不含后续流传输）。不含浏览器到 Cloudflare 的网络耗时。
- Cloudflare 配置导入先校验再以 D1 事务整体替换；失败回滚。旧版本配置若有同名上游，请先区分名称并同步修改节点的 `origin_name`。

## 特性

- **任意上游**：只要兼容 OpenAI 协议（`/chat/completions`、`/embeddings`、`/models` 等），填 Base URL 和密钥即可接入。
- **多密钥轮询**：同一上游可配置多把密钥，请求间自动轮换；某把失败立刻换同一上游的下一把，不会把偶发错误抛给调用方。
- **额度用尽自动移除密钥**：在「上游与密钥 → 编辑」（或「添加上游」）中按上游单独开启并保存，默认关闭。开启后，调用、测试台和测活收到明确的余额不足或额度耗尽错误（例如 `insufficient_quota`）时，**永久删除该上游本次使用的那把密钥**。转发时继续尝试下一把，不因额度耗尽处罚节点；密钥池清空后保留上游与节点，追加密钥即可恢复。普通 429、临时限流、周期性配额、超时、鉴权失败及模型正常输出不触发清理。只有请求实际返回可识别的错误时才处理，不主动轮询余额；仅返回模型列表的上游测活可能无法发现余额耗尽。流式请求在开始转发前检查首个 SSE 数据事件，不重试已经输出内容的流。该开关随配置导出和导入。
- **自定义模型链路**：按顺序排列节点，失败自动切换下一个；对外统一暴露为 `auto`（也可为链路设置别名）。
- **故障转移与智能封禁**：
  - 只有网络错误、5xx、429、408 这类**上游故障**才累计节点失败；
  - 400 / 404 / 422 等**请求本身被拒**不罚节点也不罚密钥，直接换下一个节点；
  - 401 / 403 **只记密钥失败**，不封节点；
  - **例外：403 或 2xx 但响应是 HTML**（Azure Application Gateway / WAF / Nginx 的错误页）算**上游入口层拦截**——这是上游故障，节点进入冷却/封禁、立刻换下一个节点，HTML 永远不会被原样抛给调用方（见下方「不中断保证」）；
  - 未到阈值前先进入短暂冷却（默认 15 秒、可配），冷却期内优先使用其它节点，其它节点都不可用时才兜底尝试；
  - 失败达到阈值后按「基础时长 × 倍数」递增封禁，封顶可配；封禁期间请求直接跳过，不再发起连接；
  - 冷却与封禁都会到点自动恢复调度；测活成功立即解除并清零失败计数。
- **路由轮询（参考 magpie 的路由组）**：`routing_mode` 可选
  - `health_rr`（默认）：健康优先 + 轮询——先按跨请求计数器轮转起点，再按健康分（冷却 > 连续失败 > 上次报错 > 权重）稳定排序，同一健康度的节点被轮流使用，坏节点自动靠后；
  - `round_robin`：纯轮询，只在封禁/冷却上做降级；
  - `weighted`：按节点 `weight` 分配被选中的比例；
  - `fallback`：严格按链路顺序（旧行为）。
- **不中断保证（为什么不会再因为一次抖动断掉整轮对话）**：
  - `request_budget_sec`（默认 100 秒）是单次请求的总预算，所有节点尝试与同节点重试共享它，不会无限拖；
  - `retry_same_node`（默认开）：网络错误 / 5xx / 408 / 429 先在同一节点重试一次（带 150–600ms 抖动退避）再切换；
  - 单节点超时按「节点 timeout 与剩余预算取小」动态计算，不会把大上下文的请求一律按 25 秒砍掉；
  - 流式转发带空闲看门狗 `stream_idle_sec`（默认 90 秒）：多久没收到新分片就中断，半死长连接不会挂到超时；
  - 全部节点都失败时：请求本身被拒（400/405/409/413/415/422）→ 原样透 4xx；上游故障（超时/5xx/429/边缘网关拦截/全在封禁）→ **503（全 429 时 429）+ `x-should-retry: true` + `retry-after`**，agent 侧（如 pi、OpenAI SDK）会按自己的重试策略再试，而不是把这一轮判死；
  - 所有节点都在封禁中时，若最近一个节点 2.5 秒内解封就等它解封兜底试一次，不直接报“没有可用节点”；
  - 错误消息只保留一句人话（HTML 错误页会被抽成 `403 Forbidden | Microsoft-Azure-Application-Gateway/v2`），响应头 `x-gateway-node` / `x-gateway-attempts` 给出命中的节点与尝试次数，方便排查。
- **图片能力路由**：给节点标记是否支持视觉；带图请求自动跳过不支持图片的节点，且不计失败。
- **流式**：请求里写 `"stream": true` 即按 SSE 返回；Cloudflare 版是真正的逐块转发，本地版为兼容式输出。另有总开关可整体关闭流式。
- **测试台**：直接发消息、上传图片/文件、逐跳查看每次尝试的状态与耗时。
- **可观测**：实时状态、请求日志、成功率、冷却与封禁倒计时（每秒刷新）；配置可导出 / 导入。
- **同一份前端两种后端**：Worker 完整兼容原接口（含 `/__pb` 前缀），无需改页面代码。

## 技术栈

| 层 | 技术 |
|---|---|
| 前端 | React 19 · TypeScript · Vite · Tailwind CSS 3 · shadcn/ui |
| 后端（云） | Cloudflare Workers · D1（SQLite）· R2（可选附件） |
| 后端（本地） | PocketBase 0.38（单文件，内嵌 SQLite）· Goja JS 钩子 |
| 运行 | Node.js 18+（构建）· 现代浏览器 |

## 手动部署（可选）

不想用一键按钮时，可以在本地跑同样的流程。前置：Node.js 18+、一个 Cloudflare 账号。

```bash
# 1. 构建前端（在项目根目录）
pnpm install
pnpm build

# 2. 安装并登录 Wrangler（首次）
cd worker
npm install
npx wrangler login

# 3. 创建 D1 数据库，把返回的 database_id 填进 worker/wrangler.toml
npx wrangler d1 create openai-gateway

# 4. 可选：创建 R2 存储桶（用于测试台附件上传）
npx wrangler r2 bucket create openai-gateway-uploads

# 5. 可选：预设管理台口令（留空则在首次访问时设置）
npx wrangler secret put ADMIN_TOKEN

# 6. 部署（首次请求会自动建表，不需要手动初始化）
npm run deploy
```

根目录的 `wrangler.toml` 供一键部署使用；本地开发与手动部署使用 `worker/wrangler.toml`。

部署完成后的域名就是管理台与网关地址：

- 管理台：`https://<你的域名>/`
- 网关 Base URL：`https://<你的域名>/v1`（也兼容 `/__pb/api/gw/v1`）
- 模型名：`auto`，或你给链路设置的别名

> 数据安全：管理接口默认要求口令——首次打开管理台时自行设置，或通过 `ADMIN_TOKEN` 事先指定。首次设置完成后其他人无法再改口令；忘记口令时用 `ADMIN_TOKEN` 覆盖即可。公网使用还可以再加一层 Cloudflare Access。上游密钥保存在 D1 中，别把数据库导出文件传到公开仓库。

详细说明与常见问题见 [`worker/README.md`](worker/README.md)。

## 快速开始（本地 PocketBase）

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
  -H "Authorization: Bearer <你的网关密钥>" \
  -H "Content-Type: application/json" \
  -d '{"model":"auto","messages":[{"role":"user","content":"你好"}]}'
```

- Base URL：`http://127.0.0.1:8080/__pb/api/gw/v1`（或直连后端 `http://127.0.0.1:7000/api/gw/v1`）
- 模型名：`auto`，或你为链路设置的别名
- Python（openai SDK）：

  ```python
  from openai import OpenAI
  client = OpenAI(base_url="http://127.0.0.1:8080/__pb/api/gw/v1", api_key="<你的网关密钥>")
  print(client.chat.completions.create(model="auto", messages=[{"role": "user", "content": "你好"}]))
  ```

需要图片输入时，消息内容用 OpenAI 标准的 `image_url` 内容块；本地上传的图片会自动转成 base64 内联后转发，远端上游拉不到本地地址的问题已处理。

## 支持的接口

- `POST /api/gw/v1/chat/completions`
- `POST /api/gw/v1/completions`
- `POST /api/gw/v1/embeddings`
- `GET /api/gw/v1/models`
- 其余 OpenAI 路径（`images` / `audio` / `moderations` / `responses` / `rerank`）透传

管理接口（前端使用）：`GET /api/gw/dashboard`（Cloudflare）、`POST /api/gw/keys/{id}/copy`、`/api/gw/state`、`/api/gw/settings`、`/api/gw/keys`、`/api/gw/test`、`/api/gw/origins/{id}/probe`、`/api/gw/nodes/{id}/probe`、`/api/gw/export`、`/api/gw/import`、`/api/gw/upload`、`/api/gw/logs/clear`。

## 目录结构

```
src/                 前端页面与组件
  pages/Home/        主工作台（数据层 + 视图）
  components/home/   六个可折叠面板、弹层、测试台
worker/              Cloudflare Workers 后端（推荐部署方式）
  src/index.ts       入口与路由
  src/admin.ts       管理接口（状态 / 配置 / 导出导入 / CRUD）
  src/gateway.ts     选链、密钥轮询、故障转移、封禁、流式转发
  src/schema.ts      D1 表结构与首次请求自动建表
  schema.sql         同一份表结构，供手动初始化参考
wrangler.toml        一键部署配置（Cloudflare Workers Builds 读取）
server/
  pb_hooks/          本地部署用的 PocketBase 路由与业务表钩子
  serve.mjs          本地零依赖静态服务器 + /__pb 代理
```

## 配置与数据安全

- Cloudflare 版的上游和策略保存在 D1，本地版保存在 PocketBase 的 SQLite 数据目录。前端代码不包含真实密钥。
- 本仓库已忽略 `pb_data/`、`node_modules/`、`dist/`、日志与本地环境文件；请勿把数据库文件提交到公开仓库（其中含上游密钥明文）。
- 网关密钥只用于本地/内网，请勿暴露到公网；如需公网访问，建议置于 HTTPS 反向代理之后。

## 说明

- **Cloudflare 版**的流式响应逐块转发；首字延迟还取决于网络、调度、故障转移和上游。
- **本地 PocketBase 版**为兼容实现：上游完整返回后再按 SSE 格式输出，格式与体验一致，但首字延迟取决于上游。
- 未知模型名会回落到默认链路（`auto`），方便 agent 随便填写模型名。
- 附件上传在 Cloudflare 上依赖 R2；未绑定 R2 时上传接口会明确返回“未配置对象存储”，不影响文本调用。
- 两版的错误分类一致：边缘网关的 HTML 403 都按上游故障处理、都不会把 HTML 抛给调用方；路由轮询与预算控制目前只在 Cloudflare 版实现（本地版受 Goja 单线程限制，保持顺序 + 冷却兜底）。

## 回归测试（不依赖真实上游）

`server/mock-upstream.mjs` 是一个假上游，能模拟 Azure App Gateway 的 HTML 403、JSON 403、400、429、500、超时、以及时好时坏的 503，用来验证网关的故障转移与重试策略。

```bash
# 1) 起假上游
node server/mock-upstream.mjs 8798

# 2) 起本地 Worker（独立测试 D1，先在项目根目录执行 pnpm build）
npx wrangler@4 dev -c wrangler.toml --local --persist-to .wrangler/test --port 8787 --ip 127.0.0.1

# 3) 覆盖本地测试库，写入测试数据（10 个假上游 + 9 条链路 + 网关密钥 sk-gw-test-key）
node seed-local.mjs

# 4) 跑用例（403 边缘错误不中断、连续 10 次成功、流式、400 透传、全坏 503 + x-should-retry、
#    429、超时切换、密钥轮询、中文上游、管理鉴权、复制权限、导入失败回滚等）
node test-gateway.mjs

# 5) 验证额度清理：关闭保留、耗尽删除、自动切换、并发保护、测活与 SSE
node test-quota.mjs
```

`wrangler.prod.toml` 是线上配置（worker 名与 D1 id）；默认的 `wrangler.toml` / `worker/wrangler.toml` 保留给一键部署用。
