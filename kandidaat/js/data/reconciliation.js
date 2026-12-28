import {COLLECTIONS,TITLE_DETAIL_FIELDS,emptyDomain} from './schema.js';
import {validatePayload} from './validation.js';
import {cycleKinds,cycleProjection,catalogEventKinds,catalogRecordFacts,catalogRecordProjection} from '../history/series-evidence.js';
import {serviceEvents,serviceProjection} from '../history/service-evidence.js';
import {detectDuplicateWatches} from '../history/duplicate-watches.js';
import {canonical,equal,compareId,causalIndex,conflictIdentity} from '../history/causality.js';
export class ReconciliationConflict extends Error {
 constructor(code){super('Synchronisatieconflict: '+code+'. Gegevens niet vervangen.');this.name='ReconciliationConflict';this.code=code;}
}
const fail=code=>{throw new ReconciliationConflict(code);};
const sorted=xs=>[...xs].sort((a,b)=>compareId(a.id,b.id));
function union(a,b){
 const map=new Map();
 for(const r of [...a,...b]){if(map.has(r.id)&&!equal(map.get(r.id),r))fail('immutableIdentity');map.set(r.id,r);}
 return sorted(map.values());
}
const getStatus=(e,index)=>e.kind==='titleAdded'?'backlog':e.kind==='statusChanged'?e.payload.status:e.kind==='conflictResolved'?getStatus(index.get(e.payload.chosenEventId),index):fail('statusEvidence');
function isStatus(e,conflicts){return e.kind==='titleAdded'||e.kind==='statusChanged'||(e.kind==='conflictResolved'&&conflicts.get(e.payload.conflictId)?.kind==='status');}
function eventValue(e,field,index){
 switch(field){
 case 'status':return getStatus(e,index);
 case 'priority':return e.kind==='titleAdded'?0:e.payload.priority;
 case 'removedAt':return e.kind==='titleRemoved'?e.createdAt:null;
 case 'cycle':return ['watchCycleStarted','watchCycleReopened'].includes(e.kind)?{status:'active',completedAt:null}:{status:'completed',completedAt:e.effectiveAt};
 case 'rating':return e.payload.score;
 case 'watch':return e.kind==='watchVoided'?{voided:true}: {effectiveAt:e.effectiveAt,datePrecision:e.datePrecision,timeZone:e.timeZone,durationMinutes:e.payload.durationMinutes,durationSource:e.payload.durationSource,serviceId:e.payload.serviceId,voided:false};
 default:fail('unknownField');
 }
}
const fields={status:['status'],priority:['priority'],removedAt:['removedAt'],cycle:['status','completedAt'],rating:['score'],watch:['effectiveAt','datePrecision','timeZone','durationMinutes','durationSource','serviceId','voided']};
const valueOf=(r,field)=>fields[field].length===1?r[fields[field][0]]:Object.fromEntries(fields[field].map(k=>[k,r[k]]));
function groupEvents(events,key){const map=new Map();for(const e of events){const id=e[key];if(!map.has(id))map.set(id,[]);map.get(id).push(e);}return map;}
function relevant(source,id,field,conflicts){
 const kinds={priority:['titleAdded','priorityChanged'],removedAt:['titleAdded','titleRemoved','titleRestored'],cycle:['watchCycleStarted','watchCycleCompleted','seriesCycleCompleted','watchCycleReopened'],rating:['ratingChanged'],watch:['watchRecorded','watchCorrected','watchVoided']};
 const events=(field==='status'?source.byAggregate:source.byEntity).get(id)??[];
 return events.filter(e=>field==='status'?e.aggregateId===id&&isStatus(e,conflicts):e.entityId===id&&kinds[field].includes(e.kind));
}
function statusConflict(out,aggregateId,events){
 const ids=events.map(e=>e.id).sort(compareId),id=conflictIdentity('status',aggregateId,ids),time=Math.max(...events.map(e=>e.createdAt));
 const next={id,createdAt:time,updatedAt:time,kind:'status',aggregateId,eventIds:ids,state:'open',resolutionEventId:null};
 const prev=out.historyConflicts.find(c=>c.id===id);
 if(prev){if(!equal(prev,next))fail('conflictIdentity');}else out.historyConflicts.push(next);
}
function mergeConflicts(a,b,events){
 const by=new Map(events.map(e=>[e.id,e])),map=new Map();
 for(const c of [...a,...b]){
  const p=map.get(c.id);
  if(!p||equal(p,c)){map.set(c.id,c);continue;}
  const stable=x=>({id:x.id,createdAt:x.createdAt,kind:x.kind,aggregateId:x.aggregateId,eventIds:x.eventIds});
  if(!equal(stable(p),stable(c))||p.state===c.state)fail('conflictIdentity');
  const resolved=p.state==='resolved'?p:c;
  if(by.get(resolved.resolutionEventId)?.payload.conflictId!==c.id)fail('resolutionEvidence');
  map.set(c.id,resolved);
 }
 return sorted(map.values());
}
// Current-value metadata has causal change markers, not historical text.
// Equal frontier with unequal values or incomparable edits fails closed.
function mergeDetail(field,a,b,ctx){
 if(equal(a[field],b[field]))return a[field];
 const events=source=>(source.byEntity.get(a.id)??[]).filter(e=>e.entityId===a.id&&(e.kind==='titleAdded'||e.kind==='titleDetailsChanged'&&e.payload.fields.includes(field)));
 const left=new Set(ctx.ca.maxima(events(ctx.aIndex)).map(e=>e.id)),right=new Set(ctx.cb.maxima(events(ctx.bIndex)).map(e=>e.id));
 const heads=ctx.cu.maxima(events(ctx.outIndex)).map(e=>e.id);
 if(!left.size||!right.size||!heads.length)fail('missingDetailEvidence');
 const l=heads.every(id=>left.has(id)),r=heads.every(id=>right.has(id));
 if(l===r)fail('concurrentDetail');
 return l?a[field]:b[field];
}
function mergeMembership(a,b,ctx){
 const stable=r=>({id:r.id,createdAt:r.createdAt,collectionId:r.collectionId,titleId:r.titleId});
 if(!equal(stable(a),stable(b)))fail('recordIdentity');
 const events=source=>(source.byEntity.get(a.id)??[]).filter(e=>e.entityId===a.id&&e.kind==='collectionMembershipChanged');
 for(const [record,source,ci] of [[a,ctx.a,ctx.ca],[b,ctx.b,ctx.cb]]){
  const heads=ci.maxima(events(source===ctx.a?ctx.aIndex:ctx.bIndex));
  if(!heads.length){if(Object.hasOwn(record,'active'))fail('missingMembershipEvidence');}
  else if(!Object.hasOwn(record,'active')||heads.some(e=>e.payload.active!==record.active))fail('membershipProjection');
 }
 const heads=ctx.cu.maxima(events(ctx.outIndex));
 if(!heads.length)fail('recordConflict');
 const active=heads[0].payload.active;
 if(heads.some(e=>e.payload.active!==active))fail('concurrentMembership');
 return {...stable(a),updatedAt:Math.max(a.updatedAt,b.updatedAt),active};
}
function mergeCollection(a,b,ctx){
 if(a.createdAt!==b.createdAt)fail('recordIdentity');
 const events=(source,kinds)=>(source.byAggregate.get(a.id)??[]).filter(e=>e.aggregateId===a.id&&kinds.includes(e.kind));
 const creation=es=>events(es,['collectionCreated']).map(e=>e.id);
 if(!equal(creation(ctx.aIndex),creation(ctx.bIndex)))fail('collectionOrigin');
 const names=['collectionCreated','collectionRenamed'];
 const left=ctx.ca.maxima(events(ctx.aIndex,names)),right=ctx.cb.maxima(events(ctx.bIndex,names));
 const all=ctx.cu.maxima(events(ctx.outIndex,names));
 let name=a.name;
 if(a.name!==b.name){
  const l=all.length>0&&all.every(e=>left.some(p=>p.id===e.id)),r=all.length>0&&all.every(e=>right.some(p=>p.id===e.id));
  if(l===r)fail('concurrentCollectionName');
  // A legacy name with no marker is a baseline observation, not an invented event.
  if(!(l?left:right).some(e=>e.kind==='collectionRenamed'))fail('missingCollectionNameEvidence');
  name=l?a.name:b.name;
 }
 const status=es=>events(es,['collectionArchiveChanged']);
 for(const [record,source,ci] of [[a,ctx.a,ctx.ca],[b,ctx.b,ctx.cb]]){
  const heads=ci.maxima(status(source===ctx.a?ctx.aIndex:ctx.bIndex));
  if(heads.length?(!Object.hasOwn(record,'archived')||heads.some(e=>e.payload.archived!==record.archived)):Object.hasOwn(record,'archived'))fail('collectionArchiveProjection');
 }
 const heads=ctx.cu.maxima(status(ctx.outIndex)),out={id:a.id,createdAt:a.createdAt,updatedAt:Math.max(a.updatedAt,b.updatedAt),name};
 if(heads.length){
  const archived=heads[0].payload.archived;
  if(heads.some(e=>e.payload.archived!==archived))fail('concurrentCollectionArchive');
  out.archived=archived;
 }
 return out;
}
function mergeCatalogRecord(key,a,b,ctx){
 const kinds=catalogEventKinds(key),parent=key==='seasons'?'titleId':'seasonId';
 if(a.createdAt!==b.createdAt||a[parent]!==b[parent])fail('catalogIdentity');
 const sourceEvents=source=>(source.byEntity.get(a.id)??[]).filter(e=>e.entityId===a.id&&kinds.includes(e.kind));
 for(const [record,source,ci] of [[a,ctx.a,ctx.ca],[b,ctx.b,ctx.cb]])if(!catalogRecordProjection(key,record,sourceEvents(source===ctx.a?ctx.aIndex:ctx.bIndex),ci))fail('catalogProjection');
 const ae=sourceEvents(ctx.aIndex),be=sourceEvents(ctx.bIndex),all=sourceEvents(ctx.outIndex);
 if(!all.length){if(equal(a,b))return a;fail('legacyCatalogConflict');}
 const origins=all.filter(e=>kinds.slice(0,2).includes(e.kind)),hs=ctx.cu.maxima(all);
 if(origins.length!==1||hs.length!==1)fail('concurrentCatalog');
 for(const [r,es] of [[a,ae],[b,be]])if(!es.length){
  if(origins[0].kind!==kinds[1]||!equal(catalogRecordFacts(key,r),origins[0].payload))fail('legacyCatalogConflict');
 }
 const sameRecord=(x,y)=>equal({...x,updatedAt:0},{...y,updatedAt:0});
 const l=ae.some(e=>e.id===hs[0].id),r=be.some(e=>e.id===hs[0].id);
 if(l&&r&&!sameRecord(a,b)||!l&&!r)fail('catalogConflict');
 return {...(l?a:b),updatedAt:Math.max(a.updatedAt,b.updatedAt)};
}
function mergeService(a,b,ctx){
 const stable=r=>({id:r.id,createdAt:r.createdAt,name:r.name,region:r.region});
 if(!equal(stable(a),stable(b)))fail('serviceIdentity');
 const ae=serviceEvents(ctx.aIndex.byAggregate.get(a.id)??[],a.id),be=serviceEvents(ctx.bIndex.byAggregate.get(b.id)??[],b.id),es=serviceEvents(ctx.outIndex.byAggregate.get(a.id)??[],a.id);
 if(!serviceProjection(a,ae,ctx.ca)||!serviceProjection(b,be,ctx.cb))fail('serviceProjection');
 if(!es.length){if(equal(a,b))return a;fail('legacyServiceConflict');}
 const origins=es.filter(e=>e.kind==='serviceCreated'||e.kind==='serviceObserved');
 if(origins.length!==1)fail('serviceOrigin');
 for(const [record,source] of [[a,ae],[b,be]])if(!source.length&&(origins[0].kind!=='serviceObserved'||record.subscription!==origins[0].payload.subscription))fail('legacyServiceConflict');
 const hs=ctx.cu.maxima(es),value=e=>({subscription:e.payload.subscription,archived:e.kind==='serviceStateChanged'?e.payload.archived:false});
 if(!hs.length||hs.some(e=>!equal(value(e),value(hs[0]))))fail('concurrentServiceState');
 const out={...stable(a),updatedAt:Math.max(a.updatedAt,b.updatedAt),serviceVersion:1,...value(hs[0])};
 if(!serviceProjection(out,es,ctx.cu))fail('serviceProjection');
 return out;
}
function mergeRecord(key,a,b,ctx){
 if(key==='streamingServices')return mergeService(a,b,ctx);
 if(key==='seasons'||key==='episodes')return mergeCatalogRecord(key,a,b,ctx);
 if(key==='collections')return mergeCollection(a,b,ctx);
 if(equal(a,b))return a;
 if(a.createdAt!==b.createdAt)fail('recordIdentity');
 if(key==='collectionMembers')return mergeMembership(a,b,ctx);
 const names={mediaTitles:['status','priority','removedAt'],watchCycles:['cycle'],ratings:['rating'],watchRecords:['watch']}[key];
 if(!names)fail('recordConflict');
 const details=key==='mediaTitles'?TITLE_DETAIL_FIELDS:[];
 const mutable=new Set(['updatedAt',...details,...names.flatMap(n=>fields[n])]);
 const stable=r=>Object.fromEntries(Object.entries(r).filter(([k])=>!mutable.has(k)));
 if(!equal(stable(a),stable(b)))fail('recordIdentity');
 const out={...a,updatedAt:Math.max(a.updatedAt,b.updatedAt)};
 for(const field of details){const value=mergeDetail(field,a,b,ctx);if(value===undefined)delete out[field];else out[field]=value;}
 for(const name of names){
  const av=valueOf(a,name),bv=valueOf(b,name);
  if(equal(av,bv)&&name!=='status')continue;
  const ea=ctx.ca.maxima(relevant(ctx.aIndex,a.id,name,ctx.conflicts)),eb=ctx.cb.maxima(relevant(ctx.bIndex,b.id,name,ctx.conflicts));
  const all=ctx.cu.maxima(relevant(ctx.outIndex,a.id,name,ctx.conflicts));
  // Existing identical legacy states without evidence may be retained, never used
  // as proof that a different state is causally valid.
  if(!ea.length||!eb.length||!all.length){if(equal(av,bv))continue;fail('missingEvidence');}
  const matches=(value,es,ci)=>es.some(e=>{
   const v=eventValue(e,name,ci.index);return name==='watch'&&v.voided?value.voided===true:equal(v,value);
  });
  if(!matches(av,ea,ctx.ca)||!matches(bv,eb,ctx.cb))fail('projectionMismatch');
  const values=all.map(e=>eventValue(e,name,ctx.cu.index));
  if(!values.every(v=>equal(v,values[0]))){
   if(name!=='status')fail('concurrentField');
   // The representative is deterministic but explicitly NOT authoritative.
   statusConflict(ctx.out,a.id,all);
  }
  const v=values[0];
  if(name==='watch'&&v.voided){
   // A void preserves the exact last observation; concurrent correction vs void
   // is rejected above, and the voided source provides the remaining fields.
   const source=[a,b].find(r=>r.voided);if(!source)fail('projectionMismatch');Object.assign(out,valueOf(source,name));
  }else if(fields[name].length===1)out[fields[name][0]]=v;
  else Object.assign(out,v);
 }
 return out;
}
function duplicateWatches(out,cu){
 for(const next of detectDuplicateWatches(out,cu)){
  const existing=out.historyConflicts.find(c=>c.id===next.id);
  if(!existing)out.historyConflicts.push(next);
  else if(!equal(existing,next))fail('conflictIdentity');
 }
}
export function mergeDomain(a,b){
 const out=emptyDomain();out.events=union(a.events,b.events);out.historyCheckpoints=union(a.historyCheckpoints,b.historyCheckpoints);
 out.historyConflicts=mergeConflicts(a.historyConflicts,b.historyConflicts,out.events);
 const conflicts=new Map(out.historyConflicts.map(c=>[c.id,c]));
 const index=source=>({byEntity:groupEvents(source.events,'entityId'),byAggregate:groupEvents(source.events,'aggregateId')});
 const ctx={a,b,out,conflicts,aIndex:index(a),bIndex:index(b),outIndex:index(out),ca:causalIndex(a.events),cb:causalIndex(b.events),cu:causalIndex(out.events)};
 for(const key of COLLECTIONS.filter(k=>!['events','historyCheckpoints','historyConflicts'].includes(k))){
  const left=new Map(a[key].map(r=>[r.id,r])),right=new Map(b[key].map(r=>[r.id,r]));
  out[key]=[...new Set([...left.keys(),...right.keys()])].sort(compareId).map(id=>left.has(id)&&right.has(id)?mergeRecord(key,left.get(id),right.get(id),ctx):(left.get(id)??right.get(id)));
 }
 duplicateWatches(out,ctx.cu);
 out.historyConflicts=sorted(out.historyConflicts);
 if(out.watchCycles.some(r=>(ctx.outIndex.byEntity.get(r.id)??[]).some(e=>e.entityId===r.id&&['seriesCycleCompleted','watchCycleReopened'].includes(e.kind))&&!cycleProjection((ctx.outIndex.byEntity.get(r.id)??[]).filter(e=>e.entityId===r.id&&cycleKinds.includes(e.kind)),ctx.cu)))fail('concurrentCycle');
 if(!validatePayload(out))fail('incompatibleRecords');
 return canonical(out);
}
