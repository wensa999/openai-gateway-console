// 只在 seed-local.mjs 初始化的隔离 Worker / mock-upstream 上运行。
import assert from 'node:assert/strict'
import { exhaustedQuota } from './server/pb_hooks/quota.cjs'

const base = process.env.GW_BASE
assert.match(base, /^http:\/\/(localhost|127\.0\.0\.1):\d+$/)
const admin = { 'x-admin-token': 'test-admin-dev', 'content-type': 'application/json' }
let passed = 0
const check = (title, ok) => { assert.ok(ok, title); console.log('PASS', title); passed++ }
const error = (code, message) => JSON.stringify({ error: { code, message } })
for (const [status, raw, expected] of [
  [429, error('insufficient_quota', 'You exceeded your current quota, please check your plan and billing details.'), true],
  [402, error('Insufficient Balance', 'Insufficient Balance'), true],
  [403, error('insufficient_user_quota', '用户额度不足，请充值'), true],
  [400, '余额不足', true],
  [403, error('token_quota_exhausted', '令牌额度已用尽'), true],
  [403, error('insufficient_user_quota', '用户额度不足，剩余额度：$0.00'), true],
  [403, error('insufficient_user_quota', '用户额度不足，剩余额度：$0.15'), false],
  [403, error('insufficient_quota', '本月配额已用完'), false],
  [403, error('daily_limit', '额度已用完'), false],
  [403, error('insufficient_quota', '渠道余额不足'), false],
  [403, error('insufficient_quota', '预扣费额度失败，用户额度不足'), false],
  [429, error('insufficient_quota', 'Quota exhausted. Try again tomorrow.'), false],
  [200, error('billing_hard_limit_reached', ''), true],
  [429, error('rate_limit_exceeded', 'Too many requests'), false],
  [429, error('insufficient_quota', 'Daily quota exhausted, resets at midnight'), false],
  [429, error('insufficient_quota', '今日额度已用尽，明日重置'), false],
  [403, error('permission_denied', '额度用尽'), false],
  [402, 'Payment Required', false],
  [403, '<html>余额不足</html>', false],
  [401, error('invalid_api_key', '额度用尽'), false],
  [500, error('insufficient_quota', '余额不足'), false],
  [402, 'Insufficient credits for requested max_tokens', false],
  [200, JSON.stringify({ choices: [{message:{content:'额度已用完'}}] }), false],
  [200, JSON.stringify({message:'余额不足'}), false],
  [200, 'data: {"choices":[{"delta":{"content":"余额不足"}}]}\n\ndata: {"error":{"code":"insufficient_quota"}}\n\n', false],
]) check(`分类 ${status} ${raw.slice(0,45)}`, exhaustedQuota(status, raw) === expected)

