// Read-only historical projection. Structural validity is necessary, not sufficient.
import {validatePayload} from '../data/validation.js';
import {TITLE_STATUSES,TITLE_METADATA_FIELDS,COLLECTION_EVENT_KINDS,SERVICE_EVENT_KINDS,isInstant,isDay} from '../data/schema.js';
import {causalIndex,equal,compareId,conflictIdentity} from './causality.js';
import {auditCausalIndex} from './audit-causal-index.js';
import {detectDuplicateWatches} from './duplicate-watches.js';
import {cycleKinds,cycleProjection,catalogAt,catalogFacts,completionEvidence,dayInZone,catalogRecordProjection} from './series-evidence.js';
import {closure,frontier} from './coverage.js';
import {serviceEvents,serviceProjection} from './service-evidence.js';
const pick=(r,keys)=>Object.fromEntries(keys.map(k=>[k,r[k]]));
const watchKeys=['effectiveAt','datePrecision','timeZone','durationMinutes','durationSource','serviceId'];
const watchValue=e=>({...pick(e,['effectiveAt','datePrecision','timeZone']),...pick(e.payload,['durationMinutes','durationSource','serviceId'])});
const titleKinds=['titleAdded','titleDetailsChanged','titleRemoved','titleRestored','statusChanged','priorityChanged','conflictResolved'];
const watchKinds=['watchRecorded','watchCorrected','watchVoided'];
const group=(xs,key)=>{const m=new Map();for(const x of xs){const k=key(x);if(!m.has(k))m.set(k,[]);m.get(k).push(x);}return m;};
const statusValue=(e,ci)=>{if(e.kind==='conflictResolved')e=ci.index.get(e.payload.chosenEventId);return e?.kind==='titleAdded'?'backlog':e?.kind==='statusChanged'?e.payload.status:null;};
const removedValue=e=>e.kind==='titleRemoved'?e.createdAt:null;
const same=(values)=>values.length>0&&values.every(v=>equal(v,values[0]));
function titleProjection(events,ci,conflicts){
 // Fast path only for an explicitly verified, complete linear parent chain
 // in the supplied cut. No timestamp or UUID order is treated as causal.
 // Every other shape (including reordered, incomplete or branching input)
 // keeps the original DAG validation and causal-maxima rules.
 if(events[0]?.kind==='titleAdded'&&events[0].parentEventIds.length===0){
  let linear=true,status=events[0],priority=0,removedAt=null;
  for(let i=1;i<events.length;i++){
   const e=events[i];
   if(e.kind==='titleAdded'||e.parentEventIds.length!==1||e.parentEventIds[0]!==events[i-1].id){linear=false;break;}
   if(e.kind==='statusChanged'||e.kind==='conflictResolved'&&conflicts.get(e.payload.conflictId)?.kind==='status')status=e;
   if(e.kind==='priorityChanged')priority=e.payload.priority;
   if(e.kind==='titleRemoved'||e.kind==='titleRestored')removedAt=removedValue(e);
  }
  if(linear){
   const value=statusValue(status,ci);
   return {valid:TITLE_STATUSES.includes(value),status:value,statuses:[value],statusHeads:[status.id],priority,removedAt};
  }
 }
 const adds=events.filter(e=>e.kind==='titleAdded');
 if(adds.length!==1||events.some(e=>e.id!==adds[0].id&&!ci.precedes(adds[0].id,e.id)))return {valid:false};
 const statusEvents=events.filter(e=>['titleAdded','statusChanged'].includes(e.kind)||(e.kind==='conflictResolved'&&conflicts.get(e.payload.conflictId)?.kind==='status'));
 const statusHeads=ci.maxima(statusEvents),statuses=statusHeads.map(e=>statusValue(e,ci));
 const priority=ci.maxima(events.filter(e=>['titleAdded','priorityChanged'].includes(e.kind))).map(e=>e.kind==='titleAdded'?0:e.payload.priority);
 const removal=ci.maxima(events.filter(e=>['titleAdded','titleRemoved','titleRestored'].includes(e.kind))).map(removedValue);
 return {valid:statuses.every(s=>TITLE_STATUSES.includes(s))&&same(priority)&&same(removal),status:same(statuses)?statuses[0]:null,statuses,statusHeads:statusHeads.map(e=>e.id).sort(compareId),priority:priority[0],removedAt:removal[0]};
}
function watchProjection(events,ci){
 // Structural validation proved this graph acyclic. A sole recorded event
 // is therefore its own causal maximum.
 if(events.length===1&&events[0].kind==='watchRecorded'){
  return {...watchValue(events[0]),voided:false};
 }
 const roots=events.filter(e=>e.kind==='watchRecorded');
 if(roots.length!==1)return null;
 for(const e of events.filter(e=>e.kind!=='watchRecorded')){
  const parents=ci.maxima(events.filter(p=>ci.precedes(p.id,e.id)));
  if(parents.length!==1||parents[0].kind==='watchVoided'||!ci.precedes(roots[0].id,e.id))return null;
  if(e.kind==='watchVoided'&&e.payload.targetEventId!==parents[0].id)return null;
 }
 const latest=ci.maxima(events);if(latest.length!==1)return null;
 const e=latest[0],observation=e.kind==='watchVoided'?ci.index.get(e.payload.targetEventId):e;
 if(!observation||!['watchRecorded','watchCorrected'].includes(observation.kind))return null;
 return {...watchValue(observation),voided:e.kind==='watchVoided'};
}
export function auditHistory(data){
 if(!validatePayload(data)||data.stage!=='domain')return {valid:false,issues:[{code:'schema',id:null}]};
 const issues=[],bad=(code,id)=>issues.push({code,id}),byAggregate=group(data.events,e=>e.aggregateId),ci=auditCausalIndex(data.events,byAggregate),byEntity=group(data.events,e=>e.entityId),conflicts=new Map(data.historyConflicts.map(c=>[c.id,c]));
 const conflictsByAggregate=group(data.historyConflicts,c=>c.aggregateId),watchById=new Map(data.watchRecords.map(r=>[r.id,r]));
 // Indices belong only to this synchronous audit, after full structural validation.
 // Preserve original event order, all candidates and the causal checks below.
 const cycleEvidence=new Map(),checkpointEvidence=new Map();
 const cycleEventsFor=id=>{if(!cycleEvidence.has(id))cycleEvidence.set(id,(byEntity.get(id)??[]).filter(e=>cycleKinds.includes(e.kind)));return cycleEvidence.get(id);};
 for(const e of data.events){
  if(e.kind==='historyCheckpointCreated'||e.kind==='dataImported'){const id=e.payload.checkpointId;if(!checkpointEvidence.has(id))checkpointEvidence.set(id,[]);checkpointEvidence.get(id).push(e);}
  if(e.parentEventIds.some(id=>ci.index.get(id)?.aggregateId!==e.aggregateId))bad('crossAggregateParent',e.id);
  if(e.kind==='seriesCatalogConfirmed'){
   const cat=catalogAt(data.events,e.aggregateId,ci,e.id);
   if(!cat||!equal(cat.frontier,e.payload.catalogEventIds)||e.payload.day!==dayInZone(e.createdAt,e.payload.timeZone))bad('catalogConfirmationEvidence',e.id);
   else {const facts=catalogFacts(cat,e.payload.day);if(facts.unknown||!equal(facts.episodeIds,e.payload.episodeIds))bad('catalogConfirmationEvidence',e.id);}
  }
  if(e.kind==='seriesCycleCompleted'&&(e.payload.day!==dayInZone(e.createdAt,e.payload.timeZone)||!completionEvidence(data,e,ci)))bad('seriesCompletionEvidence',e.id);
  if(e.kind==='conflictResolved'){
   const c=conflicts.get(e.payload.conflictId);
   if(!c||!c.eventIds.every(id=>ci.precedes(id,e.id)))bad('resolutionCausality',e.id);
  }
 }
 for(const t of data.mediaTitles){
  const events=byAggregate.get(t.id)??[],p=titleProjection(events,ci,conflicts);
  const open=(conflictsByAggregate.get(t.id)??[]).filter(c=>c.kind==='status'&&c.state==='open');
  const changed=new Set(events.filter(e=>e.kind==='titleDetailsChanged').flatMap(e=>e.payload.fields));
  if((t.favorite&&!changed.has('favorite'))||(t.notes!==''&&!changed.has('notes'))||TITLE_METADATA_FIELDS.some(k=>Object.hasOwn(t,k)&&!changed.has(k)))bad('detailEvidence',t.id);
  const explicit=p.status===null&&open.some(c=>equal([...c.eventIds].sort(compareId),p.statusHeads))&&p.statuses?.includes(t.status);
  if(!p.valid||(!explicit&&p.status!==t.status)||p.priority!==t.priority||p.removedAt!==t.removedAt||(p.status!==null&&open.length))bad('titleProjection',t.id);
 }
 // Do not trust a missing or forged duplicate marker to authorize counting.
 for(const expected of detectDuplicateWatches(data,ci)){
  if(!equal(conflicts.get(expected.id),expected))bad('duplicateEvidence',expected.id);
 }
 for(const c of data.historyConflicts){
  if(c.kind==='status'){
   const es=c.eventIds.map(id=>ci.index.get(id));
   if(c.id!==conflictIdentity('status',c.aggregateId,c.eventIds)||es.length<2||es.some(e=>!e||e.aggregateId!==c.aggregateId||!['titleAdded','statusChanged'].includes(e.kind))||same(es.map(e=>statusValue(e,ci)))||es.some(e=>es.some(f=>e.id!==f.id&&ci.precedes(e.id,f.id))))bad('statusConflictEvidence',c.id);
  }
  if(c.kind==='duplicateWatch'){
   const es=c.eventIds.map(id=>ci.index.get(id)),rs=es.map(e=>watchById.get(e?.entityId));
   if(c.id!==conflictIdentity('duplicateWatch',c.aggregateId,c.eventIds)||es.length<2||es.some(e=>e?.kind!=='watchRecorded'||e.aggregateId!==c.aggregateId)||rs.some(r=>!r)||new Set(rs.map(r=>r?.id)).size!==es.length||es.some(e=>!es.some(f=>e.id!==f.id&&!ci.precedes(e.id,f.id)&&!ci.precedes(f.id,e.id))))bad('duplicateConflictEvidence',c.id);
   else if(c.state==='resolved'){
    const resolution=ci.index.get(c.resolutionEventId),p=resolution?.payload;
    const before=rs.map(r=>ci.maxima((byEntity.get(r.id)??[]).filter(e=>watchKinds.includes(e.kind)&&ci.precedes(e.id,resolution.id))));
    const observations=before.map(xs=>xs.length===1?(xs[0].kind==='watchVoided'?ci.index.get(xs[0].payload.targetEventId):xs[0]):null);
    const signatures=observations.map((e,i)=>e&&JSON.stringify([rs[i].cycleId,rs[i].episodeId,e.datePrecision,e.effectiveAt,e.timeZone]));
    if(signatures.some(x=>x===null)||!same(signatures))bad('duplicateResolutionGroup',c.id);
    if(p?.duplicateAction==='keepOne'){
     if(before.some((xs,i)=>xs.length!==1||(es[i].id===p.chosenEventId?xs[0].kind==='watchVoided':xs[0].kind!=='watchVoided')))bad('duplicateResolutionEvidence',c.id);
    }else if(p?.duplicateAction==='keepAll'){
     if(before.some(xs=>xs.length!==1||xs[0].kind==='watchVoided'))bad('duplicateResolutionEvidence',c.id);
    }else bad('duplicateResolutionEvidence',c.id);
   }
  }else if(c.kind!=='status'&&c.state==='resolved')bad('unsupportedResolution',c.id);
 }
 for(const r of data.seasons)if(!catalogRecordProjection('seasons',r,byEntity.get(r.id)??[],ci))bad('seasonProjection',r.id);
 for(const r of data.episodes){
  const events=byEntity.get(r.id)??[],origin=events.find(e=>e.kind==='episodeAdded'||e.kind==='episodeObserved');
  const season=(byEntity.get(r.seasonId)??[]).find(e=>e.kind==='seasonAdded');
  if(!catalogRecordProjection('episodes',r,events,ci))bad('episodeProjection',r.id);
  if(season&&origin&&!ci.precedes(season.id,origin.id))bad('episodeSeasonCausality',r.id);
 }
 for(const r of data.watchRecords){
  const events=(byEntity.get(r.id)??[]).filter(e=>watchKinds.includes(e.kind));
  const recorded=events.find(e=>e.kind==='watchRecorded'),cycleEvents=cycleEventsFor(r.cycleId);
  const started=cycleEvents.find(e=>e.kind==='watchCycleStarted');
  const episodeOrigin=(byEntity.get(r.episodeId)??[]).find(e=>e.kind==='episodeAdded');
  if(episodeOrigin&&(!recorded||!ci.precedes(episodeOrigin.id,recorded.id)))bad('watchEpisodeCausality',r.id);
  if(!recorded||!started||!ci.precedes(started.id,recorded.id))bad('watchCycleEvidence',r.id);
  else if(cycleEvents.length>1){
   // Once the sole start is a proven ancestor, it is the only possible
   // maximum. A lifecycle with any other evidence still needs DAG analysis.
   const before=ci.maxima(cycleEvents.filter(e=>ci.precedes(e.id,recorded.id)));
   if(before.length!==1||!['watchCycleStarted','watchCycleReopened'].includes(before[0].kind))bad('watchCycleEvidence',r.id);
  }
  const p=watchProjection(events,ci);
  if(!p||!equal(p,pick(r,[...watchKeys,'voided'])))bad('watchProjection',r.id);
 }
 for(const r of data.watchCycles){
  const p=cycleProjection(cycleEventsFor(r.id),ci);
  if(!p||!equal(p,pick(r,['status','startedAt','completedAt'])))bad('cycleProjection',r.id);
 }
 for(const r of data.collections){
  const events=(byAggregate.get(r.id)??[]).filter(e=>COLLECTION_EVENT_KINDS.includes(e.kind)),origins=events.filter(e=>e.kind==='collectionCreated');
  if(origins.length>1||origins.length===1&&(origins[0].parentEventIds.length!==0||events.some(e=>e.id!==origins[0].id&&!ci.precedes(origins[0].id,e.id))))bad('collectionOrigin',r.id);
  const archives=events.filter(e=>e.kind==='collectionArchiveChanged');
  for(const e of archives){
   const before=ci.maxima(archives.filter(p=>ci.precedes(p.id,e.id)));
   // No-op or a restore without earlier archiving is not a transition.
   if(before.length?before.some(p=>p.payload.archived===e.payload.archived):e.payload.archived!==true)bad('collectionArchiveTransition',e.id);
  }
  const heads=ci.maxima(archives);
  if(heads.length?(!Object.hasOwn(r,'archived')||heads.some(e=>e.payload.archived!==r.archived)):Object.hasOwn(r,'archived'))bad('collectionArchiveProjection',r.id);
 }
 for(const r of data.streamingServices)if(!serviceProjection(r,serviceEvents(byAggregate.get(r.id)??[],r.id),ci))bad('serviceProjection',r.id);
 for(const r of data.collectionMembers){
  const heads=ci.maxima((byEntity.get(r.id)??[]).filter(e=>e.kind==='collectionMembershipChanged'));
  if(heads.length?(!Object.hasOwn(r,'active')||heads.some(e=>e.payload.active!==r.active)):Object.hasOwn(r,'active'))bad('membershipProjection',r.id);
 }
 for(const r of data.ratings){
  const es=ci.maxima((byEntity.get(r.id)??[]).filter(e=>e.kind==='ratingChanged')),values=es.map(e=>e.payload.score);
  if(!same(values)||values[0]!==r.score)bad('ratingProjection',r.id);
 }
 for(const c of data.historyCheckpoints){
  const es=checkpointEvidence.get(c.id)??[];
  if(es.length!==1||es[0].recordedAt!==c.recordedAt||es[0].payload.coverage!==c.coverage||es[0].payload.reason!==c.reason)bad('checkpointEvidence',c.id);
  else if(c.reason==='restore'&&c.coverage==='known'){
   const e=es[0],ids=e.payload.frontierIds,covered=closure(data.events,ids);
   const cut=data.events.filter(x=>covered.has(x.id));
   if(e.source!=='manual'||covered.has(e.id)||cut.some(x=>x.createdAt>=e.createdAt)||!equal(frontier(cut),[...ids].sort(compareId))||e.parentEventIds.some(id=>!covered.has(id)))bad('checkpointFrontier',c.id);
  }
 }
 return {valid:issues.length===0,issues:issues.sort((a,b)=>compareId(a.code,b.code)||compareId(a.id??'',b.id??''))};
}
const unknown=(at,reason)=>({at,coverage:'unknown',reason,counts:null,total:null});
// A known initial checkpoint is only created on an empty domain. No inferred zero
// before it; a gap is never automatically closed by a later event.
function backlogAtAudited(data,at,ci,conflicts,types,members=null){
 const boundary=data.historyCheckpoints.filter(c=>c.recordedAt<=at);
 const rebases=boundary.filter(c=>c.reason==='restore'&&c.coverage==='known').sort((a,b)=>compareId(b.recordedAt,a.recordedAt)||compareId(a.id,b.id));
 const starts=boundary.filter(c=>c.reason==='initial'&&c.coverage==='known');
 const start=rebases[0]??(starts.length===1?starts[0]:null);
 if(!start)return unknown(at,'noBaseline');
 if(boundary.some(c=>c.id!==start.id&&c.recordedAt>=start.recordedAt))return unknown(at,'historyGap');
 if(start.reason==='initial'){
  if(boundary.some(c=>c.id!==start.id))return unknown(at,'historyGap');
  if(data.events.some(e=>e.kind==='titleAdded'&&e.recordedAt<start.recordedAt))return unknown(at,'baselineMismatch');
 }else{
  const evidence=data.events.find(e=>e.payload?.checkpointId===start.id);
  const covered=closure(data.events,evidence.payload.frontierIds);
  // A later merge can introduce an older observation absent from the frontier.
  // Never claim that it was included in this observed baseline.
  if(data.events.some(e=>!COLLECTION_EVENT_KINDS.includes(e.kind)&&!SERVICE_EVENT_KINDS.includes(e.kind)&&e.id!==evidence.id&&e.recordedAt<=start.recordedAt&&!covered.has(e.id)))return unknown(at,'checkpointIncomplete');
 }
 const included=data.events.filter(e=>e.aggregateId!==null&&!COLLECTION_EVENT_KINDS.includes(e.kind)&&!SERVICE_EVENT_KINDS.includes(e.kind)&&e.recordedAt<=at);
 const ids=new Set(included.map(e=>e.id));
 // Clock inversion: a recorded event cannot be placed before a causal predecessor.
 if(included.some(e=>e.parentEventIds.some(id=>!ids.has(id))))return unknown(at,'causalTimeAmbiguity');
 const groups=group(included,e=>e.aggregateId),counts=Object.fromEntries(TITLE_STATUSES.map(s=>[s,0]));
 const byType=Object.fromEntries(['movie','series'].map(type=>[type,Object.fromEntries(TITLE_STATUSES.map(s=>[s,0]))]));
 for(const [id,events] of groups){
  if(!events.some(e=>e.kind==='titleAdded'))return unknown(at,'missingTitleOrigin');
  const p=titleProjection(events,ci,conflicts);
  if(!p.valid||p.status===null)return unknown(at,'historicalConflict');
  if(p.removedAt===null){counts[p.status]++;byType[types.get(id)][p.status]++;if(p.status==='backlog')members?.add(id);}
 }
 return {at,coverage:'known',reason:null,counts,total:Object.values(counts).reduce((a,b)=>a+b,0),byType};
}
// Preserve the existing public projection shape. Batch cuts share one audit;
// the type breakdown is based on immutable title identity, never current status.
function breakdown(data,instants,valid){
 if(!Array.isArray(instants)||instants.some(at=>!isInstant(at)))throw Error('Ongeldig UTC-meetmoment.');
 if(!valid)return instants.map(at=>({...unknown(at,'projectionMismatch'),byType:null}));
 const ci=causalIndex(data.events),conflicts=new Map(data.historyConflicts.map(c=>[c.id,c])),types=new Map(data.mediaTitles.map(t=>[t.id,t.type]));
 return instants.map(at=>{const p=backlogAtAudited(data,at,ci,conflicts,types);return {...p,byType:p.byType??null};});
}
export function backlogBreakdownSeries(data,instants){return breakdown(data,instants,auditHistory(data).valid);}
export function backlogSeries(data,instants){return backlogBreakdownSeries(data,instants).map(({byType,...p})=>p);}
export function backlogAt(data,at){return backlogSeries(data,[at])[0];}
// Gross stock transitions, not differences between monthly closing balances.
// Replay only within a proven continuous interval. At equal recorded time,
// a causal chain can establish intermediate transitions; incomparable
// membership events cannot be ordered by UUID or by an arbitrary array order.
const stockKinds=['titleAdded','titleRemoved','titleRestored','statusChanged'];
const isStockEvent=(e,conflicts)=>stockKinds.includes(e.kind)||(e.kind==='conflictResolved'&&conflicts.get(e.payload.conflictId)?.kind==='status');
const stockState=(events,ci,conflicts)=>{
 if(!events.length)return false;
 const p=titleProjection(events,ci,conflicts);
 return p.valid&&p.status!==null?p.removedAt===null&&p.status==='backlog':null;
};
const flowUnknown=reason=>({coverage:'unknown',reason,byType:null});
const emptyFlow=()=>Object.fromEntries(['movie','series'].map(t=>[t,{inflow:0,outflow:0}]));
function replayStock(data,start,end,ci,conflicts,types,{initialMembers=null}={}){
 const before=new Set(),after=new Set();
 const opening=backlogAtAudited(data,start,ci,conflicts,types,before);
 const closing=backlogAtAudited(data,end,ci,conflicts,types,after);
 if(opening.coverage!=='known')return flowUnknown(opening.reason);
 if(closing.coverage!=='known')return flowUnknown(closing.reason);
 // A restore checkpoint can prove a new stock, but cannot prove intervening
 // transitions. Do not infer gross flow across any additional checkpoint.
 if(data.historyCheckpoints.some(c=>c.recordedAt>start&&c.recordedAt<=end))return flowUnknown('historyGap');
 const events=data.events.filter(e=>e.aggregateId!==null&&!COLLECTION_EVENT_KINDS.includes(e.kind)&&!SERVICE_EVENT_KINDS.includes(e.kind));
 // A child recorded before its parent makes every overlapping cut uncertain,
 // even if the opening and closing balances themselves happen to be known.
 if(events.some(e=>e.recordedAt<=end&&e.parentEventIds.some(id=>{const parent=ci.index.get(id);return parent.recordedAt>e.recordedAt&&parent.recordedAt>start;})))return flowUnknown('causalTimeAmbiguity');
 const flows=emptyFlow(),entries=new Map([...before].map(id=>[id,initialMembers?.get(id)??null]));
 const changed=group(events.filter(e=>e.recordedAt>start&&e.recordedAt<=end),e=>e.aggregateId);
 const all=group(events,e=>e.aggregateId);
 for(const [id,delta] of changed){
  let seen=(all.get(id)??[]).filter(e=>e.recordedAt<=start),active=before.has(id);
  const buckets=group(delta,e=>e.recordedAt);
  const step=(next,at)=>{
   if(next===null)return false;
   if(next!==active){const type=types.get(id);flows[type][next?'inflow':'outflow']++;if(next)entries.set(id,at);else entries.delete(id);active=next;}
   return true;
  };
  for(const [at,bucket] of [...buckets].sort((a,b)=>compareId(a[0],b[0]))){
   const relevant=bucket.filter(e=>isStockEvent(e,conflicts));
   if(relevant.length>1){
    // Require a total causal order for simultaneous membership changes.
    if(relevant.some((e,i)=>relevant.slice(i+1).some(f=>!ci.precedes(e.id,f.id)&&!ci.precedes(f.id,e.id))))return flowUnknown('simultaneousStockAmbiguity');
    relevant.sort((a,b)=>ci.precedes(a.id,b.id)?-1:ci.precedes(b.id,a.id)?1:0);
    for(const e of relevant){
     const prefix=bucket.filter(f=>f.id===e.id||ci.precedes(f.id,e.id));
     if(!step(stockState([...seen,...prefix],ci,conflicts),at))return flowUnknown('historicalConflict');
    }
   }
   seen.push(...bucket);
   if(!step(stockState(seen,ci,conflicts),at))return flowUnknown('historicalConflict');
  }
  if(active!==after.has(id))return flowUnknown('projectionMismatch');
 }
 for(const type of ['movie','series'])if(opening.byType[type].backlog+flows[type].inflow-flows[type].outflow!==closing.byType[type].backlog)return flowUnknown('projectionMismatch');
 return {coverage:'known',reason:null,byType:flows,entries};
}
function activity(data,periods,asOf,valid){
 if(!isInstant(asOf)||!Array.isArray(periods)||periods.some(p=>!isInstant(p.start)||!isInstant(p.end)||p.start>p.end||p.end>asOf))throw Error('Ongeldige stroomperiode.');
 const unavailable=reason=>({flows:periods.map(()=>flowUnknown(reason)),age:{coverage:'unknown',reason,rows:null}});
 if(!valid)return unavailable('projectionMismatch');
 const ci=causalIndex(data.events),conflicts=new Map(data.historyConflicts.map(c=>[c.id,c])),types=new Map(data.mediaTitles.map(t=>[t.id,t.type]));
 const flows=periods.map(({start,end})=>{const {entries,...flow}=replayStock(data,start,end,ci,conflicts,types);return flow;});
 const members=new Set(),stock=backlogAtAudited(data,asOf,ci,conflicts,types,members);
 if(stock.coverage!=='known')return {flows,age:{coverage:'unknown',reason:stock.reason,rows:null}};
 const starts=data.historyCheckpoints.filter(c=>c.coverage==='known'&&c.recordedAt<=asOf).sort((a,b)=>compareId(b.recordedAt,a.recordedAt)||compareId(a.id,b.id));
 const start=starts[0],initialMembers=new Map();
 // A known initial empty checkpoint may share the same millisecond with
 // first additions. Their entry time is then known without inventing time.
 if(start.reason==='initial')for(const e of data.events.filter(e=>e.kind==='titleAdded'&&e.recordedAt===start.recordedAt))initialMembers.set(e.aggregateId,e.recordedAt);
 const replay=replayStock(data,start.recordedAt,asOf,ci,conflicts,types,{initialMembers});
 const rows=[...members].sort(compareId).map(id=>({titleId:id,type:types.get(id),enteredAt:replay.entries?.get(id)??null}));
 return {flows,age:{coverage:rows.some(r=>r.enteredAt===null)?'partial':'known',reason:replay.reason,rows}};
}
export function backlogActivity(data,periods,asOf){return activity(data,periods,asOf,auditHistory(data).valid);}
// Calendar date of a precise instant in the chosen analysis zone. A day-only
// observation remains the recorded calendar day; do not shift by a guessed hour.
function formatter(zone){return new Intl.DateTimeFormat('en-CA',{timeZone:zone,calendar:'gregory',numberingSystem:'latn',year:'numeric',month:'2-digit',day:'2-digit'});}
function instantDay(value,fmt){const p=Object.fromEntries(fmt.formatToParts(new Date(value)).map(x=>[x.type,x.value]));return p.year.padStart(4,'0')+'-'+p.month+'-'+p.day;}
function observations(data,{from,to,zone='Europe/Amsterdam'},valid){
 if(!isDay(from)||!isDay(to)||from>to)throw Error('Ongeldige analyseperiode.');
 const fmt=formatter(zone);
 if(!valid)return {coverage:'unknown',reason:'projectionMismatch',totals:null,rows:null};
 const duplicateIds=new Set(),otherConflictTitles=new Set(),byId=new Map(data.events.map(e=>[e.id,e]));
 for(const c of data.historyConflicts.filter(c=>c.state==='open')){
  if(c.kind==='duplicateWatch'){for(const id of c.eventIds){const e=byId.get(id);if(e)duplicateIds.add(e.entityId);}}
  else if(c.aggregateId!==null&&c.kind!=='status')otherConflictTitles.add(c.aggregateId);
 }
 const rows=[],zones=new Map(),analysisZone=fmt.resolvedOptions().timeZone;
 const totals={watchCount:0,filmWatches:0,episodeWatches:0,actualMinutes:0,estimatedMinutes:0,unknownDurationCount:0,unknownDateCount:0,ambiguousDateCount:0,excludedConflictCount:0};
 for(const r of data.watchRecords){
  if(r.voided)continue;
  if(r.datePrecision==='unknown'){totals.unknownDateCount++;continue;}
  // Different recorded day zone: a cross-zone day conversion is not unique.
  if(r.datePrecision==='day'){if(!zones.has(r.timeZone)){try{zones.set(r.timeZone,formatter(r.timeZone).resolvedOptions().timeZone);}catch{zones.set(r.timeZone,null);}}if(zones.get(r.timeZone)!==analysisZone){totals.ambiguousDateCount++;continue;}}
  const day=r.datePrecision==='instant'?instantDay(r.effectiveAt,fmt):r.effectiveAt;
  if(day<from||day>to)continue;
  if(duplicateIds.has(r.id)||otherConflictTitles.has(r.titleId)){totals.excludedConflictCount++;continue;}
  rows.push({record:{...r},day});
  totals.watchCount++;if(r.episodeId===null)totals.filmWatches++;else totals.episodeWatches++;
  if(r.durationSource==='actual')totals.actualMinutes+=r.durationMinutes;
  else if(r.durationSource==='estimate')totals.estimatedMinutes+=r.durationMinutes;
  else totals.unknownDurationCount++;
 }
 // These are sums of observed, eligible records, never an assertion of complete
 // viewing coverage. Unknown dates may belong to any requested period.
 return {coverage:'observedOnly',reason:null,totals,rows};
}
export function viewingObservations(data,period){return observations(data,period,auditHistory(data).valid);}
// One synchronous, fully audited computation of the annual view. There is
// deliberately no public trusted/skip-audit flag, retained index or callback.
export function annualHistory(data,{period,priorPeriod,instants,periods,asOf}){
 const valid=auditHistory(data).valid;
 return {view:observations(data,period,valid),stock:breakdown(data,instants,valid),activity:activity(data,periods,asOf,valid),prior:priorPeriod?observations(data,priorPeriod,valid):null};
}
export function viewingSummary(data,period){const {rows,...summary}=viewingObservations(data,period);return summary;}
