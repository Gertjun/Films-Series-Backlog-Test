// Current corrected observations, including voided and contested records.
// No fabricated within-day order or conversion of foreign day-only dates.
import {auditHistory} from '../history/projections.js';
import {analysisDay} from './analytics.js';
import {serviceLabel} from './services.js';
export function historyList(data,{zone='Europe/Amsterdam'}={}){
 if(!auditHistory(data).valid)return null;
 const canonical=z=>new Intl.DateTimeFormat('en-CA',{timeZone:z}).resolvedOptions().timeZone;
 const analysisZone=canonical(zone),titles=new Map(data.mediaTitles.map(t=>[t.id,t])),cycles=new Map(data.watchCycles.map(c=>[c.id,c])),episodes=new Map(data.episodes.map(e=>[e.id,e])),seasons=new Map(data.seasons.map(s=>[s.id,s])),eventMap=new Map(data.events.map(e=>[e.id,e]));
 const duplicates=new Set(),conflicted=new Set(),statusConflicts=new Set();
 for(const c of data.historyConflicts.filter(c=>c.state==='open')){
  if(c.kind==='duplicateWatch'){for(const id of c.eventIds)duplicates.add(eventMap.get(id)?.entityId);}
  else if(c.kind==='status')statusConflicts.add(c.aggregateId);
  else conflicted.add(c.aggregateId);
 }
 const corrections=new Map();
 for(const e of data.events.filter(e=>e.kind==='watchCorrected'))corrections.set(e.entityId,(corrections.get(e.entityId)??0)+1);
 const result={dated:[],otherZone:[],undated:[]};
 for(const w of data.watchRecords){
  const t=titles.get(w.titleId),ep=episodes.get(w.episodeId),season=ep?seasons.get(ep.seasonId):null;
  const row={id:w.id,titleId:t.id,title:t.title,removed:t.removedAt!==null,type:t.type,cycleNumber:cycles.get(w.cycleId).number,episode:ep?{season:season.number,number:ep.number,label:ep.label,archived:ep.archived===true||season.archived===true}:null,precision:w.datePrecision,effectiveAt:w.effectiveAt,timeZone:w.timeZone,day:null,durationMinutes:w.durationMinutes,durationSource:w.durationSource,service:serviceLabel(data,w.serviceId),voided:w.voided,conflict:duplicates.has(w.id)||conflicted.has(t.id),statusConflict:statusConflicts.has(t.id),corrections:corrections.get(w.id)??0};
  if(w.datePrecision==='unknown')result.undated.push(row);
  else if(w.datePrecision==='day'&&canonical(w.timeZone)!==analysisZone)result.otherZone.push(row);
  else{row.day=w.datePrecision==='instant'?analysisDay(Date.parse(w.effectiveAt),zone):w.effectiveAt;result.dated.push(row);}
 }
 // Same calendar day: exact instants first, day-only separately labeled.
 // UUID ordering of day-only/undated rows is presentation only.
 result.dated.sort((a,b)=>b.day.localeCompare(a.day)||Number(b.precision==='instant')-Number(a.precision==='instant')||(a.precision==='instant'&&b.precision==='instant'?b.effectiveAt.localeCompare(a.effectiveAt):0)||a.id.localeCompare(b.id));
 result.otherZone.sort((a,b)=>a.timeZone.localeCompare(b.timeZone)||b.effectiveAt.localeCompare(a.effectiveAt)||a.id.localeCompare(b.id));
 result.undated.sort((a,b)=>a.id.localeCompare(b.id));
 return result;
}
