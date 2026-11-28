import {readFileSync,readdirSync} from 'node:fs';
import {describe,expect,it} from 'vitest';

// UIP-10: a native ES module that the server does not serve, or the stage does not check, fails only in the browser.
const http=readFileSync('src/server/workspace/http.ts','utf8'),deploy=readFileSync('scripts/deploy-stage.ts','utf8');
const assets=readdirSync('src/web').filter(file=>/\.(?:js|css)$/u.test(file));

describe('web asset registration (UIP-10)',()=>{
 it('serves and stage-checks every frontend module and stylesheet',()=>{
  expect(assets).toEqual(expect.arrayContaining(['dom-patch.js','modal.js','period-picker.js']));
  for(const file of assets){
   expect(http,file).toContain(`'/${file}':{file:'${file}',type:'text/${file.endsWith('.css')?'css':'javascript'}'}`);
   expect(deploy,file).toContain(`'${file}'`);
  }
 });
});
