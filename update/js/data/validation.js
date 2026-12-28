import {APP_ID,SCHEMA,COLLECTIONS,TITLE_STATUSES,TITLE_DETAIL_FIELDS,TITLE_METADATA_FIELDS,COLLECTION_EVENT_KINDS,SERVICE_EVENT_KINDS,EVENT_KINDS,isUuid,isTimestamp,isInstant,isDay} from './schema.js';
const plain=x=>x!==null&&typeof x==='object'&&Object.getPrototypeOf(x)===Object.prototype;
const exact=(x,keys)=>plain(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const text=(x,max=500)=>typeof x==='string'&&x.trim().length>0&&x.length<=max;
const note=x=>typeof x==='string'&&x.length<=10000;
const int=(x,min=0,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(x)&&x>=min&&x<=max;
const nullable=(x,fn)=>x===null||fn(x);
const one=(x,values)=>values.includes(x);
const dense=x=>{if(!Array.isArray(x))return false;const keys=Object.keys(x);return keys.length===x.length&&keys.every((k,i)=>k===String(i));};
const unique=(x,fn)=>dense(x)&&x.every(fn)&&new Set(x).size===x.length;
const score=x=>nullable(x,v=>typeof v==='number'&&v>=0&&v<=10&&Number.isInteger(v*2));
const runtime=x=>nullable(x,v=>int(v,1,100000));
const zone=x=>typeof x==='string'&&/^(UTC|[A-Za-z_+-]+(?:\/[A-Za-z0-9_+-]+)+)$/.test(x)&&x.length<=100;
function dateFields(x,validatedInstant){
 const {datePrecision,effectiveAt,timeZone}=x;
 if(datePrecision==='unknown')return effectiveAt===null&&timeZone===null;
 if(datePrecision==='instant')return timeZone===null&&((validatedInstant!==undefined&&effectiveAt===validatedInstant)||isInstant(effectiveAt));
 return datePrecision==='day'&&isDay(effectiveAt)&&zone(timeZone);
}
const base=['id','createdAt','updatedAt'];
const recordKeys=fields=>[...base,...fields];
const eventKeys=recordKeys(['eventVersion','kind','aggregateId','entityId','watchCycleId','parentEventIds','recordedAt','effectiveAt','datePrecision','timeZone','source','payload']);
const watchRecordKeys=recordKeys(['titleId','cycleId','episodeId','effectiveAt','datePrecision','timeZone','durationMinutes','durationSource','serviceId','voided']);
function record(x,fields){return recordWithKeys(x,recordKeys(fields));}
function recordWithKeys(x,keys){return exact(x,keys)&&isUuid(x.id)&&isTimestamp(x.createdAt)&&isTimestamp(x.updatedAt)&&x.updatedAt>=x.createdAt;}
function eventDates(x){
 const recordedAt=x.recordedAt;
 return isInstant(recordedAt)&&Date.parse(recordedAt)===x.createdAt&&dateFields(x,recordedAt);
}
const immutable=x=>x.createdAt===x.updatedAt;
const distinctKeys=(xs,key)=>new Set(xs.map(key)).size===xs.length;
// Physical deletion/compaction is intentionally gated until WP2.6. No
// arbitrary Core ledger keys can remove events or domain records in this bundle.
function system(x){
 if(!exact(x,['version','devices','deletions'])||x.version!==1||!plain(x.devices)||!plain(x.deletions)||Object.keys(x.deletions).length!==0)return false;
 return Object.entries(x.devices).every(([id,d])=>isUuid(id)&&
 (exact(d,['createdAt','lastSeenAt','acknowledged'])||exact(d,['createdAt','lastSeenAt','acknowledged','deactivatedAt']))&&
 isTimestamp(d.createdAt)&&isTimestamp(d.lastSeenAt)&&exact(d.acknowledged,[])&&(!Object.hasOwn(d,'deactivatedAt')||isTimestamp(d.deactivatedAt)));
}
const root=(x,keys)=>plain(x)&&x.appId===APP_ID&&x.schema===SCHEMA&&exact(x,Object.hasOwn(x,'__pwaSync')?[...keys,'__pwaSync']:keys)&&(!Object.hasOwn(x,'__pwaSync')||system(x.__pwaSync));
export const isFoundation=x=>root(x,['appId','schema','stage'])&&x.stage==='foundation';
const externalIds=x=>dense(x)&&x.every(e=>exact(e,['provider','value'])&&typeof e.provider==='string'&&/^[a-z][a-z0-9-]{0,31}$/.test(e.provider)&&text(e.value,128))&&distinctKeys(x,e=>e.provider);
const metadataList=x=>unique(x,v=>text(v))&&x.length>0&&x.length<=100;
const metadataSpecs={ageRating:text,alternativeTitles:metadataList,cast:metadataList,country:text,description:x=>text(x,10000),director:text,genres:metadataList,language:text,originalTitle:text,releaseDay:x=>isDay(x)&&Number(x.slice(0,4))>0,releaseYear:x=>int(x,1,9999),runtimeMinutes:x=>int(x,1,100000)};
const present=(x,fields)=>fields.filter(k=>Object.hasOwn(x,k));
const manualMetadata=x=>present(x,TITLE_METADATA_FIELDS).every(k=>metadataSpecs[k](x[k]))&&(!Object.hasOwn(x,'releaseDay')||!Object.hasOwn(x,'releaseYear')||Number(x.releaseDay.slice(0,4))===x.releaseYear);
const specs={
 mediaTitles:x=>record(x,['type','title','status','favorite','priority','notes','externalIds','removedAt',...present(x,TITLE_METADATA_FIELDS)])&&manualMetadata(x)&&one(x.type,['movie','series'])&&text(x.title)&&one(x.status,TITLE_STATUSES)&&typeof x.favorite==='boolean'&&int(x.priority,0,5)&&note(x.notes)&&externalIds(x.externalIds)&&nullable(x.removedAt,isTimestamp),
 seasons:x=>record(x,['titleId','number','label','special',...present(x,['catalogVersion','archived'])])&&(!Object.hasOwn(x,'catalogVersion')||x.catalogVersion===1)&&(!Object.hasOwn(x,'archived')||x.catalogVersion===1&&typeof x.archived==='boolean')&&isUuid(x.titleId)&&int(x.number,0,100000)&&nullable(x.label,text)&&typeof x.special==='boolean',
 episodes:x=>record(x,['seasonId','number','label','releaseDay','runtimeMinutes',...present(x,['catalogVersion','archived'])])&&(!Object.hasOwn(x,'catalogVersion')||x.catalogVersion===1)&&(!Object.hasOwn(x,'archived')||x.catalogVersion===1&&typeof x.archived==='boolean')&&isUuid(x.seasonId)&&int(x.number,1,100000)&&nullable(x.label,text)&&nullable(x.releaseDay,isDay)&&runtime(x.runtimeMinutes),
 watchCycles:x=>record(x,['titleId','number','status','startedAt','completedAt'])&&isUuid(x.titleId)&&int(x.number,1)&&one(x.status,['active','completed','abandoned'])&&nullable(x.startedAt,isInstant)&&nullable(x.completedAt,isInstant)&&(x.status==='completed'||x.completedAt===null),
 watchRecords:x=>recordWithKeys(x,watchRecordKeys)&&isUuid(x.titleId)&&isUuid(x.cycleId)&&nullable(x.episodeId,isUuid)&&dateFields(x)&&runtime(x.durationMinutes)&&one(x.durationSource,['actual','estimate','unknown'])&&((x.durationSource==='unknown')===(x.durationMinutes===null))&&nullable(x.serviceId,isUuid)&&typeof x.voided==='boolean',
 ratings:x=>record(x,['titleId','cycleId','score'])&&isUuid(x.titleId)&&nullable(x.cycleId,isUuid)&&score(x.score),
 collections:x=>record(x,['name',...present(x,['archived'])])&&text(x.name)&&(!Object.hasOwn(x,'archived')||typeof x.archived==='boolean'),
 collectionMembers:x=>record(x,['collectionId','titleId',...present(x,['active'])])&&isUuid(x.collectionId)&&isUuid(x.titleId)&&(!Object.hasOwn(x,'active')||typeof x.active==='boolean'),
 streamingServices:x=>record(x,['name','region','subscription',...present(x,['serviceVersion','archived'])])&&text(x.name)&&typeof x.region==='string'&&/^[A-Z]{2}$/.test(x.region)&&typeof x.subscription==='boolean'&&(Object.hasOwn(x,'serviceVersion')?x.serviceVersion===1&&typeof x.archived==='boolean':!Object.hasOwn(x,'archived')),
 events:x=>recordWithKeys(x,eventKeys)&&immutable(x)&&x.eventVersion===1&&one(x.kind,EVENT_KINDS)&&nullable(x.aggregateId,isUuid)&&nullable(x.entityId,isUuid)&&nullable(x.watchCycleId,isUuid)&&unique(x.parentEventIds,isUuid)&&!x.parentEventIds.includes(x.id)&&eventDates(x)&&one(x.source,['manual','import','system'])&&eventPayload(x.kind,x.payload),
 historyCheckpoints:x=>record(x,['recordedAt','coverage','reason'])&&immutable(x)&&isInstant(x.recordedAt)&&Date.parse(x.recordedAt)===x.createdAt&&one(x.coverage,['known','unknown'])&&one(x.reason,['initial','import','restore','gap']),
 historyConflicts:x=>record(x,['kind','aggregateId','eventIds','state','resolutionEventId'])&&one(x.kind,['status','activeCycle','duplicateWatch','missingParent','projection'])&&nullable(x.aggregateId,isUuid)&&unique(x.eventIds,isUuid)&&x.eventIds.length>0&&one(x.state,['open','resolved'])&&nullable(x.resolutionEventId,isUuid)&&((x.state==='resolved')===(x.resolutionEventId!==null))
};
// Structural payload rules only; causal transitions and replay are WP2.3–2.5.
// No arbitrary provider cache, tokens or free-text event payloads.
function eventPayload(kind,p){
 switch(kind){
 case 'titleAdded':case 'titleRemoved':case 'titleRestored':case 'watchCycleStarted':case 'watchCycleCompleted':return exact(p,[]);
 case 'seriesLifecycleChanged':return exact(p,['state'])&&one(p.state,['unknown','ongoing','ended']);
 case 'seriesCatalogConfirmed':return exact(p,['day','timeZone','episodeIds','catalogEventIds'])&&isDay(p.day)&&zone(p.timeZone)&&unique(p.episodeIds,isUuid)&&unique(p.catalogEventIds,isUuid);
 case 'seriesCycleCompleted':return exact(p,['day','timeZone','catalogEventId','lifecycleEventId','episodeIds'])&&isDay(p.day)&&zone(p.timeZone)&&isUuid(p.catalogEventId)&&isUuid(p.lifecycleEventId)&&unique(p.episodeIds,isUuid)&&p.episodeIds.length>0;
 case 'watchCycleReopened':return exact(p,['completionEventId'])&&isUuid(p.completionEventId);
 case 'titleDetailsChanged':return exact(p,['fields'])&&unique(p.fields,k=>one(k,TITLE_DETAIL_FIELDS))&&p.fields.length>0&&p.fields.every((k,i)=>i===0||p.fields[i-1]<k);
 case 'collectionCreated':case 'collectionRenamed':return exact(p,[]);
 case 'serviceCreated':case 'serviceObserved':return exact(p,['region','subscription'])&&typeof p.region==='string'&&/^[A-Z]{2}$/.test(p.region)&&typeof p.subscription==='boolean';
 case 'serviceStateChanged':return exact(p,['subscription','archived'])&&typeof p.subscription==='boolean'&&typeof p.archived==='boolean';
 case 'collectionArchiveChanged':return exact(p,['archived'])&&typeof p.archived==='boolean';
 case 'collectionMembershipChanged':return exact(p,['active'])&&typeof p.active==='boolean';
 case 'statusChanged':return exact(p,['status'])&&one(p.status,TITLE_STATUSES);
 case 'priorityChanged':return exact(p,['priority'])&&int(p.priority,0,5);
 case 'ratingChanged':return exact(p,['score'])&&score(p.score);
 case 'watchRecorded':case 'watchCorrected':return exact(p,['durationMinutes','durationSource','serviceId','episodeId'])&&runtime(p.durationMinutes)&&one(p.durationSource,['actual','estimate','unknown'])&&((p.durationSource==='unknown')===(p.durationMinutes===null))&&nullable(p.serviceId,isUuid)&&nullable(p.episodeId,isUuid);
 case 'watchVoided':return exact(p,['targetEventId'])&&isUuid(p.targetEventId);
 case 'seasonAdded':case 'seasonObserved':return exact(p,['number','special'])&&int(p.number,0,100000)&&typeof p.special==='boolean';
 case 'seasonCorrected':return exact(p,['number','special','archived','labelChanged'])&&int(p.number,0,100000)&&typeof p.special==='boolean'&&typeof p.archived==='boolean'&&typeof p.labelChanged==='boolean';
 case 'episodeAdded':case 'episodeObserved':return exact(p,['seasonId','number','releaseDay','runtimeMinutes'])&&isUuid(p.seasonId)&&int(p.number,1,100000)&&nullable(p.releaseDay,isDay)&&runtime(p.runtimeMinutes);
 case 'episodeCorrected':return exact(p,['seasonId','number','releaseDay','runtimeMinutes','archived','labelChanged'])&&isUuid(p.seasonId)&&int(p.number,1,100000)&&nullable(p.releaseDay,isDay)&&runtime(p.runtimeMinutes)&&typeof p.archived==='boolean'&&typeof p.labelChanged==='boolean';
 case 'availabilitySetChanged':return exact(p,['knownAiredRegularEpisodes','complete'])&&nullable(p.knownAiredRegularEpisodes,v=>int(v))&&typeof p.complete==='boolean'&&(!p.complete||p.knownAiredRegularEpisodes!==null);
 case 'dataImported':case 'historyCheckpointCreated':{
  const rebase=p?.reason==='restore'&&p?.coverage==='known';
  return exact(p,rebase?['checkpointId','coverage','reason','frontierIds']:['checkpointId','coverage','reason'])&&isUuid(p.checkpointId)&&one(p.coverage,['known','unknown'])&&one(p.reason,['initial','import','restore','gap'])&&(!rebase||(kind==='historyCheckpointCreated'&&unique(p.frontierIds,isUuid)));
 }
 case 'conflictResolved':return (exact(p,['conflictId','chosenEventId'])&&isUuid(p.conflictId)&&isUuid(p.chosenEventId))||(exact(p,['conflictId','chosenEventId','duplicateAction'])&&isUuid(p.conflictId)&&((p.duplicateAction==='keepAll'&&p.chosenEventId===null)||(p.duplicateAction==='keepOne'&&isUuid(p.chosenEventId))));
 default:return false;
 }
}
export function validateDomain(data){
 if(!root(data,['appId','schema','stage',...COLLECTIONS])||data.stage!=='domain')return false;
 const index={};const all=new Set();
 for(const key of COLLECTIONS){
  const list=data[key];if(!dense(list))return false;
  const map=new Map();for(const r of list){if(!specs[key](r)||all.has(r.id))return false;all.add(r.id);map.set(r.id,r);}
  index[key]=map;
 }
 const I=index, title=id=>I.mediaTitles.get(id), cycle=id=>I.watchCycles.get(id), episodeTitle=id=>I.seasons.get(I.episodes.get(id)?.seasonId)?.titleId;
 const sameCycle=(id,t)=>cycle(id)?.titleId===t;
 const has=(map,id)=>map.has(id);
 if(!distinctKeys(data.seasons,r=>r.titleId+':'+r.number)||!distinctKeys(data.episodes,r=>r.seasonId+':'+r.number)||!distinctKeys(data.watchCycles,r=>r.titleId+':'+r.number)||!distinctKeys(data.ratings,r=>r.titleId+':'+r.cycleId)||!distinctKeys(data.collectionMembers,r=>r.collectionId+':'+r.titleId))return false;
 const external=new Set();for(const t of data.mediaTitles)for(const e of t.externalIds){const k=JSON.stringify([t.type,e.provider,e.value]);if(external.has(k))return false;external.add(k);}
 for(const s of data.seasons)if(title(s.titleId)?.type!=='series')return false;
 for(const e of data.episodes)if(!has(I.seasons,e.seasonId))return false;
 const active=new Set();for(const c of data.watchCycles){if(!title(c.titleId))return false;if(c.status==='active'){if(active.has(c.titleId))return false;active.add(c.titleId);}}
 for(const r of data.watchRecords){const t=title(r.titleId);if(!t||!sameCycle(r.cycleId,r.titleId)||(t.type==='movie'?r.episodeId!==null:r.episodeId===null||episodeTitle(r.episodeId)!==r.titleId)||(r.serviceId!==null&&!has(I.streamingServices,r.serviceId)))return false;}
 for(const r of data.ratings)if(!title(r.titleId)||(r.cycleId!==null&&!sameCycle(r.cycleId,r.titleId)))return false;
 for(const r of data.collectionMembers)if(!title(r.titleId)||!has(I.collections,r.collectionId))return false;
 for(const e of data.events){
  const global=one(e.kind,['dataImported','historyCheckpointCreated']);
  const collectionEvent=COLLECTION_EVENT_KINDS.includes(e.kind),serviceEvent=SERVICE_EVENT_KINDS.includes(e.kind);
  if(global?(e.aggregateId!==null||e.entityId!==null||e.watchCycleId!==null):collectionEvent?(!has(I.collections,e.aggregateId)||e.entityId!==e.aggregateId||e.watchCycleId!==null):serviceEvent?(!has(I.streamingServices,e.aggregateId)||I.streamingServices.get(e.aggregateId).serviceVersion!==1||e.entityId!==e.aggregateId||e.watchCycleId!==null||e.datePrecision!=='instant'||e.effectiveAt!==e.recordedAt):!title(e.aggregateId))return false;
  if(e.watchCycleId!==null&&!sameCycle(e.watchCycleId,e.aggregateId))return false;
  const k=e.kind,p=e.payload;
  if(one(k,['titleAdded','titleDetailsChanged','titleRemoved','titleRestored','statusChanged','priorityChanged','availabilitySetChanged'])&&e.entityId!==e.aggregateId)return false;
  if(one(k,['watchCycleStarted','watchCycleCompleted','seriesCycleCompleted','watchCycleReopened'])&&(e.entityId!==e.watchCycleId||e.watchCycleId===null))return false;
  if(one(k,['seriesLifecycleChanged','seriesCatalogConfirmed','seriesCycleCompleted','watchCycleReopened'])&&title(e.aggregateId)?.type!=='series')return false;
  if(one(k,['seriesLifecycleChanged','seriesCatalogConfirmed'])&&(e.entityId!==e.aggregateId||e.watchCycleId!==null))return false;
  if(k==='seriesCatalogConfirmed'&&(!p.episodeIds.every(id=>episodeTitle(id)===e.aggregateId)||!p.catalogEventIds.every(id=>I.events.get(id)?.aggregateId===e.aggregateId)))return false;
  if(k==='seriesCycleCompleted'&&(!p.episodeIds.every(id=>episodeTitle(id)===e.aggregateId)||I.events.get(p.catalogEventId)?.kind!=='seriesCatalogConfirmed'||I.events.get(p.lifecycleEventId)?.kind!=='seriesLifecycleChanged'||e.datePrecision!=='instant'||e.effectiveAt!==e.recordedAt))return false;
  if(k==='watchCycleReopened'&&(!one(I.events.get(p.completionEventId)?.kind,['watchCycleCompleted','seriesCycleCompleted'])||I.events.get(p.completionEventId)?.watchCycleId!==e.watchCycleId))return false;
  if(one(k,['watchRecorded','watchCorrected','watchVoided'])){const r=I.watchRecords.get(e.entityId);if(!r||r.titleId!==e.aggregateId||r.cycleId!==e.watchCycleId)return false;if(k!=='watchVoided'&&(p.episodeId!==r.episodeId||(p.serviceId!==null&&!has(I.streamingServices,p.serviceId))))return false;if(k==='watchVoided'&&I.events.get(p.targetEventId)?.entityId!==r.id)return false;}
  if(one(k,['seasonAdded','seasonObserved','seasonCorrected'])){const r=I.seasons.get(e.entityId);if(!r||r.titleId!==e.aggregateId||e.watchCycleId!==null||r.catalogVersion!==1)return false;}
  if(one(k,['episodeAdded','episodeObserved','episodeCorrected'])){const r=I.episodes.get(e.entityId);if(!r||episodeTitle(r.id)!==e.aggregateId||e.watchCycleId!==null||r.catalogVersion!==1||r.seasonId!==p.seasonId)return false;}
  if(k==='collectionMembershipChanged'){const r=I.collectionMembers.get(e.entityId);if(!r||r.titleId!==e.aggregateId||e.watchCycleId!==null)return false;}
  if(k==='ratingChanged'){const r=I.ratings.get(e.entityId);if(!r||r.titleId!==e.aggregateId||r.cycleId!==e.watchCycleId)return false;}
  if(global&&!has(I.historyCheckpoints,p.checkpointId))return false;
  if(k==='conflictResolved'){const c=I.historyConflicts.get(p.conflictId),chosen=I.events.get(p.chosenEventId);if(e.entityId!==p.conflictId||c?.aggregateId!==e.aggregateId||c.state!=='resolved'||c.resolutionEventId!==e.id)return false;
   if(c.kind==='status'){if(Object.hasOwn(p,'duplicateAction')||!c.eventIds.includes(p.chosenEventId)||chosen?.aggregateId!==e.aggregateId||!one(chosen.kind,['titleAdded','statusChanged']))return false;}
   else if(c.kind==='duplicateWatch'){if(!Object.hasOwn(p,'duplicateAction')||(p.duplicateAction==='keepOne'&&(!c.eventIds.includes(p.chosenEventId)||chosen?.kind!=='watchRecorded'||chosen.aggregateId!==e.aggregateId)))return false;}
   else return false;
  }
  if(global&&Object.hasOwn(p,'frontierIds')&&(!p.frontierIds.every(id=>has(I.events,id))||p.frontierIds.includes(e.id)))return false;
  for(const parent of e.parentEventIds)if(!has(I.events,parent))return false;
 }
 // Walk existing parent edges with an explicit stack. Only an edge to
 // a currently active ancestor is a cycle, regardless of record order.
 const complete=new Set(),visiting=new Set(),stack=[];
 for(const event of data.events){
  if(complete.has(event.id))continue;
  stack.push({event,nextParent:0});
  visiting.add(event.id);
  while(stack.length){
   const frame=stack[stack.length-1],{id,parentEventIds}=frame.event;
   if(frame.nextParent===parentEventIds.length){
    visiting.delete(id);
    complete.add(id);
    stack.pop();
    continue;
   }
   const parent=parentEventIds[frame.nextParent++];
   if(complete.has(parent))continue;
   if(visiting.has(parent))return false;
   visiting.add(parent);
   stack.push({event:I.events.get(parent),nextParent:0});
  }
 }
 for(const c of data.historyConflicts)if((c.aggregateId!==null&&!title(c.aggregateId))||!c.eventIds.every(id=>has(I.events,id))||(c.resolutionEventId!==null&&(I.events.get(c.resolutionEventId)?.kind!=='conflictResolved'||I.events.get(c.resolutionEventId)?.payload.conflictId!==c.id)))return false;
 return true;
}
export function validatePayload(data){try{return isFoundation(data)||validateDomain(data);}catch{return false;}}
