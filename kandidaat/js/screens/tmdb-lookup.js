// Provider data for one title, on explicit request only. It stays in this DOM
// node and in the adapter's memory: never in the vault, storage or a log. The
// Core signal ends it on another window, locking, settings and leaving.
import {h} from '../core/dom.js';
import {matchCandidates,TMDB_NOTICE} from '../provider/tmdb-normalization.js';
import {previewTransport} from '../provider/metadata-preview-fixtures.js';
import {REGIONS,readSyntheticTmdb,openSyntheticTmdbSession} from '../provider/tmdb-session.js';
export const SESSION_MS=15*60*1000,OFFERS_MS=5*60*1000;
// A refusal for too many requests outlives a closed block. Memory only.
let quotaUntil=0;
const button=(label,fn,cls='btn')=>h('button',{type:'button',class:cls,onClick:fn},label);
const field=(label,control)=>h('label',{class:'field'},h('span',{},label),control);
const hint=(...text)=>h('p',{class:'hint'},...text);
const fill=(node,...children)=>node.replaceChildren(...children.flat(Infinity).filter(x=>x!==null&&x!==undefined));
const text=x=>x===null||x===undefined||x===''?'Onbekend':String(x);
const names=xs=>xs?.length?xs.slice(0,8).join(', '):'Onbekend';
const minutes=x=>x===null||x===undefined?'Onbekend':x+' min';
const day=x=>x?new Date(x+'T12:00:00Z').toLocaleDateString('nl-NL',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}):'Onbekend';
const reasons={providerIdentity:'Zelfde TMDB-nummer',differentProviderIdentity:'Ander TMDB-nummer',titleAndYear:'Titel en jaar komen overeen',titleOnly:'Titel komt overeen',review:'Controleer zelf of dit de juiste is'};
const kinds={flatrate:'Abonnement',free:'Gratis',ads:'Gratis met advertenties',rent:'Huur',buy:'Koop'};
const regionName=id=>REGIONS.find(([r])=>r===id)?.[1]??id;
const errors={
 auth:'TMDB accepteert het token niet.',
 network:'Geen verbinding met TMDB. Je eigen bibliotheek werkt gewoon door.',
 timeout:'TMDB reageert te traag. Probeer het later opnieuw.',
 missing:'TMDB kent deze titel niet meer.',
 busy:'Er staan te veel verzoeken klaar. Probeer het zo opnieuw.',
 invalid:'TMDB gaf een antwoord dat de app niet vertrouwt. Er is niets getoond.'};
