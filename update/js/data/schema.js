export const APP_ID='films-series-backlog';
export const SCHEMA=1;
export const COLLECTIONS=Object.freeze(['mediaTitles','seasons','episodes','watchCycles','watchRecords','ratings','collections','collectionMembers','streamingServices','events','historyCheckpoints','historyConflicts']);
export const TITLE_STATUSES=Object.freeze(['backlog','inProgress','watched','paused','stopped']);
// Optional current-value manual metadata; absence means unknown.
export const TITLE_METADATA_FIELDS=Object.freeze(['ageRating','alternativeTitles','cast','country','description','director','genres','language','originalTitle','releaseDay','releaseYear','runtimeMinutes']);
export const TITLE_DETAIL_FIELDS=Object.freeze(['favorite','notes','title',...TITLE_METADATA_FIELDS].sort());
export const COLLECTION_EVENT_KINDS=Object.freeze(['collectionCreated','collectionRenamed','collectionArchiveChanged']);
export const SERVICE_EVENT_KINDS=Object.freeze(['serviceCreated','serviceObserved','serviceStateChanged']);
export const EVENT_KINDS=Object.freeze(['titleAdded','titleDetailsChanged','collectionMembershipChanged',...COLLECTION_EVENT_KINDS,...SERVICE_EVENT_KINDS,'titleRemoved','titleRestored','statusChanged','watchCycleStarted','watchCycleCompleted','seriesCycleCompleted','watchCycleReopened','seriesLifecycleChanged','seriesCatalogConfirmed','watchRecorded','watchCorrected','watchVoided','ratingChanged','priorityChanged','availabilitySetChanged','seasonAdded','episodeAdded','seasonObserved','episodeObserved','seasonCorrected','episodeCorrected','dataImported','conflictResolved','historyCheckpointCreated']);
export function emptyDomain(){return {appId:APP_ID,schema:SCHEMA,stage:'domain',...Object.fromEntries(COLLECTIONS.map(key=>[key,[]]))};}
export const isUuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);
export const isTimestamp=value=>Number.isSafeInteger(value)&&value>=0&&value<=8640000000000000;
export function isInstant(value){if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value))return false;const date=new Date(value);return Number.isFinite(date.getTime())&&date.toISOString()===value;}
export function isDay(value){return typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&isInstant(value+'T00:00:00.000Z');}
export function newIdentity(now=Date.now()){if(!isTimestamp(now))throw new TypeError('Invalid record timestamp');return {id:crypto.randomUUID(),createdAt:now,updatedAt:now};}
