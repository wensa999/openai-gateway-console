/// <reference path="../pb_data/types.d.ts" />
// pb_hooks/gw_logs.pb.js — 业务 collection + REST CRUD 路由 (self-contained)
//
// 由 mcp__rh-pb-hooks__install_business_collection 装. 不要直接 Read+Write 这个文件.
// 业务字段: chain_id:text, attempts:number, elapsed_ms:number, ok:bool, detail:json
// 路由: list,get,create,update,delete
// list filter 字段: (none)
// list 默认排序: -created

onBootstrap(function (e) {
  e.next()
  try {
    var existing = null
    try { existing = $app.findCollectionByNameOrId("gw_logs") } catch (_) { existing = null }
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
      addField({ name: 'chain_id', type: 'text', max: 80 })
      addField({ name: 'attempts', type: 'number' })
      addField({ name: 'elapsed_ms', type: 'number' })
      addField({ name: 'ok', type: 'bool' })
      addField({ name: 'detail', type: 'json' })
      addField({ name: "created", type: "autodate", onCreate: true })
      addField({ name: "updated", type: "autodate", onCreate: true, onUpdate: true })
      if (changed) {
        $app.save(existing)
        try { $app.logger().info("gw_logs collection upgraded") } catch (_) {}
      }
    } else {
      var col = new Collection({
        type: "base",
        name: "gw_logs",
        listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
        fields: [
          { name: 'chain_id', type: 'text', max: 80 },
          { name: 'attempts', type: 'number' },
          { name: 'elapsed_ms', type: 'number' },
          { name: 'ok', type: 'bool' },
          { name: 'detail', type: 'json' },
          { name: "created", type: "autodate", onCreate: true },
          { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
        ],
      })
      $app.save(col)
      try { $app.logger().info("gw_logs collection created") } catch (_) {}
    }
  } catch (err) {
    try { $app.logger().error("gw_logs bootstrap: " + String(err && err.message || err)) } catch (_) {}
  }
})

// GET /api/gw_logs?page=1&perPage=50&sort=-created
routerAdd("GET", "/api/gw_logs", function (e) {
  function ensureCollLocal() {
    try { return $app.findCollectionByNameOrId("gw_logs") } catch (_) {}
    var col = new Collection({
      type: "base",
      name: "gw_logs",
      listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
      fields: [
          { name: 'chain_id', type: 'text', max: 80 },
          { name: 'attempts', type: 'number' },
          { name: 'elapsed_ms', type: 'number' },
          { name: 'ok', type: 'bool' },
          { name: 'detail', type: 'json' },
        { name: "created", type: "autodate", onCreate: true },
        { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
      ],
    })
    $app.save(col)
    return $app.findCollectionByNameOrId("gw_logs")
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
      ? $app.findRecordsByFilter("gw_logs", filter, sort, perPage, (page - 1) * perPage, params)
      : $app.findRecordsByFilter("gw_logs", "", sort, perPage, (page - 1) * perPage)
    var items = []
    for (var i = 0; i < records.length; i++) {
      items.push(records[i].publicExport())
    }
    return e.json(200, { items: items, page: page, perPage: perPage, totalItems: items.length })
  } catch (err) {
    var msg = String(err && err.message || err)
    try { $app.logger().error("gw_logs list: " + msg) } catch (_) {}
    return e.json(500, { error: "list_failed", message: msg, fingerprint: msg.substring(0, 80) })
  }
})
// GET /api/gw_logs/{id}
routerAdd("GET", "/api/gw_logs/{id}", function (e) {
  try {
    var id = e.request.pathValue("id")
    if (!id) return e.json(400, { error: "id_required" })
    var rec = null
    try { rec = $app.findRecordById("gw_logs", id) } catch (_) { rec = null }
    if (!rec) return e.json(404, { error: "not_found" })
    return e.json(200, rec.publicExport())
  } catch (err) {
    var msg = String(err && err.message || err)
    return e.json(500, { error: "get_failed", message: msg, fingerprint: msg.substring(0, 80) })
  }
})
// POST /api/gw_logs  body 字段: chain_id, attempts, elapsed_ms, ok, detail
routerAdd("POST", "/api/gw_logs", function (e) {
  function ensureCollLocal() {
    try { return $app.findCollectionByNameOrId("gw_logs") } catch (_) {}
    var col = new Collection({
      type: "base",
      name: "gw_logs",
      listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
      fields: [
          { name: 'chain_id', type: 'text', max: 80 },
          { name: 'attempts', type: 'number' },
          { name: 'elapsed_ms', type: 'number' },
          { name: 'ok', type: 'bool' },
          { name: 'detail', type: 'json' },
        { name: "created", type: "autodate", onCreate: true },
        { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
      ],
    })
    $app.save(col)
    return $app.findCollectionByNameOrId("gw_logs")
  }
  try {
    var coll = ensureCollLocal()
    var body = e.requestInfo().body || {}
    var rec = new Record(coll)
    rec.set("chain_id", body.chain_id === undefined || body.chain_id === null ? "" : String(body.chain_id))
    rec.set("attempts", (body.attempts === undefined || body.attempts === null) ? 0 : Number(body.attempts))
    rec.set("elapsed_ms", (body.elapsed_ms === undefined || body.elapsed_ms === null) ? 0 : Number(body.elapsed_ms))
    rec.set("ok", !!body.ok)
    rec.set("detail", body.detail)
    $app.save(rec)
    return e.json(200, rec.publicExport())
  } catch (err) {
    var msg = String(err && err.message || err)
    try { $app.logger().error("gw_logs create: " + msg) } catch (_) {}
    return e.json(500, { error: "create_failed", message: msg, fingerprint: msg.substring(0, 80) })
  }
})
// PATCH /api/gw_logs/{id}  body 字段同 POST, 只更新 body 里出现的字段
routerAdd("PATCH", "/api/gw_logs/{id}", function (e) {
  try {
    var id = e.request.pathValue("id")
    if (!id) return e.json(400, { error: "id_required" })
    var rec = null
    try { rec = $app.findRecordById("gw_logs", id) } catch (_) { rec = null }
    if (!rec) return e.json(404, { error: "not_found" })
    var body = e.requestInfo().body || {}
    if ("chain_id" in body) rec.set("chain_id", body.chain_id === undefined || body.chain_id === null ? "" : String(body.chain_id))
    if ("attempts" in body) rec.set("attempts", (body.attempts === undefined || body.attempts === null) ? 0 : Number(body.attempts))
    if ("elapsed_ms" in body) rec.set("elapsed_ms", (body.elapsed_ms === undefined || body.elapsed_ms === null) ? 0 : Number(body.elapsed_ms))
    if ("ok" in body) rec.set("ok", !!body.ok)
    if ("detail" in body) rec.set("detail", body.detail)
    $app.save(rec)
    return e.json(200, rec.publicExport())
  } catch (err) {
    var msg = String(err && err.message || err)
    return e.json(500, { error: "update_failed", message: msg, fingerprint: msg.substring(0, 80) })
  }
})
// DELETE /api/gw_logs/{id}
routerAdd("DELETE", "/api/gw_logs/{id}", function (e) {
  try {
    var id = e.request.pathValue("id")
    if (!id) return e.json(400, { error: "id_required" })
    var rec = null
    try { rec = $app.findRecordById("gw_logs", id) } catch (_) { rec = null }
    if (!rec) return e.json(404, { error: "not_found" })
    $app.delete(rec)
    return e.json(200, { ok: true })
  } catch (err) {
    var msg = String(err && err.message || err)
    return e.json(500, { error: "delete_failed", message: msg, fingerprint: msg.substring(0, 80) })
  }
})
