import {h,formValues} from '../core/dom.js';
import {card,emptyState} from '../core/ui.js';
import {STATUS_LABELS,listFilms,executeFilmAction,matchingFilms,normalizeTitle,releaseYear,filmFacets,listMedia,mediaFacets} from '../domain/films.js';
import {executeServiceAction,serviceOptions,serviceLabel} from '../domain/services.js';
import {executeCommand} from '../domain/mutations.js';
import {renderTmdbLookup} from './tmdb-lookup.js';
import {executeSeriesAction,matchingSeries,seriesEpisodes,seriesProjectionIndex,seriesProgress,localDay} from '../domain/series.js';
const button=(text,fn,cls='btn')=>h('button',{type:'button',class:cls,onClick:fn},text);
const PAGE_SIZE=40;
const clampPage=(page,total)=>Math.max(0,Math.min(Number.isInteger(page)?page:0,Math.ceil(total/PAGE_SIZE)-1));
const pageRows=(rows,page)=>rows.slice(page*PAGE_SIZE,(page+1)*PAGE_SIZE);
function pager(total,page,go){if(total<=PAGE_SIZE)return h('span',{hidden:true});return h('div',{class:'button-row',role:'group','aria-label':'Resultaatpagina'},h('button',{type:'button',class:'btn',disabled:page===0,onClick:()=>go(page-1)},'Vorige pagina'),h('span',{class:'hint',role:'status'},(page*PAGE_SIZE+1)+'–'+Math.min(total,(page+1)*PAGE_SIZE)+' van '+total),h('button',{type:'button',class:'btn',disabled:(page+1)*PAGE_SIZE>=total,onClick:()=>go(page+1)},'Volgende pagina'));}
const field=(label,control)=>h('label',{class:'field'},h('span',{},label),control);
function select(name,options,value){const el=h('select',{name},options.map(([v,l])=>h('option',{value:v},l)));el.value=String(value);if(el.selectedIndex<0)el.selectedIndex=0;return el;}
function form(id,fields,label,submit,ctx){
 const status=h('p',{class:'form-error',role:'alert',hidden:true}),save=h('button',{type:'submit',class:'btn btn-primary'},label);
 const el=h('form',{id,class:'stack'},fields,status,save);
 el.addEventListener('submit',async e=>{e.preventDefault();if(save.disabled)return;save.disabled=true;status.hidden=true;
  try{const result=await submit(formValues(el));if(result!==false)ctx.toast('Opgeslagen.','ok');}
  catch(err){status.textContent=err.message;status.hidden=false;ctx.toast(err.message,'error');}
  finally{save.disabled=false;}
 });return el;
}
async function action(ctx,cmd){try{await executeFilmAction(ctx,cmd);ctx.toast('Opgeslagen.','ok');}catch(e){ctx.toast(e.message,'error');}}
const options=Object.entries(STATUS_LABELS);
const ratingOptions=[['','Niet beoordeeld'],...Array.from({length:21},(_,i)=>[String(i/2),String(i/2).replace('.',',')])];
const priorityOptions=Array.from({length:6},(_,i)=>[String(i),String(i)]);
const collectionOptions=d=>d.collections.filter(c=>c.archived!==true).sort((a,b)=>a.name.localeCompare(b.name,'nl')||a.id.localeCompare(b.id)).map(c=>[c.id,c.name]);
const textField=(label,name,value,maxlength=500)=>field(label,h('input',{name,value:value??'',maxlength,autocomplete:'off'}));
const listField=(label,name,values)=>textField(label,name,(values??[]).join('; '),10000);
const listValues=value=>[...new Map(String(value??'').split(';').map(s=>s.trim()).filter(Boolean).map(s=>[normalizeTitle(s),s])).values()];
function metadataFields(t){
 return [textField('Originele titel','originalTitle',t.originalTitle),listField('Alternatieve titels (gescheiden door ;)', 'alternativeTitles',t.alternativeTitles),
 field('Releasejaar',h('input',{name:'releaseYear',type:'number',min:1,max:9999,step:1,value:t.releaseYear??''})),
 field('Releasedatum',h('input',{name:'releaseDay',type:'date',value:t.releaseDay??''})),
 field('Speelduur in minuten',h('input',{name:'runtimeMinutes',type:'number',min:1,max:100000,step:1,value:t.runtimeMinutes??''})),
 listField('Genres (gescheiden door ;)','genres',t.genres),textField('Land','country',t.country),textField('Taal','language',t.language),textField('Leeftijdsclassificatie','ageRating',t.ageRating),
 textField('Regisseur','director',t.director),listField('Cast (gescheiden door ;)','cast',t.cast),
 field('Beschrijving',h('textarea',{name:'description',maxlength:10000,rows:4},t.description??''))];
}
function readMetadata(v){
 const values={};
 for(const k of ['originalTitle','releaseDay','country','language','ageRating','director','description'])values[k]=v[k].trim()||null;
 for(const k of ['alternativeTitles','genres','cast'])values[k]=listValues(v[k]);
 for(const k of ['releaseYear','runtimeMinutes'])values[k]=v[k]===''?null:Number(v[k]);
 return values;
}
const zone=()=>Intl.DateTimeFormat().resolvedOptions().timeZone;
const watchLabel=r=>(r.voided?'Ingetrokken · ':'')+(r.effectiveAt??'Datum onbekend')+' · '+(r.durationMinutes===null?'Duur onbekend':r.durationMinutes+' min'+(r.durationSource==='estimate'?' (geschat)':''));
const serviceField=(data,r=null)=>field('Werkelijk gebruikte kijkdienst',select('serviceId',[['','Dienst onbekend'],...serviceOptions(data,{includeArchived:r!==null})],r?.serviceId??''));
const watchService=(data,r)=>watchLabel(r)+' · '+serviceLabel(data,r.serviceId);
function viewingFields(r={},data){
 return [r.datePrecision==='instant'?field('Exact kijktijdstip (UTC, ISO 8601)',h('input',{name:'instant',value:r.effectiveAt,required:true,autocomplete:'off'})):field('Kijkdatum (optioneel)',h('input',{name:'day',type:'date',value:r.datePrecision==='day'?r.effectiveAt:''})),
 field('Kijktijd in minuten (optioneel)',h('input',{name:'minutes',type:'number',min:1,max:100000,step:1,value:r.durationMinutes??''})),
 field('Soort kijktijd',select('source',[['actual','Werkelijk'],['estimate','Geschat']],r.durationSource==='estimate'?'estimate':'actual')),serviceField(data,r)];
}
// Session-only DOM state: Core clears app-root on lock; no module-level title/query cache.
export function captureLibraryState(root){
 const old=root.querySelector('#film-filters');
 if(!old)return root.querySelector('[data-library-state]');
 return h('div',{hidden:true,dataset:{libraryState:JSON.stringify({filter:formValues(old),selected:root.querySelector('[data-film-detail]')?.dataset.filmDetail??root.querySelector('[data-series-detail]')?.dataset.seriesDetail,seriesFilter:root.querySelector('#series-filters')?formValues(root.querySelector('#series-filters')):{},scroll:root.querySelector('#film-list')?.scrollTop??0,seriesScroll:root.querySelector('#series-list')?.scrollTop??0,moviePage:Number(root.querySelector('#film-list')?.dataset.page??0),seriesPage:Number(root.querySelector('#series-list')?.dataset.page??0),collectionsOpen:root.querySelector('#collection-manager')?.open??false,servicesOpen:root.querySelector('#service-manager')?.open??false})}});
}
function renderCollectionManager(data,ctx,open,expanded){
 const create=form('collection-create',[field('Collectienaam',h('input',{name:'name',required:true,maxlength:500,autocomplete:'off'}))],'Collectie aanmaken',v=>executeFilmAction(ctx,{type:'createCollection',name:v.name}),ctx);
 const entries=[...data.collections].sort((a,b)=>Number(a.archived===true)-Number(b.archived===true)||a.name.localeCompare(b.name,'nl')||a.id.localeCompare(b.id));
 const rows=entries.map(c=>{
  const count=data.collectionMembers.filter(m=>m.collectionId===c.id&&m.active!==false).length;
  return h('section',{class:'stack collection-management-row',dataset:{collectionId:c.id}},
   h('h3',{},c.name),h('p',{class:'hint'},(c.archived===true?'Gearchiveerd':'Actief')+' · '+count+' gekoppelde titels'),
   c.archived===true?button('Collectie herstellen',()=>action(ctx,{type:'restoreCollection',collectionId:c.id})):
   [button('Collectie bekijken',()=>open(c.id)),
    form('collection-rename-'+c.id,[field('Nieuwe naam',h('input',{name:'name',required:true,maxlength:500,value:c.name}))],'Naam opslaan',v=>executeFilmAction(ctx,{type:'renameCollection',collectionId:c.id,name:v.name}),ctx),
    button('Collectie archiveren',()=>{if(ctx.confirm('Collectie archiveren? Films, lidmaatschappen en kijkgeschiedenis blijven behouden.'))return action(ctx,{type:'archiveCollection',collectionId:c.id});},'btn btn-danger')]);
 });
 return h('details',{id:'collection-manager',class:'stack',open:expanded},h('summary',{},'Collecties beheren'),create,
  rows.length?rows:h('p',{class:'hint'},'Nog geen collecties.'));
}
function renderServiceManager(data,ctx,expanded){
 const create=form('service-create',[field('Naam kijkdienst',h('input',{name:'name',required:true,maxlength:500,autocomplete:'off'})),field('Landcode (twee letters)',h('input',{name:'region',required:true,maxlength:2,pattern:'[A-Za-z]{2}',value:'NL',autocomplete:'off'})),h('label',{class:'check'},h('input',{type:'checkbox',name:'subscription'}),'Ik heb momenteel een abonnement')],'Kijkdienst toevoegen',v=>executeServiceAction(ctx,{type:'createService',name:v.name,region:v.region,subscription:!!v.subscription}),ctx);
 const entries=serviceOptions(data,{includeArchived:true}).map(([id,label])=>{
  const s=data.streamingServices.find(x=>x.id===id),count=data.watchRecords.filter(w=>w.serviceId===id&&!w.voided).length;
  return h('section',{class:'stack collection-management-row',dataset:{serviceId:id}},h('h3',{},label),
   h('p',{class:'hint'},(s.subscription?'Abonnement gemarkeerd':'Geen abonnement gemarkeerd')+' · '+count+' niet-ingetrokken registraties'),
   form('service-subscription-'+id,[h('label',{class:'check'},h('input',{type:'checkbox',name:'subscription',checked:s.subscription}),'Ik heb momenteel een abonnement')],'Abonnementsstatus opslaan',v=>executeServiceAction(ctx,{type:'changeServiceState',serviceId:id,subscription:!!v.subscription}),ctx),
   button(s.archived===true?'Kijkdienst herstellen':'Kijkdienst archiveren',async()=>{
    if(!ctx.confirm(s.archived===true?'Dienst opnieuw beschikbaar maken voor nieuwe registraties?':'Dienst archiveren? Eerdere kijkmomenten blijven behouden.'))return;
    try{await executeServiceAction(ctx,{type:'changeServiceState',serviceId:id,archived:s.archived!==true});ctx.toast('Opgeslagen.','ok');}catch(e){ctx.toast(e.message,'error');}
   }));
 });
 return h('details',{id:'service-manager',class:'stack',open:expanded},h('summary',{},'Kijkdiensten beheren'),
  h('p',{class:'hint'},'Eigen registraties, geen actuele streamingcatalogus. Naam en landcode horen bij de vaste dienstidentiteit. Bij een andere naam of regio: archiveer en voeg een nieuwe dienst toe; corrigeer desgewenst eerdere kijkmomenten afzonderlijk.'),create,
  entries.length?entries:h('p',{class:'hint'},'Nog geen kijkdiensten.'));
}
const serviceFilterOptions=data=>[['all','Alle kijkdiensten'],['unknown','Dienst onbekend'],...serviceOptions(data,{includeArchived:true})];
function availabilityNotice(){return h('p',{class:'hint'},'Kijkdiensten hieronder zijn eigen registraties, geen bewijs van actueel streamingaanbod.');}
export function renderLibrary(root,ctx){
 // State exists only in the currently rendered screen, never in localStorage.
 const stateNode=captureLibraryState(root),state=stateNode?JSON.parse(stateNode.dataset.libraryState):{},filter=state.filter??{};
 const selected=state.selected;
 const oldScroll=state.scroll??0;let moviePage=state.moviePage??0;
 const data=ctx.data,detail=h('div',{id:'film-detail'}),list=h('div',{id:'film-list',class:'film-list',role:'region','aria-label':'Filmresultaten',tabindex:'0'});
 const movieData=data.mediaTitles.filter(t=>t.type==='movie');
 const genres=[...new Map(movieData.flatMap(t=>t.genres??[]).map(g=>[normalizeTitle(g),g])).entries()].sort((a,b)=>a[1].localeCompare(b[1],'nl'));
 const years=[...new Set(movieData.map(releaseYear).filter(y=>y!==null))].sort((a,b)=>b-a).map(y=>[String(y),String(y)]);
 const add=form('film-add',[field('Filmtitel',h('input',{name:'title',required:true,maxlength:500,autocomplete:'off'}))],'Film toevoegen',async v=>{
  const duplicate=matchingFilms(ctx.data,v.title).length>0;
  if(duplicate&&!ctx.confirm('Een film met deze titel bestaat al, mogelijk bij Verwijderd. Toch toevoegen?'))return false;
  await executeFilmAction(ctx,{type:'addMovie',title:v.title,allowDuplicate:duplicate});
 },ctx);
 const filters=h('form',{id:'film-filters',class:'film-filters'},
  field('Zoeken',h('input',{name:'query',type:'search',value:filter.query??'',placeholder:'Zoek titel of alternatieve titel',autocomplete:'off'})),
  field('Status',select('status',[['all','Alle statussen'],...options,['conflict','Conflict']],filter.status??'all')),
  field('Sorteren',select('sort',[['title','Titel A–Z'],['priority','Prioriteit'],['newest','Nieuwste'],['rating','Beoordeling'],['year','Releasejaar'],['runtime','Kortste speelduur']],filter.sort??'title')),
  field('Prioriteit',select('priority',[['all','Alle prioriteiten'],...priorityOptions],filter.priority??'all')),
  field('Beoordeling',select('rating',[['all','Alle beoordelingen'],['rated','Beoordeeld'],['unrated','Niet beoordeeld'],...ratingOptions.slice(1).map(([v,l])=>['score:'+v,l])],filter.rating??'all')),
  field('Genre',select('genre',[['all','Alle genres'],['unknown','Genre onbekend'],...genres.map(([k,g])=>['genre:'+k,g])],filter.genre??'all')),
  field('Releasejaar',select('year',[['all','Alle jaren'],['unknown','Jaar onbekend'],...years],filter.year??'all')),
  field('Collectie',select('collection',[['all','Alle collecties'],...collectionOptions(data)],filter.collection??'all')),
  field('Geregistreerd via',select('service',serviceFilterOptions(data),filter.service??'all')),
  h('label',{class:'check'},h('input',{type:'checkbox',name:'favorite',checked:!!filter.favorite}),'Alleen favorieten'),
  h('label',{class:'check'},h('input',{type:'checkbox',name:'removed',checked:!!filter.removed}),'Verwijderde films'),
  button('Filters wissen',()=>{filters.reset();filters.elements.query.value='';filters.elements.status.value='all';filters.elements.sort.value='title';filters.elements.priority.value='all';filters.elements.rating.value='all';filters.elements.collection.value='all';filters.elements.service.value='all';filters.elements.genre.value='all';filters.elements.year.value='all';filters.elements.favorite.checked=false;filters.elements.removed.checked=false;moviePage=0;renderRows();},'btn btn-ghost'));
 function open(id,moveFocus=true){
  const t=ctx.data.mediaTitles.find(x=>x.id===id);if(!t){detail.replaceChildren();return;}
  const row=()=>[...root.querySelectorAll('[data-film-id],[data-series-id]')].find(el=>(el.dataset.filmId??el.dataset.seriesId)===id);
  const close=()=>{detail.replaceChildren();(row()??root.querySelector(t.type==='series'?'#series-filters [name=query]':'#film-filters [name=query]'))?.focus();};
  detail.replaceChildren(t.type==='series'?renderSeriesDetail(t,ctx,close):renderFilmDetail(t,ctx,close));
  const heading=detail.querySelector('h2');heading.tabIndex=-1;
  if(moveFocus)heading.focus();
 }
 const facetNames=['status','priority','rating','genre','year','collection','service'];
 const facetLabels=new Map(facetNames.map(name=>[name,[...filters.elements[name].options].map(o=>[o.value,o.textContent])]));
 function renderRows(){
  const v=formValues(filters),d=ctx.data,criteria={...v,favorite:!!v.favorite,removed:!!v.removed},rows=listFilms(d,criteria),facets=filmFacets(d,criteria);
  for(const [name,labels] of facetLabels)for(const [i,[value,label]] of labels.entries())filters.elements[name].options[i].textContent=label+' ('+(facets[name].get(value)??0)+')';
  moviePage=clampPage(moviePage,rows.length);list.dataset.page=String(moviePage);
  list.replaceChildren(h('p',{class:'hint',role:'status'},rows.length+' films'),...(rows.length?pageRows(rows,moviePage).map(t=>{
   const conflicts=d.historyConflicts.some(c=>c.aggregateId===t.id&&c.state==='open');
   const rating=d.ratings.find(r=>r.titleId===t.id&&r.cycleId===null)?.score??null;
   return h('button',{type:'button',class:'film-row',dataset:{filmId:t.id},onClick:()=>open(t.id)},
    h('span',{class:'film-poster-placeholder','aria-hidden':'true'},'▣'),
    h('span',{class:'film-row-main'},h('strong',{},t.title+(releaseYear(t)?' ('+releaseYear(t)+')':'')),h('span',{class:'hint'},[...(t.genres??[]),t.runtimeMinutes?t.runtimeMinutes+' min':null].filter(Boolean).join(' · ')),h('span',{class:'hint'},conflicts?'Conflict – status onzeker':STATUS_LABELS[t.status]+' · Prioriteit '+t.priority)),
    h('span',{class:'film-row-end'},t.favorite?h('span',{'aria-label':'Favoriet'},'★'):null,h('span',{'aria-label':rating===null?'Niet beoordeeld':'Beoordeling '+rating},rating===null?'—':String(rating))));
  }):[emptyState('Nog geen titels','Voeg een film toe of pas de filters aan.')]),pager(rows.length,moviePage,n=>{moviePage=n;renderRows();list.scrollTop=0;list.focus();}));
 }
 filters.addEventListener('submit',e=>e.preventDefault());filters.addEventListener('input',e=>{if(e.target.name==='query'){moviePage=0;renderRows();}});filters.addEventListener('change',e=>{if(e.target.name!=='query'){moviePage=0;renderRows();}});
 const series=renderSeriesLibrary(data,ctx,open,state.seriesFilter??{},state.seriesPage??0);
 const manager=renderCollectionManager(data,ctx,id=>{filters.elements.collection.value=id;moviePage=0;renderRows();series.selectCollection(id);list.scrollIntoView({block:'nearest'});},!!state.collectionsOpen);
 root.replaceChildren(card('Films toevoegen',add),card('Bibliotheek',filters,list),series.node,card('Collecties',manager),card('Kijkdiensten',renderServiceManager(data,ctx,!!state.servicesOpen)),detail);renderRows();list.scrollTop=oldScroll;root.querySelector('#series-list').scrollTop=state.seriesScroll??0;if(selected)open(selected,state.focusDetail===true);
}
function renderFilmDetail(t,ctx,close){
 const d=ctx.data,conflicts=d.historyConflicts.filter(c=>c.aggregateId===t.id&&c.state==='open'),removed=t.removedAt!==null;
 const rating=d.ratings.find(r=>r.titleId===t.id&&r.cycleId===null)?.score??null;
 const watches=d.watchRecords.filter(r=>r.titleId===t.id).sort((a,b)=>b.createdAt-a.createdAt);
 const content=[button('Detail sluiten',close,'btn btn-ghost'),h('h2',{},t.title),
 h('p',{class:'hint'},[t.originalTitle,releaseYear(t),t.runtimeMinutes?t.runtimeMinutes+' min':null,...(t.genres??[])].filter(Boolean).join(' · ')),
 t.description?h('p',{},t.description):null,availabilityNotice(),removed?null:renderTmdbLookup(t,ctx)];
 if(conflicts.length){
  content.push(h('p',{role:'alert',class:'form-error'},'Historisch conflict. Los dit eerst op; de weergegeven status is niet gezaghebbend.'));
  for(const c of conflicts.filter(c=>c.kind==='status'))for(const id of c.eventIds){const e=d.events.find(e=>e.id===id);content.push(button('Kies '+STATUS_LABELS[e.kind==='titleAdded'?'backlog':e.payload.status],async()=>{try{await executeCommand(ctx,{type:'resolveStatusConflict',conflictId:c.id,chosenEventId:id});ctx.toast('Conflict opgelost.','ok');}catch(e){ctx.toast(e.message,'error');}}));}
  for(const c of conflicts.filter(c=>c.kind==='duplicateWatch')){
   content.push(h('p',{},'Mogelijk dubbel geregistreerde kijkmomenten. Kies bewust welke registraties geldig blijven.'));
   content.push(button('Alle kijkmomenten behouden',()=>{if(ctx.confirm('Bevestig dat dit verschillende kijkmomenten zijn.'))return action(ctx,{type:'resolveMovieWatchConflict',conflictId:c.id,action:'keepAll'});}));
   for(const id of c.eventIds){
    const e=d.events.find(e=>e.id===id),r=d.watchRecords.find(r=>r.id===e?.entityId);
    if(r)content.push(button('Alleen dit moment behouden: '+watchService(d,r)+' · ronde '+(d.watchCycles.find(x=>x.id===r.cycleId)?.number??'—'),()=>{if(ctx.confirm('Andere mogelijke duplicaten intrekken? De historie blijft behouden.'))return action(ctx,{type:'resolveMovieWatchConflict',conflictId:c.id,action:'keepOne',chosenEventId:id});}));
   }
  }
 }else if(removed){
  content.push(h('p',{class:'hint'},'Logisch verwijderd. De kijkgeschiedenis blijft bewaard.'),button('Film herstellen',()=>action(ctx,{type:'restoreMovie',titleId:t.id}),'btn btn-primary'));
 }else{
  content.push(form('film-edit',[field('Titel wijzigen',h('input',{name:'title',value:t.title,required:true,maxlength:500})),field('Notities',h('textarea',{name:'notes',maxlength:10000,rows:3},t.notes)),h('label',{class:'check'},h('input',{type:'checkbox',name:'favorite',checked:t.favorite}),'Favoriet')],'Details opslaan',async v=>{
   const duplicate=normalizeTitle(v.title)!==normalizeTitle(t.title)&&matchingFilms(ctx.data,v.title,t.id).length>0;
   if(duplicate&&!ctx.confirm('Een andere film heeft deze titel. Toch wijzigen?'))return false;
   await executeFilmAction(ctx,{type:'editMovie',titleId:t.id,title:v.title,notes:v.notes,favorite:!!v.favorite,allowDuplicate:duplicate});
  },ctx));
  content.push(h('details',{class:'film-metadata'},h('summary',{},'Filmgegevens wijzigen'),
   form('film-metadata',metadataFields(t),'Filmgegevens opslaan',async v=>{
    const metadata=readMetadata(v);
    if(metadata.releaseDay&&metadata.releaseYear&&Number(metadata.releaseDay.slice(0,4))!==metadata.releaseYear)throw Error('Releasejaar en releasedatum komen niet overeen.');
    const previous=[t.title,t.originalTitle,...(t.alternativeTitles??[])].filter(Boolean).map(normalizeTitle);
    const duplicate=[metadata.originalTitle,...metadata.alternativeTitles].filter(Boolean).some(name=>!previous.includes(normalizeTitle(name))&&matchingFilms(ctx.data,name,t.id).length>0);
    if(duplicate&&!ctx.confirm('Een andere film gebruikt deze titel. Toch opslaan?'))return false;
    await executeFilmAction(ctx,{type:'editMovieMetadata',titleId:t.id,metadata,allowDuplicate:duplicate});
   },ctx)));
  content.push(form('film-status',[field('Filmstatus',select('status',options,t.status))],'Status opslaan',v=>executeFilmAction(ctx,{type:'setMovieStatus',titleId:t.id,status:v.status}),ctx),
   form('film-priority',[field('Prioriteit',select('priority',priorityOptions,t.priority))],'Prioriteit opslaan',v=>executeFilmAction(ctx,{type:'setMoviePriority',titleId:t.id,priority:Number(v.priority)}),ctx),
   form('film-rating',[field('Beoordeling',select('score',ratingOptions,rating??''))],'Beoordeling opslaan',v=>executeFilmAction(ctx,{type:'setMovieRating',titleId:t.id,score:v.score===''?null:Number(v.score)}),ctx),
   form('film-watch',[field('Kijkdatum (optioneel)',h('input',{name:'day',type:'date'})),field('Kijktijd in minuten (optioneel)',h('input',{name:'minutes',type:'number',min:1,max:100000,step:1})),field('Soort kijktijd',select('source',[['actual','Werkelijk'],['estimate','Geschat']],'actual')),serviceField(d),t.runtimeMinutes?h('label',{class:'check'},h('input',{type:'checkbox',name:'useRuntime',checked:true}),'Gebruik bij lege kijktijd '+t.runtimeMinutes+' min als schatting'):null],watches.some(r=>!r.voided)?'Opnieuw bekeken registreren':'Bekeken registreren',v=>executeFilmAction(ctx,{type:'logMovieWatch',titleId:t.id,day:v.day||null,timeZone:Intl.DateTimeFormat().resolvedOptions().timeZone,durationMinutes:v.minutes===''?null:Number(v.minutes),durationSource:v.source,useRuntime:!!v.useRuntime,serviceId:v.serviceId||null}),ctx),
   form('film-collection-existing',[field('Bestaande collectie',select('collectionId',[['','Kies een collectie'],...collectionOptions(d)],''))],'Aan collectie toevoegen',v=>{if(!v.collectionId)throw Error('Kies een collectie.');return executeFilmAction(ctx,{type:'addMovieToCollection',titleId:t.id,collectionId:v.collectionId});},ctx),
   form('film-collection-new',[field('Nieuwe collectie',h('input',{name:'name',required:true,maxlength:500}))],'Collectie maken en toevoegen',v=>executeFilmAction(ctx,{type:'addMovieToCollection',titleId:t.id,name:v.name}),ctx),
   button('Film verwijderen',()=>{if(ctx.confirm('Film uit bibliotheek verwijderen? Kijkgeschiedenis blijft behouden.'))return action(ctx,{type:'removeMovie',titleId:t.id});},'btn btn-danger'));
 }
 const memberships=d.collectionMembers.filter(m=>m.titleId===t.id&&m.active!==false);
 content.push(h('h3',{},'Collecties'),memberships.length?memberships.map(m=>h('div',{class:'film-membership'},h('span',{},d.collections.find(c=>c.id===m.collectionId).name+(d.collections.find(c=>c.id===m.collectionId).archived===true?' (gearchiveerd)':'')),
  !removed&&!conflicts.length&&d.collections.find(c=>c.id===m.collectionId).archived!==true?button('Uit collectie verwijderen',()=>{if(ctx.confirm('Film uit deze collectie halen? De film en historie blijven behouden.'))return action(ctx,{type:'removeMovieFromCollection',titleId:t.id,collectionId:m.collectionId});},'btn btn-small'):null)):h('p',{class:'hint'},'Geen collecties.'));
 content.push(h('h3',{},'Kijkmomenten'),watches.length?watches.map(r=>{
  const cycle=d.watchCycles.find(c=>c.id===r.cycleId);
  const editable=!removed&&!conflicts.length&&!r.voided;
  const score=d.ratings.find(x=>x.titleId===t.id&&x.cycleId===r.cycleId)?.score??null;
  return h('section',{class:'stack film-watch-row',dataset:{watchId:r.id}},
   h('p',{},'Ronde '+cycle.number+' · '+watchService(d,r)),
   h('p',{class:'hint'},'Beoordeling ronde: '+(score===null?'Niet beoordeeld':String(score).replace('.',','))),
   editable?h('details',{},h('summary',{},'Kijkmoment corrigeren'),
    form('film-correct-'+r.id,viewingFields(r,d),'Correctie opslaan',v=>executeFilmAction(ctx,{type:'correctMovieWatch',recordId:r.id,instant:v.instant,day:v.day||null,timeZone:v.day===r.effectiveAt&&r.datePrecision==='day'?r.timeZone:zone(),durationMinutes:v.minutes===''?null:Number(v.minutes),durationSource:v.source,serviceId:v.serviceId||null}),ctx)):null,
   editable?h('details',{},h('summary',{},'Kijkronde beoordelen'),form('film-cycle-rating-'+r.id,[field('Beoordeling ronde',select('score',ratingOptions,score??''))],'Beoordeling ronde opslaan',v=>executeFilmAction(ctx,{type:'setMovieRating',titleId:t.id,cycleId:r.cycleId,score:v.score===''?null:Number(v.score)}),ctx)):null,
   editable?button('Intrekken',()=>{if(ctx.confirm('Kijkmoment intrekken? Het oorspronkelijke event blijft bewaard.'))return action(ctx,{type:'voidMovieWatch',recordId:r.id});},'btn btn-small'):null);
 }):h('p',{class:'hint'},'Nog geen kijkmomenten.'));
 return h('section',{class:'card card-pad stack film-detail',dataset:{filmDetail:t.id}},content);
}

