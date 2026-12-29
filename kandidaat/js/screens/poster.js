// Real posters in place of the drawn covers. Every [data-cover] element holds
// the id of a title. Only titles in view are looked up. Pictures live in memory
// and disappear on another window, locking and switching TMDB off; the drawn
// cover then returns. A doubtful match keeps the drawn cover.
import {h} from '../core/dom.js';
import {certainMatch} from '../provider/tmdb-normalization.js';
import {openTmdbSession,quotaLeft,noteQuota,onProviderChange} from '../provider/tmdb-session.js';
import {loadPoster} from '../provider/tmdb-image.js';
import {tmdbCredit} from './tmdb-credit.js';
const MAX_ACTIVE=4,MAX_BYTES=48*1024*1024,RETRY_MS=60*1000;
const views=new Map(),drawn=new WeakMap();
// Everything from TMDB belongs to one session: one signal, one adapter.
let session=null,waking=null;
const keyOf=t=>JSON.stringify([t.id,t.type,t.title,t.originalTitle??null,t.releaseYear??null,t.releaseDay??null]);

function wipe(){
 const old=session;session=null;
 if(old){
  old.signal.removeEventListener('abort',old.stop);clearTimeout(old.timer);old.adapter?.close();
  for(const x of old.found.values())if(x.url)URL.revokeObjectURL(x.url);
 }
 for(const [root,view] of views){
  for(const img of root.querySelectorAll('img[data-cover]'))if(drawn.has(img))img.replaceWith(drawn.get(img));
  view.credit.remove();view.forget();
  if(!root.isConnected){view.close();views.delete(root);}
 }
}
onProviderChange(()=>{wipe();wake();});

// After another window Core gives a new signal without drawing again.
function wake(delays=[300,1000,3000]){
 clearTimeout(waking);
 waking=setTimeout(()=>{
  if(session)return;
  for(const view of views.values())view.restart();
  if(delays.length>1)wake(delays.slice(1));
 },delays[0]);
}
let listening=false;
function listen(){
 if(listening)return;listening=true;
 addEventListener('focus',()=>wake());addEventListener('online',()=>{if(session)pump();else wake();});
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)wake();});
}

function start(ctx){
 let signal;
 try{signal=ctx.getExternalRequestSignal();}catch{return null;}
 if(!signal||signal.aborted)return null;
 if(session?.signal===signal)return session;
 wipe();
 const own=session={signal,adapter:null,off:false,found:new Map(),wanted:new Map(),busy:new Set(),active:0,bytes:0,timer:null,stop:()=>{if(session===own){wipe();wake();}}};
 signal.addEventListener('abort',own.stop,{once:true});
 openTmdbSession(ctx).then(adapter=>{
  if(session!==own){adapter.close();return;}
  own.adapter=adapter;pump();
 },()=>{own.off=true;own.wanted.clear();});
 return own;
}

