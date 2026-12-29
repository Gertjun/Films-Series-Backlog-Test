import {h} from '../core/dom.js';
import {card,emptyState,chartCard} from '../core/ui.js';
import {analyzeYear,analysisDay} from '../domain/analytics.js';
const zone='Europe/Amsterdam';
const months=['jan','feb','mrt','apr','mei','jun','jul','aug','sep','okt','nov','dec'];
const monthLabel=m=>months[Number(m.month.slice(5))-1]+(m.partial?'*':'');
const reason={noBaseline:'Geen bewezen beginstand',historyGap:'Historiegat',baselineMismatch:'Beginstand niet bewezen',checkpointIncomplete:'Checkpoint onvolledig',causalTimeAmbiguity:'Onzekere causale tijdvolgorde',missingTitleOrigin:'Titelherkomst ontbreekt',historicalConflict:'Historisch conflict',projectionMismatch:'Projectie niet gevalideerd',simultaneousStockAmbiguity:'Gelijktijdige onvergelijkbare backlogwijzigingen',calendarBoundary:'Kalendergrens onbekend'};
const fmt=n=>n.toLocaleString('nl-NL');
const minutes=n=>fmt(n)+' min';
const value=(n,unit=fmt)=>n===null?'Onbekend':unit(n);
const stat=(label,n,hint)=>h('section',{class:'card card-pad media-summary'},h('h3',{class:'card-title'},label),h('p',{class:'media-summary-value'},n),h('p',{class:'hint'},hint));
// A table that opens on request; the charts and totals stay in view.
const fold=(title,...body)=>h('details',{class:'detail-row',dataset:{figures:title}},h('summary',{},h('h3',{},title)),h('div',{class:'stack'},body));
function table(headers,rows){
 return h('div',{class:'analysis-table-wrap',role:'region',tabindex:'0','aria-label':'Gegevenstabel, horizontaal verschuifbaar'},h('table',{class:'analysis-table'},h('thead',{},h('tr',{},headers.map(x=>h('th',{scope:'col'},x)))),h('tbody',{},rows.map(r=>h('tr',{},r.map((v,i)=>h(i?'td':'th',i?{}:{scope:'row'},v)))))));
}
const svg=(name,attrs,...children)=>{
 const el=document.createElementNS('http://www.w3.org/2000/svg',name);
 for(const [k,v] of Object.entries(attrs))el.setAttribute(k,String(v));
 el.append(...children);return el;
};
function backlogPlot(report){
 const width=640,height=240,left=45,right=20,top=18,bottom=38,plotW=width-left-right,plotH=height-top-bottom;
 const counts=report.months.map(m=>m.backlog.byType?['movie','series'].map(t=>m.backlog.byType[t].backlog):null);
 const max=Math.max(1,...counts.filter(Boolean).flat()),x=i=>left+plotW*(report.months.length===1?.5:i/Math.max(1,report.months.length-1)),y=v=>top+plotH*(1-v/max);
 const node=svg('svg',{viewBox:'0 0 '+width+' '+height,role:'img','aria-label':'Backlogstand films en series per maand. Onbekende maanden hebben geen lijn of punt.'});
 for(const v of [...new Set([0,Math.round(max/2),max])]){node.append(svg('line',{x1:left,x2:width-right,y1:y(v),y2:y(v),class:'analysis-gridline'}),svg('text',{x:left-7,y:y(v)+4,'text-anchor':'end',class:'analysis-axis'},String(v)));}
 for(let i=0;i<counts.length;i++){node.append(svg('text',{x:x(i),y:height-13,'text-anchor':'middle',class:'analysis-axis'},monthLabel(report.months[i])));if(!counts[i])node.append(svg('text',{x:x(i),y:top+12,'text-anchor':'middle',class:'analysis-axis'},'?'));}
 for(let k=0;k<2;k++){
  const cls=k?'analysis-series':'analysis-movie';
  for(let i=0;i<counts.length;i++)if(counts[i]){
   if(i>0&&counts[i-1]&&report.months[i].flow.coverage==='known')node.append(svg('line',{x1:x(i-1),y1:y(counts[i-1][k]),x2:x(i),y2:y(counts[i][k]),class:cls+' analysis-line'}));
   node.append(svg(k?'rect':'circle',k?{x:x(i)-4,y:y(counts[i][k])-4,width:8,height:8,class:cls}:{cx:x(i),cy:y(counts[i][k]),r:4,class:cls}));
  }
 }
 return node;
}
function barSegment(cls,percentage){const node=h('span',{class:cls});node.style.width=percentage+'%';return node;}
function viewingPlot(report){
 const max=Math.max(1,...report.months.map(m=>(m.viewing?.actualMinutes??0)+(m.viewing?.estimatedMinutes??0)));
 return h('div',{class:'analysis-bars',role:'img','aria-label':'Geregistreerde werkelijke en geschatte minuten per maand. Geen balk bij ontbrekende duur.'},report.months.map(m=>{
  const v=m.viewing,known=v&&(v.actualCount+v.estimatedCount)>0;
  return h('div',{class:'analysis-bar-row'},h('span',{},monthLabel(m)),h('div',{class:'analysis-bar-track'},known?h('div',{class:'analysis-bar-segments'},barSegment('analysis-actual',100*v.actualMinutes/max),barSegment('analysis-estimate',100*v.estimatedMinutes/max)):h('span',{class:'hint'},'—')),h('span',{},known?minutes(v.actualMinutes+v.estimatedMinutes):'—'));
 }));
}
function safeChart(title,draw,ctx){
 const chart=chartCard({title,render:host=>host.replaceChildren(draw())});
 // Core privacy/lock/pagehide closes enlarged charts (top-layer dialogs)
 // as well as clearing the plot. Re-render or re-enter to open again.
 const signal=ctx.getExternalRequestSignal();
 if(signal.aborted)chart.setPrivate(true);
 else {
  const close=()=>{chart.setPrivate(true);observer.disconnect();signal.removeEventListener('abort',close);};
  const observer=new MutationObserver(()=>{if(!chart.element.isConnected)close();});
  signal.addEventListener('abort',close,{once:true});
  observer.observe(document.body,{childList:true,subtree:true});
 }
 return chart.element;
}
function breakdown(title,group,note){
 return fold(title,h('p',{class:'hint'},note),group.length?table(['Groep','Kijkmomenten','Werkelijk','Geschat','Duur onbekend'],group.map(g=>[g.label,fmt(g.watchCount),g.actualCount?minutes(g.actualMinutes):'—',g.estimatedCount?minutes(g.estimatedMinutes):'—',fmt(g.unknownDurationCount)])):emptyState('Geen geregistreerde kijkmomenten','Geen toewijsbare observaties in deze periode.'));
}
function ratingsCard(title,r,note){
 return fold(title,h('p',{class:'hint'},note),h('p',{},fmt(r.ratedCount)+' beoordeeld · '+fmt(r.unratedCount)+' onbeoordeeld · Gemiddeld: '+(r.average===null?'Onbekend':r.average.toLocaleString('nl-NL',{maximumFractionDigits:2}))),table(['Score','Aantal'],r.distribution.filter(x=>x.count).map(x=>[fmt(x.score),fmt(x.count)])));
}
function comparisonCard(comparison){
 if(!comparison)return fold('Jaarvergelijking',h('p',{class:'hint'},'Geen vergelijkbaar voorafgaand kalenderjaar.'));
 const a=comparison.current,b=comparison.previous,ta=a.totals,tb=b.totals;
 if(!ta||!tb)return fold('Jaarvergelijking',h('p',{},'Onbekend'));
 const duration=(t,k)=>t[k+'Count']?minutes(t[k+'Minutes']):'—';
 const delta=(x,y)=>x===null||y===null?'Onbekend':(x-y>0?'+':'')+fmt(x-y);
 return fold('Jaarvergelijking',h('p',{class:'hint'},'Gelijke kalenderperiode (schrikkeldag zo nodig 28 februari). Verschillen betreffen uitsluitend geregistreerde observaties, geen volledige kijkdekking. Onbekende duur wordt niet als nul vergeleken.'),h('p',{id:'analysis-comparison-period'},a.from+' t/m '+a.to+' tegenover '+b.from+' t/m '+b.to),
  table(['Kenmerk','Gekozen jaar','Vorig jaar','Verschil'],[
   ['Filmregistraties',fmt(ta.filmWatches),fmt(tb.filmWatches),delta(ta.filmWatches,tb.filmWatches)],
   ['Afleveringsregistraties',fmt(ta.episodeWatches),fmt(tb.episodeWatches),delta(ta.episodeWatches,tb.episodeWatches)],
   ['Werkelijke minuten',duration(ta,'actual'),duration(tb,'actual'),delta(ta.actualCount?ta.actualMinutes:null,tb.actualCount?tb.actualMinutes:null)],
   ['Geschatte minuten',duration(ta,'estimated'),duration(tb,'estimated'),delta(ta.estimatedCount?ta.estimatedMinutes:null,tb.estimatedCount?tb.estimatedMinutes:null)],
   ['Duur onbekend',fmt(ta.unknownDurationCount),fmt(tb.unknownDurationCount),delta(ta.unknownDurationCount,tb.unknownDurationCount)],
   ['Betwiste registraties uitgesloten',fmt(ta.excludedConflictCount),fmt(tb.excludedConflictCount),'—']
  ]));
}
function content(report,ctx){
 if(!report.totals)return [card('Analyse niet beschikbaar',h('p',{role:'alert'},'De historische projectie kan niet worden bevestigd. Er worden geen statistieken berekend.'))];
 const t=report.totals,known=t.actualCount+t.estimatedCount;
 const backlog=report.months.map(m=>{const b=m.backlog;return [monthLabel(m),b.byType?fmt(b.byType.movie.backlog):'Onbekend',b.byType?fmt(b.byType.series.backlog):'Onbekend',b.counts?fmt(b.counts.inProgress):'Onbekend',b.counts?fmt(b.total):'Onbekend',b.coverage==='known'?'Geregistreerde stand':reason[b.reason]??'Onbekend'];});
 return [
  h('p',{class:'hint',id:'analysis-coverage'},'Periode '+report.from+' t/m '+report.to+' · '+report.zone+'. Kijkcijfers zijn uitsluitend geregistreerde, gecorrigeerde observaties; geen garantie op volledige kijkhistorie. * Lopende maand: stand op meetmoment.'),
  t.watchCount===0?emptyState('Nog geen analysegegevens','Geen toewijsbare kijkmomenten in deze periode. Historische standen kunnen wel beschikbaar zijn.'):null,
  h('div',{class:'media-summary-grid'},stat('Filmregistraties',fmt(t.filmWatches),'Herhaalde kijkbeurten tellen afzonderlijk'),stat('Afleveringsregistraties',fmt(t.episodeWatches),'Geen unieke afleveringtelling'),stat('Werkelijke kijktijd',t.actualCount?minutes(t.actualMinutes):'—',fmt(t.actualCount)+' met werkelijke duur'),stat('Geschatte kijktijd',t.estimatedCount?minutes(t.estimatedMinutes):'—',fmt(t.estimatedCount)+' met geschatte duur')),
  fold('Dekking kijkregistraties',h('p',{id:'analysis-known-duration'},fmt(known)+' van '+fmt(t.watchCount)+' toegewezen kijkmomenten met bekende duur.'),h('p',{},fmt(t.unknownDurationCount)+' in periode met onbekende duur; '+fmt(t.excludedConflictCount)+' betwiste registraties in periode uitgesloten.'),h('p',{class:'hint'},fmt(t.unknownDateCount)+' zonder datum en '+fmt(t.ambiguousDateCount)+' met afwijkende dagtijdzone in de gehele kluis. Niet toegewezen aan een jaar.')),
  safeChart('Backlog in de tijd',()=>h('div',{class:'stack'},h('p',{class:'hint'},'Films (cirkel) en series (vierkant), alleen status Backlog. ? = onbekend; lijn ontbreekt ook bij onbewezen tussentijdse stroom.'),backlogPlot(report)),ctx),
  fold('Historische standen',h('p',{class:'hint'},'Maandeinde in gekozen tijdzone op basis van registratietijd, niet kijkdatum. Actieve titels per UUID; onbekende standen zijn geen nul. Totaal omvat alle niet-verwijderde statussen.'),table(['Maand','Films backlog','Series backlog','Bezig','Totaal','Dekking'],backlog)),
  fold('Bruto instroom en uitstroom',h('p',{class:'hint'},'Iedere bewezen overgang naar of uit Backlog telt, ook bij herhaalde overgangen. Geen stroomcijfers zonder bekende begin- en eindstand en doorlopende historie.'),table(['Maand','Films in','Films uit','Series in','Series uit','Dekking'],report.months.map(m=>{const f=m.flow;return [monthLabel(m),f.byType?fmt(f.byType.movie.inflow):'Onbekend',f.byType?fmt(f.byType.movie.outflow):'Onbekend',f.byType?fmt(f.byType.series.inflow):'Onbekend',f.byType?fmt(f.byType.series.outflow):'Onbekend',f.coverage==='known'?'Geregistreerde stroom':reason[f.reason]??'Onbekend'];}))),
  fold('Backlogleeftijd',h('p',{class:'hint'},'Aantal verstreken hele dagen (24 uur) sinds de laatste bewezen instroom, op laatste meetmoment van het gekozen jaar. Huidige titelnamen; onbekende start na een historiegat blijft onbekend.'),report.backlogAge.rows===null?h('p',{},reason[report.backlogAge.reason]??'Onbekend'):report.backlogAge.rows.length?table(['Titel','Type','Dagen'],report.backlogAge.rows.map(r=>[r.label,r.type==='movie'?'Film':'Serie',value(r.days)])):emptyState('Geen titels in backlog','Bekende stand op het meetmoment.')),
  safeChart('Kijktijd per maand',()=>h('div',{class:'stack'},h('p',{class:'hint'},'Volle balk = werkelijk; gearceerd = geschat. — = geen bekende duur. Niet geregistreerde tijd is onbekend.'),viewingPlot(report)),ctx),
  fold('Kijkmomenten per maand',table(['Maand','Films','Afleveringen','Werkelijk','Geschat','Duur onbekend'],report.months.map(m=>{const v=m.viewing;return [monthLabel(m),fmt(v.filmWatches),fmt(v.episodeWatches),v.actualCount?minutes(v.actualMinutes):'—',v.estimatedCount?minutes(v.estimatedMinutes):'—',fmt(v.unknownDurationCount)];}))),
  comparisonCard(report.comparison),
  fold('Kijkgedrag',h('p',{class:'hint'},'Unieke kalenderdagen, titels, afleverings-ID’s en kijkrondes met toegewezen observaties. Herhaalde kijkmomenten blijven afzonderlijke registraties.'),h('p',{id:'analysis-behavior'},fmt(report.behavior.viewingDays)+' kijkdagen · '+fmt(report.behavior.distinctTitles)+' unieke titels · '+fmt(report.behavior.distinctEpisodes)+' unieke afleveringen · '+fmt(report.behavior.distinctCycles)+' kijkrondes'),table(['Weekdag','Registraties','Werkelijk','Geschat'],report.behavior.weekdays.map((d,i)=>[['Maandag','Dinsdag','Woensdag','Donderdag','Vrijdag','Zaterdag','Zondag'][i],fmt(d.watchCount),d.actualCount?minutes(d.actualMinutes):'—',d.estimatedCount?minutes(d.estimatedMinutes):'—']))),
  breakdown('Werkelijk gebruikte kijkdiensten',report.groups.services,'Handmatig geregistreerde dienst, inclusief archief en onbekend; geen actuele beschikbaarheid.'),
  breakdown('Genres',report.groups.genres,'Huidige handmatige genre-indeling van bekeken titels. Meerdere genres per titel: aantallen zijn niet optelbaar. Geen historische genreclaim.'),
  breakdown('Series',report.groups.series,'Afleveringsregistraties, inclusief herhaalde kijkmomenten.'),
  breakdown('Seizoenen',report.groups.seasons,'Huidige cataloguslabels; ook gearchiveerde afleveringen behouden hun kijkregistraties.'),
  breakdown('Kijkrondes',report.groups.cycles,'Stabiele ronde-identiteit met herkenbare UUID-suffix; geen samenvoeging van rondes.'),
  ratingsCard('Huidige titelbeoordelingen',report.ratings,'Actuele titelratings van niet-verwijderde titels, geen historische jaarrating.'),
  ratingsCard('Huidige kijkrondebeoordelingen',report.roundRatings,'Actuele rondescores van niet-verwijderde titels, per stabiele kijkronde. Onbeoordeeld is niet nul.')
 ];
}
export function renderAnalysis(root,ctx,year){
 const now=new Date().toISOString(),currentYear=Number(analysisDay(Date.parse(now),zone).slice(0,4));
 const previous=root.querySelector('#analysis-year')?.value;
 const input=h('input',{id:'analysis-year',type:'number',min:1,max:currentYear,required:true,step:1,value:previous??year??currentYear});
 const result=h('div',{id:'analysis-results',class:'stack'}),error=h('p',{role:'alert',class:'form-error',hidden:true});
 function render(){
  error.hidden=true;
  const opened=[...root.querySelectorAll('[data-figures][open]')].map(el=>el.dataset.figures);
  try{const report=analyzeYear(ctx.data,{year:Number(input.value),zone,asOf:now});result.replaceChildren(...content(report,ctx).filter(Boolean));
   for(const el of result.querySelectorAll('[data-figures]'))el.open=opened.includes(el.dataset.figures);}
  catch{result.replaceChildren();error.textContent='Analyse niet beschikbaar voor dit jaar. Controleer de invoer.';error.hidden=false;}
 }
 const form=h('form',{id:'analysis-controls',class:'stack'},h('label',{class:'field'},h('span',{},'Analysejaar'),input),h('p',{class:'hint'},'Tijdzone: '+zone+' · Jaarselectie wordt niet opgeslagen.'),h('button',{type:'submit',class:'btn btn-primary'},'Toon analyse'),error);
 form.addEventListener('submit',e=>{e.preventDefault();render();});
 render();root.replaceChildren(card('Alle cijfers',form),result);
}
