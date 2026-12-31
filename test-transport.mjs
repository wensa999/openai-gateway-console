// Local-only fixtures: node server/mock-upstream.mjs 8798; seed-local first.
import assert from 'node:assert/strict'
import { gzipSync } from 'node:zlib'
const base = process.env.GW_BASE
assert.match(base, /^http:\/\/(localhost|127\.0\.0\.1):\d+$/)
const admin = { 'x-admin-token': 'test-admin-dev', 'content-type': 'application/json' }
const auth = { authorization: 'Bearer sk-gw-test-key', 'content-type': 'application/json' }
let passed = 0
const check = (name, ok) => { assert.ok(ok, name); console.log('PASS', name); passed++ }
async function api(path, method='GET', body) {
  const r = await fetch(base+'/api/'+path, {method, headers:admin, redirect:'error', body:body && JSON.stringify(body)})
  assert.equal(r.status,200,await r.clone().text())
  return r.json()
}
const state = await api('gw/dashboard')
assert.equal(state.settings.gateway_key, 'sk-gw-test-key')
assert.ok(state.origins.every(o=>o.base_url.startsWith('http://127.0.0.1:8798/')))
const fixtures = []
async function fixture(name, timeout=5) {
  const alias='transport-'+name+'-'+Date.now()
  const origin=await api('gw_origins','POST',{name:alias,base_url:`http://127.0.0.1:8798/${name}/v1`,enabled:true,timeout_sec:timeout})
  const chain=await api('gw_chains','POST',{name:alias,alias,enabled:true})
  const key=await api('gw_keys','POST',{origin:origin.id,key:'mock-transport-key',enabled:true})
  const node=await api('gw_chain_nodes','POST',{chain_id:chain.id,origin:origin.id,model:'mock-transport',enabled:true})
  const f={alias,origin,chain,key,node}; fixtures.push(f); return f
}
function post(alias, body={}, path='chat/completions', extra={}) {
  return fetch(base+'/v1/'+path,{method:'POST',headers:auth,body:JSON.stringify({model:alias,messages:[{role:'user',content:'hi'}],...body}),...extra})
}
const hits=()=>fetch('http://127.0.0.1:8798/').then(r=>r.json())
const delay=ms=>new Promise(r=>setTimeout(r,ms))
try {
  await api('gw/settings','PATCH',{routing_mode:'fallback',retry_same_node:true,key_rotation:true,node_timeout_sec:2,request_budget_sec:20,stream_idle_sec:10})
  const binary=await fixture('binary')
  const r=await post(binary.alias,{input:'test'},'audio/speech')
  check('binary preserves upstream 201 status',r.status===201)
  check('binary preserves bytes including non-UTF8',Buffer.from(await r.arrayBuffer()).equals(Buffer.from([0,255,254,128,1,2,13,10])))
  check('request-id and ratelimit headers preserved',r.headers.get('x-request-id')==='mock-binary' && r.headers.get('x-ratelimit-remaining-requests')==='99')
  check('private outputs never cached',r.headers.get('cache-control').includes('no-store'))
  const echo=await fixture('echo')
  const embedding=await (await post(echo.alias,{input:'test'},'embeddings')).json()
  check('embeddings receives no injected stream property',!('stream' in embedding))
  const toolResponse=await (await post(echo.alias,{tools:[{type:'function',function:{name:'example',parameters:{type:'object'}}}],tool_choice:'auto'})).json()
  check('tool definitions preserved',toolResponse.tools[0].function.name==='example' && toolResponse.tool_choice==='auto')
  check('binary responses opt out of transformations',r.headers.get('cache-control').includes('no-transform'))
  const gzipHeaders={...auth, 'content-encoding':'gzip'}
  const gzipPost=(data,headers=gzipHeaders,path='/v1/chat/completions')=>fetch(base+path,{method:'POST',headers,body:data,redirect:'error'})
  const large='你好 🌏 0123456789 '.repeat(8000)
  const compressed=gzipSync(JSON.stringify({model:echo.alias,messages:[{role:'user',content:large}],tools:toolResponse.tools}))
  const z=await gzipPost(compressed)
  const echoed=await z.json()
  check('gzip preserves UTF-8 conversation and tools without forwarding content-encoding',z.status===200 &&
      echoed.messages[0].content===large && echoed.tools[0].function.name==='example' && z.headers.get('x-request-id')!=='unexpected-encoding')
  check('JSON eligible for edge compression but still private and never cached',z.headers.get('cache-control')==='private, no-store' &&
      z.headers.get('vary')?.toLowerCase().includes('accept-encoding') && z.headers.get('server-timing').includes('input;dur='))
  const nt=await post(echo.alias,{input:'ok'},'moderations')
  check('upstream no-transform respected even on JSON',nt.ok && nt.headers.get('cache-control').includes('no-transform'));await nt.text()
  const pre=await fetch(base+'/api/gw/v1/responses',{method:'OPTIONS'})
  check('gzip advertised on gateway preflight',pre.status===204 && pre.headers.get('accept-encoding')?.includes('gzip') &&
      pre.headers.get('access-control-allow-headers').includes('content-encoding'))
  const alt=await gzipPost(compressed,{...gzipHeaders,'content-encoding':'GZip'},'/api/gw/v1/responses')
  check('alternate prefix accepts gzip on responses',alt.ok && (await alt.json()).messages[0].content===large)
  const beforeBad=(await hits()).echo
  for(const [label,data,headers,status] of [
    ['auth checked first',Buffer.from('bad'),{'content-encoding':'gzip'},401],
    ['invalid gzip',Buffer.from('not gzip'),gzipHeaders,400],
    ['truncated gzip',compressed.subarray(0,-9),gzipHeaders,400],
    ['invalid JSON object',gzipSync('[]'),gzipHeaders,400],
    ['unknown encoding',compressed,{...auth,'content-encoding':'br'},415],
    ['stacked encodings',compressed,{...auth,'content-encoding':'gzip, gzip'},415],
    ['inflated size limited',gzipSync(JSON.stringify({model:echo.alias,input:'x'.repeat(4*1024*1024)})),gzipHeaders,413],
    ['encoded size limited',Buffer.alloc(4*1024*1024+1),gzipHeaders,413],
  ]){
    const bad=await gzipPost(data,headers)
    check(label,bad.status===status && (await bad.json()).error.type===(status===401?'gateway_auth_error':'invalid_request_error'))
  }
  check('rejected input never called upstream',(await hits()).echo===beforeBad)
  const stream=await fixture('streamslow')
  const started=performance.now()
  const sr=await gzipPost(gzipSync(JSON.stringify({model:stream.alias,stream:true,messages:[{role:'user',content:large}]})))
  check('compressed upload retains SSE response',sr.ok && sr.headers.get('content-type').includes('text/event-stream'))
  const reader=sr.body.getReader()
  const first=await reader.read()
  const firstMs=performance.now()-started
  let text=new TextDecoder().decode(first.value)
  while(true){const {value,done}=await reader.read();if(done)break;text+=new TextDecoder().decode(value)}
  const totalMs=performance.now()-started
  check('SSE first chunk arrives before delayed final chunk',firstMs<900 && totalMs-firstMs>600)
  check('SSE heartbeat, CRLF, data and DONE preserved',text.includes(': heartbeat\r\n\r\n') && text.includes('first') && text.includes('last') && text.endsWith('data: [DONE]\r\n\r\n'))
  check('SSE disables intermediary buffering',sr.headers.get('x-accel-buffering')==='no' && sr.headers.get('cache-control').includes('no-transform'))
  console.log('SSE timing ms',JSON.stringify({firstMs:Math.round(firstMs),totalMs:Math.round(totalMs)}))
  // Local workerd detects a disconnected socket on write. Check a live SSE with
  // frequent writes, then a truly silent upstream independently (idle watchdog).
  const active=await fixture('streamactive')
  const beforeCancel=(await hits())['streamactive-cancelled']||0
  const controller=new AbortController()
  const cancelled=await post(active.alias,{stream:true},'chat/completions',{signal:controller.signal})
  assert.equal(cancelled.status,200)
  assert.equal((await cancelled.body.getReader().read()).done,false)
  const abortTime=performance.now()
  controller.abort()
  while(performance.now()-abortTime<1500 && ((await hits())['streamactive-cancelled']||0)===beforeCancel) await delay(40)
  check('client abort closes active upstream before its normal end', (await hits())['streamactive-cancelled']===beforeCancel+1)
  console.log('SSE cancel ms',Math.round(performance.now()-abortTime))
  const idle=await fixture('streamidle')
  const beforeIdle=(await hits())['streamidle-cancelled']||0
  const ir=await post(idle.alias,{stream:true}); const t=performance.now()
  assert.equal(ir.status,200)
  let errored=false
  try { await ir.text() } catch { errored=true }
  const elapsed=performance.now()-t
  check('silent SSE ends at idle timeout, not the shorter node timeout',errored && elapsed>=9000 && elapsed<12500)
  await delay(150)
  check('idle watchdog cancels the silent upstream',(await hits())['streamidle-cancelled']===beforeIdle+1)
  const rate=await fixture('retryafter')
  const rateBefore=(await hits()).retryafter||0
  const rr=await post(rate.alias); await rr.text()
  check('Retry-After propagated without immediate duplicate',rr.status===429 && rr.headers.get('retry-after')==='20' && (await hits()).retryafter===rateBefore+1)
  const slow=await fixture('slow',30)
  const good=state.origins.find(o=>o.name==='good')
  await api('gw_chain_nodes','POST',{chain_id:slow.chain.id,origin:good.id,model:'backup',position:1,enabled:true})
  const slowBefore=(await hits()).slow||0
  const t0=performance.now(); const failover=await post(slow.alias); await failover.text()
  check('global timeout caps origin timeout and skips same-node retry',failover.status===200 && performance.now()-t0<3500 && (await hits()).slow===slowBefore+1)
  check('failover uses exactly two attempts',failover.headers.get('x-gateway-attempts')==='2')
  const diag=await fixture('slow',30)
  await api('gw_chain_nodes','POST',{chain_id:diag.chain.id,origin:good.id,model:'backup',position:1,enabled:true})
  const diagnostic=await api('gw/test','POST',{chain_id:diag.chain.id,prompt:'test cap'})
  check('test bench shares global timeout and switches upstream', diagnostic.ok && diagnostic.jumps.length===2 && diagnostic.elapsedMs<3500)
  await api('gw_chain_nodes/'+echo.node.id,'PATCH',{vision:false})
  const noVision=await post(echo.alias,{messages:[{role:'user',content:[{type:'image_url',image_url:{url:'data:image/png;base64,AA=='}}]}]})
  check('image without a vision node reports a client error',noVision.status===400 && (await noVision.json()).message.includes('图片'))
  await api('gw_keys/'+echo.key.id,'PATCH',{enabled:false})
  const disabled=await post(echo.alias); await disabled.text()
  check('disabled upstream key takes effect next request',disabled.status===503)
  await api('gw/settings','PATCH',{gateway_key:'rotated-local-key'})
  const revoked=await post(binary.alias);await revoked.text()
  check('gateway key revocation is immediate (no stale auth cache)',revoked.status===401)
  await api('gw/settings','PATCH',{gateway_key:state.settings.gateway_key})
  const previous=await hits()
  const requests=await Promise.all(Array.from({length:8},()=>post('keys')))
  await Promise.all(requests.map(r=>r.text()))
  const after=await hits()
  check('concurrent requests succeed with equal atomic key rotation',requests.every(r=>r.status===200) && after.keyA-(previous.keyA||0)===4 && after.keyB-(previous.keyB||0)===4)
} finally {
  await api('gw/settings','PATCH',state.settings)
  for(const {chain,origin} of fixtures){await api('gw_chains/'+chain.id,'DELETE');await api('gw_origins/'+origin.id,'DELETE')}
}
console.log('ALL PASS',passed)
