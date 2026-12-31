/// <reference path="../pb_data/types.d.ts" />

// OpenAI 兼容网关：自定义代理路由（非业务 CRUD）
// 上游地址 / 密钥 / 链路 / 策略存于 gw_* 业务集合（MCP 装），本文件负责真正转发与故障转移。
// 约定：
//   1) 每个 routerAdd 回调外层 try/catch；5xx 返回 {error, message, fingerprint} 三字段。
//   2) 本运行环境的顶层函数不会进入路由回调闭包 —— 所有 helper 必须写在各自回调内部。
//   3) 路由参数必须用 {id} 写法（PB 0.38 不支持 :id）。
//   4) 所有 /api/gw/* 带 CORS，OPTIONS 预检 204。

// 跨域预检：覆盖所有 /api/gw 下的路径
routerAdd("OPTIONS", "/api/gw/{path...}", function (e) {
  try {
    e.response.header().set("Access-Control-Allow-Origin", "*")
    e.response.header().set("Access-Control-Allow-Headers", "Authorization, Content-Type")
    e.response.header().set("Access-Control-Allow-Methods", "GET, POST, PATCH, OPTIONS")
    e.response.header().set("Access-Control-Max-Age", "86400")
  } catch (_) {}
  return e.json(200, { ok: true, preflight: true })
})

// ---------------- GET /api/gw/v1/models ----------------
routerAdd("GET", "/api/gw/v1/models", function (e) {
  try {
    e.response.header().set("Access-Control-Allow-Origin", "*")
    e.response.header().set("Access-Control-Allow-Headers", "Authorization, Content-Type")
    e.response.header().set("Access-Control-Allow-Methods", "GET, POST, PATCH, OPTIONS")

    var chains = []
    try { chains = $app.findRecordsByFilter("gw_chains", "", "sort", 100, 0) } catch (_) { chains = [] }
    var nodes = []
    try { nodes = $app.findRecordsByFilter("gw_chain_nodes", "", "position", 500, 0) } catch (_) { nodes = [] }
    var origins = []
    try { origins = $app.findRecordsByFilter("gw_origins", "", "sort", 200, 0) } catch (_) {}

    var originName = {}
    var originEnabled = {}
    for (var o = 0; o < origins.length; o++) {
      originName[String(origins[o].id)] = origins[o].get("name")
      originEnabled[String(origins[o].id)] = origins[o].get("enabled") !== false
    }

    var data = [{ id: "auto", object: "model", created: 0, owned_by: "gateway" }]
    var seen = { auto: true }
    for (var c = 0; c < chains.length; c++) {
      if (chains[c].get("enabled") === false) continue
      var alias = String(chains[c].get("alias") || "")
      if (!alias) alias = c === 0 ? "auto" : "chain-" + (c + 1)
      if (seen[alias]) continue
      seen[alias] = true
      data.push({ id: alias, object: "model", created: 0, owned_by: "gateway" })
    }
    var chainById = {}
    for (var c2 = 0; c2 < chains.length; c2++) chainById[String(chains[c2].id)] = chains[c2]
    for (var n = 0; n < nodes.length; n++) {
      if (nodes[n].get("enabled") === false) continue
      var chainRec = chainById[String(nodes[n].get("chain_id"))]
      if (chainRec && chainRec.get("enabled") === false) continue
      var oid = String(nodes[n].get("origin") || "")
      if (originEnabled[oid] === false) continue
      var model = String(nodes[n].get("model") || "")
      if (!model || seen[model]) continue
      seen[model] = true
      data.push({ id: model, object: "model", created: 0, owned_by: originName[oid] || "upstream" })
    }

    return e.json(200, { object: "list", data: data })
  } catch (outerErr) {
    var outerMsg = String(outerErr && outerErr.message ? outerErr.message : outerErr)
    try { $app.logger().error("gw models failed", "err", outerMsg) } catch (_) {}
    return e.json(500, { error: { message: outerMsg, type: "gateway_error" }, message: outerMsg, fingerprint: "gw-models" })
  }
})

