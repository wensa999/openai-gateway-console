// Worker 和 PocketBase 共用同一份请求与判定；不回传上游正文（可能含密钥）。
function modelName(value) {
  if (typeof value !== "string" || value.length > 200 || /[\x00-\x1f\x7f]/.test(value)) return ""
  return value.trim()
}

function probeBody(model) {
  var body = { model: model, messages: [{ role: "user", content: "Reply only OK" }], stream: false }
  if (/(^|\/)(o[134]|gpt-5)([-.]|$)/i.test(model)) body.max_completion_tokens = 32
  else body.max_tokens = 16
  return JSON.stringify(body)
}

function probeError(status, raw) {
  if (status === 401 || status === 403) return "密钥或模型权限不足"
  if (status === 429) return "限流或额度不足"
  if (status === 404) return "未找到模型或对话接口"
  if (status === 400 || status === 422) return "模型或对话参数不兼容"
  if (status < 200 || status >= 300) return "上游请求失败"
  if (raw.length > 65536) return "测活响应过大"
  var data
  try { data = JSON.parse(raw) } catch (_) { return "未返回对话 JSON" }
  if (data && data.error) return "上游返回错误"
  var choice = data && Array.isArray(data.choices) && data.choices[0]
  var message = choice && choice.message
  if (!message || message.role !== "assistant") return "未返回对话结果"
  var text = message.content || message.reasoning_content || message.reasoning
  return typeof text === "string" && text.trim() ? "" : "未返回有效内容"
}

module.exports = { modelName: modelName, probeBody: probeBody, probeError: probeError }
