// Deliberately fictional, bounded TMDB-shaped responses. No network fallback,
// provider credentials, personal title reads or durable storage. IDs are fixtures.
import {createSyntheticTmdbAdapter,LIVE_PROVIDER_ENABLED} from './tmdb-adapter.js';
import {API_ORIGIN,IMAGE_BASE,ProviderError} from './tmdb-normalization.js';
export const FIXTURE_TOKEN='synthetic-metadata-preview';
const token=FIXTURE_TOKEN;
const movie={id:910001,title:'Voorbeeldfilm Aurora',original_title:'Aurora fixture',release_date:'2021-03-01',poster_path:'/fictional-aurora.png',overview:'Een verzonnen verhaal over een onderzoeksreis.',runtime:94,genres:[{name:'Avontuur'}],production_countries:[{iso_3166_1:'NL'}],original_language:'nl',credits:{cast:[{name:'Voorbeeldacteur A'}],crew:[{name:'Voorbeeldregisseur B',job:'Director'}]}};
const other={id:910002,title:'Voorbeeldfilm Aurora',release_date:'2019-01-01',poster_path:null,overview:null,runtime:null};
const episodes=[{id:920101,season_number:1,episode_number:1,name:'Voorbeeldaflevering Een',air_date:'2022-01-01',runtime:42,overview:'Een verzonnen begin.'},{id:920102,season_number:1,episode_number:2,name:'Voorbeeldaflevering Twee',air_date:null,runtime:null}];
const season={id:920010,season_number:1,name:'Voorbeeldseizoen',air_date:'2022-01-01',episodes};
const series={id:920001,name:'Voorbeeldserie Atlas',original_name:'Atlas fixture',first_air_date:'2022-01-01',poster_path:'/fictional-atlas.png',overview:'Een verzonnen serie over een kaartenmaker.',genres:[{name:'Drama'}],origin_country:['BE'],original_language:'nl',status:'Returning Series',seasons:[{id:season.id,season_number:1,name:season.name,air_date:season.air_date,episode_count:2}],created_by:[{name:'Voorbeeldmaker C'}]};
const offer=(provider_id,provider_name)=>({provider_id,provider_name});
const regions={NL:{flatrate:[offer(9901,'Voorbeeldabonnement')],free:[offer(9902,'Voorbeeld gratis')],ads:[offer(9903,'Voorbeeld met advertenties')],rent:[offer(9904,'Voorbeeld huur')],buy:[offer(9905,'Voorbeeld koop')]},BE:{flatrate:[],rent:[],buy:[]}};
const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json'}});
const text=s=>String(s??'').normalize('NFKC').toLocaleLowerCase('nl-NL').trim();
export function comparisonFixture(type){
 return type==='movie'?{type:'movie',title:movie.title,releaseYear:2021}:{type:'series',title:series.name,releaseYear:2022};
}
export async function previewTransport(url,init){
 let u;try{u=new URL(url);}catch{throw new ProviderError('invalid');}
 if(u.origin!==API_ORIGIN||u.username||u.password||u.hash||init?.method!=='GET'||init.headers?.Authorization!=='Bearer '+token||init.credentials!=='omit'||init.redirect!=='error'||init.cache!=='no-store'||init.referrerPolicy!=='no-referrer'||!init.signal)throw new ProviderError('invalid');
 if(init.signal.aborted)throw new ProviderError('aborted');
 const p=u.pathname,q=u.searchParams;
 if(p==='/3/search/movie'||p==='/3/search/tv'){
  const isMovie=p.endsWith('/movie'),query=text(q.get('query')),year=q.get(isMovie?'primary_release_year':'first_air_date_year');
  if(q.get('page')!=='1'||q.get('language')!=='nl-NL'||q.get('include_adult')!=='false'||!query)return json({},400);
  if(query==='storing')return json({fixture:'failure'},503);
  if(query==='geweigerd')return json({fixture:'refused'},401);
  if(query==='limiet')return new Response('{}',{status:429,headers:{'Content-Type':'application/json','Retry-After':'30'}});
  const rows=(isMovie?[movie,other]:[series]).filter(x=>text(x.title??x.name).includes(query)&&(!year||(x.release_date??x.first_air_date).startsWith(year+'-')));
  return json({page:1,total_pages:rows.length?1:0,results:rows});
 }
 if(p==='/3/movie/'+movie.id)return json(movie);
 if(p==='/3/movie/'+other.id)return json(other);
 if(p==='/3/tv/'+series.id)return json(series);
 if(p==='/3/tv/'+series.id+'/season/1')return json(season);
 for(const e of episodes)if(p==='/3/tv/'+series.id+'/season/1/episode/'+e.episode_number)return json(e);
 for(const [path,id] of [['movie',movie.id],['movie',other.id],['tv',series.id]])if(p==='/3/'+path+'/'+id+'/watch/providers')return json({id,results:id===other.id?{}:regions});
 if(p==='/3/configuration')return json({images:{secure_base_url:IMAGE_BASE,poster_sizes:['w92','w342']}});
 return json({},404);
}
export function openMetadataPreview(signal){
 if(LIVE_PROVIDER_ENABLED)throw new ProviderError('disabled');
 return createSyntheticTmdbAdapter({signal,transport:previewTransport,token,locale:'nl-NL',region:'NL'});
}
