import {describe,expect,it,vi} from 'vitest';
import {resolve} from 'node:path';
import {get} from 'node:http';
import {createWorkspaceServer} from '@/server/workspace/http';
import type {WorkspaceStore} from '@/server/workspace/store';
import {citizenshipCatalog as catalog} from '@/server/workspace/citizenship/catalog';
import type {ResearchFact} from '@/server/workspace/citizenship/model';
import type {CitizenshipAdvice} from '../../scripts/citizenship-advice';

function facts(value:unknown):ResearchFact[]{
 if(!value||typeof value!=='object')return [];
 if('text' in value&&'sources' in value&&'status' in value)return [value as ResearchFact];
 return Object.values(value).flatMap(facts);
}
describe('CIT public catalog integrity',()=>{
 it('covers exactly EU27 + GB + US and all agreed cities',()=>{
  expect(catalog.countries.map(c=>c.code).sort()).toEqual('AT BE BG CY CZ DE DK EE ES FI FR GB GR HR HU IE IT LT LU LV MT NL PL PT RO SE SI SK US'.split(' ').sort());
  expect(catalog.countries.filter(c=>c.eu)).toHaveLength(27);
  expect(catalog.countries.flatMap(c=>c.life.cities)).toHaveLength(37);
  expect(catalog.countries.find(c=>c.code==='US')!.life.cities.map(c=>c.name).sort()).toEqual(['Нью-Йорк','Остін','Сан-Франциско','Сіетл'].sort());
 });
 it('has resolvable dated evidence, separated clocks and no silently empty research fields',()=>{
  const ids=new Set(catalog.sources.map(s=>s.id));expect(ids.size).toBe(catalog.sources.length);
  for(const s of catalog.sources){expect(s.url).toMatch(/^https:\/\//u);expect(s.checkedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/u);expect(s.title.length).toBeGreaterThan(4);}
  for(const c of catalog.countries){
   expect(c.routes.length).toBeGreaterThan(1);expect(c.life.cities.length).toBeGreaterThan(0);
   for(const f of facts(c)){expect(f.text.length).toBeGreaterThan(8);expect(f.sources.length).toBeGreaterThan(0);expect(f.sources.every(id=>ids.has(id))).toBe(true);expect(['current','future','proposal','uncertain']).toContain(f.status);}
   expect(c.naturalisation.clock).not.toEqual(c.naturalisation.processing);expect(c.permanent).not.toEqual(c.naturalisation.clock);
  }
 });
 it('preserves contentious distinctions instead of a misleading flat ranking',()=>{
  const get=(code:string)=>catalog.countries.find(c=>c.code===code)!;
  expect(get('US').naturalisation.clock.text).toMatch(/Green Card/u);
  expect(get('NL').dual.policy).toBe('renounce');expect(get('NL').dual.host.text).toMatch(/відстроч|звільнен/iu);
  expect(get('IE').tax.funds.text).toMatch(/38%/u);expect(get('IE').tax.funds.text).toMatch(/8 років/u);
  expect(get('NL').tax.funds.text).toMatch(/не 36% від капіталу/u);
  expect(get('US').tax.funds.text).toContain('PFIC');expect(get('US').tax.wealthExit.text).toContain('світовий');
  expect(catalog.shared.some(s=>s.fact.status==='proposal'&&s.fact.text.includes('10-річний'))).toBe(true);
  expect(catalog.shared.some(s=>s.fact.status==='future'&&s.fact.text.includes('2028'))).toBe(true);
  expect(get('BE').tax.funds.text).toContain('01.01.2026');
 });
 it('keeps non-EU-LTR clocks, entry eligibility and future changes distinct',()=>{
  const get=(code:string)=>catalog.countries.find(c=>c.code===code)!;
  for(const code of ['US','GB','DK'])expect(get(code).residenceClock.text).not.toContain('навчання/професійна підготовка зазвичай зараховуються наполовину');
  expect(get('US').residenceClock.text).toContain('дата LPR/Green Card');
  for(const code of ['IE','GB','US','LT','PL'])expect(get(code).routes.find(r=>r.kind==='self')!.independentEntry).toBe(false);
  expect(get('NL').routes.find(r=>r.kind==='self')!.independentEntry).toBe(true);
  for(const change of catalog.shared.filter(s=>['future','proposal'].includes(s.fact.status))){
   expect(change.countries?.length).toBeGreaterThan(0);
   expect(change.countries!.every(code=>catalog.countries.some(c=>c.code===code))).toBe(true);
  }
  const sources=new Map(catalog.sources.map(s=>[s.id,s]));
  for(const c of catalog.countries)for(const f of facts([c.routes,c.permanent,c.naturalisation,c.dual,c.tax]))expect(f.sources.every(id=>sources.get(id)?.kind==='official')).toBe(true);
 });
});
describe('CIT protected offline endpoint',()=>{
 it('requires the existing session/host/origin boundary and never consults financial storage',async()=>{
  const read=vi.fn(async()=>{throw new Error('FINANCIAL_READ_FORBIDDEN');}),mutate=vi.fn();
  const server=createWorkspaceServer({store:{read,mutate} as unknown as WorkspaceStore,centers:{capital:read,capitalHistory:read},sourceCurrent:true,staticDirectory:resolve('src/web')});
  await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));
  const address=server.address();if(!address||typeof address==='string')throw Error('LISTEN');
  const base=`http://127.0.0.1:${address.port}`;
  try{
   expect((await fetch(base+'/api/citizenship')).status).toBe(401);
   const landing=await fetch(base+'/citizenship?view=country&country=NL');expect(landing.status).toBe(200);
   const cookie=landing.headers.get('set-cookie')!.split(';')[0];
   expect((await fetch(base+'/api/citizenship',{headers:{cookie,Origin:'https://external.invalid'}})).status).toBe(403);
   const badHost=await new Promise<number|undefined>((resolve,reject)=>{get(base+'/api/citizenship',{headers:{cookie,Host:'external.invalid'}},res=>{res.resume();resolve(res.statusCode);}).on('error',reject);});
   expect(badHost).toBe(403);
   const response=await fetch(base+'/api/citizenship?period=2090',{headers:{cookie}});
   expect(response.status).toBe(200);expect(response.headers.get('content-security-policy')).toContain("connect-src 'self'");
   expect(await response.json()).toEqual(catalog);
   expect((await fetch(base+'/api/citizenship',{headers:{cookie},method:'POST'})).status).toBe(404);
   expect(read).not.toHaveBeenCalled();expect(mutate).not.toHaveBeenCalled();
  }finally{server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));}
 });
});
describe('CIT-14 structured matrix values',()=>{
 it('gives every country all seven short values with resolvable evidence and explicit gaps',()=>{
  const sources=new Map(catalog.sources.map(s=>[s.id,s]));let gaps=0;
  for(const c of catalog.countries){
   expect(Object.keys(c.summary).sort()).toEqual(['crypto','english','funds','incomeTax','language','permanent','processing','selfEmployment']);
   for(const v of Object.values(c.summary)){
    expect(['current','future','proposal','uncertain']).toContain(v.status);
    expect(v.sources.length).toBeGreaterThan(0);expect(v.sources.every(id=>sources.has(id))).toBe(true);
    if(v.value===null)gaps++;else{expect(v.value.length).toBeGreaterThan(0);expect(v.value.length).toBeLessThanOrEqual(24);}
    if(v.detail){expect(v.detail.length).toBeGreaterThan(8);expect(v.sources.every(id=>sources.get(id)?.kind==='official')).toBe(true);}
   }
  }
  expect(gaps).toBeLessThan(29*8);
 });
 it('keeps Ukraine as an unrated baseline outside the 29 destinations',()=>{
  const ids=new Set(catalog.sources.map(s=>s.id));
  expect(catalog.reference.code).toBe('UA');expect(catalog.countries.map(c=>c.code)).not.toContain('UA');
  expect(Object.keys(catalog.reference.summary).sort()).toEqual(['crypto','english','funds','incomeTax','selfEmployment']);
  for(const v of Object.values(catalog.reference.summary)){expect(v.sources.every(id=>ids.has(id))).toBe(true);if(v.value!==null)expect(v.sources.length).toBeGreaterThan(0);}
  if(catalog.reference.rent)expect(catalog.reference.rent.sources.every(id=>ids.has(id))).toBe(true);
 });
 it('keeps contentious short values aligned with their facts',()=>{
  const get=(code:string)=>catalog.countries.find(c=>c.code===code)!;
  expect(get('IE').summary.funds).toMatchObject({value:'38%',yearly:'кожні 8 р.'});expect(get('IE').tax.funds.text).toContain('38%');
  expect(get('NL').summary.funds.yearly).toBe('щороку');expect(get('GB').summary.funds.conditional).toBe(true);
  expect(get('US').summary.permanent.note).toBe('Green Card');
  for(const c of catalog.countries)for(const city of c.life.cities)expect(c.life.cities.find(x=>x.name===city.name)!.housing.text).toContain(city.rent.value);
 });
 it('keeps self-employment bases/contributions explicit for all countries and the reference',()=>{
  for(const c of [...catalog.countries,catalog.reference]){
   const v=c.summary.selfEmployment;expect(v.taxBasis?.length).toBeGreaterThan(0);expect(v.contributions?.length).toBeGreaterThan(0);
  }
  const france=catalog.countries.find(c=>c.code==='FR')!.summary.selfEmployment;
  expect(france.value).not.toContain('25.6%');expect(france.contributions).toContain('25.6%');
  const lithuania=catalog.countries.find(c=>c.code==='LT')!.summary.selfEmployment;
  expect(lithuania.taxBasis).toBe('прибуток');expect(lithuania.detail).toContain('20% з прибутку мінус кредит');
 });
});
describe('CIT-15–17 private advice boundary',()=>{
 const codes='AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE GB US'.split(' ');
 const advice:CitizenshipAdvice={version:2,updatedAt:'2026-10-12',profile:[{text:'Synthetic profile fact',source:'synthetic note'}],
  criteria:[{id:'alpha',title:'Synthetic alpha',short:'Alpha',basis:'Synthetic basis',weight:0.6,uses:[0]},{id:'beta',title:'Synthetic beta',short:'Beta',basis:'Synthetic basis',weight:0.4,uses:[]}],
  scores:Object.fromEntries(codes.map((code,i)=>[code,{alpha:{score:1+i%10,why:'Synthetic reason'},beta:{score:10-i%10,why:'Synthetic reason'}}])),notes:{IE:'Synthetic note'}};
 it('validates criteria, weights, complete scores and text bounds',async()=>{
  const {validAdvice}=await import('../../scripts/citizenship-advice');
  expect(validAdvice(advice)).toBe(true);
  expect(validAdvice({...advice,version:1})).toBe(false);expect(validAdvice(null)).toBe(false);
  expect(validAdvice({...advice,criteria:[{...advice.criteria[0],weight:0.7},advice.criteria[1]]})).toBe(false);
  expect(validAdvice({...advice,criteria:[{...advice.criteria[0],id:'Bad Id'},advice.criteria[1]]})).toBe(false);
  expect(validAdvice({...advice,criteria:[{...advice.criteria[0],uses:[3]},advice.criteria[1]]})).toBe(false);
  const partial=Object.fromEntries(Object.entries(advice.scores).filter(([code])=>code!=='IE'));expect(validAdvice({...advice,scores:partial})).toBe(false);
  expect(validAdvice({...advice,scores:{...advice.scores,NO:advice.scores.IE}})).toBe(false);
  expect(validAdvice({...advice,scores:{...advice.scores,IE:{alpha:{score:11,why:'x'},beta:{score:5,why:'x'}}}})).toBe(false);
  expect(validAdvice({...advice,scores:{...advice.scores,IE:{alpha:{score:5,why:'<script>'},beta:{score:5,why:'x'}}}})).toBe(false);
  expect(validAdvice({...advice,notes:{NO:'x'}})).toBe(false);
  const entry=Object.fromEntries(codes.map(code=>[code,{status:'conditions',why:'Synthetic route condition'}]));
  expect(validAdvice({...advice,entry})).toBe(true);
  expect(validAdvice({...advice,entry:{IE:entry.IE}})).toBe(false);
  expect(validAdvice({...advice,entry:{...entry,NO:entry.IE}})).toBe(false);
  expect(validAdvice({...advice,entry:{...entry,IE:{status:'approved',why:'Synthetic'}}})).toBe(false);
  expect(validAdvice({...advice,entry:{...entry,IE:{status:'offer',why:'<script>'}}})).toBe(false);
 });
 it('reads only a bounded valid local file and fails closed',async()=>{
  const {LocalCitizenshipAdvice}=await import('../../scripts/citizenship-advice');
  const {mkdtemp,writeFile,rm}=await import('node:fs/promises');const {tmpdir}=await import('node:os');const {join}=await import('node:path');
  const dir=await mkdtemp(join(tmpdir(),'cit-advice-'));
  try{
   const file=join(dir,'citizenship-advice.json');
   expect(await new LocalCitizenshipAdvice(file).read()).toBeNull();
   await writeFile(file,JSON.stringify(advice));expect(await new LocalCitizenshipAdvice(file).read()).toEqual(advice);
   await writeFile(file,'{"version":1');expect(await new LocalCitizenshipAdvice(file).read()).toBeNull();
   await writeFile(file,JSON.stringify({...advice,pad:'x'.repeat(300*1024)}));expect(await new LocalCitizenshipAdvice(file).read()).toBeNull();
  }finally{await rm(dir,{recursive:true,force:true});}
 });
 it('serves advice only to the session and hides invalid or failing sources',async()=>{
  const read=vi.fn(async()=>{throw new Error('FINANCIAL_READ_FORBIDDEN');});
  const sources=[{read:async()=>advice},{read:async()=>({...advice,criteria:[]})},{read:async()=>{throw new Error('HOST_DOWN');}},undefined];
  const results:unknown[]=[];
  for(const citizenshipAdvice of sources){
   const server=createWorkspaceServer({store:{read,mutate:read} as unknown as WorkspaceStore,centers:{capital:read,capitalHistory:read},sourceCurrent:true,staticDirectory:resolve('src/web'),citizenshipAdvice});
   await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));
   const address=server.address();if(!address||typeof address==='string')throw Error('LISTEN');
   const base=`http://127.0.0.1:${address.port}`;
   try{
    expect((await fetch(base+'/api/citizenship/advice')).status).toBe(401);
    const cookie=(await fetch(base+'/citizenship')).headers.get('set-cookie')!.split(';')[0];
    const response=await fetch(base+'/api/citizenship/advice',{headers:{cookie}});expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');results.push((await response.json()).advice);
   }finally{server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));}
  }
  expect(results).toEqual([advice,null,null,null]);expect(read).not.toHaveBeenCalled();
 });
});
