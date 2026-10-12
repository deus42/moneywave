import {STATEMENT_LIMIT,validateStatement} from '../../../scripts/account-statements';

/** Only the signed export returned by Revolut's fixed statement-generation response. */
export async function downloadRevolutExport(value:unknown,signal:AbortSignal):Promise<{filename:string;bytes:Buffer}>{
 let bytes:Buffer|undefined;const chunks:Buffer[]=[];
 try{
  if(typeof value!=='string'||value.length>4096)throw new Error('INTEGRATION_BANK_LINK_INVALID');
  const source=new URL(value);
  if(source.origin!=='https://storage.googleapis.com'||!source.pathname.startsWith('/revolut-prod-apps_squirrel-statements/')||source.pathname==='/revolut-prod-apps_squirrel-statements/'||source.username||source.password||source.hash||!(source.searchParams.get('Signature')&&source.searchParams.get('GoogleAccessId')&&source.searchParams.get('Expires')||source.searchParams.get('X-Goog-Signature')&&source.searchParams.get('X-Goog-Credential')&&source.searchParams.get('X-Goog-Expires')))throw new Error('INTEGRATION_BANK_LINK_INVALID');
  const response=await fetch(source,{redirect:'manual',signal:AbortSignal.any([signal,AbortSignal.timeout(30000)]),headers:{Accept:'text/csv, application/octet-stream'}});
  if(response.status!==200||Number(response.headers.get('content-length')??0)>STATEMENT_LIMIT){await response.body?.cancel();throw new Error('INTEGRATION_BANK_FILE_FAILED');}
  if(!response.body)throw new Error('INTEGRATION_NO_FILES');
  let size=0,complete=false;const reader=response.body.getReader();
  try{while(true){const part=await reader.read();if(part.done){complete=true;break;}signal.throwIfAborted();size+=part.value.length;if(size>STATEMENT_LIMIT)throw new Error('INTEGRATION_RESPONSE_TOO_LARGE');chunks.push(Buffer.from(part.value));}}
  finally{if(!complete)await reader.cancel().catch(()=>{});reader.releaseLock();}
  bytes=Buffer.concat(chunks);const filename='revolut-export.csv';
  validateStatement({filename,revision:0},bytes,new Date().toISOString().slice(0,10));signal.throwIfAborted();return {filename,bytes};
 }catch(error){bytes?.fill(0);if(signal.aborted)throw new Error('INTEGRATION_CANCELLED');if(error instanceof Error&&/^(?:INTEGRATION|STATEMENT)_[A-Z_]+$/u.test(error.message))throw error;throw new Error('INTEGRATION_BANK_FILE_FAILED');}
 finally{for(const chunk of chunks)chunk.fill(0);}
}
