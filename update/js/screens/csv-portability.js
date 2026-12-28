import {h,saveFile} from '../core/dom.js';
import {card} from '../core/ui.js';
import {equal} from '../history/causality.js';
import {applyCommand} from '../domain/mutations.js';
import {parseCsv,suggestMapping,CSV_FIELDS,MAX_CSV_BYTES,encodeCatalogCsv,prepareCsvImport,discardCsvImport,commitCsvImport} from '../data/csv-portability.js';
const labels={title:'Titel',type:'Type',status:'Status',releaseYear:'Releasejaar',runtimeMinutes:'Speelduur (min)',rating:'Titelbeoordeling',priority:'Prioriteit',favorite:'Favoriet'};
const button=(text,onClick,props={})=>h('button',{type:'button',class:'btn',onClick,...props},text);
const field=(label,control)=>h('label',{class:'field'},h('span',{},label),control);
const select=(id,options,value)=>{const s=h('select',{id},options.map(([v,l])=>h('option',{value:v},l)));s.value=String(value);return s;};
export function renderCsvPortability(ctx){
 const host=h('div',{id:'csv-data',class:'stack'}),mappingPanel=h('div',{id:'csv-mapping',class:'stack'}),preview=h('div',{id:'csv-preview',class:'stack'}),status=h('p',{id:'csv-status',role:'status','aria-live':'polite'});
 const file=h('input',{id:'csv-file',type:'file',accept:'.csv,text/csv'}),delimiter=select('csv-delimiter',[[';','Puntkomma (;)'],[',','Komma (,)'],['\t','Tab'] ],';');
 let serial=0,parsed=null,current=null,session=null,listener,observer,timer,busy=false,expires=0,started=0;
 const ready=()=>host.isConnected&&!ctx.getExternalRequestSignal().aborted;
 function clearPreview(){if(current)discardCsvImport(current);current=null;preview.replaceChildren();}
 function clear(message=''){serial++;clearPreview();parsed=null;mappingPanel.replaceChildren();file.value='';document.removeEventListener('settings:open',onSettings);clearTimeout(timer);session?.removeEventListener('abort',listener);observer?.disconnect();session=null;status.textContent=message;}
 function valid(ticket){return serial===ticket&&host.isConnected&&session&&!session.aborted&&Date.now()>=started&&Date.now()<expires&&ctx.getExternalRequestSignal()===session;}
 const onSettings=()=>clear('CSV-voorbeeld gewist.');
 function arm(){session=ctx.getExternalRequestSignal();if(session.aborted)return false;started=Date.now();expires=started+5*60*1000;listener=()=>clear('CSV-voorbeeld gewist.');session.addEventListener('abort',listener,{once:true});observer=new MutationObserver(()=>{if(!host.isConnected)clear();});observer.observe(document.body,{childList:true,subtree:true});document.addEventListener('settings:open',onSettings);timer=setTimeout(()=>clear('CSV-voorbeeld verlopen.'),5*60*1000);return true;}
 function showMapping(ticket){
  const mapping=suggestMapping(parsed.header),controls=Object.fromEntries(CSV_FIELDS.map(k=>[k,select('csv-map-'+k,[[-1,'Niet importeren'],...parsed.header.map((name,i)=>[i,name])],mapping[k])]));
  const defaultType=select('csv-default-type',[['','Geen standaardtype'],['movie','Film'],['series','Serie']],'');
  const escaped=h('input',{id:'csv-escaped-title',type:'checkbox',checked:parsed.ownFormat,disabled:!parsed.ownFormat});
  function reset(){clearPreview();status.textContent='Kolommapping gewijzigd. Maak een nieuw voorbeeld.';}
  for(const el of [...Object.values(controls),defaultType,escaped])el.addEventListener('change',reset);
  const reviewBtn=button('Maak CSV-importvoorbeeld',()=>{
   if(!valid(ticket)||busy)return;clearPreview();
   try{
    const review=prepareCsvImport(ctx.data,parsed,Object.fromEntries(CSV_FIELDS.map(k=>[k,Number(controls[k].value)])),{defaultType:defaultType.value,escapedTitle:escaped.checked});
    current=review.handle;
    const commit=button('CSV importeren',async()=>{
     if(!valid(ticket)||busy||current!==review.handle)return;
     if(!ctx.confirm('De getoonde nieuwe titels toevoegen? '+review.skipped+' mogelijke duplicaten worden overgeslagen. Er worden geen kijkmomenten verzonnen. Historische dekking is vanaf import onzeker tot een nieuw bevestigd meetpunt.'))return;
     busy=true;commit.disabled=true;const handle=current;current=null;
     try{const result=await commitCsvImport(ctx,handle,{isCurrent:()=>valid(ticket)});if(result.changed)ctx.toast('CSV lokaal opgeslagen.','ok');else if(valid(ticket))clear('Geen nieuwe titels.');}
     catch{if(valid(ticket))clear('CSV-import niet bevestigd. Controleer kluis en opslagmelding.');}finally{busy=false;}
    },{id:'csv-commit',disabled:review.invalid>0||review.added===0});
    preview.replaceChildren(h('h3',{},'CSV-importvoorbeeld'),h('p',{id:'csv-counts'},review.added+' nieuw · '+review.skipped+' overgeslagen · '+review.invalid+' ongeldig'),
     h('p',{class:'hint'},'Status en rating zijn huidige observaties op importmoment. Geen kijkrondes, kijkmomenten of historische datums. Ongeldige rijen blokkeren de gehele import. Dubbelnamen worden niet automatisch gekoppeld of hersteld.'),
     h('div',{class:'analysis-table-wrap',role:'region',tabindex:'0','aria-label':'Importtabel, horizontaal verschuifbaar'},h('table',{class:'analysis-table'},h('thead',{},h('tr',{},['Rij','Titel','Type','Status','Jaar','Minuten','Rating','Prioriteit','Favoriet','Besluit'].map(x=>h('th',{scope:'col'},x)))),h('tbody',{},review.rows.map(r=>h('tr',{},h('th',{scope:'row'},r.row),...[r.value?.title??'—',r.value?.type??'—',r.value?.status??'—',r.value?.releaseYear??'—',r.value?.runtimeMinutes??'—',r.value?.rating??'—',r.value?.priority??'—',r.value?String(r.value.favorite):'—',r.reason].map(x=>h('td',{},x))))))),
     commit,button('CSV-voorbeeld wissen',()=>clear('CSV-voorbeeld gewist.')));
    status.textContent='CSV-voorbeeld gereed. Nog niets opgeslagen.';
   }catch(e){status.textContent=e.message;}
  });
  mappingPanel.replaceChildren(h('p',{},parsed.rows.length+' gegevensrijen. Koppel kolommen; niet gekoppelde kolommen worden niet geïmporteerd.'),...CSV_FIELDS.map(k=>field(labels[k],controls[k])),field('Standaardtype bij ontbrekend type',defaultType),h('label',{},escaped,' Eigen CSV-export: verwijder één tekstmarkering van titel'),reviewBtn,button('CSV sluiten',()=>clear('CSV-voorbeeld gewist.')));
 }
 file.addEventListener('change',async()=>{
  const selected=file.files?.[0];clear();if(!selected||!ready()||busy)return;
  if(selected.size>MAX_CSV_BYTES){status.textContent='CSV te groot (maximaal 1 MiB).';return;}
  if(!arm())return;const ticket=serial,sep=delimiter.value;
  try{const bytes=new Uint8Array(await selected.arrayBuffer());if(!valid(ticket))return;parsed=parseCsv(bytes,sep);showMapping(ticket);status.textContent='CSV lokaal gelezen. Controleer de kolommapping.';}
  catch(e){if(valid(ticket))clear(e.message);}
 });
 delimiter.addEventListener('change',()=>clear('Scheidingsteken gewijzigd. Kies het bestand opnieuw.'));
 host.append(h('p',{class:'hint'},'CSV wisselt maximaal 250 actieve titels uit, zonder volledige historie, UUID’s, notities of seizoenen. Gebruik JSON voor verliesvrije portabiliteit. Gebruik alleen eigen, toegestane gegevens; geen externe provider-ID’s.'),
  button('Bibliotheek CSV exporteren',async()=>{
   if(!ready()||busy)return;if(ctx.getStorageStatus().pending){status.textContent='Los eerst de opslagfout op.';return;}
   if(!ctx.confirm('Leesbare CSV exporteren? Iedereen met dit bestand kan de titels en geselecteerde persoonlijke gegevens lezen. CSV is geen back-up.'))return;
   if(!ready())return;try{await saveFile('films-series-backlog-bibliotheek.csv',encodeCatalogCsv(ctx.data),'text/csv;charset=utf-8');}catch(e){if(ready())status.textContent=e.message;}
  }),field('CSV-scheidingsteken',delimiter),field('CSV-bestand kiezen (max. 1 MiB)',file),status,mappingPanel,preview,
  h('p',{class:'hint'},'Na een lijstimport is eerdere dekking niet bewezen. Bevestig de actuele stand alleen na eigen controle. Dit herstelt geen ontbrekende historie.'),
  button('Actuele stand bevestigen',async()=>{
   if(!ready()||busy||ctx.getStorageStatus().pending)return;
   const signal=ctx.getExternalRequestSignal(),baseline=ctx.data;
   if(!ctx.confirm('Bevestig je dat de huidige bibliotheekstand volledig is gecontroleerd? Dit maakt een nieuw meetpunt, geen reconstructie van eerdere perioden.'))return;
   busy=true;clear();
   try{await ctx.update(draft=>{
    if(!host.isConnected||signal.aborted||ctx.getExternalRequestSignal()!==signal||ctx.getStorageStatus().pending||!equal(draft,baseline))throw Error('Sessie of gegevens gewijzigd.');
    return applyCommand(draft,{type:'reestablishCoverage',confirm:true}).data;
   });ctx.toast('Actuele stand bevestigd.','ok');}catch{if(ready())status.textContent='Meetpunt niet bevestigd. Controleer eventuele conflicten en opslagstatus.';}finally{busy=false;}
  }));
 return card('CSV-bibliotheekuitwisseling',host);
}
