// Loads one poster into memory. No token, cookies or referrer go along, and
// no-store keeps the picture out of the browser cache.
import {ProviderError,posterDescriptor} from './tmdb-normalization.js';
const MAX_BYTES=2*1024*1024,TIMEOUT_MS=15000,SIZES={posterSizes:['w342','w500']};
const starts=(bytes,at,...values)=>values.every((v,i)=>bytes[at+i]===v);
// Trust the content, not the header or the file name. SVG never passes.
export function rasterType(bytes){
 if(starts(bytes,0,0xff,0xd8,0xff))return 'image/jpeg';
 if(starts(bytes,0,0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a))return 'image/png';
 if(starts(bytes,0,0x52,0x49,0x46,0x46)&&starts(bytes,8,0x57,0x45,0x42,0x50))return 'image/webp';
 return null;
}
async function limitedBytes(response){
 if(typeof response.body?.getReader!=='function')throw new ProviderError('invalid');
 const reader=response.body.getReader(),parts=[];let size=0;
 while(true){
  const {done,value}=await reader.read();
  if(done)break;
  size+=value.byteLength;
  if(size>MAX_BYTES){reader.cancel().catch(()=>{});throw new ProviderError('invalid');}
  parts.push(value);
 }
 const bytes=new Uint8Array(size);let at=0;
 for(const part of parts){bytes.set(part,at);at+=part.byteLength;}
 return bytes;
}
export async function loadPoster(path,{signal,size='w342',transport=(url,init)=>fetch(url,init)}={}){
 const image=posterDescriptor(SIZES,path,size);
 if(!image||!signal)throw new ProviderError('invalid');
 if(signal.aborted)throw new ProviderError('aborted');
 const controller=new AbortController(),stop=()=>controller.abort();let late=false;
 const timer=setTimeout(()=>{late=true;stop();},TIMEOUT_MS);
 signal.addEventListener('abort',stop,{once:true});
 try{
  const response=await transport(image.url,{method:'GET',cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:controller.signal});
  if(response.status===429)throw new ProviderError('quota');
  if(response.status===404)throw new ProviderError('missing');
  if(response.status!==200||response.redirected===true||response.url&&response.url!==image.url)throw new ProviderError('network');
  const bytes=await limitedBytes(response),type=rasterType(bytes);
  if(controller.signal.aborted)throw new ProviderError('aborted');
  if(!type)throw new ProviderError('invalid');
  return new Blob([bytes],{type});
 }catch(error){
  if(signal.aborted)throw new ProviderError('aborted');
  if(late)throw new ProviderError('timeout');
  throw error instanceof ProviderError?error:new ProviderError('network');
 }finally{clearTimeout(timer);signal.removeEventListener('abort',stop);}
}
