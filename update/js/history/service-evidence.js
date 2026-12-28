// Service identities have immutable display names/regions. No free text in
// immutable events. Legacy service rows remain observations, not invented origins.
import {SERVICE_EVENT_KINDS} from '../data/schema.js';
import {equal} from './causality.js';
export const serviceEvents=(events,id)=>events.filter(e=>e.aggregateId===id&&SERVICE_EVENT_KINDS.includes(e.kind));
const facts=e=>({subscription:e.payload.subscription,archived:e.kind==='serviceStateChanged'?e.payload.archived:false});
export function serviceProjection(record,events,ci){
 if(record.serviceVersion!==1)return events.length===0?{subscription:record.subscription,archived:false}:null;
 const origins=events.filter(e=>e.kind==='serviceCreated'||e.kind==='serviceObserved');
 if(origins.length!==1)return null;
 const origin=origins[0];
 if(origin.parentEventIds.length||origin.kind==='serviceCreated'&&origin.createdAt!==record.createdAt||origin.payload.region!==record.region||events.some(e=>e.id!==origin.id&&!ci.precedes(origin.id,e.id)))return null;
 for(const e of events.filter(e=>e.kind==='serviceStateChanged')){
  const parents=ci.maxima(events.filter(p=>ci.precedes(p.id,e.id)));
  if(!parents.length||parents.some(p=>!equal(facts(p),facts(parents[0])))||equal(facts(e),facts(parents[0])))return null;
 }
 const hs=ci.maxima(events);
 if(!hs.length||hs.some(e=>!equal(facts(e),facts(hs[0]))))return null;
 const state=facts(hs[0]);
 return state.subscription===record.subscription&&state.archived===record.archived?state:null;
}
