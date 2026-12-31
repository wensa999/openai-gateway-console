/// <reference path="../pb_data/types.d.ts" />
// pb_hooks/gw_chains.pb.js — 业务 collection + REST CRUD 路由 (self-contained)
//
// 由 mcp__rh-pb-hooks__install_business_collection 装. 不要直接 Read+Write 这个文件.
// 业务字段: name:text, sort:number, enabled:bool, alias:text
// 路由: list,get,create,update,delete
// list filter 字段: (none)
// list 默认排序: sort

onBootstrap(function (e) {
  e.next()
  try {
    var existing = null
    try { existing = $app.findCollectionByNameOrId("gw_chains") } catch (_) { existing = null }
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
      addField({ name: 'sort', type: 'number' })
      addField({ name: 'enabled', type: 'bool' })
      addField({ name: 'alias', type: 'text', max: 80 })
      addField({ name: "created", type: "autodate", onCreate: true })
      addField({ name: "updated", type: "autodate", onCreate: true, onUpdate: true })
      if (changed) {
        $app.save(existing)
        try { $app.logger().info("gw_chains collection upgraded") } catch (_) {}
      }
    } else {
      var col = new Collection({
        type: "base",
        name: "gw_chains",
        listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
        fields: [
          { name: 'name', type: 'text', required: true, max: 80 },
          { name: 'sort', type: 'number' },
          { name: 'enabled', type: 'bool' },
          { name: 'alias', type: 'text', max: 80 },
          { name: "created", type: "autodate", onCreate: true },
          { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
        ],
      })
      $app.save(col)
      try { $app.logger().info("gw_chains collection created") } catch (_) {}
    }
  } catch (err) {
    try { $app.logger().error("gw_chains bootstrap: " + String(err && err.message || err)) } catch (_) {}
  }
})

