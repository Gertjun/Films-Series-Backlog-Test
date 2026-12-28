// Read-only analytics. No data migration, writes, inferred viewing dates or
// retrospective genre labels. Historical stock and observed viewing differ.
import {isInstant,isDay,TITLE_STATUSES} from '../data/schema.js';
import {annualHistory,viewingObservations} from '../history/projections.js';
import {serviceLabel} from './services.js';
import {seriesProjectionIndex} from './series.js';
const DAY=86400000;
function calendar(zone){
 const fmt=new Intl.DateTimeFormat('en-CA',{timeZone:zone,calendar:'gregory',numberingSystem:'latn',year:'numeric',month:'2-digit',day:'2-digit'});
 return n=>{const p=Object.fromEntries(fmt.formatToParts(new Date(n)).map(x=>[x.type,x.value]));return p.year.padStart(4,'0')+'-'+p.month+'-'+p.day;};
}
export function analysisDay(now,zone='Europe/Amsterdam'){
 if(!Number.isFinite(now))throw Error('Ongeldig meetmoment.');
 return calendar(zone)(now);
}
function monthStart(year,month){return String(year).padStart(4,'0')+'-'+String(month).padStart(2,'0')+'-01';}
function nextMonth(year,month){return month===12?monthStart(year+1,1):monthStart(year,month+1);}
const priorDay=day=>new Date(Date.parse(day+'T00:00:00.000Z')-DAY).toISOString().slice(0,10);
// Find the first instant of the requested calendar day (or the next existent
// day if a jurisdiction skipped the entire date). No fixed 24h local offset.
export function calendarBoundary(day,zone='Europe/Amsterdam'){
 if(!isDay(day)||day<'0001-01-03'||day>'9999-12-29')throw Error('Ongeldige kalendergrens.');
 const local=calendar(zone),base=Date.parse(day+'T00:00:00.000Z');
 let lo=base-2*DAY,hi=base+2*DAY;
 if(local(lo)>=day||local(hi)<day)throw Error('Kalendergrens niet bepaalbaar.');
 while(hi-lo>1){const mid=lo+Math.floor((hi-lo)/2);if(local(mid)>=day)hi=mid;else lo=mid;}
 return new Date(hi).toISOString();
}
const blank=()=>({watchCount:0,filmWatches:0,episodeWatches:0,actualMinutes:0,estimatedMinutes:0,actualCount:0,estimatedCount:0,unknownDurationCount:0});
function add(t,r){
 t.watchCount++;t[r.episodeId===null?'filmWatches':'episodeWatches']++;
 if(r.durationSource==='actual'){t.actualCount++;t.actualMinutes+=r.durationMinutes;}
 else if(r.durationSource==='estimate'){t.estimatedCount++;t.estimatedMinutes+=r.durationMinutes;}
 else t.unknownDurationCount++;
}
function addGroup(map,key,label,r){
 if(!map.has(key))map.set(key,{key,label,...blank()});
 else if(label<map.get(key).label)map.get(key).label=label;
 add(map.get(key),r);
}
function ratingSummary(values){const known=values.filter(x=>x!==null);return {ratedCount:known.length,unratedCount:values.length-known.length,average:known.length?known.reduce((a,b)=>a+b,0)/known.length:null,distribution:Array.from({length:21},(_,i)=>({score:i/2,count:known.filter(x=>x===i/2).length}))};}
const rows=map=>[...map.values()].sort((a,b)=>b.watchCount-a.watchCount||a.label.localeCompare(b.label,'nl')||a.key.localeCompare(b.key));
export function analyzeYear(data,{year,asOf=new Date().toISOString(),zone='Europe/Amsterdam'}={}){
 if(!isInstant(asOf))throw Error('Ongeldig meetmoment.');
 const today=analysisDay(Date.parse(asOf),zone),currentYear=Number(today.slice(0,4));
 if(!Number.isInteger(year)||year<1||year>Math.min(currentYear,9998))throw Error('Ongeldig analysejaar.');
 const from=monthStart(year,1),to=year===currentYear?today:String(year).padStart(4,'0')+'-12-31';
 const months=[];
 for(let m=1;m<=Number(to.slice(5,7));m++){
  const start=monthStart(year,m),end=priorDay(nextMonth(year,m)),partial=end>=today&&year===currentYear;
  const cut=partial?asOf:new Date(Date.parse(calendarBoundary(nextMonth(year,m),zone))-1).toISOString();
  months.push({month:start.slice(0,7),from:start,to:partial?today:end,partial,at:cut,viewing:null,backlog:null});
 }
 const priorPeriod=comparisonPeriod(year,to,zone);
 const {view,stock,activity,prior}=annualHistory(data,{period:{from,to,zone},priorPeriod,instants:months.map(m=>m.at),periods:months.map(m=>({start:m.from==='0001-01-01'?'0001-01-03T00:00:00.000Z':new Date(Date.parse(calendarBoundary(m.from,zone))-1).toISOString(),end:m.at})),asOf:months.at(-1).at});
 if(from==='0001-01-01')activity.flows[0]={coverage:'unknown',reason:'calendarBoundary',byType:null};
 for(let i=0;i<months.length;i++){months[i].backlog=stock[i];months[i].flow=activity.flows[i];}
 if(!view.totals)return {year,from,to,zone,asOf,coverage:view.coverage,totals:null,months,groups:null,inventory:null,ratings:null,backlogAge:null,roundRatings:null,behavior:null,comparison:null};
 const titles=new Map(data.mediaTitles.map(t=>[t.id,t])),services=new Map(),genres=new Map(),series=new Map(),cycles=new Map();
 const episodeMap=new Map(data.episodes.map(e=>[e.id,e])),seasonMap=new Map(data.seasons.map(s=>[s.id,s])),seasons=new Map();
 const totals={...blank(),unknownDateCount:view.totals.unknownDateCount,ambiguousDateCount:view.totals.ambiguousDateCount,excludedConflictCount:view.totals.excludedConflictCount};
 const monthMap=new Map(months.map(m=>[m.month,m]));
 const behavior=summarizeBehavior(view.rows);
 for(const m of months)m.viewing=blank();
 for(const {record:r,day} of view.rows){
  add(totals,r);add(monthMap.get(day.slice(0,7)).viewing,r);
  const title=titles.get(r.titleId);
  addGroup(services,r.serviceId??'unknown',serviceLabel(data,r.serviceId),r);
  // Current manual genre classification only: one observation can count in
  // multiple genres. Unknown is explicit and not a provider inference.
  const seen=new Set();
  for(const g of title.genres??[]){const key=g.normalize('NFKC').trim().replace(/\s+/g,' ').toLocaleLowerCase('nl-NL');if(!seen.has(key)){seen.add(key);addGroup(genres,'genre:'+key,g,r);}}
  if(!seen.size)addGroup(genres,'unknown','Genre onbekend',r);
  addGroup(cycles,r.cycleId,title.title+' · ronde '+r.cycleId.slice(-8),r);
  if(r.episodeId!==null){
   const season=seasonMap.get(episodeMap.get(r.episodeId).seasonId);
   addGroup(series,title.id,title.title,r);
   addGroup(seasons,season.id,title.title+' · seizoen '+season.number,r);
  }
 }
 const inventory={movie:Object.fromEntries(TITLE_STATUSES.map(s=>[s,0])),series:Object.fromEntries(TITLE_STATUSES.map(s=>[s,0])),conflictCount:0};
 const blocked=new Set(data.historyConflicts.filter(c=>c.kind==='status'&&c.state==='open').map(c=>c.aggregateId));
 const active=data.mediaTitles.filter(t=>t.removedAt===null);
 for(const t of active){if(blocked.has(t.id))inventory.conflictCount++;else inventory[t.type][t.status]++;}
 const age=activity.age;
 const ageAt=months.at(-1).at;
 const backlogAge={...age,at:ageAt,rows:age.rows?.map(r=>({...r,label:titles.get(r.titleId).title,days:r.enteredAt===null?null:Math.floor((Date.parse(ageAt)-Date.parse(r.enteredAt))/DAY)})).sort((a,b)=>(b.days??-1)-(a.days??-1)||a.titleId.localeCompare(b.titleId))??null};
 const currentRatings=new Map(data.ratings.filter(r=>r.cycleId===null).map(r=>[r.titleId,r.score]));
 const ratings=ratingSummary(active.map(t=>currentRatings.get(t.id)??null));
 const activeIds=new Set(active.map(t=>t.id)),roundScores=new Map(data.ratings.filter(r=>r.cycleId!==null).map(r=>[r.cycleId,r.score]));
 const roundRatings=ratingSummary(data.watchCycles.filter(c=>activeIds.has(c.titleId)).map(c=>roundScores.get(c.id)??null));
 const comparison=priorPeriod?{current:{from,to,totals:observedTotals(view)},previous:{from:priorPeriod.from,to:priorPeriod.to,totals:observedTotals(prior)}}:null;
 return {year,from,to,zone,asOf,coverage:'observedOnly',totals,months,groups:{services:rows(services),genres:rows(genres),series:rows(series),seasons:rows(seasons),cycles:rows(cycles)},inventory,ratings,backlogAge,roundRatings,behavior,comparison};
}

