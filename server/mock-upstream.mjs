// 本地回归用的假上游：模拟 Azure App Gateway 的 HTML 403、5xx、超时、429 和正常的 JSON / SSE
// 用法：node server/mock-upstream.mjs [port]
import http from "node:http"

const port = Number(process.argv[2] || 8798)
const hits = {}

const AZURE_403 = `<!doctype html>
<html>
<head><title>403 Forbidden</title></head>
<body>
<center><h1>403 Forbidden</h1></center>
<hr><center>Microsoft-Azure-Application-Gateway/v2</center>
</body>
</html>`

function jsonOf(content, model = "mock-model") {
  return JSON.stringify({
    id: "chatcmpl-mock",
    object: "chat.completion",
    created: 1700000000,
    model,
    choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }],
    usage: { prompt_tokens: 3, completion_tokens: 3, total_tokens: 6 },
  })
}

const server = http.createServer((req, res) => {
  const path = (req.url || "").split("?")[0]
  let body = ""
  req.setEncoding("utf8")
  req.on("data", (c) => (body += c))
  req.on("end", () => {
    const name = path.split("/")[1] || "root"
    hits[name] = (hits[name] || 0) + 1
    if (path === "/good/v1/models") {
      res.writeHead(200, { "content-type": "application/json" })
      res.end(JSON.stringify({ data: [{ id: "m-good" }, { id: "probe-invalid" }, { id: "probe-delay" }] }))
      return
    }
    let wantStream = false
    try {
      const input = JSON.parse(body)
      wantStream = input.stream === true
      if (name === "good" && input.model?.startsWith("probe-")) {
        const route = path === "/good/v1/chat/completions" && req.method === "POST"
        const valid = route && input.stream === false && input.max_tokens === 16 && input.messages?.length === 1
        if (!valid || !["Bearer ka", "Bearer kb"].includes(req.headers.authorization)) {
          res.writeHead(400).end("unexpected probe request")
          return
        }
        hits[input.model] = (hits[input.model] || 0) + 1
        if (req.headers.authorization === "Bearer kb") hits.probeB = (hits.probeB || 0) + 1
        res.setHeader("content-type", "application/json")
        if (input.model === "probe-invalid") return res.end(JSON.stringify({ error: { message: "private mock error" } }))
        if (input.model === "probe-empty") return res.end(jsonOf(""))
        if (input.model === "probe-oversize") return res.end(jsonOf("x".repeat(66000)))
        if (input.model === "probe-delay") {
          const timer = setTimeout(() => res.end(jsonOf("OK")), 3500)
          res.on("close", () => clearTimeout(timer))
          return
        }
        if (input.model === "probe-limit") return res.writeHead(429).end("private mock error")
        return res.end(jsonOf("OK", input.model))
      }
      if (name === "good" && input.model === "m-keys") {
        if (req.headers.authorization === "Bearer ka") hits.keyA = (hits.keyA || 0) + 1
        if (req.headers.authorization === "Bearer kb") hits.keyB = (hits.keyB || 0) + 1
      }
    } catch {
      /* ignore */
    }

    if (path === "/") {
      res.writeHead(200, { "content-type": "application/json" })
      res.end(JSON.stringify(hits))
      return
    }

    if (name === "binary") {
      res.writeHead(201, { "content-type": "audio/mpeg", "x-request-id": "mock-binary", "x-ratelimit-remaining-requests": "99" })
      res.end(Buffer.from([0, 255, 254, 128, 1, 2, 13, 10]))
      return
    }
    if (name === "echo") {
      if (req.headers["content-encoding"]) res.setHeader("x-request-id", "unexpected-encoding")
      if (path.endsWith("/moderations")) res.setHeader("cache-control", "no-transform")
      res.writeHead(200, { "content-type": "application/json" })
      res.end(body)
      return
    }
    if (name === "streamslow" || name === "streamidle" || name === "streamactive") {
      res.writeHead(200, { "content-type": "text/event-stream", "x-request-id": "mock-stream" })
      res.write(': heartbeat\r\n\r\ndata: {"choices":[{"delta":{"content":"first"}}]}\r\n\r\n')
      const heartbeat = name === "streamactive" ? setInterval(() => res.write(': ping\r\n\r\n'), 50) : null
      const timer = setTimeout(() => res.end('data: {"choices":[{"delta":{"content":"last"}}]}\r\n\r\ndata: [DONE]\r\n\r\n'), name === "streamslow" ? 1200 : 15000)
      res.on('close', () => {
        clearInterval(heartbeat)
        clearTimeout(timer)
        const event = name + (res.writableEnded ? '-ended' : '-cancelled')
        hits[event] = (hits[event] || 0) + 1
      })
      return
    }
    if (name === "retryafter") {
      res.writeHead(429, { "content-type": "application/json", "retry-after": "20" })
      res.end('{"error":{"message":"rate limit","type":"rate_limit_error"}}')
      return
    }
    if (name === "quota") {
      const fixture = req.headers.authorization
      if (fixture === "Bearer fake-quota-stream") {
        res.writeHead(200, { "content-type": "text/event-stream" })
        res.write(': heartbeat\r\n\r\ndata: {"error":{"code":"insuff')
        setTimeout(() => res.end('icient_quota"}}\r\n\r\ndata: [DONE]\r\n\r\n'), 15)
        return
      }
      if (fixture === "Bearer fake-quota-slow" || fixture === "Bearer fake-quota-empty") {
        res.writeHead(429, { "content-type": "application/json" })
        const answer = () => res.end(JSON.stringify({ error: { code: "insufficient_quota", message: "You exceeded your current quota" } }))
        if (fixture === "Bearer fake-quota-slow") setTimeout(answer, 650)
        else answer()
        return
      }
      if (fixture === "Bearer fake-quota-zh") {
        res.writeHead(403, { "content-type": "application/json" })
        res.end(JSON.stringify({ error: { message: "用户额度不足，请充值" } }))
        return
      }
      if (fixture === "Bearer fake-quota-rate") {
        res.writeHead(429, { "content-type": "application/json" })
        res.end(JSON.stringify({ error: { code: "rate_limit_exceeded", message: "Too many requests" } }))
        return
      }
      if (fixture === "Bearer fake-quota-message") {
        res.writeHead(200, { "content-type": "application/json" })
        res.end(jsonOf("额度用尽，insufficient_quota"))
        return
      }
    }
    if (name === "edge403" || name === "edge200") {
      res.writeHead(name === "edge200" ? 200 : 403, { "content-type": "text/html" })
      res.end(AZURE_403)
      return
    }
    if (name === "badkey403") {
      res.writeHead(403, { "content-type": "application/json" })
      res.end(JSON.stringify({ error: { message: "invalid api key", type: "invalid_request_error" } }))
      return
    }
    if (name === "req400") {
      res.writeHead(400, { "content-type": "application/json" })
      res.end(JSON.stringify({ error: { message: "invalid parameter: messages", type: "invalid_request_error" } }))
      return
    }
    if (name === "err500") {
      res.writeHead(500, { "content-type": "application/json" })
      res.end(JSON.stringify({ error: { message: "internal error", type: "server_error" } }))
      return
    }
    if (name === "limit429") {
      res.writeHead(429, { "content-type": "application/json", "retry-after": "1" })
      res.end(JSON.stringify({ error: { message: "rate limit exceeded", type: "rate_limit_error" } }))
      return
    }
    if (name === "slow") {
      // 拖到网关超时之后再回，用来触发节点超时
      const timer = setTimeout(() => {
        res.writeHead(200, { "content-type": "application/json" })
        res.end(jsonOf("too late", "slow-model"))
      }, 8000)
      res.on('close', () => clearTimeout(timer))
      return
    }
    if (name === "flaky") {
      // 第一次 503，第二次成功（验证同节点重试）
      if (hits[name] % 2 === 1) {
        res.writeHead(503, { "content-type": "application/json" })
        res.end(JSON.stringify({ error: { message: "temporarily unavailable", type: "server_error" } }))
        return
      }
    }

    const okModel = "mock-ok"
    if (wantStream) {
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" })
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: "hello " }, index: 0 }] })}\n\n`)
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: "stream" }, index: 0 }] })}\n\n`)
      res.write("data: [DONE]\n\n")
      res.end()
      return
    }
    res.writeHead(200, { "content-type": "application/json" })
    res.end(jsonOf("ok from " + name, okModel))
  })
})

server.listen(port, "127.0.0.1", () => {
  console.log("mock upstream on http://127.0.0.1:" + port)
})