// ---------------- POST /api/gw/v1/* 统一转发 ----------------
// chat/completions、completions、embeddings 共用同一套「选链 → 故障转移 → 密钥轮询 → 写日志」。
routerAdd("POST", "/api/gw/v1/{path...}", function (e) {
  function nowMs() { return new Date().getTime() }
  function parseMs(v) {
    if (!v) return 0
    var t = new Date(v).getTime()
    if (isNaN(t)) return 0
    return t
  }
  function fingerprint() {
    return "gw_" + nowMs().toString(36) + "_" + Math.random().toString(36).slice(2, 8)
  }
  function looksLikeHtml(text) {
    var head = String(text || "").replace(/^\s+/, "").slice(0, 200).toLowerCase()
    if (!head) return false
    if (head.indexOf("<!doctype") === 0 || head.indexOf("<html") === 0 || head.indexOf("<head") === 0 || head.indexOf("<body") === 0) return true
    return head.indexOf("<") === 0 && (head.indexOf("<html") >= 0 || head.indexOf("<title") >= 0 || head.indexOf("<center") >= 0)
  }
  // 上游边缘网关（Azure Application Gateway / WAF / Nginx）的错误页抽成一句人话
  function htmlErrSummary(text) {
    var raw = String(text || "")
    var clean = function (value) { return String(value || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").replace(/^\s+|\s+$/g, "") }
    var title = raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i)
    var h1 = raw.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)
    var summary = clean(title ? title[1] : "") || clean(h1 ? h1[1] : "") || clean(raw).slice(0, 120)
    var tail = clean(raw.slice(-400))
    var extra = ""
    if (tail) {
      var idx = tail.toLowerCase().indexOf(summary.toLowerCase())
      if (idx >= 0) tail = (tail.slice(0, idx) + " " + tail.slice(idx + summary.length)).replace(/\s+/g, " ").replace(/^\s+|\s+$/g, "")
      if (tail) extra = tail.length > 80 ? tail.slice(-80) : tail
    }
    var out = summary + (extra ? " | " + extra : "")
    return out || "HTML 错误页"
  }
  function errMsgOf(text) {
    var s = String(text || "")
    if (looksLikeHtml(s)) return htmlErrSummary(s)
    try {
      var obj = JSON.parse(s)
      if (obj) {
        if (obj.error && typeof obj.error === "string") return obj.error
        if (obj.error && obj.error.message) return String(obj.error.message)
        if (obj.message) return String(obj.message)
      }
    } catch (_) {}
    return s.replace(/\s+/g, " ")
  }
  function clip(s, max) {
    var t = String(s || "")
    if (t.length > max) return t.slice(0, max) + "…"
    return t
  }
  function getSettings() {
    var rows = []
    try { rows = $app.findRecordsByFilter("gw_settings", "", "id", 1, 0) } catch (_) { rows = [] }
    if (rows.length > 0) return rows[0]
    var rec = new Record($app.findCollectionByNameOrId("gw_settings"))
    rec.set("failed_threshold", 3)
    rec.set("base_ban_sec", 60)
    rec.set("ban_multiplier", 2)
    rec.set("max_ban_sec", 1800)
    rec.set("cooldown_sec", 15)
    rec.set("reset_on_success", true)
    rec.set("node_timeout_sec", 30)
    rec.set("max_attempts", 8)
    rec.set("failover_enabled", true)
    rec.set("key_rotation", true)
    rec.set("stream_enabled", true)
    rec.set("gateway_key", "")
    $app.save(rec)
    return rec
  }
  function applyFailure(node, reason, threshold, baseBan, mult, maxBan, cooldownSec) {
    var fc = (Number(node.get("fail_count")) || 0) + 1
    node.set("fail_count", fc)
    node.set("fail_total", (Number(node.get("fail_total")) || 0) + 1)
    node.set("last_error", clip(reason, 480))
    if (fc >= threshold) {
      var bc = (Number(node.get("ban_count")) || 0) + 1
      var dur = baseBan * Math.pow(mult, bc - 1)
      if (dur > maxBan) dur = maxBan
      if (dur < 1) dur = 1
      node.set("ban_count", bc)
      node.set("banned_until", new Date(nowMs() + dur * 1000).toISOString())
      node.set("fail_count", 0)
      node.set("cooldown_until", "")
    } else if (Number(cooldownSec) > 0) {
      node.set("cooldown_until", new Date(nowMs() + Number(cooldownSec) * 1000).toISOString())
    } else {
      node.set("cooldown_until", "")
    }
    $app.save(node)
  }
  function applySuccess(node, resetOnOk) {
    node.set("ok_count", (Number(node.get("ok_count")) || 0) + 1)
    node.set("last_error", "")
    node.set("banned_until", "")
    node.set("cooldown_until", "")
    if (resetOnOk) {
      node.set("fail_count", 0)
      node.set("ban_count", 0)
    }
    $app.save(node)
  }

  try {
    e.response.header().set("Access-Control-Allow-Origin", "*")
    e.response.header().set("Access-Control-Allow-Headers", "Authorization, Content-Type")
    e.response.header().set("Access-Control-Allow-Methods", "GET, POST, PATCH, OPTIONS")

    var info = e.requestInfo()
    var path = ""
    try {
      if (e.request && typeof e.request.pathValue === "function") path = String(e.request.pathValue("path") || "")
    } catch (_) {}
    path = path.replace(/^\/+/, "").replace(/\/+$/, "")
    var endpoint = ""
    var endpointKind = ""
    if (path === "chat/completions") { endpoint = "/chat/completions"; endpointKind = "chat" }
    else if (path === "completions") { endpoint = "/completions"; endpointKind = "completion" }
    else if (path === "embeddings") { endpoint = "/embeddings"; endpointKind = "embedding" }
    else if (/^(images|audio|moderations|responses|rerank)\b/.test(path)) {
      // 其它 OpenAI 兼容接口原样透传（生图 / 语音 / 审核 / 重排等）
      endpoint = "/" + path
      endpointKind = "passthrough"
    }
    else {
      return e.json(404, {
        error: { message: "未知网关接口：/api/gw/v1/" + path, type: "gateway_not_found" },
        message: "未知网关接口：/api/gw/v1/" + path,
        fingerprint: fingerprint(),
      })
    }

    var st = getSettings()
    var gwKey = String(st.get("gateway_key") || "")
    var headersIn = info.headers || {}
    if (gwKey) {
      var auth = String(headersIn["authorization"] || headersIn["Authorization"] || "")
      var token = auth.replace(/^Bearer\s+/i, "").trim()
      if (token !== gwKey) {
        return e.json(401, {
          error: { message: "网关访问密钥不正确", type: "gateway_auth_error" },
          message: "网关访问密钥不正确",
          fingerprint: fingerprint(),
        })
      }
    }

    var body = info.body || {}
    var threshold = Number(st.get("failed_threshold")) || 3
    var baseBan = Number(st.get("base_ban_sec")) || 60
    var mult = Number(st.get("ban_multiplier")) || 2
    var maxBan = Number(st.get("max_ban_sec")) || 1800
    var cooldownSec = Number(st.get("cooldown_sec"))
    if (isNaN(cooldownSec) || cooldownSec <= 0) cooldownSec = 15
    var resetOnOk = st.get("reset_on_success") !== false
    var nodeTimeout = Number(st.get("node_timeout_sec")) || 30
    var maxAttempts = Number(st.get("max_attempts")) || 8
    var failover = st.get("failover_enabled") !== false
    var rotation = st.get("key_rotation") !== false
    var streamEnabled = st.get("stream_enabled") !== false
    var wantStream = body.stream === true && streamEnabled && endpointKind !== "embedding"
    // 带图片的请求只走「支持图片」的节点（对应上游模型的视觉能力）
    var requestHasImage = gwHasImage(body, 0)
    var skippedNoVision = 0
    var upstreamTried = false

    var chains = []
    try { chains = $app.findRecordsByFilter("gw_chains", "", "sort", 100, 0) } catch (_) { chains = [] }
    var allNodes = []
    try { allNodes = $app.findRecordsByFilter("gw_chain_nodes", "", "position", 500, 0) } catch (_) { allNodes = [] }

    var chainNodes = {}
    for (var i = 0; i < allNodes.length; i++) {
      var cid = String(allNodes[i].get("chain_id") || "")
      if (!chainNodes[cid]) chainNodes[cid] = []
      chainNodes[cid].push(allNodes[i])
    }

    function chainAlias(chain, idx) {
      var alias = String(chain.get("alias") || "")
      if (!alias) alias = idx === 0 ? "auto" : "chain-" + (idx + 1)
      return alias
    }

    var defaultChain = null
    for (var ci = 0; ci < chains.length; ci++) {
      if (chainAlias(chains[ci], ci) === "auto" && chains[ci].get("enabled") !== false) { defaultChain = chains[ci]; break }
    }
    if (!defaultChain) {
      for (var ci2 = 0; ci2 < chains.length; ci2++) {
        if (chains[ci2].get("enabled") !== false) { defaultChain = chains[ci2]; break }
      }
    }

    var requested = String(body.model || "").replace(/^\s+/, "").replace(/\s+$/, "")
    var chainParam = ""
    try { chainParam = String(body.chain_id || info.query["chain_id"] || "") } catch (_) { chainParam = String(body.chain_id || "") }
    var targetChain = defaultChain
    var startNodeId = ""

    if (chainParam) {
      for (var cp = 0; cp < chains.length; cp++) {
        if (String(chains[cp].id) === chainParam) { targetChain = chains[cp]; break }
      }
    } else if (requested && requested !== "auto") {
      var aliasHit = false
      for (var ca = 0; ca < chains.length; ca++) {
        if (chainAlias(chains[ca], ca) === requested) {
          targetChain = chains[ca]
          aliasHit = true
          break
        }
      }
      if (!aliasHit) {
        var best = null
        var bestChainIdx = 9999
        var bestPos = 9999
        for (var mn = 0; mn < allNodes.length; mn++) {
          if (String(allNodes[mn].get("model") || "") !== requested) continue
          var mcid = String(allNodes[mn].get("chain_id") || "")
          var mIdx = 9999
          for (var mci = 0; mci < chains.length; mci++) {
            if (String(chains[mci].id) === mcid) { mIdx = mci; break }
          }
          var mPos = Number(allNodes[mn].get("position")) || 0
          if (mIdx < bestChainIdx || (mIdx === bestChainIdx && mPos < bestPos)) {
            best = allNodes[mn]
            bestChainIdx = mIdx
            bestPos = mPos
          }
        }
        if (best && chains[bestChainIdx]) {
          targetChain = chains[bestChainIdx]
          startNodeId = String(best.id)
        }
      }
    }

    var nodes = []
    if (targetChain) {
      var list = chainNodes[String(targetChain.id)] || []
      for (var ln = 0; ln < list.length; ln++) nodes.push(list[ln])
      nodes.sort(function (a, b) { return (Number(a.get("position")) || 0) - (Number(b.get("position")) || 0) })
    }
    var startIndex = 0
    if (startNodeId) {
      for (var si = 0; si < nodes.length; si++) {
        if (String(nodes[si].id) === startNodeId) { startIndex = si; break }
      }
    }

    // 正常节点按顺序先试；冷却中的节点挪到最后（冷却结束早的优先），只在兜底时才尝试
    function orderNodesForAttempt(list, from) {
      var nowRef = nowMs()
      var preferred = []
      var coolingList = []
      for (var on = from; on < list.length; on++) {
        var cdUntil = parseMs(list[on].get("cooldown_until"))
        if (cdUntil > nowRef) coolingList.push({ node: list[on], until: cdUntil })
        else preferred.push(list[on])
      }
      coolingList.sort(function (a, b) { return a.until - b.until })
      for (var oc = 0; oc < coolingList.length; oc++) preferred.push(coolingList[oc].node)
      return preferred
    }
    var attemptNodes = orderNodesForAttempt(nodes, startIndex)

    // ---- 密钥级故障转移（与 /api/gw/test 回调保持同一套语义）----
    // 单节点内逐把尝试密钥：轮询开 → 从游标起；轮询关 → 从第 1 把起。
    // 一把失败立刻换同一节点的下一把；只有该节点所有启用密钥都失败，才计一次节点失败。
    function orderedEnabledKeys(originId, rotationOn) {
      var keys = []
      try { keys = $app.findRecordsByFilter("gw_keys", "origin = {:o} && enabled = true", "id", 50, 0, { o: originId }) } catch (_) {}
      if (!keys.length) return { list: [], start: 0 }
      if (!rotationOn) return { list: keys, start: 0 }
      var allKeys = []
      try { allKeys = $app.findRecordsByFilter("gw_keys", "origin = {:o}", "id", 200, 0, { o: originId }) } catch (_) {}
      var usedTotal = 0
      for (var uz = 0; uz < allKeys.length; uz++) usedTotal += Number(allKeys[uz].get("req_count")) || 0
      var start = usedTotal % keys.length
      var ordered = []
      for (var uk = 0; uk < keys.length; uk++) ordered.push(keys[(start + uk) % keys.length])
      return { list: ordered, start: start }
    }
    function maskKey(k) {
      var s = String(k || "")
      if (s.length <= 4) return "••••"
      if (s.length <= 8) return s.slice(0, 2) + "…" + s.slice(-2)
      return s.slice(0, 4) + "…" + s.slice(-4)
    }

    // 上传件是本机文件，远端模型拉不到这个地址 → 出站前统一换成 base64 内联
    var gwUploadDir = String($app.dataDir()) + "/../pb_public/gw_uploads/"
    var gwB64Chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
    var gwInlineCache = {}
    function gwImageExt(name) {
      var dot = String(name || "").lastIndexOf(".")
      if (dot < 0) return ""
      var ext = String(name).slice(dot + 1).toLowerCase()
      if (["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg"].indexOf(ext) < 0) return ""
      return ext
    }
    function gwMimeOf(ext) {
      if (ext === "jpg" || ext === "jpeg") return "image/jpeg"
      if (ext === "svg") return "image/svg+xml"
      if (ext === "bmp") return "image/bmp"
      return "image/" + ext
    }
    function gwUploadNameOf(s) {
      var t = String(s || "")
      var marker = "/gw_uploads/"
      var idx = t.indexOf(marker)
      if (idx < 0) return ""
      var name = t.slice(idx + marker.length)
      var q = name.indexOf("?")
      if (q >= 0) name = name.slice(0, q)
      var h = name.indexOf("#")
      if (h >= 0) name = name.slice(0, h)
      name = name.replace(/[^A-Za-z0-9_.-]/g, "")
      if (!name || name.indexOf("..") >= 0) return ""
      if (!gwImageExt(name)) return ""
      return name
    }
    function gwBase64OfFile(filePath) {
      var bytes = $os.readFile(filePath)
      var L = bytes.length
      var parts = []
      var i = 0
      while (i + 2 < L) {
        var c1 = bytes[i], c2 = bytes[i + 1], c3 = bytes[i + 2]
        i += 3
        parts.push(String.fromCharCode(
          gwB64Chars.charCodeAt(c1 >> 2),
          gwB64Chars.charCodeAt(((c1 & 3) << 4) | (c2 >> 4)),
          gwB64Chars.charCodeAt(((c2 & 15) << 2) | (c3 >> 6)),
          gwB64Chars.charCodeAt(c3 & 63)))
      }
      var rest = L - i
      if (rest === 1) {
        var a = bytes[i]
        parts.push(String.fromCharCode(gwB64Chars.charCodeAt(a >> 2), gwB64Chars.charCodeAt((a & 3) << 4), 61, 61))
      } else if (rest === 2) {
        var b1 = bytes[i], b2 = bytes[i + 1]
        parts.push(String.fromCharCode(gwB64Chars.charCodeAt(b1 >> 2), gwB64Chars.charCodeAt(((b1 & 3) << 4) | (b2 >> 4)), gwB64Chars.charCodeAt((b2 & 15) << 2), 61))
      }
      return parts.join("")
    }
    function gwDataUrlOf(name) {
      if (gwInlineCache[name]) return gwInlineCache[name]
      var url = ""
      try {
        var b64 = gwBase64OfFile(gwUploadDir + name)
        url = "data:" + gwMimeOf(gwImageExt(name)) + ";base64," + b64
      } catch (readErr) {
        return ""
      }
      gwInlineCache[name] = url
      return url
    }
    function gwHasImage(val, depth) {
      if (!val || depth > 6) return false
      if (typeof val !== "object") return false
      if (val.type === "image_url" || val.type === "input_image" || val.image_url) return true
      if (typeof val.length === "number") {
        for (var ii = 0; ii < val.length; ii++) {
          if (gwHasImage(val[ii], depth + 1)) return true
        }
        return false
      }
      for (var ik in val) {
        if (gwHasImage(val[ik], depth + 1)) return true
      }
      return false
    }
    function gwInlineMedia(val, depth) {
      if (depth > 8) return val
      if (typeof val === "string") {
        if (val.indexOf("/gw_uploads/") < 0) return val
        var name = gwUploadNameOf(val)
        if (!name) return val
        var inline = gwDataUrlOf(name)
        return inline || val
      }
      if (val && typeof val === "object") {
        if (typeof val.length === "number") {
          for (var ai = 0; ai < val.length; ai++) val[ai] = gwInlineMedia(val[ai], depth + 1)
          return val
        }
        for (var ak in val) {
          try { val[ak] = gwInlineMedia(val[ak], depth + 1) } catch (_) {}
        }
        return val
      }
      return val
    }

    var attempts = 0       // 上游请求总次数（= 实际试过的密钥数）
    var nodeAttempts = 0   // 已尝试的节点数（受 max_attempts 约束）
    var allFaultsAreRateLimit = true   // 直到出现一次非 429 的故障才置 false
    var startedAt = nowMs()
    var okFlag = false
    var quotaEvents = []
    var outParsed = null
    var outRaw = ""
    var outSse = false
    var lastErr = ""
    var lastStatus = 502
    var okKeyInfo = null
    var triedNodes = []

    for (var ni = 0; ni < attemptNodes.length; ni++) {
      if (nodeAttempts >= maxAttempts) break
      var node = attemptNodes[ni]
      if (node.get("enabled") === false) continue
      // 这个节点的模型没标「支持图片」→ 带图请求直接跳过，不计失败
      if (requestHasImage && node.get("vision") === false) {
        skippedNoVision++
        triedNodes.push({ nodeId: String(node.id), model: String(node.get("model") || ""), origin: "", ok: false, skipped: true, keysTried: 0, error: "跳过（不支持图片）" })
        continue
      }
      var untilMs = parseMs(node.get("banned_until"))
      if (untilMs > nowMs()) continue
      var originId = String(node.get("origin") || "")
      var origin = null
      try { origin = $app.findRecordById("gw_origins", originId) } catch (_) {}
      if (!origin || origin.get("enabled") === false) continue
      var originName = String(origin.get("name") || "未知上游")
      var nodeModel = String(node.get("model") || "")

      var keyOrder = orderedEnabledKeys(originId, rotation)
      var ordered = keyOrder.list
      if (!ordered.length) {
        nodeAttempts++
        attempts++
        // 没有可用密钥属于配置状态，不是上游故障：不累计失败、不封禁
        lastErr = "上游 " + originName + " 没有可用密钥"
        triedNodes.push({ nodeId: String(node.id), model: nodeModel, origin: originName, ok: false, keysTried: 0, error: "上游无可用密钥" })
        if (!failover) break
        continue
      }

      var payload = {}
      if (body && typeof body === "object") {
        for (var bk in body) {
          if (bk === "model" || bk === "stream" || bk === "chain_id") continue
          payload[bk] = body[bk]
        }
      }
      payload.model = nodeModel
      payload.stream = wantStream
      payload = gwInlineMedia(payload, 0)

      var baseUrl = String(origin.get("base_url") || "").replace(/\/+$/, "")
      var baseHeaders = { "Content-Type": "application/json", "User-Agent": "curl/8.5.0" }
      var custom = origin.get("headers")
      if (custom && typeof custom === "object") {
        for (var hk in custom) {
          try { baseHeaders[hk] = String(custom[hk]) } catch (_) {}
        }
      }
      var tSec = Number(origin.get("timeout_sec")) || nodeTimeout
      if (tSec < 1) tSec = 1

      var nodeKeyTries = []
      var nodeOk = false
      var keysTriedThisNode = 0
      var nodeLastReason = ""
      var nodeLastStatus = 0
      var nodeInfrFault = false
      var nodeRejected = false

      // 每把钥匙只试一次：总尝试上限 = 该节点启用密钥数 × 1，不会无限循环
      for (var ki = 0; ki < ordered.length; ki++) {
        var keyRec = ordered[ki]
        var poolIndex = ((keyOrder.start + ki) % ordered.length) + 1
        var keyVal = String(keyRec.get("key") || "")
        var keyHeaders = {}
        for (var hb in baseHeaders) keyHeaders[hb] = baseHeaders[hb]
        keyHeaders["Authorization"] = "Bearer " + keyVal

        var kt0 = nowMs()
        var statusCode = 0
        var respText = ""
        var netErr = ""
        try {
          upstreamTried = true
          var res = $http.send({ url: baseUrl + endpoint, method: "POST", headers: keyHeaders, body: JSON.stringify(payload), timeout: tSec })
          statusCode = Number(res.statusCode) || 0
          try { respText = String(res.raw || "") } catch (_) {}
        } catch (err) {
          netErr = String(err && err.message ? err.message : err)
        }
        var keyMs = nowMs() - kt0
        attempts++
        keysTriedThisNode++

        var quota = !netErr && origin.get("auto_remove_exhausted") === true &&
          require(__hooks + "/quota-pb.cjs").check($app, origin, keyRec, statusCode, respText)
        if (quota) {
          nodeLastReason = lastErr = quota.message
          lastStatus = nodeLastStatus = 402
          allFaultsAreRateLimit = false
          quotaEvents.push(originName + " · " + maskKey(keyVal) + "：" + quota.message)
          nodeKeyTries.push({ keyId: String(keyRec.id), masked: maskKey(keyVal), index: poolIndex, ok: false, status: statusCode, elapsedMs: keyMs, error: quota.message })
          continue
        }
        var htmlPage = !netErr && looksLikeHtml(respText)
        if (!netErr && !htmlPage && statusCode >= 200 && statusCode < 300) {
          // 成功的这把：req_count +1、fail_count 归零
          keyRec.set("req_count", (Number(keyRec.get("req_count")) || 0) + 1)
          keyRec.set("fail_count", 0)
          keyRec.set("last_used", new Date().toISOString())
          try { $app.save(keyRec) } catch (_) {}
          applySuccess(node, resetOnOk)
          okFlag = true
          nodeOk = true
          okKeyInfo = {
            keyId: String(keyRec.id),
            masked: maskKey(keyVal),
            index: poolIndex,
            nodeId: String(node.id),
            model: nodeModel,
            origin: originName,
          }
          nodeKeyTries.push({ keyId: String(keyRec.id), masked: maskKey(keyVal), index: poolIndex, ok: true, status: statusCode, elapsedMs: keyMs, error: "" })
          if (wantStream && respText.indexOf("data:") >= 0) {
            outSse = true
            outRaw = respText
          } else {
            try { outParsed = JSON.parse(respText) } catch (_) { outParsed = null }
            outRaw = respText
          }
          break
        }

        // 请求本身的问题（400/404/413/422…）不是钥匙也不是上游的锅：不记失败、不封禁
        // 403 但响应是 HTML（Azure Application Gateway / WAF 错误页）= 上游入口层拦截：
        // 这是上游故障，换下一个节点并让节点冷却，绝不把 HTML 抛给调用方
        var edgeBlocked = htmlPage && (statusCode === 403 || (statusCode >= 200 && statusCode < 300))
        var isAuthFault = statusCode === 401 || (statusCode === 403 && !edgeBlocked)
        var isClientFault = !netErr && !isAuthFault && !edgeBlocked && statusCode >= 400 && statusCode < 500 &&
          statusCode !== 429 && statusCode !== 408
        if (isClientFault) {
          var rejectReason = "HTTP " + statusCode + " " + clip(errMsgOf(respText), 160)
          nodeLastReason = rejectReason
          nodeLastStatus = statusCode
          lastStatus = statusCode
          lastErr = rejectReason
          nodeRejected = true
          nodeKeyTries.push({ keyId: String(keyRec.id), masked: maskKey(keyVal), index: poolIndex, ok: false, status: statusCode, elapsedMs: keyMs, error: clip(rejectReason, 160) })
          break
        }
        // 网络/5xx/限流才算这个节点不稳；401/403 只是钥匙的问题
        if (!isAuthFault || edgeBlocked) nodeInfrFault = true
        // 失败的这把：独立记 fail_count，绝不因此把节点打进封禁；边缘网关拦截不怪钥匙
        if (!edgeBlocked) {
          keyRec.set("fail_count", (Number(keyRec.get("fail_count")) || 0) + 1)
          keyRec.set("last_used", new Date().toISOString())
          try { $app.save(keyRec) } catch (_) {}
        }
        var keyReason = netErr ? clip(netErr, 200) : "HTTP " + statusCode + " " + clip(errMsgOf(respText), 160)
        nodeLastReason = keyReason
        nodeLastStatus = statusCode
        lastStatus = statusCode || 502
        if (statusCode !== 429) allFaultsAreRateLimit = false
        lastErr = keyReason
        nodeKeyTries.push({ keyId: String(keyRec.id), masked: maskKey(keyVal), index: poolIndex, ok: false, status: statusCode, elapsedMs: keyMs, error: clip(keyReason, 160) })
        if (edgeBlocked) break
      }

      if (nodeOk) break

      // 该节点所有启用密钥都不通 → 仅在这里累加一次节点失败
      nodeAttempts++
      if (!nodeLastStatus) nodeLastStatus = 502
      var sameKeyErr = nodeKeyTries.length > 1
      var firstKeyErr = nodeKeyTries.length ? String(nodeKeyTries[0].error || "") : ""
      for (var nr = 0; nr < nodeKeyTries.length; nr++) {
        if (String(nodeKeyTries[nr].error || "") !== firstKeyErr) sameKeyErr = false
      }
      // 每把钥匙被上游同样拒绝 → 是请求或模型的问题，不是钥匙的问题
      var nodeFailReason = nodeRejected || (sameKeyErr && firstKeyErr.indexOf("HTTP ") === 0)
        ? "上游拒绝：" + (nodeRejected ? nodeLastReason : firstKeyErr)
        : "所有 " + keysTriedThisNode + " 把密钥失败：" + nodeLastReason
      // 只有网络/5xx/限流才计入节点失败；请求被拒、钥匙失效一律不算，避免误封
      if (nodeInfrFault) applyFailure(node, nodeFailReason, threshold, baseBan, mult, maxBan, cooldownSec)
      lastErr = clip(nodeFailReason, 240)
      triedNodes.push({
        nodeId: String(node.id),
        model: nodeModel,
        origin: originName,
        ok: false,
        keysTried: keysTriedThisNode,
        keyTries: nodeKeyTries,
        error: clip(nodeLastReason, 200),
      })
      if (!failover) break
    }

    if (!okFlag && !upstreamTried && requestHasImage && skippedNoVision > 0) {
      lastErr = "请求带图片，但链路里没有标记「支持图片」的节点"
      lastStatus = 400
    }

    var totalMs = nowMs() - startedAt
    try {
      var logRec = new Record($app.findCollectionByNameOrId("gw_logs"))
      logRec.set("chain_id", targetChain ? String(targetChain.id) : "")
      logRec.set("attempts", attempts)
      logRec.set("elapsed_ms", totalMs)
      logRec.set("ok", okFlag)
      logRec.set("detail", JSON.parse(JSON.stringify({
        endpoint: endpointKind,
        model: requested || "auto",
        stream: wantStream,
        error: okFlag ? "" : lastErr,
        nodeAttempts: nodeAttempts,
        keyAttempts: attempts,
        skippedNoVision: skippedNoVision,
        okKey: okKeyInfo,
        quotaEvents: quotaEvents,
        nodes: triedNodes,
      })))
      $app.save(logRec)
    } catch (_) {}

    if (okFlag) {
      if (outSse) {
        try {
          e.response.header().set("Content-Type", "text/event-stream")
          e.response.header().set("Cache-Control", "no-cache")
        } catch (_) {}
        return e.string(200, outRaw)
      }
      if (outParsed) return e.json(200, outParsed)
      try { e.response.header().set("Content-Type", "application/json") } catch (_) {}
      return e.string(200, outRaw)
    }

    // 全部节点都失败时判该回什么：
    //   - 请求本身被拒（400/404/413/422…）→ 原样透 4xx，让调用方改请求
    //   - 上游故障（超时 / 5xx / 429 / 边缘网关拦截 / 节点全在封禁）→ 503 或 429 + x-should-retry
    var clientStatuses = [400, 405, 409, 413, 415, 422]
    var clientRejected = clientStatuses.indexOf(lastStatus) >= 0
    var retryStatus = lastStatus === 429 && allFaultsAreRateLimit ? 429 : 503
    var failStatus = clientRejected ? lastStatus : retryStatus
    if (!clientRejected) {
      try {
        e.response.header().set("x-should-retry", "true")
        e.response.header().set("retry-after", retryStatus === 429 ? "3" : "2")
      } catch (_) {}
    }
    return e.json(failStatus, {
      error: { message: lastErr || "网关没有可用节点", type: "gateway_error", retryable: !clientRejected },
      message: lastErr || "网关没有可用节点",
      fingerprint: fingerprint(),
      upstream_status: lastStatus,
    })
  } catch (outerErr) {
    var outerMsg = String(outerErr && outerErr.message ? outerErr.message : outerErr)
    try { $app.logger().error("gw relay failed", "err", outerMsg) } catch (_) {}
    var fp = "gw_" + new Date().getTime().toString(36)
    return e.json(500, { error: { message: outerMsg, type: "gateway_error" }, message: outerMsg, fingerprint: fp })
  }
})

