/// <reference path="../pb_data/types.d.ts" />
// pb_hooks/gw_chain_nodes.pb.js — 业务 collection + REST CRUD 路由 (self-contained)
//
// 由 mcp__rh-pb-hooks__install_business_collection 装. 不要直接 Read+Write 这个文件.
// 业务字段: chain_id:text, origin:text, model:text, position:number, enabled:bool, fail_count:number, banned_until:date, last_error:text, ban_count:number, ok_count:number, fail_total:number, vision:bool, cooldown_until:date
// 路由: list,get,create,update,delete
// list filter 字段: chain_id,origin
// list 默认排序: position

onBootstrap(function (e) {
  e.next()
  try {
    var existing = null
    try { existing = $app.findCollectionByNameOrId("gw_chain_nodes") } catch (_) { existing = null }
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
      addField({ name: 'origin', type: 'text', max: 40 })
      addField({ name: 'model', type: 'text', required: true, max: 200 })
      addField({ name: 'position', type: 'number' })
      addField({ name: 'enabled', type: 'bool' })
      addField({ name: 'fail_count', type: 'number' })
      addField({ name: 'banned_until', type: 'date' })
      addField({ name: 'last_error', type: 'text', max: 500 })
      addField({ name: 'ban_count', type: 'number' })
      addField({ name: 'ok_count', type: 'number' })
      addField({ name: 'fail_total', type: 'number' })
      addField({ name: 'vision', type: 'bool' })
      addField({ name: 'cooldown_until', type: 'date' })
      addField({ name: "created", type: "autodate", onCreate: true })
      addField({ name: "updated", type: "autodate", onCreate: true, onUpdate: true })
      if (changed) {
        $app.save(existing)
        try { $app.logger().info("gw_chain_nodes collection upgraded") } catch (_) {}
      }
    } else {
      var col = new Collection({
        type: "base",
        name: "gw_chain_nodes",
        listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
        fields: [
          { name: 'chain_id', type: 'text', max: 80 },
          { name: 'origin', type: 'text', max: 40 },
          { name: 'model', type: 'text', required: true, max: 200 },
          { name: 'position', type: 'number' },
          { name: 'enabled', type: 'bool' },
          { name: 'fail_count', type: 'number' },
          { name: 'banned_until', type: 'date' },
          { name: 'last_error', type: 'text', max: 500 },
          { name: 'ban_count', type: 'number' },
          { name: 'ok_count', type: 'number' },
          { name: 'fail_total', type: 'number' },
          { name: 'vision', type: 'bool' },
          { name: 'cooldown_until', type: 'date' },
          { name: "created", type: "autodate", onCreate: true },
          { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
        ],
      })
      $app.save(col)
      try { $app.logger().info("gw_chain_nodes collection created") } catch (_) {}
    }
  } catch (err) {
    try { $app.logger().error("gw_chain_nodes bootstrap: " + String(err && err.message || err)) } catch (_) {}
  }
})

