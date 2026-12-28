// Pure command application. The only UI adapter is executeCommand(ctx,...).
// Existing events are never edited; no clock-based causal ordering.
import {COLLECTIONS,TITLE_DETAIL_FIELDS,TITLE_METADATA_FIELDS,isTimestamp,isInstant,newIdentity} from '../data/schema.js';
import {migrate,validatePayload} from '../data/foundation.js';
import {causalIndex} from '../history/causality.js';
import {frontier} from '../history/coverage.js';
import {auditHistory} from '../history/projections.js';
import {seriesEvidence,dayInZone,cycleKinds,catalogRecordFacts} from '../history/series-evidence.js';
import {detectDuplicateWatches} from '../history/duplicate-watches.js';
const reject=()=>{throw new Error('Ongeldige of niet toegestane domeinmutatie.');};
const keys=(x,required,optional=[])=>x&&Object.getPrototypeOf(x)===Object.prototype&&required.every(k=>Object.hasOwn(x,k))&&Object.keys(x).every(k=>required.includes(k)||optional.includes(k));
function check(x,required,optional=[]){if(!keys(x,required,optional))reject();}
const date=(x={})=>({effectiveAt:x.effectiveAt??null,datePrecision:x.datePrecision??'unknown',timeZone:x.timeZone??null});
const viewing=x=>({...date(x),durationMinutes:x.durationMinutes??null,durationSource:x.durationSource??'unknown',serviceId:x.serviceId??null});
const watchPayload=r=>({episodeId:r.episodeId,durationMinutes:r.durationMinutes,durationSource:r.durationSource,serviceId:r.serviceId});
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function heads(events,aggregateId){
 const same=events.filter(e=>e.aggregateId===aggregateId),used=new Set(same.flatMap(e=>e.parentEventIds));
 return same.filter(e=>!used.has(e.id)).map(e=>e.id).sort();
}
export function applyCommand(snapshot,command,{now=Date.now(),makeIdentity=newIdentity}={}){
 if(!isTimestamp(now)||!isInstant(new Date(now).toISOString()))reject();
 const d=migrate(snapshot),c=structuredClone(command);
 if(!c||typeof c.type!=='string')reject();
 const existing=new Set(COLLECTIONS.flatMap(k=>d[k].map(r=>r.id)));
 const identity=()=>{const r=makeIdentity(now);if(!r||r.createdAt!==now||r.updatedAt!==now||existing.has(r.id))reject();existing.add(r.id);return {...r};};
 const add=(list,fields)=>{const r={...identity(),...fields};d[list].push(r);return r;};
 const get=(list,id)=>{const r=d[list].find(x=>x.id===id);if(!r)reject();return r;};
 const assertUnconflicted=id=>{if(d.historyConflicts.some(c=>c.aggregateId===id&&c.state==='open'))throw Error('Los eerst het historische conflict op.');};
 const title=id=>{const r=get('mediaTitles',id);if(r.removedAt!==null)reject();assertUnconflicted(id);return r;};
 const touch=r=>{r.updatedAt=Math.max(now,r.updatedAt);};
 const emit=(kind,aggregateId,entityId,watchCycleId=null,payload={},effective={})=>add('events',{eventVersion:1,kind,aggregateId,entityId,watchCycleId,parentEventIds:heads(d.events,aggregateId),recordedAt:new Date(now).toISOString(),...date(effective),source:'manual',payload});
 const atNow={effectiveAt:new Date(now).toISOString(),datePrecision:'instant',timeZone:null};
 let entityId=null,changed=true;
 switch(c.type){
 case 'initializeHistory':case 'markHistoryGap':{
  check(c,['type']);
  const initial=c.type==='initializeHistory';
  if(initial&&COLLECTIONS.some(k=>d[k].length!==0))reject();
  if(!initial&&d.historyCheckpoints.length===0)reject();
  const r=add('historyCheckpoints',{recordedAt:new Date(now).toISOString(),coverage:initial?'known':'unknown',reason:initial?'initial':'gap'});
  entityId=r.id;const e=emit('historyCheckpointCreated',null,null,null,{checkpointId:r.id,coverage:r.coverage,reason:r.reason},atNow);e.source='system';break;
 }
 case 'reestablishCoverage':{
  check(c,['type','confirm']);if(c.confirm!==true||!auditHistory(d).valid||d.historyConflicts.some(x=>x.state==='open')||d.events.some(e=>e.createdAt>=now))reject();
  // Explicitly observe the current audited state; old gaps are not erased.
  const frontierIds=frontier(d.events);
  const r=add('historyCheckpoints',{recordedAt:new Date(now).toISOString(),coverage:'known',reason:'restore'});
  entityId=r.id;const e=emit('historyCheckpointCreated',null,null,null,{checkpointId:r.id,coverage:r.coverage,reason:r.reason,frontierIds},atNow);e.source='manual';break;
 }
 case 'addTitle':{
  check(c,['type','mediaType','title'],['externalIds']);
  const r=add('mediaTitles',{type:c.mediaType,title:c.title,status:'backlog',favorite:false,priority:0,notes:'',externalIds:c.externalIds??[],removedAt:null});
  entityId=r.id;emit('titleAdded',r.id,r.id,null,{},atNow);break;
 }
 case 'editTitle':{
  check(c,['type','titleId'],TITLE_DETAIL_FIELDS);const r=title(c.titleId);entityId=r.id;
  const normalized=k=>{
   if(!TITLE_METADATA_FIELDS.includes(k))return c[k];
   if(c[k]===undefined)reject();
   return c[k]===null||Array.isArray(c[k])&&c[k].length===0?undefined:c[k];
  };
  const fields=TITLE_DETAIL_FIELDS.filter(k=>Object.hasOwn(c,k)&&!equal(normalized(k),r[k]));
  if(!fields.length){changed=false;break;}
  for(const k of fields){const value=normalized(k);if(value===undefined&&TITLE_METADATA_FIELDS.includes(k))delete r[k];else r[k]=value;}touch(r);
  // Only field names are historical; never duplicate personal note text in events.
  emit('titleDetailsChanged',r.id,r.id,null,{fields},atNow);break;
 }
 case 'setStatus':case 'setPriority':{
  const field=c.type==='setStatus'?'status':'priority';check(c,['type','titleId',field]);
  const r=title(c.titleId);entityId=r.id;if(r[field]===c[field]){changed=false;break;}r[field]=c[field];touch(r);
  emit(field==='status'?'statusChanged':'priorityChanged',r.id,r.id,null,{[field]:r[field]},atNow);break;
 }
 case 'removeTitle':case 'restoreTitle':{
  check(c,['type','titleId']);const r=get('mediaTitles',c.titleId);entityId=r.id;assertUnconflicted(r.id);const remove=c.type==='removeTitle';
  if(remove===(r.removedAt!==null)){changed=false;break;}r.removedAt=remove?now:null;touch(r);emit(remove?'titleRemoved':'titleRestored',r.id,r.id,null,{},atNow);break;
 }
 case 'addSeason':{
  check(c,['type','titleId','number','special'],['label']);const t=title(c.titleId);
  const r=add('seasons',{titleId:t.id,number:c.number,label:c.label??null,special:c.special,catalogVersion:1});entityId=r.id;
  emit('seasonAdded',t.id,r.id,null,{number:r.number,special:r.special},atNow);
  // Catalog coverage is not yet known. Never fabricate a denominator.
  emit('availabilitySetChanged',t.id,t.id,null,{knownAiredRegularEpisodes:null,complete:false},atNow);break;
 }
 case 'addEpisode':{
  check(c,['type','seasonId','number'],['label','releaseDay','runtimeMinutes']);const s=get('seasons',c.seasonId),t=title(s.titleId);if(s.archived===true)reject();
  const r=add('episodes',{seasonId:s.id,number:c.number,label:c.label??null,releaseDay:c.releaseDay??null,runtimeMinutes:c.runtimeMinutes??null,catalogVersion:1});entityId=r.id;
  emit('episodeAdded',t.id,r.id,null,{seasonId:r.seasonId,number:r.number,releaseDay:r.releaseDay,runtimeMinutes:r.runtimeMinutes},atNow);
  emit('availabilitySetChanged',t.id,t.id,null,{knownAiredRegularEpisodes:null,complete:false},atNow);break;
 }
 case 'observeLegacyCatalog':{
  check(c,['type','titleId','confirm']);const t=title(c.titleId);if(t.type!=='series'||c.confirm!==true)reject();entityId=t.id;changed=false;
  const ss=d.seasons.filter(s=>s.titleId===t.id);
  for(const s of ss.filter(s=>s.catalogVersion!==1)){s.catalogVersion=1;touch(s);emit('seasonObserved',t.id,s.id,null,catalogRecordFacts('seasons',s),atNow);changed=true;}
  for(const e of d.episodes.filter(e=>ss.some(s=>s.id===e.seasonId)&&e.catalogVersion!==1)){e.catalogVersion=1;touch(e);emit('episodeObserved',t.id,e.id,null,catalogRecordFacts('episodes',e),atNow);changed=true;}
  break;
 }
 case 'correctSeason':case 'correctEpisode':{
  const season=c.type==='correctSeason',key=season?'seasons':'episodes',idKey=season?'seasonId':'episodeId',fields=season?['number','special','label','archived']:['number','releaseDay','runtimeMinutes','label','archived'];
  check(c,['type',idKey],fields);
  const r=get(key,c[idKey]),s=season?r:get('seasons',r.seasonId),t=title(s.titleId);
  if(r.catalogVersion!==1)throw Error('Bevestig eerst de bestaande catalogusobservatie.');
  if(!season&&s.archived===true&&c.archived!==true)throw Error('Herstel eerst het seizoen.');
  const next={...r,...Object.fromEntries(fields.filter(k=>Object.hasOwn(c,k)).map(k=>[k,c[k]]))};
  if(season&&next.number===0&&!next.special)reject();
  entityId=r.id;const labelChanged=next.label!==r.label;
  if(fields.every(k=>k==='archived'?(next[k]===true)===(r[k]===true):equal(next[k],r[k]))){changed=false;break;}
  if(Object.hasOwn(c,'archived')&&typeof c.archived!=='boolean')reject();
  Object.assign(r,next,{archived:next.archived===true});touch(r);
  emit(season?'seasonCorrected':'episodeCorrected',t.id,r.id,null,{...catalogRecordFacts(key,r),archived:r.archived,labelChanged},atNow);break;
 }
 case 'setSeriesLifecycle':{
  check(c,['type','titleId','state']);const t=title(c.titleId);if(t.type!=='series'||!['unknown','ongoing','ended'].includes(c.state))reject();
  const ev=seriesEvidence(d,t.id,dayInZone(now,'UTC'));entityId=t.id;
  if(ev.lifecycle===c.state&&!ev.conflict&&ev.lifecycleEvent){changed=false;break;}
  emit('seriesLifecycleChanged',t.id,t.id,null,{state:c.state},atNow);break;
 }
 case 'confirmSeriesCatalog':{
  check(c,['type','titleId','timeZone','confirm']);const t=title(c.titleId);if(t.type!=='series'||c.confirm!==true)reject();
  const day=dayInZone(now,c.timeZone),ev=seriesEvidence(d,t.id,day);
  if(!ev.catalog||!ev.facts||ev.legacy||ev.facts.unknown)throw Error('Bevestigen kan pas als alle reguliere afleveringen een bekende verschijningsdatum en catalogusbewijs hebben.');
  entityId=t.id;emit('seriesCatalogConfirmed',t.id,t.id,null,{day,timeZone:c.timeZone,episodeIds:ev.facts.episodeIds,catalogEventIds:ev.catalog.frontier},atNow);break;
 }
 case 'completeSeriesCycle':{
  check(c,['type','cycleId','timeZone','confirm']);const r=get('watchCycles',c.cycleId),t=title(r.titleId);
  if(t.type!=='series'||r.status!=='active'||c.confirm!==true)reject();
  const day=dayInZone(now,c.timeZone),ev=seriesEvidence(d,t.id,day),seen=new Set(d.watchRecords.filter(w=>w.cycleId===r.id&&!w.voided).map(w=>w.episodeId));
  if(!ev.complete||ev.conflict||ev.lifecycle!=='ended'||ev.facts.future||!ev.facts.episodeIds.length||!ev.facts.episodeIds.every(id=>seen.has(id)))throw Error('Voltooien vereist een beëindigde serie, bevestigde volledige catalogus en alle verschenen reguliere afleveringen bekeken.');
  if(r.startedAt!==null&&atNow.effectiveAt<r.startedAt)reject();
  r.status='completed';r.completedAt=atNow.effectiveAt;touch(r);entityId=r.id;
  emit('seriesCycleCompleted',t.id,r.id,r.id,{day,timeZone:c.timeZone,catalogEventId:ev.observation.id,lifecycleEventId:ev.lifecycleEvent.id,episodeIds:ev.facts.episodeIds},atNow);break;
 }
 case 'reopenSeriesCycle':{
  check(c,['type','cycleId','confirm']);const r=get('watchCycles',c.cycleId),t=title(r.titleId);
  if(t.type!=='series'||r.status!=='completed'||c.confirm!==true||d.watchCycles.some(x=>x.titleId===t.id&&(x.status==='active'||x.number>r.number)))reject();
  const ci=causalIndex(d.events),hs=ci.maxima(d.events.filter(e=>e.entityId===r.id&&cycleKinds.includes(e.kind)));
  if(hs.length!==1||!['watchCycleCompleted','seriesCycleCompleted'].includes(hs[0].kind))reject();
  r.status='active';r.completedAt=null;touch(r);entityId=r.id;
  emit('watchCycleReopened',t.id,r.id,r.id,{completionEventId:hs[0].id},atNow);break;
 }
 case 'startCycle':{
  check(c,['type','titleId'],['startedAt']);const t=title(c.titleId);
  if(d.watchCycles.some(r=>r.titleId===t.id&&r.status==='active'))reject();
  const number=1+d.watchCycles.filter(r=>r.titleId===t.id).reduce((max,r)=>Math.max(max,r.number),0);
  const r=add('watchCycles',{titleId:t.id,number,status:'active',startedAt:c.startedAt??null,completedAt:null});entityId=r.id;
  emit('watchCycleStarted',t.id,r.id,r.id,{},r.startedAt===null?{}:{effectiveAt:r.startedAt,datePrecision:'instant',timeZone:null});break;
 }
 case 'completeCycle':{
  check(c,['type','cycleId'],['completedAt']);const r=get('watchCycles',c.cycleId);title(r.titleId);
  if(r.status!=='active')reject();r.completedAt=c.completedAt??null;
  if(r.startedAt!==null&&r.completedAt!==null&&r.completedAt<r.startedAt)reject();
  r.status='completed';touch(r);entityId=r.id;emit('watchCycleCompleted',r.titleId,r.id,r.id,{},r.completedAt===null?{}:{effectiveAt:r.completedAt,datePrecision:'instant',timeZone:null});break;
 }
 case 'recordWatch':{
  check(c,['type','cycleId'],['episodeId','effectiveAt','datePrecision','timeZone','durationMinutes','durationSource','serviceId']);
  const cycle=get('watchCycles',c.cycleId);title(cycle.titleId);if(cycle.status!=='active')reject();
  if(c.episodeId!=null){const e=get('episodes',c.episodeId);if(e.archived===true||get('seasons',e.seasonId).archived===true)reject();}
  if(c.serviceId!=null&&get('streamingServices',c.serviceId).archived===true)throw Error('Kies een actieve kijkdienst.');
  const r=add('watchRecords',{titleId:cycle.titleId,cycleId:cycle.id,episodeId:c.episodeId??null,...viewing(c),voided:false});entityId=r.id;
  emit('watchRecorded',r.titleId,r.id,r.cycleId,watchPayload(r),r);break;
 }
 case 'correctWatch':case 'voidWatch':{
  check(c,['type','recordId'],c.type==='correctWatch'?['effectiveAt','datePrecision','timeZone','durationMinutes','durationSource','serviceId']:[]);
  const r=get('watchRecords',c.recordId);title(r.titleId);if(r.voided)reject();entityId=r.id;
  // Exactly one latest event for this watch record; never choose by timestamp.
  // An aggregate event can intervene; traverse ancestor paths from aggregate heads.
  const byId=new Map(d.events.map(e=>[e.id,e])),seen=new Set(),latest=new Set(),stack=heads(d.events,r.titleId);
  while(stack.length){const id=stack.pop();if(seen.has(id))continue;seen.add(id);const e=byId.get(id);if(!e)reject();if(e.entityId===r.id&&['watchRecorded','watchCorrected','watchVoided'].includes(e.kind)){latest.add(id);continue;}stack.push(...e.parentEventIds);}
  if(latest.size!==1)reject();const target=[...latest][0];
  if(c.type==='voidWatch'){r.voided=true;touch(r);emit('watchVoided',r.titleId,r.id,r.cycleId,{targetEventId:target},atNow);}
  else {const next=viewing({...r,...c});if(equal(viewing(r),next)){changed=false;break;}Object.assign(r,next);touch(r);emit('watchCorrected',r.titleId,r.id,r.cycleId,watchPayload(r),r);}
  break;
 }
 case 'setRating':{
  check(c,['type','titleId','score'],['cycleId']);const t=title(c.titleId),cycleId=c.cycleId??null;
  let r=d.ratings.find(x=>x.titleId===t.id&&x.cycleId===cycleId);
  if(r&&r.score===c.score){entityId=r.id;changed=false;break;}
  if(r){r.score=c.score;touch(r);}else r=add('ratings',{titleId:t.id,cycleId,score:c.score});
  entityId=r.id;emit('ratingChanged',t.id,r.id,cycleId,{score:r.score},atNow);break;
 }
 case 'resolveStatusConflict':{
  check(c,['type','conflictId','chosenEventId']);const conflict=get('historyConflicts',c.conflictId);
  if(conflict.kind!=='status'||conflict.state!=='open'||!conflict.eventIds.includes(c.chosenEventId))reject();
  if(d.historyConflicts.some(x=>x.id!==conflict.id&&x.aggregateId===conflict.aggregateId&&x.kind==='status'&&x.state==='open'))reject();
  const t=get('mediaTitles',conflict.aggregateId),chosen=get('events',c.chosenEventId);
  const ci=causalIndex(d.events),currentHeads=heads(d.events,t.id);
  if(!conflict.eventIds.every(id=>currentHeads.some(h=>h===id||ci.precedes(id,h))))reject();
  // Only original status changes or initial title status are eligible.
  if(chosen.kind!=='statusChanged'&&chosen.kind!=='titleAdded')reject();
  t.status=chosen.kind==='titleAdded'?'backlog':chosen.payload.status;touch(t);
  const event=emit('conflictResolved',t.id,conflict.id,null,{conflictId:conflict.id,chosenEventId:chosen.id},atNow);
  conflict.state='resolved';conflict.resolutionEventId=event.id;touch(conflict);entityId=conflict.id;break;
 }
 case 'resolveDuplicateWatch':{
  check(c,['type','conflictId','action'],['chosenEventId']);const conflict=get('historyConflicts',c.conflictId);
  if(conflict.kind!=='duplicateWatch'||conflict.state!=='open'||!['keepOne','keepAll'].includes(c.action)||!auditHistory(d).valid)reject();
  if(d.historyConflicts.some(x=>x.id!==conflict.id&&x.state==='open'&&x.aggregateId===conflict.aggregateId))reject();
  const ci=causalIndex(d.events),expected=detectDuplicateWatches(d,ci).find(x=>x.id===conflict.id);
  if(!expected||!equal(expected.eventIds,conflict.eventIds))reject();
  const chosen=c.action==='keepOne'?c.chosenEventId:null;
  if(c.action==='keepOne'&&!conflict.eventIds.includes(chosen)||c.action==='keepAll'&&Object.hasOwn(c,'chosenEventId'))reject();
  for(const id of conflict.eventIds){
   if(c.action!=='keepOne'||id===chosen)continue;
   const source=get('events',id),r=get('watchRecords',source.entityId);
   if(r.voided)reject();
   const latest=ci.maxima(d.events.filter(e=>e.entityId===r.id&&['watchRecorded','watchCorrected','watchVoided'].includes(e.kind)));
   if(latest.length!==1||latest[0].kind==='watchVoided')reject();
   r.voided=true;touch(r);emit('watchVoided',r.titleId,r.id,r.cycleId,{targetEventId:latest[0].id},atNow);
  }
  const e=emit('conflictResolved',conflict.aggregateId,conflict.id,null,{conflictId:conflict.id,chosenEventId:chosen,duplicateAction:c.action},atNow);
  conflict.state='resolved';conflict.resolutionEventId=e.id;touch(conflict);entityId=conflict.id;break;
 }
 case 'addService':{
  check(c,['type','name','region','subscription']);const r=add('streamingServices',{name:c.name,region:c.region,subscription:c.subscription,serviceVersion:1,archived:false});entityId=r.id;
  emit('serviceCreated',r.id,r.id,null,{region:r.region,subscription:r.subscription},atNow);break;
 }
 case 'setServiceState':{
  check(c,['type','serviceId'],['subscription','archived']);const r=get('streamingServices',c.serviceId);entityId=r.id;
  if(Object.hasOwn(c,'subscription')&&typeof c.subscription!=='boolean'||Object.hasOwn(c,'archived')&&typeof c.archived!=='boolean')reject();
  const next={subscription:c.subscription??r.subscription,archived:c.archived??(r.archived===true)};
  if(next.subscription===r.subscription&&next.archived===(r.archived===true)){changed=false;break;}
  if(r.serviceVersion!==1){
   r.serviceVersion=1;r.archived=false;
   emit('serviceObserved',r.id,r.id,null,{region:r.region,subscription:r.subscription},atNow);
  }
  Object.assign(r,next);touch(r);emit('serviceStateChanged',r.id,r.id,null,next,atNow);break;
 }
 case 'addCollection':{
  check(c,['type','name']);const r=add('collections',{name:c.name});entityId=r.id;
  emit('collectionCreated',r.id,r.id,null,{},atNow);break;
 }
 case 'renameCollection':{
  check(c,['type','collectionId','name']);const r=get('collections',c.collectionId);entityId=r.id;
  if(r.archived===true)reject();
  if(r.name===c.name){changed=false;break;}
  r.name=c.name;touch(r);emit('collectionRenamed',r.id,r.id,null,{},atNow);break;
 }
 case 'archiveCollection':case 'restoreCollection':{
  check(c,['type','collectionId']);const r=get('collections',c.collectionId);entityId=r.id;
  const archived=c.type==='archiveCollection';
  if((r.archived===true)===archived){changed=false;break;}
  r.archived=archived;touch(r);emit('collectionArchiveChanged',r.id,r.id,null,{archived},atNow);break;
 }
 case 'addCollectionMember':{
  check(c,['type','collectionId','titleId']);title(c.titleId);if(get('collections',c.collectionId).archived===true)reject();
  const old=d.collectionMembers.find(x=>x.collectionId===c.collectionId&&x.titleId===c.titleId);
  if(old){entityId=old.id;if(old.active!==false){changed=false;break;}old.active=true;touch(old);}
  else entityId=add('collectionMembers',{collectionId:c.collectionId,titleId:c.titleId,active:true}).id;
  emit('collectionMembershipChanged',c.titleId,entityId,null,{active:true},atNow);break;
 }
 case 'removeCollectionMember':{
  check(c,['type','collectionId','titleId']);title(c.titleId);if(get('collections',c.collectionId).archived===true)reject();
  const old=d.collectionMembers.find(x=>x.collectionId===c.collectionId&&x.titleId===c.titleId);if(!old)reject();
  entityId=old.id;if(old.active===false){changed=false;break;}old.active=false;touch(old);
  emit('collectionMembershipChanged',c.titleId,entityId,null,{active:false},atNow);break;
 }
 default:reject();
 }
 if(!validatePayload(d))reject();
 const newEventIds=d.events.slice(snapshot.events?.length??0).map(e=>e.id);
 return {data:d,entityId,changed,eventIds:newEventIds};
}
// Core's ctx.update serializes commands and confirms only after persist.
// Do not retry a command after an uncertain write: retry the exact Core snapshot.
export async function executeCommand(ctx,command){
 if(!ctx||typeof ctx.update!=='function'||typeof ctx.getStorageStatus!=='function')reject();
 const input=structuredClone(command);let result;
 await ctx.update(draft=>{
  const status=ctx.getStorageStatus();
  if(status.pending)throw new Error('Los eerst de openstaande opslagfout op.');
  result=applyCommand(draft,input);
  return result.data;
 });
 if(!result)reject();
 return {entityId:result.entityId,changed:result.changed,eventIds:[...result.eventIds]};
}
