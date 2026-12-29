// Core refuses ctx.data while it reads the device settings. The app does that
// in the background for TMDB, just when the user may choose an import file or
// open a title. Such a read does not change the data, so for its short duration
// screens get a copy that was taken right before it.
let during=null,writes=0;
const pause=ms=>new Promise(done=>setTimeout(done,ms));
const busy=error=>error?.code==='BUSY';

/** Runs a settings read; waits first until no write is under way. */
export async function readQuietly(ctx,read){
 const signal=ctx.getExternalRequestSignal();
 for(let left=100;;left--){
  // A new task: a write that was just asked for has then been counted.
  await pause(left===100?0:50);
  if(signal.aborted)throw Object.assign(new Error('De sessie is gestopt.'),{code:'ABORTED'});
  let data;
  try{if(!writes&&!during)data={value:ctx.data};}catch(error){if(!busy(error))throw error;}
  if(data){
   const own=during={signal,value:data.value};
   try{return await read();}finally{if(during===own)during=null;}
  }
  if(left<=1)throw Object.assign(new Error('De opslag is bezig.'),{code:'BUSY'});
 }
}
/** Property descriptors for the context that screens use. */
export const quietData=ctx=>({get:()=>{
 try{return ctx.data;}
 catch(error){
  if(busy(error)&&during&&during.signal===ctx.getExternalRequestSignal())return structuredClone(during.value);
  throw error;
 }
}});
export async function countWrite(write){
 writes++;
 try{return await write();}finally{writes--;}
}
