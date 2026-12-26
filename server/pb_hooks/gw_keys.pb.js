/// <reference path="../pb_data/types.d.ts" />
// pb_hooks/gw_keys.pb.js — 业务 collection + REST CRUD 路由 (self-contained)
//
// 由 mcp__rh-pb-hooks__install_business_collection 装. 不要直接 Read+Write 这个文件.
// 业务字段: origin:text, key:text, label:text, enabled:bool, req_count:number, last_used:date, fail_count:number
// 路由: list,get,create,update,delete
// list filter 字段: origin
// list 默认排序: -created

onBootstrap(function (e) {
  e.next()
  try {
    var existing = null
    try { existing = $app.findCollectionByNameOrId("gw_keys") } catch (_) { existing = null }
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
      addField({ name: 'origin', type: 'text', max: 40 })
      addField({ name: 'key', type: 'text', required: true, max: 500 })
      addField({ name: 'label', type: 'text', max: 80 })
      addField({ name: 'enabled', type: 'bool' })
      addField({ name: 'req_count', type: 'number' })
      addField({ name: 'last_used', type: 'date' })
      addField({ name: 'fail_count', type: 'number' })
      addField({ name: "created", type: "autodate", onCreate: true })
      addField({ name: "updated", type: "autodate", onCreate: true, onUpdate: true })
      if (changed) {
        $app.save(existing)
        try { $app.logger().info("gw_keys collection upgraded") } catch (_) {}
      }
    } else {
      var col = new Collection({
        type: "base",
        name: "gw_keys",
        listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
        fields: [
          { name: 'origin', type: 'text', max: 40 },
          { name: 'key', type: 'text', required: true, max: 500 },
          { name: 'label', type: 'text', max: 80 },
          { name: 'enabled', type: 'bool' },
          { name: 'req_count', type: 'number' },
          { name: 'last_used', type: 'date' },
          { name: 'fail_count', type: 'number' },
          { name: "created", type: "autodate", onCreate: true },
          { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
        ],
      })
      $app.save(col)
      try { $app.logger().info("gw_keys collection created") } catch (_) {}
    }
  } catch (err) {
    try { $app.logger().error("gw_keys bootstrap: " + String(err && err.message || err)) } catch (_) {}
  }
})

