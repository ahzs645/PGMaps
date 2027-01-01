import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createHash} from 'node:crypto';
import {handleRequest,parseRange,reserve} from './budget-gateway.mjs';
test('bounded ranges and rejects invalid/multiple ranges',()=>{assert.deepEqual(parseRange('bytes=0-4',10,false),{offset:0,length:5,partial:true});assert.equal(parseRange('bytes=2-4,6-8',10,false),null);assert.equal(parseRange(null,10,false),null);assert.equal(parseRange('bytes=0-2000000',2000001,false),null)});
test('daily and monthly quota reset and byte limit',()=>{const l={monthlyReads:2,dailyReads:1,monthlyBytes:10,bulkReads:2,bulkBytes:10};let x=reserve(null,'2026-12-30T00:00Z',l,3);assert(x.accepted);assert(!reserve(x.state,'2026-12-30T05:00Z',l,3).accepted);x=reserve(x.state,'2026-12-31T00:00Z',l,5);assert(x.accepted);assert(!reserve(x.state,'2026-12-31T00:00Z',l,1).accepted);assert(reserve(x.state,'2027-01-18T00:00Z',l,8).accepted);assert(!reserve(null,'2027-01-18T00:00Z',l,11).accepted)});
const file=Buffer.from(Array.from({length:2048},(_,i)=>(i*13+7)%256)),sha=createHash('sha256').update(file).digest('hex');
function environment(max=3,opts={}){
 let state=null,reads=0,sharedReads=0;const cacheMap=new Map();
 const l={monthlyReads:max,dailyReads:max,monthlyBytes:1e8,bulkReads:opts.bulkLimit??max,bulkBytes:opts.bulkBytes??1e8};
 const env={RELEASE_ID:'fixture-release',ASSETS_JSON:JSON.stringify({'demo.pmtiles':{key:'release/local-fixture/immutable-key',access:'public-reviewed',rightsReceipt:'local mock fixture only; no release authorized',size:file.length,sha256:sha,wholeAllowed:false}}),READ_BUDGET:{getByName:n=>{assert.equal(n,'pgmaps');return{reserve:async()=>{sharedReads++;return{granted:!opts.sharedDenied}}}}},MINING_BUDGET:{idFromName:n=>n,get:()=>({fetch:async (u,i)=>{if(opts.noBudget)throw Error('unavailable');const {length,bulk}=JSON.parse(i.body);const r=reserve(state,'2026-12-30T00:00Z',l,length,bulk);if(r.accepted)state=r.state;return new Response(null,{status:r.accepted?204:429})}})},DATA:{get:async(k,o)=>{reads++;const {offset,length}=o.range;const b=file.subarray(offset,offset+length);return{size:file.length,range:{offset,length},arrayBuffer:async()=>b}}}};
 const cache={match:async k=>cacheMap.get(k.url)?.clone(),put:async(k,v)=>{cacheMap.set(k.url,v.clone())}};
 const req=(range,method='GET',name='demo.pmtiles')=>handleRequest(new Request('https://example.test/mining/v1/fixture-release/'+name,{method,headers:range?{Range:range}:{}}),env,{waitUntil:p=>void p},cache);
 return {req,env,cache,get reads(){return reads},get sharedReads(){return sharedReads},get state(){return state}};
}
test('three new origin calls exactly, cache still served after cutoff; HEAD free; invalid ranges and unknown asset rejected',async()=>{
 const e=environment();const head=await e.req(null,'HEAD');assert.equal(head.status,200);assert.equal(e.reads,0);
 assert.equal((await e.req('bytes=0-15','GET','other')).status,404);assert.equal((await e.req('bytes=999999999-9999999999')).status,416);assert.equal(e.reads,0);
 for(const x of [0,32,64]){const r=await e.req('bytes='+x+'-'+(x+31));assert.equal(r.status,206);assert.equal(r.headers.get('Content-Range'),'bytes '+x+'-'+(x+31)+'/'+file.length);assert.deepEqual(Buffer.from(await r.arrayBuffer()),file.subarray(x,x+32))}
 assert.equal(e.reads,3);assert.equal((await e.req('bytes=96-127')).status,429);assert.equal(e.reads,3);
 assert.equal((await e.req('bytes=0-31')).status,206);assert.equal(e.reads,3);
});
test('budget unavailable fails closed before reading',async()=>{const e=environment(3,{noBudget:true});assert.equal((await e.req('bytes=0-1')).status,503);assert.equal(e.reads,0)});
test('parallel uncached range requests cannot overrun atomic reservation model',async()=>{const e=environment(8);const rs=await Promise.all(Array.from({length:24},(_,i)=>e.req('bytes='+i*16+'-'+(i*16+15))));assert.equal(rs.filter(r=>r.status===206).length,8);assert.equal(rs.filter(r=>r.status===429).length,16);assert.equal(e.reads,8)});

