// D17: synthetic-only bridge to the official Core D31 app context.
// The screens can only reach it with the built-in fictional transport. A real
// provider token is refused. Provider data never enters the personal vault.
import {createSyntheticTmdbAdapter,LIVE_PROVIDER_ENABLED} from './tmdb-adapter.js';
import {ProviderError} from './tmdb-normalization.js';
export async function openSyntheticTmdbSession(ctx,{transport,now,online}={}){
 if(LIVE_PROVIDER_ENABLED||typeof transport!=='function'||typeof ctx?.getExternalRequestSignal!=='function'||typeof ctx?.getAppDeviceSettings!=='function')throw new ProviderError('disabled');
 const signal=ctx.getExternalRequestSignal();
 if(!signal||signal.aborted)throw new ProviderError('aborted');
 let settings;
 try{settings=await ctx.getAppDeviceSettings();}
 catch{throw new ProviderError(signal.aborted?'aborted':'disabled');}
 // Never bind a completed read to a newer session.
 if(signal.aborted||ctx.getExternalRequestSignal()!==signal)throw new ProviderError('aborted');
 const fixture=settings?.tmdbSynthetic;
 if(!fixture||fixture.enabled!==true||typeof fixture.token!=='string'||!/^synthetic-[A-Za-z0-9_-]{1,100}$/.test(fixture.token))throw new ProviderError('disabled');
 return createSyntheticTmdbAdapter({signal,transport,token:fixture.token,locale:fixture.locale??'nl-NL',region:fixture.region??'NL',now,online});
}

// The opt-in lives in the encrypted device settings of this device (D31), next
// to other app settings. A live connection will need its own key and approval.
const KEY='tmdbSynthetic';
export const REGIONS=Object.freeze([['NL','Nederland'],['BE','België'],['DE','Duitsland']]);
const knownRegion=region=>REGIONS.some(([id])=>id===region);
export async function readSyntheticTmdb(ctx){
 const own=(await ctx.getAppDeviceSettings())?.[KEY];
 return {enabled:own?.enabled===true,region:knownRegion(own?.region)?own.region:'NL'};
}
export function enableSyntheticTmdb(ctx,{token,region='NL'}){
 if(LIVE_PROVIDER_ENABLED||typeof token!=='string'||!/^synthetic-[A-Za-z0-9_-]{1,100}$/.test(token)||!knownRegion(region))return Promise.reject(new ProviderError('disabled'));
 return ctx.updateAppDeviceSettings(s=>({...s,[KEY]:{enabled:true,token,locale:'nl-NL',region}}));
}
export function setSyntheticRegion(ctx,region){
 if(!knownRegion(region))return Promise.reject(new ProviderError('invalid'));
 return ctx.updateAppDeviceSettings(s=>s[KEY]?.enabled===true?{...s,[KEY]:{...s[KEY],region}}:s);
}
export function disableSyntheticTmdb(ctx){
 return ctx.updateAppDeviceSettings(s=>{const {[KEY]:removed,...rest}=s;return rest;});
}
