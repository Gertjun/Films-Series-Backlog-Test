// The page of one film or series: picture, what to do next, and everything that
// is needed less often behind one button. Forms save through the domain actions.
import {h} from '../core/dom.js';
import {icon} from '../core/nav.js';
import {STATUS_LABELS,executeFilmAction,matchingFilms,normalizeTitle,releaseYear} from '../domain/films.js';
import {executeCommand} from '../domain/mutations.js';
import {executeSeriesAction,matchingSeries,seriesEpisodes,seriesProgress,localDay} from '../domain/series.js';
import {action,availabilityNotice,button,collectionOptions,field,form,metadataFields,options,priorityOptions,ratingOptions,readMetadata,select,seriesAction,serviceField,textField,viewingFields,watchService,zone} from './forms.js';
import {cover} from './cover.js';
import {renderTmdbLookup} from './tmdb-lookup.js';
import {CHECK,iconButton,once,tick} from './tiles.js';

const BACK=['m15 5-7 7 7 7'],STAR=['m12 4 2.5 5 5.5.8-4 3.9.9 5.5L12 16.6 7.1 19.2l.9-5.5-4-3.9 5.5-.8L12 4Z'],DOTS=['M5 12h.01','M12 12h.01','M19 12h.01'];
const number=n=>String(n).replace('.',',');
const date=day=>new Date(day+'T12:00:00Z').toLocaleDateString('nl-NL',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
const hint=text=>h('p',{class:'hint'},text);
// One line that opens in place. The open lines survive a save, see library.js.
const row=(key,label,value,...content)=>h('details',{class:'detail-row',dataset:{row:key}},h('summary',{},h('span',{},label),h('span',{class:'detail-value'},value)),h('div',{class:'stack'},content));
const KIND={
 movie:{prefix:'film',name:'Film',run:executeFilmAction,act:action,matching:matchingFilms,edit:'editMovie',metadata:'editMovieMetadata',status:'setMovieStatus',priority:'setMoviePriority',rating:'setMovieRating',remove:'removeMovie',restore:'restoreMovie',
  collect:'addMovieToCollection',uncollect:'removeMovieFromCollection',conflict:'resolveMovieWatchConflict',correct:'correctMovieWatch',void:'voidMovieWatch',
  text:{edit:'Details opslaan',metadata:'Filmgegevens opslaan',status:'Status opslaan',rating:'Beoordeling opslaan',addTo:'Aan collectie toevoegen',newIn:'Collectie maken en toevoegen',takeOut:'Uit collectie verwijderen',void:'Intrekken'}},
 series:{prefix:'series',name:'Serie',run:executeSeriesAction,act:seriesAction,matching:matchingSeries,edit:'editSeries',metadata:'editSeriesMetadata',status:'setSeriesStatus',priority:'setSeriesPriority',rating:'setSeriesRating',remove:'removeSeries',restore:'restoreSeries',
  collect:'addSeriesToCollection',uncollect:'removeSeriesFromCollection',conflict:'resolveSeriesWatchConflict',correct:'correctEpisodeWatch',void:'voidEpisodeWatch',
  text:{edit:'Serie opslaan',metadata:'Seriegegevens opslaan',status:'Seriestatus opslaan',rating:'Seriebeoordeling opslaan',addTo:'Serie aan collectie toevoegen',newIn:'Collectie maken en serie toevoegen',takeOut:'Serie uit collectie verwijderen',void:'Kijkmoment intrekken'}}
};

export function renderDetail(root,ctx,t,close,{rows:opened=[],moreOpen=false,drafts=[]}={}){
 const k=KIND[t.type],d=ctx.data,isSeries=t.type==='series',removed=t.removedAt!==null;
 const conflicts=d.historyConflicts.filter(c=>c.aggregateId===t.id&&c.state==='open'),editable=!removed&&!conflicts.length;
 const watches=d.watchRecords.filter(w=>w.titleId===t.id).sort((a,b)=>b.createdAt-a.createdAt),valid=watches.filter(w=>!w.voided).length;
 const own={t,k,ctx,d,root,editable,removed,conflicts,watches,score:(cycleId=null)=>d.ratings.find(r=>r.titleId===t.id&&r.cycleId===cycleId)?.score??null};
 const run=(type,values={})=>k.run(ctx,{type:k[type],titleId:t.id,...values}),act=(type,values={})=>k.act(ctx,{type:k[type],titleId:t.id,...values});
 const show=isSeries?seriesParts(own):filmParts(own),rating=own.score();
 const rows={
  status:editable?row('status','Status',STATUS_LABELS[t.status],form(k.prefix+'-status',[field(k.name+'status',select('status',options,t.status))],k.text.status,v=>run('status',{status:v.status}),ctx)):null,
  rating:editable?row('rating','Mijn cijfer',rating===null?'Nog geen':number(rating),form(k.prefix+'-rating',[field('Beoordeling',select('score',ratingOptions,rating??''))],k.text.rating,v=>run('rating',{score:v.score===''?null:Number(v.score)}),ctx)):null,
  notes:editable?row('notes','Titel en notitie',t.notes?'Ingevuld':'Geen notitie',editForm(own,run)):null,
  watches:row('watches','Kijkmomenten',valid?String(valid):'Nog geen',watches.length?watches.map(w=>show.watch(w)):hint('Nog geen kijkmomenten.'),availabilityNotice()),
  priority:editable?row('priority','Prioriteit',String(t.priority),form(k.prefix+'-priority',[field('Prioriteit',select('priority',priorityOptions,t.priority))],'Prioriteit opslaan',v=>run('priority',{priority:Number(v.priority)}),ctx)):null,
  collections:collectionsRow(own,run,act),
  metadata:editable?row('metadata','Gegevens wijzigen','',metadataForm(own,run)):null
 };
 const more=h('div',{id:'detail-more',class:'detail-rows',hidden:!moreOpen},isSeries?[rows.rating,rows.notes,rows.watches]:null,show.log,rows.priority,rows.collections,rows.metadata,show.manage,
  removed?null:renderTmdbLookup(t,ctx),editable?button(k.name+' verwijderen',()=>{if(ctx.confirm(k.name+' uit de bibliotheek verwijderen? De kijkgeschiedenis blijft behouden.'))return act('remove');},'btn btn-danger'):null);
 const showMore=open=>{more.hidden=!open;dots.setAttribute('aria-expanded',String(open));};
 const dots=iconButton('Meer',DOTS,()=>{showMore(more.hidden);if(!more.hidden)more.scrollIntoView({block:'start'});},{class:'icon-btn detail-dots','aria-expanded':String(moreOpen),'aria-controls':'detail-more','data-toggle':'detail-more'});
 const page=h('section',{class:'stack film-detail',dataset:isSeries?{seriesDetail:t.id}:{filmDetail:t.id}},
  h('div',{class:'detail-hero'},iconButton('Detail sluiten',BACK,close),cover(t.id,'cover detail-cover'),
   editable?iconButton('Favoriet',STAR,()=>act('edit',{title:t.title,notes:t.notes,favorite:!t.favorite}),{class:'icon-btn detail-star','aria-pressed':String(t.favorite)}):h('span',{})),
  h('div',{class:'detail-title'},h('h2',{},t.title),hint([t.originalTitle,releaseYear(t),t.runtimeMinutes?t.runtimeMinutes+' min':null,...(t.genres??[]).slice(0,3),show.facts].filter(Boolean).join(' · '))),
  conflicts.length?h('div',{class:'notice',role:'alert'},conflictParts(own,act,show.name)):null,
  removed&&!conflicts.length?h('div',{class:'notice'},h('p',{},'Verwijderd uit de bibliotheek. De kijkgeschiedenis blijft bewaard.'),button(k.name+' herstellen',()=>act('restore'),'btn btn-primary')):null,
  h('div',{class:'detail-actions'},show.main??(isSeries?rows.status:null),dots),show.body,
  t.description?h('p',{class:'detail-description'},t.description):null,
  isSeries?null:h('div',{class:'detail-rows'},rows.status,rows.rating,rows.notes,rows.watches),more);
 for(const el of page.querySelectorAll('[data-row]'))el.open=opened.includes(el.dataset.row);
 for(const el of controls(page))drawn.set(el,valueOf(el));
 restoreDrafts(page,drafts);
 return page;
}

// Every save draws the page again. What the user typed in another form and did
// not save yet is carried over, in memory only and for the same title.
const drawn=new WeakMap();
const controls=page=>page.querySelectorAll('form[id] :is(input,select,textarea)[name]');
const valueOf=el=>el.type==='checkbox'?el.checked:el.value;
export function captureDrafts(root){
 return [...controls(root.querySelector('.film-detail')??document.createElement('div'))].filter(el=>drawn.has(el)&&valueOf(el)!==drawn.get(el)&&!el.form.querySelector('[type=submit]').disabled)
  .map(el=>({form:el.form.id,name:el.name,value:valueOf(el),from:drawn.get(el)}));
}
function restoreDrafts(page,drafts){
 for(const draft of drafts){
  const el=[...controls(page)].find(x=>x.form.id===draft.form&&x.name===draft.name);
  if(!el)continue;
  // Another device may have changed the same field in the meantime: say so.
  if(valueOf(el)!==draft.from&&valueOf(el)!==draft.value)el.closest('.field,.check').after(hint('Dit veld is intussen gewijzigd. Opslaan vervangt de nieuwe waarde door die van jou.'));
  if(el.type==='checkbox')el.checked=draft.value;else el.value=draft.value;
  // Keep comparing with what the user started from, so the notice stays too.
  drawn.set(el,draft.from);
  for(let box=el.closest('details');box;box=box.parentElement.closest('details'))box.open=true;
 }
}

function editForm({t,k,ctx},run){
 return form(k.prefix+'-edit',[field('Titel',h('input',{name:'title',value:t.title,required:true,maxlength:500})),field('Notities',h('textarea',{name:'notes',maxlength:10000,rows:3},t.notes)),h('label',{class:'check'},h('input',{type:'checkbox',name:'favorite',checked:t.favorite}),'Favoriet')],k.text.edit,async v=>{
  const duplicate=normalizeTitle(v.title)!==normalizeTitle(t.title)&&k.matching(ctx.data,v.title,t.id).length>0;
  if(duplicate&&!ctx.confirm('Een andere '+k.name.toLowerCase()+' heeft deze titel. Toch wijzigen?'))return false;
  return run('edit',{title:v.title,notes:v.notes,favorite:!!v.favorite,allowDuplicate:duplicate});
 },ctx);
}
function metadataForm({t,k,ctx},run){
 return form(k.prefix+'-metadata',metadataFields(t),k.text.metadata,async v=>{
  const metadata=readMetadata(v);
  if(metadata.releaseDay&&metadata.releaseYear&&Number(metadata.releaseDay.slice(0,4))!==metadata.releaseYear)throw Error('Releasejaar en releasedatum komen niet overeen.');
  const previous=[t.title,t.originalTitle,...(t.alternativeTitles??[])].filter(Boolean).map(normalizeTitle);
  const duplicate=[metadata.originalTitle,...metadata.alternativeTitles].filter(Boolean).some(name=>!previous.includes(normalizeTitle(name))&&k.matching(ctx.data,name,t.id).length>0);
  if(duplicate&&!ctx.confirm('Een andere '+k.name.toLowerCase()+' gebruikt deze titel. Toch opslaan?'))return false;
  return run('metadata',{metadata,allowDuplicate:duplicate});
 },ctx);
}
function collectionsRow({t,k,d,ctx,editable},run,act){
 const members=d.collectionMembers.filter(m=>m.titleId===t.id&&m.active!==false).map(m=>d.collections.find(c=>c.id===m.collectionId));
 return row('collections','Collecties',members.length?String(members.length):'Geen',
  members.map(c=>h('div',{class:'film-membership'},h('span',{},c.name+(c.archived===true?' (gearchiveerd)':'')),
   editable&&c.archived!==true?button(k.text.takeOut,()=>{if(ctx.confirm(k.name+' uit deze collectie halen? De historie blijft behouden.'))return act('uncollect',{collectionId:c.id});},'btn btn-small'):null)),
  editable?[form(k.prefix+'-collection-existing',[field('Bestaande collectie',select('collectionId',[['','Kies een collectie'],...collectionOptions(d)],''))],k.text.addTo,v=>{if(!v.collectionId)throw Error('Kies een collectie.');return run('collect',{collectionId:v.collectionId});},ctx),
   form(k.prefix+'-collection-new',[field('Nieuwe collectie',h('input',{name:'name',required:true,maxlength:500}))],k.text.newIn,v=>run('collect',{name:v.name}),ctx)]:null);
}
function conflictParts({d,ctx,conflicts,watches},act,name){
 const parts=[h('strong',{},'Conflict in de geschiedenis'),h('p',{},'Los dit eerst op. De getoonde status en voortgang zijn tot dan onzeker.')];
 for(const c of conflicts.filter(c=>c.kind==='status'))for(const id of c.eventIds){
  const e=d.events.find(e=>e.id===id);
  parts.push(button('Kies '+STATUS_LABELS[e.kind==='titleAdded'?'backlog':e.payload.status],async()=>{try{await executeCommand(ctx,{type:'resolveStatusConflict',conflictId:c.id,chosenEventId:id});ctx.toast('Conflict opgelost.','ok');}catch(error){ctx.toast(error.message,'error');}}));
 }
 for(const c of conflicts.filter(c=>c.kind==='duplicateWatch')){
  parts.push(h('p',{},'Mogelijk dubbel geregistreerde kijkmomenten. Kies welke geldig blijven.'),button('Alle kijkmomenten behouden',()=>{if(ctx.confirm('Bevestig dat dit verschillende kijkmomenten zijn.'))return act('conflict',{conflictId:c.id,action:'keepAll'});}));
  for(const id of c.eventIds){
   const e=d.events.find(e=>e.id===id),w=watches.find(w=>w.id===e?.entityId);
   if(w)parts.push(button('Alleen dit moment behouden: '+name(w)+watchService(d,w),()=>{if(ctx.confirm('Andere mogelijke duplicaten intrekken? De historie blijft behouden.'))return act('conflict',{conflictId:c.id,action:'keepOne',chosenEventId:id});}));
  }
 }
 return parts;
}
// Correcting and withdrawing one viewing, the same for a film and an episode.
function watchTools({k,d,ctx,editable},w){
 if(!editable||w.voided)return {correct:null,withdraw:null};
 return {correct:h('details',{},h('summary',{},'Kijkmoment corrigeren'),form(k.prefix+'-correct-'+w.id,viewingFields(w,d),'Correctie opslaan',v=>k.run(ctx,{type:k.correct,recordId:w.id,instant:v.instant,day:v.day||null,timeZone:v.day===w.effectiveAt&&w.datePrecision==='day'?w.timeZone:zone(),durationMinutes:v.minutes===''?null:Number(v.minutes),durationSource:v.source,serviceId:v.serviceId||null}),ctx)),
  withdraw:button(k.text.void,()=>{if(ctx.confirm('Kijkmoment intrekken? De historie blijft behouden.'))return k.act(ctx,{type:k.void,recordId:w.id});},'btn btn-small')};
}

function filmParts(own){
 const {t,k,d,ctx,root,editable,watches}=own,round=w=>d.watchCycles.find(c=>c.id===w.cycleId)?.number??'—',seen=t.status==='watched';
 const main=editable?once(root,ctx,{class:'btn detail-main'+(seen?'':' btn-primary')},[icon(CHECK,''),seen?'Nog een keer gezien':'Gezien'],async()=>{
  const recordId=await executeFilmAction(ctx,{type:'logMovieWatch',titleId:t.id,day:localDay(),timeZone:zone(),durationMinutes:null,useRuntime:true,serviceId:null});
  return {text:t.title+' staat op gezien.',undo:()=>executeFilmAction(ctx,{type:'undoMovieWatch',recordId,previousStatus:t.status})};
 }):h('span',{class:'detail-main'});
 return {main,body:null,facts:null,manage:null,name:w=>'ronde '+round(w)+' · ',
  log:editable?row('log','Gezien op een andere datum','',form('film-watch',[...viewingFields(null,d),t.runtimeMinutes?h('label',{class:'check'},h('input',{type:'checkbox',name:'useRuntime',checked:true}),'Gebruik bij lege kijktijd '+t.runtimeMinutes+' min als schatting'):null],watches.some(w=>!w.voided)?'Opnieuw bekeken registreren':'Bekeken registreren',
   v=>executeFilmAction(ctx,{type:'logMovieWatch',titleId:t.id,day:v.day||null,timeZone:zone(),durationMinutes:v.minutes===''?null:Number(v.minutes),durationSource:v.source,useRuntime:!!v.useRuntime,serviceId:v.serviceId||null}),ctx)):null,
  watch:w=>{
   const score=own.score(w.cycleId),{correct,withdraw}=watchTools(own,w);
   return h('section',{class:'stack film-watch-row',dataset:{watchId:w.id}},h('p',{},'Ronde '+round(w)+' · '+watchService(d,w)),hint('Beoordeling ronde: '+(score===null?'Niet beoordeeld':number(score))),correct,
    correct?h('details',{},h('summary',{},'Kijkronde beoordelen'),form('film-cycle-rating-'+w.id,[field('Beoordeling ronde',select('score',ratingOptions,score??''))],'Beoordeling ronde opslaan',v=>k.run(ctx,{type:k.rating,titleId:t.id,cycleId:w.cycleId,score:v.score===''?null:Number(v.score)}),ctx)):null,withdraw);
  }};
}

function seriesParts(own){
 const {t,d,ctx,root,editable,removed,conflicts,watches}=own,day=localDay(),p=seriesProgress(d,t.id),episodes=seriesEpisodes(d,t.id);
 const seasons=d.seasons.filter(s=>s.titleId===t.id).sort((a,b)=>a.number-b.number),shown=seasons.filter(s=>s.archived!==true);
 const cycles=d.watchCycles.filter(c=>c.titleId===t.id).sort((a,b)=>b.number-a.number),active=cycles.find(c=>c.status==='active'),cycle=active??cycles[0];
 const seen=new Set(watches.filter(w=>w.cycleId===cycle?.id&&!w.voided).map(w=>w.episodeId));
 const available=e=>e.archived!==true&&!e.seasonArchived&&(e.releaseDay===null||e.releaseDay<=day),canLog=editable&&!!(active||!cycles.length);
 const label=e=>e?(e.special?'Special ':'S'+e.seasonNumber+' A')+e.number+(e.label?' · '+e.label:''):'Onbekende aflevering';
 const facts=e=>[e.releaseDay===null?'Verschijningsdatum onbekend':(e.releaseDay>day?'Verschijnt ':'')+date(e.releaseDay),e.runtimeMinutes===null?null:e.runtimeMinutes+' min'].filter(Boolean).join(' · ');
 const send=(type,values={})=>executeSeriesAction(ctx,{type,titleId:t.id,...values}),ask=(question,type,values)=>()=>{if(ctx.confirm(question))return seriesAction(ctx,{type,titleId:t.id,...values});};
 const next=episodes.find(e=>e.id===p.nextEpisodeId),log={cycleId:active?.id??null};

 const nextCard=next&&canLog&&!p.conflict?h('section',{class:'detail-next',id:'series-next'},h('div',{},h('h3',{},'Volgende'),h('strong',{},label(next)),hint(facts(next))),tick(root,ctx,t,{episode:next},d))
  :h('p',{id:'series-next',class:'hint'},p.conflict?'Volgende aflevering onzeker.':p.upToDate?'Alle verschenen afleveringen gezien.':p.knownAired&&!next?'Geen bekende verschenen aflevering meer open. Of de lijst volledig is, is onbekend.':!cycle||active?'Nog geen verschenen aflevering bekend.':'Deze kijkronde is afgesloten.');
 const seasonPart=s=>{
  const eps=episodes.filter(e=>e.seasonId===s.id&&e.archived!==true),done=eps.filter(e=>seen.has(e.id)).length,open=eps.filter(e=>available(e)&&!seen.has(e.id));
  return h('details',{class:'season',dataset:{row:'season-'+s.id,season:s.id}},
   h('summary',{},h('strong',{},(s.special?'Specials ':'Seizoen ')+s.number+(s.label?' · '+s.label:'')),h('span',{class:'detail-value'},p.conflict?'Onzeker':done+' van '+eps.length),p.conflict?null:ring(done,eps.length)),
   eps.map(e=>h('div',{class:'episode',dataset:{episodeRow:e.id}},h('div',{},h('strong',{},e.number+'. '+(e.label||'Aflevering '+e.number)),hint(facts(e))),
    seen.has(e.id)?h('span',{class:'tick-done',role:'img','aria-label':'Gezien'},icon(CHECK,'')):canLog&&available(e)?tick(root,ctx,t,{episode:e},d,{moves:false}):null)),
   eps.length?null:hint('Nog geen afleveringen.'),
   canLog&&open.length>1?button('Alle '+open.length+' resterende gezien',ask('Alle '+open.length+' verschenen afleveringen van dit seizoen op gezien zetten? De kijkdatum blijft onbekend.','logEpisodes',{...log,episodeIds:open.map(e=>e.id),day:null,useRuntime:true,serviceId:null}),'btn btn-ghost'):null);
 };
 const manageButton=button('Seizoenen en afleveringen toevoegen',()=>openRow(root,'episodes'),'btn btn-ghost');
 const body=h('div',{class:'stack'},nextCard,
  active&&p.upToDate&&p.lifecycle==='ended'&&!p.future&&editable?button('Kijkronde voltooien',ask('Deze kijkronde bewust voltooien?','completeSeriesCycle',{cycleId:active.id,timeZone:zone(),confirm:true}),'btn btn-primary'):null,
  !active&&cycle&&editable?h('div',{class:'button-row'},button('Nieuwe kijkronde starten',ask('Bewust opnieuw kijken in een nieuwe ronde?','startSeriesCycle')),cycle.status==='completed'?button('Kijkronde heropenen',ask('De bestaande kijkronde hervatten? De eerdere afsluiting blijft bewaard.','reopenSeriesCycle',{cycleId:cycle.id,confirm:true}),'btn btn-ghost'):null):null,
  h('section',{class:'stack'},h('h3',{},'Afleveringen'),shown.length?h('p',{id:'series-progress',class:'hint',role:'status'},p.conflict?'Voortgang onzeker.':p.watchedKnown+' van '+p.knownAired+' bekende verschenen afleveringen gezien'):null,shown.map(seasonPart),!shown.length&&editable?manageButton:null));

 const picked=available=>episodes.filter(available),unseen=picked(e=>available(e)&&!seen.has(e.id)),loggable=picked(available);
 const common=()=>[serviceField(d),field('Kijkdatum (optioneel)',h('input',{name:'day',type:'date',max:day})),h('label',{class:'check'},h('input',{type:'checkbox',name:'useRuntime'}),'Bekende speelduur als schatting gebruiken')];
 const logRow=canLog&&loggable.length?row('log','Gezien op een andere datum','',
  unseen.length?form('series-bulk-watch',[hint('Kies een of meer afleveringen. Een lege kijkdatum blijft onbekend.'),...unseen.map(e=>h('label',{class:'check'},h('input',{type:'checkbox',name:'episode-'+e.id}),label(e)+(e.releaseDay===null?' (verschijningsdatum onbekend)':''))),...common()],'Geselecteerde afleveringen registreren',
   v=>send('logEpisodes',{...log,episodeIds:unseen.filter(e=>v['episode-'+e.id]).map(e=>e.id),day:v.day||null,timeZone:zone(),useRuntime:!!v.useRuntime,serviceId:v.serviceId||null}),ctx):null,
  form('series-single-watch',[hint('Een aflevering met eigen kijktijd, of nog een keer gezien.'),field('Aflevering',select('episodeId',[['','Kies een aflevering'],...loggable.map(e=>[e.id,label(e)])],'')),field('Kijktijd (minuten, optioneel)',h('input',{name:'minutes',type:'number',min:1,max:100000,step:1})),field('Soort kijktijd',select('source',[['actual','Werkelijk'],['estimate','Geschat']],'actual')),...common()],'Kijkmoment registreren',v=>{
   if(!v.episodeId)throw Error('Kies een aflevering.');
   const repeat=seen.has(v.episodeId);
   if(repeat&&!ctx.confirm('Deze aflevering is al bekeken in deze ronde. Een afzonderlijke herhaalde kijkbeurt registreren?'))return false;
   return send('logEpisodes',{...log,episodeIds:[v.episodeId],repeat,day:v.day||null,timeZone:zone(),durationMinutes:v.minutes===''?null:Number(v.minutes),durationSource:v.source,useRuntime:!!v.useRuntime,serviceId:v.serviceId||null});
  },ctx)):null;
 const numberField=(text,value,min)=>field(text,h('input',{name:'number',type:'number',min,max:100000,step:1,required:true,value:value??''}));
 const episodeFields=(e={})=>[numberField('Afleveringsnummer',e.number,1),textField('Afleveringstitel (optioneel)','label',e.label),field('Verschijningsdatum (optioneel)',h('input',{name:'releaseDay',type:'date',value:e.releaseDay??''})),field('Speelduur (minuten, optioneel)',h('input',{name:'runtimeMinutes',type:'number',min:1,max:100000,step:1,value:e.runtimeMinutes??''}))];
 const episodeValues=v=>({number:Number(v.number),label:v.label,releaseDay:v.releaseDay||null,runtimeMinutes:v.runtimeMinutes===''?null:Number(v.runtimeMinutes)});
 const seasonFields=(s={})=>[numberField('Seizoensnummer',s.number,0),textField('Seizoensnaam (optioneel)','label',s.label),h('label',{class:'check'},h('input',{type:'checkbox',name:'special',checked:!!s.special}),'Specials')];
 const seasonValues=v=>({number:Number(v.number),label:v.label,special:!!v.special});
 const manageRow=editable||seasons.length?row('episodes','Afleveringen beheren',String(episodes.length),
  seasons.map(s=>{
   const eps=episodes.filter(e=>e.seasonId===s.id);
   return h('section',{class:'stack series-season',dataset:{seasonId:s.id}},h('h3',{},(s.special?'Specials ':'Seizoen ')+s.number+(s.label?' · '+s.label:'')+(s.archived===true?' (gearchiveerd)':'')),
    editable&&s.catalogVersion===1?h('details',{},h('summary',{},'Seizoen corrigeren'),form('series-season-edit-'+s.id,seasonFields(s),'Seizoen opslaan',v=>send('correctSeriesSeason',{seasonId:s.id,...seasonValues(v)}),ctx),
     button(s.archived===true?'Seizoen herstellen':'Seizoen archiveren',ask('Seizoenstatus wijzigen? Kijkmomenten blijven behouden.','correctSeriesSeason',{seasonId:s.id,archived:s.archived!==true}))):null,
    eps.map(e=>h('section',{class:'stack series-episode',dataset:{episodeId:e.id}},hint(label(e)+' · '+facts(e)+(e.runtimeMinutes===null?' · Duur onbekend':'')+(e.archived===true||e.seasonArchived?' · Gearchiveerd':'')),
     editable&&e.catalogVersion===1&&!e.seasonArchived?h('details',{},h('summary',{},'Aflevering corrigeren'),form('series-episode-edit-'+e.id,episodeFields(e),'Aflevering opslaan',v=>send('correctSeriesEpisode',{episodeId:e.id,...episodeValues(v)}),ctx),
      button(e.archived===true?'Aflevering herstellen':'Aflevering archiveren',ask('Afleveringstatus wijzigen? Kijkmomenten blijven behouden.','correctSeriesEpisode',{episodeId:e.id,archived:e.archived!==true}))):null)),
    editable&&s.archived!==true?form('series-episode-add-'+s.id,episodeFields(),'Aflevering toevoegen',v=>send('addSeriesEpisode',{seasonId:s.id,...episodeValues(v)}),ctx):null);
  }),
  editable?form('series-season-add',seasonFields(),'Seizoen toevoegen',v=>send('addSeriesSeason',seasonValues(v)),ctx):null):null;
 const roundsRow=row('rounds','Kijkrondes en volledigheid',cycle?'Ronde '+cycle.number:'Nog geen',
  hint((p.catalogComplete?'Afleveringenlijst bevestigd op '+p.confirmedDay:'Of de afleveringenlijst volledig is, is onbekend')+' · '+p.unknownRelease+' zonder verschijningsdatum · '+p.future+' toekomstig · '+p.specials+' specials'),
  p.percent!==null?h('label',{class:'field'},h('span',{},'Bevestigde voortgang: '+number(Math.round(p.percent*10)/10)+'%'),h('progress',{value:p.percent,max:100,'aria-label':'Bevestigde voortgang'})):null,
  h('p',{id:'series-completion-state',class:'hint'},p.conflict?'Afronding onzeker':active?(p.upToDate?(p.lifecycle==='ongoing'?'Bijgewerkt – ronde blijft actief':p.lifecycle==='ended'&&!p.future?'Gereed om bewust te voltooien':'Alle verschenen afleveringen bekeken'):'Kijkronde actief'):cycle?'Kijkronde '+cycle.number+' afgesloten'+(p.upToDate?'':' – actuele volledigheid of voortgang onzeker'):'Nog geen kijkronde'),
  p.conflict&&!conflicts.length?h('p',{role:'alert'},'Tegenstrijdige verklaringen over de afleveringenlijst of de loop van de serie. Bevestig de actuele gegevens opnieuw.'):null,
  editable?[form('series-lifecycle',[field('Loopt de serie nog?',select('state',[['unknown','Onbekend'],['ongoing','Doorlopend'],['ended','Beëindigd']],p.lifecycle))],'Loop van de serie opslaan',v=>send('setSeriesLifecycle',{state:v.state}),ctx),
   p.legacyCatalog?button('Bestaande catalogus observeren',ask('Leg de huidige oudere catalogus nu vast, zonder een historische oorsprong te verzinnen?','observeLegacyCatalog',{confirm:true})):null,
   button('Catalogus bevestigen',ask('Bevestig dat alle tot vandaag verschenen reguliere afleveringen bekend zijn.','confirmSeriesCatalog',{timeZone:zone(),confirm:true})),
   !cycle?button('Kijkronde starten',()=>seriesAction(ctx,{type:'startSeriesCycle',titleId:t.id})):null]:null,
  cycles.map(c=>{
   const cp=seriesProgress(d,t.id,{cycleId:c.id,day}),score=own.score(c.id);
   const transitions=d.events.filter(e=>e.watchCycleId===c.id&&['seriesCycleCompleted','watchCycleReopened','watchCycleCompleted'].includes(e.kind)).sort((a,b)=>a.createdAt-b.createdAt||a.id.localeCompare(b.id));
   return h('section',{class:'stack film-watch-row',dataset:{seriesCycleId:c.id}},h('p',{},'Ronde '+c.number+' · '+(c.status==='active'?'Actief':'Afgesloten')),
    hint((cp.conflict?'Voortgang onzeker':cp.watchedKnown+' van '+cp.knownAired+' bekende verschenen reguliere afleveringen')+' · '+(score===null?'Niet beoordeeld':'Beoordeling '+number(score))),
    transitions.map(e=>hint((e.kind==='watchCycleReopened'?'Heropend':e.kind==='seriesCycleCompleted'?'Voltooid op bevestigde catalogus ('+e.payload.episodeIds.length+' afleveringen)':'Eerdere afsluiting zonder D16-bewijs')+' · '+e.recordedAt)),
    editable?form('series-cycle-rating-'+c.id,[field('Beoordeling ronde',select('score',ratingOptions,score??''))],'Rondebeoordeling opslaan',v=>send('setSeriesRating',{cycleId:c.id,score:v.score===''?null:Number(v.score)}),ctx):null);
  }));
 const episodeOf=w=>label(episodes.find(e=>e.id===w.episodeId));
 return {main:null,body:removed&&!shown.length?null:body,log:logRow,manage:[manageRow,roundsRow],facts:shown.length?shown.length+(shown.length===1?' seizoen':' seizoenen'):null,name:w=>episodeOf(w)+' · ',
  watch:w=>{const {correct,withdraw}=watchTools(own,w);return h('section',{class:'stack film-watch-row',dataset:{seriesWatchId:w.id}},h('p',{},'Ronde '+(cycles.find(c=>c.id===w.cycleId)?.number??'—')+' · '+episodeOf(w)+' · '+watchService(d,w)),correct,withdraw);}};
}
function ring(done,total){
 const make=(tag,values)=>{const el=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const [k,v] of Object.entries(values))el.setAttribute(k,String(v));return el;};
 if(total&&done===total)return h('span',{class:'tick-done','aria-hidden':'true'},icon(CHECK,''));
 const svg=make('svg',{viewBox:'0 0 28 28',class:'ring','aria-hidden':'true'}),circle={cx:14,cy:14,r:11,pathLength:100};
 svg.append(make('circle',circle),...(done?[make('circle',{...circle,class:'ring-part','stroke-dasharray':100*done/total+' 100',transform:'rotate(-90 14 14)'})]:[]));
 return svg;
}
function openRow(root,key){
 const more=root.querySelector('#detail-more'),target=more.querySelector('[data-row="'+key+'"]');
 if(more.hidden)root.querySelector('[data-toggle=detail-more]').click();
 target.open=true;target.querySelector('summary').focus();
}