// GET /api/gw_chain_nodes?page=1&perPage=50&sort=-created&chain_id=...&origin=...
routerAdd("GET", "/api/gw_chain_nodes", function (e) {
  function ensureCollLocal() {
    try { return $app.findCollectionByNameOrId("gw_chain_nodes") } catch (_) {}
    var col = new Collection({
      type: "base",
      name: "gw_chain_nodes",
      listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
      fields: [
          { name: 'chain_id', type: 'text', max: 80 },
          { name: 'origin', type: 'text', max: 40 },
          { name: 'model', type: 'text', required: true, max: 200 },
          { name: 'position', type: 'number' },
          { name: 'enabled', type: 'bool' },
          { name: 'fail_count', type: 'number' },
          { name: 'banned_until', type: 'date' },
          { name: 'last_error', type: 'text', max: 500 },
          { name: 'ban_count', type: 'number' },
          { name: 'ok_count', type: 'number' },
          { name: 'fail_total', type: 'number' },
          { name: 'vision', type: 'bool' },
          { name: 'cooldown_until', type: 'date' },
        { name: "created", type: "autodate", onCreate: true },
        { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
      ],
    })
    $app.save(col)
    return $app.findCollectionByNameOrId("gw_chain_nodes")
  }
  try {
    ensureCollLocal()
    var info = e.requestInfo()
    var query = info.query || {}
    var page = parseInt(String(query.page || "1"), 10) || 1
    var perPage = parseInt(String(query.perPage || "50"), 10) || 50
    if (perPage > 200) perPage = 200
    var sort = String(query.sort || "position")
    var filterParts = []
    var params = {}
    if (query.chain_id !== undefined && query.chain_id !== "") {
      filterParts.push("chain_id = {:chain_id}")
      params.chain_id = String(query.chain_id)
    }
    if (query.origin !== undefined && query.origin !== "") {
      filterParts.push("origin = {:origin}")
      params.origin = String(query.origin)
    }
    var filter = filterParts.length > 0 ? filterParts.join(" && ") : ""
    var records = filter
      ? $app.findRecordsByFilter("gw_chain_nodes", filter, sort, perPage, (page - 1) * perPage, params)
      : $app.findRecordsByFilter("gw_chain_nodes", "", sort, perPage, (page - 1) * perPage)
    var items = []
    for (var i = 0; i < records.length; i++) {
      items.push(records[i].publicExport())
    }
    return e.json(200, { items: items, page: page, perPage: perPage, totalItems: items.length })
  } catch (err) {
    var msg = String(err && err.message || err)
    try { $app.logger().error("gw_chain_nodes list: " + msg) } catch (_) {}
    return e.json(500, { error: "list_failed", message: msg, fingerprint: msg.substring(0, 80) })
  }
})
// GET /api/gw_chain_nodes/{id}
routerAdd("GET", "/api/gw_chain_nodes/{id}", function (e) {
  try {
    var id = e.request.pathValue("id")
    if (!id) return e.json(400, { error: "id_required" })
    var rec = null
    try { rec = $app.findRecordById("gw_chain_nodes", id) } catch (_) { rec = null }
    if (!rec) return e.json(404, { error: "not_found" })
    return e.json(200, rec.publicExport())
  } catch (err) {
    var msg = String(err && err.message || err)
    return e.json(500, { error: "get_failed", message: msg, fingerprint: msg.substring(0, 80) })
  }
})
// POST /api/gw_chain_nodes  body 字段: chain_id, origin, model, position, enabled, fail_count, banned_until, last_error, ban_count, ok_count, fail_total, vision, cooldown_until
routerAdd("POST", "/api/gw_chain_nodes", function (e) {
  function ensureCollLocal() {
    try { return $app.findCollectionByNameOrId("gw_chain_nodes") } catch (_) {}
    var col = new Collection({
      type: "base",
      name: "gw_chain_nodes",
      listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
      fields: [
          { name: 'chain_id', type: 'text', max: 80 },
          { name: 'origin', type: 'text', max: 40 },
          { name: 'model', type: 'text', required: true, max: 200 },
          { name: 'position', type: 'number' },
          { name: 'enabled', type: 'bool' },
          { name: 'fail_count', type: 'number' },
          { name: 'banned_until', type: 'date' },
          { name: 'last_error', type: 'text', max: 500 },
          { name: 'ban_count', type: 'number' },
          { name: 'ok_count', type: 'number' },
          { name: 'fail_total', type: 'number' },
          { name: 'vision', type: 'bool' },
          { name: 'cooldown_until', type: 'date' },
        { name: "created", type: "autodate", onCreate: true },
        { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
      ],
    })
    $app.save(col)
    return $app.findCollectionByNameOrId("gw_chain_nodes")
  }
  try {
    var coll = ensureCollLocal()
    var body = e.requestInfo().body || {}
    var rec = new Record(coll)
    rec.set("chain_id", body.chain_id === undefined || body.chain_id === null ? "" : String(body.chain_id))
    rec.set("origin", body.origin === undefined || body.origin === null ? "" : String(body.origin))
    rec.set("model", body.model === undefined || body.model === null ? "" : String(body.model))
    rec.set("position", (body.position === undefined || body.position === null) ? 0 : Number(body.position))
    rec.set("enabled", !!body.enabled)
    rec.set("fail_count", (body.fail_count === undefined || body.fail_count === null) ? 0 : Number(body.fail_count))
    rec.set("banned_until", body.banned_until === undefined || body.banned_until === null ? "" : String(body.banned_until))
    rec.set("last_error", body.last_error === undefined || body.last_error === null ? "" : String(body.last_error))
    rec.set("ban_count", (body.ban_count === undefined || body.ban_count === null) ? 0 : Number(body.ban_count))
    rec.set("ok_count", (body.ok_count === undefined || body.ok_count === null) ? 0 : Number(body.ok_count))
    rec.set("fail_total", (body.fail_total === undefined || body.fail_total === null) ? 0 : Number(body.fail_total))
    rec.set("vision", !!body.vision)
    rec.set("cooldown_until", body.cooldown_until === undefined || body.cooldown_until === null ? "" : String(body.cooldown_until))
    var missing = false
    $app.runInTransaction(function (tx) {
      try { tx.findRecordById("gw_chains", rec.get("chain_id")) } catch (_) { missing = true; return }
      tx.save(rec)
    })
    if (missing) return e.json(409, { message: "链路已删除，请刷新" })
    return e.json(200, rec.publicExport())
  } catch (err) {
    var msg = String(err && err.message || err)
    try { $app.logger().error("gw_chain_nodes create: " + msg) } catch (_) {}
    return e.json(500, { error: "create_failed", message: msg, fingerprint: msg.substring(0, 80) })
  }
})
// PATCH /api/gw_chain_nodes/{id}  body 字段同 POST, 只更新 body 里出现的字段
routerAdd("PATCH", "/api/gw_chain_nodes/{id}", function (e) {
  try {
    var id = e.request.pathValue("id")
    if (!id) return e.json(400, { error: "id_required" })
    var rec = null
    try { rec = $app.findRecordById("gw_chain_nodes", id) } catch (_) { rec = null }
    if (!rec) return e.json(404, { error: "not_found" })
    var body = e.requestInfo().body || {}
    if ("chain_id" in body) rec.set("chain_id", body.chain_id === undefined || body.chain_id === null ? "" : String(body.chain_id))
    if ("origin" in body) rec.set("origin", body.origin === undefined || body.origin === null ? "" : String(body.origin))
    if ("model" in body) rec.set("model", body.model === undefined || body.model === null ? "" : String(body.model))
    if ("position" in body) rec.set("position", (body.position === undefined || body.position === null) ? 0 : Number(body.position))
    if ("enabled" in body) rec.set("enabled", !!body.enabled)
    if ("fail_count" in body) rec.set("fail_count", (body.fail_count === undefined || body.fail_count === null) ? 0 : Number(body.fail_count))
    if ("banned_until" in body) rec.set("banned_until", body.banned_until === undefined || body.banned_until === null ? "" : String(body.banned_until))
    if ("last_error" in body) rec.set("last_error", body.last_error === undefined || body.last_error === null ? "" : String(body.last_error))
    if ("ban_count" in body) rec.set("ban_count", (body.ban_count === undefined || body.ban_count === null) ? 0 : Number(body.ban_count))
    if ("ok_count" in body) rec.set("ok_count", (body.ok_count === undefined || body.ok_count === null) ? 0 : Number(body.ok_count))
    if ("fail_total" in body) rec.set("fail_total", (body.fail_total === undefined || body.fail_total === null) ? 0 : Number(body.fail_total))
    if ("vision" in body) rec.set("vision", !!body.vision)
    if ("cooldown_until" in body) rec.set("cooldown_until", body.cooldown_until === undefined || body.cooldown_until === null ? "" : String(body.cooldown_until))
    var missing = false
    $app.runInTransaction(function (tx) {
      try {
        tx.findRecordById("gw_chain_nodes", id)
        tx.findRecordById("gw_chains", rec.get("chain_id"))
      } catch (_) { missing = true; return }
      tx.save(rec)
    })
    if (missing) return e.json(409, { message: "链路或节点已删除，请刷新" })
    return e.json(200, rec.publicExport())
  } catch (err) {
    var msg = String(err && err.message || err)
    return e.json(500, { error: "update_failed", message: msg, fingerprint: msg.substring(0, 80) })
  }
})
// DELETE /api/gw_chain_nodes/{id}
routerAdd("DELETE", "/api/gw_chain_nodes/{id}", function (e) {
  try {
    var id = e.request.pathValue("id")
    if (!id) return e.json(400, { error: "id_required" })
    var rec = null
    try { rec = $app.findRecordById("gw_chain_nodes", id) } catch (_) { rec = null }
    if (!rec) return e.json(404, { error: "not_found" })
    $app.delete(rec)
    return e.json(200, { ok: true })
  } catch (err) {
    var msg = String(err && err.message || err)
    return e.json(500, { error: "delete_failed", message: msg, fingerprint: msg.substring(0, 80) })
  }
})
