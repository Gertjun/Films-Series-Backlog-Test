// Deterministic causal ordering; timestamps never select a winner.
export const compareId=(a,b)=>a<b?-1:a>b?1:0;
export function canonical(x){if(Array.isArray(x))return x.map(canonical);if(x&&typeof x==='object')return Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])]));return x;}
// A positive structural match for plain JSON values proves canonical equality
// without allocating sorted copies and JSON strings. A negative/unsupported
// result is NOT proof of inequality: preserve the original canonical semantics
// (including omitted undefined properties and non-JSON callers) via fallback.
function samePlainJson(a,b){
 if(a===null||b===null||typeof a!=='object'||typeof b!=='object')
  return a===b&&(a===null||['string','boolean'].includes(typeof a)||typeof a==='number'&&Number.isFinite(a));
 if(Array.isArray(a)||Array.isArray(b)){
  if(!Array.isArray(a)||!Array.isArray(b)||Object.getPrototypeOf(a)!==Array.prototype||Object.getPrototypeOf(b)!==Array.prototype||a.length!==b.length)return false;
  for(let i=0;i<a.length;i++)if(!Object.hasOwn(a,i)||!Object.hasOwn(b,i)||!samePlainJson(a[i],b[i]))return false;
  return true;
 }
 if(Object.getPrototypeOf(a)!==Object.prototype||Object.getPrototypeOf(b)!==Object.prototype)return false;
 const keys=Object.keys(a);
 if(keys.length!==Object.keys(b).length)return false;
 for(const key of keys)if(!Object.prototype.propertyIsEnumerable.call(b,key)||!samePlainJson(a[key],b[key]))return false;
 return true;
}
export const equal=(a,b)=>samePlainJson(a,b)||JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
export function causalIndex(events){
 const index=new Map(events.map(e=>[e.id,e]));
 function precedes(a,b){
  if(a===b)return false;
  const seen=new Set(),stack=[...(index.get(b)?.parentEventIds??[])];
  while(stack.length){const id=stack.pop();if(id===a)return true;if(seen.has(id))continue;seen.add(id);const e=index.get(id);if(!e)throw Error('Ontbrekende causale voorganger.');stack.push(...e.parentEventIds);}
  return false;
 }
 // Walk backwards from relevant events once, marking relevant ancestors.
 function maxima(relevant){
  const wanted=new Set(relevant.map(e=>e.id)),superseded=new Set(),seen=new Set(),stack=relevant.flatMap(e=>e.parentEventIds);
  while(stack.length){const id=stack.pop();if(seen.has(id))continue;seen.add(id);if(wanted.has(id))superseded.add(id);const e=index.get(id);if(!e)throw Error('Ontbrekende causale voorganger.');stack.push(...e.parentEventIds);}
  return relevant.filter(e=>!superseded.has(e.id)).sort((a,b)=>compareId(a.id,b.id));
 }
 return {index,precedes,maxima};
}
// Stable derived identifier, NOT a cryptographic digest or proof of authenticity.
// A collision with any other record is rejected by final validation.
export function conflictIdentity(kind,aggregateId,eventIds){
 const s=JSON.stringify([kind,aggregateId,[...eventIds].sort(compareId)]);
 const h=[2166136261,2246822507,3266489909,668265263];
 for(let i=0;i<s.length;i++)for(let j=0;j<4;j++){h[j]=Math.imul(h[j]^(s.charCodeAt(i)+j*257),16777619)>>>0;}
 const v=h.map(n=>n.toString(16).padStart(8,'0')).join('');
 return v.slice(0,8)+'-'+v.slice(8,12)+'-4'+v.slice(13,16)+'-8'+v.slice(17,20)+'-'+v.slice(20);
}
