import { h } from './core/dom.js';
import { card } from './core/ui.js';
import { APP } from './config.js';
import { renderCsvPortability } from './screens/csv-portability.js';
import { renderPortability } from './screens/portability.js';
import { renderHistory,renderMonths } from './screens/history.js';
import { renderDashboard } from './screens/dashboard.js';
import { renderAnalysis } from './screens/analysis.js';
import { renderTmdbSettings } from './screens/tmdb-settings.js';
import { attachPosters } from './screens/poster.js';
import { renderLibrary,captureLibraryState,prepareLibrary } from './screens/library.js';
import { countWrite, quietData } from './data/quiet-read.js';
import { SCHEMA, initialData, migrate, merge, inMergeOrder, getMutationTimestamp } from './data/foundation.js';

const themes = [['','Systeem'],['light','Licht'],['dark','Donker'],['black','Zwart'],['navy','Nachtblauw'],['soft','Zacht'],['contrast','Hoog contrast']];
const themeKey = APP.storagePrefix + ':theme';
let theme = '';
try { const stored = localStorage.getItem(themeKey); if (themes.some(([id]) => id === stored)) theme = stored; } catch { /* systeemvoorkeur */ }
function applyTheme() {
  if (theme) document.documentElement.dataset.pwaTheme = theme;
  else delete document.documentElement.dataset.pwaTheme;
}
applyTheme();
function themeControl() {
  const select = h('select', { onChange: event => {
    theme = event.target.value; applyTheme();
    try { localStorage.setItem(themeKey, theme); } catch { /* sessiekeuze */ }
  } }, themes.map(([value,label]) => h('option',{value},label)));
  select.value = theme;
  return h('label',{class:'field'},h('span',{},'Thema'),select);
}

// Open or closed, and which part: choices about the view only, never private data.
let toolsOpen = false, lookback = null;
function dataTools(ctx) {
  const details = h('details',{id:'data-tools',class:'card card-pad',open:toolsOpen},h('summary',{},'Import, export en weergave'),
    h('div',{class:'stack'},renderPortability(ctx),renderCsvPortability(ctx),card('Weergave',themeControl())));
  details.addEventListener('toggle',()=>{toolsOpen=details.open;});
  return details;
}
// The year and its open months wait for the way back from a title.
function leaveLookback() { if (lookback) lookback.part = 'months'; }
function renderLookback(root,ctx,openTitle) {
  lookback ??= {part:'months',year:null,open:new Set(),limits:new Map()};
  const show = (part,focus) => {
    const from = lookback.part; lookback.part = part;
    const kept = captureLibraryState(root); renderLookback(root,ctx,openTitle); if (kept) root.append(kept);
    scrollTo(0,0);root.querySelector(focus ?? (part==='months' ? '[data-lookback='+from+']' : '[data-lookback=months]'))?.focus();
  };
  if (lookback.part === 'months') { root.replaceChildren(...renderMonths(ctx.data,openTitle,lookback,show)); return; }
  if (lookback.part === 'analysis') renderAnalysis(root,ctx,lookback.year);
  else root.replaceChildren(...renderHistory(ctx.data,openTitle));
  root.prepend(h('div',{class:'lookback-bar'},h('button',{type:'button',class:'btn btn-ghost',dataset:{lookback:'months'},onClick:()=>show('months')},'‹ Terugblik')));
}

// The one place where screens write: whatever they do, the stored lists keep
// the order of merge(). See inMergeOrder().
const ordered = ctx => Object.create(ctx, { data: quietData(ctx), update: { value: mutator =>
  countWrite(() => ctx.update(async draft => inMergeOrder((await mutator(draft)) ?? draft))) } });

export const app = {
  screens: [
    {id:'overview',label:'Start',icon:['M4 11 12 4l8 7','M6 10v10h12V10','M10 20v-6h4v6']},
    {id:'library',label:'Films',icon:['M4 5h16v14H4z','M8 5v14','M16 5v14','M4 9.7h4','M4 14.3h4','M16 9.7h4','M16 14.3h4']},
    {id:'series',label:'Series',icon:['M4 8h16v11H4z','m8 4 4 4 4-4']},
    {id:'history',label:'Terugblik',icon:'history'},
  ],
  schemaVersion: SCHEMA, initialData, merge, getMutationTimestamp,
  // Core runs this at every opening: a vault that still has another order is
  // rewritten once, before a screen is shown.
  migrate: data => inMergeOrder(migrate(data)),
  // App-owned settings pages; index.html declares them with data-app-page.
  renderSettings(page,section,ctx) { if (page === 'tmdb') renderTmdbSettings(section,ctx); },
  render(root,coreContext) {
    const ctx = ordered(coreContext);
    if(ctx.screen==='library'||ctx.screen==='series'){leaveLookback();renderLibrary(root,ctx,ctx.screen==='series'?'series':'movie');attachPosters(root,coreContext);return;}
    const libraryState=captureLibraryState(root);
    if(ctx.screen!=='history')leaveLookback();
    const goLibrary=(type,change)=>{prepareLibrary(root,type,change);ctx.go(type==='series'?'series':'library');};
    const openTitle=id=>{
      const title=ctx.getExternalRequestSignal().aborted?null:ctx.data.mediaTitles.find(t=>t.id===id);
      if(title)goLibrary(title.type,{selected:id,focusDetail:true});
    };
    if(ctx.screen==='history')renderLookback(root,ctx,openTitle);
    else root.replaceChildren(...renderDashboard(root,ctx,openTitle,goLibrary),dataTools(ctx));
    if(libraryState)root.append(libraryState);
    attachPosters(root,coreContext);
  }
};
