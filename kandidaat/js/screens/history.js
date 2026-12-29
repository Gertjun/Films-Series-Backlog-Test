import {h} from '../core/dom.js';
import {card,emptyState} from '../core/ui.js';
import {historyList} from '../domain/history-list.js';
import {analysisDay} from '../domain/analytics.js';
import {cover} from './cover.js';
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
// Every single record, for whoever wants to check or correct one.
export function renderHistory(data,open){
 let history;try{history=historyList(data,{zone});}catch{history=null;}
 if(!history)return [unavailable()];
 if(!Object.values(history).some(xs=>xs.length))return [card(null,emptyState('Nog geen kijkgeschiedenis','Nog geen kijkmomenten geregistreerd.'))];
 return [h('p',{class:'hint'},'Ook ingetrokken en betwiste kijkmomenten staan hier. Corrigeren doe je op de pagina van de titel.'),
  section('Met kijkdatum',history.dated,open,'Nieuwste dag eerst.'),
  history.otherZone.length?section('Dag in een andere tijdzone',history.otherZone,open,'Oorspronkelijke dag en tijdzone, niet omgerekend.'):null,
  history.undated.length?section('Zonder kijkdatum',history.undated,open,'De app verzint geen datum; de volgorde zegt niets.'):null].filter(Boolean);
}
const unavailable=()=>card('Geschiedenis niet beschikbaar',h('p',{role:'alert'},'De historische projectie kan niet worden bevestigd.'));