async function seriesAction(ctx,cmd){
 try{await executeSeriesAction(ctx,cmd);ctx.toast('Opgeslagen.','ok');}catch(e){ctx.toast(e.message,'error');}
}
function renderSeriesLibrary(data,ctx,open,previous,initialPage=0){
 let seriesPage=initialPage;
 const add=form('series-add',[field('Serietitel',h('input',{name:'title',required:true,maxlength:500,autocomplete:'off'}))],'Serie toevoegen',async v=>{
  const duplicate=matchingSeries(ctx.data,v.title).length>0;
  if(duplicate&&!ctx.confirm('Een serie met deze titel bestaat al, mogelijk verwijderd. Toch toevoegen?'))return false;
  return executeSeriesAction(ctx,{type:'addSeries',title:v.title,allowDuplicate:duplicate});
 },ctx);
 const list=h('div',{id:'series-list',class:'film-list',role:'region','aria-label':'Serieresultaten',tabindex:'0'});
 const seriesData=data.mediaTitles.filter(t=>t.type==='series');
 const genres=[...new Map(seriesData.flatMap(t=>t.genres??[]).map(g=>[normalizeTitle(g),g])).entries()].sort((a,b)=>a[1].localeCompare(b[1],'nl'));
 const years=[...new Set(seriesData.map(releaseYear).filter(y=>y!==null))].sort((a,b)=>b-a);
 const filters=h('form',{id:'series-filters',class:'film-filters'},
  field('Series zoeken',h('input',{name:'query',type:'search',value:previous.query??'',autocomplete:'off'})),
  field('Status serie',select('status',[['all','Alle statussen'],...options,['conflict','Conflict']],previous.status??'all')),
  field('Sorteren',select('sort',[['title','Titel A–Z'],['priority','Prioriteit'],['newest','Nieuwste'],['rating','Beoordeling'],['year','Releasejaar']],previous.sort??'title')),
  field('Prioriteit',select('priority',[['all','Alle prioriteiten'],...priorityOptions],previous.priority??'all')),
  field('Beoordeling',select('rating',[['all','Alle beoordelingen'],['rated','Beoordeeld'],['unrated','Niet beoordeeld'],...ratingOptions.slice(1).map(([v,l])=>['score:'+v,l])],previous.rating??'all')),
  field('Genre',select('genre',[['all','Alle genres'],['unknown','Genre onbekend'],...genres.map(([k,g])=>['genre:'+k,g])],previous.genre??'all')),
  field('Releasejaar',select('year',[['all','Alle jaren'],['unknown','Jaar onbekend'],...years.map(y=>[String(y),String(y)])],previous.year??'all')),
  field('Collectie',select('collection',[['all','Alle collecties'],...collectionOptions(data)],previous.collection??'all')),
  field('Geregistreerd via',select('service',serviceFilterOptions(data),previous.service??'all')),
  h('label',{class:'check'},h('input',{name:'favorite',type:'checkbox',checked:!!previous.favorite}),'Alleen favoriete series'),
  h('label',{class:'check'},h('input',{name:'removed',type:'checkbox',checked:!!previous.removed}),'Verwijderde series'),
  button('Seriefilters wissen',()=>{filters.reset();for(const k of ['status','priority','rating','genre','year','collection','service'])filters.elements[k].value='all';filters.elements.query.value='';filters.elements.sort.value='title';filters.elements.favorite.checked=false;filters.elements.removed.checked=false;seriesPage=0;render();},'btn btn-ghost'));
 const facetLabels=new Map(['status','priority','rating','genre','year','collection','service'].map(name=>[name,[...filters.elements[name].options].map(o=>[o.value,o.textContent])]));
 const render=()=>{
  const v=formValues(filters),d=ctx.data,seriesIndex=seriesProjectionIndex(d),criteria={...v,favorite:!!v.favorite,removed:!!v.removed},rows=listMedia(d,criteria,'series'),facets=mediaFacets(d,criteria,'series');
  for(const [name,labels] of facetLabels)for(const [i,[value,label]] of labels.entries())filters.elements[name].options[i].textContent=label+' ('+(facets[name].get(value)??0)+')';
  seriesPage=clampPage(seriesPage,rows.length);list.dataset.page=String(seriesPage);
  list.replaceChildren(h('p',{class:'hint',role:'status'},rows.length+' series'),...(rows.length?pageRows(rows,seriesPage).map(t=>{
   const p=seriesIndex.progress(t.id);
   return h('button',{type:'button',class:'film-row',dataset:{seriesId:t.id},onClick:()=>open(t.id)},
    h('span',{class:'film-poster-placeholder','aria-hidden':'true'},'▣'),h('span',{class:'film-row-main'},h('strong',{},t.title),h('span',{class:'hint'},p.conflict?'Historisch conflict':STATUS_LABELS[t.status]+' · '+p.watchedKnown+'/'+p.knownAired+' bekende verschenen afleveringen')),h('span',{class:'film-row-end'},t.favorite?h('span',{'aria-label':'Favoriet'},'★'):null));
  }):[h('p',{class:'hint'},'Geen series gevonden.')]),pager(rows.length,seriesPage,n=>{seriesPage=n;render();list.scrollTop=0;list.focus();}));
 };
 filters.addEventListener('submit',e=>e.preventDefault());filters.addEventListener('input',e=>{if(e.target.name==='query'){seriesPage=0;render();}});filters.addEventListener('change',e=>{if(e.target.name!=='query'){seriesPage=0;render();}});render();
 return {node:card('Series',add,filters,list),selectCollection:id=>{filters.elements.collection.value=id;seriesPage=0;render();}};
}
function renderSeriesDetail(t,ctx,close){
 const d=ctx.data,p=seriesProgress(d,t.id),seasons=d.seasons.filter(s=>s.titleId===t.id).sort((a,b)=>a.number-b.number),episodes=seriesEpisodes(d,t.id),day=localDay();
 const cycles=d.watchCycles.filter(c=>c.titleId===t.id).sort((a,b)=>b.number-a.number),active=cycles.find(c=>c.status==='active'),cycle=active??cycles[0],watches=d.watchRecords.filter(w=>w.titleId===t.id).sort((a,b)=>b.createdAt-a.createdAt);
 const seen=new Set(watches.filter(w=>w.cycleId===cycle?.id&&!w.voided).map(w=>w.episodeId));
 const conflicts=d.historyConflicts.filter(c=>c.aggregateId===t.id&&c.state==='open'),editable=t.removedAt===null&&!conflicts.length;
 const next=episodes.find(e=>e.id===p.nextEpisodeId);
 const epLabel=e=>e?(e.special?'Special ':'S'+e.seasonNumber+' · ')+(e.special?'':'A')+e.number+(e.label?' · '+e.label:''):'Onbekende aflevering';
 const parts=[button('Detail sluiten',close,'btn btn-ghost'),h('h2',{},t.title),h('p',{class:'hint'},'Kijkronde '+(p.cycleNumber??'nog niet gestart')),
  availabilityNotice(),t.removedAt===null?renderTmdbLookup(t,ctx):null,h('p',{id:'series-progress',role:'status'},p.conflict?'Voortgang onzeker – historisch conflict':p.watchedKnown+' van '+p.knownAired+' bekende verschenen reguliere afleveringen bekeken'),
  p.percent!==null?h('label',{class:'field'},h('span',{},'Bevestigde voortgang: '+Math.round(p.percent*10)/10+'%'),h('progress',{value:p.percent,max:100,'aria-label':'Bevestigde voortgang'})):null,
  h('p',{class:'hint'},(p.catalogComplete?'Catalogus bevestigd op '+p.confirmedDay:'Catalogusvolledigheid onbekend')+' · '+p.unknownRelease+' onbekende verschijningsdatum · '+p.future+' toekomstig · '+p.specials+' specials'),
  h('p',{id:'series-next'},p.conflict?'Volgende aflevering onzeker':next?'Volgende bekende aflevering: '+epLabel(next):p.catalogComplete?(p.upToDate?'Alle verschenen reguliere afleveringen bekeken.':'Geen bekende verschenen reguliere aflevering.'):'Geen bekende verschenen reguliere aflevering meer open. Volledigheid onbekend.')];
 if(conflicts.length){
  parts.push(h('p',{role:'alert',class:'form-error'},'Los het historische conflict op voordat je nieuwe kijkmomenten registreert.'));
  for(const c of conflicts.filter(c=>c.kind==='status'))for(const id of c.eventIds){
   const e=d.events.find(e=>e.id===id);
   parts.push(button('Kies '+STATUS_LABELS[e.kind==='titleAdded'?'backlog':e.payload.status],async()=>{try{await executeCommand(ctx,{type:'resolveStatusConflict',conflictId:c.id,chosenEventId:id});ctx.toast('Conflict opgelost.','ok');}catch(error){ctx.toast(error.message,'error');}}));
  }
  for(const c of conflicts.filter(c=>c.kind==='duplicateWatch')){
   parts.push(button('Alle kijkmomenten behouden',()=>{if(ctx.confirm('Bevestig dat dit verschillende kijkmomenten zijn.'))return seriesAction(ctx,{type:'resolveSeriesWatchConflict',conflictId:c.id,action:'keepAll'});}));
   for(const id of c.eventIds){const e=d.events.find(e=>e.id===id),w=watches.find(w=>w.id===e?.entityId);if(w)parts.push(button('Alleen behouden: '+epLabel(episodes.find(e=>e.id===w.episodeId))+' · '+watchService(d,w),()=>{if(ctx.confirm('Andere mogelijke duplicaten intrekken?'))return seriesAction(ctx,{type:'resolveSeriesWatchConflict',conflictId:c.id,action:'keepOne',chosenEventId:id});}));}
  }
 }else if(!editable){
  parts.push(h('p',{class:'hint'},'Logisch verwijderd. De kijkgeschiedenis blijft behouden.'),button('Serie herstellen',()=>seriesAction(ctx,{type:'restoreSeries',titleId:t.id}),'btn btn-primary'));
 }else{
  parts.push(form('series-edit',[field('Serietitel',h('input',{name:'title',value:t.title,required:true,maxlength:500})),field('Notities',h('textarea',{name:'notes',maxlength:10000,rows:3},t.notes)),h('label',{class:'check'},h('input',{type:'checkbox',name:'favorite',checked:t.favorite}),'Favoriet')],'Serie opslaan',v=>{
   const duplicate=normalizeTitle(v.title)!==normalizeTitle(t.title)&&matchingSeries(ctx.data,v.title,t.id).length>0;
   if(duplicate&&!ctx.confirm('Een andere serie heeft deze titel. Toch wijzigen?'))return false;
   return executeSeriesAction(ctx,{type:'editSeries',titleId:t.id,title:v.title,notes:v.notes,favorite:!!v.favorite,allowDuplicate:duplicate});
  },ctx),
  h('details',{},h('summary',{},'Seriegegevens wijzigen'),form('series-metadata',metadataFields(t),'Seriegegevens opslaan',v=>{
   const metadata=readMetadata(v);if(metadata.releaseDay&&metadata.releaseYear&&Number(metadata.releaseDay.slice(0,4))!==metadata.releaseYear)throw Error('Releasejaar en releasedatum komen niet overeen.');
   const previous=[t.title,t.originalTitle,...(t.alternativeTitles??[])].filter(Boolean).map(normalizeTitle),duplicate=[metadata.originalTitle,...metadata.alternativeTitles].filter(Boolean).some(name=>!previous.includes(normalizeTitle(name))&&matchingSeries(ctx.data,name,t.id).length>0);
   if(duplicate&&!ctx.confirm('Een andere serie gebruikt deze titel. Toch opslaan?'))return false;
   return executeSeriesAction(ctx,{type:'editSeriesMetadata',titleId:t.id,metadata,allowDuplicate:duplicate});
  },ctx)),
  form('series-status',[field('Seriestatus',select('status',options,t.status))],'Seriestatus opslaan',v=>executeSeriesAction(ctx,{type:'setSeriesStatus',titleId:t.id,status:v.status}),ctx),
  form('series-priority',[field('Prioriteit',select('priority',priorityOptions,t.priority))],'Prioriteit opslaan',v=>executeSeriesAction(ctx,{type:'setSeriesPriority',titleId:t.id,priority:Number(v.priority)}),ctx),
  form('series-rating',[field('Beoordeling serie',select('score',ratingOptions,d.ratings.find(r=>r.titleId===t.id&&r.cycleId===null)?.score??''))],'Seriebeoordeling opslaan',v=>executeSeriesAction(ctx,{type:'setSeriesRating',titleId:t.id,score:v.score===''?null:Number(v.score)}),ctx),
  form('series-collection-existing',[field('Bestaande collectie',select('collectionId',[['','Kies een collectie'],...collectionOptions(d)],''))],'Serie aan collectie toevoegen',v=>{if(!v.collectionId)throw Error('Kies een collectie.');return executeSeriesAction(ctx,{type:'addSeriesToCollection',titleId:t.id,collectionId:v.collectionId});},ctx),
  form('series-collection-new',[field('Nieuwe collectie',h('input',{name:'name',required:true,maxlength:500}))],'Collectie maken en serie toevoegen',v=>executeSeriesAction(ctx,{type:'addSeriesToCollection',titleId:t.id,name:v.name}),ctx),
  form('series-lifecycle',[field('Serielevenscyclus',select('state',[['unknown','Onbekend'],['ongoing','Doorlopend'],['ended','Beëindigd']],p.lifecycle))],'Levenscyclus opslaan',v=>executeSeriesAction(ctx,{type:'setSeriesLifecycle',titleId:t.id,state:v.state}),ctx),
  p.conflict&&!conflicts.length?h('p',{role:'alert'},'Tegenstrijdige catalogus- of levenscyclusverklaringen. Bevestig de actuele gegevens opnieuw.'):null,
  p.legacyCatalog?button('Bestaande catalogus observeren',()=>{if(ctx.confirm('Leg de huidige oudere catalogus nu vast, zonder een historische oorsprong te verzinnen?'))return seriesAction(ctx,{type:'observeLegacyCatalog',titleId:t.id,confirm:true});}):null,
  button('Catalogus bevestigen',()=>{if(ctx.confirm('Bevestig dat alle tot vandaag verschenen reguliere afleveringen bekend zijn.'))return seriesAction(ctx,{type:'confirmSeriesCatalog',titleId:t.id,timeZone:zone(),confirm:true});}),
  h('p',{id:'series-completion-state',class:'hint'},p.conflict?'Afronding onzeker':active?(p.upToDate?(p.lifecycle==='ongoing'?'Bijgewerkt – ronde blijft actief':p.lifecycle==='ended'&&!p.future?'Gereed om bewust te voltooien':'Alle verschenen afleveringen bekeken'):'Kijkronde actief'):cycle?'Kijkronde '+cycle.number+' afgesloten'+(p.upToDate?'':' – actuele volledigheid of voortgang onzeker'):'Nog geen kijkronde'),
  active&&p.upToDate&&p.lifecycle==='ended'&&!p.future?button('Kijkronde voltooien',()=>{if(ctx.confirm('Deze kijkronde bewust voltooien?'))return seriesAction(ctx,{type:'completeSeriesCycle',titleId:t.id,cycleId:active.id,timeZone:zone(),confirm:true});}):null,
  !active&&cycle?.status==='completed'?button('Kijkronde heropenen',()=>{if(ctx.confirm('De bestaande kijkronde hervatten? Eerdere afsluiting blijft bewaard.'))return seriesAction(ctx,{type:'reopenSeriesCycle',titleId:t.id,cycleId:cycle.id,confirm:true});}):null,
  !active?button(cycle?'Nieuwe kijkronde starten':'Kijkronde starten',()=>{if(!cycle||ctx.confirm('Bewust opnieuw kijken in een nieuwe ronde?'))return seriesAction(ctx,{type:'startSeriesCycle',titleId:t.id});}):null,
  form('series-season-add',[field('Seizoensnummer',h('input',{name:'number',type:'number',min:0,max:100000,step:1,required:true})),textField('Seizoensnaam (optioneel)','label',''),h('label',{class:'check'},h('input',{type:'checkbox',name:'special'}),'Specials')],'Seizoen toevoegen',v=>executeSeriesAction(ctx,{type:'addSeriesSeason',titleId:t.id,number:Number(v.number),label:v.label,special:!!v.special}),ctx));
 }
 const memberships=d.collectionMembers.filter(m=>m.titleId===t.id&&m.active!==false);
 parts.push(h('h3',{},'Collecties'),memberships.length?memberships.map(m=>{const c=d.collections.find(c=>c.id===m.collectionId);return h('div',{class:'film-membership'},h('span',{},c.name+(c.archived===true?' (gearchiveerd)':'')),editable&&c.archived!==true?button('Serie uit collectie verwijderen',()=>{if(ctx.confirm('Serie uit collectie halen? Historie blijft behouden.'))return seriesAction(ctx,{type:'removeSeriesFromCollection',titleId:t.id,collectionId:c.id});}):null);}):h('p',{class:'hint'},'Geen collecties.'));
 for(const s of seasons){
  const eps=episodes.filter(e=>e.seasonId===s.id);
  parts.push(h('section',{class:'stack series-season',dataset:{seasonId:s.id}},h('h3',{},(s.special?'Specials · ':'Seizoen ')+s.number+(s.label?' · '+s.label:'')+(s.archived===true?' (gearchiveerd)':'')),
   editable&&s.catalogVersion===1?h('details',{},h('summary',{},'Seizoen corrigeren'),form('series-season-edit-'+s.id,[field('Seizoensnummer',h('input',{name:'number',type:'number',min:0,max:100000,step:1,required:true,value:s.number})),textField('Seizoensnaam','label',s.label),h('label',{class:'check'},h('input',{type:'checkbox',name:'special',checked:s.special}),'Specials')],'Seizoen opslaan',v=>executeSeriesAction(ctx,{type:'correctSeriesSeason',titleId:t.id,seasonId:s.id,number:Number(v.number),label:v.label,special:!!v.special}),ctx),
    button(s.archived===true?'Seizoen herstellen':'Seizoen archiveren',()=>{if(ctx.confirm('Seizoenstatus wijzigen? Kijkmomenten blijven behouden.'))return seriesAction(ctx,{type:'correctSeriesSeason',titleId:t.id,seasonId:s.id,archived:s.archived!==true});})):null,
   eps.length?eps.map(e=>h('section',{class:'stack series-episode',dataset:{episodeId:e.id}},
    h('p',{class:'hint'},epLabel(e)+' · '+(e.releaseDay??'Verschijningsdatum onbekend')+' · '+(e.runtimeMinutes===null?'Duur onbekend':e.runtimeMinutes+' min')+(seen.has(e.id)?' · Bekeken in deze ronde':'')+(e.archived===true||e.seasonArchived?' · Gearchiveerd':'')),
    editable&&e.catalogVersion===1&&!e.seasonArchived?h('details',{},h('summary',{},'Aflevering corrigeren'),form('series-episode-edit-'+e.id,[field('Afleveringsnummer',h('input',{name:'number',type:'number',min:1,max:100000,step:1,required:true,value:e.number})),textField('Afleveringstitel','label',e.label),field('Verschijningsdatum',h('input',{name:'releaseDay',type:'date',value:e.releaseDay??''})),field('Speelduur (minuten)',h('input',{name:'runtimeMinutes',type:'number',min:1,max:100000,step:1,value:e.runtimeMinutes??''}))],'Aflevering opslaan',v=>executeSeriesAction(ctx,{type:'correctSeriesEpisode',titleId:t.id,episodeId:e.id,number:Number(v.number),label:v.label,releaseDay:v.releaseDay||null,runtimeMinutes:v.runtimeMinutes===''?null:Number(v.runtimeMinutes)}),ctx),
     button(e.archived===true?'Aflevering herstellen':'Aflevering archiveren',()=>{if(ctx.confirm('Afleveringstatus wijzigen? Kijkmomenten blijven behouden.'))return seriesAction(ctx,{type:'correctSeriesEpisode',titleId:t.id,episodeId:e.id,archived:e.archived!==true});})):null)):h('p',{class:'hint'},'Nog geen afleveringen.'),
   editable&&s.archived!==true?form('series-episode-add-'+s.id,[field('Afleveringsnummer',h('input',{name:'number',type:'number',min:1,max:100000,step:1,required:true})),textField('Afleveringstitel (optioneel)','label',''),field('Verschijningsdatum (optioneel)',h('input',{name:'releaseDay',type:'date'})),field('Speelduur (minuten, optioneel)',h('input',{name:'runtimeMinutes',type:'number',min:1,max:100000,step:1}))],'Aflevering toevoegen',v=>executeSeriesAction(ctx,{type:'addSeriesEpisode',titleId:t.id,seasonId:s.id,number:Number(v.number),label:v.label,releaseDay:v.releaseDay||null,runtimeMinutes:v.runtimeMinutes===''?null:Number(v.runtimeMinutes)}),ctx):null));
 }
 if(editable&&(active||cycles.length===0)){
  const available=episodes.filter(e=>e.archived!==true&&!e.seasonArchived&&(e.releaseDay===null||e.releaseDay<=day)),unseen=available.filter(e=>!seen.has(e.id));
  const common=[serviceField(d),field('Kijkdatum (optioneel)',h('input',{name:'day',type:'date',max:day})),h('label',{class:'check'},h('input',{type:'checkbox',name:'useRuntime'}),'Bekende speelduur als schatting gebruiken')];
  if(unseen.length)parts.push(form('series-bulk-watch',[
   h('p',{class:'hint'},'Selecteer een of meer afleveringen. Lege kijkdatum blijft onbekend.'),
   ...unseen.map(e=>h('label',{class:'check'},h('input',{type:'checkbox',name:'episode-'+e.id}),epLabel(e)+(e.releaseDay===null?' (verschijningsdatum onbekend)':''))),
   ...common],'Geselecteerde afleveringen registreren',v=>executeSeriesAction(ctx,{type:'logEpisodes',titleId:t.id,cycleId:active?.id??null,episodeIds:unseen.filter(e=>v['episode-'+e.id]).map(e=>e.id),day:v.day||null,timeZone:zone(),useRuntime:!!v.useRuntime,serviceId:v.serviceId||null}),ctx));
  if(available.length)parts.push(form('series-single-watch',[field('Aflevering',select('episodeId',[['','Kies een aflevering'],...available.map(e=>[e.id,epLabel(e)])],'')),field('Kijkdatum (optioneel)',h('input',{name:'day',type:'date',max:day})),field('Kijktijd (minuten, optioneel)',h('input',{name:'minutes',type:'number',min:1,max:100000,step:1})),field('Soort kijktijd',select('source',[['actual','Werkelijk'],['estimate','Geschat']],'actual')),serviceField(d),h('label',{class:'check'},h('input',{type:'checkbox',name:'useRuntime'}),'Gebruik bekende speelduur als schatting bij lege kijktijd')],'Kijkmoment registreren',v=>{
   if(!v.episodeId)throw Error('Kies een aflevering.');
   const repeat=seen.has(v.episodeId);
   if(repeat&&!ctx.confirm('Deze aflevering is al bekeken in deze ronde. Een afzonderlijke herhaalde kijkbeurt registreren?'))return false;
   return executeSeriesAction(ctx,{type:'logEpisodes',titleId:t.id,cycleId:active?.id??null,episodeIds:[v.episodeId],repeat,day:v.day||null,timeZone:zone(),durationMinutes:v.minutes===''?null:Number(v.minutes),durationSource:v.source,useRuntime:!!v.useRuntime,serviceId:v.serviceId||null});
  },ctx));
 }
 parts.push(h('h3',{},'Kijkrondes'),cycles.length?cycles.map(c=>{
  const cp=seriesProgress(d,t.id,{cycleId:c.id,day}),score=d.ratings.find(r=>r.titleId===t.id&&r.cycleId===c.id)?.score??null;
  const transitions=d.events.filter(e=>e.watchCycleId===c.id&&['seriesCycleCompleted','watchCycleReopened','watchCycleCompleted'].includes(e.kind)).sort((a,b)=>a.createdAt-b.createdAt||a.id.localeCompare(b.id));
  return h('section',{class:'stack film-watch-row',dataset:{seriesCycleId:c.id}},h('p',{},'Ronde '+c.number+' · '+(c.status==='active'?'Actief':'Afgesloten')),
   h('p',{class:'hint'},(cp.conflict?'Voortgang onzeker':cp.watchedKnown+' van '+cp.knownAired+' bekende verschenen reguliere afleveringen')+' · '+(score===null?'Niet beoordeeld':'Beoordeling '+score)),
   transitions.map(e=>h('p',{class:'hint'},(e.kind==='watchCycleReopened'?'Heropend':e.kind==='seriesCycleCompleted'?'Voltooid op bevestigde catalogus ('+e.payload.episodeIds.length+' afleveringen)':'Eerdere afsluiting zonder D16-bewijs')+' · '+e.recordedAt)),
   editable?form('series-cycle-rating-'+c.id,[field('Beoordeling ronde',select('score',ratingOptions,score??''))],'Rondebeoordeling opslaan',v=>executeSeriesAction(ctx,{type:'setSeriesRating',titleId:t.id,cycleId:c.id,score:v.score===''?null:Number(v.score)}),ctx):null);
 }):h('p',{class:'hint'},'Nog geen kijkrondes.'));
 parts.push(h('h3',{},'Kijkmomenten'),watches.length?watches.map(w=>{
  const e=episodes.find(e=>e.id===w.episodeId),c=cycles.find(c=>c.id===w.cycleId);
  return h('section',{class:'stack film-watch-row',dataset:{seriesWatchId:w.id}},h('p',{},'Ronde '+c.number+' · '+epLabel(e)+' · '+watchService(d,w)),editable&&!w.voided?h('details',{},h('summary',{},'Kijkmoment corrigeren'),form('series-correct-'+w.id,viewingFields(w,d),'Correctie opslaan',v=>executeSeriesAction(ctx,{type:'correctEpisodeWatch',recordId:w.id,instant:v.instant,day:v.day||null,timeZone:v.day===w.effectiveAt&&w.datePrecision==='day'?w.timeZone:zone(),durationMinutes:v.minutes===''?null:Number(v.minutes),durationSource:v.source,serviceId:v.serviceId||null}),ctx)):null,
   editable&&!w.voided?button('Kijkmoment intrekken',()=>{if(ctx.confirm('Kijkmoment intrekken? De historie blijft behouden.'))return seriesAction(ctx,{type:'voidEpisodeWatch',recordId:w.id});},'btn btn-small'):null);
 }):h('p',{class:'hint'},'Nog geen kijkmomenten.'),editable?button('Serie verwijderen',()=>{if(ctx.confirm('Serie logisch verwijderen? Kijkgeschiedenis blijft behouden.'))return seriesAction(ctx,{type:'removeSeries',titleId:t.id});},'btn btn-danger'):null);
 return h('section',{class:'card card-pad stack film-detail',dataset:{seriesDetail:t.id}},parts);
}
