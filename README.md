# OpenAI 兼容网关管理台

一个**轻量、可移植**的 AI 网关：把任意多个 OpenAI 兼容上游（以及每家上游的多把密钥）聚合成一条模型调用链，对 agent 暴露统一的 OpenAI 接口。

支持两种部署方式：

- **纯 Cloudflare（推荐）**：一个 Worker + D1（可选 R2），静态页面与接口同域，全球边缘节点，**支持 SSE 逐块转发**，无需服务器。
- **本地单机**：PocketBase 单文件 + 静态前端，数据落在本地 SQLite，适合内网或个人机器。

## 一键部署到 Cloudflare

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/wensa999/openai-gateway-console)

1. 点上面的按钮，授权 GitHub；Cloudflare 会把仓库复制一份到你的账号。
2. 直接点 **Deploy**。D1 数据库会自动创建并绑定，不需要手动建表。
3. 部署完成后打开分配的域名：首次访问会让你设置一个管理口令（D1 只存哈希）。浏览器会记住已登录的口令，使用共享设备时离开前请点「锁定管理台」。也可以在部署页面填 `ADMIN_TOKEN`，或部署后在 Worker 的变量与密钥里补上，效果相同且优先级更高（设置后跳过首次设置）。
4. 在「网关设置」生成访问密钥，在「上游服务」添加上游和密钥，然后在「调用链路」为默认链路 `auto` 添加模型节点。用「请求测试」检查结果。

默认不创建 R2，测试台的附件上传会提示未配置；需要上传图片/文件时，在根目录 `wrangler.toml` 里取消 R2 三行注释并重新部署即可。管理口令只保护管理台，给 agent 用的网关密钥是另一把（`sk-gw-...`）。

## 管理台与性能

- **上游 → 模型 → 测活**：拉取列表或手动添加模型，单独点击「测活」或勾选后点击「测活所选」（最多 20 个）。确认后逐个向该上游的 `/chat/completions` 发送一条短对话，**可能产生上游费用**。默认使用提供本次列表的那把启用密钥；没有列表时用首把启用密钥。显示可用性、HTTP 状态和耗时。仅验证对话接口，不代表图片、嵌入或 Responses 接口不可用。停止或关闭会取消排队，已发出的请求仍可能计费。不走故障转移，不自动重试，不改变链路、密钥或轮询计数。
- **调用链路 → 删除链路**：选择链路并核对名称、别名、节点数量和切换目标。确认后永久删除该链路和关联节点，保留上游、密钥、历史日志及其他链路的别名。若节点数量已经变化则需重新确认；至少保留一条链路。

