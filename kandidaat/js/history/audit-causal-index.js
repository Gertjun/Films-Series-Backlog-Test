import {causalIndex} from './causality.js';

// Internal to a synchronous audit of a stable JSON snapshot, after the full
// structural gate. Prove an exact root-to-tip parent chain in each supplied
// group; input order, UUIDs and timestamps alone never prove ancestry.
// Incomplete, branching, reordered or ambiguous groups retain the DAG route.
// Never retain these indices across audits or reuse a validation result.
export function auditCausalIndex(events,byAggregate){
 const ci=causalIndex(events);
 if(ci.index.size!==events.length)return ci;
 const positions=new Map();
 for(const [aggregateId,group] of byAggregate){
  if(!group.length)continue;
  let linear=true;
  for(let i=0;i<group.length;i++){
   const event=group[i],parents=event.parentEventIds;
   if(ci.index.get(event.id)!==event||event.aggregateId!==aggregateId||!Array.isArray(parents)||
     (i===0?parents.length!==0:parents.length!==1||parents[0]!==group[i-1].id)){
    linear=false;break;
   }
  }
  if(linear)for(let i=0;i<group.length;i++)positions.set(group[i].id,i);
 }
 return {...ci,
  precedes(a,b){
   const x=positions.get(a),y=positions.get(b);
   if(x!==undefined&&y!==undefined&&ci.index.get(a).aggregateId===ci.index.get(b).aggregateId)return x<y;
   return ci.precedes(a,b);
  },
  maxima(relevant){
   if(relevant.length===1&&positions.has(relevant[0].id)&&ci.index.get(relevant[0].id)===relevant[0])return relevant.slice();
   return ci.maxima(relevant);
  }
 };
}