// ---------------- GET /api/gw/settings ----------------
routerAdd("GET", "/api/gw/settings", function (e) {
  try {
    e.response.header().set("Access-Control-Allow-Origin", "*")
    e.response.header().set("Access-Control-Allow-Headers", "Authorization, Content-Type")
    e.response.header().set("Access-Control-Allow-Methods", "GET, POST, PATCH, OPTIONS")

    var rows = []
    try { rows = $app.findRecordsByFilter("gw_settings", "", "id", 1, 0) } catch (_) { rows = [] }
    var rec = null
    if (rows.length > 0) rec = rows[0]
    else {
      rec = new Record($app.findCollectionByNameOrId("gw_settings"))
      rec.set("failed_threshold", 3)
      rec.set("base_ban_sec", 60)
      rec.set("ban_multiplier", 2)
      rec.set("max_ban_sec", 1800)
      rec.set("cooldown_sec", 15)
      rec.set("reset_on_success", true)
      rec.set("node_timeout_sec", 30)
      rec.set("max_attempts", 8)
      rec.set("failover_enabled", true)
      rec.set("key_rotation", true)
      rec.set("stream_enabled", true)
      rec.set("gateway_key", "")
      $app.save(rec)
    }
    return e.json(200, {
      id: String(rec.id),
      failed_threshold: Number(rec.get("failed_threshold")) || 3,
      base_ban_sec: Number(rec.get("base_ban_sec")) || 60,
      ban_multiplier: Number(rec.get("ban_multiplier")) || 2,
      max_ban_sec: Number(rec.get("max_ban_sec")) || 1800,
      cooldown_sec: Number(rec.get("cooldown_sec")) > 0 ? Number(rec.get("cooldown_sec")) : 15,
      reset_on_success: rec.get("reset_on_success") !== false,
      node_timeout_sec: Number(rec.get("node_timeout_sec")) || 30,
      max_attempts: Number(rec.get("max_attempts")) || 8,
      failover_enabled: rec.get("failover_enabled") !== false,
      key_rotation: rec.get("key_rotation") !== false,
      stream_enabled: rec.get("stream_enabled") !== false,
      gateway_key: String(rec.get("gateway_key") || ""),
    })
  } catch (outerErr) {
    var outerMsg = String(outerErr && outerErr.message ? outerErr.message : outerErr)
    return e.json(500, { error: "settings_failed", message: outerMsg, fingerprint: "gw-settings" })
  }
})

// ---------------- PATCH /api/gw/settings ----------------
routerAdd("PATCH", "/api/gw/settings", function (e) {
  try {
    e.response.header().set("Access-Control-Allow-Origin", "*")
    e.response.header().set("Access-Control-Allow-Headers", "Authorization, Content-Type")
    e.response.header().set("Access-Control-Allow-Methods", "GET, POST, PATCH, OPTIONS")

    var info = e.requestInfo()
    var body = info.body || {}
    var rows = []
    try { rows = $app.findRecordsByFilter("gw_settings", "", "id", 1, 0) } catch (_) { rows = [] }
    var rec = null
    if (rows.length > 0) rec = rows[0]
    else {
      rec = new Record($app.findCollectionByNameOrId("gw_settings"))
      rec.set("failed_threshold", 3)
      rec.set("base_ban_sec", 60)
      rec.set("ban_multiplier", 2)
      rec.set("max_ban_sec", 1800)
      rec.set("cooldown_sec", 15)
      rec.set("reset_on_success", true)
      rec.set("node_timeout_sec", 30)
      rec.set("max_attempts", 8)
      rec.set("failover_enabled", true)
      rec.set("key_rotation", true)
      rec.set("stream_enabled", true)
      rec.set("gateway_key", "")
      $app.save(rec)
    }

    var numFields = ["failed_threshold", "base_ban_sec", "ban_multiplier", "max_ban_sec", "cooldown_sec", "node_timeout_sec", "max_attempts"]
    for (var i = 0; i < numFields.length; i++) {
      var f = numFields[i]
      if (body[f] !== undefined && body[f] !== null && body[f] !== "") {
        var n = Number(body[f])
        if (!isNaN(n)) rec.set(f, n)
      }
    }
    var boolFields = ["reset_on_success", "failover_enabled", "key_rotation", "stream_enabled"]
    for (var b = 0; b < boolFields.length; b++) {
      var bf = boolFields[b]
      if (body[bf] !== undefined) rec.set(bf, body[bf] === true || body[bf] === "true")
    }
    if (body.gateway_key !== undefined) rec.set("gateway_key", String(body.gateway_key || ""))
    $app.save(rec)

    return e.json(200, {
      id: String(rec.id),
      failed_threshold: Number(rec.get("failed_threshold")) || 3,
      base_ban_sec: Number(rec.get("base_ban_sec")) || 60,
      ban_multiplier: Number(rec.get("ban_multiplier")) || 2,
      max_ban_sec: Number(rec.get("max_ban_sec")) || 1800,
      cooldown_sec: Number(rec.get("cooldown_sec")) > 0 ? Number(rec.get("cooldown_sec")) : 15,
      reset_on_success: rec.get("reset_on_success") !== false,
      node_timeout_sec: Number(rec.get("node_timeout_sec")) || 30,
      max_attempts: Number(rec.get("max_attempts")) || 8,
      failover_enabled: rec.get("failover_enabled") !== false,
      key_rotation: rec.get("key_rotation") !== false,
      stream_enabled: rec.get("stream_enabled") !== false,
      gateway_key: String(rec.get("gateway_key") || ""),
    })
  } catch (outerErr) {
    var outerMsg = String(outerErr && outerErr.message ? outerErr.message : outerErr)
    try { $app.logger().error("gw settings patch failed", "err", outerMsg) } catch (_) {}
    return e.json(500, { error: "settings_patch_failed", message: outerMsg, fingerprint: "gw-settings-patch" })
  }
})

