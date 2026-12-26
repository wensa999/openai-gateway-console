/// <reference path="../pb_data/types.d.ts" />
// pb_hooks/gw_origins.pb.js — 业务 collection + REST CRUD 路由 (self-contained)
//
// 由 mcp__rh-pb-hooks__install_business_collection 装. 不要直接 Read+Write 这个文件.
// 业务字段: name:text, base_url:text, headers:json, timeout_sec:number, enabled:bool, sort:number
// 路由: list,get,create,update,delete
// list filter 字段: (none)
// list 默认排序: sort

onBootstrap(function (e) {
  e.next()
  try {
    var existing = null
    try { existing = $app.findCollectionByNameOrId("gw_origins") } catch (_) { existing = null }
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
      addField({ name: 'name', type: 'text', required: true, max: 80 })
      addField({ name: 'base_url', type: 'text', required: true, max: 500 })
      addField({ name: 'headers', type: 'json' })
      addField({ name: 'timeout_sec', type: 'number' })
      addField({ name: 'auto_remove_exhausted', type: 'bool' })
      addField({ name: 'enabled', type: 'bool' })
      addField({ name: 'sort', type: 'number' })
      addField({ name: "created", type: "autodate", onCreate: true })
      addField({ name: "updated", type: "autodate", onCreate: true, onUpdate: true })
      if (changed) {
        $app.save(existing)
        try { $app.logger().info("gw_origins collection upgraded") } catch (_) {}
      }
    } else {
      var col = new Collection({
        type: "base",
        name: "gw_origins",
        listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
        fields: [
          { name: 'name', type: 'text', required: true, max: 80 },
          { name: 'base_url', type: 'text', required: true, max: 500 },
          { name: 'headers', type: 'json' },
          { name: 'timeout_sec', type: 'number' },
          { name: 'enabled', type: 'bool' },
          { name: 'sort', type: 'number' },
          { name: 'auto_remove_exhausted', type: 'bool' },
          { name: "created", type: "autodate", onCreate: true },
          { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
        ],
      })
      $app.save(col)
      try { $app.logger().info("gw_origins collection created") } catch (_) {}
    }
  } catch (err) {
    try { $app.logger().error("gw_origins bootstrap: " + String(err && err.message || err)) } catch (_) {}
  }
})

