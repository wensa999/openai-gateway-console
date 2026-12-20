/// <reference path="../pb_data/types.d.ts" />
// pb_hooks/gw_settings.pb.js — 业务 collection + REST CRUD 路由 (self-contained)
//
// 由 mcp__rh-pb-hooks__install_business_collection 装. 不要直接 Read+Write 这个文件.
// 业务字段: failed_threshold:number, base_ban_sec:number, ban_multiplier:number, max_ban_sec:number, reset_on_success:bool, node_timeout_sec:number, max_attempts:number, gateway_key:text, failover_enabled:bool, key_rotation:bool, stream_enabled:bool, cooldown_sec:number
// 路由: list,get,create,update,delete
// list filter 字段: (none)
// list 默认排序: -created

onBootstrap(function (e) {
  e.next()
  try {
    var existing = null
    try { existing = $app.findCollectionByNameOrId("gw_settings") } catch (_) { existing = null }
    if (existing) {
      var changed = false
      function hasField(name) {
        try { return !!existing.fields.getByName(name) } catch (_) {}
        try {
          for (var i = 0; i < existing.fields.length; i++) {
            if (String(existing.fields[i].name) === String(name)) return true
          }
        } catch (_) {}
        return false
      }
      function addField(def) {
        if (hasField(def.name)) return
        try { existing.fields.add(new Field(def)); changed = true } catch (_) {}
      }
      addField({ name: 'failed_threshold', type: 'number' })
      addField({ name: 'base_ban_sec', type: 'number' })
      addField({ name: 'ban_multiplier', type: 'number' })
      addField({ name: 'max_ban_sec', type: 'number' })
      addField({ name: 'reset_on_success', type: 'bool' })
      addField({ name: 'node_timeout_sec', type: 'number' })
      addField({ name: 'max_attempts', type: 'number' })
      addField({ name: 'gateway_key', type: 'text', max: 200 })
      addField({ name: 'failover_enabled', type: 'bool' })
      addField({ name: 'key_rotation', type: 'bool' })
      addField({ name: 'stream_enabled', type: 'bool' })
      addField({ name: 'cooldown_sec', type: 'number' })
      addField({ name: "created", type: "autodate", onCreate: true })
      addField({ name: "updated", type: "autodate", onCreate: true, onUpdate: true })
      if (changed) {
        $app.save(existing)
        try { $app.logger().info("gw_settings collection upgraded") } catch (_) {}
      }
    } else {
      var col = new Collection({
        type: "base",
        name: "gw_settings",
        listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
        fields: [
          { name: 'failed_threshold', type: 'number' },
          { name: 'base_ban_sec', type: 'number' },
          { name: 'ban_multiplier', type: 'number' },
          { name: 'max_ban_sec', type: 'number' },
          { name: 'reset_on_success', type: 'bool' },
          { name: 'node_timeout_sec', type: 'number' },
          { name: 'max_attempts', type: 'number' },
          { name: 'gateway_key', type: 'text', max: 200 },
          { name: 'failover_enabled', type: 'bool' },
          { name: 'key_rotation', type: 'bool' },
          { name: 'stream_enabled', type: 'bool' },
          { name: 'cooldown_sec', type: 'number' },
          { name: "created", type: "autodate", onCreate: true },
          { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
        ],
      })
      $app.save(col)
      try { $app.logger().info("gw_settings collection created") } catch (_) {}
    }
  } catch (err) {
    try { $app.logger().error("gw_settings bootstrap: " + String(err && err.message || err)) } catch (_) {}
  }
})

// GET /api/gw_settings?page=1&perPage=50&sort=-created
routerAdd("GET", "/api/gw_settings", function (e) {
  function ensureCollLocal() {
    try { return $app.findCollectionByNameOrId("gw_settings") } catch (_) {}
    var col = new Collection({
      type: "base",
      name: "gw_settings",
      listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
      fields: [
          { name: 'failed_threshold', type: 'number' },
          { name: 'base_ban_sec', type: 'number' },
          { name: 'ban_multiplier', type: 'number' },
          { name: 'max_ban_sec', type: 'number' },
          { name: 'reset_on_success', type: 'bool' },
          { name: 'node_timeout_sec', type: 'number' },
          { name: 'max_attempts', type: 'number' },
          { name: 'gateway_key', type: 'text', max: 200 },
          { name: 'failover_enabled', type: 'bool' },
          { name: 'key_rotation', type: 'bool' },
          { name: 'stream_enabled', type: 'bool' },
          { name: 'cooldown_sec', type: 'number' },
        { name: "created", type: "autodate", onCreate: true },
        { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
      ],
    })
    $app.save(col)
    return $app.findCollectionByNameOrId("gw_settings")
  }
  try {
    ensureCollLocal()
    var info = e.requestInfo()
    var query = info.query || {}
    var page = parseInt(String(query.page || "1"), 10) || 1
    var perPage = parseInt(String(query.perPage || "50"), 10) || 50
    if (perPage > 200) perPage = 200
    var sort = String(query.sort || "-created")
    var filterParts = []
    var params = {}
    // no list_filter_fields configured
    var filter = filterParts.length > 0 ? filterParts.join(" && ") : ""
    var records = filter
      ? $app.findRecordsByFilter("gw_settings", filter, sort, perPage, (page - 1) * perPage, params)
      : $app.findRecordsByFilter("gw_settings", "", sort, perPage, (page - 1) * perPage)
    var items = []
    for (var i = 0; i < records.length; i++) {
      items.push(records[i].publicExport())
    }
    return e.json(200, { items: items, page: page, perPage: perPage, totalItems: items.length })
  } catch (err) {
    var msg = String(err && err.message || err)
    try { $app.logger().error("gw_settings list: " + msg) } catch (_) {}
    return e.json(500, { error: "list_failed", message: msg, fingerprint: msg.substring(0, 80) })
  }
})
// GET /api/gw_settings/{id}
routerAdd("GET", "/api/gw_settings/{id}", function (e) {
  try {
    var id = e.request.pathValue("id")
    if (!id) return e.json(400, { error: "id_required" })
    var rec = null
    try { rec = $app.findRecordById("gw_settings", id) } catch (_) { rec = null }
    if (!rec) return e.json(404, { error: "not_found" })
    return e.json(200, rec.publicExport())
  } catch (err) {
    var msg = String(err && err.message || err)
    return e.json(500, { error: "get_failed", message: msg, fingerprint: msg.substring(0, 80) })
  }
})
// POST /api/gw_settings  body 字段: failed_threshold, base_ban_sec, ban_multiplier, max_ban_sec, reset_on_success, node_timeout_sec, max_attempts, gateway_key, failover_enabled, key_rotation, stream_enabled, cooldown_sec
routerAdd("POST", "/api/gw_settings", function (e) {
  function ensureCollLocal() {
    try { return $app.findCollectionByNameOrId("gw_settings") } catch (_) {}
    var col = new Collection({
      type: "base",
      name: "gw_settings",
      listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
      fields: [
          { name: 'failed_threshold', type: 'number' },
          { name: 'base_ban_sec', type: 'number' },
          { name: 'ban_multiplier', type: 'number' },
          { name: 'max_ban_sec', type: 'number' },
          { name: 'reset_on_success', type: 'bool' },
          { name: 'node_timeout_sec', type: 'number' },
          { name: 'max_attempts', type: 'number' },
          { name: 'gateway_key', type: 'text', max: 200 },
          { name: 'failover_enabled', type: 'bool' },
          { name: 'key_rotation', type: 'bool' },
          { name: 'stream_enabled', type: 'bool' },
          { name: 'cooldown_sec', type: 'number' },
        { name: "created", type: "autodate", onCreate: true },
        { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
      ],
    })
    $app.save(col)
    return $app.findCollectionByNameOrId("gw_settings")
  }
  try {
    var coll = ensureCollLocal()
    var body = e.requestInfo().body || {}
    var rec = new Record(coll)
    rec.set("failed_threshold", (body.failed_threshold === undefined || body.failed_threshold === null) ? 0 : Number(body.failed_threshold))
    rec.set("base_ban_sec", (body.base_ban_sec === undefined || body.base_ban_sec === null) ? 0 : Number(body.base_ban_sec))
    rec.set("ban_multiplier", (body.ban_multiplier === undefined || body.ban_multiplier === null) ? 0 : Number(body.ban_multiplier))
    rec.set("max_ban_sec", (body.max_ban_sec === undefined || body.max_ban_sec === null) ? 0 : Number(body.max_ban_sec))
    rec.set("reset_on_success", !!body.reset_on_success)
    rec.set("node_timeout_sec", (body.node_timeout_sec === undefined || body.node_timeout_sec === null) ? 0 : Number(body.node_timeout_sec))
    rec.set("max_attempts", (body.max_attempts === undefined || body.max_attempts === null) ? 0 : Number(body.max_attempts))
    rec.set("gateway_key", body.gateway_key === undefined || body.gateway_key === null ? "" : String(body.gateway_key))
    rec.set("failover_enabled", !!body.failover_enabled)
    rec.set("key_rotation", !!body.key_rotation)
    rec.set("stream_enabled", !!body.stream_enabled)
    rec.set("cooldown_sec", (body.cooldown_sec === undefined || body.cooldown_sec === null) ? 0 : Number(body.cooldown_sec))
    $app.save(rec)
    return e.json(200, rec.publicExport())
  } catch (err) {
    var msg = String(err && err.message || err)
    try { $app.logger().error("gw_settings create: " + msg) } catch (_) {}
    return e.json(500, { error: "create_failed", message: msg, fingerprint: msg.substring(0, 80) })
  }
})
// PATCH /api/gw_settings/{id}  body 字段同 POST, 只更新 body 里出现的字段
routerAdd("PATCH", "/api/gw_settings/{id}", function (e) {
  try {
    var id = e.request.pathValue("id")
    if (!id) return e.json(400, { error: "id_required" })
    var rec = null
    try { rec = $app.findRecordById("gw_settings", id) } catch (_) { rec = null }
    if (!rec) return e.json(404, { error: "not_found" })
    var body = e.requestInfo().body || {}
    if ("failed_threshold" in body) rec.set("failed_threshold", (body.failed_threshold === undefined || body.failed_threshold === null) ? 0 : Number(body.failed_threshold))
    if ("base_ban_sec" in body) rec.set("base_ban_sec", (body.base_ban_sec === undefined || body.base_ban_sec === null) ? 0 : Number(body.base_ban_sec))
    if ("ban_multiplier" in body) rec.set("ban_multiplier", (body.ban_multiplier === undefined || body.ban_multiplier === null) ? 0 : Number(body.ban_multiplier))
    if ("max_ban_sec" in body) rec.set("max_ban_sec", (body.max_ban_sec === undefined || body.max_ban_sec === null) ? 0 : Number(body.max_ban_sec))
    if ("reset_on_success" in body) rec.set("reset_on_success", !!body.reset_on_success)
    if ("node_timeout_sec" in body) rec.set("node_timeout_sec", (body.node_timeout_sec === undefined || body.node_timeout_sec === null) ? 0 : Number(body.node_timeout_sec))
    if ("max_attempts" in body) rec.set("max_attempts", (body.max_attempts === undefined || body.max_attempts === null) ? 0 : Number(body.max_attempts))
    if ("gateway_key" in body) rec.set("gateway_key", body.gateway_key === undefined || body.gateway_key === null ? "" : String(body.gateway_key))
    if ("failover_enabled" in body) rec.set("failover_enabled", !!body.failover_enabled)
    if ("key_rotation" in body) rec.set("key_rotation", !!body.key_rotation)
    if ("stream_enabled" in body) rec.set("stream_enabled", !!body.stream_enabled)
    if ("cooldown_sec" in body) rec.set("cooldown_sec", (body.cooldown_sec === undefined || body.cooldown_sec === null) ? 0 : Number(body.cooldown_sec))
    $app.save(rec)
    return e.json(200, rec.publicExport())
  } catch (err) {
    var msg = String(err && err.message || err)
    return e.json(500, { error: "update_failed", message: msg, fingerprint: msg.substring(0, 80) })
  }
})
// DELETE /api/gw_settings/{id}
routerAdd("DELETE", "/api/gw_settings/{id}", function (e) {
  try {
    var id = e.request.pathValue("id")
    if (!id) return e.json(400, { error: "id_required" })
    var rec = null
    try { rec = $app.findRecordById("gw_settings", id) } catch (_) { rec = null }
    if (!rec) return e.json(404, { error: "not_found" })
    $app.delete(rec)
    return e.json(200, { ok: true })
  } catch (err) {
    var msg = String(err && err.message || err)
    return e.json(500, { error: "delete_failed", message: msg, fingerprint: msg.substring(0, 80) })
  }
})
