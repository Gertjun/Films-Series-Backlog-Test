// D17: the only bridge between the Core D31 app context and TMDB. The token
// lives in the encrypted device settings of this device, never in the vault,
// sync or a normal backup. Provider data stays in memory.
import {readQuietly} from '../data/quiet-read.js';
import {createTmdbAdapter,isReadToken} from './tmdb-adapter.js';
import {ProviderError} from './tmdb-normalization.js';
const KEY='tmdb',LOCALE='nl-NL';
export const REGIONS=Object.freeze([['NL','Nederland'],['BE','België'],['DE','Duitsland'],['FR','Frankrijk'],['GB','Verenigd Koninkrijk'],['ES','Spanje'],['IT','Italië'],['US','Verenigde Staten']]);
const knownRegion=region=>REGIONS.some(([id])=>id===region);
const live=(url,init)=>fetch(url,init);
const online=()=>globalThis.navigator?.onLine!==false;
// A refusal for too many requests holds for the whole app. Memory only.
let quotaUntil=0;
export const quotaLeft=()=>Math.max(0,quotaUntil-Date.now());
export function noteQuota(until){quotaUntil=Math.max(quotaUntil,Math.min(until,Date.now()+60*60*1000));}
// Screens with provider data start again when the user switches it on or off.
const listeners=new Set();
export function onProviderChange(listener){listeners.add(listener);}
// Contexts where TMDB is off: no second read of the settings. Never a token.
let off=new WeakSet();
const changed=()=>{off=new WeakSet();for(const listener of listeners)listener();};

function sessionSignal(ctx){
 if(typeof ctx?.getExternalRequestSignal!=='function')throw new ProviderError('disabled');
 const signal=ctx.getExternalRequestSignal();
 if(!signal||signal.aborted)throw new ProviderError('aborted');
 return signal;
}
export async function openTmdbSession(ctx,{transport=live}={}){
 const signal=sessionSignal(ctx);
 if(off.has(ctx))throw new ProviderError('disabled');
 const seen=off;let own;
 try{own=(await readQuietly(ctx,()=>ctx.getAppDeviceSettings()))?.[KEY];}
 catch{throw new ProviderError(signal.aborted?'aborted':'disabled');}
 // Never bind a completed read to a newer session.
 if(signal.aborted||ctx.getExternalRequestSignal()!==signal)throw new ProviderError('aborted');
 if(own?.enabled!==true||!isReadToken(own.token)){seen.add(ctx);throw new ProviderError('disabled');}
 return createTmdbAdapter({signal,transport,token:own.token,locale:LOCALE,region:knownRegion(own.region)?own.region:'NL',online});
}
// Never returns the token itself.
export async function readTmdb(ctx){
 const own=(await readQuietly(ctx,()=>ctx.getAppDeviceSettings()))?.[KEY];
 return {enabled:own?.enabled===true&&isReadToken(own.token),region:knownRegion(own?.region)?own.region:'NL'};
}
// A token is stored only after TMDB has accepted it.
export async function enableTmdb(ctx,{token,region='NL'},{transport=live}={}){
 if(!isReadToken(token)||!knownRegion(region))throw new ProviderError('disabled');
 const signal=sessionSignal(ctx),adapter=createTmdbAdapter({signal,transport,token,locale:LOCALE,region,online});
 try{await adapter.configuration();}finally{adapter.close();}
 if(signal.aborted||ctx.getExternalRequestSignal()!==signal)throw new ProviderError('aborted');
 await ctx.updateAppDeviceSettings(({tmdbSynthetic:old,...rest})=>({...rest,[KEY]:{enabled:true,token,region}}));
 changed();
}
export function setTmdbRegion(ctx,region){
 if(!knownRegion(region))return Promise.reject(new ProviderError('invalid'));
 return ctx.updateAppDeviceSettings(s=>s[KEY]?.enabled===true?{...s,[KEY]:{...s[KEY],region}}:s);
}
export async function disableTmdb(ctx){
 // At once from the screen, and again for what started before the token was gone.
 changed();
 await ctx.updateAppDeviceSettings(({tmdbSynthetic:old,[KEY]:removed,...rest})=>rest);
 changed();
}
