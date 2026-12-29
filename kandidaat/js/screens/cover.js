// Covers that the app draws itself. The picture follows from the fixed title id
// alone, so it is the same on every device, needs no network and is not stored.
const SIZE=600;
// Background, middle tone, accent, light.
export const PALETTES=[
 ['#12394A','#1F6672','#E9B44C','#F4E3B2'],['#1B1B3A','#3D3A78','#E26D5C','#F7D6BF'],['#17352B','#2F6B4F','#D9C65B','#F0EBC8'],
 ['#3A2230','#7A3B4E','#F08A5D','#FBE3C8'],['#1E3350','#4679A8','#BFE0EE','#F5F8FA'],['#4A3420','#A66E38','#F2C078','#FBEFD5']
];
function seedOf(id){let n=2166136261;for(const c of String(id))n=Math.imul(n^c.codePointAt(0),16777619);return n>>>0;}
function randomFrom(seed){return()=>{seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
const circle=(cx,cy,r,fill)=>['circle',{cx,cy,r,fill}];
const path=(d,fill)=>['path',{d,fill}];
const box=(x,y,w,h)=>'M'+x+' '+y+'h'+w+'v'+h+'h'+-w+'z';
const poly=points=>'M'+points.map(([x,y])=>Math.round(x)+' '+Math.round(y)).join('L')+'z';
function wave(y,height,phase){
 const points=[[0,SIZE]];for(let x=0;x<=SIZE;x+=30)points.push([x,y+height*Math.sin(x/70+phase)]);
 return poly([...points,[SIZE,SIZE]]);
}
// Each motif: (random integer, random fraction, palette) => shapes.
export const MOTIFS={
 sea:(int,rnd,[back,mid,accent])=>[circle(int(230,370),270,105,accent),path(wave(300,16,rnd()*6),mid),path(wave(370,18,rnd()*6),back),path(wave(440,14,rnd()*6),mid)],
 mountains:(int,rnd,[back,mid,accent,light])=>{const x=int(210,300);return[circle(x+130,200,48,light),path(poly([[x-230,480],[x,190],[x+230,480]]),mid),path(poly([[x-55,260],[x,190],[x+55,260],[x+22,246],[x,272],[x-24,248]]),light),path(poly([[x+20,480],[x+190,280],[x+390,480]]),accent),path(box(0,470,SIZE,130),back)];},
 city:(int,rnd,[back,mid,accent,light])=>[[60,90],[150,110],[260,80],[340,120],[460,90]].flatMap(([x,w],i)=>{
  const top=SIZE-80-int(170,330);let windows='';
  for(let y=top+24;y<500;y+=44)for(let dx=16;dx<w-20;dx+=32)if(rnd()<.55)windows+=box(x+dx,y,14,20);
  return[path(box(x,top,w,SIZE-top),i%2?mid:accent),...(windows?[path(windows,i%2?light:back)]:[])];
 }),
 rays:(int,rnd,[back,mid,accent,light])=>{
  const turn=rnd();let d='';for(let k=0;k<12;k++){const at=n=>[300+900*Math.cos((2*k+n+turn)*Math.PI/12),300+900*Math.sin((2*k+n+turn)*Math.PI/12)];d+=poly([[300,300],at(0),at(1)]);}
  return[path(d,mid),circle(300,300,120,accent),circle(300,300,62,back),circle(300,300,22,light)];
 },
 moon:(int,rnd,[,mid,accent,light])=>[circle(300,300,210,mid),circle(300,300,130,accent),circle(rnd()<.5?345:255,280,118,mid),circle(int(150,190),int(170,210),8,light),circle(int(420,450),int(380,420),10,light),circle(int(400,440),int(160,200),6,light)],
 rails:(int,rnd,[back,mid,accent,light])=>{
  const x=int(250,350);let d='';for(let y=275,gap=12;y<SIZE;y+=gap*1.5,gap*=1.3)d+=box(Math.round(300-(y-245)*.62),Math.round(y),Math.round((y-245)*1.24),Math.max(4,Math.round(gap*.45)));
  return[circle(x,260,80,accent),path(box(0,260,SIZE,340),mid),path(poly([[285,260],[315,260],[520,600],[80,600]]),back),path(d,light)];
 },
 sound:(int,rnd,[,mid,accent,light])=>Array.from({length:8},(_,i)=>{const h=int(70,300);return['rect',{x:90+i*54,y:300-h/2,width:30,height:h,rx:15,fill:[accent,mid,light][i%3]}];}),
 forest:(int,rnd,[back,mid,accent,light])=>[circle(int(330,430),210,60,light),...[0,1].map(k=>{let d='';for(let x=50+k*85;x<SIZE+60;x+=170){const h=int(170,280);d+=poly([[x-62,480],[x,480-h],[x+62,480]]);}return path(d,k?accent:mid);}),path(box(0,470,SIZE,130),back)]
};
const NAMES=Object.keys(MOTIFS);
// Pure description of the drawing: [tag, attributes] in painting order.
export function coverShapes(id){
 const rnd=randomFrom(seedOf(id)),int=(a,b)=>a+Math.floor(rnd()*(b-a+1)),motif=NAMES[int(0,NAMES.length-1)],palette=PALETTES[int(0,PALETTES.length-1)];
 return [['rect',{width:SIZE,height:SIZE,fill:palette[0]}],...MOTIFS[motif](int,rnd,palette)];
}
// data-cover marks the place of a title's picture; a real image may replace it.
export function cover(id,className='cover'){
 const make=(tag,attributes)=>{const el=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const [k,v] of Object.entries(attributes))el.setAttribute(k,String(v));return el;};
 const svg=make('svg',{viewBox:'0 0 '+SIZE+' '+SIZE,preserveAspectRatio:'xMidYMid slice','aria-hidden':'true',focusable:'false','data-cover':id,class:className});
 svg.append(...coverShapes(id).map(([tag,attributes])=>make(tag,attributes)));
 return svg;
}
