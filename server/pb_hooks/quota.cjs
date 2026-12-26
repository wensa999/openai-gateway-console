// Worker 和 PocketBase 共享同一判定。不要扫描整个响应：模型回复、工具输出、
// HTML 页面、被拒绝的原始请求都可能包含用户写出的“余额不足”。
const exhausted = /^(insufficient_(?:user_|token_)?quota|insufficient_balance|balance_insufficient|insufficient_credits?|credits?_exhausted|(?:user_|token_)?quota_exhausted|balance_exhausted|out_of_credits|no_available_quota|billing_hard_limit_reached)$/i
const temporary = /rate[_ -]?limit|too many requests|requests? per |tokens? per |\b(rpm|tpm|rpd|tpd|daily|hourly|monthly|weekly|per (?:day|minute|hour|month)|reset|retry after|concurrent|concurrency)\b|限流|频率|并发|速率|每分钟|每小时|每日|每天|日限|日配额|今日|明日|按天|重置|稍后重试/i
const messages = [
  /^(?:the |your )?(?:account |api key |user |token )?(?:balance (?:is )?(?:insufficient|exhausted|depleted)|(?:quota|credits?) (?:is |are |has been )?(?:exhausted|depleted|used up)|has no (?:remaining )?(?:balance|quota|credits?)|has run out of credits)\b/i,
  /^(?:insufficient (?:account |user |token )?(?:balance|quota|credits?)|out of credits|you (?:have )?exceeded your current quota|your credit balance is too low)\b/i,
  /^(?:该|当前|您的|此)?(?:用户|账户|账号|令牌|密钥|可用|剩余|API Key)?(?:可用|剩余)?(?:额度|余额|配额|积分|点数)(?:已|已经)?(?:不足|耗尽|用尽|用完|为零|为0)(?:[\s.,:;!，。；：！(（]|$)/i,
]
// 有剩余但不够支付本次请求、套餐周期限制、上游公共渠道余额不足时不能永久删除用户的密钥。
const requestSpecific = /\b(?:requires?|requested|estimated|costs?|max_tokens|precharge|resets?|tomorrow|temporarily|try again)\b|本次(?:请求|调用)|预扣费|预估|预计消耗|所需额度|需要额度|渠道余额|渠道额度|本月|每月|本周|每周|明天|恢复|临时/i
const remaining = /(?:剩余(?:可用)?(?:额度|余额|配额)|remaining (?:balance|quota|credits?))\s*[:：=]?\s*[$¥￥]?\s*([\d,.]+)/i

function exhaustedQuota(status, raw, contentType) {
  if (![200, 400, 402, 403, 429].includes(status) || !raw || raw.length > 32768 || /html/i.test(contentType || '')) return false
  let text = raw.trim()
  if (!text || text[0] === '<') return false
  // 测试台与单机版已收齐整个事件流；仅检查首条 data，忽略后续文本和工具输出。
  if (status === 200 && /^(?:event:|data:|:)/.test(text)) {
    const first = text.match(/^data:\s*([^\r\n]+)/m)
    if (!first) return false
    text = first[1].trim()
  }
  let msg = '', codes = []
  if (text[0] === '{') {
    let obj
    try { obj = JSON.parse(text) } catch (_) { return false }
    if (obj.choices || obj.output || obj.delta || obj.success === true || obj.data || obj.models) return false
    if (status === 200 && !obj.error && obj.type !== 'error' && obj.success !== false) return false
    const error = obj.error && typeof obj.error === 'object' ? obj.error : obj
    codes = [error.code, error.type, obj.code, obj.type, typeof obj.error === 'string' ? obj.error : '']
      .filter((v) => typeof v === 'string').map((v) => v.trim())
    const detail = error.message || obj.message || obj.msg || obj.error
    if (typeof detail === 'string') msg = detail.trim()
  } else {
    // 裸文本只接受错误状态下的短提示，不把正常输出当错误。
    if (status === 200 || text.length > 300 || /[\r\n]/.test(text)) return false
    msg = text
  }
  const context = codes.join(' ').replace(/_/g, ' ') + ' ' + msg
  if (temporary.test(context) || requestSpecific.test(context)) return false
  const amount = remaining.exec(msg)
  if (amount && /[1-9]/.test(amount[1])) return false
  if (codes.some((v) => /invalid_api_key|authentication_error|context_length_exceeded|permission_denied|model_not_found/i.test(v))) return false
  return codes.some((v) => exhausted.test(v)) || exhausted.test(msg) || messages.some((pattern) => pattern.test(msg))
}

module.exports = { exhaustedQuota }
