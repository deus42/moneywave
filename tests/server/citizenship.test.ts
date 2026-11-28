import {describe,expect,it,vi} from 'vitest';
import {resolve} from 'node:path';
import {get} from 'node:http';
import {readFileSync} from 'node:fs';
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
 it('covers exactly EU27 + GB + US + CH + NO + CA + AU + NZ and all agreed cities',()=>{
  expect(catalog.countries.map(c=>c.code).sort()).toEqual('AT BE BG CY CZ DE DK EE ES FI FR GB GR HR HU IE IT LT LU LV MT NL PL PT RO SE SI SK US CH NO CA AU NZ'.split(' ').sort());
  expect(catalog.countries.filter(c=>c.eu)).toHaveLength(27);
  expect(catalog.countries.flatMap(c=>c.life.cities)).toHaveLength(48);
  expect(catalog.countries.find(c=>c.code==='US')!.life.cities.map(c=>c.name).sort()).toEqual(['Нью-Йорк','Остін','Сан-Дієго','Сан-Франциско','Сіетл'].sort());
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
   for(const asset of ['citizenship-tax.js','citizenship-model.js','citizenship-model-ui.js']){
    const served=await fetch(base+'/'+asset,{headers:{cookie}});
    expect(served.status).toBe(200);expect(served.headers.get('content-type')).toContain('text/javascript');
    expect(await served.text()).toBe(readFileSync(resolve('src/web',asset),'utf8'));
   }
   expect((await fetch(base+'/api/citizenship',{headers:{cookie,Origin:'https://external.invalid'}})).status).toBe(403);
   const badHost=await new Promise<number|undefined>((resolve,reject)=>{get(base+'/api/citizenship',{headers:{cookie,Host:'external.invalid'}},res=>{res.resume();resolve(res.statusCode);}).on('error',reject);});
   expect(badHost).toBe(403);
   const response=await fetch(base+'/api/citizenship?period=2090',{headers:{cookie}});
   expect(response.status).toBe(200);expect(response.headers.get('content-security-policy')).toContain("connect-src 'self'");
   expect(await response.json()).toEqual(catalog);
   expect((await fetch(base+'/api/citizenship',{headers:{cookie},method:'POST'})).status).toBe(404);
   expect((await fetch(base+'/api/market-rates')).status).toBe(401);
   const rates=await fetch(base+'/api/market-rates',{headers:{cookie}});expect(rates.status).toBe(200);expect(Array.isArray((await rates.json()).marketRates.items)).toBe(true);
   expect(read).not.toHaveBeenCalled();expect(mutate).not.toHaveBeenCalled();
  }finally{server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));}
 });
});
describe('CIT-14 structured matrix values',()=>{
 it('gives every country all seven short values with resolvable evidence and explicit gaps',()=>{
  const sources=new Map(catalog.sources.map(s=>[s.id,s]));let gaps=0;
  for(const c of catalog.countries){
   expect(Object.keys(c.summary).sort()).toEqual(['crypto','english','funds','incomeTax','language','permanent','processing','selfEmployment']);
   for(const [key,v] of Object.entries(c.summary)){
    expect(['current','future','proposal','uncertain']).toContain(v.status);
    expect(v.sources.length).toBeGreaterThan(0);expect(v.sources.every(id=>sources.has(id))).toBe(true);
    if(v.value===null)gaps++;else{expect(v.value.length).toBeGreaterThan(0);expect(v.value.length).toBeLessThanOrEqual(24);}
    if(v.detail){expect(v.detail.length).toBeGreaterThan(8);expect(v.sources.every(id=>sources.get(id)?.kind==='official'||key==='english'&&sources.get(id)?.kind==='statistics')).toBe(true);}
   }
  }
  expect(gaps).toBeLessThan(catalog.countries.length*8);
 });
 it('keeps Ukraine as an unrated baseline outside the destinations',()=>{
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
  for(const c of catalog.countries)for(const city of c.life.cities)if(city.rent)expect(city.housing.text).toContain(city.rent.value);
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
  expect(validAdvice({...advice,scores:{...advice.scores,ZZ:advice.scores.IE}})).toBe(false);
  expect(validAdvice({...advice,scores:{...advice.scores,IE:{alpha:{score:11,why:'x'},beta:{score:5,why:'x'}}}})).toBe(false);
  expect(validAdvice({...advice,scores:{...advice.scores,IE:{alpha:{score:5,why:'<script>'},beta:{score:5,why:'x'}}}})).toBe(false);
  expect(validAdvice({...advice,notes:{ZZ:'x'}})).toBe(false);
  const entry=Object.fromEntries(codes.map(code=>[code,{status:'conditions',why:'Synthetic route condition'}]));
  expect(validAdvice({...advice,entry})).toBe(true);
  expect(validAdvice({...advice,entry:{IE:entry.IE}})).toBe(false);
  expect(validAdvice({...advice,entry:{...entry,ZZ:entry.IE}})).toBe(false);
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
 it('accepts nine criteria and validates bounded component means without double counting',async()=>{
  const {validAdvice}=await import('../../scripts/citizenship-advice');
  const components=[{id:'first',title:'Synthetic first',basis:'Synthetic',weight:.7},{id:'second',title:'Synthetic second',basis:'Synthetic',weight:.3}];
  const grouped=structuredClone(advice);
  grouped.criteria[0].components=components;
  for(const code of codes)grouped.scores[code].alpha={score:4.9,why:'Synthetic aggregate',components:{first:{score:4,why:'Synthetic first'},second:{score:7,why:'Synthetic second'}}};
  expect(validAdvice(grouped)).toBe(true);
  const bad=structuredClone(grouped);bad.scores.IE.alpha.score=5;expect(validAdvice(bad)).toBe(false);
  const missing=structuredClone(grouped);delete missing.scores.IE.alpha.components!.first;expect(validAdvice(missing)).toBe(false);
  const unknown=structuredClone(grouped);unknown.scores.IE.alpha.components!.unexpected={score:2,why:'Synthetic'};expect(validAdvice(unknown)).toBe(false);
  const nested=structuredClone(grouped);Object.assign(nested.scores.IE.alpha.components!.first,{components:{}});expect(validAdvice(nested)).toBe(false);
  const unsafe=structuredClone(grouped);unsafe.scores.IE.alpha.components!.first.why='<script>';expect(validAdvice(unsafe)).toBe(false);
  const weights=structuredClone(grouped);weights.criteria[0].components![1].weight=.4;expect(validAdvice(weights)).toBe(false);
  const duplicate=structuredClone(grouped);duplicate.criteria[0].components![1].id='first';expect(validAdvice(duplicate)).toBe(false);
  for(const value of [NaN,Infinity,-Infinity]){
   const badWeight=structuredClone(grouped);badWeight.criteria[0].weight=value;expect(validAdvice(badWeight)).toBe(false);
   const badPart=structuredClone(grouped);badPart.criteria[0].components![0].weight=value;expect(validAdvice(badPart)).toBe(false);
   const badScore=structuredClone(grouped);badScore.scores.IE.alpha.score=value;expect(validAdvice(badScore)).toBe(false);
  }
  const expanded=structuredClone(advice);
  expanded.criteria=Array.from({length:9},(_,i)=>({id:`criterion-${i}`,title:'Synthetic criterion',short:'Synthetic',basis:'Synthetic',uses:[],weight:i===0?.2:.1}));
  expanded.scores=Object.fromEntries(codes.map(code=>[code,Object.fromEntries(expanded.criteria.map(k=>[k.id,{score:4,why:'Synthetic'}]))]));
  expect(validAdvice(expanded)).toBe(true);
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

describe('CIT-30 place and safety evidence',()=>{
 it('anchors both place dimensions to an included city and keeps missing air explicit',()=>{
  const ids=new Set(catalog.sources.map(s=>s.id));
  for(const c of catalog.countries){
   expect(c.life.cities.some(x=>x.name===c.life.place.city)).toBe(true);
   expect(c.life.place.sea.text).toContain(c.life.place.city);
   expect(c.life.place.urban.text).toContain(c.life.place.city);
   for(const f of [c.life.place.sea,c.life.place.urban,c.life.place.air,c.life.integration]){
    expect(f.sources.length).toBeGreaterThan(0);expect(f.sources.every(id=>ids.has(id))).toBe(true);
   }
   if(['HR','GB','US','CH','NO','CA','AU','NZ'].includes(c.code)){
    expect(c.life.place.air.status).toBe('uncertain');expect(c.life.place.air.text).not.toContain('PM2.5 0');
   }else expect(c.life.place.air.text).toMatch(/2024–2025: PM2.5 .* мкг\/м³.*NO₂.*із 761/u);
   expect(c.life.integration.status).toBe('uncertain');expect(c.life.integration.text).toContain('не є показником злочинності');
  }
 });
 it('separates local crime observations from country baselines and demographic assumptions',()=>{
  const gb=catalog.countries.find(c=>c.code==='GB')!,fr=catalog.countries.find(c=>c.code==='FR')!;
  expect(gb.life.safety.text).toContain('до березня 2025');expect(gb.life.safety.text).toContain('на 1 000');
  expect(fr.life.safety.text).toContain('45.2');expect(fr.life.safety.text).toContain('не ймовірність');
  expect(fr.life.safety.text).toContain('не прямий аналог');
 });
});

describe('CIT-25–27 family benefit evidence',()=>{
 const get=(code:string)=>catalog.countries.find(c=>c.code===code)!;
 it('covers all five benefits with official entitlement evidence and preserves source dates',()=>{
  for(const c of catalog.countries){
   expect(Object.keys(c.family).sort()).toEqual(['age','education','health','pension','protection']);
   for(const f of Object.values(c.family)){
    expect(f.value.length).toBeGreaterThan(1);expect(f.text.length).toBeGreaterThan(30);
    expect(f.sources.length).toBeGreaterThan(0);
    expect(f.sources.some(id=>catalog.sources.find(s=>s.id===id)?.kind==='official')).toBe(true);
   }
  }
  expect(catalog.sources.find(s=>s.url.includes('building-up-an-aow-pension'))?.checkedAt).toBe('2026-10-19');
  expect(catalog.sources.find(s=>s.title.startsWith('OECD —'))?.checkedAt).toBe('2026-10-11');
 });
 it('separates twenty-year accrual from payout age and does not equate it with salary replacement',()=>{
  expect(get('NL').family.pension.text).toMatch(/20.*2%.*40%.*не 40% зарплати/u);
  expect(get('NL').family.age.status).toBe('uncertain');
  expect(get('IE').family.pension.text).toMatch(/1040.*2080.*50%/u);
  expect(get('IE').family.age.text).toContain('66');
  expect(get('GB').family.pension.text).toMatch(/2016.*20.*35.*57%.*не зарплати/u);
  expect(get('GB').family.age.text).toContain('68');
  expect(get('HR').family.pension.text).toContain('15-річний');
  expect(get('HR').family.age.text).toContain('35 років стажу, не двадцяти');
  expect(get('PL').family.pension.text).toMatch(/25/u);
  expect(get('US').family.pension.text).toMatch(/35.*20.*15/u);
 });
 it('keeps current-city housing unknown without presenting a municipal page as price evidence',()=>{
  const city=get('HR').life.cities.find(c=>c.name==='Опатія')!;
  expect(city.rent).toBeNull();expect(city.housing.status).toBe('uncertain');
  expect(city.housing.assessment).toBe(true);expect(city.housing.text).not.toMatch(/€|Numbeo/u);
  expect(city.character.sources.map(id=>catalog.sources.find(s=>s.id===id)?.publisher)).toContain('opatija.hr');
 });
});

describe('CIT-40–42 bounded private scenario and city context',()=>{
 it('accepts thirteen complete criteria, rejects fourteen and invalid private financial inputs',async()=>{
  const {validAdvice,ADVICE_COUNTRIES}=await import('../../scripts/citizenship-advice');
  const make=(count:number):CitizenshipAdvice=>{
   const criteria=Array.from({length:count},(_,i)=>({id:`item-${i}`,title:'Synthetic',short:'Synthetic',basis:'Synthetic',uses:[],weight:1/count}));
   return {version:2,updatedAt:'2026-10-23',profile:[],notes:{},criteria,scores:Object.fromEntries([...ADVICE_COUNTRIES].map(code=>[code,Object.fromEntries(criteria.map(c=>[c.id,{score:5,why:'Synthetic'}]))])),taxScenario:{annualIncomeEur:50000,periodStart:'2025-01-01',periodEnd:'2025-12-31',observedAt:'2026-10-23',source:'Synthetic annual receipts'}};
  };
  expect(validAdvice(make(11))).toBe(true);expect(validAdvice(make(13))).toBe(true);expect(validAdvice(make(14))).toBe(false);
  for(const amount of [0,-1,NaN,Infinity,'50000',1e10]){const x=make(11);Object.assign(x.taxScenario!,{annualIncomeEur:amount});expect(validAdvice(x)).toBe(false);}
  for(const field of ['periodStart','periodEnd','observedAt']){const x=make(11);Object.assign(x.taxScenario!,{[field]:'2025-02-30'});expect(validAdvice(x)).toBe(false);}
  const reverse=make(11);reverse.taxScenario!.periodStart='2026-01-01';expect(validAdvice(reverse)).toBe(false);
 });
 it('keeps seasonal climate and culture separate from sea access and urban scale',()=>{
  for(const c of catalog.countries){expect(c.life.place.climate.assessment).toBe(true);expect(c.life.place.culture.assessment).toBe(true);expect(c.life.place.culture.text).toContain(c.life.place.city);}
  expect(catalog.countries.find(c=>c.code==='FI')!.life.place.climate.text).toMatch(/холодна.*темна/u);
  expect(catalog.countries.find(c=>c.code==='HR')!.life.place.culture.text).toContain('Gervais');
 });
});

describe('CIT-46 geographic mobility context',()=>{
 it('distinguishes island dependence, fixed links and the selected Croatian city',()=>{
  const fact=(code:string)=>catalog.countries.find(c=>c.code===code)!.life.mobility;
  for(const code of ['IE','MT','CY'])expect(fact(code).text).toMatch(/острів/iu);
  expect(fact('GB').text).toContain('Eurostar');expect(fact('GB').text).toContain('LeShuttle');
  expect(fact('DK').text).toContain('фіксованими мостами');expect(fact('FI').text).toContain('не острівна держава');
  expect(fact('HR').text).toContain('Опатія');expect(fact('HR').text).not.toContain('Загреб');
  for(const code of ['IE','MT','CY','GB','DK','HR']){
   expect(fact(code).assessment).toBe(true);
   expect(fact(code).sources.every(id=>catalog.sources.some(s=>s.id===id))).toBe(true);
  }
 });
});

describe('CIT-53 coastal and family city options',()=>{
 const get=(code:string)=>catalog.countries.find(c=>c.code===code)!;
 const src=(id:string)=>catalog.sources.find(s=>s.id===id)!;
 it('adds five non-fabricated coastal cities while preserving existing first cities and rating anchors',()=>{
  const added:[string,string,string[]][]=[
   ['AU','Сідней',['Мельбурн','Брисбен']],
   ['ES','Мадрид',['Валенсія']],
   ['PT','Лісабон',['Кашкайш / Оейраш']],
   ['US','Сан-Франциско',['Сан-Дієго']],
  ];
  for(const [code,first,names] of added){
   const cities=get(code).life.cities;
   expect(cities[0].name).toBe(first);
   expect(cities.some(c=>c.name===get(code).life.place.city)).toBe(true);
   for(const name of names){
    const city=cities.find(c=>c.name===name)!;
    expect(city).toBeDefined();expect(city.rent).toBeNull();expect(city.housing.status).toBe('uncertain');
    expect([...city.housing.sources,...city.character.sources].some(id=>src(id).checkedAt==='2026-11-28')).toBe(true);
   }
  }
  for(const name of ['Мельбурн','Брисбен']){
   const city=get('AU').life.cities.find(c=>c.name===name)!;
   const urls=[...city.housing.sources,...city.character.sources].map(id=>src(id).url);
   expect(urls.some(u=>u.startsWith('https://reg.bom.gov.au/'))).toBe(true);
   expect(urls.every(u=>!u.startsWith('https://www.bom.gov.au/'))).toBe(true);
  }
  const sd=get('US').life.cities.find(c=>c.name==='Сан-Дієго')!;
  expect(sd.localTax?.sources.map(id=>src(id).url)).toContain('https://www.sandiego.gov/treasurer/taxesfees/btax/btaxfaq');
 });
 it('keeps Barcelona coastal suburbs on Barcelona only and absent from Madrid',()=>{
  const es=get('ES').life.cities;
  const barcelona=es.find(c=>c.name==='Барселона')!;
  const madrid=es.find(c=>c.name==='Мадрид')!;
  expect(barcelona.character.text).toMatch(/Castelldefels.*Gavà.*Sitges.*R2 Sud.*Gavà Mar.*Gavabús/u);
  expect(barcelona.character.sources.map(id=>src(id).url)).toEqual(expect.arrayContaining([
   'https://rodalies.gencat.cat/ca/sobre-rodalies/linies-i-estacions/servei_rodalia_barcelona/r2s/',
   'https://www.gavaciutat.cat/ciutat/mobilitat-i-transports/gavabus',
  ]));
  expect(madrid.character.text).not.toMatch(/Castelldefels|Gavà|Sitges|R2 Sud|Gavabús/u);
 });
});
