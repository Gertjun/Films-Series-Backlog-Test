// Deliberately limited current-catalog exchange, never a history restore.
import {COLLECTIONS,TITLE_STATUSES,newIdentity,isInstant,isTimestamp} from './schema.js';
import {validateVaultPayload} from './vault-validation.js';
import {applyCommand} from '../domain/mutations.js';
import {equal} from '../history/causality.js';
import {sameRecords} from './portability.js';
export const MAX_CSV_BYTES=1024*1024,MAX_CSV_ROWS=250;
export const CSV_FIELDS=['title','type','status','releaseYear','runtimeMinutes','rating','priority','favorite'];
export const CSV_HEADER=['title_escaped',...CSV_FIELDS.slice(1)];
const fail=message=>{throw Error(message);};
const normalized=s=>s.normalize('NFKC').trim().replace(/\s+/g,' ').toLocaleLowerCase('nl-NL');
const aliases={title:['title','titel','naam','title_escaped'],type:['type','mediatype','soort'],status:['status'],releaseYear:['releaseyear','jaar','releasejaar'],runtimeMinutes:['runtimeminutes','speelduur','minuten'],rating:['rating','beoordeling','score'],priority:['priority','prioriteit'],favorite:['favorite','favoriet']};
export function parseCsv(bytes,delimiter=';'){
 if(!(bytes instanceof Uint8Array)||bytes.byteLength>MAX_CSV_BYTES)fail('CSV te groot (maximaal 1 MiB).');
 if(![';',',','\t'].includes(delimiter))fail('Ongeldig scheidingsteken.');
 let text;try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{fail('Ongeldige UTF-8.');}
 if(text.includes('\0'))fail('CSV bevat ongeldige tekens.');
 let rows=[],row=[],cell='',state='start';
 function endCell(){if(cell.length>10000||row.length>=32)fail('CSV-kolomgrens overschreden.');row.push(cell);cell='';state='start';}
 function endRow(){endCell();if(rows.length>=MAX_CSV_ROWS+1)fail('CSV bevat meer dan 250 gegevensrijen.');rows.push(row);row=[];}
 for(let i=0;i<text.length;i++){
  const c=text[i];
  if(state==='quoted'){if(c==='"'){if(text[i+1]==='"'){cell+='"';i++;}else state='closed';}else cell+=c;continue;}
  if(c===delimiter){endCell();continue;}
  if(c==='\r'||c==='\n'){if(c==='\r'&&text[i+1]==='\n')i++;endRow();continue;}
  if(state==='closed')fail('Onverwacht teken na afgesloten CSV-veld.');
  if(c==='"'){if(state!=='start')fail('Ongeldige aanhalingstekens in CSV.');state='quoted';}
  else{cell+=c;state='plain';}
 }
 if(state==='quoted')fail('Niet afgesloten CSV-veld.');
 if(row.length||cell.length||state!=='start')endRow();
 if(!rows.length)fail('CSV bevat geen kopregel.');
 const header=rows.shift().map(s=>s.trim());
 if(header.some(s=>!s||s.length>200)||new Set(header.map(normalized)).size!==header.length)fail('Lege of dubbele kolomnamen.');
 if(rows.some(r=>r.length!==header.length))fail('CSV-rij heeft afwijkend aantal kolommen.');
 return {header,rows,ownFormat:equal(header,CSV_HEADER)};
}
export function suggestMapping(header){
 return Object.fromEntries(CSV_FIELDS.map(k=>[k,header.findIndex(h=>aliases[k].includes(normalized(h)))]));
}
const typeValues=new Map([['film','movie'],['movie','movie'],['serie','series'],['series','series'],['tv','series']]);
const statusValues=new Map([...TITLE_STATUSES.map(x=>[normalized(x),x]),['bezig','inProgress'],['bekeken','watched'],['gepauzeerd','paused'],['gestopt','stopped']]);
function integer(s,min,max){if(!/^\d+$/.test(s)||Number(s)<min||Number(s)>max)fail('Ongeldig geheel getal.');return Number(s);}
function optional(s,convert){return s===''?null:convert(s);}
function mappedRow(row,map,{defaultType,escapedTitle}){
 const get=k=>map[k]===-1?'':row[map[k]].trim();
 let title=map.title===-1?'':row[map.title];
 if(escapedTitle){if(!title.startsWith("'"))fail('Eigen CSV-titel mist de tekstmarkering.');title=title.slice(1);}
 if(!escapedTitle)title=title.trim();
 if(!title.trim()||title.length>500)fail('Titel ontbreekt of is te lang.');
 const type=get('type')?typeValues.get(normalized(get('type'))):defaultType;
 if(!['movie','series'].includes(type))fail('Onbekend mediatype.');
 const status=get('status')?statusValues.get(normalized(get('status'))):'backlog';
 if(!status)fail('Onbekende status.');
 const rating=optional(get('rating'),s=>{if(!/^(?:\d{1,2})(?:[.,][05])?$/.test(s))fail('Ongeldige beoordeling.');const n=Number(s.replace(',','.'));if(n>10||!Number.isInteger(n*2))fail('Ongeldige beoordeling.');return n;});
 const favorite=optional(normalized(get('favorite')),s=>{if(['true','1','ja','yes'].includes(s))return true;if(['false','0','nee','no'].includes(s))return false;fail('Ongeldige favorietwaarde.');});
 return {title,type,status,releaseYear:optional(get('releaseYear'),s=>integer(s,1,9999)),runtimeMinutes:optional(get('runtimeMinutes'),s=>integer(s,1,100000)),rating,priority:optional(get('priority'),s=>integer(s,0,5))??0,favorite:favorite??false};
}
function requireCurrent(data){if(data?.stage!=='domain'||!validateVaultPayload(data))fail('Ongeldige kluis of historie.');if(data.mediaTitles.some(t=>t.externalIds.length))fail('Externe ID’s niet toegestaan.');}
export function planCsvImport(current,parsed,mapping,{defaultType='',escapedTitle=false}={}){
 requireCurrent(current);
 if(!parsed||!Array.isArray(parsed.header)||!Array.isArray(parsed.rows)||parsed.rows.length>MAX_CSV_ROWS)fail('Ongeldige CSV-invoer.');
 if(!mapping||Object.keys(mapping).length!==CSV_FIELDS.length||CSV_FIELDS.some(k=>!Number.isInteger(mapping[k])||mapping[k]<-1||mapping[k]>=parsed.header.length)||mapping.title===-1)fail('Koppel minimaal de titelkolom.');
 const chosen=CSV_FIELDS.map(k=>mapping[k]).filter(n=>n!==-1);
 if(new Set(chosen).size!==chosen.length)fail('Gebruik elke kolom maximaal één keer.');
 if(escapedTitle&&(!parsed.ownFormat||mapping.title!==0))fail('Tekstmarkering alleen voor eigen CSV-export.');
 const names=new Map();
 for(const t of current.mediaTitles)for(const name of [t.title,t.originalTitle,...(t.alternativeTitles??[])].filter(Boolean)){
  const key=t.type+'\0'+normalized(name);if(!names.has(key))names.set(key,{reason:t.removedAt!==null?'Eerder verwijderde titel':'Mogelijke bestaande titel',reference:t.id});
 }
 const rows=parsed.rows.map((row,i)=>{
  try{
   const value=mappedRow(row,mapping,{defaultType,escapedTitle}),key=value.type+'\0'+normalized(value.title),match=names.get(key);
   if(match)return {row:i+2,state:'skip',reason:match.reason,value};
   names.set(key,{reason:'Mogelijke dubbelnaam in dit bestand',reference:i+2});
   return {row:i+2,state:'add',reason:'Nieuwe titel',value};
  }catch(e){return {row:i+2,state:'invalid',reason:e.message,value:null};}
 });
 return {rows,added:rows.filter(r=>r.state==='add').length,skipped:rows.filter(r=>r.state==='skip').length,invalid:rows.filter(r=>r.state==='invalid').length};
}
function addImportCheckpoint(data,now,makeIdentity){
 const used=new Set(COLLECTIONS.flatMap(k=>data[k].map(r=>r.id)));
 const identity=()=>{const r=makeIdentity(now);if(!r||r.createdAt!==now||r.updatedAt!==now||used.has(r.id))fail('Ongeldige importidentiteit.');used.add(r.id);return r;};
 const stamp=new Date(now).toISOString(),cp={...identity(),recordedAt:stamp,coverage:'unknown',reason:'import'};
 const global=data.events.filter(e=>e.aggregateId===null),parents=new Set(global.flatMap(e=>e.parentEventIds));
 data.historyCheckpoints.push(cp);
 data.events.push({...identity(),eventVersion:1,kind:'dataImported',aggregateId:null,entityId:null,watchCycleId:null,parentEventIds:global.filter(e=>!parents.has(e.id)).map(e=>e.id).sort(),recordedAt:stamp,effectiveAt:stamp,datePrecision:'instant',timeZone:null,source:'import',payload:{checkpointId:cp.id,coverage:'unknown',reason:'import'}});
}
export function applyCsvImport(current,parsed,mapping,options,{now=Date.now(),makeIdentity=newIdentity}={}){
 if(!isTimestamp(now)||!isInstant(new Date(now).toISOString()))fail('Ongeldig importmoment.');
 const plan=planCsvImport(current,parsed,mapping,options);
 if(plan.invalid)fail('Corrigeer alle ongeldige rijen vóór import.');
 if(!plan.added)return {data:structuredClone(current),plan};
 if(current.events.some(e=>e.createdAt>=now))fail('Importmoment moet later zijn dan bestaande gebeurtenissen. Controleer de apparaatklok.');
 let d=structuredClone(current);const start=d.events.length;
 const cmd=(type,fields)=>{const x=applyCommand(d,{type,...fields},{now,makeIdentity});d=x.data;return x.entityId;};
 for(const {value:v} of plan.rows.filter(r=>r.state==='add')){
  const id=cmd('addTitle',{mediaType:v.type,title:v.title});
  const details={titleId:id};if(v.releaseYear!==null)details.releaseYear=v.releaseYear;if(v.runtimeMinutes!==null)details.runtimeMinutes=v.runtimeMinutes;if(v.favorite)details.favorite=true;
  if(Object.keys(details).length>1)cmd('editTitle',details);
  if(v.status!=='backlog')cmd('setStatus',{titleId:id,status:v.status});
  if(v.priority)cmd('setPriority',{titleId:id,priority:v.priority});
  if(v.rating!==null)cmd('setRating',{titleId:id,score:v.rating});
 }
 // Only events created by this uncommitted command batch receive import provenance.
 for(const e of d.events.slice(start))e.source='import';
 addImportCheckpoint(d,now,makeIdentity);
 if(!validateVaultPayload(d))fail('Import levert geen geldige historie op.');
 for(const k of COLLECTIONS){const index=new Map(d[k].map(r=>[r.id,r]));for(const r of current[k])if(!equal(r,index.get(r.id)))fail('Import zou bestaande gegevens wijzigen.');}
 return {data:d,plan};
}
const previews=new WeakMap();
export function prepareCsvImport(current,parsed,mapping,options){
 const input=structuredClone({parsed,mapping,options}),plan=planCsvImport(current,input.parsed,input.mapping,input.options),handle=Object.freeze({});
 previews.set(handle,{baseline:structuredClone(current),input,plan});
 return {handle,...structuredClone(plan)};
}
export function discardCsvImport(handle){previews.delete(handle);}
export async function commitCsvImport(ctx,handle,{isCurrent}={}){
 const p=previews.get(handle);previews.delete(handle);
 if(!p||typeof isCurrent!=='function'||!isCurrent())fail('CSV-voorbeeld verlopen.');
 if(p.plan.invalid)fail('Ongeldige CSV-rijen.');
 if(ctx.getStorageStatus().pending||!sameRecords(ctx.data,p.baseline))fail('Kluis gewijzigd of opslag niet bevestigd. Maak een nieuw voorbeeld.');
 if(!p.plan.added)return {changed:false,added:0};
 await ctx.update(draft=>{
  if(!isCurrent()||ctx.getStorageStatus().pending||!sameRecords(draft,p.baseline))fail('CSV-voorbeeld niet meer actueel.');
  const result=applyCsvImport(draft,p.input.parsed,p.input.mapping,p.input.options);
  if(!equal(result.plan,p.plan))fail('CSV-resultaat wijkt af van voorbeeld.');
  return result.data;
 });
 return {changed:true,added:p.plan.added};
}
const quote=s=>'"'+String(s??'').replace(/"/g,'""')+'"';
export function encodeCatalogCsv(data){
 requireCurrent(data);
 const active=data.mediaTitles.filter(t=>t.removedAt===null);
 if(active.length>MAX_CSV_ROWS)fail('Te veel titels voor CSV. Gebruik persoonlijke JSON of versleutelde back-up.');
 if(data.historyConflicts.some(c=>c.kind==='status'&&c.state==='open'&&active.some(t=>t.id===c.aggregateId)))fail('Los eerst betwiste titelstatussen op.');
 const ratings=new Map(data.ratings.filter(r=>r.cycleId===null).map(r=>[r.titleId,r.score]));
 // Apostrophe prefix on every user-controlled title for spreadsheet text.
 // Own-format import explicitly removes exactly one prefix; no formula execution.
 const text='\uFEFF'+[CSV_HEADER,...active.sort((a,b)=>a.id.localeCompare(b.id)).map(t=>["'"+t.title,t.type,t.status,t.releaseYear??(t.releaseDay?Number(t.releaseDay.slice(0,4)):null),t.runtimeMinutes??null,ratings.get(t.id)??null,t.priority,t.favorite])].map(r=>r.map(quote).join(';')).join('\r\n')+'\r\n';
 if(new TextEncoder().encode(text).byteLength>MAX_CSV_BYTES)fail('CSV te groot.');
 return text;
}
