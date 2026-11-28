import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,it,expect} from 'vitest';
import {formatScript} from './support/web-script';
import {citizenshipCatalog} from '@/server/workspace/citizenship/catalog';
import type {CountryResearch} from '@/server/workspace/citizenship/model';
import type {CitizenshipAdvice} from '../../scripts/citizenship-advice';

type State=Record<string,unknown>;
type Gate={status:'pass'|'unknown'|'fail';checks:{key:string;status:string;reason:string}[]};
type Budget={complete:boolean;missing:string[];net:number;housing:number;basket:number;afterHousing:number;residual:number;coverage:number;score:number;deductionRate:number|null;housingShare:number|null};
type Decision={country:CountryResearch;code:string;gate:Gate;finance:Budget;quality:number|null;total:number|null};
type Rank={min:number;max:number};
type Robust={rows:(Decision&{rank:Rank;weightRange:Rank;scoreRange:Rank;stableTop3:boolean})[];excluded:Decision[];weightCases:number;scoreCases:number;budgetCases:number};
type Quote={city:string;currency:string;amount:number;date:string};
const catalog=JSON.parse(JSON.stringify(citizenshipCatalog));
const sources=formatScript+'\n'+['citizenship-tax.js','citizenship-model.js','citizenship-model-ui.js','citizenship.js'].map(file=>readFileSync('src/web/'+file,'utf8').replace(/^import .*;$/gmu,'').replaceAll('export function ','function ').replaceAll('export const ','const ')).join('\n');
const model=runInNewContext(sources+';({decisionGates,exactQualityScore,budgetScenario,purchasingScore,scenarioNumber,marketRent,rentInEuro,decisionRows,rankingRobustness,renderCitizenship,sortCitizenshipCountries,scoreScales})') as {
 decisionGates:(country:CountryResearch,advice:CitizenshipAdvice|null,state:State)=>Gate;
 exactQualityScore:(advice:CitizenshipAdvice|null,code:string)=>number|null;
 budgetScenario:(input?:State)=>Budget;
 purchasingScore:(coverage:number)=>number|null;
 scenarioNumber:(value:unknown)=>number|null;
 marketRent:(country:CountryResearch)=>Quote|null;
 rentInEuro:(quote:Quote|null,fx:unknown)=>number|null;
 decisionRows:(catalog:{countries:CountryResearch[]},state:State,advice:CitizenshipAdvice|null)=>Decision[];
 rankingRobustness:(rows:Decision[],state:State,advice:CitizenshipAdvice|null)=>Robust;
 renderCitizenship:(catalog:typeof citizenshipCatalog,state:State,error?:boolean,advice?:CitizenshipAdvice|null)=>string;
 sortCitizenshipCountries:(countries:CountryResearch[],state:State,advice?:CitizenshipAdvice|null)=>CountryResearch[];
 scoreScales:Record<string,string[]>;
};
const nav=runInNewContext(readFileSync('src/web/navigation.js','utf8').replaceAll('export function ','function ')+';({normalizeCitizenshipState,navigationUrl,readNavigationUrl})',{URLSearchParams}) as {
 normalizeCitizenshipState:(value?:State)=>State;
 navigationUrl:(state:State)=>string;
 readNavigationUrl:(url:string,options:State)=>{citizenship:State};
};
const state=(value:State={})=>nav.normalizeCitizenshipState(value);
const country=(code:string)=>structuredClone(catalog.countries.find((c:CountryResearch)=>c.code===code)) as CountryResearch;
// Entirely synthetic preferences and monthly budget assumptions.
const synthetic:CitizenshipAdvice={version:2,updatedAt:'2026-10-22',profile:[],notes:{},criteria:[
 {id:'city',title:'Synthetic city',short:'City',basis:'Synthetic',weight:.6,uses:[]},
 {id:'safety',title:'Synthetic safety',short:'Safety',basis:'Synthetic',weight:.4,uses:[]},
],scores:{IE:{city:{score:7,why:'Synthetic'},safety:{score:6,why:'Synthetic'}},GB:{city:{score:6,why:'Synthetic'},safety:{score:8,why:'Synthetic'}},DE:{city:{score:5,why:'Synthetic'},safety:{score:5,why:'Synthetic'}}}};
const subset={countries:['IE','GB','DE'].map(country)};
const net={mode:'net',net:'5000',rent:'1000',utilities:'200',basket:'1900'};

