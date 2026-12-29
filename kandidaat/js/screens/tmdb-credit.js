// The credit that TMDB asks for near its data: official logo and fixed text.
import {h} from '../core/dom.js';
import {TMDB_NOTICE} from '../provider/tmdb-normalization.js';
export const tmdbLogo=()=>h('img',{class:'tmdb-logo',src:'./icons/tmdb.svg',alt:'TMDB',width:123,height:16});
export const tmdbCredit=()=>h('div',{class:'tmdb-credit'},tmdbLogo(),h('p',{class:'hint',lang:'en'},TMDB_NOTICE));