// ---------------- GET /api/gw/state ----------------
routerAdd("GET", "/api/gw/state", function (e) {
  try {
    e.response.header().set("Access-Control-Allow-Origin", "*")
    e.response.header().set("Access-Control-Allow-Headers", "Authorization, Content-Type")
    e.response.header().set("Access-Control-Allow-Methods", "GET, POST, PATCH, OPTIONS")

    function parseMs(v) {
      if (!v) return 0
      var t = new Date(v).getTime()
      if (isNaN(t)) return 0
      return t
    }

    var info = e.requestInfo()
    var chainId = ""
    try { chainId = String(info.query["chain_id"] || "") } catch (_) {}
    var tzMin = 0
    try { tzMin = Number(info.query["tz_offset"]) || 0 } catch (_) {}
    if (tzMin > 840) tzMin = 840
    if (tzMin < -840) tzMin = -840
    var now1 = new Date().getTime()

    var origins = []
    try { origins = $app.findRecordsByFilter("gw_origins", "", "sort", 200, 0) } catch (_) { origins = $app.findRecordsByFilter("gw_origins", "", "", 200, 0) }

    var allKeys = []
    try { allKeys = $app.findRecordsByFilter("gw_keys", "", "id", 800, 0) } catch (_) {}

    var keysByOrigin = {}
    for (var i = 0; i < allKeys.length; i++) {
      var oid = String(allKeys[i].get("origin") || "")
      if (!keysByOrigin[oid]) keysByOrigin[oid] = []
      keysByOrigin[oid].push(allKeys[i])
    }

    var allNodes = []
    try { allNodes = $app.findRecordsByFilter("gw_chain_nodes", "", "position", 500, 0) } catch (_) { allNodes = [] }
    var originNodeCountMap = {}
    for (var an = 0; an < allNodes.length; an++) {
      var anOrigin = String(allNodes[an].get("origin") || "")
      originNodeCountMap[anOrigin] = (originNodeCountMap[anOrigin] || 0) + 1
    }

    var originOut = []
    var cursorOut = []
    for (var o = 0; o < origins.length; o++) {
      var rec = origins[o]
      var oid2 = String(rec.id)
      var list = keysByOrigin[oid2] || []
      var enabledList = []
      var usedTotal = 0
      for (var k = 0; k < list.length; k++) {
        usedTotal += Number(list[k].get("req_count")) || 0
        if (list[k].get("enabled") !== false) enabledList.push(list[k])
      }
      var cursorIndex = enabledList.length ? (usedTotal % enabledList.length) : 0
      originOut.push({
        id: oid2,
        originName: rec.get("name"),
        base_url: rec.get("base_url"),
        enabled: rec.get("enabled") !== false,
        timeout_sec: Number(rec.get("timeout_sec")) || 30,
        auto_remove_exhausted: rec.get("auto_remove_exhausted") === true,
        keyCount: list.length,
        enabledKeyCount: enabledList.length,
        nodeCount: originNodeCountMap[oid2] || 0,
        cursorIndex: cursorIndex,
      })
      cursorOut.push({ originId: oid2, originName: rec.get("name"), keyCount: enabledList.length, nodeCount: originNodeCountMap[oid2] || 0, cursorIndex: cursorIndex })
    }

    var filter = ""
    var params = {}
    if (chainId) {
      filter = "chain_id = {:c}"
      params = { c: chainId }
    }
    var nodes = []
    try { nodes = $app.findRecordsByFilter("gw_chain_nodes", filter, "position", 300, 0, params) } catch (_) { nodes = [] }

    var originNameMap = {}
    var originEnabledMap = {}
    var originKeyCountMap = {}
    for (var m = 0; m < origins.length; m++) {
      originNameMap[String(origins[m].id)] = origins[m].get("name")
      originEnabledMap[String(origins[m].id)] = origins[m].get("enabled") !== false
      var okList = keysByOrigin[String(origins[m].id)] || []
      var enabledKeys = 0
      for (var ek = 0; ek < okList.length; ek++) {
        if (okList[ek].get("enabled") !== false) enabledKeys++
      }
      originKeyCountMap[String(origins[m].id)] = enabledKeys
    }

    var nodeOut = []
    var available = 0
    var cooling = 0
    var banned = 0
    var noKey = 0
    for (var n = 0; n < nodes.length; n++) {
      var node = nodes[n]
      var relId = String(node.get("origin") || "")
      var untilMs = parseMs(node.get("banned_until"))
      var isBanned = untilMs > now1
      var coolUntilMs = parseMs(node.get("cooldown_until"))
      var isCooling = !isBanned && coolUntilMs > now1
      var isEnabled = node.get("enabled") !== false
      var originEnabled = originEnabledMap[relId] !== false
      var keyCount = originKeyCountMap[relId] || 0
      var hasKey = keyCount > 0
      var fc = Number(node.get("fail_count")) || 0
      if (isEnabled && originEnabled && !hasKey) noKey++
      else if (isBanned) banned++
      else if (isEnabled && originEnabled && isCooling) cooling++
      if (isEnabled && originEnabled && hasKey && !isBanned && !isCooling) available++
      var okc = Number(node.get("ok_count")) || 0
      var ft = Number(node.get("fail_total")) || 0
      var total = okc + ft
      nodeOut.push({
        id: String(node.id),
        chain_id: node.get("chain_id"),
        model: node.get("model"),
        originId: relId,
        originName: originNameMap[relId] || "未知上游",
        position: Number(node.get("position")) || 0,
        enabled: isEnabled,
        originEnabled: originEnabled,
        failCount: fc,
        failTotal: ft,
        okCount: okc,
        banCount: Number(node.get("ban_count")) || 0,
        bannedUntil: node.get("banned_until") || "",
        bannedRemainSec: isBanned ? Math.ceil((untilMs - now1) / 1000) : 0,
        cooldownUntil: node.get("cooldown_until") || "",
        cooldownRemainSec: isCooling ? Math.ceil((coolUntilMs - now1) / 1000) : 0,
        enabledKeyCount: keyCount,
        vision: node.get("vision") !== false,
        nodeStatus: !isEnabled || !originEnabled
          ? "disabled"
          : !hasKey
            ? "nokey"
            : isBanned
              ? "banned"
              : isCooling
                ? "cooling"
                : "healthy",
        successRate: total > 0 ? Math.round((okc / total) * 100) : -1,
        lastError: node.get("last_error") || "",
      })
    }

    // 按调用方时区计算「今天」的起点，和 Cloudflare 版保持同一口径
    var todayStartMs = Math.floor((now1 + tzMin * 60000) / 86400000) * 86400000 - tzMin * 60000
    var todayRequests = 0
    try {
      var page = 0
      while (page < 100) {
        var logs = $app.findRecordsByFilter("gw_logs", "", "-created", 500, page * 500)
        if (!logs.length) break
        var stop = false
        for (var l = 0; l < logs.length; l++) {
          if (parseMs(logs[l].get("created")) >= todayStartMs) todayRequests++
          else { stop = true; break }
        }
        if (stop || logs.length < 500) break
        page++
      }
    } catch (_) {}

    return e.json(200, {
      nodes: nodeOut,
      origins: originOut,
      cursors: cursorOut,
      summary: { available: available, cooling: cooling, banned: banned, noKey: noKey, todayRequests: todayRequests },
      serverTime: new Date().toISOString(),
    })
  } catch (outerErr) {
    var outerMsg = String(outerErr && outerErr.message ? outerErr.message : outerErr)
    return e.json(500, { error: "state_failed", message: outerMsg, fingerprint: "gw-state" })
  }
})

// 单机版仅允许本机请求、且浏览器 Origin 为本地管理台的复制操作。
routerAdd("POST", "/api/gw/keys/{id}/copy", function (e) {
  var origin = String(e.request.header.get("Origin") || "")
  if (!/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(origin) ||
      !/^(127\.0\.0\.1|::1)$/.test(e.remoteIP())) {
    return e.json(403, { message: "仅支持在本机管理台内复制" })
  }
  var row = null
  try { row = $app.findRecordById("gw_keys", e.request.pathValue("id")) } catch (_) {}
  if (!row || !row.get("key")) return e.json(404, { message: "密钥不存在或已删除" })
  e.response.header().set("Cache-Control", "private, no-store")
  return e.json(200, { key: String(row.get("key")) })
})

// ---------------- GET /api/gw/keys（只回掩码） ----------------
routerAdd("GET", "/api/gw/keys", function (e) {
  try {
    e.response.header().set("Access-Control-Allow-Origin", "*")
    e.response.header().set("Access-Control-Allow-Headers", "Authorization, Content-Type")
    e.response.header().set("Access-Control-Allow-Methods", "GET, POST, PATCH, OPTIONS")

    function mask(k) {
      var s = String(k || "")
      if (s.length <= 4) return "••••"
      if (s.length <= 8) return s.slice(0, 2) + "…" + s.slice(-2)
      return s.slice(0, 4) + "…" + s.slice(-4)
    }

    var rows = []
    try { rows = $app.findRecordsByFilter("gw_keys", "", "id", 800, 0) } catch (_) { rows = [] }
    var origins = []
    try { origins = $app.findRecordsByFilter("gw_origins", "", "sort", 200, 0) } catch (_) {}
    var nameMap = {}
    for (var i = 0; i < origins.length; i++) nameMap[String(origins[i].id)] = origins[i].get("name")
    var out = []
    for (var k = 0; k < rows.length; k++) {
      var r = rows[k]
      var originId = String(r.get("origin") || "")
      out.push({
        id: String(r.id),
        originId: originId,
        originName: nameMap[originId] || "未知上游",
        masked: mask(r.get("key")),
        label: r.get("label") === r.get("key") ? "" : r.get("label") || "",
        enabled: r.get("enabled") !== false,
        req_count: Number(r.get("req_count")) || 0,
        fail_count: Number(r.get("fail_count")) || 0,
        last_used: r.get("last_used") || "",
      })
    }
    return e.json(200, { items: out })
  } catch (outerErr) {
    var outerMsg = String(outerErr && outerErr.message ? outerErr.message : outerErr)
    return e.json(500, { error: "keys_failed", message: outerMsg, fingerprint: "gw-keys" })
  }
})

// ---------------- POST /api/gw/origins/{id}/probe ----------------
routerAdd("POST", "/api/gw/origins/{id}/probe", function (e) {
  function nowMs() { return new Date().getTime() }
  function maskKey(k) {
    var s = String(k || "")
    if (s.length <= 4) return "••••"
    if (s.length <= 8) return s.slice(0, 2) + "…" + s.slice(-2)
    return s.slice(0, 4) + "…" + s.slice(-4)
  }
  function clip(s, max) {
    var t = String(s || "")
    if (t.length > max) return t.slice(0, max) + "…"
    return t
  }
  function looksLikeHtml(text) {
    var head = String(text || "").replace(/^\s+/, "").slice(0, 200).toLowerCase()
    if (!head) return false
    if (head.indexOf("<!doctype") === 0 || head.indexOf("<html") === 0 || head.indexOf("<head") === 0 || head.indexOf("<body") === 0) return true
    return head.indexOf("<") === 0 && (head.indexOf("<html") >= 0 || head.indexOf("<title") >= 0 || head.indexOf("<center") >= 0)
  }
  // 上游边缘网关（Azure Application Gateway / WAF / Nginx）的错误页抽成一句人话
  function htmlErrSummary(text) {
    var raw = String(text || "")
    var clean = function (value) { return String(value || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").replace(/^\s+|\s+$/g, "") }
    var title = raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i)
    var h1 = raw.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)
    var summary = clean(title ? title[1] : "") || clean(h1 ? h1[1] : "") || clean(raw).slice(0, 120)
    var tail = clean(raw.slice(-400))
    var extra = ""
    if (tail) {
      var idx = tail.toLowerCase().indexOf(summary.toLowerCase())
      if (idx >= 0) tail = (tail.slice(0, idx) + " " + tail.slice(idx + summary.length)).replace(/\s+/g, " ").replace(/^\s+|\s+$/g, "")
      if (tail) extra = tail.length > 80 ? tail.slice(-80) : tail
    }
    var out = summary + (extra ? " | " + extra : "")
    return out || "HTML 错误页"
  }
  function errMsgOf(text) {
    var s = String(text || "")
    if (looksLikeHtml(s)) return htmlErrSummary(s)
    try {
      var obj = JSON.parse(s)
      if (obj) {
        if (obj.error && typeof obj.error === "string") return obj.error
        if (obj.error && obj.error.message) return String(obj.error.message)
        if (obj.message) return String(obj.message)
      }
    } catch (_) {}
    return s.replace(/\s+/g, " ")
  }
  try {
    e.response.header().set("Access-Control-Allow-Origin", "*")
    e.response.header().set("Access-Control-Allow-Headers", "Authorization, Content-Type")
    e.response.header().set("Access-Control-Allow-Methods", "GET, POST, PATCH, OPTIONS")

    var originId = ""
    try {
      if (e.request && typeof e.request.pathValue === "function") originId = String(e.request.pathValue("id") || "")
    } catch (_) {}
    if (!originId) {
      try { if (typeof e.pathParam === "function") originId = String(e.pathParam("id") || "") } catch (_) {}
    }
    if (!originId) return e.json(400, { error: "missing_origin", message: "缺少上游标识", fingerprint: "gw-probe" })

    var origin = null
    try { origin = $app.findRecordById("gw_origins", originId) } catch (_) {}
    if (!origin) return e.json(404, { error: "not_found", message: "上游不存在", fingerprint: "gw-probe" })

    // 上游已停用：与节点测活保持一致，直接说明不发请求
    if (origin.get("enabled") === false) {
      return e.json(200, {
        ok: false, status: 0, elapsedMs: 0, error: "上游已停用",
        keys: [], models: [], modelCount: 0, modelsNote: "",
        summary: { total: 0, probed: 0, ok: 0, failed: 0, fastestMs: 0 }, truncated: false,
      })
    }

    var baseUrl = String(origin.get("base_url") || "").replace(/\/+$/, "")
    var baseHeaders = { "Content-Type": "application/json", "User-Agent": "curl/8.5.0" }
    var custom = origin.get("headers")
    if (custom && typeof custom === "object") {
      for (var hk in custom) {
        try { baseHeaders[hk] = String(custom[hk]) } catch (_) {}
      }
    }

    // 逐把测活：只读，不改任何密钥 / 节点的失败计数与封禁状态
    var keys = []
    try { keys = $app.findRecordsByFilter("gw_keys", "origin = {:o} && enabled = true", "id", 200, 0, { o: originId }) } catch (_) {}
    var totalKeys = keys.length
    var limit = 10
    var probedCount = totalKeys > limit ? limit : totalKeys

    var timeoutSec = Number(origin.get("timeout_sec")) || 12
    if (timeoutSec > 20) timeoutSec = 20
    if (timeoutSec < 1) timeoutSec = 1

    var keyResults = []
    var models = []
    var modelsKeyId = ""
    var modelsNote = ""
    var okCount = 0
    var failedCount = 0
    var fastestMs = 0
    var firstStatus = 0

    for (var i = 0; i < probedCount; i++) {
      var keyRec = keys[i]
      var keyVal = String(keyRec.get("key") || "")
      var headers = {}
      for (var hb in baseHeaders) headers[hb] = baseHeaders[hb]
      headers["Authorization"] = "Bearer " + keyVal

      var t0 = nowMs()
      var statusCode = 0
      var errText = ""
      var keyModels = []
      var quota = null
      try {
        var res = $http.send({ url: baseUrl + "/models", method: "GET", headers: headers, timeout: timeoutSec })
        statusCode = Number(res.statusCode) || 0
        var parsed = null
        try { parsed = (res.json && typeof res.json === "object") ? res.json : null } catch (_) {}
        var arr = null
        if (parsed) {
          if (parsed.data && parsed.data.length !== undefined) arr = parsed.data
          else if (parsed.models && parsed.models.length !== undefined) arr = parsed.models
          else if (parsed.length !== undefined) arr = parsed
        }
        if (arr) {
          for (var mi = 0; mi < arr.length; mi++) {
            var it = arr[mi]
            var mid = ""
            if (typeof it === "string") mid = it
            else if (it && it.id) mid = String(it.id)
            else if (it && it.name) mid = String(it.name)
            if (mid) keyModels.push(mid)
          }
        }
        if (origin.get("auto_remove_exhausted") === true) quota = require(__hooks + "/quota-pb.cjs").check($app, origin, keyRec, statusCode, String(res.raw || ""))
        if (quota) errText = quota.message
        else if (statusCode < 200 || statusCode >= 300 || looksLikeHtml(String(res.raw || ""))) {
          var bodyText = ""
          try { bodyText = String(res.raw || "") } catch (_) {}
          errText = "HTTP " + statusCode + " " + clip(errMsgOf(bodyText), 160)
        }
      } catch (err) {
        errText = clip(String(err && err.message ? err.message : err), 200)
      }
      var elapsedMs = nowMs() - t0
      var keyOk = !errText && statusCode >= 200 && statusCode < 300

      if (keyOk) {
        okCount++
        if (!firstStatus) firstStatus = statusCode
        if (!fastestMs || elapsedMs < fastestMs) fastestMs = elapsedMs
        if (!models.length && keyModels.length) {
          models = keyModels
          modelsKeyId = String(keyRec.id)
        }
        // 测活通过 = 这把钥匙是好的：失败计数归零
        if ((Number(keyRec.get("fail_count")) || 0) > 0) {
          keyRec.set("fail_count", 0)
          try { $app.save(keyRec) } catch (_) {}
        }
      } else {
        failedCount++
      }
      keyResults.push({
        keyId: String(keyRec.id),
        masked: maskKey(keyVal),
        ok: keyOk,
        status: statusCode,
        elapsedMs: elapsedMs,
        error: keyOk ? "" : errText || ("HTTP " + statusCode),
        removed: !!(quota && quota.removed),
      })
    }

    if (!totalKeys) modelsNote = "该上游没有启用的密钥，无法测活"
    else if (!models.length) modelsNote = "没有密钥成功返回可识别的 data 数组，可手填模型名"

    return e.json(200, {
      ok: okCount > 0,
      status: firstStatus,
      elapsedMs: fastestMs,
      modelCount: models.length,
      modelsKeyId: modelsKeyId,
      models: models,
      modelsNote: modelsNote,
      error: okCount > 0 ? "" : (totalKeys ? "所有测活的密钥都不通" : "该上游没有启用的密钥"),
      keys: keyResults,
      summary: { total: totalKeys, probed: probedCount, ok: okCount, failed: failedCount, fastestMs: fastestMs },
      truncated: totalKeys > limit,
    })
  } catch (outerErr) {
    var outerMsg = String(outerErr && outerErr.message ? outerErr.message : outerErr)
    try { $app.logger().error("gw probe failed", "err", outerMsg) } catch (_) {}
    return e.json(500, { error: "probe_failed", message: outerMsg, fingerprint: outerMsg.substring(0, 80) })
  }
})