describe('CIT-32 mandatory requirements',()=>{
 it('requires route and sponsor on the same independent, current route',()=>{
  const c=country('IE');c.routes=[{...c.routes[0],kind:'employment',sponsor:true,independentEntry:true},{...c.routes[0],kind:'self',sponsor:false,independentEntry:true}];
  expect(model.decisionGates(c,synthetic,state({route:'employment',noSponsor:true})).status).toBe('fail');
  expect(model.decisionGates(c,synthetic,state({route:'self',noSponsor:true})).status).toBe('pass');
  c.routes[1].entry={...c.routes[1].entry,status:'future'};
  expect(model.decisionGates(c,synthetic,state({route:'self',noSponsor:true})).status).toBe('unknown');
  c.routes[1].independentEntry=false;
  expect(model.decisionGates(c,synthetic,state({route:'self',noSponsor:true})).status).toBe('fail');
 });
 it('separates a failed requirement, missing evidence and personal admission',()=>{
  expect(model.decisionGates(country('IE'),synthetic,state({minCity:8})).status).toBe('fail');
  expect(model.decisionGates(country('IE'),null,state({minCity:8})).status).toBe('unknown');
  expect(model.decisionGates(country('IE'),synthetic,state({minHealth:4})).status).toBe('unknown');
  expect(model.decisionGates(country('IE'),synthetic,state({minCity:8,minHealth:4})).status).toBe('fail');
  expect(model.decisionGates(country('IE'),null,state())).toEqual({status:'pass',checks:[]});
 });
 it('does not turn host dual permission or a US Green Card clock into a guarantee',()=>{
  const c=country('IE');c.dual.policy='allowed';c.dual.host.status='current';
  const gate=model.decisionGates(c,synthetic,state({hostDual:true}));
  expect(gate.status).toBe('pass');expect(gate.checks[0].reason).toContain('український бік');
  c.dual.policy='exception';expect(model.decisionGates(c,synthetic,state({hostDual:true})).status).toBe('unknown');
  c.dual.policy='renounce';expect(model.decisionGates(c,synthetic,state({hostDual:true})).status).toBe('fail');
  expect(model.decisionGates(country('US'),synthetic,state({maxYears:10})).status).toBe('unknown');
  c.naturalisation.years=9;expect(model.decisionGates(c,null,state({maxYears:5})).status).toBe('fail');
  c.naturalisation.clock.status='proposal';expect(model.decisionGates(c,null,state({maxYears:5})).status).toBe('unknown');
 });
 it('keeps failing high scorers out of the ranking and outside best-score highlights',()=>{
  const s=state({minCity:7}),rows=model.decisionRows(subset,s,synthetic),result=model.rankingRobustness(rows,s,synthetic);
  expect(result.rows.map(row=>row.code)).toEqual(['IE']);expect(result.excluded).toHaveLength(2);
  expect(model.sortCitizenshipCountries(subset.countries,s,synthetic)[0].code).toBe('IE');
  expect(model.sortCitizenshipCountries(subset.countries,state({minCity:7,dir:-1}),synthetic)[0].code).toBe('IE');
 });
 it('honors the existing fast nationality and independent-work filters in robustness',()=>{
  const c=country('IE');c.dual.policy='renounce';c.dual.host.status='current';
  expect(model.decisionGates(c,synthetic,state({dual:true})).status).toBe('fail');
  c.routes=[{...c.routes[0],kind:'study',sponsor:false,independentEntry:true}];
  expect(model.decisionGates(c,synthetic,state({free:true})).status).toBe('fail');
  expect(model.decisionGates(c,synthetic,state({noSponsor:true})).status).toBe('pass');
 });
});

