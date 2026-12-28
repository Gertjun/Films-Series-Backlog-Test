// The preview is read-only and exclusively fictional. It receives only the
// Core lifecycle getter, never the personal vault or settings context.
import {h} from '../core/dom.js';
import {openMetadataPreview,comparisonFixture} from '../provider/metadata-preview-fixtures.js';
import {matchCandidates,posterDescriptor} from '../provider/tmdb-normalization.js';
const SESSION_MS=5*60*1000;
// Core h() flattens child arrays; native replaceChildren does not.
const replace=(node,...children)=>node.replaceChildren(...children.flat(Infinity).filter(x=>x!==null&&x!==undefined&&x!==false));
const button=(label,fn,cls='btn')=>h('button',{type:'button',class:cls,onClick:fn},label);
const field=(label,el)=>h('label',{class:'field'},h('span',{},label),el);
const select=(name,rows)=>h('select',{name},rows.map(([value,label])=>h('option',{value},label)));
const unknown=x=>x==null?'Onbekend':String(x);
const list=xs=>xs?.length?xs.join(', '):'Onbekend';
const reason={providerIdentity:'Overeenkomst op ID',differentProviderIdentity:'Andere ID',titleAndYear:'Titel en jaar komen overeen',titleOnly:'Titel komt overeen',review:'Handmatig beoordelen'};
const offerKinds={flatrate:'Abonnement',free:'Gratis',ads:'Met advertenties',rent:'Huur',buy:'Koop'};
const safeErrors={invalid:'Ongeldige invoer of voorbeeldgegevens.',disabled:'Voorbeeld niet beschikbaar.',auth:'Voorbeeldautorisatie geweigerd.',quota:'Voorbeeldlimiet bereikt. Probeer later opnieuw.',network:'Gesimuleerde storing. Je eigen bibliotheek blijft beschikbaar.',timeout:'Voorbeeldverzoek duurde te lang.',aborted:'Voorbeeld geannuleerd.',busy:'Te veel voorbeeldverzoeken.',missing:'Voorbeeld niet gevonden.'};
function stamp(result){return h('p',{class:'hint'},'Fictieve bron: TMDB-contract · Taal: '+result.locale+(result.region?' · Regio: '+result.region:'')+' · Lokaal opgehaald: '+new Date(result.fetchedAt).toLocaleString('nl-NL'));}
const line=(label,value)=>h('div',{},h('strong',{},label+': '),value);
function episodeCard(x){return h('section',{class:'stack metadata-preview-result'},h('h4',{},'Aflevering '+x.number+' — '+unknown(x.label)),line('Verschijningsdatum',unknown(x.releaseDay)),line('Speelduur',x.runtimeMinutes==null?'Onbekend':x.runtimeMinutes+' min'),line('Beschrijving',unknown(x.description)));}
export function renderMetadataPreview(getSignal){
 const host=h('div',{id:'metadata-preview',class:'stack metadata-preview'});
 let dispose=null;
 const intro=h('p',{class:'hint'},'Uitsluitend verzonnen voorbeeldgegevens. Geen live TMDB, geen koppeling aan je bibliotheek, geen opslag of echte streamingbeschikbaarheid.');
 function idle(message=''){
  replace(host,intro,button('Open metadata-voorbeeld',open,'btn btn-primary'),message?h('p',{role:'status'},message):null);
 }
 function open(){
  if(dispose||!host.isConnected)return;
  const coreSignal=getSignal?.();
  if(!coreSignal||coreSignal.aborted){idle('Voorbeeld alleen beschikbaar in een actieve ontgrendelde sessie.');return;}
  const local=new AbortController(),started=Date.now();
  let adapter;
  try{adapter=openMetadataPreview(local.signal);}catch{idle('Voorbeeld niet beschikbaar.');return;}
  let active=true,busy=false,timer,observer;
  const content=h('fieldset',{class:'stack metadata-preview-controls'});
  const status=h('p',{role:'status','aria-live':'polite',id:'preview-status'});
  const results=h('div',{id:'preview-results',class:'stack'}),detail=h('div',{id:'preview-detail',class:'stack'});
  function stop(message='Voorbeeld gesloten en gewist.'){
   if(!active)return;
   document.removeEventListener('settings:open',onSettings);active=false;local.abort();adapter.close();clearTimeout(timer);observer?.disconnect();
   coreSignal.removeEventListener('abort',onAbort);dispose=null;content.replaceChildren();replace(results);replace(detail);status.textContent='';
   idle(message);
  }
  dispose=stop;
  const onSettings=()=>stop('Voorbeeld gesloten en gewist.');
  document.addEventListener('settings:open',onSettings);
  const onAbort=()=>stop('Voorbeeldsessie beëindigd en gewist.');
  coreSignal.addEventListener('abort',onAbort,{once:true});
  function valid(){
   return active&&!local.signal.aborted&&!coreSignal.aborted&&host.isConnected&&getSignal()===coreSignal&&Date.now()>=started&&Date.now()-started<SESSION_MS;
  }
  function ensure(){if(valid())return true;stop('Voorbeeldsessie beëindigd en gewist.');return false;}
  timer=setTimeout(()=>stop('Voorbeeld verlopen en gewist. Open opnieuw voor een nieuw voorbeeld.'),SESSION_MS);
  observer=new MutationObserver(()=>{if(!host.isConnected)stop();});
  observer.observe(document.body,{childList:true,subtree:true});
  async function run(work,show){
   if(busy||!ensure())return;
   busy=true;content.disabled=true;status.textContent='Voorbeeld laden…';
   try{const response=await work();if(!ensure())return;if(response?.synthetic!==true)throw Error('not synthetic');show(response);status.textContent='Voorbeeld geladen.';}
   catch(e){if(ensure())status.textContent=safeErrors[e?.code]??'Voorbeeld kon niet worden getoond.';}
   finally{if(active){busy=false;content.disabled=false;}}
  }
  const type=select('previewType',[['movie','Film'],['series','Serie']]);
  const query=h('input',{name:'previewQuery',type:'search',maxlength:200,required:true,autocomplete:'off',value:'Aurora'});
  const year=h('input',{name:'previewYear',type:'number',min:1,max:9999,step:1,placeholder:'Optioneel'});
  const search=h('form',{id:'preview-search',class:'stack'},field('Voorbeeldtype',type),field('Zoeken in verzonnen titels',query),field('Releasejaar (optioneel)',year),h('p',{class:'hint'},'Probeer Aurora, Atlas, een niet-bestaande titel of storing. De vergelijking gebruikt een vaste fictieve titel, nooit jouw gegevens.'),h('button',{type:'submit',class:'btn btn-primary'},'Zoek voorbeeld'));
  type.addEventListener('change',()=>{query.value=type.value==='movie'?'Aurora':'Atlas';year.value='';replace(results);replace(detail);status.textContent='';});
  search.addEventListener('submit',e=>{
   e.preventDefault();if(busy)return;
   const mediaType=type.value,q=query.value,y=year.value===''?null:Number(year.value);
   replace(results);replace(detail);
   run(()=>adapter.search(mediaType,q,{year:y}),response=>{
    const ref=comparisonFixture(mediaType),matches=matchCandidates(ref,response.value.results);
    replace(results,h('h3',{},'Voorbeeldzoekresultaten'),stamp(response),h('p',{class:'hint'},'Fictieve vergelijkingstitel: '+ref.title+' ('+ref.releaseYear+'). Geen automatische koppeling.'),
     matches.length?matches.map(({candidate:c,reason:r,yearConflict})=>h('section',{class:'stack metadata-preview-result'},h('strong',{},c.title+' ('+unknown(c.releaseYear)+')'),h('p',{},reason[r]+(yearConflict?' · Jaar wijkt af':'')+' · Beoordeling vereist'),button('Bekijk voorbeeld '+c.title+' ('+unknown(c.releaseYear)+')',()=>openDetails(c)))):h('p',{},'Geen voorbeeldresultaten.'));
   });
  });
  function openDetails(candidate){
   if(busy)return;
   replace(detail);
   run(()=>adapter.details(candidate.mediaType,candidate.providerId),response=>{
    const x=response.value;
    const poster=h('div',{id:'preview-poster',class:'metadata-preview-poster'},h('span',{'aria-hidden':'true'},'▣'),h('span',{},'Geen externe afbeelding geladen'));
    const availability=h('div',{id:'preview-availability',class:'stack'}),seasonPanel=h('div',{id:'preview-season',class:'stack'}),episodePanel=h('div',{id:'preview-episode',class:'stack'});
    const region=select('previewRegion',[['NL','Nederland (NL)'],['BE','België (BE)'],['DE','Duitsland (DE)']]);
    region.addEventListener('change',()=>{replace(availability);});
    function offers(response){
     const x=response.value;
     const message=x.state==='unknown'?'Beschikbaarheid onbekend voor deze regio.':x.state==='noListings'?'Geen vermeldingen in het voorbeeld; dit bewijst geen afwezigheid van aanbod.':'Voorbeeldvermeldingen (geen echt aanbod).';
     replace(availability,stamp(response),h('p',{},message),h('p',{class:'hint'},'Fictieve JustWatch-weergave via TMDB; uitsluitend op titelniveau, geen afspeelbewijs.'),
      x.offers.length?h('ul',{},x.offers.map(o=>h('li',{},offerKinds[o.kind]+': '+o.name))):null);
    }
    function loadSeason(s){
     if(busy)return;replace(seasonPanel);episodePanel.replaceChildren();
     run(()=>adapter.season(x.providerId,s.number),response=>{
      const v=response.value;
      replace(seasonPanel,h('h4',{},'Voorbeeldseizoen '+v.number),stamp(response),h('p',{class:'hint'},'Catalogusvolledigheid niet vastgesteld.'),v.episodes.map(e=>h('section',{class:'stack metadata-preview-result'},episodeCard(e),button('Bekijk voorbeeldaflevering '+e.number,()=>{
       if(busy)return;episodePanel.replaceChildren();run(()=>adapter.episode(x.providerId,s.number,e.number),r=>episodePanel.replaceChildren(stamp(r),episodeCard(r.value)));
      }))));
     });
    }
    replace(detail,h('h3',{},'Voorbeelddetail: '+x.title),stamp(response),poster,
     x.posterPath?button('Controleer voorbeeldposter',()=>run(()=>adapter.configuration(),r=>{
      const descriptor=posterDescriptor(r.value,x.posterPath);poster.replaceChildren(h('span',{'aria-hidden':'true'},'▣'),h('span',{},descriptor?'Veilige voorbeeldposterreferentie ('+descriptor.size+'). Geen afbeelding opgehaald.':'Geen veilige voorbeeldposterreferentie.'));
     })):h('p',{class:'hint'},'Poster onbekend.'),
     line('Originele titel',unknown(x.originalTitle)),line('Release',unknown(x.releaseDay)),line('Speelduur',x.runtimeMinutes==null?'Onbekend':x.runtimeMinutes+' min'),line('Genres',list(x.genres)),line('Landen',list(x.countries)),line('Cast',list(x.cast)),line('Regie',list(x.directors)),line('Makers',list(x.creators)),line('Beschrijving',unknown(x.description)),
     x.mediaType==='series'?h('section',{class:'stack'},h('h4',{},'Voorbeeldseizoenen'),x.seasons?.length?x.seasons.map(s=>button('Bekijk voorbeeldseizoen '+s.number,()=>loadSeason(s))):h('p',{},'Seizoenen onbekend.'),seasonPanel,episodePanel):null,
     h('h4',{},'Voorbeeld streamingbeschikbaarheid'),field('Regio voorbeeld',region),button('Toon voorbeeldbeschikbaarheid',()=>{
      if(busy)return;replace(availability);const selected=region.value;run(()=>adapter.availability(x.mediaType,x.providerId,selected),offers);
     }),availability,h('p',{class:'hint'},'Alle gegevens zijn fictief. Geen opslaan, kopiëren naar kluis of afspeellinks.'));
   });
  }
  content.append(search,results,detail);
  replace(host,intro,h('div',{class:'stack'},button('Voorbeeld sluiten en wissen',()=>stop()),status,content));
  if(!ensure())return;
  query.focus();
 }
 idle();
 return host;
}