async function api(path, method='GET', data) {
  const r = await fetch(base + '/api/' + path, { method, headers: admin, redirect: 'error', body: data && JSON.stringify(data) })
  assert.equal(r.status, 200, `${path} HTTP ${r.status}`)
  return r.json()
}
const state = await api('gw/dashboard')
assert.equal(state.settings.gateway_key,'sk-gw-test-key')
assert.ok(state.origins.every(o => o.base_url.startsWith('http://127.0.0.1:8798/')))
const fixture = 'quota-' + Date.now()
const origin = await api('gw_origins','POST',{ name: fixture, base_url:'http://127.0.0.1:8798/quota/v1', enabled:true, timeout_sec:5 })
const chain = await api('gw_chains','POST',{ name: fixture, alias: fixture, enabled:true })
const node = await api('gw_chain_nodes','POST',{chain_id:chain.id,origin:origin.id,model:'mock-quota',enabled:true})
const dashboard = () => api('gw/dashboard?chain_id=' + chain.id)
const keys = async () => (await dashboard()).keys.filter(k => k.originId === origin.id)
const toggle = (value) => api('gw_origins/'+origin.id,'PATCH',{auto_remove_exhausted:value})
const add = (suffix) => api('gw_keys','POST',{origin:origin.id,key:'fake-quota-'+suffix,enabled:true})
const clear = async () => {for(const k of await keys()) await api('gw_keys/'+k.id,'DELETE')}
const chat = (stream=false) => fetch(base + '/v1/chat/completions', { method:'POST',headers:{ authorization:'Bearer sk-gw-test-key','content-type':'application/json' },body:JSON.stringify({model:fixture,stream,messages:[{role:'user',content:'hi'}]}) })
try {
  await api('gw/settings','PATCH',{key_rotation:false,retry_same_node:false})
  check('默认关闭',origin.auto_remove_exhausted===false)
  await add('empty'); await chat()
  check('关闭时保留密钥',(await keys()).length===1)
  await api('gw/nodes/'+node.id+'/probe','POST')
  await toggle('false');check('字符串 false 不会误开启',(await dashboard()).origins.find(o=>o.id===origin.id).auto_remove_exhausted===false)
  await toggle(true)
  const good = await add('active')
  const before = (await dashboard()).nodes[0].failTotal
  const r=await chat()
  check('删除耗尽密钥并在同一节点切到第二把',r.status===200 && r.headers.get('x-gateway-attempts')==='2' && (await keys()).length===1 && (await keys())[0].id===good.id)
  check('未处罚节点',(await dashboard()).nodes[0].failTotal===before)
  check('开关只按上游生效',(await dashboard()).origins.filter(o=>o.auto_remove_exhausted).length===1)
  check('导出保留开关',(await api('gw/export')).origins.find(o=>o.name===fixture).auto_remove_exhausted===true)
  await clear();await add('zh');const exhausted=await chat()
  const after=(await dashboard()).nodes[0]
  check('最后一把用尽后无密钥，不封禁节点',exhausted.status===503 && after.nodeStatus==='nokey' && !after.bannedRemainSec && after.failTotal===before)
  await add('message');await chat();check('正常回复中提到额度用尽不删除',(await keys()).length===1)
  await clear();await add('rate');await chat();check('普通 429 不删除',(await keys()).length===1)
  await clear();await add('empty');await add('active')
  const test=await api('gw/test','POST',{chain_id:chain.id,prompt:'test'})
  check('测试台清理并自动换密钥',test.ok && test.jumps[0].error.includes('已自动移除') && (await keys()).length===1)
  for(const [type,id] of [['origins',origin.id],['nodes',node.id]]) {
    await clear();await add('zh');const probe=await api(`gw/${type}/${id}/probe`,'POST')
    check(`${type} 测活清理`,probe.keys[0].removed===true && (await keys()).length===0)
  }
  await add('stream');await add('active');const stream=await chat(true);const text=await stream.text()
  check('首个 SSE 错误分片跨块，换密钥并保持 SSE 完整',stream.status===200 && text.includes('hello ') && text.includes('[DONE]') && !text.includes('insufficient') && (await keys()).length===1)
  await clear();const slow=await add('slow');const inFlight=chat();await new Promise(r=>setTimeout(r,180));await toggle(false);await inFlight
  check('途中关闭不删除',(await keys())[0]?.id===slow.id)
  await toggle(true);const changing=chat();await new Promise(r=>setTimeout(r,180));await api('gw_keys/'+slow.id,'PATCH',{key:'fake-quota-new'});await changing
  check('途中替换密钥不误删',(await keys())[0]?.id===slow.id)
  await clear();await add('slow');const parallel=await Promise.all([chat(),chat()]);check('并发移除幂等',parallel.every(r=>r.status===503) && !(await keys()).length)
  // Two models share the same exhausted pool. Only actual calls count against the budget.
  await add('empty')
  const backup = state.origins.find(o => o.name === 'good')
  await api('gw_chain_nodes','POST',{chain_id:chain.id,origin:origin.id,model:'same-pool',position:1,enabled:true})
  await api('gw_chain_nodes','POST',{chain_id:chain.id,origin:backup.id,model:'backup',position:2,enabled:true})
  await api('gw/settings','PATCH',{routing_mode:'fallback',max_attempts:2,failover_enabled:true})
  const hits = () => fetch('http://127.0.0.1:8798/').then(r => r.json())
  const previous = await hits()
  const switched = await chat()
  check('同一上游耗尽后跳过空池，不重复请求或消耗备选预算', switched.status===200 &&
    switched.headers.get('x-gateway-attempts')==='2' && switched.headers.get('x-gateway-node')==='good/backup' &&
    (await switched.json()).choices[0].message.content==='ok from good' && (await hits()).quota===previous.quota+1)
  await api('gw/settings','PATCH',{max_attempts:1,failover_enabled:false})
  const diagnostic = await api('gw/test','POST',{chain_id:chain.id,prompt:'skip empty pools'})
  check('测试台跳过空池，未开启故障转移也能使用首个有效节点', diagnostic.ok && diagnostic.attempts===1 &&
    diagnostic.jumps.length===3 && diagnostic.jumps.slice(0,2).every(j=>j.skipped && j.error.includes('没有可用密钥')) &&
    diagnostic.jumps[2].node==='backup' && diagnostic.content==='ok from good')
  const logs=(await api('gw_logs?chain_id='+chain.id)).items
  check('日志保留移除事件且不含密钥明文',logs.some(row=>row.ok && row.detail?.quotaEvents?.length) && !JSON.stringify(logs).includes('fake-quota-'))
} finally {
  const { key_rotation, retry_same_node, routing_mode, max_attempts, failover_enabled } = state.settings
  await api('gw/settings','PATCH',{key_rotation, retry_same_node, routing_mode, max_attempts, failover_enabled})
  await api('gw_chains/'+chain.id,'DELETE');await api('gw_origins/'+origin.id,'DELETE')
}
console.log('ALL PASS',passed)