test('denies missing rights receipt, private asset, unknown hash and cross-origin before budget/reads',async()=>{
 const e=environment(),asset=JSON.parse(e.env.ASSETS_JSON)['demo.pmtiles'];
 const go=(path,headers={})=>handleRequest(new Request('https://example.test'+path,{headers}),e.env,{waitUntil:p=>void p},e.cache);
 for(const a of [{...asset,access:'private'},{...asset,rightsReceipt:''},{...asset,key:'private/source'},{...asset,key:'release/local/../secret'}]){
  e.env.ASSETS_JSON=JSON.stringify({'demo.pmtiles':a});assert.equal((await go('/mining/v1/fixture-release/demo.pmtiles',{Range:'bytes=0-1'})).status,404)
 }
 e.env.ASSETS_JSON=JSON.stringify({'demo.pmtiles':asset,['payloads/'+sha+'.f32']:asset});
 assert.equal((await go('/mining/v1/fixture-release/demo.pmtiles?key=secret',{Range:'bytes=0-1'})).status,404);
 assert.equal((await go('/mining/v1/fixture-release/demo.pmtiles',{Range:'bytes=0-1',Origin:'https://other.test'})).status,403);
 assert.equal((await go('/mining/v1/fixture-release/payloads/'+'0'.repeat(64)+'.f32',{Range:'bytes=0-1'})).status,404);
 assert.equal(e.reads,0);
 assert.equal((await go('/mining/v1/fixture-release/payloads/'+sha+'.f32',{Range:'bytes=0-1',Origin:'https://example.test'})).status,206);
 assert.equal(e.reads,1);
});
test('malformed ledger, excessive configuration and oversized reservation fail closed',()=>{
 const l={monthlyReads:1000000,dailyReads:40000,monthlyBytes:50000000000,bulkReads:100000,bulkBytes:15000000000};
 assert(!reserve({month:'2026-12',day:'2026-12-30',monthlyReads:-1,dailyReads:0,monthlyBytes:0,bulkReads:0,bulkBytes:0},'2026-12-30T00:00Z',l,1).accepted);
 assert(!reserve(null,'2026-12-30T00:00Z',{...l,monthlyReads:1000001},1).accepted);
 assert(!reserve(null,'2026-12-30T00:00Z',l,1048577).accepted);
});

test('oversized approved inventory and conflicting hash size fail closed',async()=>{
 const e=environment(),asset=JSON.parse(e.env.ASSETS_JSON)['demo.pmtiles'];
 for(const extra of [{...asset,size:2_000_000_000,sha256:'2'.repeat(64),key:'release/fixture/other'},{...asset,size:asset.size+1,key:'release/fixture/other'}]){
  e.env.ASSETS_JSON=JSON.stringify({'demo.pmtiles':asset,other:extra});
  assert.equal((await e.req('bytes=0-1')).status,503);assert.equal(e.reads,0)
 }
});

test('one existing global PGMaps read gate backs every uncached mining read',async()=>{
 const e=environment(6);assert.equal((await e.req('bytes=0-31')).status,206);
 assert.equal((await e.req('bytes=0-31')).status,206);
 assert.equal(e.reads,1);assert.equal(e.sharedReads,1);
 const blocked=environment(6,{sharedDenied:true});assert.equal((await blocked.req('bytes=0-31')).status,503);
 assert.equal(blocked.reads,0);assert.equal(blocked.sharedReads,1);
});
test('bulk quota exhausts early but interactive accesses still work',async()=>{
 const e=environment(6,{bulkLimit:1});const a=JSON.parse(e.env.ASSETS_JSON)['demo.pmtiles'];
 e.env.ASSETS_JSON=JSON.stringify({'demo.pmtiles':a,['payloads/'+sha+'.f32']:a});
 const get=(range,bulk)=>handleRequest(new Request('https://example.test/mining/v1/fixture-release/payloads/'+sha+'.f32',{headers:{Range:range,...(bulk?{'X-PGMaps-Download':'bulk'}:{})}}),e.env,{waitUntil:p=>void p},e.cache);
 assert.equal((await get('bytes=0-31',true)).status,206);
 assert.equal((await get('bytes=32-63',true)).status,429);
 assert.equal((await get('bytes=64-95',false)).status,206);
 assert.equal(e.reads,2);assert.equal(e.sharedReads,2);
});
test('approved web origin retains explicit CORS; unapproved remains denied',async()=>{
 const e=environment(6);
 const r=await handleRequest(new Request('https://example.test/mining/v1/fixture-release/demo.pmtiles',{headers:{Range:'bytes=0-31',Origin:'https://pgmaps.ahmadjalil.com'}}),e.env,{waitUntil:p=>void p},e.cache);
 assert.equal(r.status,206);assert.equal(r.headers.get('Access-Control-Allow-Origin'),'https://pgmaps.ahmadjalil.com');
});

test('unversioned or wrong release is not served',async()=>{
 const e=environment();for(const path of ['/mining/v1/demo.pmtiles','/mining/v1/old-release/demo.pmtiles']){
  const r=await handleRequest(new Request('https://example.test'+path,{headers:{Range:'bytes=0-1'}}),e.env,{waitUntil:p=>void p},e.cache);
  assert.equal(r.status,404)
 }assert.equal(e.reads,0)
});
