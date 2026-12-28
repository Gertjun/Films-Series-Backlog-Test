// Portable personal JSON, not an encrypted Core envelope or device backup.
// Untrusted input is bounded, strictly parsed and audited before planning.
import {APP_ID,SCHEMA,COLLECTIONS,isInstant} from './schema.js';
import {validateVaultPayload} from './vault-validation.js';
import {mergeRecovery} from './recovery.js';
import {equal} from '../history/causality.js';
export const PORTABLE_FORMAT='films-series-backlog-personal';
export const FORMAT_VERSION=1;
export const MAX_PORTABLE_BYTES=16*1024*1024;
export const MAX_PORTABLE_RECORDS=20000;
export class PortableCapacityError extends Error {
 constructor(limit){super(limit==='records'?'Te veel records voor persoonlijke JSON (maximaal 20.000).':'Persoonlijk JSON-bestand te groot (maximaal 16 MiB).');this.name='PortableCapacityError';this.limit=limit;}
}
const encoder=new TextEncoder();
const error=(message)=>{throw Error(message);};
const exact=(x,keys)=>x!==null&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
// JSON.parse accepts duplicate object keys (including escaped spellings).
// Reject them and excessive nesting before materializing any object.
export function parseStrictJson(text){
 if(typeof text!=='string')error('Ongeldig JSON-bestand.');
 if(text.length>MAX_PORTABLE_BYTES||encoder.encode(text).byteLength>MAX_PORTABLE_BYTES)throw new PortableCapacityError('bytes');
 let i=0;
 const ws=()=>{while(i<text.length&&/[ \t\r\n]/.test(text[i]))i++;};
 const bad=()=>error('Ongeldig of dubbelzinnig JSON-bestand.');
 function string(){
  if(text[i]!=='"')bad();const start=i++;
  while(i<text.length){const c=text[i++];if(c==='\\'){if(i>=text.length)bad();i++;}else if(c==='"'){try{return JSON.parse(text.slice(start,i));}catch{bad();}}}
  bad();
 }
 function value(depth){
  if(depth>32)error('JSON-bestand te diep genest.');
  ws();const c=text[i];
  if(c==='{'){
   i++;ws();const keys=new Set();if(text[i]==='}'){i++;return;}
   for(;;){ws();const k=string();if(keys.has(k))bad();keys.add(k);ws();if(text[i++]!==':')bad();value(depth+1);ws();const sep=text[i++];if(sep==='}')return;if(sep!==',')bad();}
  }
  if(c==='['){
   i++;ws();if(text[i]===']'){i++;return;}
   for(;;){value(depth+1);ws();const sep=text[i++];if(sep===']')return;if(sep!==',')bad();}
  }
  if(c==='"'){string();return;}
  const token=/(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/y;
  token.lastIndex=i;const m=token.exec(text);if(!m)bad();i=token.lastIndex;
 }
 value(0);ws();if(i!==text.length)bad();
 try{return JSON.parse(text);}catch{bad();}
}
function personal(d,{allowSync=false}={}){
 if(!d||d.stage!=='domain'||d.appId!==APP_ID||d.schema!==SCHEMA)error('Geen ondersteund persoonlijk gegevensmodel.');
 if(!allowSync&&Object.hasOwn(d,'__pwaSync'))error('Synchronisatiegegevens zijn niet toegestaan in persoonlijke JSON.');
 if(COLLECTIONS.some(k=>!Array.isArray(d[k])))error('Onvolledig persoonlijk gegevensmodel.');
 if(COLLECTIONS.reduce((n,k)=>n+d[k].length,0)>MAX_PORTABLE_RECORDS)throw new PortableCapacityError('records');
 if(!validateVaultPayload(d))error('Gegevensmodel of historische integriteit ongeldig.');
 // The closed D17 gate cannot be bypassed by importing provider IDs.
 // Do not silently drop fields from an otherwise valid snapshot.
 if(d.mediaTitles.some(t=>t.externalIds.length!==0))error('Externe ID’s zijn niet toegestaan zolang de licentiepoort gesloten is.');
 const out=structuredClone(d);delete out.__pwaSync;return out;
}
function sorted(d){return Object.fromEntries(Object.entries(d).map(([k,v])=>[k,COLLECTIONS.includes(k)?[...v].sort((a,b)=>a.id.localeCompare(b.id)):v]));}
export function encodePortable(data,{exportedAt=new Date().toISOString()}={}){
 if(!isInstant(exportedAt))error('Ongeldig exportmoment.');
 const payload=personal(data,{allowSync:true});
 const text=JSON.stringify({format:PORTABLE_FORMAT,formatVersion:FORMAT_VERSION,exportedAt,payload});
 if(encoder.encode(text).byteLength>MAX_PORTABLE_BYTES)throw new PortableCapacityError('bytes');
 return text;
}
export function decodePortable(bytes){
 if(!(bytes instanceof Uint8Array))error('Ongeldig JSON-bestand.');
 if(bytes.byteLength>MAX_PORTABLE_BYTES)throw new PortableCapacityError('bytes');
 let text;try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{error('Het bestand bevat geen geldige UTF-8.');}
 const x=parseStrictJson(text);
 if(!exact(x,['format','formatVersion','exportedAt','payload'])||x.format!==PORTABLE_FORMAT||x.formatVersion!==FORMAT_VERSION||!isInstant(x.exportedAt))error('Onbekend JSON-formaat of niet ondersteunde versie.');
 return {exportedAt:x.exportedAt,payload:personal(x.payload)};
}
const normalized=s=>s.normalize('NFKC').trim().replace(/\s+/g,' ').toLocaleLowerCase('nl-NL');
export function planPortableImport(current,source){
 const before=personal(current,{allowSync:true}),incoming=personal(source);
 let merged;try{merged=mergeRecovery(before,incoming);}catch{error('Samenvoegen geweigerd: onverenigbare identiteit of historie.');}
 // Keep the live device ledger, never import one from a file.
 if(Object.hasOwn(current,'__pwaSync'))merged.__pwaSync=structuredClone(current.__pwaSync);
 personal(merged,{allowSync:true});
 const counts=COLLECTIONS.map(key=>{
  const index=new Map(before[key].map(r=>[r.id,r]));
  return {key,current:before[key].length,incoming:incoming[key].length,result:merged[key].length,added:merged[key].filter(r=>!index.has(r.id)).length,changed:merged[key].filter(r=>index.has(r.id)&&!equal(r,index.get(r.id))).length};
 });
 // A same-name title is not proof of identity. Never auto-link distinct UUIDs.
 const names=new Map();
 for(const t of before.mediaTitles)for(const name of new Set([t.title,t.originalTitle,...(t.alternativeTitles??[])].filter(Boolean).map(normalized))){
  const k=t.type+'\0'+name;if(!names.has(k))names.set(k,new Set());names.get(k).add(t.id);
 }
 const existing=new Set(before.mediaTitles.map(t=>t.id));
 const possibleDuplicateTitles=incoming.mediaTitles.filter(t=>!existing.has(t.id)&&[t.title,t.originalTitle,...(t.alternativeTitles??[])].filter(Boolean).some(name=>names.has(t.type+'\0'+normalized(name)))).map(t=>({id:t.id,title:t.title,type:t.type})).sort((a,b)=>a.id.localeCompare(b.id));
 return {data:merged,counts,possibleDuplicateTitles,openConflicts:merged.historyConflicts.filter(c=>c.state==='open').length,unchanged:equal(sorted(before),sorted(personal(merged,{allowSync:true})))};
}
// A sync without news still renews the device ledger. That does not outdate a
// preview: the ledger is never imported and the commit keeps the live one.
export const sameRecords=(a,b)=>equal({...a,__pwaSync:null},{...b,__pwaSync:null});
const plans=new WeakMap();
export function preparePortableImport(current,bytes){
 const {payload,exportedAt}=decodePortable(bytes),plan=planPortableImport(current,payload),handle=Object.freeze({});
 plans.set(handle,{baseline:structuredClone(current),incoming:payload,plan});
 // Return only detached review data; callers cannot modify the prepared plan.
 return {handle,exportedAt,counts:structuredClone(plan.counts),possibleDuplicateTitles:structuredClone(plan.possibleDuplicateTitles),openConflicts:plan.openConflicts,unchanged:plan.unchanged};
}
export function discardPortableImport(handle){plans.delete(handle);}
export async function commitPortableImport(ctx,handle,{isCurrent}={}){
 const prepared=plans.get(handle);plans.delete(handle);
 if(!prepared||typeof isCurrent!=='function'||!isCurrent())error('Importvoorbeeld verlopen. Lees het bestand opnieuw.');
 if(ctx.getStorageStatus().pending)error('Los eerst de openstaande opslagfout op.');
 if(!sameRecords(ctx.data,prepared.baseline))error('De kluis is gewijzigd. Maak een nieuw importvoorbeeld.');
 if(prepared.plan.unchanged)return {changed:false};
 // Re-evaluate inside the serialized Core update, not only before queuing it.
 await ctx.update(draft=>{
  if(!isCurrent()||ctx.getStorageStatus().pending||!sameRecords(draft,prepared.baseline))error('Importvoorbeeld niet meer actueel.');
  const result=planPortableImport(draft,prepared.incoming);
  if(!sameRecords(result.data,prepared.plan.data))error('Importresultaat wijkt af van het voorbeeld.');
  return result.data;
 });
 return {changed:true};
}