describe('CIT-33/34 explicit household budget and absolute anchors',()=>{
 it('requires all deductions, including explicit zero, and supports net income',()=>{
  const incomplete=model.budgetScenario({...net,mode:'gross',gross:'9000',business:'1000',tax:'1500'});
  expect(incomplete.complete).toBe(false);expect(incomplete.missing).toContain('social');
  const budget=model.budgetScenario({mode:'gross',gross:'9000',business:'1000',tax:'1500',social:'500',rent:'1800',utilities:'200',basket:'2000'});
  expect(budget).toMatchObject({complete:true,net:6000,housing:2000,afterHousing:4000,residual:2000,coverage:2,score:9,deductionRate:.25});
  expect(model.budgetScenario({...net,mode:'gross',gross:'5000',business:'0',tax:'0',social:'0'}).net).toBe(5000);
  expect(model.budgetScenario(net)).toMatchObject({net:5000,afterHousing:3800,residual:1900,coverage:2,score:9,deductionRate:null});
 });
 it('retains negative residual and refuses invalid or absent values',()=>{
  expect(model.budgetScenario({...net,net:'1000'})).toMatchObject({net:1000,afterHousing:-200,residual:-2100,score:1});
  expect(model.budgetScenario({...net,net:'0'}).housingShare).toBeNull();
  expect(model.budgetScenario({...net,rent:''}).complete).toBe(false);
  expect(model.budgetScenario({...net,basket:'0'}).complete).toBe(false);
  for(const input of ['',null,undefined,'NaN','Infinity','-1','1e9','1000000001','<script>'])expect(model.scenarioNumber(input)).toBeNull();
  expect(model.scenarioNumber('0')).toBe(0);expect(model.scenarioNumber('12,50')).toBe(12.5);
 });
 it('uses fixed coverage anchors, continuous interpolation and bounds',()=>{
  expect([0,.5,1,1.5,2,3].map(model.purchasingScore)).toEqual([1,3,5,7,9,10]);
  expect(model.purchasingScore(1.25)).toBe(6);expect(model.purchasingScore(2.5)).toBe(9.5);
  expect(model.purchasingScore(-20)).toBe(1);expect(model.purchasingScore(20)).toBe(10);expect(model.purchasingScore(NaN)).toBeNull();
  for(const key of ['passport','career','family','health','education','safety','sea','city','etf','near'])expect(model.scoreScales[key]).toHaveLength(5);
 });
 it('copies only the anchored city, with explicit currency direction and date',()=>{
  const c=country('IE');c.life.place.city=c.life.cities[0].name;c.life.cities[0].rent={value:'£1 200',observedAt:'2026-01-02'};
  const quote=model.marketRent(c);expect(quote).toMatchObject({currency:'GBP',amount:1200,date:'2026-01-02'});
  expect(model.rentInEuro(quote,'')).toBeNull();expect(model.rentInEuro(quote,'1.25')).toBe(1500);expect(model.rentInEuro(quote,'0')).toBeNull();
  c.life.cities[0].rent={value:'€1 200',observedAt:'2026-01-02'};expect(model.rentInEuro(model.marketRent(c),'')).toBe(1200);
  c.life.place.city='Synthetic missing city';expect(model.marketRent(c)).toBeNull();
  expect(model.marketRent(country('HR'))).toBeNull();
 });
 it('never redistributes missing financial weight or substitutes quality',()=>{
  const s=state({ranking:'budget',budgetWeight:15,scenarios:{IE:net}}),rows=model.decisionRows(subset,s,synthetic);
  expect(rows[0].quality).toBeCloseTo(6.6);expect(rows[0].total).toBeCloseTo(6.6*.85+9*.15);
  expect(rows[1].total).toBeNull();expect(model.rankingRobustness(rows,s,synthetic).rows).toHaveLength(1);
  const zero=state({ranking:'budget',budgetWeight:0});expect(model.decisionRows(subset,zero,synthetic)[0].total).toBeCloseTo(6.6);
  expect(model.decisionRows(subset,s,null)[0].total).toBeNull();
  expect(model.sortCitizenshipCountries(subset.countries,state({...s,dir:-1}),synthetic).at(-1)?.code).not.toBe('IE');
 });
});

