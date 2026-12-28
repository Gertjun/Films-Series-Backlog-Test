import {h} from '../core/dom.js';
import {card,emptyState} from '../core/ui.js';
import {historyList} from '../domain/history-list.js';
const zone='Europe/Amsterdam';
const pageSize=50;
function section(title,rows,open,description){
 const host=h('div',{class:'stack'});let limit=pageSize;
 function render(){
  const children=rows.slice(0,limit).map(r=>{
   const date=r.precision==='unknown'?'Datum onbekend':r.precision==='day'?r.effectiveAt+' · Alleen dag ('+r.timeZone+')':new Date(r.effectiveAt).toLocaleString('nl-NL',{timeZone:zone})+' · Exact tijdstip ('+zone+')';
   return h('section',{class:'stack metadata-preview-result',dataset:{historyWatch:r.id}},
    h('strong',{},r.title+' · Ronde '+r.cycleNumber+(r.episode?' · S'+r.episode.season+' A'+r.episode.number:'')),
    h('p',{class:'hint'},date),
    h('p',{},(r.durationSource==='unknown'?'Duur onbekend':r.durationMinutes+' min '+(r.durationSource==='actual'?'werkelijk':'geschat'))+' · '+r.service),
    h('p',{class:'hint'},[r.voided?'Ingetrokken':null,r.conflict?'Betwist — niet meetellen':null,r.statusConflict?'Titelstatus betwist':null,r.removed?'Titel verwijderd':null,r.episode?.archived?'Aflevering gearchiveerd':null,r.corrections?r.corrections+' correctie(s)':'Oorspronkelijke registratie'].filter(Boolean).join(' · ')),
    h('button',{type:'button',class:'btn',onClick:()=>open(r.titleId)},'Open titel en kijkmomenten'));
  });
  host.replaceChildren(...children,h('p',{role:'status',class:'hint'},Math.min(limit,rows.length)+' van '+rows.length+' registraties'),limit<rows.length?h('button',{type:'button',class:'btn',onClick:()=>{limit+=pageSize;render();}},'Meer registraties'):h('span',{}));
 }
 render();return card(title,h('p',{class:'hint'},description),host);
}
export function renderHistory(data,open){
 let history;try{history=historyList(data,{zone});}catch{history=null;}
 if(!history)return [card('Geschiedenis niet beschikbaar',h('p',{role:'alert'},'De historische projectie kan niet worden bevestigd.'))];
 if(!Object.values(history).some(xs=>xs.length))return [card('Geschiedenis',emptyState('Nog geen kijkgeschiedenis','Nog geen kijkmomenten geregistreerd.'))];
 return [card('Geschiedenis',h('p',{class:'hint'},'Actuele gecorrigeerde registraties, inclusief intrekkingen en betwiste records. Exacte tijdstippen in '+zone+'; dagregistraties zonder verzonnen tijdstip. Open de titel voor bestaande correctie- en intrekkingsfuncties.')),
  section('Bekende kijkdatum',history.dated,open,'Nieuwste kalenderdag eerst; dagprecisie binnen een dag niet chronologisch geordend.'),
  section('Andere dagtijdzone',history.otherZone,open,'Oorspronkelijke dag en tijdzone, niet omgerekend.'),
  section('Onbekende kijkdatum',history.undated,open,'Geen fictieve datering; volgorde is alleen presentatie.')];
}
