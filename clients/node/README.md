# Node.js 传输适配器

用于长期运行的 Node.js 服务（22.19+，实测 Node 24.14 与 OpenAI SDK 6.49）。不更改系统 DNS、代理、全局 fetch 或 SDK 配置。只连接传入的 HTTPS 网关；HTTP 仅用于本机测试。

在网关仓库根目录执行：

```bash
npm --prefix clients/node ci
npm --prefix clients/node test
node clients/node/bench.mjs https://your-domain.example/v1 5
```

最后一条命令不需要密钥，只对公开的 /v1/models 和 OPTIONS 做对照。分别列出一次预热、每次新建连接、复用连接的首响应头中位数及样本数。冷连接可能使用系统缓存；不计入模型推理时间。

## 已有 OpenAI Node SDK 程序

将此目录放到项目中并安装它的依赖；按实际路径调整 import。应用启动时只初始化一次，所有对话复用同一个实例。设好 OPENAI_BASE_URL（以 /v1 或 /api/gw/v1 结尾）、OPENAI_API_KEY 和 OPENAI_MODEL。该示例实际调用模型，测速无需执行此段。

```js
import OpenAI from 'openai'
import { createGatewayTransport } from './clients/node/index.mjs'

const baseURL = process.env.OPENAI_BASE_URL
const transport = createGatewayTransport(baseURL)
// 提前发无密钥的 OPTIONS；不要在每次请求前等待它。
const ready = transport.warmup().catch(() => ({ gzip: false }))
const client = new OpenAI({ baseURL, apiKey: process.env.OPENAI_API_KEY,
  fetch: transport.fetch, maxRetries: 0 })

export async function chat(messages, onText, signal) {
  const stream = await client.chat.completions.create({
    model: process.env.OPENAI_MODEL, messages, stream: true,
  }, { signal })
  for await (const part of stream) onText(part.choices[0]?.delta?.content || '')
}

// 可在服务就绪检查中查看 (await ready).gzip。仅在整个应用退出时执行：
export const shutdown = () => transport.close()
```

- HTTP/2 复用同一连接，支持并发和取消，空闲保留约 90 秒；服务端可提前关闭。协议协商不支持 HTTP/2 时回落到 HTTP/1.1。`close()` 等待请求结束，`destroy()` 立即断开。
- 系统解析返回多地址时，首个 TLS 握手超过 700ms 或失败才尝试第二个；只把一个已校验证书的连接交给 HTTP 层，不同时向两条线路提交对话。双栈解析可传 `{ preferIPv4: true }`，优先使用 IPv4 仍保留备用 IPv4。使用每次建连时的 DNS 结果，不固定 IP。设 `{ fallbackDelay: 0 }` 关闭额外握手。该适配器直连网关，不代替需要特定代理的应用配置。
- 未预热、旧版网关或预热失败时直接发送原始请求。OPTIONS 确认支持后，仅对 16 KiB 至 4 MiB 的 JSON 字符串或 Buffer POST 做低级别 gzip，至少省 10% 才启用。更大请求走原始通道；已有编码、摘要或签名的请求不二次压缩。可用 `{ gzip: false }` 关闭。回滚旧 Worker 或变更上游网关时重新预热或重建实例。
- 仅适合作为 SDK 的 URL + RequestInit 传输层，不替代系统 fetch。不会对业务错误自动改用明文重放。SSE 直接消费，不合并、缓存或压缩事件。非流式 JSON 下载是否压缩由边缘根据客户端能力和上游 no-transform 协商。

受控长对话对照见 [测试说明](../../tests/README.md)。

## 不修改应用代码：本机中转

适用于支持自定义 HTTP Base URL 的本机原生客户端。固定目标为 `https://llm.ws6.us.ci/v1`，只监听 `127.0.0.1:18931`。不修改系统代理、DNS 或 WARP，不记录密钥或对话。不要将公网反向代理指向此端口。

**Windows x64 便携包**：完整解压 `llm-fast.zip`，双击 `start.cmd`，内含 Node.js 及运行依赖，无需运行 npm。使用时需联网。保持窗口打开，看到 `Ready` 后把客户端 Base URL 设置为 `http://127.0.0.1:18931/v1`。原有 API Key 和模型名不变，不要再次追加 `/v1`。按 Ctrl+C 停止，恢复直连时把 Base URL 换回公网地址。

**从源码运行**（需要 Node.js 22.19+；在仓库根目录启动 PowerShell）：

```powershell
cd .\clients\node
npm ci --omit=dev
.\start.cmd
```

也可以运行 `npm start`。双击 `speedtest.cmd` 或执行下面的命令，使用临时端口比较每次新建中转和同一中转复用的响应头时间；两个模式均经过本机中转，计时不含创建本地监听的时间。只访问无凭据 OPTIONS 和公开模型列表，不调用推理。表中的连接数只统计上游；预热后若有重连，Reuse 组也会包含重新建连的时间。

```powershell
node bench.mjs https://llm.ws6.us.ci/v1 5 --relay --text
```

- 中转优先 IPv4，握手慢于 400 ms 时尝试备用地址，最多三个候选。只向胜出的已验证连接提交一次请求，网关错误原样转发。中转生成的传输错误带 `x-should-retry: false`；桌面软件或 SDK 自己的重试策略需要单独设置。
- 支持 GET models、列入允许清单的 JSON POST、SSE 和二进制响应。只转发必要头和 `chain_id`；不支持跨站浏览器调用、管理接口或 multipart 上传。对每个请求限制 4 MiB 缓冲，合计最多 16 MiB，未知长度、超过预算或更大请求直接按流转发，不重新压缩。实际输入上限由网关决定。
- 从源码在 Windows x64 构建便携包：`.\pack-windows.ps1 -OutFile C:\Temp\llm-fast.zip`。脚本校验已安装 Node.js 的签名，按 lockfile 安装干净依赖；本机 npm 缓存完整时可加 `-Offline`。包内保留 Node 和 Undici 许可。测试使用源码目录里的 `npm test`，不会访问真实推理服务。