describe('CIT-35 deterministic robustness',()=>{
 const stress=(s:State=state(),advice=synthetic)=>model.rankingRobustness(model.decisionRows(subset,s,advice),s,advice);
 it('tests competitor changes and normalized weights without changing editorial inputs',()=>{
  const before=JSON.stringify(synthetic),result=stress();
  expect(result.rows[0].code).toBe('GB');expect(result.weightCases).toBe(4);expect(result.scoreCases).toBe(12);
  const ie=result.rows.find(row=>row.code==='IE')!;
  expect(ie.rank).toEqual({min:2,max:2});expect(ie.scoreRange).toEqual({min:1,max:2});
  expect(JSON.stringify(synthetic)).toBe(before);
  const equal=structuredClone(synthetic);for(const row of Object.values(equal.scores))for(const score of Object.values(row))score.score=7;
  for(const row of stress(state(),equal).rows){expect(row.total).toBe(7);expect(row.rank).toEqual({min:1,max:3});expect(row.weightRange).toEqual({min:1,max:3});}
 });
 it('uses unrounded scores and tie intervals; fourth-place ties cannot claim stable top three',()=>{
  const equal=structuredClone(synthetic),countries=[...subset.countries,country('NL')];
  equal.scores.NL=structuredClone(equal.scores.IE);
  for(const row of Object.values(equal.scores))for(const score of Object.values(row))score.score=7;
  const s=state(),rows=model.decisionRows({countries},s,equal),result=model.rankingRobustness(rows,s,equal);
  expect(result.rows.every(row=>row.rank.max===4&&!row.stableTop3)).toBe(true);
  equal.criteria[0].weight=.505;equal.criteria[1].weight=.495;
  equal.scores.IE={city:{score:7,why:'Synthetic'},safety:{score:6,why:'Synthetic'}};
  equal.scores.GB={city:{score:6,why:'Synthetic'},safety:{score:7,why:'Synthetic'}};
  const close=model.decisionRows({countries:countries.slice(0,2)},s,equal);
  expect(close[0].total).toBeCloseTo(6.505);expect(close[1].total).toBeCloseTo(6.495);
  expect(model.rankingRobustness(close,s,equal).rows[0].code).toBe('IE');
 });
 it('does not let search or region alter the candidate universe, and tests budget downside',()=>{
  const first=stress(),filtered=stress(state({search:'synthetic none',region:'south',cand:true,gateStatus:'fail'}));
  expect(filtered).toEqual(first);
  const s=state({ranking:'budget',scenarios:{IE:net,GB:net,DE:net}}),result=stress(s);
  expect(result.budgetCases).toBe(3);expect(result.weightCases).toBe(6);
  expect(stress(state({minCity:10})).rows).toHaveLength(0);
  expect(model.rankingRobustness(model.decisionRows(subset,state(),null),state(),null).rows).toHaveLength(0);
 });
 it('requires a real competitive set for stable top-three claims',()=>{
  expect(stress().rows.every(row=>!row.stableTop3)).toBe(true);
  const strong=structuredClone(synthetic),countries=[...subset.countries,country('NL')];
  strong.scores.NL=structuredClone(strong.scores.DE);
  for(const [code,row] of Object.entries(strong.scores))for(const score of Object.values(row))score.score=code==='IE'?10:3;
  const s=state(),result=model.rankingRobustness(model.decisionRows({countries},s,strong),s,strong);
  expect(result.rows[0]).toMatchObject({code:'IE',stableTop3:true,rank:{min:1,max:1},weightRange:{min:1,max:1},scoreRange:{min:1,max:1}});
 });
});

