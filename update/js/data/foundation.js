// Compatibility entry point: legacy empty foundation -> domain schema 1.
// D12 restore uses the audited recovery union; sync retains existing causal union.
import {APP_ID,SCHEMA,COLLECTIONS,emptyDomain} from './schema.js';
import {isFoundation,validatePayload} from './validation.js';
import {mergeDomain} from './reconciliation.js';
import {mergeRecovery} from './recovery.js';
import {equal} from '../history/causality.js';
export {APP_ID,SCHEMA,validatePayload};
export const initialData=emptyDomain;
function requireValid(d){if(!validatePayload(d))throw new Error('Ongeldige applicatiekluis.');}
export function migrate(data){
 requireValid(data);
 if(!isFoundation(data))return structuredClone(data);
 const next=emptyDomain();if(data.__pwaSync)next.__pwaSync=structuredClone(data.__pwaSync);return next;
}
function canonical(x){if(Array.isArray(x))return x.map(canonical);if(x&&typeof x==='object')return Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])]));return x;}
// Private synchronous merge input: both snapshots are structurally checked
// in full, collections are separately sorted without mutating input records.
// mergeDomain and the identical path both return a fully detached canonical
// result. Public migrate() still deep-clones as required by its callers.
function appOnly(d){
 requireValid(d);
 const x=emptyDomain();
 if(!isFoundation(d))for(const k of COLLECTIONS)x[k]=[...d[k]].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
 return x;
}
export function merge(local,remote){
 const a=appOnly(local),b=appOnly(remote);
 // appOnly yields two validated, sorted domain snapshots with identical
 // root schema. Compare lengths first, then the same canonical equality
 // per record, avoiding two whole-snapshot JSON strings for unequal data.
 if(COLLECTIONS.every(k=>a[k].length===b[k].length)&&COLLECTIONS.every(k=>a[k].every((record,i)=>equal(record,b[k][i]))))return canonical(a);
 return mergeDomain(a,b);
}
export function reconcilePayload(current,incoming,{operation}){
 if(!['restore','download','force'].includes(operation))throw new Error('Onbekende hersteloperatie.');
 if(operation==='restore')return mergeRecovery(current,incoming);
 return merge(current,incoming);
}
export function getMutationTimestamp(data){
 requireValid(data);if(isFoundation(data)||data.events.length===0)return null;
 return data.events.reduce((max,e)=>Math.max(max,e.createdAt),0);
}
