import {h,formValues} from '../core/dom.js';
import {card,emptyState} from '../core/ui.js';
import {STATUS_LABELS,executeFilmAction,matchingFilms,normalizeTitle,releaseYear,listMedia,mediaFacets,isFinished} from '../domain/films.js';
import {executeServiceAction,serviceOptions,serviceLabel} from '../domain/services.js';
import {action,button,collectionOptions,field,form,options,priorityOptions,ratingOptions,select} from './forms.js';
import {renderDetail,captureDrafts} from './detail.js';
import {tile,tick,upNext,filmSub,iconButton} from './tiles.js';
import {executeSeriesAction,matchingSeries,seriesProjectionIndex} from '../domain/series.js';
const PAGE_SIZE=40;
const clampPage=(page,total)=>Math.max(0,Math.min(Number.isInteger(page)?page:0,Math.ceil(total/PAGE_SIZE)-1));
const pageRows=(rows,page)=>rows.slice(page*PAGE_SIZE,(page+1)*PAGE_SIZE);
function pager(total,page,go){if(total<=PAGE_SIZE)return h('span',{hidden:true});return h('div',{class:'button-row',role:'group','aria-label':'Resultaatpagina'},h('button',{type:'button',class:'btn',disabled:page===0,onClick:()=>go(page-1)},'Vorige pagina'),h('span',{class:'hint',role:'status'},(page*PAGE_SIZE+1)+'–'+Math.min(total,(page+1)*PAGE_SIZE)+' van '+total),h('button',{type:'button',class:'btn',disabled:(page+1)*PAGE_SIZE>=total,onClick:()=>go(page+1)},'Volgende pagina'));}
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
   addOpen:!find('.library-add').hidden,filterOpen:!find('.library-filters').hidden,selected:detail?.dataset.filmDetail??detail?.dataset.seriesDetail,
   rows:[...(detail?.querySelectorAll('[data-row][open]')??[])].map(el=>el.dataset.row),moreOpen:detail?.querySelector('#detail-more').hidden===false}});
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
 let drafts=here?captureDrafts(root):[];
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
  // Open lines and unsaved text stay when a save draws the page again.
  detail.replaceChildren(renderDetail(root,ctx,t,close,here&&id===old.selected?{rows:old.rows,moreOpen:old.moreOpen,drafts}:{}));drafts=[];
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