describe('CIT-36 navigation, privacy and model rendering',()=>{
 const options={defaults:{page:'overview',period:'last12'},pages:{citizenship:'',overview:''},validPeriod:()=>false};
 it('restores nonfinancial constraints while excluding every monetary assumption',()=>{
  const s=state({view:'model',modelPart:'budget',scenarioCountry:'GB',ranking:'budget',budgetWeight:20,minCity:7,minSafety:6,maxYears:5,hostDual:true,noSponsor:true,route:'self',gateStatus:'pass',scenarios:{GB:{...net,net:'12345678',fx:'1.234',rentCopied:true}}});
  const url=nav.navigationUrl({page:'citizenship',citizenship:s}),restored=nav.readNavigationUrl(url,options).citizenship;
  expect(url).not.toMatch(/12345678|1\.234|scenarios|net=|rent=|fx=|basket=/u);
  expect(restored).toMatchObject({view:'model',modelPart:'budget',scenarioCountry:'GB',ranking:'budget',budgetWeight:20,minCity:7,minSafety:6,maxYears:5,hostDual:true,noSponsor:true,route:'self',gateStatus:'pass',scenarios:{}});
  expect(state({...s,view:'compare'}).scenarios).toEqual(s.scenarios);
  expect(state({budgetWeight:Infinity,minCity:-1,maxYears:'x'})).toMatchObject({budgetWeight:15,minCity:0,maxYears:0});
 });
 it('renders the settings page without tabs and without a requirements panel',()=>{
  for(const advice of [synthetic,null]){
   const html=model.renderCitizenship(catalog,state({view:'model'}),false,advice);
   for(const part of ['budget','scales','stability'])expect(html).toContain(`aria-labelledby="cit-model-${part}"`);
   expect(html).toContain('data-cit-back');expect(html).toContain('id="cit-ranking"');expect(html).not.toMatch(/role="tab|<iframe|<script|\bonclick=/u);
  }
  expect(state({view:'model',modelPart:'requirements'})).toMatchObject({view:'overview',filters:true,modelPart:''});
  // CIT-49: the old link still opens the overview, and neither the panel nor a requirement applies.
  expect(model.renderCitizenship(catalog,state({view:'model',modelPart:'requirements',minCity:7}),false,synthetic)).not.toMatch(/id="cit-filters"|popovertarget="cit-gate-/u);
  const budget=model.renderCitizenship(catalog,state({view:'model',modelPart:'budget'}),false,synthetic);
  expect(budget).toContain('Reload їх очищує');expect(budget).toContain('Порожнє поле не означає нуль');
  const overview=model.renderCitizenship(catalog,state({ranking:'budget',minCity:7,scenarios:{IE:net}}),false,synthetic);
  expect(overview).not.toContain('cit-gate-');expect(overview).toContain('cit-power-IE');expect(overview).toContain('З бюджетом');
  const page=model.renderCitizenship(catalog,state({view:'country',country:'IE',ranking:'budget',scenarios:{IE:net}}),false,synthetic);
  expect(page).toContain('З бюджетом');expect(page).toContain('Покриття кошика');
 });
});

describe('CIT-53 derived tax return',()=>{
 const roi=runInNewContext(sources+';({taxRoiScore,taxReturnValue,exactQualityScore})') as {
  taxRoiScore:(raw:unknown)=>number|null;
  taxReturnValue:(code:string,advice:unknown,estimate:unknown)=>{score:number;raw:number;service:number;taxRate:number;parts:Record<string,number>}|null;
  exactQualityScore:(advice:unknown,code:string)=>number|null;
 };
 // Entirely synthetic scores and burden.
 const ids=['health','family','education','safety','career'];
 const scenario={annualIncomeEur:50000,periodStart:'2090-01-01',periodEnd:'2090-12-31',observedAt:'2091-01-01',source:'Synthetic'};
 const roiAdvice=(scores:Record<string,number>,taxScenario:unknown=scenario)=>({version:2,updatedAt:'2090-01-01',profile:[],notes:{},criteria:ids.map(id=>({id,title:id,short:id,basis:'Synthetic',weight:.2,uses:[]})),scores:{XX:Object.fromEntries(Object.entries(scores).map(([id,score])=>[id,{score,why:'Synthetic'}]))},...(taxScenario?{taxScenario}:{})});
 it('maps the raw base through fixed anchors, clamped to 1–10',()=>{
  for(const [raw,score] of [[2,1],[3,3],[4,5],[5,7],[6,9],[7,10]])expect(roi.taxRoiScore(raw)).toBe(score);
  expect(roi.taxRoiScore(2.5)).toBeCloseTo(2,10);expect(roi.taxRoiScore(6.5)).toBeCloseTo(9.5,10);expect(roi.taxRoiScore(4.25)).toBeCloseTo(5.5,10);
  for(const raw of [1.99,0,-3])expect(roi.taxRoiScore(raw)).toBe(1);
  for(const raw of [7.01,10,1e9])expect(roi.taxRoiScore(raw)).toBe(10);
  for(const raw of [Number.NaN,Infinity,-Infinity,undefined,null,'5'])expect(roi.taxRoiScore(raw)).toBeNull();
 });
 it('weights health, family, education and safety and discounts the effective burden exactly',()=>{
  const advice=roiAdvice({health:8,family:7,education:6,safety:9,career:2});
  const value=roi.taxReturnValue('XX',advice,{rate:30,total:15000})!;
  expect(value.service).toBeCloseTo(8*.35+7*.3+6*.2+9*.15,10);
  expect(value.raw).toBeCloseTo(7.45*.7,10);expect(value.score).toBeCloseTo(7+(5.215-5)*2,10);
  expect(value.taxRate).toBe(30);expect(value.parts).toEqual({health:8,family:7,education:6,safety:9});
  expect(roi.taxReturnValue('XX',advice,{rate:0})!.raw).toBeCloseTo(7.45,10);
  expect(roi.taxReturnValue('XX',advice,{rate:100})).toMatchObject({score:1,raw:0,taxRate:100});
  const extreme=roi.taxReturnValue('XX',advice,{rate:369.516})!;
  expect(extreme.score).toBe(1);expect(extreme.taxRate).toBe(369.516);expect(extreme.raw).toBeLessThan(0);
 });
 it('returns null for any missing or invalid input instead of zero',()=>{
  const full={health:8,family:7,education:6,safety:9,career:2};
  expect(roi.taxReturnValue('XX',roiAdvice(full,null),{rate:30})).toBeNull();
  const missingCriterion=roiAdvice(full);missingCriterion.criteria=missingCriterion.criteria.filter(k=>k.id!=='education');
  expect(roi.taxReturnValue('XX',missingCriterion,{rate:30})).toBeNull();
  for(const id of ['health','family','education','safety']){
   const rest=Object.fromEntries(Object.entries(full).filter(([key])=>key!==id));expect(roi.taxReturnValue('XX',roiAdvice(rest),{rate:30})).toBeNull();
   for(const bad of [0,11,Number.NaN])expect(roi.taxReturnValue('XX',roiAdvice({...full,[id]:bad}),{rate:30})).toBeNull();
  }
  for(const estimate of [null,undefined,{},{rate:Number.NaN},{rate:Infinity},{rate:-1},{rate:'30'}])expect(roi.taxReturnValue('XX',roiAdvice(full),estimate)).toBeNull();
  expect(roi.taxReturnValue('YY',roiAdvice(full),{rate:30})).toBeNull();expect(roi.taxReturnValue('XX',null,{rate:30})).toBeNull();
 });
 it('never changes the weighted quality score',()=>{
  const advice=roiAdvice({health:8,family:7,education:6,safety:9,career:2}),before=roi.exactQualityScore(advice,'XX');
  roi.taxReturnValue('XX',advice,{rate:30});
  expect(roi.exactQualityScore(advice,'XX')).toBe(before);expect(before).toBeCloseTo((8+7+6+9+2)/5,10);
  expect(roi.exactQualityScore(roiAdvice({health:8,family:7,education:6,safety:9,career:2},null),'XX')).toBe(before);
 });
});
