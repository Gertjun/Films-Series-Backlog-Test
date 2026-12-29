// Phase 4: series catalog, unique round progress and atomic selected-episode logging.
import {COLLECTIONS,isDay,isInstant,TITLE_METADATA_FIELDS} from '../data/schema.js';
import {validateVaultPayload} from '../data/vault-validation.js';
import {applyCommand} from './mutations.js';
import {seriesEvidence,dayInZone} from '../history/series-evidence.js';
import {normalizeTitle} from './films.js';
const reject=message=>{throw Error(message);};
const names=t=>[t.title,t.originalTitle,...(t.alternativeTitles??[])].filter(Boolean).map(normalizeTitle);
export function matchingSeries(data,title,except=null){
 const key=normalizeTitle(title);return (data.mediaTitles??[]).filter(t=>t.type==='series'&&t.id!==except&&names(t).includes(key));
}
export function localDay(now=Date.now(),zone=Intl.DateTimeFormat().resolvedOptions().timeZone){return dayInZone(now,zone);}
export function seriesEpisodes(data,titleId){
 const seasons=new Map(data.seasons.filter(s=>s.titleId===titleId).map(s=>[s.id,s]));
 return data.episodes.filter(e=>seasons.has(e.seasonId)).map(e=>({...e,seasonNumber:seasons.get(e.seasonId).number,special:seasons.get(e.seasonId).special,seasonArchived:seasons.get(e.seasonId).archived===true})).sort((a,b)=>a.seasonNumber-b.seasonNumber||a.number-b.number||a.id.localeCompare(b.id));
}
// Only known released regular episodes belong to the denominator. This first
// candidate deliberately cannot claim catalog completeness or series completion.
// Fresh read-only title slices for bulk display; never used as a vault validator.
export function seriesProjectionIndex(data){
 const grouped=(rows,key)=>{const map=new Map();for(const r of rows){const id=key(r);if(!map.has(id))map.set(id,[]);map.get(id).push(r);}return map;};
 const titles=grouped(data.mediaTitles,r=>r.id),seasons=grouped(data.seasons,r=>r.titleId),parent=new Map(data.seasons.map(s=>[s.id,s.titleId])),episodes=grouped(data.episodes,r=>parent.get(r.seasonId)),cycles=grouped(data.watchCycles,r=>r.titleId),watches=grouped(data.watchRecords,r=>r.titleId),events=grouped(data.events,r=>r.aggregateId),conflicts=grouped(data.historyConflicts,r=>r.aggregateId);
 const slice=id=>({mediaTitles:titles.get(id)??[],seasons:seasons.get(id)??[],episodes:episodes.get(id)??[],watchCycles:cycles.get(id)??[],watchRecords:watches.get(id)??[],events:events.get(id)??[],historyConflicts:conflicts.get(id)??[]});
 return {progress:(id,options)=>seriesProgress(slice(id),id,options),episodes:id=>seriesEpisodes(slice(id),id)};
}
export function seriesProgress(data,titleId,{day=localDay(),cycleId=null}={}){
 if(!isDay(day))reject('Ongeldige peildatum.');
 const title=data.mediaTitles.find(t=>t.id===titleId&&t.type==='series');if(!title)reject('Serie niet gevonden.');
 const cycles=data.watchCycles.filter(c=>c.titleId===titleId).sort((a,b)=>b.number-a.number);
 const cycle=cycleId===null?(cycles.find(c=>c.status==='active')??cycles[0]??null):cycles.find(c=>c.id===cycleId);
 if(cycleId!==null&&!cycle)reject('Kijkronde niet gevonden.');
 const allEpisodes=seriesEpisodes(data,titleId),episodes=allEpisodes.filter(e=>e.archived!==true&&!e.seasonArchived),regular=episodes.filter(e=>!e.special);
 const aired=regular.filter(e=>e.releaseDay!==null&&e.releaseDay<=day),future=regular.filter(e=>e.releaseDay!==null&&e.releaseDay>day),unknown=regular.filter(e=>e.releaseDay===null);
 const evidence=seriesEvidence(data,titleId,day),conflict=evidence.conflict||data.historyConflicts.some(c=>c.aggregateId===titleId&&c.state==='open');
 const watches=cycle?data.watchRecords.filter(w=>w.cycleId===cycle.id&&!w.voided):[];
 const seen=new Set(watches.map(w=>w.episodeId));
 const count=xs=>xs.filter(e=>seen.has(e.id)).length;
 const watched=conflict?null:count(aired),next=conflict?null:aired.find(e=>!seen.has(e.id))??null;
 return {cycleId:cycle?.id??null,cycleNumber:cycle?.number??null,knownAired:aired.length,watchedKnown:watched,unknownRelease:unknown.length,watchedUnknown:conflict?null:count(unknown),future:future.length,specials:episodes.length-regular.length,watchedSpecials:conflict?null:count(episodes.filter(e=>e.special)),catalogComplete:!conflict&&evidence.complete,percent:!conflict&&evidence.complete&&aired.length?100*watched/aired.length:null,lifecycle:evidence.lifecycle,confirmedDay:evidence.observation?.payload.day??null,upToDate:!conflict&&evidence.complete&&aired.length>0&&watched===aired.length,cycleStatus:cycle?.status??null,legacyCatalog:evidence.legacy,archivedEpisodes:allEpisodes.length-episodes.length,nextEpisodeId:next?.id??null,conflict,uniqueWatched:conflict?null:seen.size};
}
export function applySeriesAction(snapshot,action,{now=Date.now()}={}){
 if(!validateVaultPayload(snapshot)||!action||typeof action.type!=='string')reject('Ongeldige serieactie.');
 let data=snapshot,result;const run=c=>{result=applyCommand(data,c,{now});data=result.data;return result.entityId;};
 const series=id=>{const t=data.mediaTitles?.find(t=>t.id===id&&t.type==='series');if(!t)reject('Serie niet gevonden.');return t;};
 const label=value=>String(value??'').trim()||null;
 const baseline=()=>{if(data.stage==='foundation'||COLLECTIONS.every(k=>data[k].length===0))run({type:'initializeHistory'});};
 const duplicate=(value,id=null)=>{if(!normalizeTitle(value))reject('Vul een titel in.');if(matchingSeries(data,value,id).length&&!action.allowDuplicate)reject('Deze serietitel bestaat al, mogelijk verwijderd.');};
 const activeCycle=t=>data.watchCycles.find(c=>c.titleId===t.id&&c.status==='active');
 let entityId=null,watchIds=[];
 switch(action.type){
 case 'addSeries':{
  const title=String(action.title??'').trim();duplicate(title);baseline();entityId=run({type:'addTitle',mediaType:'series',title});break;
 }
 case 'editSeries':{
  const t=series(action.titleId),title=String(action.title??'').trim();
  if(normalizeTitle(t.title)!==normalizeTitle(title))duplicate(title,t.id);
  entityId=run({type:'editTitle',titleId:t.id,title,notes:action.notes,favorite:action.favorite});break;
 }
 case 'editSeriesMetadata':{
  const t=series(action.titleId),metadata=action.metadata;if(!metadata||Object.getPrototypeOf(metadata)!==Object.prototype||Object.keys(metadata).some(k=>!TITLE_METADATA_FIELDS.includes(k)))reject('Ongeldige seriegegevens.');
  for(const name of [metadata.originalTitle,...(Array.isArray(metadata.alternativeTitles)?metadata.alternativeTitles:[])].filter(Boolean))if(!names(t).includes(normalizeTitle(name)))duplicate(name,t.id);
  entityId=run({type:'editTitle',titleId:t.id,...metadata});break;
 }
 case 'addSeriesToCollection':{
  const t=series(action.titleId);let id=action.collectionId;
  if(!id){const name=label(action.name);if(!name||data.collections.some(c=>normalizeTitle(c.name)===normalizeTitle(name)))reject('Kies een unieke collectienaam.');id=run({type:'addCollection',name});}
  entityId=run({type:'addCollectionMember',titleId:t.id,collectionId:id});break;
 }
 case 'removeSeriesFromCollection':series(action.titleId);entityId=run({type:'removeCollectionMember',titleId:action.titleId,collectionId:action.collectionId});break;
 case 'setSeriesStatus':series(action.titleId);entityId=run({type:'setStatus',titleId:action.titleId,status:action.status});break;
 case 'setSeriesPriority':series(action.titleId);entityId=run({type:'setPriority',titleId:action.titleId,priority:action.priority});break;
 case 'setSeriesRating':series(action.titleId);entityId=run({type:'setRating',titleId:action.titleId,cycleId:action.cycleId??null,score:action.score});break;
 case 'removeSeries':case 'restoreSeries':series(action.titleId);entityId=run({type:action.type==='removeSeries'?'removeTitle':'restoreTitle',titleId:action.titleId});break;
 case 'addSeriesSeason':{
  const t=series(action.titleId);
  if(typeof action.special!=='boolean'||!Number.isInteger(action.number)||action.number<0||action.number===0&&!action.special)reject('Seizoen 0 is uitsluitend voor specials.');
  entityId=run({type:'addSeason',titleId:t.id,number:action.number,special:action.special,label:label(action.label)});break;
 }
 case 'addSeriesEpisode':{
  const t=series(action.titleId),s=data.seasons.find(s=>s.id===action.seasonId&&s.titleId===t.id);if(!s)reject('Seizoen niet gevonden.');
  entityId=run({type:'addEpisode',seasonId:s.id,number:action.number,label:label(action.label),releaseDay:action.releaseDay??null,runtimeMinutes:action.runtimeMinutes??null});break;
 }
 case 'observeLegacyCatalog':series(action.titleId);entityId=run({type:'observeLegacyCatalog',titleId:action.titleId,confirm:action.confirm});break;
 case 'correctSeriesSeason':case 'correctSeriesEpisode':{
  const t=series(action.titleId),isSeason=action.type==='correctSeriesSeason',r=isSeason?data.seasons.find(s=>s.id===action.seasonId&&s.titleId===t.id):data.episodes.find(e=>e.id===action.episodeId&&data.seasons.some(s=>s.id===e.seasonId&&s.titleId===t.id));
  if(!r)reject('Catalogusrecord niet gevonden.');
  const fields=isSeason?['number','special','label','archived']:['number','releaseDay','runtimeMinutes','label','archived'],changes=Object.fromEntries(fields.filter(k=>Object.hasOwn(action,k)).map(k=>[k,k==='label'?label(action[k]):action[k]]));
  entityId=run({type:isSeason?'correctSeason':'correctEpisode',[isSeason?'seasonId':'episodeId']:r.id,...changes});break;
 }
 case 'setSeriesLifecycle':series(action.titleId);entityId=run({type:'setSeriesLifecycle',titleId:action.titleId,state:action.state});break;
 case 'confirmSeriesCatalog':series(action.titleId);entityId=run({type:'confirmSeriesCatalog',titleId:action.titleId,timeZone:action.timeZone,confirm:action.confirm});break;
 case 'completeSeriesCycle':{
  const t=series(action.titleId),c=activeCycle(t);if(!c||c.id!==action.cycleId)reject('De actieve kijkronde is gewijzigd.');
  entityId=run({type:'completeSeriesCycle',cycleId:c.id,timeZone:action.timeZone,confirm:action.confirm});run({type:'setStatus',titleId:t.id,status:'watched'});break;
 }
 case 'reopenSeriesCycle':{
  const t=series(action.titleId),c=data.watchCycles.find(c=>c.id===action.cycleId&&c.titleId===t.id);if(!c)reject('Kijkronde niet gevonden.');
  entityId=run({type:'reopenSeriesCycle',cycleId:c.id,confirm:action.confirm});run({type:'setStatus',titleId:t.id,status:'inProgress'});break;
 }
 case 'startSeriesCycle':{
  const t=series(action.titleId);if(activeCycle(t))reject('Er is al een actieve kijkronde.');
  entityId=run({type:'startCycle',titleId:t.id});run({type:'setStatus',titleId:t.id,status:'inProgress'});break;
 }
 case 'logEpisodes':{
  const t=series(action.titleId),ids=action.episodeIds;
  if(!Array.isArray(ids)||ids.length===0||ids.length>500||new Set(ids).size!==ids.length)reject('Kies 1–500 verschillende afleveringen.');
  if(action.repeat===true&&ids.length!==1)reject('Bevestig herhaalde kijkbeurten afzonderlijk.');
  if(ids.length>1&&action.durationMinutes!=null)reject('Werkelijke kijktijd per aflevering afzonderlijk registreren.');
  const zone=action.timeZone??Intl.DateTimeFormat().resolvedOptions().timeZone,day=action.day??null,today=localDay(now,zone);
  if(day!==null&&(!isDay(day)||day>today))reject('Ongeldige of toekomstige kijkdatum.');
  const catalog=seriesEpisodes(data,t.id),episodes=catalog.filter(e=>ids.includes(e.id));
  if(episodes.length!==ids.length)reject('Aflevering hoort niet bij deze serie.');
  if(episodes.some(e=>e.archived===true||e.seasonArchived))reject('Gearchiveerde afleveringen kunnen niet worden geregistreerd.');
  if(episodes.some(e=>e.releaseDay!==null&&e.releaseDay>(day??today)))reject('Een gekozen aflevering is op die datum nog niet verschenen.');
  const active=activeCycle(t);
  if(action.cycleId!==undefined&&(action.cycleId!==(active?.id??null)))reject('De actieve kijkronde is gewijzigd.');
  if(!active&&data.watchCycles.some(c=>c.titleId===t.id))reject('Start eerst bewust een nieuwe kijkronde.');
  if(active&&action.repeat!==true&&data.watchRecords.some(w=>w.cycleId===active.id&&!w.voided&&ids.includes(w.episodeId)))reject('Een gekozen aflevering is al bekeken in deze ronde.');
  const cycleId=active?.id??run({type:'startCycle',titleId:t.id});
  for(const e of episodes){
   const estimate=action.durationMinutes==null&&action.useRuntime===true&&e.runtimeMinutes!==null;
   const minutes=estimate?e.runtimeMinutes:action.durationMinutes??null;
   watchIds.push(run({type:'recordWatch',cycleId,episodeId:e.id,effectiveAt:day,datePrecision:day===null?'unknown':'day',timeZone:day===null?null:zone,durationMinutes:minutes,durationSource:minutes===null?'unknown':estimate?'estimate':action.durationSource,serviceId:action.serviceId??null}));
  }
  entityId=cycleId;run({type:'setStatus',titleId:t.id,status:'inProgress'});break;
 }
 case 'correctEpisodeWatch':{
  const w=data.watchRecords.find(w=>w.id===action.recordId);series(w?.titleId);
  const minutes=action.durationMinutes??null,day=action.day??null;
  if(w.datePrecision==='instant'){
   if(!isInstant(action.instant)||Date.parse(action.instant)>now)reject('Ongeldig exact UTC-kijktijdstip.');
   entityId=run({type:'correctWatch',recordId:w.id,effectiveAt:action.instant,datePrecision:'instant',timeZone:null,durationMinutes:minutes,durationSource:minutes===null?'unknown':action.durationSource,...(Object.hasOwn(action,'serviceId')?{serviceId:action.serviceId}: {})});break;
  }
  const zone=action.timeZone??Intl.DateTimeFormat().resolvedOptions().timeZone;
  if(day!==null&&(!isDay(day)||day>localDay(now,zone)))reject('Ongeldige of toekomstige kijkdatum.');
  entityId=run({type:'correctWatch',recordId:w.id,effectiveAt:day,datePrecision:day===null?'unknown':'day',timeZone:day===null?null:zone,durationMinutes:minutes,durationSource:minutes===null?'unknown':action.durationSource,...(Object.hasOwn(action,'serviceId')?{serviceId:action.serviceId}: {})});break;
 }
 case 'voidEpisodeWatch':{const w=data.watchRecords.find(w=>w.id===action.recordId);series(w?.titleId);entityId=run({type:'voidWatch',recordId:w.id});break;}
 // Take back a viewing just recorded, together with the status it replaced.
 // The viewing round it started stays, like every other recorded event.
 case 'undoEpisodeWatch':{
  const w=data.watchRecords.find(w=>w.id===action.recordId),t=series(w?.titleId);entityId=run({type:'voidWatch',recordId:w.id});
  if(t.status==='inProgress'&&action.previousStatus!==t.status)run({type:'setStatus',titleId:t.id,status:action.previousStatus});break;
 }
 case 'resolveSeriesWatchConflict':{const c=data.historyConflicts.find(c=>c.id===action.conflictId);series(c?.aggregateId);entityId=run({type:'resolveDuplicateWatch',conflictId:c.id,action:action.action,...(action.action==='keepOne'?{chosenEventId:action.chosenEventId}:{})});break;}
 default:reject('Onbekende serieactie.');
 }
 if(!validateVaultPayload(data))reject('Historische integriteit kon niet worden bevestigd.');
 return {data,entityId,watchIds};
}
export async function executeSeriesAction(ctx,action){
 const input=structuredClone(action);let result;
 await ctx.update(draft=>{if(ctx.getStorageStatus().pending)reject('Los eerst de openstaande opslagfout op.');result=applySeriesAction(draft,input);return result.data;});
 return result;
}
