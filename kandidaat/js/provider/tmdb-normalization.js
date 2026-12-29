// Pure provider-only projections. Never write these into the personal vault.
import {isDay} from '../data/schema.js';
export const TMDB_NOTICE='This application uses TMDB and the TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB.';
export const WATCH_ATTRIBUTION='Bron: JustWatch, via TMDB';
export const API_ORIGIN='https://api.themoviedb.org';
export const IMAGE_BASE='https://image.tmdb.org/t/p/';
export class ProviderError extends Error {
 constructor(code){super(({invalid:'Ongeldige providergegevens.',disabled:'Externe provider is niet beschikbaar.',auth:'Providerautorisatie geweigerd.',quota:'Providerlimiet bereikt. Probeer later opnieuw.',network:'Provider niet bereikbaar.',timeout:'Providerverzoek duurde te lang.',aborted:'Providerverzoek geannuleerd.',busy:'Te veel providerverzoeken.',missing:'Providergegevens niet gevonden.'})[code]??'Providerverzoek mislukt.');this.name='ProviderError';this.code=code;}
}
const invalid=()=>{throw new ProviderError('invalid');};
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const text=(x,max=500)=>typeof x==='string'&&x.trim()&&x.length<=max?x.trim():null;
const day=x=>isDay(x)&&x.slice(0,4)!=='0000'?x:null;
const integer=(x,min=0,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(x)&&x>=min&&x<=max;
export function providerId(x){if(!integer(x,1))invalid();return x;}
export function mediaPath(type){if(type==='movie')return 'movie';if(type==='series')return 'tv';invalid();}
export function regionCode(region){if(typeof region!=='string'||!/^[A-Z]{2}$/.test(region))invalid();return region;}
export function languageCode(locale){if(typeof locale!=='string'||!/^[a-z]{2}-[A-Z]{2}$/.test(locale))invalid();return locale;}
export function seasonNumber(x){if(!integer(x,0,100000))invalid();return x;}
export function episodeNumber(x){if(!integer(x,1,100000))invalid();return x;}
const runtime=x=>integer(x,1,100000)?x:null;
export function posterPath(x){return typeof x==='string'&&/^\/[A-Za-z0-9_-]{1,160}\.(?:jpg|jpeg|png|webp)$/.test(x)?x:null;}
const names=xs=>Array.isArray(xs)?[...new Set(xs.slice(0,100).map(x=>text(x?.name)).filter(Boolean))]:[];
const codes=xs=>Array.isArray(xs)?[...new Set(xs.slice(0,100).filter(x=>typeof x==='string'&&/^[A-Z]{2}$/.test(x)))]:[];
export function normalizeTitleResult(type,row){
 mediaPath(type);if(!obj(row))invalid();
 const title=text(type==='movie'?row.title:row.name);if(!title)invalid();
 const releaseDay=day(type==='movie'?row.release_date:row.first_air_date);
 return {provider:'tmdb',mediaType:type,providerId:providerId(row.id),title,originalTitle:text(type==='movie'?row.original_title:row.original_name),releaseDay,releaseYear:releaseDay?Number(releaseDay.slice(0,4)):null,posterPath:posterPath(row.poster_path),description:text(row.overview,10000),voteCount:integer(row.vote_count)?row.vote_count:0};
}
export function normalizeSearch(type,raw,page){
 if(!obj(raw)||!Array.isArray(raw.results)||raw.results.length>100||raw.page!==page||!integer(raw.total_pages,0,1000000))invalid();
 const results=usable(raw.results,x=>normalizeTitleResult(type,x));
 if(new Set(results.map(x=>x.providerId)).size!==results.length)invalid();
 return {page,totalPages:raw.total_pages,results};
}
// One odd row must not hide the other results.
function usable(rows,normalize){
 return rows.flatMap(x=>{try{return [normalize(x)];}catch(e){if(e instanceof ProviderError)return [];throw e;}});
}
export function normalizeDetails(type,id,raw){
 const x=normalizeTitleResult(type,raw);if(x.providerId!==id)invalid();
 const crew=Array.isArray(raw.credits?.crew)?raw.credits.crew:[];
 const seasonRows=type==='series'&&Array.isArray(raw.seasons)?raw.seasons:null;
 const seasons=seasonRows?seasonRows.map(s=>{
  if(!obj(s))invalid();return {providerId:providerId(s.id),number:seasonNumber(s.season_number),label:text(s.name),releaseDay:day(s.air_date),episodeCount:integer(s.episode_count,0,100000)?s.episode_count:null,posterPath:posterPath(s.poster_path),special:s.season_number===0};
 }):null;
 if(seasons&&new Set(seasons.map(s=>s.number)).size!==seasons.length)invalid();
 return {...x,runtimeMinutes:type==='movie'?runtime(raw.runtime):null,genres:names(raw.genres),
  countries:type==='movie'?codes((Array.isArray(raw.production_countries)?raw.production_countries:[]).map(c=>c?.iso_3166_1)):codes(raw.origin_country),
  originalLanguage:typeof raw.original_language==='string'&&/^[a-z]{2}$/.test(raw.original_language)?raw.original_language:null,
  cast:names(raw.credits?.cast),directors:names(crew.filter(c=>c?.job==='Director')),creators:names(raw.created_by),providerStatus:text(raw.status),seasons};
}
export function normalizeEpisode(raw,season,number=null){
 if(!obj(raw)||raw.season_number!==season)invalid();
 const n=episodeNumber(raw.episode_number);if(number!==null&&number!==n)invalid();
 return {providerId:providerId(raw.id),seasonNumber:season,number:n,label:text(raw.name),releaseDay:day(raw.air_date),runtimeMinutes:runtime(raw.runtime),description:text(raw.overview,10000),stillPath:posterPath(raw.still_path)};
}
export function normalizeSeason(raw,number){
 if(!obj(raw)||raw.season_number!==number||!Array.isArray(raw.episodes)||raw.episodes.length>10000)invalid();
 const episodes=usable(raw.episodes,e=>normalizeEpisode(e,number));
 if(new Set(episodes.map(e=>e.number)).size!==episodes.length||new Set(episodes.map(e=>e.providerId)).size!==episodes.length)invalid();
 return {providerId:providerId(raw.id),number,label:text(raw.name),releaseDay:day(raw.air_date),special:number===0,episodes,completeness:'unverified'};
}
export function normalizeConfiguration(raw){
 const images=raw?.images;
 if(!obj(images)||images.secure_base_url!==IMAGE_BASE||!Array.isArray(images.poster_sizes))invalid();
 return {posterSizes:images.poster_sizes.filter(s=>['w92','w154','w185','w342','w500'].includes(s))};
}
export function posterDescriptor(config,path,size='w342'){
 const safe=posterPath(path);
 if(!safe||!['w92','w154','w185','w342','w500'].includes(size)||!config?.posterSizes?.includes(size))return null;
 return {provider:'tmdb',url:IMAGE_BASE+size+safe,size,referrerPolicy:'no-referrer'};
}
const kinds=['flatrate','free','ads','rent','buy'];
function safeWatchLink(type,id,value){
 try{const u=new URL(value);const expected='/'+mediaPath(type)+'/'+id;
  if(u.protocol!=='https:'||u.hostname!=='www.themoviedb.org'||u.port||u.username||u.password||!(u.pathname===expected+'/watch'||u.pathname.startsWith(expected+'-')&&/^\/(?:movie|tv)\/[0-9]+-[A-Za-z0-9_-]+\/watch$/.test(u.pathname)))return null;
  u.search='';u.hash='';return u.href;
 }catch{return null;}
}
export function normalizeAvailability(type,id,raw,region){
 regionCode(region);if(!obj(raw)||raw.id!==id||!obj(raw.results))invalid();
 const x=raw.results[region],base={provider:'tmdb',source:'JustWatch',region,mediaType:type,providerId:id,scope:'title',attribution:WATCH_ATTRIBUTION};
 if(!obj(x))return {...base,state:'unknown',offers:[],link:null};
 const offers=[];let explicit=false;
 for(const kind of kinds){
  if(!Object.hasOwn(x,kind))continue;
  if(!Array.isArray(x[kind])||x[kind].length>1000)invalid();explicit=true;
  const seen=new Set();
  for(const p of x[kind]){
   const providerIdValue=providerId(p?.provider_id),name=text(p?.provider_name);
   if(!name||seen.has(providerIdValue))invalid();seen.add(providerIdValue);
   offers.push({kind,providerId:providerIdValue,name,logoPath:posterPath(p.logo_path)});
  }
 }
 return {...base,state:offers.length?'listed':explicit?'noListings':'unknown',offers,link:safeWatchLink(type,id,x.link)};
}
const normalized=x=>String(x??'').normalize('NFKC').trim().replace(/\s+/g,' ').toLocaleLowerCase('nl-NL');
// Suggestions only. Provider identity never updates a personal UUID automatically.
export function matchCandidates(personal,results){
 if(!personal||!Array.isArray(results))invalid();
 const titles=new Set([personal.title,personal.originalTitle,...(personal.alternativeTitles??[])].filter(Boolean).map(normalized));
 const known=personal.externalIds?.find(x=>x.provider==='tmdb')?.value??null;
 return results.filter(x=>x.mediaType===personal.type).map(x=>{
  const idMatch=known!==null&&String(x.providerId)===known;
  const nameMatch=[x.title,x.originalTitle].filter(Boolean).some(t=>titles.has(normalized(t)));
  const year=personal.releaseYear??(isDay(personal.releaseDay)?Number(personal.releaseDay.slice(0,4)):null);
  const yearMatch=year!==null&&x.releaseYear!==null&&year===x.releaseYear;
  const yearConflict=year!==null&&x.releaseYear!==null&&year!==x.releaseYear;
  return {candidate:x,reason:idMatch?'providerIdentity':known!==null?'differentProviderIdentity':nameMatch&&yearMatch?'titleAndYear':nameMatch&&!yearConflict?'titleOnly':'review',requiresConfirmation:true,yearConflict};
 }).sort((a,b)=>['providerIdentity','titleAndYear','titleOnly','review','differentProviderIdentity'].indexOf(a.reason)-['providerIdentity','titleAndYear','titleOnly','review','differentProviderIdentity'].indexOf(b.reason)||a.candidate.providerId-b.candidate.providerId);
}
// The one result that surely is this title, or null. Without a stored link a
// doubtful match must not lead to the picture of another film. Of several films
// with the same name only one that is far better known than the rest is sure.
// Without a year even a single one must be known: a namesake says too little.
export function certainMatch(personal,results){
 const found=matchCandidates(personal,results);
 const known=found.find(x=>x.reason==='providerIdentity');if(known)return known.candidate;
 const year=personal.releaseYear??(isDay(personal.releaseDay)?Number(personal.releaseDay.slice(0,4)):null);
 const sure=found.filter(x=>x.reason===(year===null?'titleOnly':'titleAndYear')).map(x=>x.candidate).sort((a,b)=>b.voteCount-a.voteCount);
 if(sure.length===1&&year!==null)return sure[0];
 return sure.length&&sure[0].voteCount>=100&&sure[0].voteCount>=20*(sure[1]?.voteCount??0)?sure[0]:null;
}
