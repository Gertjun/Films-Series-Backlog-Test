// App-owned settings page: opt-in for provider data and the source credits.
// Fictional data only; a real token cannot be entered in this version.
import {h} from '../core/dom.js';
import {card} from '../core/ui.js';
import {TMDB_NOTICE} from '../provider/tmdb-normalization.js';
import {FIXTURE_TOKEN,previewTransport} from '../provider/metadata-preview-fixtures.js';
import {REGIONS,readSyntheticTmdb,enableSyntheticTmdb,setSyntheticRegion,disableSyntheticTmdb,openSyntheticTmdbSession} from '../provider/tmdb-session.js';
const button=(label,fn,cls='btn')=>h('button',{type:'button',class:cls,onClick:fn},label);
const link=(href,label)=>h('a',{href,target:'_blank',rel:'noopener noreferrer'},label);
const hint=(...text)=>h('p',{class:'hint'},...text);
function credits(){
 return card('Bronnen',h('p',{lang:'en',id:'tmdb-notice'},TMDB_NOTICE),
  hint('Filmgegevens komen dan van TMDB. Streamingaanbod komt van JustWatch, via TMDB.'),
  hint('Deze versie gebruikt nog geen gegevens van TMDB. Het officiële logo komt erbij zodra dat wel zo is.'),
  h('p',{},link('https://www.themoviedb.org','TMDB'),' · ',link('https://www.justwatch.com','JustWatch')));
}
export function renderTmdbSettings(section,ctx){
 const host=h('div',{id:'tmdb-settings',class:'stack'}),status=h('p',{role:'status','aria-live':'polite',id:'tmdb-settings-status'});
 const panel=h('div',{class:'stack'},hint('Instelling laden…'));
 host.append(card('Filmgegevens van TMDB',panel,status),credits());
 section.replaceChildren(host);
 let busy=false;
 // One action at a time; nothing is written after the page was left.
 async function run(work,done){
  if(busy||!host.isConnected)return;
  const used=panel.contains(document.activeElement)?document.activeElement:null;
  busy=true;status.textContent='Bezig…';
  let message;
  try{await work();message=done;}
  catch{message='Dat is niet gelukt. Probeer het opnieuw.';}
  busy=false;
  if(!host.isConnected)return;
  await load(used);status.textContent=message;
 }
 // The panel is rebuilt; keyboard focus returns to the same control, or to the
 // new state when that control is gone.
 function restore(used){
  if(!used||document.activeElement!==document.body)return;
  const same=[...panel.querySelectorAll('button,select')].find(x=>used.name?x.name===used.name:x.textContent===used.textContent);
  (same??panel.querySelector('[tabindex="-1"]'))?.focus();
 }
 async function load(used=null){
  let state;
  try{state=await readSyntheticTmdb(ctx);}
  catch{if(host.isConnected)panel.replaceChildren(h('p',{class:'form-error'},'De instelling kon niet worden gelezen.'),button('Opnieuw proberen',e=>load(e.currentTarget)));restore(used);return;}
  if(!host.isConnected)return;
  panel.replaceChildren(...(state.enabled?on(state):off()));restore(used);
 }
 function off(){return [
  h('p',{tabindex:'-1'},h('strong',{},'Uit op dit apparaat')),
  hint('Zoek zelf gegevens op bij een film of serie. Ze blijven alleen in het werkgeheugen en komen nooit in je kluis, synchronisatie of back-up.'),
  h('p',{},h('strong',{},'TMDB ziet straks: '),'je IP-adres, je token, de titel en het jaar die je opzoekt, het TMDB-nummer van wat je bekijkt, en je taal en land.'),
  h('p',{},h('strong',{},'TMDB ziet nooit: '),'je kijkmomenten, beoordelingen en notities.'),
  h('p',{},link('https://www.themoviedb.org/api-terms-of-use','Voorwaarden van TMDB'),' · ',link('https://www.themoviedb.org/privacy-policy','Privacybeleid van TMDB')),
  h('label',{class:'field'},h('span',{},'API-leestoken (API Read Access Token)'),h('input',{type:'password',name:'tmdbToken',disabled:true,autocomplete:'off','aria-describedby':'tmdb-token-hint'})),
  h('p',{class:'hint',id:'tmdb-token-hint'},'Nog niet beschikbaar. Deze versie maakt geen verbinding met TMDB. Je kunt de schermen wel uitproberen met verzonnen gegevens.'),
  button('Uitproberen met verzonnen gegevens',()=>run(()=>enableSyntheticTmdb(ctx,{token:FIXTURE_TOKEN}),'Ingeschakeld met verzonnen gegevens.'),'btn btn-primary')];}
 function on(state){
  const region=h('select',{name:'tmdbRegion'},REGIONS.map(([id,name])=>h('option',{value:id},name+' ('+id+')')));
  region.value=state.region;
  region.addEventListener('change',()=>run(()=>setSyntheticRegion(ctx,region.value),'Land opgeslagen.'));
  return [
   h('p',{tabindex:'-1'},h('strong',{},'Aan op dit apparaat, met verzonnen gegevens')),
   hint('Open een film of serie in de Bibliotheek en kies Opzoeken bij TMDB. Er gaat niets naar TMDB.'),
   h('label',{class:'field'},h('span',{},'Land voor streamingaanbod'),region),
   button('Verbinding testen',()=>run(async()=>{
    const adapter=await openSyntheticTmdbSession(ctx,{transport:previewTransport});
    try{await adapter.configuration();}finally{adapter.close();}
   },'De proef met verzonnen gegevens werkt. Er is geen verzoek verstuurd.')),
   button('Uitschakelen en token wissen',()=>run(()=>disableSyntheticTmdb(ctx),'Uitgeschakeld. Het proeftoken is gewist.'),'btn btn-danger'),
   hint('Opgehaalde gegevens zijn al gewist zodra je de Bibliotheek verlaat. Uitschakelen raakt je eigen titels en kijkgeschiedenis niet.')];
 }
 load();
}
