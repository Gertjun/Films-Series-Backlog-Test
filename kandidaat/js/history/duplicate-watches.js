import {compareId,conflictIdentity} from './causality.js';
export function detectDuplicateWatches(data,ci){
 const groups=new Map(),out=[],origins=new Map();
 for(const e of data.events)if(e.kind==='watchRecorded'){if(!origins.has(e.entityId))origins.set(e.entityId,[]);origins.get(e.entityId).push(e);}
 for(const r of data.watchRecords.filter(r=>!r.voided)){
  const key=JSON.stringify([r.cycleId,r.episodeId,r.datePrecision,r.effectiveAt,r.timeZone]);
  if(!groups.has(key))groups.set(key,[]);groups.get(key).push(r);
 }
 for(const records of groups.values()){
  if(records.length<2)continue;
  const events=records.flatMap(r=>origins.get(r.id)??[]);
  const candidates=events.filter(e=>events.some(f=>e.id!==f.id&&!ci.precedes(e.id,f.id)&&!ci.precedes(f.id,e.id)));
  if(candidates.length<2)continue;
  const eventIds=candidates.map(e=>e.id).sort(compareId),aggregateId=records[0].titleId,id=conflictIdentity('duplicateWatch',aggregateId,eventIds),time=candidates.reduce((n,e)=>Math.max(n,e.createdAt),0);
  // A keep-all resolution covers precisely this candidate set, not any future
  // concurrent registration. The independent audit verifies the resolution.
  if(data.historyConflicts.some(c=>c.id===id&&c.state==='resolved'))continue;
  out.push({id,createdAt:time,updatedAt:time,kind:'duplicateWatch',aggregateId,eventIds,state:'open',resolutionEventId:null});
 }
 return out.sort((a,b)=>compareId(a.id,b.id));
}
