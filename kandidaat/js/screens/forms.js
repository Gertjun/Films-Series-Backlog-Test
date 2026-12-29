// Form parts shared by the lists and the page of one title.
import {h,formValues} from '../core/dom.js';
import {STATUS_LABELS,executeFilmAction,normalizeTitle} from '../domain/films.js';
import {executeSeriesAction,localDay} from '../domain/series.js';
import {serviceOptions,serviceLabel} from '../domain/services.js';
export const button=(text,fn,cls='btn')=>h('button',{type:'button',class:cls,onClick:fn},text);
export const field=(label,control)=>h('label',{class:'field'},h('span',{},label),control);
export function select(name,options,value){const el=h('select',{name},options.map(([v,l])=>h('option',{value:v},l)));el.value=String(value);if(el.selectedIndex<0)el.selectedIndex=0;return el;}
export function form(id,fields,label,submit,ctx){
 const status=h('p',{class:'form-error',role:'alert',hidden:true}),save=h('button',{type:'submit',class:'btn btn-primary'},label);
 const el=h('form',{id,class:'stack'},fields,status,save);
 el.addEventListener('submit',async e=>{e.preventDefault();if(save.disabled)return;save.disabled=true;status.hidden=true;
  try{const result=await submit(formValues(el));if(result!==false)ctx.toast('Opgeslagen.','ok');}
  catch(err){status.textContent=err.message;status.hidden=false;ctx.toast(err.message,'error');}
  finally{save.disabled=false;}
 });return el;
}
export async function action(ctx,cmd){try{await executeFilmAction(ctx,cmd);ctx.toast('Opgeslagen.','ok');}catch(e){ctx.toast(e.message,'error');}}
export const options=Object.entries(STATUS_LABELS);
export const ratingOptions=[['','Niet beoordeeld'],...Array.from({length:21},(_,i)=>[String(i/2),String(i/2).replace('.',',')])];
export const priorityOptions=Array.from({length:6},(_,i)=>[String(i),String(i)]);
export const collectionOptions=d=>d.collections.filter(c=>c.archived!==true).sort((a,b)=>a.name.localeCompare(b.name,'nl')||a.id.localeCompare(b.id)).map(c=>[c.id,c.name]);
export const textField=(label,name,value,maxlength=500)=>field(label,h('input',{name,value:value??'',maxlength,autocomplete:'off'}));
export const listField=(label,name,values)=>textField(label,name,(values??[]).join('; '),10000);
export const listValues=value=>[...new Map(String(value??'').split(';').map(s=>s.trim()).filter(Boolean).map(s=>[normalizeTitle(s),s])).values()];
export function metadataFields(t){
 return [textField('Originele titel','originalTitle',t.originalTitle),listField('Alternatieve titels (gescheiden door ;)', 'alternativeTitles',t.alternativeTitles),
 field('Releasejaar',h('input',{name:'releaseYear',type:'number',min:1,max:9999,step:1,value:t.releaseYear??''})),
 field('Releasedatum',h('input',{name:'releaseDay',type:'date',value:t.releaseDay??''})),
 field('Speelduur in minuten',h('input',{name:'runtimeMinutes',type:'number',min:1,max:100000,step:1,value:t.runtimeMinutes??''})),
 listField('Genres (gescheiden door ;)','genres',t.genres),textField('Land','country',t.country),textField('Taal','language',t.language),textField('Leeftijdsclassificatie','ageRating',t.ageRating),
 textField('Regisseur','director',t.director),listField('Cast (gescheiden door ;)','cast',t.cast),
 field('Beschrijving',h('textarea',{name:'description',maxlength:10000,rows:4},t.description??''))];
}
export function readMetadata(v){
 const values={};
 for(const k of ['originalTitle','releaseDay','country','language','ageRating','director','description'])values[k]=v[k].trim()||null;
 for(const k of ['alternativeTitles','genres','cast'])values[k]=listValues(v[k]);
 for(const k of ['releaseYear','runtimeMinutes'])values[k]=v[k]===''?null:Number(v[k]);
 return values;
}
export const zone=()=>Intl.DateTimeFormat().resolvedOptions().timeZone;
export const watchLabel=r=>(r.voided?'Ingetrokken · ':'')+(r.effectiveAt??'Datum onbekend')+' · '+(r.durationMinutes===null?'Duur onbekend':r.durationMinutes+' min'+(r.durationSource==='estimate'?' (geschat)':''));
export const serviceField=(data,r=null)=>field('Werkelijk gebruikte kijkdienst',select('serviceId',[['','Dienst onbekend'],...serviceOptions(data,{includeArchived:r!==null})],r?.serviceId??''));
export const watchService=(data,r)=>watchLabel(r)+' · '+serviceLabel(data,r.serviceId);
// Without a record this is a new viewing, which cannot choose an archived service.
export function viewingFields(record,data){
 const r=record??{};
 return [r.datePrecision==='instant'?field('Exact kijktijdstip (UTC, ISO 8601)',h('input',{name:'instant',value:r.effectiveAt,required:true,autocomplete:'off'})):field('Kijkdatum (optioneel)',h('input',{name:'day',type:'date',max:localDay(),value:r.datePrecision==='day'?r.effectiveAt:''})),
 field('Kijktijd in minuten (optioneel)',h('input',{name:'minutes',type:'number',min:1,max:100000,step:1,value:r.durationMinutes??''})),
 field('Soort kijktijd',select('source',[['actual','Werkelijk'],['estimate','Geschat']],r.durationSource==='estimate'?'estimate':'actual')),serviceField(data,record)];
}
export function availabilityNotice(){return h('p',{class:'hint'},'Kijkdiensten hieronder zijn eigen registraties, geen bewijs van actueel streamingaanbod.');}
export async function seriesAction(ctx,cmd){
 try{await executeSeriesAction(ctx,cmd);ctx.toast('Opgeslagen.','ok');}catch(e){ctx.toast(e.message,'error');}
}