- **墨驿 Relay**：宣纸青绿与夜墨两套主题沿用 `gw_theme`。全站只有一幅固定的「晨岚入江」设色底景：宣纸底上以青绿水色叠出远近群山、湖面与岸坡，山体明暗沿山势连续渐褪，朱日为哑光；松竹、小塔、轻舟与梅枝只点缀两岸及右上，不进入正文。登录页与控制台共用，全部由闭合色面、渐变和遮挡塑形，不使用描边、滤镜、动画、外部图片或外部字体。卡片、侧栏和页脚只承载功能信息，不重复背景景物。
- **侧边栏**：桌面端可用底部按钮或 Enter 收起为 78px 图标轨，展开与收起带短时回弹并记住偏好（`gw_sidebar_collapsed`）；初次加载、刷新、断点切换和减少动效模式不播放回弹。折叠后六个分区仍可用键盘方向键、Home/End 切换，状态提示与折叠按钮保持可见；手机端忽略折叠偏好，改为顶部标签。
- **六个分区**：总览、上游服务、调用链路、实时状态、请求测试、网关设置。桌面使用侧边栏，手机使用顶部标签，支持地址栏锚点、浏览器前进/后退、方向键及 Home/End。总览的四张指标卡可直接打开日志、上游、链路或实时状态。
- **按需显示**：仅挂载当前分区。宽屏有多家上游时排成两列，实时状态随可用空间分栏。搜索词、密钥池展开状态和测试输入在本页内保留；离开设置会销毁未保存的密钥草稿。
- **独立开关**：暂停上游不会改写密钥或节点的开关；恢复后沿用原配置。页面区分「上游已停用」「无可用密钥」与正常轮询，只有可用的密钥池才显示下一把或首选密钥。
- **密钥池收起 / 展开**：上游卡片与「编辑上游 → 当前密钥池」均支持独立收起和展开；超过 5 把默认收起，5 把及以下默认展开。收起后仍显示数量，编辑弹窗的追加入口始终保留；只改变显示，不影响密钥启停或轮询。
- **复制上游密钥**：在「上游与密钥」或「编辑上游 → 当前密钥池」点击对应行的「复制」。Cloudflare 版按管理口令校验，只读取所选的一把，不把明文存入页面状态或浏览器存储。需要 HTTPS 或 localhost 和剪贴板权限。导出文件仍包含全部密钥，请妥善保管。PocketBase 版的复制按钮仅供本机管理台使用。
- **首屏**：Cloudflare 版使用一次 `/api/gw/dashboard` 鉴权并取数。已登录时，根入口把同源请求与 JS/CSS 下载并行，应用仅接管路径和口令匹配的请求。其他分区及弹窗按需加载。切换分区时忽略晚到的旧结果；分区下载失败时仍可导航或重新加载页面。可见且联网时每 12 秒刷新动态状态，失败保留上次数据。带哈希的 `/assets/*` 长缓存，HTML 重新验证，管理 API 禁止缓存。
- **高延迟网络**：网关用 D1 批处理读取路由、上游和密钥，成功统计在后台写入，不阻塞 SSE。工作台和接口同域，不依赖第三方字体或外部脚本。生产环境建议绑定可稳定访问的自定义域名，不对 `/api/*`、`/__pb/*` 和 `/v1/*` 配置 Cache Everything。中国大陆实际延迟取决于运营商、Cloudflare 入口、D1 和上游位置。
- `Server-Timing` 成功响应头：`dispatch` 是进入网关处理函数至首次发送上游前的毫秒数，`gateway` 是进入处理函数至返回响应前的毫秒数（SSE 不含后续流传输）。不含浏览器到 Cloudflare 的网络耗时。
- Cloudflare 配置导入先校验再以 D1 事务整体替换；失败回滚。旧版本配置若有同名上游，请先区分名称并同步修改节点的 `origin_name`。

## 特性

- **任意上游**：只要兼容 OpenAI 协议（`/chat/completions`、`/embeddings`、`/models` 等），填 Base URL 和密钥即可接入。
- **多密钥轮询**：Cloudflare 版用 D1 原子计数器选择起始密钥，未尝试的备选上游不提前轮换。401、结构化的 JSON 403、429 或确认额度耗尽可尝试下一把；入口拦截、网络故障、超时和 5xx 不会逐把重试同一入口。
- **额度用尽自动移除密钥**：在「上游与密钥 → 编辑」（或「添加上游」）中按上游单独开启并保存，默认关闭。开启后，调用、测试台及上游/节点测活（不含上述模型对话测活）收到明确的余额不足或额度耗尽错误（例如 `insufficient_quota`）时，**永久删除该上游本次使用的那把密钥**。转发时继续尝试下一把，不因额度耗尽处罚节点；密钥池清空后保留上游与节点，追加密钥即可恢复。普通 429、临时限流、周期性配额、超时、鉴权失败及模型正常输出不触发清理。只有请求实际返回可识别的错误时才处理，不主动轮询余额；仅返回模型列表的上游测活可能无法发现余额耗尽。流式请求在开始转发前检查首个 SSE 数据事件，不重试已经输出内容的流。该开关随配置导出和导入。
- **选链与模型**：默认使用别名 `auto` 所在的启用链路，否则取第一条启用链路。未填写别名时，首条为 `auto`，其余为 `chain-N`。Cloudflare 版优先处理指定的 `chain_id`，否则先匹配链路别名，再匹配具体模型。指定的模型可用且未冷却时优先尝试，调度策略决定备选顺序。
- **故障转移与智能封禁**：
  - 网络错误、超时、5xx、429、408 及入口层拦截属于上游故障；该节点尝试未成功时累计节点失败；
  - 400 / 404 / 422 等请求错误不罚节点或密钥；401 / 有明确 JSON 错误的 403 只记密钥失败；
  - 非 JSON 的 403 或伪装成 2xx 的 HTML 错误页按入口拦截处理，不把页面原样返回客户端；
  - 未到阈值前先进入短暂冷却（默认 15 秒、可配），冷却期内优先使用其它节点，其它节点都不可用时才兜底尝试；
  - 失败达到阈值后按「基础时长 × 倍数」递增封禁，封顶可配；封禁期间请求直接跳过，不再发起连接；
  - 冷却与封禁都会到点自动恢复调度；测活成功立即解除并清零失败计数。
