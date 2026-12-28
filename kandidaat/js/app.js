import { h } from './core/dom.js';
import { card, emptyState } from './core/ui.js';
import { APP } from './config.js';
import { renderCsvPortability } from './screens/csv-portability.js';
import { renderPortability } from './screens/portability.js';
import { renderHistory } from './screens/history.js';
import { renderDashboard } from './screens/dashboard.js';
import { renderAnalysis } from './screens/analysis.js';
import { renderMetadataPreview } from './screens/metadata-preview.js';
import { renderLibrary,captureLibraryState } from './screens/library.js';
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

// The one place where screens write: whatever they do, the stored lists keep
// the order of merge(). See inMergeOrder().
const ordered = ctx => Object.create(ctx, { update: { value: mutator =>
  ctx.update(async draft => inMergeOrder((await mutator(draft)) ?? draft)) } });

export const app = {
  screens: [
    {id:'overview',label:'Overzicht',icon:'overview'},
    {id:'library',label:'Bibliotheek',icon:'list'},
    {id:'history',label:'Geschiedenis',icon:'history'},
    {id:'analysis',label:'Analyse',icon:'chart'},
  ],
  schemaVersion: SCHEMA, initialData, merge, getMutationTimestamp,
  // Core runs this at every opening: a vault that still has another order is
  // rewritten once, before a screen is shown.
  migrate: data => inMergeOrder(migrate(data)),
  render(root,coreContext) {
    const ctx = ordered(coreContext);
    if (ctx.screen === 'library') { renderLibrary(root,ctx); return; }
    const libraryState=captureLibraryState(root);
    if(ctx.screen==='analysis'){renderAnalysis(root,ctx);if(libraryState)root.append(libraryState);return;}
    const texts = {
      library: ['Nog geen titels','Films en series toevoegen wordt beschikbaar na de volgende ontwikkelfasen.'],
    };
    const openTitle=id=>{
      if(ctx.getExternalRequestSignal().aborted||!ctx.data.mediaTitles.some(t=>t.id===id))return;
      let node=root.querySelector('[data-library-state]');
      if(!node){node=h('div',{hidden:true,dataset:{libraryState:'{}'}});root.append(node);}
      const state=JSON.parse(node.dataset.libraryState);
      node.dataset.libraryState=JSON.stringify({...state,selected:id,focusDetail:true});
      ctx.go('library');
    };
    if(ctx.screen==='history'){
      root.replaceChildren(...renderHistory(ctx.data,openTitle));
    }else if(ctx.screen==='overview'){
      root.replaceChildren(
        ...renderDashboard(ctx.data,openTitle),
        card('Externe metadata',h('p',{class:'hint'},'TMDB is uitgeschakeld. Actuele streamingbeschikbaarheid is onbekend; je eigen kijkdiensten en kijkmomenten zijn offline beschikbaar.'),renderMetadataPreview(()=>ctx.getExternalRequestSignal())),
        renderPortability(ctx),
        renderCsvPortability(ctx),
        card('Weergave',themeControl())
      );
    } else {
      const [title,description] = texts[ctx.screen] ?? texts.library;
      root.replaceChildren(card(null,emptyState(title,description)));
    }
    if(libraryState)root.append(libraryState);
  }
};
