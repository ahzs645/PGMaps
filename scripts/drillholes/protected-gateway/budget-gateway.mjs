/** Reference read-only gateway. NOT DEPLOYED. Asset manifest must include only approved public content. */
const MAX_RANGE=1024*1024;
const HARD={monthlyReads:1_000_000,dailyReads:40_000,monthlyBytes:50_000_000_000,bulkReads:100_000,bulkBytes:15_000_000_000};
const SHA=/^[a-f0-9]{64}$/;
const validLimit=limit=>Object.entries(HARD).every(([k,max])=>Number.isSafeInteger(limit[k])&&limit[k]>0&&limit[k]<=max);
const validState=s=>s&&/^[0-9]{4}-[0-9]{2}$/.test(s.month)&&/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(s.day)&&['monthlyReads','dailyReads','monthlyBytes','bulkReads','bulkBytes'].every(k=>Number.isSafeInteger(s[k])&&s[k]>=0)&&s.dailyReads<=s.monthlyReads&&s.bulkReads<=s.monthlyReads&&s.bulkBytes<=s.monthlyBytes;
function publicAsset(name,a){
 return a&&a.access==='public-reviewed'&&typeof a.rightsReceipt==='string'&&a.rightsReceipt.trim().length>0&&a.rightsReceipt.length<=240&&typeof a.key==='string'&&/^release\/[a-z0-9._-]{1,100}\/[a-z0-9._/-]{1,150}$/.test(a.key)&&!a.key.split('/').some(x=>!x||x==='.'||x==='..')&&SHA.test(a.sha256)&&Number.isSafeInteger(a.size)&&a.size>0&&(!name.startsWith('payloads/')||name.slice(9,-4)===a.sha256);
}
function assetName(path,release){
 if(typeof release!=='string'||!/^[a-z0-9][a-z0-9._-]{0,63}$/.test(release)||!path.startsWith('/mining/v1/'+release+'/'))return undefined;
 const suffix=path.slice(('/mining/v1/'+release+'/').length);
 if(/^[a-z0-9][a-z0-9._-]{0,100}$/.test(suffix))return suffix;
 if(/^payloads\/[a-f0-9]{64}\.f32$/.test(suffix))return suffix;
}
const fail=(status,message,extra={})=>new Response(JSON.stringify({error:message}),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store',...extra}});
const headersFor=(asset,size,range)=>({'Content-Type':asset.contentType||'application/octet-stream','Content-Length':String(range.length),'Accept-Ranges':'bytes','ETag':'"'+asset.sha256+'"','Cache-Control':'public, max-age=86400, immutable','Access-Control-Expose-Headers':'Content-Range, Content-Length, ETag, Accept-Ranges',...(range.partial?{'Content-Range':'bytes '+range.offset+'-'+(range.offset+range.length-1)+'/'+size}:{})});
export function parseRange(value,size,wholeAllowed){
 if(!Number.isSafeInteger(size)||size<=0)return null;
 if(!value)return wholeAllowed&&size<=MAX_RANGE?{offset:0,length:size,partial:false}:null;
 const m=/^bytes=(\d+)-(\d+)$/.exec(value);if(!m)return null;
 const start=Number(m[1]),end=Number(m[2]);
 if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||start>=size||end<start)return null;
 const last=Math.min(end,size-1),length=last-start+1;
 if(length>MAX_RANGE)return null;
 return {offset:start,length,partial:true};
}
export function budgetCycle(now){
 const d=new Date(now); if(!Number.isFinite(d.getTime()))return null;
 const month=d.getUTCMonth()-(d.getUTCDate()<18?1:0);
 return new Date(Date.UTC(d.getUTCFullYear(),month,18)).toISOString().slice(0,7);
}
export function reserve(state,now,limit,length,bulk=false){
 const month=budgetCycle(now),day=now.slice(0,10);
 const s=state?.month===month?{...state}:{month,day,monthlyReads:0,dailyReads:0,monthlyBytes:0,bulkReads:0,bulkBytes:0};
 if(s.day!==day){s.day=day;s.dailyReads=0}
 if(!month||typeof bulk!=='boolean'||!Number.isSafeInteger(length)||length<1||length>MAX_RANGE||!validLimit(limit)||state!=null&&!validState(state))return {accepted:false,state:s};
 if(s.monthlyReads>=limit.monthlyReads||s.dailyReads>=limit.dailyReads||s.monthlyBytes+length>limit.monthlyBytes)return {accepted:false,state:s};
 if(bulk&&(s.bulkReads>=limit.bulkReads||s.bulkBytes+length>limit.bulkBytes))return {accepted:false,state:s};
 s.monthlyReads++;s.dailyReads++;s.monthlyBytes+=length;
 if(bulk){s.bulkReads++;s.bulkBytes+=length}
 return {accepted:true,state:s};
}
export class MiningBudget {
 constructor(state,env){this.state=state;this.env=env;this.sql=state.storage.sql;this.sql.exec('CREATE TABLE IF NOT EXISTS counter(id INTEGER PRIMARY KEY, state TEXT NOT NULL)')}
 async fetch(request){
  if(request.method!=='POST')return fail(405,'method');
  try {
   const {length,bulk}=await request.json();
   const limit={monthlyReads:Number(this.env.MONTHLY_READS),dailyReads:Number(this.env.DAILY_READS),monthlyBytes:Number(this.env.MONTHLY_BYTES),bulkReads:Number(this.env.BULK_READS),bulkBytes:Number(this.env.BULK_BYTES)};
   const result=this.state.storage.transactionSync(()=>{
    const row=this.sql.exec('SELECT state FROM counter WHERE id=1').toArray()[0];
    const r=reserve(row?JSON.parse(row.state):null,new Date().toISOString(),limit,length,bulk);
    if(r.accepted)this.sql.exec('INSERT INTO counter (id,state) VALUES (1,?) ON CONFLICT(id) DO UPDATE SET state=excluded.state',JSON.stringify(r.state));
    return r.accepted;
   });
   return new Response(null,{status:result?204:429});
  }catch{return fail(503,'budget unavailable')}
 }
}
async function allowSharedRead(namespace){
 if(!namespace)return false;
 let timer;
 try{
  const response=await Promise.race([namespace.getByName('pgmaps').reserve(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Shared budget timeout')),5000)})]);
  return response?.granted===true;
 }catch{return false}finally{clearTimeout(timer)}
}
async function handle(request,env,ctx,cache){
 const url=new URL(request.url);
 // Only preapproved, versioned manifest keys. No arbitrary R2 key, uploads, or list operations.

 if(url.search||url.hash)return fail(404,'asset not found');
 const name=assetName(url.pathname,env.RELEASE_ID);
 let a;try{
  const manifest=JSON.parse(env.ASSETS_JSON);
  if(!manifest||Array.isArray(manifest)||typeof manifest!=='object')return fail(503,'manifest unavailable');
  const unique=new Map(),keys=new Map();
  for(const [k,v] of Object.entries(manifest)){
   if(!publicAsset(k,v))continue;
   if((unique.has(v.sha256)&&unique.get(v.sha256)!==v.size)||(keys.has(v.key)&&keys.get(v.key)!==v.sha256))return fail(503,'manifest ambiguous');
   unique.set(v.sha256,v.size);keys.set(v.key,v.sha256);
  }
  if([...unique.values()].reduce((n,v)=>n+v,0)>2_000_000_000)return fail(503,'serving inventory exceeds release limit');
  a=name&&Object.hasOwn(manifest,name)?manifest[name]:null;
 }catch{return fail(503,'manifest unavailable')}
 if(!name||!publicAsset(name,a))return fail(404,'asset not found');
 if(request.method==='OPTIONS')return new Response(null,{status:204,headers:{'Access-Control-Allow-Methods':'GET, HEAD, OPTIONS','Access-Control-Allow-Headers':'Range, If-Match, If-Range, X-PGMaps-Download','Access-Control-Max-Age':'86400'}});
 if(request.method==='HEAD')return new Response(null,{status:200,headers:headersFor(a,a.size,{offset:0,length:a.size,partial:false})}); // zero origin operations
 if(request.method!=='GET')return fail(405,'read only');
 const range=parseRange(request.headers.get('Range'),a.size,Boolean(a.wholeAllowed));
 if(!range)return fail(416,'one bounded byte range required',{'Content-Range':'bytes */'+a.size});
 const etag='"'+a.sha256+'"';for(const h of ['If-Match','If-Range']){const v=request.headers.get(h);if(v&&v!==etag&&!(h==='If-Match'&&v==='*'))return fail(412,'immutable release changed');}
 // Cache raw bytes under an internal synthetic GET key as status 200; Cache API rejects a direct 206 put.
 const ck=new Request(url.origin+'/__mining_cache_v2/'+a.sha256+'/'+range.offset+'-'+range.length);
 const cached=await cache.match(ck).catch(()=>null);
 if(cached)return new Response(cached.body,{status:range.partial?206:200,headers:headersFor(a,a.size,range)});
 // Budget must authorize before any R2 operation. Failed or aborted GETs are counted, no refunds.
 let grant;try{
  const bulk=name.startsWith('payloads/')&&(range.length>4096||request.headers.get('X-PGMaps-Download')==='bulk');
  const b=env.MINING_BUDGET.get(env.MINING_BUDGET.idFromName('pgmaps-mining-v1'));
  grant=await b.fetch('https://budget.internal/reserve',{method:'POST',body:JSON.stringify({length:range.length,bulk})});
 }catch{return fail(503,'budget unavailable')}
 if(grant.status!==204)return fail(grant.status===429?429:503,grant.status===429?'data usage allowance reached; use cached/offline data':'budget unavailable',{'Retry-After':'3600'});
 if(!await allowSharedRead(env.READ_BUDGET))return fail(503,'shared PGMaps read allowance unavailable; use cached/offline data',{'Retry-After':'60'});
 let obj;try{obj=await env.DATA.get(a.key,range.partial?{range:{offset:range.offset,length:range.length}}:{})}catch{return fail(503,'origin unavailable')}
 if(!obj||obj.size!==a.size)return fail(502,'immutable origin receipt mismatch');
 if(range.partial&&(!obj.range||obj.range.offset!==range.offset||obj.range.length!==range.length))return fail(502,'invalid origin range');
 // bounded memory (<=1 MiB) for exact byte-size assurance, no HEAD retry on 416
 let bytes;try{bytes=await obj.arrayBuffer()}catch{return fail(503,'origin read interrupted')}
 if(bytes.byteLength!==range.length)return fail(502,'truncated origin range');
 const plain=new Response(bytes,{headers:{'Content-Type':'application/octet-stream','Content-Length':String(bytes.byteLength),'Cache-Control':'public, max-age=86400, immutable'}});
 ctx.waitUntil(cache.put(ck,plain).catch(()=>{}));
 return new Response(bytes,{status:range.partial?206:200,headers:headersFor(a,a.size,range)});
}
export async function handleRequest(request,env,ctx,cache){
 const url=new URL(request.url),origin=request.headers.get('Origin');
 const approved=new Set(['https://pgmaps.ahmadjalil.com','https://map.ahmad.sh',url.origin]);
 if(origin&&!approved.has(origin))return fail(403,'origin not approved');
 const response=await handle(request,env,ctx,cache);
 if(!origin)return response;
 const h=new Headers(response.headers);h.set('Access-Control-Allow-Origin',origin);h.set('Vary','Origin');
 return new Response(response.body,{status:response.status,headers:h});
}
export default {fetch(request,env,ctx){return handleRequest(request,env,ctx,caches.default)}};
