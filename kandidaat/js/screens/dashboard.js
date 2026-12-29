import {h} from '../core/dom.js';
import {card,emptyState} from '../core/ui.js';
import {dashboardSummary} from '../domain/analytics.js';
import {listMedia,isFinished} from '../domain/films.js';
import {seriesProjectionIndex} from '../domain/series.js';
import {cover} from './cover.js';
import {tile,tick,upNext,filmSub} from './tiles.js';
const MAX_FOUND=12;
const plural=(n,one,many)=>n.toLocaleString('nl-NL')+' '+(n===1?one:many);
const date=day=>new Date(day+'T12:00:00Z').toLocaleDateString('nl-NL',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
const row=(title,detail,onClick)=>h('button',{type:'button',class:'plain-row',onClick},h('strong',{},title),h('span',{class:'hint'},detail));

function shelf(type,titles,conflicted,goLibrary){
 const open=titles.filter(t=>t.type===type&&!isFinished(t,conflicted)),busy=open.filter(t=>t.status==='inProgress'&&!conflicted.has(t.id)).length;
 return h('button',{type:'button',class:'card media-summary',dataset:{shelf:type},onClick:()=>goLibrary(type,{view:'list',filter:{}})},
  h('span',{class:'cover-fan','aria-hidden':'true'},[...open].sort((a,b)=>b.priority-a.priority||(a.id<b.id?-1:1)).slice(0,3).reverse().map(t=>cover(t.id))),
  h('strong',{},type==='movie'?'Films':'Series'),h('span',{class:'media-summary-value'},open.length.toLocaleString('nl-NL')+' op de lijst'),h('span',{class:'hint'},busy.toLocaleString('nl-NL')+' bezig'));
}
export function renderDashboard(root,ctx,open,goLibrary){
 const data=ctx.data;let d;try{d=dashboardSummary(data);}catch{d=null;}
 if(!d)return [card('Start niet beschikbaar',h('p',{role:'alert'},'De persoonlijke projectie kan niet worden bevestigd. Er worden geen statistieken berekend.'))];
 const active=data.mediaTitles.filter(t=>t.removedAt===null),byId=new Map(active.map(t=>[t.id,t])),index=seriesProjectionIndex(data);
 const conflicted=new Set(data.historyConflicts.filter(c=>c.state==='open').map(c=>c.aggregateId)),disputed=active.filter(t=>conflicted.has(t.id));
 const show=(t,wide)=>{
  const next=t.type==='series'?upNext(index,t):null,conflict=conflicted.has(t.id)||!!next?.progress.conflict;
  return tile(t,{open,conflict,sub:next?next.text+(wide&&next.episode?.label?' · '+next.episode.label:''):filmSub(t),className:wide?'tile-wide':'',dataset:{dashboardTitle:t.id},
   action:wide&&next&&!conflict?tick(root,ctx,t,next,data):null});
 };
 const query=h('input',{type:'search',name:'startQuery',placeholder:'Zoek een film of serie','aria-label':'Zoek een film of serie',autocomplete:'off'});
 const found=h('div',{class:'stack',hidden:true}),home=h('div',{class:'start-home'});
 query.addEventListener('input',()=>{
  const asked=query.value.trim()!=='',rows=asked?listMedia(ctx.data,{query:query.value}):[];
  found.hidden=!asked;home.hidden=asked;
  found.replaceChildren(h('p',{class:'hint',role:'status'},rows.length?plural(rows.length,'titel','titels')+' gevonden'+(rows.length>MAX_FOUND?', de eerste '+MAX_FOUND+' staan hier':''):'Niets gevonden'),
   h('div',{class:'cover-grid cover-grid-movie'},rows.slice(0,MAX_FOUND).map(t=>show(t,false))));
 });
 home.append(
  disputed.length?h('section',{class:'notice',role:'alert'},h('strong',{},plural(disputed.length,'titel heeft','titels hebben')+' een conflict in de geschiedenis'),
   ...['movie','series'].filter(type=>disputed.some(t=>t.type===type)).map(type=>h('button',{type:'button',class:'btn btn-small',onClick:()=>goLibrary(type,{filter:{status:'conflict'},filterOpen:true})},(type==='movie'?'Films':'Series')+' met een conflict bekijken'))):'',
  h('section',{class:'start-section'},h('h2',{},'Verder kijken'),
   d.ongoing.length?h('div',{class:'cover-strip',role:'group','aria-label':'Verder kijken',tabindex:'0'},d.ongoing.map(t=>show(byId.get(t.id),true))):h('div',{class:'card'},emptyState('Nog geen kijkgegevens','Titels waar je aan begint, komen hier te staan.'))),
  h('div',{class:'media-summary-grid',id:'dashboard-metrics'},shelf('movie',active,conflicted,goLibrary),shelf('series',active,conflicted,goLibrary)),
  d.upcoming.length?card('Binnenkort',h('div',{class:'plain-list'},d.upcoming.slice(0,5).map(t=>row(t.title,date(t.releaseDay)+' · S'+t.season+' A'+t.episode,()=>open(t.id)))),h('p',{class:'hint'},'Alleen afleveringen die je zelf hebt ingevoerd.')):'');
 return [query,found,home];
}