// 对话测活不经过业务链路，也不更新密钥、节点或轮询状态。
routerAdd("POST", "/api/gw/origins/{id}/models/probe", function (e) {
  var probe = require(__hooks + "/model-probe.cjs")
  var input = e.requestInfo().body || {}
  var model = probe.modelName(input.model)
  if (!model) return e.json(400, { message: "请输入有效模型名（最多 200 字符）" })
  var id = e.request.pathValue("id")
  var origin
  try { origin = $app.findRecordById("gw_origins", id) } catch (_) { return e.json(404, { message: "上游不存在" }) }
  if (!origin.get("enabled")) return e.json(409, { message: "上游已停用" })
  var filter = "origin = {:origin} && enabled = true"
  var params = { origin: id }
  if (input.keyId) { filter += " && id = {:key}"; params.key = String(input.keyId) }
  var key = $app.findRecordsByFilter("gw_keys", filter, "id", 1, 0, params)[0]
  if (!key || !key.get("key")) return e.json(409, { message: "测活密钥不可用，请刷新上游配置" })
  var headers = { "content-type": "application/json", "user-agent": "curl/8.5.0" }
  var custom = origin.get("headers") || {}
  for (var name in custom) headers[name.toLowerCase()] = String(custom[name])
  headers.authorization = "Bearer " + key.get("key")
  var start = Date.now()
  var status = 0
  var error
  try {
    var reply = $http.send({
      url: String(origin.get("base_url")).replace(/\/+$/, "") + "/chat/completions",
      method: "POST", headers: headers, body: probe.probeBody(model),
      timeout: Math.min(20, Math.max(1, Number(origin.get("timeout_sec")) || 20)),
    })
    status = reply.statusCode
    error = probe.probeError(status, String(reply.raw || ""))
  } catch (_) { error = "连接上游失败或超时" }
  return e.json(200, { ok: !error, status: status, elapsedMs: Date.now() - start, error: error })
})

// ---------------- POST /api/gw/nodes/{id}/probe（单节点测活） ----------------
// 手动体检：无视封禁状态，直接对该节点发一次最小请求，返回耗时与结果。
routerAdd("POST", "/api/gw/nodes/{id}/probe", function (e) {
  function nowMs() { return new Date().getTime() }
  function maskKey(k) {
    var s = String(k || "")
    if (s.length <= 4) return "••••"
    if (s.length <= 8) return s.slice(0, 2) + "…" + s.slice(-2)
    return s.slice(0, 4) + "…" + s.slice(-4)
  }
  function clip(s, max) {
    var t = String(s || "")
    if (t.length > max) return t.slice(0, max) + "…"
    return t
  }
  function looksLikeHtml(text) {
    var head = String(text || "").replace(/^\s+/, "").slice(0, 200).toLowerCase()
    if (!head) return false
    if (head.indexOf("<!doctype") === 0 || head.indexOf("<html") === 0 || head.indexOf("<head") === 0 || head.indexOf("<body") === 0) return true
    return head.indexOf("<") === 0 && (head.indexOf("<html") >= 0 || head.indexOf("<title") >= 0 || head.indexOf("<center") >= 0)
  }
  // 上游边缘网关（Azure Application Gateway / WAF / Nginx）的错误页抽成一句人话
  function htmlErrSummary(text) {
    var raw = String(text || "")
    var clean = function (value) { return String(value || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").replace(/^\s+|\s+$/g, "") }
    var title = raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i)
    var h1 = raw.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)
    var summary = clean(title ? title[1] : "") || clean(h1 ? h1[1] : "") || clean(raw).slice(0, 120)
    var tail = clean(raw.slice(-400))
    var extra = ""
    if (tail) {
      var idx = tail.toLowerCase().indexOf(summary.toLowerCase())
      if (idx >= 0) tail = (tail.slice(0, idx) + " " + tail.slice(idx + summary.length)).replace(/\s+/g, " ").replace(/^\s+|\s+$/g, "")
      if (tail) extra = tail.length > 80 ? tail.slice(-80) : tail
    }
    var out = summary + (extra ? " | " + extra : "")
    return out || "HTML 错误页"
  }
  function errMsgOf(text) {
    var s = String(text || "")
    if (looksLikeHtml(s)) return htmlErrSummary(s)
    try {
      var obj = JSON.parse(s)
      if (obj) {
        if (obj.error && typeof obj.error === "string") return obj.error
        if (obj.error && obj.error.message) return String(obj.error.message)
        if (obj.message) return String(obj.message)
      }
    } catch (_) {}
    return s.replace(/\s+/g, " ")
  }
  try {
    e.response.header().set("Access-Control-Allow-Origin", "*")
    e.response.header().set("Access-Control-Allow-Headers", "Authorization, Content-Type")
    e.response.header().set("Access-Control-Allow-Methods", "GET, POST, PATCH, OPTIONS")

    var nodeId = ""
    try {
      if (e.request && typeof e.request.pathValue === "function") nodeId = String(e.request.pathValue("id") || "")
    } catch (_) {}
    if (!nodeId) return e.json(400, { error: "missing_node", message: "缺少节点标识", fingerprint: "gw-node-probe" })

    var node = null
    try { node = $app.findRecordById("gw_chain_nodes", nodeId) } catch (_) {}
    if (!node) return e.json(404, { error: "not_found", message: "节点不存在", fingerprint: "gw-node-probe" })

    var originId = String(node.get("origin") || "")
    var model = String(node.get("model") || "")
    var origin = null
    try { origin = $app.findRecordById("gw_origins", originId) } catch (_) {}
    if (!origin) return e.json(404, { error: "not_found", message: "节点所属上游不存在", fingerprint: "gw-node-probe" })
    var originName = String(origin.get("name") || "")
    if (origin.get("enabled") === false) {
      return e.json(200, {
        ok: false, model: model, origin: originName, error: "上游已停用",
        keys: [], summary: { total: 0, probed: 0, ok: 0, failed: 0, fastestMs: 0 }, truncated: false,
      })
    }

    var baseUrl = String(origin.get("base_url") || "").replace(/\/+$/, "")
    var baseHeaders = { "Content-Type": "application/json", "User-Agent": "curl/8.5.0" }
    var custom = origin.get("headers")
    if (custom && typeof custom === "object") {
      for (var hk in custom) {
        try { baseHeaders[hk] = String(custom[hk]) } catch (_) {}
      }
    }

    // 逐把测活：每把钥匙用该节点的模型发一次最小 chat/completions，只读不上计数
    var keys = []
    try { keys = $app.findRecordsByFilter("gw_keys", "origin = {:o} && enabled = true", "id", 200, 0, { o: originId }) } catch (_) {}
    var totalKeys = keys.length
    var limit = 10
    var probedCount = totalKeys > limit ? limit : totalKeys

    var timeoutSec = Number(origin.get("timeout_sec")) || 20
    if (timeoutSec > 20) timeoutSec = 20
    if (timeoutSec < 1) timeoutSec = 1

    var payload = {
      model: model,
      messages: [{ role: "user", content: "ping" }],
      max_tokens: 8,
      stream: false,
    }

    var keyResults = []
    var okCount = 0
    var failedCount = 0
    var fastestMs = 0
    var firstStatus = 0

    for (var i = 0; i < probedCount; i++) {
      var keyRec = keys[i]
      var keyVal = String(keyRec.get("key") || "")
      var headers = {}
      for (var hb in baseHeaders) headers[hb] = baseHeaders[hb]
      headers["Authorization"] = "Bearer " + keyVal

      var t0 = nowMs()
      var statusCode = 0
      var errText = ""
      var quota = null
      try {
        var res = $http.send({
          url: baseUrl + "/chat/completions",
          method: "POST",
          headers: headers,
          body: JSON.stringify(payload),
          timeout: timeoutSec,
        })
        statusCode = Number(res.statusCode) || 0
        if (origin.get("auto_remove_exhausted") === true) quota = require(__hooks + "/quota-pb.cjs").check($app, origin, keyRec, statusCode, String(res.raw || ""))
        if (quota) errText = quota.message
        else if (statusCode < 200 || statusCode >= 300 || looksLikeHtml(String(res.raw || ""))) {
          var bodyText = ""
          try { bodyText = String(res.raw || "") } catch (_) {}
          errText = "HTTP " + statusCode + " " + clip(errMsgOf(bodyText), 160)
        }
      } catch (err) {
        errText = clip(String(err && err.message ? err.message : err), 200)
      }
      var elapsedMs = nowMs() - t0
      var keyOk = !errText && statusCode >= 200 && statusCode < 300
      if (keyOk) {
        okCount++
        if (!firstStatus) firstStatus = statusCode
        if (!fastestMs || elapsedMs < fastestMs) fastestMs = elapsedMs
        // 测活通过 = 这把钥匙是好的：失败计数归零
        if ((Number(keyRec.get("fail_count")) || 0) > 0) {
          keyRec.set("fail_count", 0)
          try { $app.save(keyRec) } catch (_) {}
        }
      } else {
        failedCount++
      }
      keyResults.push({
        keyId: String(keyRec.id),
        masked: maskKey(keyVal),
        ok: keyOk,
        status: statusCode,
        elapsedMs: elapsedMs,
        error: keyOk ? "" : errText || ("HTTP " + statusCode),
        removed: !!(quota && quota.removed),
      })
    }

    // 测活通过 = 人工确认节点是活的：顺手解除封禁、清掉失败计数
    var banCleared = false
    if (okCount > 0) {
      var wasBanned = String(node.get("banned_until") || "") !== ""
      var wasCooling = parseMs(node.get("cooldown_until")) > nowMs()
      var hadFail = (Number(node.get("fail_count")) || 0) > 0
      if (wasBanned || wasCooling || hadFail) {
        node.set("banned_until", "")
        node.set("cooldown_until", "")
        node.set("fail_count", 0)
        node.set("ban_count", 0)
        node.set("last_error", "")
        try {
          $app.save(node)
          banCleared = true
        } catch (_) {}
      }
    }

    return e.json(200, {
      ok: okCount > 0,
      status: firstStatus,
      elapsedMs: fastestMs,
      model: model,
      origin: originName,
      error: okCount > 0 ? "" : (totalKeys ? "该模型下所有测活的密钥都不通" : "上游没有启用的密钥"),
      keys: keyResults,
      summary: { total: totalKeys, probed: probedCount, ok: okCount, failed: failedCount, fastestMs: fastestMs },
      truncated: totalKeys > limit,
      banCleared: banCleared,
    })
  } catch (outerErr) {
    var outerMsg = String(outerErr && outerErr.message ? outerErr.message : outerErr)
    try { $app.logger().error("gw node probe failed", "err", outerMsg) } catch (_) {}
    return e.json(500, { error: "probe_failed", message: outerMsg, fingerprint: outerMsg.substring(0, 80) })
  }
})

