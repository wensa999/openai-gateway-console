// 零依赖静态服务器 + /__pb 反向代理。
// 用法：pnpm build 之后运行 `node server/serve.mjs`，默认 http://127.0.0.1:8080
// 环境变量：PORT（默认 8080）、PB_URL（默认 http://127.0.0.1:7000）
import http from "node:http"
import fs from "node:fs"
import path from "node:path"

const ROOT = path.resolve(process.cwd(), "dist")
const PB_URL = process.env.PB_URL || "http://127.0.0.1:7000"
const PORT = Number(process.env.PORT || 8080)
const PB = new URL(PB_URL)

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
}

function proxy(req, res) {
  const pathname = req.url.replace(/^\/__pb/, "") || "/"
  const upstream = http.request(
    {
      hostname: PB.hostname,
      port: PB.port || 80,
      path: pathname,
      method: req.method,
      headers: { ...req.headers, host: PB.host },
    },
    (up) => {
      res.writeHead(up.statusCode || 502, up.headers)
      up.pipe(res)
    },
  )
  upstream.on("error", (err) => {
    res.writeHead(502, { "content-type": "application/json; charset=utf-8" })
    res.end(JSON.stringify({ error: "proxy_failed", message: String(err.message || err) }))
  })
  req.pipe(upstream)
}

function serveStatic(req, res) {
  const urlPath = decodeURIComponent((req.url || "/").split("?")[0])
  const rel = urlPath === "/" ? "index.html" : urlPath.replace(/^\/+/, "")
  const file = path.resolve(ROOT, rel)
  if (!file.startsWith(ROOT + path.sep) && file !== path.join(ROOT, "index.html")) {
    res.writeHead(403)
    return res.end("Forbidden")
  }
  fs.stat(file, (err, stat) => {
    if (err || !stat.isFile()) {
      // 前端是单页应用，未知路径回落 index.html
      fs.stat(path.join(ROOT, "index.html"), (e2, s2) => {
        if (e2 || !s2.isFile()) {
          res.writeHead(404)
          return res.end("Not found. 先运行 pnpm build 生成 dist。")
        }
        res.writeHead(200, { "content-type": MIME[".html"] })
        fs.createReadStream(path.join(ROOT, "index.html")).pipe(res)
      })
      return
    }
    res.writeHead(200, { "content-type": MIME[path.extname(file)] || "application/octet-stream" })
    fs.createReadStream(file).pipe(res)
  })
}

http
  .createServer((req, res) => {
    if ((req.url || "").startsWith("/__pb")) return proxy(req, res)
    return serveStatic(req, res)
  })
  .listen(PORT, () => {
    console.log(`gateway console  →  http://127.0.0.1:${PORT}`)
    console.log(`pocketbase proxy →  ${PB_URL}  (/__pb)`)
  })
