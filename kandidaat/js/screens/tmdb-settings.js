// App-owned settings page: the personal TMDB token, the country and the credits.
import {h} from '../core/dom.js';
import {card} from '../core/ui.js';
import {TMDB_NOTICE} from '../provider/tmdb-normalization.js';
import {isReadToken} from '../provider/tmdb-adapter.js';
import {REGIONS,readTmdb,enableTmdb,setTmdbRegion,disableTmdb,openTmdbSession} from '../provider/tmdb-session.js';
import {tmdbLogo} from './tmdb-credit.js';
const button=(label,fn,cls='btn')=>h('button',{type:'button',class:cls,onClick:fn},label);
const link=(href,label)=>h('a',{href,target:'_blank',rel:'noopener noreferrer'},label);
const hint=(...text)=>h('p',{class:'hint'},...text);
function credits(){
 return card('Bronnen',tmdbLogo(),h('p',{lang:'en',id:'tmdb-notice'},TMDB_NOTICE),
  hint('Afbeeldingen en filmgegevens komen van TMDB. Streamingaanbod komt van JustWatch, via TMDB.'),
  h('p',{},link('https://www.themoviedb.org','TMDB'),' · ',link('https://www.justwatch.com','JustWatch')));
}
const errors={
 auth:'TMDB accepteert het token niet. Er is niets opgeslagen of gewijzigd.',
 network:'Geen verbinding met TMDB. Probeer het later opnieuw.',
 timeout:'TMDB reageert te traag. Probeer het later opnieuw.',
 quota:'TMDB vraagt om te wachten. Probeer het over een minuut opnieuw.',
 invalid:'TMDB gaf een antwoord dat de app niet vertrouwt.'};
export function renderTmdbSettings(section,ctx){
 const host=h('div',{id:'tmdb-settings',class:'stack'}),status=h('p',{role:'status','aria-live':'polite',id:'tmdb-settings-status'});
 const panel=h('div',{class:'stack'},hint('Instelling laden…'));
 host.append(card('Filmgegevens van TMDB',panel,status),credits());
 section.replaceChildren(host);
 let busy=false;
 // One action at a time; nothing is written after the page was left.
 async function run(work,done,keep=false){
  if(busy||!host.isConnected)return;
  const used=panel.contains(document.activeElement)?document.activeElement:null;
  busy=true;status.textContent='Bezig…';
  let message,failed=false;
  try{await work();message=done;}
  catch(error){message=errors[error?.code]??'Dat is niet gelukt. Probeer het opnieuw.';failed=true;}
  busy=false;
  if(!host.isConnected)return;
  // A refused token stays in the field, so that it can be corrected.
  if(!failed||!keep)await load(used);
  if(host.isConnected)status.textContent=message;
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
  try{state=await readTmdb(ctx);}
  catch{if(host.isConnected)panel.replaceChildren(h('p',{class:'form-error'},'De instelling kon niet worden gelezen.'),button('Opnieuw proberen',e=>load(e.currentTarget)));restore(used);return;}
  if(!host.isConnected)return;
  panel.replaceChildren(...(state.enabled?on(state):off()));restore(used);
 }
 function off(){
  const token=h('input',{type:'password',name:'tmdbToken',required:true,maxlength:2048,autocomplete:'off',autocapitalize:'off',spellcheck:'false','aria-describedby':'tmdb-token-hint'});
  const terms=h('input',{type:'checkbox',name:'tmdbTerms',required:true});
  const form=h('form',{id:'tmdb-enable',class:'stack'},
   h('label',{class:'field'},h('span',{},'API-leestoken (API Read Access Token)'),token),
   h('p',{class:'hint',id:'tmdb-token-hint'},'De lange code met twee punten erin, dus niet de korte API-sleutel. De app bewaart hem versleuteld, alleen op dit apparaat.'),
   h('label',{class:'check'},terms,h('span',{},'Ik ga akkoord met de voorwaarden van TMDB en gebruik de gegevens alleen persoonlijk.')),
   h('button',{type:'submit',class:'btn btn-primary'},'Opslaan en inschakelen'));
  form.addEventListener('submit',event=>{
   event.preventDefault();
   const value=token.value.trim().replace(/^Bearer\s+/i,'');
   if(!isReadToken(value)){
    status.textContent=/^[a-f0-9]{32}$/i.test(value)?'Dit is de korte API-sleutel. Kopieer bij TMDB het API-leestoken (API Read Access Token).':'Dit is geen geldig API-leestoken. Kopieer de hele code.';
    token.focus();return;
   }
   run(async()=>{await enableTmdb(ctx,{token:value});token.value='';},'Ingeschakeld. TMDB accepteert het token.',true);
  });
  return [
   h('p',{tabindex:'-1'},h('strong',{},'Uit op dit apparaat')),
   hint('Toon echte afbeeldingen bij je films en series en zoek gegevens op. Alles van TMDB blijft in het werkgeheugen en komt nooit in je kluis, synchronisatie of back-up.'),
   h('p',{},h('strong',{},'TMDB ziet: '),'je IP-adres, je token, de titel en het jaar van films en series die in beeld komen of die je opzoekt, het TMDB-nummer van wat je bekijkt, en je taal en land.'),
   h('p',{},h('strong',{},'TMDB ziet nooit: '),'je kijkmomenten, beoordelingen en notities.'),
   h('p',{},link('https://www.themoviedb.org/settings/api','Token aanvragen bij TMDB'),' · ',link('https://www.themoviedb.org/api-terms-of-use','Voorwaarden'),' · ',link('https://www.themoviedb.org/privacy-policy','Privacybeleid')),
   form];
 }
 function on(state){
  const region=h('select',{name:'tmdbRegion'},REGIONS.map(([id,name])=>h('option',{value:id},name+' ('+id+')')));
  region.value=state.region;
  region.addEventListener('change',()=>run(()=>setTmdbRegion(ctx,region.value),'Land opgeslagen.'));
  return [
   h('p',{tabindex:'-1'},h('strong',{},'Aan op dit apparaat')),
   hint('Afbeeldingen verschijnen bij titels die in beeld zijn. Klopt er een niet of ontbreekt hij, vul dan het jaar van de titel in.'),
   h('label',{class:'field'},h('span',{},'Land voor streamingaanbod'),region),
   button('Verbinding testen',()=>run(async()=>{
    const adapter=await openTmdbSession(ctx);
    try{await adapter.configuration();}finally{adapter.close();}
   },'De verbinding met TMDB werkt.')),
   button('Uitschakelen en token wissen',()=>run(()=>disableTmdb(ctx),'Uitgeschakeld. Het token is van dit apparaat gewist.'),'btn btn-danger'),
   hint('Uitschakelen raakt je eigen titels en kijkgeschiedenis niet.')];
 }
 load();
}
