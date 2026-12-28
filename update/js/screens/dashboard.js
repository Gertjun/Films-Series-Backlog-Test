import {h} from '../core/dom.js';
import {card,emptyState} from '../core/ui.js';
import {dashboardSummary} from '../domain/analytics.js';
const fmt=n=>n.toLocaleString('nl-NL');
const label=t=>t.type==='movie'?'Film':'Serie';
const status={backlog:'Backlog',inProgress:'Bezig',watched:'Bekeken',paused:'Gepauzeerd',stopped:'Gestopt'};
const metric=(title,val,detail)=>h('section',{class:'card card-pad media-summary'},h('h2',{class:'card-title'},title),h('p',{class:'media-summary-value'},val),h('p',{class:'hint'},detail));
function entry(t,detail,open){
 return h('button',{type:'button',class:'film-row dashboard-row',dataset:{dashboardTitle:t.id},onClick:()=>open(t.id)},h('span',{class:'film-row-main'},h('strong',{},t.title),h('span',{class:'hint'},detail)),h('span',{'aria-hidden':'true'},'›'));
}
function list(title,items,describe,open,empty,notes){
 return card(title,h('p',{class:'hint'},notes),items.length?h('div',{class:'film-list'},items.map(t=>entry(t,describe(t),open))):emptyState(empty,'Geen passende geregistreerde titels.'));
}
export function renderDashboard(data,open){
 let d;try{d=dashboardSummary(data);}catch{d=null;}
 if(!d)return [card('Overzicht niet beschikbaar',h('p',{role:'alert'},'De persoonlijke projectie kan niet worden bevestigd. Er worden geen statistieken berekend.'))];
 const c=d.counts,v=d.viewing,known=v.actualCount+v.estimatedCount;
 return [
  card('Films & Series Backlog',h('p',{class:'hint'},'Actuele bibliotheekstand · '+d.day+' · '+d.zone+'. Betwiste titels: '+fmt(c.conflicts)+'; niet opgenomen in de statuskaarten.')),
  h('div',{class:'media-summary-grid',id:'dashboard-metrics'},
   metric('Films in backlog',fmt(c.movieBacklog),'Status Backlog'),
   metric('Series in backlog',fmt(c.seriesBacklog),'Status Backlog'),
   metric('Films bezig',fmt(c.movieInProgress),'Status Bezig'),
   metric('Series bezig',fmt(c.seriesInProgress),'Status Bezig'),
   metric('Werkelijke kijktijd dit jaar',v.actualCount?fmt(v.actualMinutes)+' min':'—',fmt(v.actualCount)+' met werkelijke duur'),
   metric('Geschatte kijktijd dit jaar',v.estimatedCount?fmt(v.estimatedMinutes)+' min':'—',fmt(v.estimatedCount)+' met geschatte duur')),
  card('Dekking kijktijd',h('p',{class:'hint'},fmt(known)+' van '+fmt(v.watchCount)+' toegewezen kijkmomenten met bekende duur; '+fmt(v.unknownDateCount)+' zonder datum en '+fmt(v.ambiguousDateCount)+' met afwijkende dagtijdzone in de kluis. Alleen geobserveerde registraties, geen volledige kijkdekking.')),
  list('Verder kijken',d.ongoing,t=>label(t)+' · '+status[t.status]+(t.type==='series'?(t.conflict?' · Catalogusconflict':t.next?' · Bekende volgende: S'+t.next.season+' A'+t.next.episode+(t.next.label?' — '+t.next.label:'')+(t.catalogComplete?'':' · Catalogus onvolledig/onbevestigd'):' · Geen bekende volgende aflevering') :''),open,'Nog geen kijkgegevens','Bezig of gepauzeerd; geen automatische statusmutatie. Maximaal 10.'),
  list('Prioriteit in backlog',d.priorities,t=>label(t)+' · Prioriteit '+t.priority,open,'Geen prioriteiten','Hoogste handmatige prioriteit eerst. Maximaal 10.'),
  list('Recent toegevoegd',d.recent,t=>label(t)+' · '+new Date(t.createdAt).toLocaleDateString('nl-NL',{timeZone:d.zone})+' · '+(t.conflict?'Conflict':status[t.status]),open,'Nog geen titels toegevoegd','Registratiedatum, geen releasedatum. Maximaal 10.'),
  list('Komende bekende afleveringen',d.upcoming,t=>t.releaseDay+' · S'+t.season+' A'+t.episode,open,'Geen bekende komende afleveringen','Uitsluitend handmatige toekomstige reguliere afleveringen; catalogus kan onvolledig zijn. Geen actuele providerinformatie. Maximaal 10.')
 ];
}
