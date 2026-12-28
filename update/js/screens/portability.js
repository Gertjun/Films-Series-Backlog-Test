import {h,saveFile} from '../core/dom.js';
import {card} from '../core/ui.js';
import {encodePortable,preparePortableImport,discardPortableImport,commitPortableImport,MAX_PORTABLE_BYTES,PortableCapacityError} from '../data/portability.js';
const labels={mediaTitles:'Titels',seasons:'Seizoenen',episodes:'Afleveringen',watchCycles:'Kijkrondes',watchRecords:'Kijkmomenten',ratings:'Beoordelingen',collections:'Collecties',collectionMembers:'Collectielidmaatschappen',streamingServices:'Kijkdiensten',events:'Gebeurtenissen',historyCheckpoints:'Checkpoints',historyConflicts:'Conflicten'};
const button=(text,onClick,props={})=>h('button',{type:'button',class:'btn',onClick,...props},text);
export function renderPortability(ctx){
 const host=h('div',{id:'portable-data',class:'stack'}),panel=h('div',{id:'portable-preview',class:'stack'}),status=h('p',{id:'portable-status',role:'status','aria-live':'polite'});
 let current=null,serial=0,busy=false,timer,signal,observer,listener,started=0;
 const file=h('input',{id:'portable-file',type:'file',accept:'.json,application/json'});
 const ready=()=>host.isConnected&&!ctx.getExternalRequestSignal().aborted;
 function clear(message=''){
  serial++;if(current)discardPortableImport(current);current=null;
  document.removeEventListener('settings:open',onSettings);clearTimeout(timer);signal?.removeEventListener('abort',listener);observer?.disconnect();signal=null;observer=null;listener=null;
  panel.replaceChildren();file.value='';status.textContent=message;
 }
 const onSettings=()=>clear('Importvoorbeeld gewist.');
 function arm(){
  signal=ctx.getExternalRequestSignal();if(signal.aborted)return false;
  listener=()=>clear('Importvoorbeeld gewist.');signal.addEventListener('abort',listener,{once:true});
  observer=new MutationObserver(()=>{if(!host.isConnected)clear();});observer.observe(document.body,{childList:true,subtree:true});document.addEventListener('settings:open',onSettings);
  started=Date.now();timer=setTimeout(()=>clear('Importvoorbeeld verlopen. Lees het bestand opnieuw.'),5*60*1000);return true;
 }
 function show(review,valid){
  const confirm=button('Import samenvoegen',async()=>{
   if(busy||!valid())return;
   if(!ctx.confirm('De getoonde JSON-gegevens historiebehoudend samenvoegen? Dit is geen vervanging van de kluis.'))return;
   busy=true;confirm.disabled=true;
   const handle=current;current=null;
   try{
    const result=await commitPortableImport(ctx,handle,{isCurrent:valid});
    if(result.changed)ctx.toast('Import lokaal opgeslagen.','ok');else if(valid())clear('Geen wijzigingen nodig.');
   }catch{if(valid())clear('Import niet bevestigd. Controleer de kluis en eventuele opslagmelding; maak daarna een nieuw voorbeeld.');}
   finally{busy=false;}
  },{id:'portable-commit',disabled:review.unchanged});
  panel.replaceChildren(h('h3',{},'Importvoorbeeld'),h('p',{class:'hint'},'Bestandsmoment: '+review.exportedAt+' (geen bewijs van historische herkomst). Alle identiteiten en bestaande gebeurtenissen blijven behouden.'),
   h('div',{class:'analysis-table-wrap',role:'region',tabindex:'0','aria-label':'Importtabel, horizontaal verschuifbaar'},h('table',{class:'analysis-table'},h('thead',{},h('tr',{},['Onderdeel','Huidig','Bestand','Resultaat','Nieuw','Gewijzigd'].map(x=>h('th',{scope:'col'},x)))),h('tbody',{},review.counts.map(c=>h('tr',{dataset:{portableCollection:c.key}},h('th',{scope:'row'},labels[c.key]),...[c.current,c.incoming,c.result,c.added,c.changed].map(n=>h('td',{},n))))))),
   h('p',{},review.openConflicts+' open historische conflicten in het resultaat. Onbekende historische dekking kan blijven bestaan.'),
   h('p',{},review.possibleDuplicateTitles.length+' mogelijk gelijknamige titels met andere UUID’s; geen automatische samenvoeging.'),
   ...review.possibleDuplicateTitles.slice(0,20).map(t=>h('p',{class:'hint'},t.title+' · '+t.type+' · '+t.id.slice(-8))),
   review.unchanged?h('p',{role:'status'},'Geen wijzigingen nodig.'):h('p',{class:'hint'},'Controleer het voorbeeld voordat je importeert.'),
   confirm,button('Importvoorbeeld wissen',()=>clear('Importvoorbeeld gewist.')));
 }
 file.addEventListener('change',async()=>{
  const selected=file.files?.[0];clear();if(!selected||!ready()||busy)return;
  if(selected.size>MAX_PORTABLE_BYTES){status.textContent='Bestand te groot (maximaal 16 MiB).';return;}
  if(!arm())return;const ticket=serial,session=signal;
  const valid=()=>ticket===serial&&host.isConnected&&!session.aborted&&Date.now()>=started&&Date.now()-started<5*60*1000&&ctx.getExternalRequestSignal()===session;
  status.textContent='Bestand lokaal controleren…';
  try{
   const bytes=new Uint8Array(await selected.arrayBuffer());if(!valid())return;
   const review=preparePortableImport(ctx.data,bytes);if(!valid()){discardPortableImport(review.handle);return;}
   current=review.handle;show(review,valid);status.textContent='Importvoorbeeld gereed. Nog niets opgeslagen.';
  }catch(e){if(valid())clear(e instanceof PortableCapacityError?e.message+' Niets geïmporteerd. De recordgrens geldt ook voor het samengevoegde resultaat.':'Bestand geweigerd. Controleer formaat, versie, grootte, externe ID’s en historische integriteit.');}
 });
 host.append(h('p',{class:'hint'},'Persoonlijke JSON bevat leesbare titels, notities en kijkhistorie, ook logisch verwijderde en ingetrokken registraties. Geen wachtwoord, sleutel, passkey, token of synchronisatieadministratie.'),
  button('Persoonlijke JSON exporteren',async()=>{
   if(!ready()||busy)return;
   if(ctx.getStorageStatus().pending){status.textContent='Los eerst de openstaande opslagfout op.';return;}
   if(!ctx.confirm('Onversleutelde JSON exporteren? Iedereen met het bestand kan de persoonlijke gegevens lezen. Gebruik voor veilig herstel bij voorkeur een versleutelde back-up.'))return;
   if(!ready())return;
   try{const text=encodePortable(ctx.data);await saveFile('films-series-backlog-persoonlijk.json',text,'application/json');}
   catch(e){if(ready())status.textContent=e instanceof PortableCapacityError?e.message+' Geen gedeeltelijk bestand gemaakt. Gebruik zo nodig de versleutelde back-up en controleer die.':'Export niet mogelijk. Controleer de gegevens en exportgrens; gebruik zo nodig de versleutelde back-up.';}
  }),
  h('label',{class:'field'},h('span',{},'Persoonlijk JSON-bestand kiezen (max. 16 MiB en 20.000 records)'),file),
  status,panel,
  h('p',{class:'hint'},'Beide grenzen gelden voor import- en exportbestanden. Het samengevoegde resultaat mag ook maximaal 20.000 records bevatten. Er worden geen records weggelaten. Import voegt geldige gegevens samen, zonder de actuele sleutel of apparaatinstellingen te vervangen. CSV is een afzonderlijke beperkte bibliotheekuitwisseling. De technische Core-export in Instellingen is géén persoonlijk JSON-importbestand en kan synchronisatieadministratie bevatten.'),
  button('Versleutelde back-up en herstel',()=>{clear();ctx.openSettings('backup');}));
 return card('Import en export',host);
}
