import {STATEMENT_LIMIT,validateStatement} from '../../../scripts/account-statements';

/** One requested email export from the observed bank endpoints; no browser session or tracker. */
export async function downloadPrivatMailExport(value:unknown,signal:AbortSignal):Promise<{filename:string;bytes:Buffer}>{
 let bytes:Buffer|undefined;const chunks:Buffer[]=[];
 try{
  if(typeof value!=='string'||value.length>4096)throw new Error('INTEGRATION_BANK_LINK_INVALID');
  const source=new URL(value);
  if(source.origin!=='https://socauth.privatbank.ua'||source.pathname!=='/cp/api/out_click.php'||source.username||source.password||source.hash)throw new Error('INTEGRATION_BANK_LINK_INVALID');
  const options={redirect:'manual' as const,signal:AbortSignal.any([signal,AbortSignal.timeout(30000)]),headers:{Accept:'application/vnd.ms-excel, application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, application/octet-stream'}};
  let response=await fetch(source,options);
  if(response.status===302){
   const location=response.headers.get('location');await response.body?.cancel();
   if(!location)throw new Error('INTEGRATION_BANK_LINK_INVALID');
   const target=new URL(location,source);
   if(target.origin!=='https://att.privatbank.ua'||!/^\/efile\/[^/]+$/u.test(target.pathname)||target.username||target.password||target.hash)throw new Error('INTEGRATION_BANK_LINK_INVALID');
   response=await fetch(target,options);
  }
  if(!response.ok||Number(response.headers.get('content-length')??0)>STATEMENT_LIMIT){await response.body?.cancel();throw new Error('INTEGRATION_BANK_FILE_FAILED');}
  if(!response.body)throw new Error('INTEGRATION_NO_FILES');
  let size=0;const reader=response.body.getReader();let complete=false;
  try{while(true){const part=await reader.read();if(part.done){complete=true;break;}signal.throwIfAborted();size+=part.value.length;if(size>STATEMENT_LIMIT)throw new Error('INTEGRATION_RESPONSE_TOO_LARGE');chunks.push(Buffer.from(part.value));}}
  finally{if(!complete)await reader.cancel().catch(()=>{});reader.releaseLock();}
  bytes=Buffer.concat(chunks);
  const filename=bytes.subarray(0,4).equals(Buffer.from([0x50,0x4b,0x03,0x04]))?'privat-personal-export.xlsx':'privat-personal-export.xls';
  validateStatement({filename,revision:0},bytes,new Date().toISOString().slice(0,10));signal.throwIfAborted();
  return {filename,bytes};
 }catch(error){bytes?.fill(0);if(signal.aborted)throw new Error('INTEGRATION_CANCELLED');if(error instanceof Error&&/^(?:INTEGRATION|STATEMENT)_[A-Z_]+$/u.test(error.message))throw error;throw new Error('INTEGRATION_BANK_FILE_FAILED');}
 finally{for(const chunk of chunks)chunk.fill(0);}
}