- **Cloudflare `/v1` 路由**：先过滤停用、封禁、缺钥及不符合图片能力的节点。冷却节点按恢复时间排到最后；全部候选都封禁且预算足够时，可等待最近 2.5 秒内解封的节点。`routing_mode` 有四种选择：
  - `health_rr`（默认）：按连续失败、上次错误和权重计算健康优先级，再在同分组内轮询。权重只微调优先级，不代表流量比例；
  - `round_robin`：在正常节点间轮询；
  - `weighted`：按权重分配首选机会。例如三个正常节点权重为 3:2:1，一个完整周期分别首选 3、2、1 次；
  - `fallback`：优先按链路顺序尝试。
- **Cloudflare `/v1` 的超时与重试**：
  - `max_attempts` 限制实际尝试的节点数（1–16），空密钥池不占名额。所有尝试共享 `request_budget_sec`（默认 100 秒）。单次等待上限取上游 `timeout_sec`、全局 `node_timeout_sec` 与剩余预算的最小值；
  - 开启故障转移且还有正常备选时，优先切换节点，不重复等待同一次超时。`retry_same_node` 默认开启，仅在无可用备选、剩余预算超过 3 秒、`Retry-After` 不超过 2 秒时，允许网络故障、5xx 等在同一把密钥上再试一次。超时、408 和入口拦截不原地重试；429 仅单密钥时允许原地重试；
  - 无上游故障时，特定请求错误保留 400/405/409/413/415/422 状态码；上游故障返回 503，全部尝试均为 429 时返回 429，并提供 `x-should-retry: true` 和 `Retry-After`。成功响应的 `x-gateway-node` 表示命中节点，`x-gateway-attempts` 是实际请求次数，包含换密钥和重试。
- **图片能力路由**：给节点标记是否支持视觉；带图请求自动跳过不支持图片的节点，且不计失败。
- **流式与二进制**：总开关允许且上游实际返回 SSE 时，Cloudflare `/v1` 逐块转发。流开始后使用 `stream_idle_sec`（默认 90 秒）限制等待下一块的时间，客户端取消会向上游传播。支持音频等二进制响应，保留成功状态码、请求标识与限流响应头。
- **请求测试**：显示本次链路、逐跳状态、耗时和最终内容。测试台等上游完成后展示 SSE 汇总或非流式结果；耗时不是首字延迟。总开关关闭时只发送非流式请求。
- **实时状态**：可查看日志、成功率和冷却/封禁倒计时，支持导入、导出配置。旧后端不支持 dashboard 时回退到 `/api/gw/state`，隐藏高级调度控件。

## 技术栈

| 层 | 技术 |
|---|---|
| 前端 | React 19 · TypeScript · Vite · Tailwind CSS 3 · shadcn/ui |
| 后端（云） | Cloudflare Workers · D1（SQLite）· R2（可选附件） |
| 后端（本地） | PocketBase 0.38（单文件，内嵌 SQLite）· Goja JS 钩子 |
| 运行 | 推荐 Node.js 22.19+ 或 24 LTS · 现代浏览器 |

