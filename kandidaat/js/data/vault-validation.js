// Actual Core boundary, separate from the structural validator used by schema fixtures.
import {isFoundation} from './validation.js';
import {auditHistory} from '../history/projections.js';
export function validateVaultPayload(data){
 // isFoundation performs the entire legacy schema check; auditHistory
 // already performs full structural and causal validation for domain data.
 // Do not validate that same domain structure twice at this boundary.
 try{return isFoundation(data)||auditHistory(data).valid;}
 catch{return false;}
}
