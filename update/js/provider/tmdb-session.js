// D17: synthetic-only bridge to the official Core D31 app context.
// Not imported by app.js or normal UI. Never use a real provider token.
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