## 手动部署（可选）

不想用一键按钮时，可以在本地跑同样的流程。前置：Node.js 22.19+ 或 24 LTS、pnpm、一个 Cloudflare 账号。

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

# 4. 可选：创建 R2 存储桶；不用附件时删除 worker/wrangler.toml 中的 [[r2_buckets]] 绑定
npx wrangler r2 bucket create openai-gateway-uploads

# 5. 可选：预设管理台口令（留空则在首次访问时设置）
npx wrangler secret put ADMIN_TOKEN

# 6. 预检，再部署（首次请求自动建表）
npx wrangler deploy --dry-run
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

5. **生成网关密钥**：进入「网关设置」→ 生成访问密钥（形如 `sk-gw-...`）。发给 agent 的就是它。

## 接入 agent

可选用 [HTTP/2 连接复用与长对话压缩](clients/node/README.md)：Node.js 应用可接入适配器，Windows 桌面客户端可用本机中转，只改 Base URL，保留原 API Key 和模型名。原有公网地址仍可直接使用。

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

Cloudflare 推荐使用 `/v1`，兼容 `/api/gw/v1` 和 `/__pb/api/gw/v1`。以下为相对 Base URL 的路径：

- `POST /chat/completions`、`POST /completions`、`POST /embeddings`
- `GET /models`
- `images` / `audio` / `moderations` / `responses` / `rerank` 下的 JSON POST 请求；并非通用 multipart 代理。

管理接口（前端使用）：`GET /api/gw/dashboard`（Cloudflare）、`POST /api/gw/keys/{id}/copy`、`/api/gw/state`、`/api/gw/settings`、`/api/gw/keys`、`/api/gw/test`、`/api/gw/origins/{id}/probe`、`/api/gw/nodes/{id}/probe`、`/api/gw/export`、`/api/gw/import`、`/api/gw/upload`、`/api/gw/logs/clear`。

## 目录结构

```
src/                 前端页面与组件
  pages/Home/        主工作台（数据层 + 视图）
  components/home/   侧边栏、六个分区、卡片纹样与弹窗
tests/               Edge 交互验收、首屏对照和本地测试说明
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
- Cloudflare 版请先生成网关访问密钥，再通过 HTTPS 向客户端提供服务。网关密钥用于授权 POST 调用；未配置时调用无需密钥。`GET /v1/models` 默认公开。PocketBase 管理台仅建议在本机或可信内网使用。

## 说明

- **Cloudflare 版**的流式响应逐块转发；首字延迟还取决于网络、调度、故障转移和上游。
- **本地 PocketBase 版**为兼容实现：上游完整返回后再按 SSE 格式输出，首字需要等待整段响应。
- 未知模型名会回落到默认链路（`auto`），方便 agent 随便填写模型名。
- 附件上传在 Cloudflare 上依赖 R2；未绑定 R2 时上传接口会明确返回“未配置对象存储”，不影响文本调用。
- 两版都将 HTML 403 按入口故障处理，不向调用方返回原始 HTML。高级路由与总预算控制仅在 Cloudflare 版实现，PocketBase 按顺序尝试，冷却节点最后兜底。

## 回归测试与性能对照

[本地复现步骤和完整数据](tests/README.md)涵盖 `pnpm test:gateway`、Edge 交互验收、`bench-gateway.mjs` 和首屏对照。脚本会修改模拟配置，必须指定本机 `GW_BASE` 或双端 `BENCH_BASES`，每个 Worker 使用独立的 `--local --persist-to` 测试目录。

与 `741d6fe` 对比，同机模拟 180ms 网络延迟、禁用缓存时，概览可用中位数从 746.5ms 降至 499.7ms。模拟上游在 2 秒超时后切换备选，中位数从 4224.5ms 降至 2044.6ms。正常三节点轮询中位数下降，但 P95 从 34.1ms 增至 35.2ms。这些是本地模拟结果，不代表公网或真实模型的延迟。
