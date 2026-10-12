import {chmod,copyFile,lstat,mkdir,readFile,writeFile} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import {join,resolve} from 'node:path';
import {MacKeychainStore} from '../src/server/secrets/keychain-store';
import {BRAVE_CAPABILITY_ACCOUNT} from '../src/server/integrations/brave-extension-id';
const destination=resolve('data/runtime/brave-extension');
await mkdir(destination,{recursive:true,mode:0o700});
if((await lstat(destination)).isSymbolicLink())throw new Error('BROWSER_EXTENSION_STORAGE_UNSAFE');await chmod(destination,0o700);
const files=['manifest.json','background.mjs','export-flow.mjs','privat-flow.mjs','wise-flow.mjs','revolut-flow.mjs','zen-flow.mjs','mail-access.html','mail-access.mjs','zen-access.html','zen-access.mjs'];
for(const name of [...files,'local-config.mjs']){const entry=await lstat(join(destination,name)).catch(error=>{if(error.code==='ENOENT')return null;throw error;});if(entry?.isSymbolicLink()||entry&&!entry.isFile())throw new Error('BROWSER_EXTENSION_STORAGE_UNSAFE');}
for(const name of files){await copyFile(join('tools/brave-extension',name),join(destination,name));await chmod(join(destination,name),0o600);}
let capability:Buffer|undefined;
try{
 if(process.argv.includes('--activate')){
  const config=JSON.parse(await readFile('data/runtime/hosting/container/config.json','utf8'));
  const secrets=new MacKeychainStore({helperPath:config.keychainHelper,service:config.keychainService});
  if(await secrets.has(BRAVE_CAPABILITY_ACCOUNT))capability=await secrets.get(BRAVE_CAPABILITY_ACCOUNT);
  else{capability=randomBytes(32);await secrets.set(BRAVE_CAPABILITY_ACCOUNT,capability);}
  if(capability.length!==32)throw new Error('BROWSER_EXTENSION_CAPABILITY_INVALID');
 }
 await writeFile(join(destination,'local-config.mjs'),`export const capability='${capability?.toString('hex')??''}';\n`,{mode:0o600});
 console.log(capability?'BRAVE_EXTENSION_PACKAGE_ACTIVATED':'BRAVE_EXTENSION_PACKAGE_PREPARED_INACTIVE');
}finally{capability?.fill(0);}