const monthName=month=>{const name=new Date(month+'-01T12:00:00Z').toLocaleDateString('nl-NL',{month:'long',timeZone:'UTC'});return name[0].toUpperCase()+name.slice(1);};
const shortDay=day=>new Date(day+'T12:00:00Z').toLocaleDateString('nl-NL',{day:'numeric',month:'short',timeZone:'UTC'});
const amount=(n,one,many)=>n.toLocaleString('nl-NL')+' '+(n===1?one:many);
const hours=minutes=>minutes<60?minutes+' min':Math.round(minutes/60).toLocaleString('nl-NL')+' uur';
const exact=minutes=>[minutes>=60?Math.floor(minutes/60).toLocaleString('nl-NL')+' uur':null,minutes%60||minutes<60?minutes%60+' min':null].filter(Boolean).join(' ');
// A disputed record is shown but never counted; a withdrawn one is left out.
const counted=rows=>rows.filter(r=>!r.conflict);
function countText(rows){
 const films=counted(rows).filter(r=>!r.episode).length,episodes=counted(rows).length-films,disputed=rows.length-films-episodes;
 return [films?amount(films,'film','films'):null,episodes?amount(episodes,'aflevering','afleveringen'):null,disputed?disputed+' betwist, telt niet mee':null].filter(Boolean).join(' · ');
}
function yearCard(year,rows){
 const own=counted(rows),sum=source=>own.filter(r=>r.durationSource===source).reduce((n,r)=>n+r.durationMinutes,0);
 const actual=sum('actual'),estimate=sum('estimate'),unknown=own.filter(r=>r.durationSource==='unknown').length,known=own.length-unknown;
 const part=(name,minutes)=>{const el=h('span',{class:name});el.style.width=100*minutes/(actual+estimate)+'%';return el;};
 return h('section',{class:'card card-pad lookback-year',id:'lookback-summary'},
  h('h2',{},own.length?known?hours(actual+estimate)+' gekeken':'Kijktijd onbekend':'Nog niets gezien in '+year),
  rows.length?h('p',{class:'hint'},countText(rows)):null,
  known?h('div',{class:'analysis-bar-track','aria-hidden':'true'},h('div',{class:'analysis-bar-segments'},part('analysis-actual',actual),part('analysis-estimate',estimate))):null,
  known?h('p',{class:'hint lookback-legend'},h('span',{},exact(actual)+' werkelijk'),h('span',{},exact(estimate)+' geschat')):null,
  unknown?h('p',{class:'hint'},amount(unknown,'kijkmoment','kijkmomenten')+' zonder bekende duur, niet meegeteld in de tijd'):null);
}
// One line per title: its picture, how much was seen, and the last day.
function titleRows(key,rows,state,open){
 const groups=new Map();
 for(const r of rows){if(!groups.has(r.titleId))groups.set(r.titleId,[]);groups.get(r.titleId).push(r);}
 const all=[...groups.values()],host=h('div',{class:'lookback-titles'});let limit=state.limits.get(key)??pageSize;
 function render(){
  host.replaceChildren(...all.slice(0,limit).map(own=>h('button',{type:'button',class:'lookback-title',dataset:{lookbackTitle:own[0].titleId},onClick:()=>open(own[0].titleId)},
   cover(own[0].titleId),h('span',{class:'tile-text'},h('strong',{},own[0].title),h('span',{class:'tile-sub'},countText(own)+(own[0].removed?' · Verwijderd':''))),
   own[0].day?h('span',{class:'hint'},shortDay(own[0].day)):null)),
   ...(limit<all.length?[h('button',{type:'button',class:'btn btn-ghost',onClick:()=>{const first=limit;limit+=pageSize;state.limits.set(key,limit);render();host.children[first].focus();}},'Meer titels')]:[]));
 }
 render();return host;
}
function part(key,label,rows,state,open,note){
 const el=h('details',{class:'detail-row',dataset:{part:key}},h('summary',{},h('h3',{},label),h('span',{class:'detail-value'},countText(rows))));
 // Filled when it opens, so a long history costs nothing until it is asked for.
 const fill=()=>{if(el.open&&el.childElementCount===1)el.append(h('div',{class:'stack'},note?h('p',{class:'hint'},note):null,titleRows(key,rows,state,open)));};
 el.open=state.open.has(key);fill();
 el.addEventListener('toggle',()=>{fill();if(el.open)state.open.add(key);else state.open.delete(key);});
 return el;
}
/** The year at a glance, its months, and the way to all records and figures. */
export function renderMonths(data,open,state,show){
 let history;try{history=historyList(data,{zone});}catch{history=null;}
 const links=h('div',{class:'plain-list'},[['history','Alle kijkmomenten'],['analysis','Alle cijfers']].map(([id,label])=>h('button',{type:'button',class:'plain-row',dataset:{lookback:id},onClick:()=>show(id)},h('span',{},label),h('span',{'aria-hidden':'true'},'›'))));
 if(!history)return [unavailable(),links];
 const seen=rows=>rows.filter(r=>!r.voided),today=analysisDay(Date.now(),zone),known=seen(history.dated),undated=seen(history.undated),otherZone=seen(history.otherZone);
 // The same limit as the figures: a day that has yet to come counts nowhere.
 const dated=known.filter(r=>r.day<=today),future=known.filter(r=>r.day>today);
 const now=today.slice(0,4),years=[...new Set([now,...dated.map(r=>r.day.slice(0,4))])].sort().reverse();
 if(!known.length&&!undated.length&&!otherZone.length)return [card(null,emptyState('Nog geen kijkgeschiedenis','Vink een film of aflevering af, dan zie je hier wat je hebt gezien.')),links];
 if(!years.includes(state.year))state.year=years.find(y=>dated.some(r=>r.day.startsWith(y)))??now;
 const rows=dated.filter(r=>r.day.startsWith(state.year)),months=[...new Set(rows.map(r=>r.day.slice(0,7)))];
 if(state.opened!==state.year){state.opened=state.year;state.open=new Set(months.slice(0,1));state.limits=new Map();}
 const select=h('select',{id:'lookback-year','aria-label':'Jaar',onChange:()=>{state.year=select.value;show('months','#lookback-year');}},years.map(y=>h('option',{value:y},y)));select.value=state.year;
 return [h('div',{class:'lookback-bar'},h('span',{class:'lookback-pick'},select)),yearCard(state.year,rows),
  h('div',{class:'detail-rows'},months.map(m=>part(m,monthName(m),rows.filter(r=>r.day.startsWith(m)),state,open)),
   future.length?part('future','In de toekomst',future,state,open,'Deze kijkdag moet nog komen en telt niet mee. Klopt de datum niet, corrigeer die dan op de pagina van de titel.'):null,
   undated.length?part('undated','Zonder datum',undated,state,open,'Van deze kijkmomenten is de dag niet bekend. Ze tellen bij geen enkel jaar mee.'):null,
   otherZone.length?part('otherZone','Andere tijdzone',otherZone,state,open,'De dag is in een andere tijdzone vastgelegd en wordt niet omgerekend. Ze tellen bij geen enkel jaar mee.'):null),links];
}