// ---------------- POST /api/gw/upload（测试台附件上传） ----------------
// 浏览器 FormData 二进制直传；落盘到 <pb_data>/../pb_public/gw_uploads/，文件名强制重命名。
routerAdd("POST", "/api/gw/upload", function (e) {
  try {
    e.response.header().set("Access-Control-Allow-Origin", "*")
    e.response.header().set("Access-Control-Allow-Headers", "Authorization, Content-Type")
    e.response.header().set("Access-Control-Allow-Methods", "GET, POST, PATCH, OPTIONS")

    var MAX_BYTES = 4 * 1024 * 1024
    var ALLOWED_EXT = [
      "png", "jpg", "jpeg", "gif", "webp", "bmp", "svg",
      "txt", "md", "markdown", "json", "csv", "log", "yml", "yaml", "xml",
      "html", "htm", "css", "js", "jsx", "ts", "tsx", "py", "go", "java",
      "c", "h", "cpp", "sh", "sql", "ini", "conf",
      "pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx"
    ]
    function bad(status, code, message) {
      return e.json(status, { error: code, message: message, fingerprint: "gw-upload" })
    }

    try { e.request.parseMultipartForm(16 << 20) } catch (_) {}
    var mf = e.request.multipartForm
    var files = mf && mf.file ? mf.file["file"] : null
    if (!files || !files.length) return bad(400, "invalid_upload", "请使用 multipart/form-data 上传 file 字段")
    var fh = files[0]
    var originalName = String(fh.filename || "")
    var declaredSize = Number(fh.size) || 0
    if (declaredSize > MAX_BYTES) return bad(413, "file_too_large", "单个文件不能超过 4MB")

    var ext = ""
    var dot = originalName.lastIndexOf(".")
    if (dot >= 0 && dot < originalName.length - 1) ext = originalName.slice(dot + 1).toLowerCase()
    if (!ext || ALLOWED_EXT.indexOf(ext) < 0) {
      return bad(400, "unsupported_type", "不支持的文件类型：" + (ext ? "." + ext : "无扩展名"))
    }

    var rand = Math.random().toString(36).slice(2, 10)
    var safeName = "gw_" + new Date().getTime().toString(36) + "_" + rand + "." + ext
    var publicDir = $app.dataDir() + "/../pb_public"
    try {
      $os.mkdirAll(publicDir + "/gw_uploads", 0o755)
    } catch (_) {}
    var fsys = null
    try {
      fsys = $filesystem.local(publicDir)
      fsys.uploadMultipart(fh, "gw_uploads/" + safeName)
    } catch (writeErr) {
      var writeMsg = String(writeErr && writeErr.message ? writeErr.message : writeErr)
      try { $app.logger().error("gw upload write failed", "err", writeMsg) } catch (_) {}
      return e.json(500, { error: "upload_write_failed", message: writeMsg, fingerprint: "gw-upload-write" })
    } finally {
      if (fsys) {
        try { fsys.close() } catch (_) {}
      }
    }

    var info = e.requestInfo()
    var h = info.headers || {}
    var proto = String(h["x_forwarded_proto"] || "http")
    var reqHost = ""
    try { reqHost = String(e.request.host || "") } catch (_) { reqHost = "" }
    var host = String(h["x_forwarded_host"] || h["host"] || reqHost || "")
    if (host.indexOf(",") >= 0) host = String(host.split(",")[0]).replace(/^\s+|\s+$/g, "")
    var path = "/gw_uploads/" + safeName
    var url = host ? proto + "://" + host + path : path

    return e.json(200, {
      ok: true,
      name: safeName,
      originalName: originalName,
      size: declaredSize,
      path: path,
      url: url,
    })
  } catch (outerErr) {
    var outerMsg = String(outerErr && outerErr.message ? outerErr.message : outerErr)
    try { $app.logger().error("gw upload failed", "err", outerMsg) } catch (_) {}
    return e.json(500, { error: "upload_failed", message: outerMsg, fingerprint: "gw-upload" })
  }
})

