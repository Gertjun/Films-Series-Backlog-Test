import {applyCommand} from './mutations.js';
import {COLLECTIONS,TITLE_METADATA_FIELDS,isDay,isInstant} from '../data/schema.js';
import {validateVaultPayload} from '../data/vault-validation.js';
import {recordedServicesByTitle} from './services.js';
export const STATUS_LABELS={backlog:'Backlog',inProgress:'Bezig',watched:'Bekeken',paused:'Gepauzeerd',stopped:'Gestopt'};
export const normalizeTitle=s=>String(s??'').normalize('NFKC').trim().replace(/\s+/g,' ').toLocaleLowerCase('nl-NL');
const names=t=>[t.title,t.originalTitle,...(t.alternativeTitles??[])].filter(Boolean).map(normalizeTitle);
export const releaseYear=t=>t.releaseYear??(t.releaseDay?Number(t.releaseDay.slice(0,4)):null);
// Seen or stopped, and not disputed: no longer something to watch.
export const isFinished=(t,conflicted)=>!conflicted.has(t.id)&&['watched','stopped'].includes(t.status);
export function matchingFilms(data,title,except=null){const needle=normalizeTitle(title);return needle?(data.mediaTitles??[]).filter(t=>t.type==='movie'&&t.id!==except&&names(t).includes(needle)):[];}
export function listFilms(data,filter={}){return listMedia(data,filter,'movie');}
export function listMedia(data,filter={},type='all'){return selectMedia(data,filter,type,true);}
function selectMedia(data,{query='',status='all',favorite=false,removed=false,sort='title',priority='all',rating='all',collection='all',genre='all',year='all',service='all'}={},type='all',sortRows=true){
 const needle=normalizeTitle(query),conflicted=new Set(data.historyConflicts.filter(c=>c.state==='open').map(c=>c.aggregateId));
 const ratings=new Map(data.ratings.filter(r=>r.cycleId===null).map(r=>[r.titleId,r.score]));
 const serviceKeys=service==='all'?null:recordedServicesByTitle(data);
 const activeCollections=new Set(data.collections.filter(c=>c.archived!==true).map(c=>c.id));
 const members=new Set(data.collectionMembers.filter(m=>activeCollections.has(m.collectionId)&&m.collectionId===collection&&m.active!==false).map(m=>m.titleId));
 const rows=data.mediaTitles.filter(t=>(type==='all'||t.type===type)&&(removed?t.removedAt!==null:t.removedAt===null)&&(!needle||names(t).some(n=>n.includes(needle)))&&(genre==='all'||(genre==='unknown'?!(t.genres?.length):t.genres?.some(g=>'genre:'+normalizeTitle(g)===genre)))&&(year==='all'||(year==='unknown'?releaseYear(t)===null:releaseYear(t)===Number(year)))&&(!favorite||t.favorite)&&(priority==='all'||t.priority===Number(priority))&&(rating==='all'||(rating==='rated'?ratings.get(t.id)!=null:rating==='unrated'?ratings.get(t.id)==null:rating.startsWith('score:')&&ratings.get(t.id)===Number(rating.slice(6))))&&(collection==='all'||members.has(t.id))&&(service==='all'||(serviceKeys.get(t.id)??new Set()).has(service))&&(status==='all'||(status==='conflict'?conflicted.has(t.id):!conflicted.has(t.id)&&t.status===status)));
 if(!sortRows)return rows;
 const collator=new Intl.Collator('nl',{sensitivity:'base',numeric:true});
 const titleOrder=(a,b)=>collator.compare(a.title,b.title)||a.id.localeCompare(b.id);
 return rows.sort((a,b)=>sort==='priority'?b.priority-a.priority||titleOrder(a,b):sort==='newest'?b.createdAt-a.createdAt||titleOrder(a,b):sort==='rating'?(ratings.get(b.id)??-1)-(ratings.get(a.id)??-1)||titleOrder(a,b):sort==='year'?(releaseYear(b)??-1)-(releaseYear(a)??-1)||titleOrder(a,b):sort==='runtime'?(a.runtimeMinutes??Infinity)-(b.runtimeMinutes??Infinity)||titleOrder(a,b):titleOrder(a,b));
}
// Count each facet with every other filter applied; its own selection is ignored.
export function filmFacets(data,filter={}){return mediaFacets(data,filter,'movie');}
export function mediaFacets(data,filter={},type='all'){
 const result={};
 const ratings=new Map(data.ratings.filter(r=>r.cycleId===null).map(r=>[r.titleId,r.score]));
 const conflicts=new Set(data.historyConflicts.filter(c=>c.state==='open').map(c=>c.aggregateId));
 const memberships=new Map();
 const activeCollections=new Set(data.collections.filter(c=>c.archived!==true).map(c=>c.id));
 for(const m of data.collectionMembers.filter(m=>m.active!==false&&activeCollections.has(m.collectionId))){
  if(!memberships.has(m.titleId))memberships.set(m.titleId,[]);
  memberships.get(m.titleId).push(m.collectionId);
 }
 const serviceKeys=recordedServicesByTitle(data);
 const keys={
  service:t=>[...(serviceKeys.get(t.id)??[])],
  status:t=>[conflicts.has(t.id)?'conflict':t.status],
  priority:t=>[String(t.priority)],
  rating:t=>ratings.get(t.id)==null?['unrated']:['rated','score:'+ratings.get(t.id)],
  genre:t=>t.genres?.length?[...new Set(t.genres.map(g=>'genre:'+normalizeTitle(g)))]:['unknown'],
  year:t=>[releaseYear(t)===null?'unknown':String(releaseYear(t))],
  collection:t=>memberships.get(t.id)??[]
 };
 for(const [facet,getKeys] of Object.entries(keys)){
  const rows=selectMedia(data,{...filter,[facet]:'all'},type,false),counts=new Map([['all',rows.length]]);
  for(const t of rows)for(const key of getKeys(t))counts.set(key,(counts.get(key)??0)+1);
  result[facet]=counts;
 }
 return result;
}
export function applyFilmAction(snapshot,action,{now=Date.now()}={}){
 if(!validateVaultPayload(snapshot)||!action||typeof action.type!=='string')throw Error('Ongeldige filmactie.');
 let data=snapshot,result;const run=c=>{result=applyCommand(data,c,{now});data=result.data;return result.entityId;};
 const film=id=>{const t=data.mediaTitles?.find(x=>x.id===id&&x.type==='movie');if(!t)throw Error('Film niet gevonden.');return t;};
 const checkDuplicate=(title,except=null)=>{if(!normalizeTitle(title))throw Error('Vul een titel in.');if(matchingFilms(data,title,except).length&&!action.allowDuplicate)throw Error('Deze filmtitel bestaat al (mogelijk verwijderd). Bevestig bewust een andere film met dezelfde titel.');};
 const collectionName=(value,except=null)=>{
  const name=String(value??'').trim();
  if(!normalizeTitle(name))throw Error('Vul een collectienaam in.');
  if((data.collections??[]).some(c=>c.id!==except&&normalizeTitle(c.name)===normalizeTitle(name)))throw Error('Deze collectienaam bestaat al, mogelijk in het archief.');
  return name;
 };
 const ensureBaseline=()=>{if(data.stage==='foundation'||COLLECTIONS.every(k=>data[k].length===0))run({type:'initializeHistory'});};
 let entityId;
 switch(action.type){
 case 'addMovie':{
  const title=String(action.title??'').trim();checkDuplicate(title);
  ensureBaseline();
  entityId=run({type:'addTitle',mediaType:'movie',title});break;
 }
 case 'editMovie':{
  const t=film(action.titleId),title=String(action.title??'').trim();
  if(normalizeTitle(t.title)!==normalizeTitle(title))checkDuplicate(title,t.id);
  entityId=run({type:'editTitle',titleId:t.id,title,notes:action.notes,favorite:action.favorite});break;
 }
 case 'editMovieMetadata':{
  const t=film(action.titleId),metadata=action.metadata;
  if(!metadata||Object.getPrototypeOf(metadata)!==Object.prototype||Object.keys(metadata).some(k=>!TITLE_METADATA_FIELDS.includes(k)))throw Error('Ongeldige filmgegevens.');
  for(const candidate of [metadata.originalTitle,...(Array.isArray(metadata.alternativeTitles)?metadata.alternativeTitles:[])].filter(Boolean)){
   if(!names(t).includes(normalizeTitle(candidate)))checkDuplicate(candidate,t.id);
  }
  entityId=run({type:'editTitle',titleId:t.id,...metadata});break;
 }
 case 'setMovieStatus':film(action.titleId);entityId=run({type:'setStatus',titleId:action.titleId,status:action.status});break;
 case 'setMoviePriority':film(action.titleId);entityId=run({type:'setPriority',titleId:action.titleId,priority:action.priority});break;
 case 'setMovieRating':film(action.titleId);entityId=run({type:'setRating',titleId:action.titleId,score:action.score,cycleId:action.cycleId??null});break;
 case 'removeMovie':case 'restoreMovie':film(action.titleId);entityId=run({type:action.type==='removeMovie'?'removeTitle':'restoreTitle',titleId:action.titleId});break;
 case 'logMovieWatch':{
  const t=film(action.titleId),day=action.day||null,estimate=action.durationMinutes==null&&action.useRuntime!==false&&t.runtimeMinutes!=null,minutes=estimate?t.runtimeMinutes:action.durationMinutes??null;
  if(day!==null&&!isDay(day))throw Error('Ongeldige kijkdatum.');
  const zone=day===null?null:action.timeZone;
  if(day!==null){if(!zone)throw Error('Kies een tijdzone.');new Intl.DateTimeFormat('nl-NL',{timeZone:zone}).format();}
  const active=data.watchCycles.find(c=>c.titleId===t.id&&c.status==='active');
  const cycleId=active?.id??run({type:'startCycle',titleId:t.id});
  entityId=run({type:'recordWatch',cycleId,effectiveAt:day,datePrecision:day===null?'unknown':'day',timeZone:zone,durationMinutes:minutes,durationSource:minutes===null?'unknown':estimate?'estimate':action.durationSource,serviceId:action.serviceId??null});
  run({type:'completeCycle',cycleId});run({type:'setStatus',titleId:t.id,status:'watched'});break;
 }
 case 'correctMovieWatch':{
  const r=data.watchRecords.find(r=>r.id===action.recordId);film(r?.titleId);
  const day=action.day||null,minutes=action.durationMinutes??null;
  if(r.datePrecision==='instant'){
   if(!isInstant(action.instant))throw Error('Vul een geldig exact UTC-kijktijdstip in (ISO 8601).');
   entityId=run({type:'correctWatch',recordId:r.id,effectiveAt:action.instant,datePrecision:'instant',timeZone:null,durationMinutes:minutes,durationSource:minutes===null?'unknown':action.durationSource,...(Object.hasOwn(action,'serviceId')?{serviceId:action.serviceId}: {})});break;
  }
  if(day!==null&&!isDay(day))throw Error('Ongeldige kijkdatum.');
  const zone=day===null?null:action.timeZone;
  if(day!==null){if(!zone)throw Error('Kies een tijdzone.');new Intl.DateTimeFormat('nl-NL',{timeZone:zone}).format();}
  entityId=run({type:'correctWatch',recordId:r.id,effectiveAt:day,datePrecision:day===null?'unknown':'day',timeZone:zone,durationMinutes:minutes,durationSource:minutes===null?'unknown':action.durationSource,...(Object.hasOwn(action,'serviceId')?{serviceId:action.serviceId}: {})});break;
 }
 case 'createCollection':{
  const name=collectionName(action.name);ensureBaseline();entityId=run({type:'addCollection',name});break;
 }
 case 'renameCollection':{
  const c=data.collections.find(c=>c.id===action.collectionId);
  if(!c)throw Error('Collectie niet gevonden.');
  entityId=run({type:'renameCollection',collectionId:c.id,name:collectionName(action.name,c.id)});break;
 }
 case 'archiveCollection':case 'restoreCollection':
  entityId=run({type:action.type,collectionId:action.collectionId});break;
 case 'addMovieToCollection':{
  const t=film(action.titleId);
  let collectionId=action.collectionId;
  if(!collectionId){
   collectionId=run({type:'addCollection',name:collectionName(action.name)});
  }
  entityId=run({type:'addCollectionMember',collectionId,titleId:t.id});break;
 }
 case 'removeMovieFromCollection':film(action.titleId);entityId=run({type:'removeCollectionMember',collectionId:action.collectionId,titleId:action.titleId});break;
 case 'resolveMovieWatchConflict':{
  const c=data.historyConflicts.find(c=>c.id===action.conflictId);
  film(c?.aggregateId);
  entityId=run({type:'resolveDuplicateWatch',conflictId:c.id,action:action.action,...(action.action==='keepOne'?{chosenEventId:action.chosenEventId}:{})});break;
 }
 // Take back a viewing just recorded, together with the status it replaced.
 case 'undoMovieWatch':{
  const r=data.watchRecords.find(r=>r.id===action.recordId),t=film(r?.titleId);entityId=run({type:'voidWatch',recordId:r.id});
  if(t.status==='watched'&&action.previousStatus!==t.status)run({type:'setStatus',titleId:t.id,status:action.previousStatus});break;
 }
 case 'voidMovieWatch':{const r=data.watchRecords.find(r=>r.id===action.recordId);film(r?.titleId);entityId=run({type:'voidWatch',recordId:r.id});break;}
 default:throw Error('Onbekende filmactie.');
 }
 if(!validateVaultPayload(data))throw Error('Historische integriteit kon niet worden bevestigd.');
 return {data,entityId};
}
export async function executeFilmAction(ctx,action){
 const input=structuredClone(action);let result;
 await ctx.update(draft=>{if(ctx.getStorageStatus().pending)throw Error('Los eerst de openstaande opslagfout op.');result=applyFilmAction(draft,input);return result.data;});
 return result.entityId;
}