const stamp=r=>hint('Bron: TMDB'+(r.synthetic?' (verzonnen voorbeeld)':'')+' · opgehaald '+new Date(r.fetchedAt).toLocaleString('nl-NL',{dateStyle:'short',timeStyle:'short'})+' · Nederlands');
const notice=()=>h('p',{class:'hint',lang:'en'},TMDB_NOTICE);
export function renderTmdbLookup(title,ctx){
 const body=h('div',{class:'stack'}),host=h('details',{class:'tmdb-lookup',id:'tmdb-lookup'},h('summary',{},'Opzoeken bij TMDB'),body);
 let session=null,last=null,generation=0;
 const toSettings=()=>button('Naar instellingen',()=>ctx.openSettings('tmdb'));
 host.addEventListener('toggle',()=>{
  if(host.open){if(!session&&!body.childElementCount)void begin();}
  else{stop();fill(body);}
 });
 // Removes everything that came from the provider, on screen and in memory.
 function stop(){
  generation++;
  const old=session;session=null;
  if(!old)return;
  clearTimeout(old.timer);clearTimeout(old.offersTimer);old.observer.disconnect();
  old.signal.removeEventListener('abort',old.wipe);document.removeEventListener('settings:open',old.wipe);
  old.adapter.close();
 }
 function wiped(message='De gegevens van TMDB zijn gewist.',refocus=false){
  stop();
  if(!host.isConnected){fill(body);return;}
  show(refocus,h('p',{role:'status'},message),button('Opnieuw zoeken',()=>void begin(last,true),'btn btn-primary'));
 }
 // Keyboard focus must not fall back to the start of the page.
 function show(refocus,...nodes){fill(body,...nodes);if(refocus)body.querySelector('button')?.focus();}
 const focused=()=>document.hasFocus()&&body.contains(document.activeElement);
 async function begin(repeat=null,refocus=false){
  stop();const mine=generation;
  let state=null;
  try{state=await readSyntheticTmdb(ctx);}catch{/* Shown below. */}
  if(mine!==generation||!host.isConnected||!host.open)return;
  if(!state){show(refocus,h('p',{role:'status'},'De instelling kon niet worden gelezen.'),button('Opnieuw proberen',()=>void begin(repeat,true)));return;}
  if(!state.enabled){show(refocus,h('p',{},'Filmgegevens van TMDB staan uit op dit apparaat.'),toSettings());return;}
  const signal=ctx.getExternalRequestSignal();
  let adapter;
  try{adapter=await openSyntheticTmdbSession(ctx,{transport:previewTransport});}
  catch{if(mine===generation&&host.isConnected)wiped('Zoeken is nu niet mogelijk.',refocus);return;}
  if(mine!==generation||signal.aborted||!host.isConnected||!host.open){adapter.close();return;}
  const wipe=()=>{if(session?.adapter===adapter)wiped();};
  const started=Date.now();
  session={adapter,signal,wipe,started,region:state.region,timer:setTimeout(()=>{if(session?.adapter===adapter)wiped(undefined,focused());},SESSION_MS),offersTimer:null,busy:false,
   observer:new MutationObserver(()=>{if(!host.isConnected)stop();})};
  session.observer.observe(document.body,{childList:true,subtree:true});
  signal.addEventListener('abort',wipe,{once:true});document.addEventListener('settings:open',wipe);
  screen(session,repeat,refocus);
 }
 function screen(own,repeat,refocus){
  const live=()=>session===own&&!own.signal.aborted&&host.isConnected&&Date.now()>=own.started&&Date.now()-own.started<SESSION_MS;
  const query=h('input',{name:'tmdbQuery',type:'search',required:true,maxlength:200,autocomplete:'off',value:repeat?.query??title.title.slice(0,200)});
  const ownYear=title.releaseYear??(title.releaseDay?Number(title.releaseDay.slice(0,4)):'');
  const year=h('input',{name:'tmdbYear',type:'number',min:1,max:9999,step:1,value:repeat?repeat.year??'':ownYear});
  const status=h('p',{role:'status','aria-live':'polite',id:'tmdb-status'}),problem=h('div',{class:'stack'});
  const results=h('div',{class:'stack',id:'tmdb-results'}),detail=h('div',{class:'stack',id:'tmdb-detail'});
  const search=h('form',{id:'tmdb-search',class:'stack'},field('Titel die je opzoekt',query),field('Jaar (optioneel)',year),
   h('button',{type:'submit',class:'btn btn-primary'},'Zoeken bij TMDB'),
   hint('Verzonnen gegevens: er gaat niets naar TMDB. Zoek op Aurora (film) of Atlas (serie). Met storing, geweigerd of limiet zie je een foutmelding.'));
  // One request at a time. A result is shown only while this block is live.
  async function request(work,show){
   if(own.busy)return;
   if(!live()){if(session===own)wiped();return;}
   fill(problem);
   if(Date.now()<quotaUntil){refused('quota');return;}
   own.busy=true;body.setAttribute('aria-busy','true');status.textContent='Bezig met zoeken…';
   try{
    const response=await work();
    if(!live()){if(session===own)wiped();return;}
    if(response.synthetic!==true)throw Error('Only fictional data is allowed.');
    status.textContent='';show(response);
   }catch(error){
    if(session!==own)return;
    if(!live()){wiped();return;}
    refused(error?.code);
   }finally{own.busy=false;if(session===own)body.removeAttribute('aria-busy');}
  }
  function refused(code){
   status.textContent='';
   if(code==='quota'){
    quotaUntil=Math.max(quotaUntil,Math.min(own.adapter.getStatus().quotaUntil,Date.now()+60*60*1000));
    const seconds=Math.max(1,Math.ceil((quotaUntil-Date.now())/1000));
    status.textContent='TMDB vraagt om te wachten. Probeer het over '+(seconds<90?seconds+' seconden':Math.ceil(seconds/60)+' minuten')+' opnieuw.';
    return;
   }
   status.textContent=errors[code]??'Zoeken is niet gelukt. Probeer het opnieuw.';
   if(code==='auth')fill(problem,toSettings());
  }
  const heading=(level,label)=>h(level,{tabindex:'-1'},label);
  search.addEventListener('submit',event=>{
   event.preventDefault();if(own.busy)return;
   const q=query.value.trim(),y=year.value===''?null:Number(year.value);
   if(!q)return;
   last={query:q,year:y};fill(results);fill(detail);clearTimeout(own.offersTimer);
   request(()=>own.adapter.search(title.type,q,{year:y}),response=>{
    const found=matchCandidates(title,response.value.results),head=heading('h3','Gevonden bij TMDB');
    fill(results,head,hint(found.length?found.length+(found.length===1?' resultaat':' resultaten')+' voor “'+q+'”':'Geen resultaten. Pas de titel of het jaar aan.'),
     response.value.totalPages>1?hint('Dit is alleen de eerste pagina. Maak de titel preciezer als de juiste er niet bij staat.'):null,
     found.map(({candidate:c,reason,yearConflict})=>h('section',{class:'stack tmdb-result'},h('strong',{},c.title+' ('+(c.releaseYear??'jaar onbekend')+')'),
      hint(reasons[reason]+(yearConflict?' · jaar wijkt af':'')),
      button('Gegevens bekijken',()=>open(c)))),
     found.length?hint('Bekijken maakt geen blijvende koppeling.'):null,
     button('Opnieuw zoeken',()=>{query.focus();query.select();}),stamp(response),notice());
    for(const [i,b] of [...results.querySelectorAll('.tmdb-result button')].entries())b.setAttribute('aria-label','Gegevens bekijken van '+found[i].candidate.title+' ('+(found[i].candidate.releaseYear??'jaar onbekend')+')');
    head.focus();
   });
  });
  function open(candidate){
   if(own.busy)return;
   fill(detail);clearTimeout(own.offersTimer);
   request(()=>own.adapter.details(candidate.mediaType,candidate.providerId),response=>{
    const x=response.value,head=heading('h3','Volgens TMDB: '+x.title),offers=h('div',{class:'stack',id:'tmdb-offers'}),season=h('div',{class:'stack',id:'tmdb-season'});
    const facts=[['Originele titel',text(x.originalTitle)],['Verschenen',day(x.releaseDay)],
     ...(x.mediaType==='movie'?[['Speelduur',minutes(x.runtimeMinutes)]]:[]),['Genre',names(x.genres)],
     x.mediaType==='movie'?['Regie',names(x.directors)]:['Makers',names(x.creators)],['Cast',names(x.cast)]];
    fill(detail,head,x.description?h('p',{},x.description):null,h('dl',{class:'tmdb-facts'},facts.flatMap(([k,v])=>[h('dt',{},k),h('dd',{},v)])),
     x.mediaType==='series'?h('section',{class:'stack tmdb-result'},h('h4',{},'Seizoenen'),
      x.seasons?.length?x.seasons.map(s=>button((s.special?'Specials ':'Seizoen ')+s.number+' bekijken',()=>openSeason(x,s,season))):hint('Seizoenen onbekend.'),season):null,
     h('section',{class:'stack tmdb-result'},h('h4',{},'Streamingaanbod in '+regionName(own.region)),
      button('Aanbod bekijken',()=>openOffers(x,offers)),offers),
     button('Sluiten en wissen',()=>{host.open=false;host.querySelector('summary').focus();}),
     stamp(response),notice());
    head.focus();
   });
  }
  function openSeason(series,s,node){
   if(own.busy)return;
   fill(node);
   request(()=>own.adapter.season(series.providerId,s.number),response=>{
    const v=response.value,head=heading('h4',(v.special?'Specials ':'Seizoen ')+v.number+(v.label?': '+v.label:''));
    fill(node,head,hint('Niet vastgesteld of deze lijst volledig is.'),
     v.episodes.map(e=>h('details',{},h('summary',{},'Aflevering '+e.number+(e.label?': '+e.label:'')),
      h('p',{},'Verschenen: '+day(e.releaseDay)+' · Speelduur: '+minutes(e.runtimeMinutes)),h('p',{},e.description??'Beschrijving onbekend'))),stamp(response));
    head.focus();
   });
  }
  function openOffers(x,node){
   if(own.busy)return;
   fill(node);clearTimeout(own.offersTimer);
   request(()=>own.adapter.availability(x.mediaType,x.providerId,own.region),response=>{
    const v=response.value;
    own.offersTimer=setTimeout(()=>{if(session===own)fill(node,hint('Het aanbod is verlopen en gewist.'));},Math.max(0,response.fetchedAt+OFFERS_MS-Date.now()));
    fill(node,v.state==='unknown'?h('p',{},'TMDB heeft geen aanbodgegevens voor '+regionName(v.region)+'. Dat betekent niet dat de titel nergens te zien is.'):
     v.state==='noListings'?h('p',{},'Geen aanbod vermeld voor '+regionName(v.region)+'. Dat is geen bewijs dat er niets is.'):
     h('ul',{},v.offers.map(o=>h('li',{},kinds[o.kind]+': '+o.name))),
     hint(v.attribution+(response.synthetic?' (verzonnen voorbeeld)':'')+' · opgehaald '+new Date(response.fetchedAt).toLocaleString('nl-NL',{dateStyle:'short',timeStyle:'short'})+'. Geen garantie dat de titel nu te zien is.'),
     v.link&&!response.synthetic?h('a',{href:v.link,target:'_blank',rel:'noopener noreferrer'},'Aanbod bekijken op TMDB'):null);
   });
  }
  fill(body,search,status,problem,results,detail);
  if(refocus)search.querySelector('[type=submit]').focus();
  if(repeat)search.requestSubmit();
 }
 return host;
}