// ---------------- POST /api/gw/test（测试台逐跳明细） ----------------
routerAdd("POST", "/api/gw/test", function (e) {
  try {
    e.response.header().set("Access-Control-Allow-Origin", "*")
    e.response.header().set("Access-Control-Allow-Headers", "Authorization, Content-Type")
    e.response.header().set("Access-Control-Allow-Methods", "GET, POST, PATCH, OPTIONS")

    function nowMs() { return new Date().getTime() }
    function parseMs(v) {
      if (!v) return 0
      var t = new Date(v).getTime()
      if (isNaN(t)) return 0
      return t
    }
    function fmtRemain(ms) {
      if (ms < 0) ms = 0
      var total = Math.ceil(ms / 1000)
      var mm = Math.floor(total / 60)
      var ss = total % 60
      return (mm < 10 ? "0" + mm : "" + mm) + ":" + (ss < 10 ? "0" + ss : "" + ss)
    }
    function looksLikeHtml(text) {
      var head = String(text || "").replace(/^\s+/, "").slice(0, 200).toLowerCase()
      if (!head) return false
      if (head.indexOf("<!doctype") === 0 || head.indexOf("<html") === 0 || head.indexOf("<head") === 0 || head.indexOf("<body") === 0) return true
      return head.indexOf("<") === 0 && (head.indexOf("<html") >= 0 || head.indexOf("<title") >= 0 || head.indexOf("<center") >= 0)
    }
    function htmlErrSummary(text) {
      var raw = String(text || "")
      var clean = function (value) { return String(value || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").replace(/^\s+|\s+$/g, "") }
      var title = raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i)
      var h1 = raw.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)
      var summary = clean(title ? title[1] : "") || clean(h1 ? h1[1] : "") || clean(raw).slice(0, 120)
      var tail = clean(raw.slice(-400))
      var extra = ""
      if (tail) {
        var idx = tail.toLowerCase().indexOf(summary.toLowerCase())
        if (idx >= 0) tail = (tail.slice(0, idx) + " " + tail.slice(idx + summary.length)).replace(/\s+/g, " ").replace(/^\s+|\s+$/g, "")
        if (tail) extra = tail.length > 80 ? tail.slice(-80) : tail
      }
      var out = summary + (extra ? " | " + extra : "")
      return out || "HTML 错误页"
    }
    function errMsgOf(text) {
      var s = String(text || "")
      if (looksLikeHtml(s)) return htmlErrSummary(s)
      try {
        var obj = JSON.parse(s)
        if (obj) {
          if (obj.error && typeof obj.error === "string") return obj.error
          if (obj.error && obj.error.message) return String(obj.error.message)
          if (obj.message) return String(obj.message)
        }
      } catch (_) {}
      return s.replace(/\s+/g, " ")
    }
    function clip(s, max) {
      var t = String(s || "")
      if (t.length > max) return t.slice(0, max) + "…"
      return t
    }
    function getSettings() {
      var rows = []
      try { rows = $app.findRecordsByFilter("gw_settings", "", "id", 1, 0) } catch (_) { rows = [] }
      if (rows.length > 0) return rows[0]
      var rec = new Record($app.findCollectionByNameOrId("gw_settings"))
      rec.set("failed_threshold", 3)
      rec.set("base_ban_sec", 60)
      rec.set("ban_multiplier", 2)
      rec.set("max_ban_sec", 1800)
      rec.set("cooldown_sec", 15)
      rec.set("reset_on_success", true)
      rec.set("node_timeout_sec", 30)
      rec.set("max_attempts", 8)
      rec.set("failover_enabled", true)
      rec.set("key_rotation", true)
      rec.set("stream_enabled", true)
      rec.set("gateway_key", "")
      $app.save(rec)
      return rec
    }
    function applyFailure(node, reason, threshold, baseBan, mult, maxBan, cooldownSec) {
      var fc = (Number(node.get("fail_count")) || 0) + 1
      node.set("fail_count", fc)
      node.set("fail_total", (Number(node.get("fail_total")) || 0) + 1)
      node.set("last_error", clip(reason, 480))
      if (fc >= threshold) {
        var bc = (Number(node.get("ban_count")) || 0) + 1
        var dur = baseBan * Math.pow(mult, bc - 1)
        if (dur > maxBan) dur = maxBan
        if (dur < 1) dur = 1
        node.set("ban_count", bc)
        node.set("banned_until", new Date(nowMs() + dur * 1000).toISOString())
        node.set("fail_count", 0)
        node.set("cooldown_until", "")
      } else if (Number(cooldownSec) > 0) {
        node.set("cooldown_until", new Date(nowMs() + Number(cooldownSec) * 1000).toISOString())
      } else {
        node.set("cooldown_until", "")
      }
      $app.save(node)
    }
    function applySuccess(node, resetOnOk) {
      node.set("ok_count", (Number(node.get("ok_count")) || 0) + 1)
      node.set("last_error", "")
      node.set("banned_until", "")
      node.set("cooldown_until", "")
      if (resetOnOk) {
        node.set("fail_count", 0)
        node.set("ban_count", 0)
      }
      $app.save(node)
    }
    // 上传件是本机文件，远端模型拉不到这个地址 → 出站前统一换成 base64 内联
    var gwUploadDir = String($app.dataDir()) + "/../pb_public/gw_uploads/"
    var gwB64Chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
    var gwInlineCache = {}
    function gwImageExt(name) {
      var dot = String(name || "").lastIndexOf(".")
      if (dot < 0) return ""
      var ext = String(name).slice(dot + 1).toLowerCase()
      if (["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg"].indexOf(ext) < 0) return ""
      return ext
    }
    function gwMimeOf(ext) {
      if (ext === "jpg" || ext === "jpeg") return "image/jpeg"
      if (ext === "svg") return "image/svg+xml"
      if (ext === "bmp") return "image/bmp"
      return "image/" + ext
    }
    function gwUploadNameOf(s) {
      var t = String(s || "")
      var marker = "/gw_uploads/"
      var idx = t.indexOf(marker)
      if (idx < 0) return ""
      var name = t.slice(idx + marker.length)
      var q = name.indexOf("?")
      if (q >= 0) name = name.slice(0, q)
      var h = name.indexOf("#")
      if (h >= 0) name = name.slice(0, h)
      name = name.replace(/[^A-Za-z0-9_.-]/g, "")
      if (!name || name.indexOf("..") >= 0) return ""
      if (!gwImageExt(name)) return ""
      return name
    }
    function gwBase64OfFile(filePath) {
      var bytes = $os.readFile(filePath)
      var L = bytes.length
      var parts = []
      var i = 0
      while (i + 2 < L) {
        var c1 = bytes[i], c2 = bytes[i + 1], c3 = bytes[i + 2]
        i += 3
        parts.push(String.fromCharCode(
          gwB64Chars.charCodeAt(c1 >> 2),
          gwB64Chars.charCodeAt(((c1 & 3) << 4) | (c2 >> 4)),
          gwB64Chars.charCodeAt(((c2 & 15) << 2) | (c3 >> 6)),
          gwB64Chars.charCodeAt(c3 & 63)))
      }
      var rest = L - i
      if (rest === 1) {
        var a = bytes[i]
        parts.push(String.fromCharCode(gwB64Chars.charCodeAt(a >> 2), gwB64Chars.charCodeAt((a & 3) << 4), 61, 61))
      } else if (rest === 2) {
        var b1 = bytes[i], b2 = bytes[i + 1]
        parts.push(String.fromCharCode(gwB64Chars.charCodeAt(b1 >> 2), gwB64Chars.charCodeAt(((b1 & 3) << 4) | (b2 >> 4)), gwB64Chars.charCodeAt((b2 & 15) << 2), 61))
      }
      return parts.join("")
    }
    function gwDataUrlOf(name) {
      if (gwInlineCache[name]) return gwInlineCache[name]
      var url = ""
      try {
        var b64 = gwBase64OfFile(gwUploadDir + name)
        url = "data:" + gwMimeOf(gwImageExt(name)) + ";base64," + b64
      } catch (readErr) {
        return ""
      }
      gwInlineCache[name] = url
      return url
    }
    function gwHasImage(val, depth) {
      if (!val || depth > 6) return false
      if (typeof val !== "object") return false
      if (val.type === "image_url" || val.type === "input_image" || val.image_url) return true
      if (typeof val.length === "number") {
        for (var ii = 0; ii < val.length; ii++) {
          if (gwHasImage(val[ii], depth + 1)) return true
        }
        return false
      }
      for (var ik in val) {
        if (gwHasImage(val[ik], depth + 1)) return true
      }
      return false
    }
    function gwInlineMedia(val, depth) {
      if (depth > 8) return val
      if (typeof val === "string") {
        if (val.indexOf("/gw_uploads/") < 0) return val
        var name = gwUploadNameOf(val)
        if (!name) return val
        var inline = gwDataUrlOf(name)
        return inline || val
      }
      if (val && typeof val === "object") {
        if (typeof val.length === "number") {
          for (var ai = 0; ai < val.length; ai++) val[ai] = gwInlineMedia(val[ai], depth + 1)
          return val
        }
        for (var ak in val) {
          try { val[ak] = gwInlineMedia(val[ak], depth + 1) } catch (_) {}
        }
        return val
      }
      return val
    }

    function sseToText(raw) {
      var text = String(raw || "")
      var out = ""
      var lines = text.split("\n")
      for (var i = 0; i < lines.length; i++) {
        var line = String(lines[i] || "").replace(/^\s+/, "").replace(/\s+$/, "")
        if (line.indexOf("data:") !== 0) continue
        var payload = line.slice(5).replace(/^\s+/, "")
        if (!payload || payload === "[DONE]") continue
        try {
          var obj = JSON.parse(payload)
          if (obj && obj.choices && obj.choices[0]) {
            var ch = obj.choices[0]
            if (ch.delta && typeof ch.delta.content === "string") out += ch.delta.content
            else if (ch.message && typeof ch.message.content === "string") out += ch.message.content
            else if (typeof ch.text === "string") out += ch.text
          }
        } catch (_) {}
      }
      return out
    }

    var info = e.requestInfo()
    var body = info.body || {}
    var prompt = String(body.prompt || "").trim()
    var chainId = String(body.chain_id || "")
    var wantStream = body.stream === true
    // 多模态：body.content 是 OpenAI 内容块数组（[{type:"text"},{type:"image_url"}]），原样作为 user 消息 content。
    var userContent = prompt
    var hasContentArray = false
    if (body.content && typeof body.content === "object" && typeof body.content.length === "number" && body.content.length > 0) {
      userContent = body.content
      hasContentArray = true
    }
    if (!hasContentArray && !prompt) {
      return e.json(400, { error: "missing_prompt", message: "请输入要发送的内容", fingerprint: "gw-test" })
    }
    if (hasContentArray) userContent = gwInlineMedia(userContent, 0)
    // 带图片的请求只走「支持图片」的节点（对应上游模型的视觉能力）
    var requestHasImage = gwHasImage(userContent, 0)
    var skippedNoVision = 0
    var upstreamTried = false

    var st = getSettings()
    var threshold = Number(st.get("failed_threshold")) || 3
    var baseBan = Number(st.get("base_ban_sec")) || 60
    var mult = Number(st.get("ban_multiplier")) || 2
    var maxBan = Number(st.get("max_ban_sec")) || 1800
    var cooldownSec = Number(st.get("cooldown_sec"))
    if (isNaN(cooldownSec) || cooldownSec <= 0) cooldownSec = 15
    var resetOnOk = st.get("reset_on_success") !== false
    var nodeTimeout = Number(st.get("node_timeout_sec")) || 30
    var maxAttempts = Number(st.get("max_attempts")) || 8
    var failover = st.get("failover_enabled") !== false
    var rotation = st.get("key_rotation") !== false
    var streamEnabled = st.get("stream_enabled") !== false
    wantStream = wantStream && streamEnabled

    var nodes = []
    try { nodes = $app.findRecordsByFilter("gw_chain_nodes", "chain_id = {:c}", "position", 100, 0, { c: chainId }) } catch (_) { nodes = [] }
    if (!nodes.length) {
      return e.json(400, { error: "empty_chain", message: "这条链路还没有节点", fingerprint: "gw-test", jumps: [] })
    }

    // ---- 密钥级故障转移（与 /api/gw/v1/{path...} 回调保持同一套语义）----
    // 单节点内逐把尝试密钥：轮询开 → 从游标起；轮询关 → 从第 1 把起。
    function orderedEnabledKeys(originId, rotationOn) {
      var keys = []
      try { keys = $app.findRecordsByFilter("gw_keys", "origin = {:o} && enabled = true", "id", 50, 0, { o: originId }) } catch (_) {}
      if (!keys.length) return { list: [], start: 0 }
      if (!rotationOn) return { list: keys, start: 0 }
      var allKeys = []
      try { allKeys = $app.findRecordsByFilter("gw_keys", "origin = {:o}", "id", 200, 0, { o: originId }) } catch (_) {}
      var usedTotal = 0
      for (var uz = 0; uz < allKeys.length; uz++) usedTotal += Number(allKeys[uz].get("req_count")) || 0
      var start = usedTotal % keys.length
      var ordered = []
      for (var uk = 0; uk < keys.length; uk++) ordered.push(keys[(start + uk) % keys.length])
      return { list: ordered, start: start }
    }

    var jumps = []
    var okFlag = false
    var content = ""
    var attempts = 0       // 上游请求总次数（= 实际试过的密钥数）
    var nodeAttempts = 0   // 已尝试的节点数（受 max_attempts 约束）
    var allFaultsAreRateLimit = true   // 直到出现一次非 429 的故障才置 false
    var startedAt = nowMs()

    // 正常节点优先，冷却中的节点挪到最后（仅在其他节点都不可用时兜底尝试）
    var attemptNodes = (function (list) {
      var nowRef = nowMs()
      var preferred = []
      var coolingList = []
      for (var on = 0; on < list.length; on++) {
        var cdUntil = parseMs(list[on].get("cooldown_until"))
        if (cdUntil > nowRef) coolingList.push({ node: list[on], until: cdUntil })
        else preferred.push(list[on])
      }
      coolingList.sort(function (a, b) { return a.until - b.until })
      for (var oc = 0; oc < coolingList.length; oc++) preferred.push(coolingList[oc].node)
      return preferred
    })(nodes)

    for (var i = 0; i < attemptNodes.length; i++) {
      if (nodeAttempts >= maxAttempts) break
      var node = attemptNodes[i]
      if (node.get("enabled") === false) continue
      // 这个节点的模型没标「支持图片」→ 带图请求直接跳过，不计失败
      if (requestHasImage && node.get("vision") === false) {
        skippedNoVision++
        jumps.push({
          node: node.get("model"), nodeId: String(node.id), origin: "", keyIndex: -1,
          ok: false, status: 0, elapsedMs: 0, skipped: true, error: "跳过（不支持图片）",
        })
        continue
      }
      var untilMs = parseMs(node.get("banned_until"))
      if (untilMs > nowMs()) {
        jumps.push({
          node: node.get("model"), nodeId: String(node.id), origin: "", keyIndex: -1,
          ok: false, status: 0, elapsedMs: 0, skipped: true,
          error: "已跳过（封禁剩余 " + fmtRemain(untilMs - nowMs()) + "）",
        })
        continue
      }
      var originId = String(node.get("origin") || "")
      var origin = null
      try { origin = $app.findRecordById("gw_origins", originId) } catch (_) {}
      if (!origin || origin.get("enabled") === false) {
        jumps.push({
          node: node.get("model"), nodeId: String(node.id), origin: "", keyIndex: -1,
          ok: false, status: 0, elapsedMs: 0, skipped: true, error: "上游已停用",
        })
        continue
      }
      var originName = String(origin.get("name") || "未知上游")
      var nodeModel = String(node.get("model") || "")

      var keyOrder = orderedEnabledKeys(originId, rotation)
      var ordered = keyOrder.list
      if (!ordered.length) {
        nodeAttempts++
        attempts++
        var noKeyErr = "上游 " + originName + " 没有可用密钥"
        // 没有可用密钥属于配置状态，不是上游故障：不累计失败、不封禁
        jumps.push({
          node: nodeModel, nodeId: String(node.id), origin: originName, keyIndex: -1,
          ok: false, status: 0, elapsedMs: 0, skipped: false, error: noKeyErr,
        })
        if (!failover) break
        continue
      }

      var baseUrl = String(origin.get("base_url") || "").replace(/\/+$/, "")
      var baseHeaders = { "Content-Type": "application/json", "User-Agent": "curl/8.5.0" }
      var custom = origin.get("headers")
      if (custom && typeof custom === "object") {
        for (var hk in custom) {
          try { baseHeaders[hk] = String(custom[hk]) } catch (_) {}
        }
      }

      var payload = {
        model: nodeModel,
        messages: [{ role: "user", content: userContent }],
        stream: wantStream,
        max_tokens: 512,
      }

      var tSec = Number(origin.get("timeout_sec")) || nodeTimeout
      if (tSec < 1) tSec = 1

      var nodeOk = false
      var keysTriedThisNode = 0
      var nodeLastReason = ""
      var nodeInfrFault = false
      var nodeRejected = false

      // 每把钥匙只试一次：总尝试上限 = 该节点启用密钥数 × 1
      for (var ki = 0; ki < ordered.length; ki++) {
        var keyRec = ordered[ki]
        var poolIndex = ((keyOrder.start + ki) % ordered.length) + 1
        var keyVal = String(keyRec.get("key") || "")
        var headers = {}
        for (var hb in baseHeaders) headers[hb] = baseHeaders[hb]
        headers["Authorization"] = "Bearer " + keyVal

        var t0 = nowMs()
        var statusCode = 0
        var respText = ""
        var netErr = ""
        try {
          upstreamTried = true
          var res = $http.send({ url: baseUrl + "/chat/completions", method: "POST", headers: headers, body: JSON.stringify(payload), timeout: tSec })
          statusCode = Number(res.statusCode) || 0
          try { respText = String(res.raw || "") } catch (_) {}
        } catch (err) {
          netErr = String(err && err.message ? err.message : err)
        }
        var hopMs = nowMs() - t0
        attempts++
        keysTriedThisNode++

        var quota = !netErr && origin.get("auto_remove_exhausted") === true &&
          require(__hooks + "/quota-pb.cjs").check($app, origin, keyRec, statusCode, respText)
        if (quota) {
          nodeLastReason = quota.message
          jumps.push({ node: nodeModel, nodeId: String(node.id), origin: originName, keyIndex: poolIndex,
            ok: false, status: statusCode, elapsedMs: hopMs, skipped: false, error: quota.message })
          continue
        }
        var htmlPage = !netErr && looksLikeHtml(respText)
        var hopOk = !netErr && !htmlPage && statusCode >= 200 && statusCode < 300
        if (hopOk) {
          var hopContent = ""
          if (wantStream && respText.indexOf("data:") >= 0) hopContent = sseToText(respText)
          if (!hopContent) {
            try {
              var parsed = JSON.parse(respText)
              if (parsed && parsed.choices && parsed.choices[0]) {
                var msg0 = parsed.choices[0].message
                if (msg0) hopContent = String(msg0.content || "")
                else if (typeof parsed.choices[0].text === "string") hopContent = parsed.choices[0].text
                // 有些模型把内容全放进 reasoning，content 为空
                if (!hopContent && msg0 && msg0.reasoning) hopContent = String(msg0.reasoning)
              }
            } catch (_) {}
          }
          if (!hopContent) hopContent = clip(respText, 2000)

          // 成功的这把：req_count +1、fail_count 归零
          keyRec.set("req_count", (Number(keyRec.get("req_count")) || 0) + 1)
          keyRec.set("fail_count", 0)
          keyRec.set("last_used", new Date().toISOString())
          try { $app.save(keyRec) } catch (_) {}
          applySuccess(node, resetOnOk)
          if (!content) content = hopContent
          jumps.push({
            node: nodeModel, nodeId: String(node.id), origin: originName, keyIndex: poolIndex,
            ok: true, status: statusCode, elapsedMs: hopMs, skipped: false, error: "",
          })
          okFlag = true
          nodeOk = true
          break
        }

        // 请求本身的问题（400/404/413/422…）不是钥匙也不是上游的锅：不记失败、不封禁
        // 403 但响应是 HTML（Azure Application Gateway / WAF 错误页）= 上游入口层拦截：
        // 这是上游故障，换下一个节点并让节点冷却，绝不把 HTML 抛给调用方
        var edgeBlocked = htmlPage && (statusCode === 403 || (statusCode >= 200 && statusCode < 300))
        var isAuthFault = statusCode === 401 || (statusCode === 403 && !edgeBlocked)
        var isClientFault = !netErr && !isAuthFault && !edgeBlocked && statusCode >= 400 && statusCode < 500 &&
          statusCode !== 429 && statusCode !== 408
        if (isClientFault) {
          var rejectText = "HTTP " + statusCode + " " + clip(errMsgOf(respText), 160)
          nodeLastReason = rejectText
          nodeRejected = true
          jumps.push({
            node: nodeModel, nodeId: String(node.id), origin: originName, keyIndex: poolIndex,
            ok: false, status: statusCode, elapsedMs: hopMs, skipped: false, error: rejectText,
          })
          break
        }
        if (!isAuthFault || edgeBlocked) nodeInfrFault = true
        // 失败的这把：独立记 fail_count，不影响节点级失败计数；边缘网关拦截不怪钥匙
        if (!edgeBlocked) {
          keyRec.set("fail_count", (Number(keyRec.get("fail_count")) || 0) + 1)
          keyRec.set("last_used", new Date().toISOString())
          try { $app.save(keyRec) } catch (_) {}
        }
        var reason = netErr ? clip(netErr, 180) : "HTTP " + statusCode + " " + clip(errMsgOf(respText), 160)
        nodeLastReason = reason
        jumps.push({
          node: nodeModel, nodeId: String(node.id), origin: originName, keyIndex: poolIndex,
          ok: false, status: statusCode, elapsedMs: hopMs, skipped: false, error: reason,
        })
        if (edgeBlocked) break
      }

      if (nodeOk) break

      // 该节点所有启用密钥都不通 → 仅在这里累加一次节点失败
      nodeAttempts++
      var nodeTries = []
      for (var jn = 0; jn < jumps.length; jn++) {
        if (String(jumps[jn].nodeId) === String(node.id) && jumps[jn].keyIndex > 0) nodeTries.push(jumps[jn])
      }
      var sameKeyErr = nodeTries.length > 1
      var firstKeyErr = nodeTries.length ? String(nodeTries[0].error || "") : ""
      for (var jk = 0; jk < nodeTries.length; jk++) {
        if (String(nodeTries[jk].error || "") !== firstKeyErr) sameKeyErr = false
      }
      var nodeFailReason = nodeRejected || (sameKeyErr && firstKeyErr.indexOf("HTTP ") === 0)
        ? "上游拒绝：" + (nodeRejected ? nodeLastReason : firstKeyErr)
        : "所有 " + keysTriedThisNode + " 把密钥失败：" + nodeLastReason
      // 只有网络/5xx/限流才计入节点失败；请求被拒、钥匙失效一律不算，避免误封
      if (nodeInfrFault) applyFailure(node, nodeFailReason, threshold, baseBan, mult, maxBan, cooldownSec)
      if (!failover) break
    }

    // 冷却中且这轮没轮到的节点，补一条跳过说明，方便核对策略
    for (var cn = 0; cn < nodes.length; cn++) {
      var cnode = nodes[cn]
      var cnodeId = String(cnode.id)
      var cListed = false
      for (var cj = 0; cj < jumps.length; cj++) {
        if (String(jumps[cj].nodeId) === cnodeId) { cListed = true; break }
      }
      if (cListed) continue
      var cUntilMs = parseMs(cnode.get("cooldown_until"))
      if (cUntilMs > nowMs()) {
        jumps.push({
          node: cnode.get("model"), nodeId: cnodeId, origin: "", keyIndex: -1,
          ok: false, status: 0, elapsedMs: 0, skipped: true,
          error: "冷却中（" + fmtRemain(cUntilMs - nowMs()) + " 后恢复）",
        })
      }
    }

    var totalMs = nowMs() - startedAt
    // 给测试台一个能看懂的真实原因（而不是笼统的“链路全部失败”）
    var lastFailStatus = 0
    var lastFailError = ""
    var bannedSkips = 0
    var coolingSkips = 0
    for (var jf = 0; jf < jumps.length; jf++) {
      var jrow = jumps[jf]
      if (jrow.skipped) {
        if (String(jrow.error || "").indexOf("封禁") >= 0) bannedSkips++
        if (String(jrow.error || "").indexOf("冷却") >= 0) coolingSkips++
        continue
      }
      if (!jrow.ok) {
        lastFailStatus = Number(jrow.status) || 0
        lastFailError = String(jrow.error || "")
      }
    }
    var testMessage = ""
    if (!okFlag) {
      if (lastFailError.indexOf("额度用尽") === 0) {
        testMessage = lastFailError
      } else if (skippedNoVision > 0 && !upstreamTried) {
        testMessage = "请求带图片，但链路里没有标记「支持图片」的节点"
      } else if (lastFailStatus >= 400 && lastFailStatus < 500 && lastFailStatus !== 401 && lastFailStatus !== 403 && lastFailStatus !== 429 && lastFailStatus !== 408) {
        testMessage = "上游拒绝了这次请求：" + lastFailError
      } else if (lastFailStatus === 401 || lastFailStatus === 403) {
        // 403 但上了 HTML 错误页 → 已经按上游边缘网关拦截记账，提示别误导成钥匙问题
        testMessage = String(lastFailError).indexOf("边缘网关") >= 0
          ? "上游边缘网关拦截了请求（节点已进冷却，会自动切其它节点）：" + lastFailError
          : "密钥被上游拒绝：" + lastFailError
      } else if (!upstreamTried && bannedSkips > 0) {
        testMessage = "链路上的节点都在封禁中，暂时没有可用节点"
      } else if (!upstreamTried && coolingSkips > 0) {
        testMessage = "链路上的节点正在冷却，暂时没有可用节点，稍后会自动恢复"
      } else {
        testMessage = "链路全部失败，请检查上游密钥或模型名"
      }
    }
    try {
      var logRec = new Record($app.findCollectionByNameOrId("gw_logs"))
      logRec.set("chain_id", chainId)
      logRec.set("attempts", attempts)
      logRec.set("elapsed_ms", totalMs)
      logRec.set("ok", okFlag)
      logRec.set("detail", JSON.parse(JSON.stringify(jumps)))
      $app.save(logRec)
    } catch (_) {}

    return e.json(200, {
      ok: okFlag,
      jumps: jumps,
      content: content,
      attempts: attempts,
      elapsedMs: totalMs,
      stream: wantStream,
      chain_id: chainId,
      status: lastFailStatus,
      message: testMessage,
    })
  } catch (outerErr) {
    var outerMsg = String(outerErr && outerErr.message ? outerErr.message : outerErr)
    try { $app.logger().error("gw test failed", "err", outerMsg) } catch (_) {}
    return e.json(500, { error: "test_failed", message: outerMsg, fingerprint: "gw-test" })
  }
})

