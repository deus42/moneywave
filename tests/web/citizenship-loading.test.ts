import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,expect,it,vi} from 'vitest';
import {citizenshipCatalog} from '@/server/workspace/citizenship/catalog';

const source=readFileSync('src/web/app.js','utf8');
const loader=source.slice(source.indexOf('async function loadCitizenship(){'),source.indexOf('let investmentData='));
function harness(api:(path:string)=>Promise<unknown>){
 return runInNewContext(`let view={},page='citizenship',citizenshipRates=null,citizenshipData=null,citizenshipAdvice=null,citizenshipError=false,citizenshipRequest=null;${loader};({loadCitizenship,state:()=>({data:citizenshipData,advice:citizenshipAdvice,error:citizenshipError})})`,{api,renderMarketTicker:()=>{}}) as {loadCitizenship:()=>Promise<void>;state:()=>{data:unknown;advice:unknown;error:boolean}};
}
describe('CIT-50 application loading',()=>{
 it('loads all 34 destinations through the real application loader without finance reads',async()=>{
  const api=vi.fn(async(path:string)=>{
   if(path==='/api/citizenship')return citizenshipCatalog;
   if(path==='/api/citizenship/advice')return {advice:{criteria:[]}};
   if(path==='/api/market-rates')return {marketRates:{items:[]}};
   throw Error('FINANCE_FORBIDDEN');
  });
  const app=harness(api);await Promise.all([app.loadCitizenship(),app.loadCitizenship()]);
  expect(app.state()).toMatchObject({data:citizenshipCatalog,advice:{criteria:[]},error:false});
  expect(api.mock.calls.filter(([path])=>path==='/api/citizenship')).toHaveLength(1);
 });
 it('keeps advice optional and allows retry after malformed catalog data',async()=>{
  let invalid=true;
  const app=harness(async path=>{
   if(path==='/api/citizenship')return invalid?{countries:[],sources:[]}:citizenshipCatalog;
   if(path==='/api/citizenship/advice')throw Error('ADVICE_UNAVAILABLE');
   return {marketRates:{items:[]}};
  });
  await app.loadCitizenship();expect(app.state()).toMatchObject({data:null,error:true});
  invalid=false;await app.loadCitizenship();expect(app.state()).toMatchObject({data:citizenshipCatalog,advice:null,error:false});
 });
});
