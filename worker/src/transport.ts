import { json } from "./util"

// Only opt-in gzip has a new limit. Bound both sides even for chunked transfers;
// Content-Length, if present, refers to the compressed representation only.
const GZIP_LIMIT = 4 * 1024 * 1024

function invalid(status: number, message: string): Response {
  const headers: Record<string, string> = status === 415 ? { "accept-encoding": "gzip, identity" } : {}
  return json({ error: { message, type: "invalid_request_error" }, message }, status, headers)
}

export async function readGatewayJson(request: Request): Promise<Record<string, unknown> | Response> {
  const encoding = request.headers.get("content-encoding")?.trim().toLowerCase()
  let input: unknown
  if (!encoding || encoding === "identity") {
    input = await request.json().catch(() => null)
  } else if (encoding === "gzip" && request.body) {
    const tooBig = () => invalid(413, "gzip 请求的压缩前后大小均须在 4 MiB 以内")
    if (Number(request.headers.get("content-length")) > GZIP_LIMIT) return tooBig()
    let exceeded = false
    function limit() {
      let bytes = 0
      return new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          bytes += chunk.byteLength
          if (bytes > GZIP_LIMIT) {
            exceeded = true
            controller.error(new RangeError("gzip size limit"))
          } else controller.enqueue(chunk)
        },
      })
    }
    try {
      const decoded = request.body.pipeThrough(limit()).pipeThrough(new DecompressionStream("gzip")).pipeThrough(limit())
      input = await new Response(decoded).json()
    } catch {
      if (exceeded) return tooBig()
      return invalid(400, "无效的 gzip 或 JSON 请求体")
    }
  } else if (encoding !== "gzip") {
    return invalid(415, "请求体仅支持 gzip 或未压缩的 JSON")
  }
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return invalid(400, "请求体必须是有效的 JSON 对象")
  }
  return input as Record<string, unknown>
}
