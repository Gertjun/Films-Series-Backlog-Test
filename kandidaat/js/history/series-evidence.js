import {causalIndex,compareId,equal} from './causality.js';
export const cycleKinds=['watchCycleStarted','watchCycleCompleted','seriesCycleCompleted','watchCycleReopened'];
export const catalogKinds=['seasonAdded','episodeAdded','seasonObserved','episodeObserved','seasonCorrected','episodeCorrected'];
export const catalogEventKinds=key=>key==='seasons'?['seasonAdded','seasonObserved','seasonCorrected']:['episodeAdded','episodeObserved','episodeCorrected'];
export function catalogRecordFacts(key,r){return key==='seasons'?{number:r.number,special:r.special}:{seasonId:r.seasonId,number:r.number,releaseDay:r.releaseDay,runtimeMinutes:r.runtimeMinutes};}
export function catalogRecordProjection(key,r,events,ci){
 const kinds=catalogEventKinds(key),xs=events.filter(e=>e.entityId===r.id&&kinds.includes(e.kind));
 if(r.catalogVersion!==1)return xs.length===0&&!Object.hasOwn(r,'archived');
 const origins=xs.filter(e=>kinds.slice(0,2).includes(e.kind)),heads=ci.maxima(xs);
 if(origins.length!==1||heads.length!==1||xs.some(e=>e.id!==origins[0].id&&!ci.precedes(origins[0].id,e.id)))return false;
 const h=heads[0],facts=catalogRecordFacts(key,r);
 if(!Object.entries(facts).every(([k,v])=>equal(v,h.payload[k])))return false;
 if(h.kind===kinds[2])return Object.hasOwn(r,'archived')&&r.archived===h.payload.archived;
 return !Object.hasOwn(r,'archived');
}
const finished=e=>['watchCycleCompleted','seriesCycleCompleted'].includes(e.kind);
const active=e=>['watchCycleStarted','watchCycleReopened'].includes(e.kind);
export function dayInZone(now,zone){
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(now)),get=k=>parts.find(p=>p.type===k).value;
 return get('year')+'-'+get('month')+'-'+get('day');
}
export function cycleProjection(events,ci){
 const roots=events.filter(e=>e.kind==='watchCycleStarted');
 if(roots.length!==1)return null;
 for(const e of events.filter(e=>e!==roots[0])){
  const before=ci.maxima(events.filter(p=>ci.precedes(p.id,e.id)));
  if(before.length!==1||!ci.precedes(roots[0].id,e.id))return null;
  if(finished(e)?!active(before[0]):e.kind!=='watchCycleReopened'||!finished(before[0])||e.payload.completionEventId!==before[0].id)return null;
 }
 const heads=ci.maxima(events);if(heads.length!==1)return null;
 return {status:active(heads[0])?'active':'completed',startedAt:roots[0].effectiveAt,completedAt:active(heads[0])?null:heads[0].effectiveAt};
}
export function catalogAt(events,titleId,ci,cut=null){
 const xs=events.filter(e=>e.aggregateId===titleId&&catalogKinds.includes(e.kind)&&(!cut||ci.precedes(e.id,cut)));
 const seasons=new Map(),episodes=new Map();
 for(const kind of ['season','episode']){
  const rows=new Map();for(const e of xs.filter(e=>e.kind.startsWith(kind))){if(!rows.has(e.entityId))rows.set(e.entityId,[]);rows.get(e.entityId).push(e);}
  for(const [id,records] of rows){
   const hs=ci.maxima(records);
   if(hs.length!==1)return null;
   (kind==='season'?seasons:episodes).set(id,hs[0].payload);
  }
 }
 const regular=[...episodes].filter(([id,e])=>seasons.has(e.seasonId)&&!seasons.get(e.seasonId).special&&!seasons.get(e.seasonId).archived&&!e.archived);
 if([...episodes.values()].some(e=>!seasons.has(e.seasonId)))return null;
 return {regular,frontier:ci.maxima(xs).map(e=>e.id).sort(compareId)};
}
export function catalogFacts(catalog,day){
 return {episodeIds:catalog.regular.filter(([,e])=>e.releaseDay!==null&&e.releaseDay<=day).map(([id])=>id).sort(compareId),unknown:catalog.regular.filter(([,e])=>e.releaseDay===null).length,future:catalog.regular.filter(([,e])=>e.releaseDay!==null&&e.releaseDay>day).length};
}
export function seriesEvidence(data,titleId,day,{cut=null,ci=causalIndex(data.events)}={}){
 const es=data.events.filter(e=>e.aggregateId===titleId&&(!cut||ci.precedes(e.id,cut)));
 const states=ci.maxima(es.filter(e=>e.kind==='seriesLifecycleChanged')),coverage=ci.maxima(es.filter(e=>e.kind==='seriesCatalogConfirmed'));
 const lifecycle=states.length===1?states[0].payload.state:'unknown',catalog=catalogAt(data.events,titleId,ci,cut);
 const observation=coverage.length===1?coverage[0]:null;
 const legacy=!cut&&(data.seasons.some(s=>s.titleId===titleId&&s.catalogVersion!==1)||data.episodes.some(e=>data.seasons.some(s=>s.id===e.seasonId&&s.titleId===titleId)&&e.catalogVersion!==1));
 const facts=catalog?catalogFacts(catalog,day):null;
 const complete=!!(observation&&catalog&&facts&&!legacy&&!facts.unknown&&equal(catalog.frontier,observation.payload.catalogEventIds)&&equal(facts.episodeIds,observation.payload.episodeIds)&&day>=observation.payload.day&&(day===observation.payload.day||lifecycle==='ended'&&states.length===1&&ci.precedes(states[0].id,observation.id)&&!facts.future));
 return {lifecycle,lifecycleEvent:states.length===1?states[0]:null,observation,complete,conflict:states.length>1||coverage.length>1,catalog,facts,legacy};
}
// A completion must be true at its causal cut, not against today's records.
export function completionEvidence(data,event,ci){
 const p=event.payload,ev=seriesEvidence(data,event.aggregateId,p.day,{cut:event.id,ci});
 if(!ev.complete||ev.conflict||ev.lifecycle!=='ended'||ev.facts.future||!ev.facts.episodeIds.length||ev.observation?.id!==p.catalogEventId||ev.lifecycleEvent?.id!==p.lifecycleEventId||!equal(ev.facts.episodeIds,p.episodeIds))return false;
 const watches=data.events.filter(e=>e.aggregateId===event.aggregateId&&e.watchCycleId===event.watchCycleId&&['watchRecorded','watchCorrected','watchVoided'].includes(e.kind)&&ci.precedes(e.id,event.id));
 const ids=new Set(watches.map(e=>e.entityId)),covered=new Set();
 for(const id of ids){
  const max=ci.maxima(watches.filter(e=>e.entityId===id));
  if(max.length!==1)return false;
  if(max[0].kind!=='watchVoided')covered.add(max[0].payload.episodeId);
 }
 // Any duplicate conflict that existed at the cut must already be resolved.
 for(const c of data.historyConflicts.filter(c=>c.aggregateId===event.aggregateId)){
  if(c.eventIds.every(id=>ci.precedes(id,event.id))&&!(c.resolutionEventId&&ci.precedes(c.resolutionEventId,event.id)))return false;
 }
 return p.episodeIds.every(id=>covered.has(id));
}