// GET /api/gw_chains?page=1&perPage=50&sort=-created
routerAdd("GET", "/api/gw_chains", function (e) {
  function ensureCollLocal() {
    try { return $app.findCollectionByNameOrId("gw_chains") } catch (_) {}
    var col = new Collection({
      type: "base",
      name: "gw_chains",
      listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
      fields: [
          { name: 'name', type: 'text', required: true, max: 80 },
          { name: 'sort', type: 'number' },
          { name: 'enabled', type: 'bool' },
          { name: 'alias', type: 'text', max: 80 },
        { name: "created", type: "autodate", onCreate: true },
        { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
      ],
    })
    $app.save(col)
    return $app.findCollectionByNameOrId("gw_chains")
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
      ? $app.findRecordsByFilter("gw_chains", filter, sort, perPage, (page - 1) * perPage, params)
      : $app.findRecordsByFilter("gw_chains", "", sort, perPage, (page - 1) * perPage)
    var items = []
    for (var i = 0; i < records.length; i++) {
      items.push(records[i].publicExport())
    }
    return e.json(200, { items: items, page: page, perPage: perPage, totalItems: items.length })
  } catch (err) {
    var msg = String(err && err.message || err)
    try { $app.logger().error("gw_chains list: " + msg) } catch (_) {}
    return e.json(500, { error: "list_failed", message: msg, fingerprint: msg.substring(0, 80) })
  }
})
// GET /api/gw_chains/{id}
routerAdd("GET", "/api/gw_chains/{id}", function (e) {
  try {
    var id = e.request.pathValue("id")
    if (!id) return e.json(400, { error: "id_required" })
    var rec = null
    try { rec = $app.findRecordById("gw_chains", id) } catch (_) { rec = null }
    if (!rec) return e.json(404, { error: "not_found" })
    return e.json(200, rec.publicExport())
  } catch (err) {
    var msg = String(err && err.message || err)
    return e.json(500, { error: "get_failed", message: msg, fingerprint: msg.substring(0, 80) })
  }
})
// POST /api/gw_chains  body 字段: name, sort, enabled, alias
routerAdd("POST", "/api/gw_chains", function (e) {
  function ensureCollLocal() {
    try { return $app.findCollectionByNameOrId("gw_chains") } catch (_) {}
    var col = new Collection({
      type: "base",
      name: "gw_chains",
      listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
      fields: [
          { name: 'name', type: 'text', required: true, max: 80 },
          { name: 'sort', type: 'number' },
          { name: 'enabled', type: 'bool' },
          { name: 'alias', type: 'text', max: 80 },
        { name: "created", type: "autodate", onCreate: true },
        { name: "updated", type: "autodate", onCreate: true, onUpdate: true },
      ],
    })
    $app.save(col)
    return $app.findCollectionByNameOrId("gw_chains")
  }
  try {
    var coll = ensureCollLocal()
    var body = e.requestInfo().body || {}
    var rec = new Record(coll)
    rec.set("name", body.name === undefined || body.name === null ? "" : String(body.name))
    rec.set("sort", (body.sort === undefined || body.sort === null) ? 0 : Number(body.sort))
    rec.set("enabled", !!body.enabled)
    rec.set("alias", body.alias === undefined || body.alias === null ? "" : String(body.alias))
    $app.save(rec)
    return e.json(200, rec.publicExport())
  } catch (err) {
    var msg = String(err && err.message || err)
    try { $app.logger().error("gw_chains create: " + msg) } catch (_) {}
    return e.json(500, { error: "create_failed", message: msg, fingerprint: msg.substring(0, 80) })
  }
})
// PATCH /api/gw_chains/{id}  body 字段同 POST, 只更新 body 里出现的字段
routerAdd("PATCH", "/api/gw_chains/{id}", function (e) {
  try {
    var id = e.request.pathValue("id")
    if (!id) return e.json(400, { error: "id_required" })
    var rec = null
    try { rec = $app.findRecordById("gw_chains", id) } catch (_) { rec = null }
    if (!rec) return e.json(404, { error: "not_found" })
    var body = e.requestInfo().body || {}
    if ("name" in body) rec.set("name", body.name === undefined || body.name === null ? "" : String(body.name))
    if ("sort" in body) rec.set("sort", (body.sort === undefined || body.sort === null) ? 0 : Number(body.sort))
    if ("enabled" in body) rec.set("enabled", !!body.enabled)
    if ("alias" in body) rec.set("alias", body.alias === undefined || body.alias === null ? "" : String(body.alias))
    $app.save(rec)
    return e.json(200, rec.publicExport())
  } catch (err) {
    var msg = String(err && err.message || err)
    return e.json(500, { error: "update_failed", message: msg, fingerprint: msg.substring(0, 80) })
  }
})
// DELETE /api/gw_chains/{id}
routerAdd("DELETE", "/api/gw_chains/{id}", function (e) {
  try {
    var id = e.request.pathValue("id")
    if (!id) return e.json(400, { error: "id_required" })
    var expected = (e.requestInfo().query || {}).expected_nodes
    if (expected != null && !/^\d{1,9}$/.test(String(expected))) return e.json(400, { message: "节点数量无效" })
    var status = 200
    var deletedNodes = 0
    $app.runInTransaction(function (tx) {
      var chains = tx.findRecordsByFilter("gw_chains", "", "sort", 0, 0)
      var target = chains.find(function (row) { return row.id === id })
      if (!target) { status = 404; return }
      var nodes = tx.findRecordsByFilter("gw_chain_nodes", "chain_id = {:id}", "", 0, 0, { id: id })
      if (chains.length < 2 || (expected != null && nodes.length !== Number(expected))) { status = 409; return }
      chains.forEach(function (chain, i) {
        if (chain.id !== id && !chain.get("alias")) {
          chain.set("alias", i === 0 ? "auto" : "chain-" + (i + 1))
          tx.save(chain)
        }
      })
      nodes.forEach(function (node) { tx.delete(node) })
      deletedNodes = nodes.length
      tx.delete(target)
    })
    if (status === 404) return e.json(404, { message: "链路不存在，请刷新" })
    if (status === 409) return e.json(409, { message: "至少保留一条链路，且节点数量须与确认时一致，请刷新后重试" })
    return e.json(200, { ok: true, deletedNodes: deletedNodes })
  } catch (err) {
    var msg = String(err && err.message || err)
    return e.json(500, { error: "delete_failed", message: msg, fingerprint: msg.substring(0, 80) })
  }
})
