// Run against seed-local only. All writes are scoped to new fixtures.
import assert from 'node:assert/strict'
import { modelName, probeBody, probeError } from '../server/pb_hooks/model-probe.cjs'

const base = process.env.GW_BASE
assert.match(base, /^http:\/\/(localhost|127\.0\.0\.1):\d+$/)
const admin = { 'x-admin-token': 'test-admin-dev', 'content-type': 'application/json' }
async function api(path, method = 'GET', body, status = 200, headers = admin) {
  const res = await fetch(base + '/__pb/api/' + path, { method, body: JSON.stringify(body), headers, redirect: 'error' })
  assert.equal(res.status, status, method + ' ' + path + ' got HTTP ' + res.status)
  return res.json()
}
const fixture = await api('gw/dashboard')
assert.ok(fixture.origins.length === 10 && fixture.origins.every(o => o.base_url.startsWith('http://127.0.0.1:8798/')) &&
  fixture.settings.gateway_key === 'sk-gw-test-key' && fixture.chains.length === 9, '需要独立 seed-local 测试库')
let total = 0
function pass(name, ok) {
  assert.ok(ok, name)
  total++
  console.log('PASS ' + name)
}
const good = fixture.origins.find(o => o.name === 'good')
const path = 'gw/origins/' + good.id
const keys = fixture.keys.filter(k => k.originId === good.id)
const probe = (model, keyId, status, headers) => api(path + '/models/probe', 'POST', { model, keyId }, status, headers)
const hits = () => fetch('http://127.0.0.1:8798/').then(r => r.json())
const list = await api(path + '/probe', 'POST')
pass('拉取模型列表返回首个提供列表的密钥 ID', list.modelsKeyId === keys[0].id && list.models.includes('m-good'))
const nodeList = () => api('gw_chain_nodes?perPage=200').then(data => data.items)
const original = await nodeList()
const before = await api('gw/dashboard')
const h0 = await hits()
await probe('probe-valid', null, 401, {})
await probe('probe-valid', fixture.keys.find(k => k.originId !== good.id).id, 409)
await api('gw/origins/missing/models/probe', 'POST', { model: 'x' }, 404)
for (const model of [' ', 'a\nb', 'x'.repeat(201), 123, null]) await probe(model, undefined, 400)
pass('未认证、跨上游密钥和无效模型不产生上游请求', (await hits()).good === h0.good)
const ok = await probe('probe-valid', keys[1].id)
const h1 = await hits()
pass('指定模型和密钥直连一次，不经调度', ok.ok && ok.status === 200 && ok.elapsedMs >= 0 &&
  h1['probe-valid'] === (h0['probe-valid'] || 0) + 1 && h1.probeB === (h0.probeB || 0) + 1 && h1.good === h0.good + 1)
for (const [model, status] of [['probe-invalid', 200], ['probe-empty', 200], ['probe-oversize', 200], ['probe-limit', 429]]) {
  const data = await probe(model)
  pass('失败识别且不泄露响应正文：' + model, !data.ok && data.status === status && data.error && !JSON.stringify(data).includes('private mock'))
}
const after = await api('gw/dashboard')
assert.deepEqual(before.keys, after.keys)
assert.deepEqual(before.cursors, after.cursors)
assert.deepEqual(await nodeList(), original)
pass('失败不重试，密钥、轮询和节点计数不变', (await hits()).good === h1.good + 4)
pass('兼容推理模型的最短请求与结果判定', !modelName('a\tb') && JSON.parse(probeBody('openai/gpt-5-mini')).max_completion_tokens === 32 &&
  !probeError(200, '{"choices":[{"message":{"role":"assistant","reasoning_content":"OK"}}]}') && probeError(200, '<html>error</html>'))

const created = []
const chainPath = id => 'gw_chains/' + id
const remove = (id, count, status, headers) => api(chainPath(id) + '?expected_nodes=' + count, 'DELETE', undefined, status, headers)
try {
  const make = async (sort) => {
    const row = await api('gw_chains', 'POST', { name: 'test-' + sort, alias: '', sort, enabled: true })
    created.push(row.id)
    return row.id
  }
  const id = await make(100)
  const survivor = await make(101)
  const node = { chain_id: id, origin: good.id, model: 'test-deletion', enabled: true, position: 0 }
  await api('gw_chain_nodes', 'POST', node)
  await remove(id, 1, 401, {})
  await remove(id, 'invalid', 400)
  await remove(id, 0, 409)
  pass('未登录或节点数量过期时不删除、不改名', (await nodeList()).length === original.length + 1 &&
    (await api('gw/dashboard')).chains.find(row => row.id === survivor).alias === '')
  const deleted = await remove(id, 1)
  created.shift()
  const kept = await api('gw/dashboard?chain_id=' + id)
  pass('整链删除及节点级联，原链路和密钥保留', deleted.deletedNodes === 1 && kept.chainId === fixture.chainId &&
    !kept.chains.some(row => row.id === id) && kept.keys.length === fixture.keys.length && kept.origins.length === fixture.origins.length)
  assert.deepEqual(await nodeList(), original)
  pass('后续隐式别名按删除前的序号固化', kept.chains.find(row => row.id === survivor).alias === 'chain-11')
  await remove(id, 0, 404)
  await api('gw_chain_nodes', 'POST', node, 409)
  await api('gw_chain_nodes/' + original[0].id, 'PATCH', { chain_id: id }, 409)
  pass('重复删除返回 404，失效链路不可新增或移入节点', (await nodeList()).length === original.length)
  const race = await Promise.all([0, 1].map(async () => {
    const res = await fetch(base + '/api/' + chainPath(survivor) + '?expected_nodes=0', { method: 'DELETE', headers: admin, redirect: 'error' })
    await res.text()
    return res.status
  }))
  const rows = (await api('gw/dashboard')).chains
  pass('同一空链路并发删除只成功一次', race.sort().join() === '200,404' && rows.length === fixture.chains.length)
  created.pop()
} finally {
  for (const id of created) if ((await api('gw/dashboard')).chains.some(c => c.id === id)) await api(chainPath(id), 'DELETE')
}
console.log('ALL PASS ' + total)
