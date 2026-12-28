// Explicit observed baseline frontier, not proof of completeness across devices.
import {compareId,causalIndex} from './causality.js';
export function frontier(events){
 const used=new Set(events.flatMap(e=>e.parentEventIds));
 return events.filter(e=>!used.has(e.id)).map(e=>e.id).sort(compareId);
}
export function closure(events,ids){
 const ci=causalIndex(events),seen=new Set(),stack=[...ids];
 while(stack.length){const id=stack.pop();if(seen.has(id))continue;const e=ci.index.get(id);if(!e)throw Error('Ontbrekend checkpointbewijs.');seen.add(id);stack.push(...e.parentEventIds);}
 return seen;
}
