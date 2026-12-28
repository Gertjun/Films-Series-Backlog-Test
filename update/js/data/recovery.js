// D12 audited recovery union, activated via official Core 1.8.0 merge mode.
import {merge} from './foundation.js';
import {validateVaultPayload} from './vault-validation.js';
import {COLLECTIONS} from './schema.js';
import {equal} from '../history/causality.js';
export function mergeRecovery(current,incoming){
 if(!validateVaultPayload(current)||!validateVaultPayload(incoming))throw Error('Ongeldige historie in herstelbron.');
 const result=merge(current,incoming);
 if(!validateVaultPayload(result))throw Error('Herstel levert geen geldige historie op.');
 // Every durable identity must survive; every immutable event/checkpoint must
 // survive byte-equivalently (canonical field order is allowed).
 for(const key of COLLECTIONS){
  const indexed=new Map(result[key].map(r=>[r.id,r]));
  for(const source of [current,incoming]){
   for(const r of source[key]??[]){
    const candidate=indexed.get(r.id);
    if(!candidate||(['events','historyCheckpoints'].includes(key)&&!equal(candidate,r)))throw Error('Herstel zou gegevens verliezen.');
   }
  }
 }
 return result;
}
