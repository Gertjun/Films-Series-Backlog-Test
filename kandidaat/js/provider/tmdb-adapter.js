// D17: client for the TMDB API with the personal read token of the user.
// Memory only: no device storage, no cookies, no automatic retries. The caller
// passes the transport, so that tests never reach the real service.
import {API_ORIGIN,ProviderError,mediaPath,providerId,regionCode,languageCode,seasonNumber,episodeNumber,normalizeSearch,normalizeDetails,normalizeSeason,normalizeEpisode,normalizeAvailability,normalizeConfiguration} from './tmdb-normalization.js';
const MAX_BODY=2*1024*1024,MAX_ENTRIES=32,MAX_CACHE_BYTES=512*1024,MAX_QUEUE=32;
// TMDB allows about 40 requests per second; stay well below that.
const MAX_STARTS=10,WINDOW_MS=1000,MAX_ACTIVE=4,TIMEOUT_MS=10000;
const METADATA_TTL=15*60*1000,AVAILABILITY_TTL=5*60*1000; // memory only, no licensed persistence
const error=code=>new ProviderError(code);
// The API Read Access Token has three parts, the older API key has not.
export const isReadToken=x=>typeof x==='string'&&x.length<=2048&&/^[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}$/.test(x);
function endpoint(path,params){
 const u=new URL('/3/'+path,API_ORIGIN);
 for(const [k,v] of Object.entries(params))if(v!==null&&v!==undefined)u.searchParams.set(k,String(v));
 if(u.origin!==API_ORIGIN||u.username||u.password||u.hash)throw error('invalid');
 return u.href;
}
function retryAfter(value,now){
 if(typeof value==='string'&&/^\d+$/.test(value.trim())){const n=Number(value.trim());return Number.isSafeInteger(n)&&n<=Number.MAX_SAFE_INTEGER/1000?Math.max(1000,n*1000):Infinity;}
 const date=typeof value==='string'?Date.parse(value):NaN;
 return Number.isFinite(date)?Math.max(1000,date-now):60000;
}
function responseError(status){
 if(status===401||status===403)return error('auth');
 if(status===404)return error('missing');
 if(status===429)return error('quota');
 return error('network');
}
function abortRace(signal,job){
 return new Promise((resolve,reject)=>{
  const stopped=()=>reject(error('aborted'));
  if(signal.aborted)return stopped();
  signal.addEventListener('abort',stopped,{once:true});
  Promise.resolve().then(()=>{if(signal.aborted)throw error('aborted');return job();}).then(resolve,reject).finally(()=>signal.removeEventListener('abort',stopped));
 });
}
// Count decoded body bytes as chunks arrive. Do not retain oversized or
// invalid UTF-8 responses and do not wait indefinitely for cancel().
async function boundedBody(response,signal){
 if(typeof response.body?.getReader!=='function')throw error('invalid');
 const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});
 let bytes=0,body='',done=false;
 const cancel=()=>{try{Promise.resolve(reader.cancel()).catch(()=>{});}catch{}};
 signal.addEventListener('abort',cancel,{once:true});
 try{
  while(true){
   if(signal.aborted)throw error('aborted');
   const part=await reader.read();
   if(signal.aborted)throw error('aborted');
   if(part.done){done=true;return body+decoder.decode();}
   if(!(part.value instanceof Uint8Array))throw error('invalid');
   bytes+=part.value.byteLength;if(bytes>MAX_BODY)throw error('invalid');
   body+=decoder.decode(part.value,{stream:true});
  }
 }catch(e){if(e instanceof ProviderError)throw e;throw error('invalid');}
 finally{signal.removeEventListener('abort',cancel);if(!done)cancel();try{reader.releaseLock();}catch{}}
}
export function createTmdbAdapter({transport,signal,token,locale='nl-NL',region='NL',now=Date.now,online=()=>true}={}){
 if(typeof transport!=='function'||!signal||typeof signal.addEventListener!=='function'||!isReadToken(token))throw error('disabled');
 languageCode(locale);regionCode(region);
 const cache=new Map(),inflight=new Map(),jobs=[],controllers=new Set();
 let cacheBytes=0,active=0,starts=[],timer=null,blockedUntil=0,secret=token,closed=false,expiry=null;
 const check=()=>{if(closed||signal.aborted)throw error('aborted');};
 function clearCache(){
  cache.clear();cacheBytes=0;inflight.clear();clearTimeout(expiry);expiry=null;
  if(timer!==null){clearTimeout(timer);timer=null;}
  for(const c of controllers)c.abort();
  for(const job of jobs.splice(0))job.reject(error('aborted'));
 }
 const remove=k=>{const x=cache.get(k);if(x){cacheBytes-=x.bytes;cache.delete(k);}};
 const sweep=()=>{for(const [k,x] of cache)if(x.until<=now()||now()<x.value.fetchedAt)remove(k);};
 // Expired data must also leave memory when nobody asks for it again.
 function scheduleExpiry(){
  clearTimeout(expiry);expiry=null;if(closed||!cache.size)return;
  expiry=setTimeout(()=>{sweep();scheduleExpiry();},Math.max(1,Math.min(...[...cache.values()].map(x=>x.until))-now()));
  expiry.unref?.();
 }
 function close(){
  if(closed)return;closed=true;secret=null;clearCache();
  signal.removeEventListener('abort',close);
 }
 signal.addEventListener('abort',close,{once:true});if(signal.aborted)close();
 async function run(job){
  check();
  const controller=new AbortController();controllers.add(controller);
  let timedOut=false;
  const timeout=setTimeout(()=>{timedOut=true;controller.abort();},TIMEOUT_MS);
  try{
   const result=await abortRace(controller.signal,async()=>{
    const response=await transport(job.url,{method:'GET',headers:{Authorization:'Bearer '+secret,Accept:'application/json'},cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:controller.signal});
    check();if(controller.signal.aborted)throw error('aborted');
    if(!response||!Number.isInteger(response.status)||response.redirected===true||response.url&&response.url!==job.url)throw error('network');
    if(response.status===429){blockedUntil=Math.max(blockedUntil,now()+retryAfter(response.headers?.get?.('Retry-After'),now()));throw error('quota');}
    if(response.status!==200)throw responseError(response.status);
    const type=response.headers?.get?.('Content-Type')??'';
    const length=response.headers?.get?.('Content-Length');
    if(!/^application\/json(?:\s*;|$)/i.test(type)||length!==null&&length!==undefined&&(!/^\d+$/.test(length)||Number(length)>MAX_BODY))throw error('invalid');
    const body=await boundedBody(response,controller.signal);check();if(controller.signal.aborted)throw error('aborted');
    let raw;try{raw=JSON.parse(body);}catch{throw error('invalid');}
    const value=job.normalize(raw),fetchedAt=now();
    return {value,source:'tmdb',fetchedAt,locale,region:job.region};
   });
   check();if(controller.signal.aborted)throw error('aborted');
   sweep();const bytes=new TextEncoder().encode(JSON.stringify(result)).length;
   if(bytes<=MAX_CACHE_BYTES){
    remove(job.key);while(cache.size>=MAX_ENTRIES||cacheBytes+bytes>MAX_CACHE_BYTES)remove(cache.keys().next().value);
    cache.set(job.key,{value:structuredClone(result),until:result.fetchedAt+job.ttl,bytes});cacheBytes+=bytes;scheduleExpiry();
   }
   return result;
  }catch(e){if(closed||signal.aborted)throw error('aborted');if(timedOut)throw error('timeout');if(controller.signal.aborted)throw error('aborted');if(e instanceof ProviderError)throw e;throw error('network');}
  finally{clearTimeout(timeout);controllers.delete(controller);}
 }
 function pump(){
  if(timer!==null){clearTimeout(timer);timer=null;}
  if(closed)return;
  if(now()<blockedUntil){for(const j of jobs.splice(0))j.reject(error('quota'));return;}
  if(!online()){for(const j of jobs.splice(0))j.reject(error('network'));return;}
  starts=starts.filter(t=>now()-t<WINDOW_MS);
  while(jobs.length&&active<MAX_ACTIVE&&starts.length<MAX_STARTS){
   const job=jobs.shift();starts.push(now());active++;
   run(job).then(job.resolve,job.reject).finally(()=>{active--;pump();});
  }
  if(jobs.length&&active<MAX_ACTIVE&&starts.length>=MAX_STARTS)timer=setTimeout(pump,Math.max(1,WINDOW_MS-(now()-starts[0])));
 }
 async function request(url,normalize,{ttl=METADATA_TTL,region:requestRegion=null,key=url}={}){
  check();sweep();const hit=cache.get(key);
  if(hit){cache.delete(key);cache.set(key,hit);return structuredClone(hit.value);}
  if(inflight.has(key)){const result=await inflight.get(key);check();return structuredClone(result);}
  if(now()<blockedUntil)throw error('quota');
  if(!online())throw error('network');
  if(jobs.length>=MAX_QUEUE)throw error('busy');
  const promise=new Promise((resolve,reject)=>jobs.push({url,key,normalize,ttl,region:requestRegion,resolve,reject}));
  inflight.set(key,promise);pump();
  try{const result=await promise;check();return structuredClone(result);}
  finally{if(inflight.get(key)===promise)inflight.delete(key);}
 }
 return Object.freeze({
  async search(type,query,{page=1,year=null}={}){
   const path=mediaPath(type),q=typeof query==='string'?query.trim():'';
   if(!q||q.length>200||!Number.isInteger(page)||page<1||page>500||year!==null&&(!Number.isInteger(year)||year<1||year>9999))throw error('invalid');
   return request(endpoint('search/'+path,{query:q,language:locale,include_adult:false,page,...(type==='movie'?{region,primary_release_year:year}:{first_air_date_year:year})}),raw=>normalizeSearch(type,raw,page),{region:type==='movie'?region:null});
  },
  async details(type,id){
   providerId(id);return request(endpoint(mediaPath(type)+'/'+id,{language:locale,append_to_response:'credits'}),raw=>normalizeDetails(type,id,raw));
  },
  async season(id,number){
   providerId(id);seasonNumber(number);return request(endpoint('tv/'+id+'/season/'+number,{language:locale}),raw=>normalizeSeason(raw,number));
  },
  async episode(id,season,number){
   providerId(id);seasonNumber(season);episodeNumber(number);return request(endpoint('tv/'+id+'/season/'+season+'/episode/'+number,{language:locale}),raw=>normalizeEpisode(raw,season,number));
  },
  async availability(type,id,requestedRegion=region){
   providerId(id);regionCode(requestedRegion);
   // The endpoint returns all regions. Include the requested region in the
   // cache identity using a non-network key, not an invented API parameter.
   const url=endpoint(mediaPath(type)+'/'+id+'/watch/providers',{});
   // Distinct normalization per region must not share a cached projection.
   // Request the same endpoint independently for each explicit region.
   return regionalRequest(url,requestedRegion,type,id);
  },
  async configuration(){return request(endpoint('configuration',{}),normalizeConfiguration);},
  clearCache,close,
  getStatus(){sweep();return {closed,cacheEntries:cache.size,cacheBytes,active,queued:jobs.length,quotaBlocked:now()<blockedUntil,quotaUntil:blockedUntil};}
 });
 function regionalRequest(url,requestedRegion,type,id){
  // Use region in local key only; the request transport receives the exact URL.
  return request(url,raw=>normalizeAvailability(type,id,raw,requestedRegion),{ttl:AVAILABILITY_TTL,region:requestedRegion,key:url+'#region='+requestedRegion});
 }
}