function later(own,ms){clearTimeout(own.timer);own.timer=setTimeout(()=>{if(session===own)pump();},ms);}
function pump(){
 const own=session;
 if(!own?.adapter||own.off||navigator.onLine===false)return;
 const wait=quotaLeft();if(wait){later(own,wait+50);return;}
 while(own.active<MAX_ACTIVE&&own.wanted.size){
  // The title that came into view last is the one the user looks at.
  const id=[...own.wanted.keys()].at(-1),view=own.wanted.get(id),title=view.title(id);own.wanted.delete(id);
  if(!title)continue;
  const key=keyOf(title),known=own.found.get(key);
  if(own.busy.has(key)||known&&(known.url||known.until>Date.now()))continue;
  own.active++;own.busy.add(key);
  picture(own,title).then(blob=>{
   if(session!==own)return;
   if(!blob){own.found.set(key,{url:null,until:Infinity});return;}
   own.found.set(key,{url:URL.createObjectURL(blob),bytes:blob.size});own.bytes+=blob.size;
   trim(own);for(const view of views.values())view.scan();
  }).catch(error=>{
   if(session!==own)return;
   if(error?.code==='auth'){own.off=true;own.wanted.clear();return;}
   if(error?.code==='quota'){noteQuota(Math.max(own.adapter.getStatus().quotaUntil,Date.now()+1000));own.wanted.set(id,view);return;}
   own.found.set(key,{url:null,until:error?.code==='missing'||error?.code==='invalid'?Infinity:Date.now()+RETRY_MS});
  }).finally(()=>{own.busy.delete(key);if(session===own){own.active--;pump();}});
 }
}
async function picture(own,title){
 const year=title.releaseYear??(title.releaseDay?Number(title.releaseDay.slice(0,4)):null),name=title.title.slice(0,200);
 const {value}=await own.adapter.search(title.type,name,{year});
 const match=certainMatch(title,value.results);
 return match?.posterPath?loadPoster(match.posterPath,{signal:own.signal}):null;
}
// Oldest pictures that are not on screen go first.
function trim(own){
 if(own.bytes<=MAX_BYTES)return;
 const used=new Set([...views.keys()].flatMap(root=>[...root.querySelectorAll('img[data-cover]')].map(img=>img.src)));
 for(const [key,x] of own.found){
  if(own.bytes<=MAX_BYTES)return;
  if(!x.url||used.has(x.url))continue;
  URL.revokeObjectURL(x.url);own.bytes-=x.bytes;own.found.delete(key);
 }
}

function createView(root){
 let ctx=null,titles=null;
 const view={credit:tmdbCredit(),
  use(next){ctx=next;titles=null;view.scan();},
  title(id){
   if(!titles)try{titles=new Map(ctx.data.mediaTitles.map(t=>[t.id,t]));}catch{return null;}
   return titles.get(id)??null;
  },
  scan(){
   const slots=root.querySelectorAll('[data-cover]');
   for(const slot of slots){
    if(slot.tagName==='IMG')continue;
    const own=session,known=own&&!own.off&&own.found.size?own.found.get(keyOf(view.title(slot.dataset.cover)??{})):null;
    if(known?.url)show(slot,known.url);else sight.observe(slot);
   }
   const shown=root.querySelector('img[data-cover]');
   if(!shown)view.credit.remove();else if(root.lastElementChild!==view.credit)root.append(view.credit);
  },
  forget(){titles=null;},
  restart(){sight.disconnect();view.scan();},
  close(){sight.disconnect();changes.disconnect();}};
 const sight=new IntersectionObserver(entries=>{
  for(const {target,isIntersecting} of entries){
   const own=isIntersecting?start(ctx):session,id=target.dataset.cover;
   if(!own||own.off)continue;
   own.wanted.delete(id);if(isIntersecting)own.wanted.set(id,view);
  }
  pump();
 },{rootMargin:'200px'});
 const changes=new MutationObserver(()=>view.scan());
 changes.observe(root,{childList:true,subtree:true});
 return view;
}
function show(slot,url){
 const img=h('img',{class:slot.getAttribute('class')??'cover',alt:'',draggable:'false',dataset:{cover:slot.dataset.cover}});
 // An unreadable picture gives the drawn cover back.
 img.addEventListener('error',()=>{
  if(!img.isConnected)return;
  for(const [key,x] of session?.found??[])if(x.url===url){URL.revokeObjectURL(url);session.bytes-=x.bytes;session.found.set(key,{url:null,until:Infinity});}
  img.replaceWith(slot);
 },{once:true});
 img.src=url;drawn.set(img,slot);slot.replaceWith(img);
}
/** Call after every render; safe to repeat for the same root. */
export function attachPosters(root,ctx){
 try{
  listen();
  let view=views.get(root);
  if(!view){view=createView(root);views.set(root,view);}
  view.use(ctx);
 }catch(error){console.error(error);}
}
