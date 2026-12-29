import {h,formValues} from '../core/dom.js';
import {card,emptyState} from '../core/ui.js';
import {STATUS_LABELS,executeFilmAction,matchingFilms,normalizeTitle,releaseYear,listMedia,mediaFacets,isFinished} from '../domain/films.js';
import {executeServiceAction,serviceOptions,serviceLabel} from '../domain/services.js';
import {executeCommand} from '../domain/mutations.js';
import {renderTmdbLookup} from './tmdb-lookup.js';
import {cover} from './cover.js';
import {tile,tick,upNext,filmSub,iconButton} from './tiles.js';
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
// One hidden node holds the state of both screens, so a filter survives a visit elsewhere.
const readState=node=>node?JSON.parse(node.dataset.libraryState):{};
const stateNode=state=>h('div',{hidden:true,dataset:{libraryState:JSON.stringify(state)}});
export function captureLibraryState(root){
 const node=root.querySelector('[data-library-state]'),live=root.querySelector('[data-library]');
 if(!live)return node;
 const state=readState(node),find=x=>live.querySelector(x),detail=find('.film-detail');
 return stateNode({...state,collectionsOpen:find('#collection-manager').open,servicesOpen:find('#service-manager').open,
  [live.dataset.library]:{filter:formValues(find('.film-filters')),view:live.dataset.view,page:Number(find('.film-list').dataset.page),
   addOpen:!find('.library-add').hidden,filterOpen:!find('.library-filters').hidden,selected:detail?.dataset.filmDetail??detail?.dataset.seriesDetail}});
}
/** Put a title, or a filter, ready for the next visit to its screen. */
export function prepareLibrary(root,type,change){
 const node=captureLibraryState(root),state=readState(node);
 root.querySelector('[data-library-state]')?.remove();
 root.append(stateNode({...state,[type]:{...state[type],...change}}));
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
const KINDS={
 movie:{prefix:'film',one:'film',many:'films',views:[['list','Op de lijst'],['seen','Bekeken']],addTitle:'Film toevoegen',nameLabel:'Filmtitel',searchLabel:'Zoeken',results:'Filmresultaten',removed:'Verwijderde films',favorite:'Alleen favorieten',
  add:(ctx,title,allowDuplicate)=>executeFilmAction(ctx,{type:'addMovie',title,allowDuplicate}),matching:matchingFilms,idKey:'filmId',sorts:[['runtime','Kortste speelduur']]},
 series:{prefix:'series',one:'serie',many:'series',views:[['list','Kijklijst'],['seen','Bekeken']],addTitle:'Serie toevoegen',nameLabel:'Serietitel',searchLabel:'Series zoeken',results:'Serieresultaten',removed:'Verwijderde series',favorite:'Alleen favoriete series',
  add:(ctx,title,allowDuplicate)=>executeSeriesAction(ctx,{type:'addSeries',title,allowDuplicate}),matching:matchingSeries,idKey:'seriesId',sorts:[]}
};
// The filters as they are when nothing is chosen; "view" follows the two tabs.
const NO_FILTER={query:'',status:'view',sort:'title',priority:'all',rating:'all',genre:'all',year:'all',collection:'all',service:'all'};
const PLUS=['M12 5v14','M5 12h14'],SEARCH=['M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14Z','m20 20-4-4'];
/** The Films screen (type 'movie') or the Series screen (type 'series'). */
export function renderLibrary(root,ctx,type){
 // State exists only in the currently rendered screen, never in localStorage.
 const here=root.querySelector('[data-library]')?.dataset.library===type,state=readState(captureLibraryState(root)),old=state[type]??{},k=KINDS[type];
 // Coming from another screen shows the covers again, unless a title was asked for.
 const selected=here||old.focusDetail?old.selected:null;
 const data=ctx.data,titles=data.mediaTitles.filter(t=>t.type===type),initial={...NO_FILTER,...old.filter};
 let page=old.page??0,view=old.view??'list';
 const genres=[...new Map(titles.flatMap(t=>t.genres??[]).map(g=>[normalizeTitle(g),g])).entries()].sort((a,b)=>a[1].localeCompare(b[1],'nl'));
 const years=[...new Set(titles.map(releaseYear).filter(y=>y!==null))].sort((a,b)=>b-a).map(y=>[String(y),String(y)]);
 const add=form(k.prefix+'-add',[field(k.nameLabel,h('input',{name:'title',required:true,maxlength:500,autocomplete:'off'}))],k.addTitle,async v=>{
  const duplicate=k.matching(ctx.data,v.title).length>0;
  if(duplicate&&!ctx.confirm('Een '+k.one+' met deze titel bestaat al, mogelijk bij Verwijderd. Toch toevoegen?'))return false;
  return k.add(ctx,v.title,duplicate);
 },ctx);
 const clear=({keepSort=true}={})=>{for(const [name,value] of Object.entries(NO_FILTER))if(name!=='sort'||!keepSort)filters.elements[name].value=value;filters.elements.favorite.checked=filters.elements.removed.checked=false;page=0;renderRows();};
 const filters=h('form',{id:k.prefix+'-filters',class:'film-filters'},
  field(k.searchLabel,h('input',{name:'query',type:'search',value:initial.query,placeholder:'Zoek titel of alternatieve titel',autocomplete:'off'})),
  field('Status',select('status',[['view','Volgens tabblad'],['all','Alle statussen'],...options,['conflict','Conflict']],initial.status)),
  field('Sorteren',select('sort',[['title','Bezig eerst, dan A–Z'],['priority','Prioriteit'],['newest','Nieuwste'],['rating','Beoordeling'],['year','Releasejaar'],...k.sorts],initial.sort)),
  field('Prioriteit',select('priority',[['all','Alle prioriteiten'],...priorityOptions],initial.priority)),
  field('Beoordeling',select('rating',[['all','Alle beoordelingen'],['rated','Beoordeeld'],['unrated','Niet beoordeeld'],...ratingOptions.slice(1).map(([v,l])=>['score:'+v,l])],initial.rating)),
  field('Genre',select('genre',[['all','Alle genres'],['unknown','Genre onbekend'],...genres.map(([key,g])=>['genre:'+key,g])],initial.genre)),
  field('Releasejaar',select('year',[['all','Alle jaren'],['unknown','Jaar onbekend'],...years],initial.year)),
  field('Collectie',select('collection',[['all','Alle collecties'],...collectionOptions(data)],initial.collection)),
  field('Geregistreerd via',select('service',serviceFilterOptions(data),initial.service)),
  h('label',{class:'check'},h('input',{type:'checkbox',name:'favorite',checked:!!initial.favorite}),k.favorite),
  h('label',{class:'check'},h('input',{type:'checkbox',name:'removed',checked:!!initial.removed}),k.removed),
  button('Filters wissen',()=>clear({keepSort:false}),'btn btn-ghost'));
 const list=h('div',{id:k.prefix+'-list',class:'film-list cover-grid cover-grid-'+type,role:'region','aria-label':k.results,tabindex:'0'});
 const detail=h('div',{id:'film-detail'}),count=h('p',{class:'hint',role:'status'});
 const addPanel=h('div',{class:'library-add',id:k.prefix+'-add-panel',hidden:!old.addOpen},card(k.addTitle,add));
 const filterPanel=h('div',{class:'library-filters',id:k.prefix+'-filter-panel',hidden:!old.filterOpen},card('Zoeken en filteren',filters));
 const toggle=(label,paths,panel,field)=>{
  const el=iconButton(label,paths,()=>{panel.hidden=!panel.hidden;el.setAttribute('aria-expanded',String(!panel.hidden));if(!panel.hidden)field().focus();},{'aria-expanded':String(!panel.hidden),'aria-controls':panel.id,'data-toggle':panel.id});
  return el;
 };
 const filterButton=toggle('Zoeken en filteren',SEARCH,filterPanel,()=>filters.elements.query);
 const views=k.views.map(([id,label])=>h('button',{type:'button',dataset:{view:id},onClick:()=>{view=id;clear();}},label));
 const managers=card(null,renderCollectionManager(data,ctx,id=>{clear();filters.elements.collection.value=id;renderRows();list.scrollIntoView({block:'nearest'});},!!state.collectionsOpen),renderServiceManager(data,ctx,!!state.servicesOpen));
 const screen=h('div',{class:'library',dataset:{library:type}},
  h('div',{class:'library-browse'},
   h('div',{class:'library-bar'},h('div',{class:'view-switch',role:'group','aria-label':'Weergave'},views),filterButton,toggle(k.addTitle,PLUS,addPanel,()=>add.elements.title)),
   addPanel,filterPanel,count,list,managers),detail);
 function open(id,moveFocus=true){
  const t=ctx.data.mediaTitles.find(x=>x.id===id);if(!t){detail.replaceChildren();return;}
  const close=()=>{detail.replaceChildren();([...list.querySelectorAll('.film-row')].find(el=>el.dataset[k.idKey]===id)??filterButton).focus();};
  detail.replaceChildren(type==='series'?renderSeriesDetail(t,ctx,close):renderFilmDetail(t,ctx,close));
  detail.firstChild.prepend(cover(t.id,'cover detail-cover'));
  const heading=detail.querySelector('h2');heading.tabIndex=-1;
  if(moveFocus)heading.focus();
 }
 const facetLabels=new Map(['status','priority','rating','genre','year','collection','service'].map(name=>[name,[...filters.elements[name].options].map(o=>[o.value,o.textContent])]));
 function renderRows(){
  const v=formValues(filters),d=ctx.data,searching=!!v.favorite||!!v.removed||Object.entries(NO_FILTER).some(([name,value])=>name!=='sort'&&v[name].trim()!==value);
  // A search or a filter looks through every title, not only through the open tab.
  const criteria={...v,status:v.status==='view'?'all':v.status,favorite:!!v.favorite,removed:!!v.removed},facets=mediaFacets(d,criteria,type);
  const conflicts=new Set(d.historyConflicts.filter(c=>c.state==='open').map(c=>c.aggregateId)),ratings=new Map(d.ratings.filter(r=>r.cycleId===null).map(r=>[r.titleId,r.score]));
  let rows=listMedia(d,criteria,type);
  if(!searching)rows=rows.filter(t=>isFinished(t,conflicts)===(view==='seen'));
  if(v.sort==='title'){const busy=t=>t.status==='inProgress'&&!conflicts.has(t.id);rows=[...rows.filter(busy),...rows.filter(t=>!busy(t))];}
  for(const [name,labels] of facetLabels)for(const [i,[value,label]] of labels.entries())filters.elements[name].options[i].textContent=value==='view'?label:label+' ('+(facets[name].get(value)??0)+')';
  screen.dataset.view=view;for(const el of views)el.setAttribute('aria-pressed',String(!searching&&el.dataset.view===view));
  filterButton.toggleAttribute('data-active',searching);
  count.textContent=rows.length+' '+(rows.length===1?k.one:k.many)+(searching?' gevonden':'');
  page=clampPage(page,rows.length);list.dataset.page=String(page);
  const series=type==='series'?seriesProjectionIndex(d):null;
  const tiles=pageRows(rows,page).map(t=>{
   const next=series&&upNext(series,t),conflict=conflicts.has(t.id)||!!next?.progress.conflict;
   return tile(t,{open,conflict,rating:ratings.get(t.id)??null,sub:next?next.text:filmSub(t),dataset:{[k.idKey]:t.id},
    note:next&&!next.progress.conflict?next.progress.watchedKnown+' van '+next.progress.knownAired+' bekende verschenen afleveringen gezien':t.priority?'Prioriteit '+t.priority:null,
    action:next&&!conflict&&!isFinished(t,conflicts)?tick(root,ctx,t,next,d):null});
  });
  list.replaceChildren(...(rows.length?tiles:[searching||titles.some(t=>t.removedAt===null)?emptyState('Niets gevonden',searching?'Pas de filters aan.':'Kies het andere tabblad of voeg een '+k.one+' toe.'):emptyState('Nog geen titels','Voeg een '+k.one+' toe met de plusknop.')]),
   pager(rows.length,page,n=>{page=n;renderRows();list.focus();list.scrollIntoView({block:'start'});}));
 }
 filters.addEventListener('submit',e=>e.preventDefault());filters.addEventListener('input',e=>{if(e.target.name==='query'){page=0;renderRows();}});filters.addEventListener('change',e=>{if(e.target.name!=='query'){page=0;renderRows();}});
 if(old.focusDetail&&selected)view=isFinished(data.mediaTitles.find(t=>t.id===selected),new Set(data.historyConflicts.filter(c=>c.state==='open').map(c=>c.aggregateId)))?'seen':'list';
 root.replaceChildren(screen,stateNode({...state,[type]:{}}));renderRows();if(selected)open(selected,old.focusDetail===true);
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