// GET /api/gw_keys?page=1&perPage=50&sort=-created&origin=...
routerAdd("GET", "/api/gw_keys", function (e) {
  function ensureCollLocal() {
    try { return $app.findCollectionByNameOrId("gw_keys") } catch (_) {}
    var col = new Collection({
      type: "base",
      name: "gw_keys",
      listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
      fields: [
          { name: 'origin', type: 'text', max: 40 },
          { name: 'key', type: 'text', required: true, max: 500 },
          { name: 'label', type: 'text', max: 80 },
          { name: 'enabled', type: 'bool' },
          { name: 'req_count', type: 'number' },
          { name: 'last_used', type: 'date' },
          { name: 'fail_count', type: 'number' },
        { name: "created", type: "autodate", onCreate: true },
        { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
      ],
    })
    $app.save(col)
    return $app.findCollectionByNameOrId("gw_keys")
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
    if (query.origin !== undefined && query.origin !== "") {
      filterParts.push("origin = {:origin}")
      params.origin = String(query.origin)
    }
    var filter = filterParts.length > 0 ? filterParts.join(" && ") : ""
    var records = filter
      ? $app.findRecordsByFilter("gw_keys", filter, sort, perPage, (page - 1) * perPage, params)
      : $app.findRecordsByFilter("gw_keys", "", sort, perPage, (page - 1) * perPage)
    var items = []
    for (var i = 0; i < records.length; i++) {
      var item = records[i].publicExport()
      if (item.label === item.key) item.label = ""
      delete item.key
      items.push(item)
    }
    return e.json(200, { items: items, page: page, perPage: perPage, totalItems: items.length })
  } catch (err) {
    var msg = String(err && err.message || err)
    try { $app.logger().error("gw_keys list: " + msg) } catch (_) {}
    return e.json(500, { error: "list_failed", message: msg, fingerprint: msg.substring(0, 80) })
  }
})
// GET /api/gw_keys/{id}
routerAdd("GET", "/api/gw_keys/{id}", function (e) {
  try {
    var id = e.request.pathValue("id")
    if (!id) return e.json(400, { error: "id_required" })
    var rec = null
    try { rec = $app.findRecordById("gw_keys", id) } catch (_) { rec = null }
    if (!rec) return e.json(404, { error: "not_found" })
    var item = rec.publicExport()
    if (item.label === item.key) item.label = ""
    delete item.key
    return e.json(200, item)
  } catch (err) {
    var msg = String(err && err.message || err)
    return e.json(500, { error: "get_failed", message: msg, fingerprint: msg.substring(0, 80) })
  }
})
// POST /api/gw_keys  body 字段: origin, key, label, enabled, req_count, last_used, fail_count
routerAdd("POST", "/api/gw_keys", function (e) {
  function ensureCollLocal() {
    try { return $app.findCollectionByNameOrId("gw_keys") } catch (_) {}
    var col = new Collection({
      type: "base",
      name: "gw_keys",
      listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
      fields: [
          { name: 'origin', type: 'text', max: 40 },
          { name: 'key', type: 'text', required: true, max: 500 },
          { name: 'label', type: 'text', max: 80 },
          { name: 'enabled', type: 'bool' },
          { name: 'req_count', type: 'number' },
          { name: 'last_used', type: 'date' },
          { name: 'fail_count', type: 'number' },
        { name: "created", type: "autodate", onCreate: true },
        { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
      ],
    })
    $app.save(col)
    return $app.findCollectionByNameOrId("gw_keys")
  }
  try {
    var coll = ensureCollLocal()
    var body = e.requestInfo().body || {}
    var rec = new Record(coll)
    rec.set("origin", body.origin === undefined || body.origin === null ? "" : String(body.origin))
    rec.set("key", body.key === undefined || body.key === null ? "" : String(body.key))
    rec.set("label", body.label === undefined || body.label === null ? "" : String(body.label))
    rec.set("enabled", !!body.enabled)
    rec.set("req_count", (body.req_count === undefined || body.req_count === null) ? 0 : Number(body.req_count))
    rec.set("last_used", body.last_used === undefined || body.last_used === null ? "" : String(body.last_used))
    rec.set("fail_count", (body.fail_count === undefined || body.fail_count === null) ? 0 : Number(body.fail_count))
    $app.save(rec)
    var created = rec.publicExport()
    if (created.label === created.key) created.label = ""
    delete created.key
    return e.json(200, created)
  } catch (err) {
    var msg = String(err && err.message || err)
    try { $app.logger().error("gw_keys create: " + msg) } catch (_) {}
    return e.json(500, { error: "create_failed", message: msg, fingerprint: msg.substring(0, 80) })
  }
})
// PATCH /api/gw_keys/{id}  body 字段同 POST, 只更新 body 里出现的字段
routerAdd("PATCH", "/api/gw_keys/{id}", function (e) {
  try {
    var id = e.request.pathValue("id")
    if (!id) return e.json(400, { error: "id_required" })
    var rec = null
    try { rec = $app.findRecordById("gw_keys", id) } catch (_) { rec = null }
    if (!rec) return e.json(404, { error: "not_found" })
    var body = e.requestInfo().body || {}
    if ("origin" in body) rec.set("origin", body.origin === undefined || body.origin === null ? "" : String(body.origin))
    if ("key" in body) rec.set("key", body.key === undefined || body.key === null ? "" : String(body.key))
    if ("label" in body) rec.set("label", body.label === undefined || body.label === null ? "" : String(body.label))
    if ("enabled" in body) rec.set("enabled", !!body.enabled)
    if ("req_count" in body) rec.set("req_count", (body.req_count === undefined || body.req_count === null) ? 0 : Number(body.req_count))
    if ("last_used" in body) rec.set("last_used", body.last_used === undefined || body.last_used === null ? "" : String(body.last_used))
    if ("fail_count" in body) rec.set("fail_count", (body.fail_count === undefined || body.fail_count === null) ? 0 : Number(body.fail_count))
    $app.save(rec)
    var updated = rec.publicExport()
    if (updated.label === updated.key) updated.label = ""
    delete updated.key
    return e.json(200, updated)
  } catch (err) {
    var msg = String(err && err.message || err)
    return e.json(500, { error: "update_failed", message: msg, fingerprint: msg.substring(0, 80) })
  }
})
// DELETE /api/gw_keys/{id}
routerAdd("DELETE", "/api/gw_keys/{id}", function (e) {
  try {
    var id = e.request.pathValue("id")
    if (!id) return e.json(400, { error: "id_required" })
    var rec = null
    try { rec = $app.findRecordById("gw_keys", id) } catch (_) { rec = null }
    if (!rec) return e.json(404, { error: "not_found" })
    $app.delete(rec)
    return e.json(200, { ok: true })
  } catch (err) {
    var msg = String(err && err.message || err)
    return e.json(500, { error: "delete_failed", message: msg, fingerprint: msg.substring(0, 80) })
  }
})
