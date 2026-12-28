// Provider-independent personal service registry; never import external offers.
import {COLLECTIONS} from '../data/schema.js';
import {validateVaultPayload} from '../data/vault-validation.js';
import {applyCommand} from './mutations.js';
const normalize=s=>String(s??'').normalize('NFKC').trim().replace(/\s+/g,' ').toLocaleLowerCase('nl-NL');
export function serviceLabel(data,id){
 if(id===null)return 'Dienst onbekend';
 const s=data.streamingServices.find(x=>x.id===id);
 if(!s)return 'Dienst ontbreekt';
 const duplicates=data.streamingServices.filter(x=>normalize(x.name)===normalize(s.name)&&x.region===s.region).length>1;
 return s.name+' ('+s.region+')'+(duplicates?' · '+s.id.slice(-8):'')+(s.archived===true?' · gearchiveerd':'');
}
export function serviceOptions(data,{includeArchived=false}={}){
 return data.streamingServices.filter(s=>includeArchived||s.archived!==true).sort((a,b)=>a.name.localeCompare(b.name,'nl')||a.region.localeCompare(b.region)||a.id.localeCompare(b.id)).map(s=>[s.id,serviceLabel(data,s.id)]);
}
// Only current non-voided, undisputed observations. No inferred availability or
// fabricated "not watched" evidence. Null service is distinct from no record.
export function recordedServicesByTitle(data){
 const blocked=new Set(),events=new Map(data.events.map(e=>[e.id,e])),titles=new Set();
 for(const c of data.historyConflicts.filter(c=>c.state==='open')){
  if(c.kind==='duplicateWatch'){for(const id of c.eventIds){const e=events.get(id);if(e)blocked.add(e.entityId);}}
  else if(c.kind!=='status'&&c.aggregateId!==null)titles.add(c.aggregateId);
 }
 const result=new Map();
 for(const w of data.watchRecords){
  if(w.voided||blocked.has(w.id)||titles.has(w.titleId))continue;
  if(!result.has(w.titleId))result.set(w.titleId,new Set());
  result.get(w.titleId).add(w.serviceId??'unknown');
 }
 return result;
}
export function applyServiceAction(snapshot,action,{now=Date.now()}={}){
 if(!validateVaultPayload(snapshot)||!action||typeof action.type!=='string')throw Error('Ongeldige dienstactie.');
 let data=snapshot,result;
 const run=c=>{result=applyCommand(data,c,{now});data=result.data;return result.entityId;};
 let entityId;
 if(action.type==='createService'){
  const name=typeof action.name==='string'?action.name.trim():'',region=typeof action.region==='string'?action.region.trim().toUpperCase():'';
  if(!name||name.length>500||!/^[A-Z]{2}$/.test(region)||typeof action.subscription!=='boolean')throw Error('Vul een dienstnaam, landcode (twee letters) en abonnementsstatus in.');
  if((data.streamingServices??[]).some(s=>normalize(s.name)===normalize(name)&&s.region===region))throw Error('Deze dienst bestaat al in deze regio, mogelijk in het archief.');
  if(data.stage==='foundation'||COLLECTIONS.every(k=>data[k].length===0))run({type:'initializeHistory'});
  entityId=run({type:'addService',name,region,subscription:action.subscription});
 }else if(action.type==='changeServiceState'){
  const s=data.streamingServices.find(s=>s.id===action.serviceId);if(!s)throw Error('Dienst niet gevonden.');
  const fields=Object.fromEntries(['subscription','archived'].filter(k=>Object.hasOwn(action,k)).map(k=>[k,action[k]]));
  entityId=run({type:'setServiceState',serviceId:s.id,...fields});
 }else throw Error('Onbekende dienstactie.');
 if(!validateVaultPayload(data))throw Error('Historische integriteit kon niet worden bevestigd.');
 return {data,entityId};
}
export async function executeServiceAction(ctx,action){
 const input=structuredClone(action);let result;
 await ctx.update(draft=>{if(ctx.getStorageStatus().pending)throw Error('Los eerst de openstaande opslagfout op.');result=applyServiceAction(draft,input);return result.data;});
 return result.entityId;
}