// ---------------- GET /api/gw/export ----------------
routerAdd("GET", "/api/gw/export", function (e) {
  try {
    e.response.header().set("Access-Control-Allow-Origin", "*")
    e.response.header().set("Access-Control-Allow-Headers", "Authorization, Content-Type")
    e.response.header().set("Access-Control-Allow-Methods", "GET, POST, PATCH, OPTIONS")

    var settingsOut = null
    var stRows = []
    try { stRows = $app.findRecordsByFilter("gw_settings", "", "id", 1, 0) } catch (_) {}
    if (stRows.length > 0) {
      var s = stRows[0]
      settingsOut = {
        failed_threshold: Number(s.get("failed_threshold")) || 3,
        base_ban_sec: Number(s.get("base_ban_sec")) || 60,
        ban_multiplier: Number(s.get("ban_multiplier")) || 2,
        max_ban_sec: Number(s.get("max_ban_sec")) || 1800,
        cooldown_sec: Number(s.get("cooldown_sec")) > 0 ? Number(s.get("cooldown_sec")) : 15,
        reset_on_success: s.get("reset_on_success") !== false,
        node_timeout_sec: Number(s.get("node_timeout_sec")) || 30,
        max_attempts: Number(s.get("max_attempts")) || 3,
        gateway_key: s.get("gateway_key") || "",
        failover_enabled: s.get("failover_enabled") !== false,
        key_rotation: s.get("key_rotation") !== false,
        stream_enabled: s.get("stream_enabled") !== false,
      }
    }

    var origins = []
    try { origins = $app.findRecordsByFilter("gw_origins", "", "sort", 200, 0) } catch (_) {}
    var keys = []
    try { keys = $app.findRecordsByFilter("gw_keys", "", "id", 800, 0) } catch (_) {}
    var chains = []
    try { chains = $app.findRecordsByFilter("gw_chains", "", "sort", 100, 0) } catch (_) {}
    var nodes = []
    try { nodes = $app.findRecordsByFilter("gw_chain_nodes", "", "position", 500, 0) } catch (_) {}

    var originIdToName = {}
    var originsOut = []
    for (var i = 0; i < origins.length; i++) {
      var o = origins[i]
      originIdToName[String(o.id)] = o.get("name")
      var oKeys = []
      for (var k = 0; k < keys.length; k++) {
        if (String(keys[k].get("origin")) === String(o.id)) {
          oKeys.push({
            key: keys[k].get("key"),
            label: keys[k].get("label") || "",
            enabled: keys[k].get("enabled") !== false,
            req_count: Number(keys[k].get("req_count")) || 0,
          })
        }
      }
      originsOut.push({
        name: o.get("name"),
        base_url: o.get("base_url"),
        headers: o.get("headers") || {},
        timeout_sec: Number(o.get("timeout_sec")) || 30,
        auto_remove_exhausted: o.get("auto_remove_exhausted") === true,
        enabled: o.get("enabled") !== false,
        sort: Number(o.get("sort")) || 0,
        keys: oKeys,
      })
    }

    var chainsOut = []
    for (var c = 0; c < chains.length; c++) {
      var chain = chains[c]
      var cNodes = []
      for (var n = 0; n < nodes.length; n++) {
        if (String(nodes[n].get("chain_id")) === String(chain.id)) {
          cNodes.push({
            origin_name: originIdToName[String(nodes[n].get("origin"))] || "",
            model: nodes[n].get("model"),
            position: Number(nodes[n].get("position")) || 0,
            enabled: nodes[n].get("enabled") !== false,
          })
        }
      }
      chainsOut.push({
        id: String(chain.id),
        name: chain.get("name"),
        alias: chain.get("alias") || "",
        sort: Number(chain.get("sort")) || 0,
        nodes: cNodes,
      })
    }

    return e.json(200, {
      version: 2,
      exported_at: new Date().toISOString(),
      settings: settingsOut,
      origins: originsOut,
      chains: chainsOut,
    })
  } catch (outerErr) {
    var outerMsg = String(outerErr && outerErr.message ? outerErr.message : outerErr)
    return e.json(500, { error: "export_failed", message: outerMsg, fingerprint: "gw-export" })
  }
})

// ---------------- POST /api/gw/import ----------------
routerAdd("POST", "/api/gw/import", function (e) {
  try {
    e.response.header().set("Access-Control-Allow-Origin", "*")
    e.response.header().set("Access-Control-Allow-Headers", "Authorization, Content-Type")
    e.response.header().set("Access-Control-Allow-Methods", "GET, POST, PATCH, OPTIONS")

    var info = e.requestInfo()
    var body = info.body || {}
    if (!body || !body.origins) {
      return e.json(400, { error: "bad_payload", message: "配置文件格式不正确", fingerprint: "gw-import" })
    }
    function wipe(name) {
      var rows = []
      try { rows = $app.findRecordsByFilter(name, "", "id", 1000, 0) } catch (_) { rows = [] }
      for (var i = 0; i < rows.length; i++) {
        try { $app.delete(rows[i]) } catch (_) {}
      }
    }
    wipe("gw_chain_nodes")
    wipe("gw_keys")
    wipe("gw_chains")
    wipe("gw_origins")
    wipe("gw_settings")

    var st = body.settings || {}
    var srec = new Record($app.findCollectionByNameOrId("gw_settings"))
    srec.set("failed_threshold", Number(st.failed_threshold) || 3)
    srec.set("base_ban_sec", Number(st.base_ban_sec) || 60)
    srec.set("ban_multiplier", Number(st.ban_multiplier) || 2)
    srec.set("max_ban_sec", Number(st.max_ban_sec) || 1800)
    srec.set("cooldown_sec", st.cooldown_sec === undefined ? 15 : Number(st.cooldown_sec) || 0)
    srec.set("reset_on_success", st.reset_on_success !== false)
    srec.set("node_timeout_sec", Number(st.node_timeout_sec) || 30)
    srec.set("max_attempts", Number(st.max_attempts) || 3)
    srec.set("gateway_key", String(st.gateway_key || ""))
    srec.set("failover_enabled", st.failover_enabled !== false)
    srec.set("key_rotation", st.key_rotation !== false)
    srec.set("stream_enabled", st.stream_enabled !== false)
    $app.save(srec)

    var nameToId = {}
    var origins = body.origins || []
    for (var i = 0; i < origins.length; i++) {
      var o = origins[i]
      var orec = new Record($app.findCollectionByNameOrId("gw_origins"))
      orec.set("name", String(o.name || "上游"))
      orec.set("base_url", String(o.base_url || ""))
      orec.set("headers", o.headers || {})
      orec.set("timeout_sec", Number(o.timeout_sec) || 30)
      orec.set("auto_remove_exhausted", o.auto_remove_exhausted === true)
      orec.set("enabled", o.enabled !== false)
      orec.set("sort", Number(o.sort) || i)
      $app.save(orec)
      nameToId[String(o.name || "")] = String(orec.id)
      var okeys = o.keys || []
      for (var k = 0; k < okeys.length; k++) {
        var krec = new Record($app.findCollectionByNameOrId("gw_keys"))
        krec.set("origin", String(orec.id))
        krec.set("key", String(okeys[k].key || ""))
        krec.set("label", String(okeys[k].label || ""))
        krec.set("enabled", okeys[k].enabled !== false)
        krec.set("req_count", Number(okeys[k].req_count) || 0)
        krec.set("fail_count", 0)
        $app.save(krec)
      }
    }

    var chains = body.chains || []
    for (var c = 0; c < chains.length; c++) {
      var chain = chains[c]
      var crec = new Record($app.findCollectionByNameOrId("gw_chains"))
      crec.set("name", String(chain.name || "默认链路"))
      crec.set("alias", String(chain.alias || (c === 0 ? "auto" : "")))
      crec.set("sort", Number(chain.sort) || c)
      crec.set("enabled", true)
      $app.save(crec)
      var cnodes = chain.nodes || []
      for (var n = 0; n < cnodes.length; n++) {
        var originId = nameToId[String(cnodes[n].origin_name || "")]
        if (!originId) continue
        var nrec = new Record($app.findCollectionByNameOrId("gw_chain_nodes"))
        nrec.set("chain_id", String(crec.id))
        nrec.set("origin", originId)
        nrec.set("model", String(cnodes[n].model || ""))
        nrec.set("position", Number(cnodes[n].position) || n)
        nrec.set("enabled", cnodes[n].enabled !== false)
        nrec.set("fail_count", 0)
        nrec.set("ban_count", 0)
        nrec.set("ok_count", 0)
        nrec.set("fail_total", 0)
        nrec.set("last_error", "")
        $app.save(nrec)
      }
    }

    return e.json(200, { ok: true, origins: origins.length, chains: chains.length })
  } catch (outerErr) {
    var outerMsg = String(outerErr && outerErr.message ? outerErr.message : outerErr)
    return e.json(500, { error: "import_failed", message: outerMsg, fingerprint: "gw-import" })
  }
})

// ---------------- POST /api/gw/logs/clear ----------------
routerAdd("POST", "/api/gw/logs/clear", function (e) {
  try {
    e.response.header().set("Access-Control-Allow-Origin", "*")
    e.response.header().set("Access-Control-Allow-Headers", "Authorization, Content-Type")
    e.response.header().set("Access-Control-Allow-Methods", "GET, POST, PATCH, OPTIONS")

    var rows = []
    try { rows = $app.findRecordsByFilter("gw_logs", "", "id", 1000, 0) } catch (_) { rows = [] }
    var n = 0
    for (var i = 0; i < rows.length; i++) {
      try { $app.delete(rows[i]); n++ } catch (_) {}
    }
    return e.json(200, { ok: true, deleted: n })
  } catch (outerErr) {
    var outerMsg = String(outerErr && outerErr.message ? outerErr.message : outerErr)
    return e.json(500, { error: "logs_clear_failed", message: outerMsg, fingerprint: "gw-logs" })
  }
})