function summarizeBehavior(observations){
 const days=new Set(),titles=new Set(),episodes=new Set(),cycles=new Set();
 const weekdays=Array.from({length:7},(_,i)=>({weekday:i+1,...blank()}));
 for(const {record:r,day} of observations){days.add(day);titles.add(r.titleId);cycles.add(r.cycleId);if(r.episodeId!==null)episodes.add(r.episodeId);add(weekdays[(new Date(day+'T00:00:00.000Z').getUTCDay()+6)%7],r);}
 return {viewingDays:days.size,distinctTitles:titles.size,distinctEpisodes:episodes.size,distinctCycles:cycles.size,weekdays};
}
function observedTotals(view){
 if(!view.totals)return null;
 const t={...blank(),unknownDateCount:view.totals.unknownDateCount,ambiguousDateCount:view.totals.ambiguousDateCount,excludedConflictCount:view.totals.excludedConflictCount};
 for(const {record:r} of view.rows)add(t,r);
 return t;
}
function comparisonPeriod(year,to,zone){
 if(year===1)return null;
 const otherYear=String(year-1).padStart(4,'0'),from=otherYear+'-01-01';
 // Leap day has no exact prior-year counterpart. Use Feb 28 and disclose
 // the different endpoint; never extend to March 1 or fabricate a day.
 let otherTo=otherYear+to.slice(4);
 if(!isDay(otherTo))otherTo=otherYear+'-02-28';
 return {from,to:otherTo,zone};
}
const titleOrder=(a,b)=>a.title.localeCompare(b.title,'nl')||a.id.localeCompare(b.id);
// A lightweight current dashboard deliberately does not replay annual stock
// flows. Current audited snapshot and observed annual viewing are different
// from proven historical coverage. Never infer a provider catalog.
export function dashboardSummary(data,{asOf=new Date().toISOString(),zone='Europe/Amsterdam'}={}){
 if(!isInstant(asOf))throw Error('Ongeldig meetmoment.');
 const day=analysisDay(Date.parse(asOf),zone),year=day.slice(0,4);
 const observations=viewingObservations(data,{from:year+'-01-01',to:day,zone});
 if(!observations.totals)return null;
 const active=data.mediaTitles.filter(t=>t.removedAt===null);
 const conflicted=new Set(data.historyConflicts.filter(c=>c.state==='open').map(c=>c.aggregateId));
 const clean=active.filter(t=>!conflicted.has(t.id));
 const counts={movieBacklog:0,seriesBacklog:0,movieInProgress:0,seriesInProgress:0,conflicts:active.length-clean.length};
 for(const t of clean){
  if(t.status==='backlog')counts[t.type==='movie'?'movieBacklog':'seriesBacklog']++;
  if(t.status==='inProgress')counts[t.type==='movie'?'movieInProgress':'seriesInProgress']++;
 }
 const seriesIndex=seriesProjectionIndex(data);
 const titleRef=t=>({id:t.id,title:t.title,type:t.type,priority:t.priority,status:t.status});
 const ongoing=clean.filter(t=>['inProgress','paused'].includes(t.status)).sort((a,b)=>b.priority-a.priority||titleOrder(a,b)) .slice(0,10).map(t=>{
  if(t.type==='movie')return {...titleRef(t),next:null};
  const progress=seriesIndex.progress(t.id,{day}),ep=seriesIndex.episodes(t.id).find(e=>e.id===progress.nextEpisodeId);
  return {...titleRef(t),next:!progress.conflict&&ep?{season:ep.seasonNumber,episode:ep.number,label:ep.label}:null,catalogComplete:progress.catalogComplete,conflict:progress.conflict};
 });
 const recent=[...active].sort((a,b)=>b.createdAt-a.createdAt||titleOrder(a,b)).slice(0,10).map(t=>({...titleRef(t),createdAt:t.createdAt,conflict:conflicted.has(t.id)}));
 const priorities=clean.filter(t=>t.status==='backlog'&&t.priority>0).sort((a,b)=>b.priority-a.priority||titleOrder(a,b)).slice(0,10).map(titleRef);
 const upcoming=[];
 for(const t of clean.filter(t=>t.type==='series')){
  const progress=seriesIndex.progress(t.id,{day});if(progress.conflict)continue;
  for(const ep of seriesIndex.episodes(t.id))if(ep.archived!==true&&!ep.seasonArchived&&!ep.special&&ep.releaseDay!==null&&ep.releaseDay>day)upcoming.push({...titleRef(t),episodeId:ep.id,season:ep.seasonNumber,episode:ep.number,releaseDay:ep.releaseDay});
 }
 upcoming.sort((a,b)=>a.releaseDay.localeCompare(b.releaseDay)||a.title.localeCompare(b.title,'nl')||a.id.localeCompare(b.id)||a.season-b.season||a.episode-b.episode||a.episodeId.localeCompare(b.episodeId));
 return {day,zone,year,counts,viewing:observedTotals(observations),ongoing:ongoing.slice(0,10),recent,priorities,upcoming:upcoming.slice(0,10)};
}