// GET /api/gw_origins?page=1&perPage=50&sort=-created
routerAdd("GET", "/api/gw_origins", function (e) {
  function ensureCollLocal() {
    try { return $app.findCollectionByNameOrId("gw_origins") } catch (_) {}
    var col = new Collection({
      type: "base",
      name: "gw_origins",
      listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
      fields: [
          { name: 'auto_remove_exhausted', type: 'bool' },
          { name: 'name', type: 'text', required: true, max: 80 },
          { name: 'base_url', type: 'text', required: true, max: 500 },
          { name: 'headers', type: 'json' },
          { name: 'timeout_sec', type: 'number' },
          { name: 'enabled', type: 'bool' },
          { name: 'sort', type: 'number' },
        { name: "created", type: "autodate", onCreate: true },
        { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
      ],
    })
    $app.save(col)
    return $app.findCollectionByNameOrId("gw_origins")
  }
  try {
    ensureCollLocal()
    var info = e.requestInfo()
    var query = info.query || {}
    var page = parseInt(String(query.page || "1"), 10) || 1
    var perPage = parseInt(String(query.perPage || "50"), 10) || 50
    if (perPage > 200) perPage = 200
    var sort = String(query.sort || "sort")
    var filterParts = []
    var params = {}
    // no list_filter_fields configured
    var filter = filterParts.length > 0 ? filterParts.join(" && ") : ""
    var records = filter
      ? $app.findRecordsByFilter("gw_origins", filter, sort, perPage, (page - 1) * perPage, params)
      : $app.findRecordsByFilter("gw_origins", "", sort, perPage, (page - 1) * perPage)
    var items = []
    for (var i = 0; i < records.length; i++) {
      items.push(records[i].publicExport())
    }
    return e.json(200, { items: items, page: page, perPage: perPage, totalItems: items.length })
  } catch (err) {
    var msg = String(err && err.message || err)
    try { $app.logger().error("gw_origins list: " + msg) } catch (_) {}
    return e.json(500, { error: "list_failed", message: msg, fingerprint: msg.substring(0, 80) })
  }
})
// GET /api/gw_origins/{id}
routerAdd("GET", "/api/gw_origins/{id}", function (e) {
  try {
    var id = e.request.pathValue("id")
    if (!id) return e.json(400, { error: "id_required" })
    var rec = null
    try { rec = $app.findRecordById("gw_origins", id) } catch (_) { rec = null }
    if (!rec) return e.json(404, { error: "not_found" })
    return e.json(200, rec.publicExport())
  } catch (err) {
    var msg = String(err && err.message || err)
    return e.json(500, { error: "get_failed", message: msg, fingerprint: msg.substring(0, 80) })
  }
})
// POST /api/gw_origins  body 字段: name, base_url, headers, timeout_sec, enabled, sort
routerAdd("POST", "/api/gw_origins", function (e) {
  function ensureCollLocal() {
    try { return $app.findCollectionByNameOrId("gw_origins") } catch (_) {}
    var col = new Collection({
      type: "base",
      name: "gw_origins",
      listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
      fields: [
          { name: 'auto_remove_exhausted', type: 'bool' },
          { name: 'name', type: 'text', required: true, max: 80 },
          { name: 'base_url', type: 'text', required: true, max: 500 },
          { name: 'headers', type: 'json' },
          { name: 'timeout_sec', type: 'number' },
          { name: 'enabled', type: 'bool' },
          { name: 'sort', type: 'number' },
        { name: "created", type: "autodate", onCreate: true },
        { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
      ],
    })
    $app.save(col)
    return $app.findCollectionByNameOrId("gw_origins")
  }
  try {
    var coll = ensureCollLocal()
    var body = e.requestInfo().body || {}
    var rec = new Record(coll)
    rec.set("name", body.name === undefined || body.name === null ? "" : String(body.name))
    rec.set("base_url", body.base_url === undefined || body.base_url === null ? "" : String(body.base_url))
    rec.set("headers", body.headers)
    rec.set("timeout_sec", (body.timeout_sec === undefined || body.timeout_sec === null) ? 0 : Number(body.timeout_sec))
    rec.set("auto_remove_exhausted", body.auto_remove_exhausted === true)
    rec.set("enabled", !!body.enabled)
    rec.set("sort", (body.sort === undefined || body.sort === null) ? 0 : Number(body.sort))
    $app.save(rec)
    return e.json(200, rec.publicExport())
  } catch (err) {
    var msg = String(err && err.message || err)
    try { $app.logger().error("gw_origins create: " + msg) } catch (_) {}
    return e.json(500, { error: "create_failed", message: msg, fingerprint: msg.substring(0, 80) })
  }
})
// PATCH /api/gw_origins/{id}  body 字段同 POST, 只更新 body 里出现的字段
routerAdd("PATCH", "/api/gw_origins/{id}", function (e) {
  try {
    var id = e.request.pathValue("id")
    if (!id) return e.json(400, { error: "id_required" })
    var rec = null
    try { rec = $app.findRecordById("gw_origins", id) } catch (_) { rec = null }
    if (!rec) return e.json(404, { error: "not_found" })
    var body = e.requestInfo().body || {}
    if ("name" in body) rec.set("name", body.name === undefined || body.name === null ? "" : String(body.name))
    if ("base_url" in body) rec.set("base_url", body.base_url === undefined || body.base_url === null ? "" : String(body.base_url))
    if ("headers" in body) rec.set("headers", body.headers)
    if ("timeout_sec" in body) rec.set("timeout_sec", (body.timeout_sec === undefined || body.timeout_sec === null) ? 0 : Number(body.timeout_sec))
    if ("auto_remove_exhausted" in body) rec.set("auto_remove_exhausted", body.auto_remove_exhausted === true)
    if ("enabled" in body) rec.set("enabled", !!body.enabled)
    if ("sort" in body) rec.set("sort", (body.sort === undefined || body.sort === null) ? 0 : Number(body.sort))
    $app.save(rec)
    return e.json(200, rec.publicExport())
  } catch (err) {
    var msg = String(err && err.message || err)
    return e.json(500, { error: "update_failed", message: msg, fingerprint: msg.substring(0, 80) })
  }
})
// DELETE /api/gw_origins/{id}
routerAdd("DELETE", "/api/gw_origins/{id}", function (e) {
  try {
    var id = e.request.pathValue("id")
    if (!id) return e.json(400, { error: "id_required" })
    var rec = null
    try { rec = $app.findRecordById("gw_origins", id) } catch (_) { rec = null }
    if (!rec) return e.json(404, { error: "not_found" })
    $app.delete(rec)
    return e.json(200, { ok: true })
  } catch (err) {
    var msg = String(err && err.message || err)
    return e.json(500, { error: "delete_failed", message: msg, fingerprint: msg.substring(0, 80) })
  }
})
