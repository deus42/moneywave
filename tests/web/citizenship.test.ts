import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,it,expect} from 'vitest';
import {citizenshipCatalog} from '@/server/workspace/citizenship/catalog';
import type {CitizenshipCatalog,CountryResearch} from '@/server/workspace/citizenship/model';
import type {CitizenshipAdvice} from '../../scripts/citizenship-advice';
type State={view:string;country:string;compare:string[];region:string;cand:boolean;dual:boolean;free:boolean;sort:string;dir:number;diff:boolean;picked:string[];open:string[];more:boolean;search:string};
const catalog=JSON.parse(JSON.stringify(citizenshipCatalog)) as CitizenshipCatalog;
const nav=runInNewContext(readFileSync('src/web/navigation.js','utf8').replaceAll('export function ','function ')+';({normalizeCitizenshipState,navigationUrl,readNavigationUrl})',{URLSearchParams});
const uiSource=['citizenship-tax.js','citizenship-model.js','citizenship-model-ui.js','citizenship.js'].map(file=>readFileSync('src/web/'+file,'utf8').replace(/^import .*;$/gmu,'').replaceAll('export function ','function ').replaceAll('export const ','const ')).join('\n');
const ui=runInNewContext(uiSource+';({filterCitizenshipCountries,sortCitizenshipCountries,citizenshipSortKey,overallScore,renderCitizenship,shortBasis})') as {
 shortBasis:(basis:string)=>string;
 filterCitizenshipCountries:(c:CountryResearch[],s:State,candidates?:Set<string>)=>CountryResearch[];
 sortCitizenshipCountries:(c:CountryResearch[],s:State,advice?:CitizenshipAdvice|null)=>CountryResearch[];
 citizenshipSortKey:(s:State,advice:CitizenshipAdvice|null)=>string;
 overallScore:(advice:CitizenshipAdvice|null,code:string)=>number|null;
 renderCitizenship:(c:CitizenshipCatalog|null,s:State,error?:boolean,advice?:CitizenshipAdvice|null)=>string;
};
const state=(value:Partial<State>={}):State=>nav.normalizeCitizenshipState(value);
const options={defaults:{page:'overview',period:'last12',query:''},pages:{overview:'',citizenship:''},validPeriod:()=>{throw Error('FINANCE_DEPENDENCY');}};
// Synthetic ratings: deterministic scores, not the owner's assessments.
const codes=catalog.countries.map(c=>c.code);
const advice:CitizenshipAdvice={version:2,updatedAt:'2026-10-12',profile:[{text:'Synthetic profile fact',source:'synthetic note'}],
 criteria:[{id:'alpha',title:'Synthetic alpha',short:'Alpha',basis:'Synthetic basis',weight:0.75,uses:[0]},{id:'beta',title:'Synthetic beta',short:'Beta',basis:'Synthetic basis',weight:0.25,uses:[]}],
 scores:Object.fromEntries(codes.map((code,i)=>[code,{alpha:{score:1+(i*7)%10,why:`Synthetic alpha ${code} <b>`},beta:{score:1+(i*3)%10,why:'Synthetic beta'}}])),notes:{IE:'Synthetic note <img src=x>'}};
const rows=(html:string)=>[...html.matchAll(/data-cit-row="([A-Z]{2})"/gu)].map(m=>m[1]);

describe('CIT-16–19 restorable state',()=>{
 it('round-trips table, country page and comparison enums without in-memory values',()=>{
  for(const c of catalog.countries){
   const s=state({view:'country',country:c.code,sort:'r-alpha',dir:-1,cand:true,dual:true,free:true,region:'south'});
   const url=nav.navigationUrl({page:'citizenship',period:'2090',panel:{type:'row',id:'private'},citizenship:s});
   expect(url).not.toMatch(/period|private|transaction/u);expect(nav.readNavigationUrl(url,options).citizenship).toEqual(s);
  }
  const s=state({view:'compare',compare:['US','CY'],diff:true,sort:'total',search:'SYNTHETIC private',picked:['IE','NL'],open:['years'],more:true});
  const url=nav.navigationUrl({page:'citizenship',citizenship:s});
  expect(url).not.toMatch(/SYNTHETIC|picked|open|more/u);
  expect(nav.readNavigationUrl(url,options).citizenship).toMatchObject({view:'compare',compare:['US','CY'],diff:true,sort:'total',search:'',picked:[],open:[],more:false});
 });
 it('opens legacy country links as pages and rejects malformed values',()=>{
  expect(nav.readNavigationUrl('/citizenship?view=country&country=FI&tab=tax&compare=IE,NL,GB,HR&dual=allowed',options).citizenship).toMatchObject({view:'country',country:'FI',dual:true});
  expect(nav.readNavigationUrl('/citizenship?view=overview&country=IE&tab=legal&compare=IE,NL,GB,HR',options).citizenship).toMatchObject({view:'overview',country:''});
  expect(state({view:'country'})).toMatchObject({view:'overview',country:''});
  expect(state({country:'<script>',view:'bad',sort:'salary',compare:['IE','IE','NO']})).toMatchObject({country:'',view:'overview',sort:'',compare:['IE','NL','GB','HR']});
  expect(state({sort:'r-Bad Id'}).sort).toBe('');expect(state({sort:'r-alpha'}).sort).toBe('r-alpha');
  for(const sort of ['self','etf','crypto'])expect(state({sort,dir:-1})).toMatchObject({sort:'',dir:1});
  expect(nav.normalizeCitizenshipState(null)).toEqual(state());
 });
});
describe('CIT-16/19 one table',()=>{
 it('filters by search, region, candidates, dual nationality and employer-free routes',()=>{
  const candidates=new Set(catalog.conclusions.flatMap(c=>c.countries));
  expect(ui.filterCitizenshipCountries(catalog.countries,state())).toHaveLength(29);
  expect(ui.filterCitizenshipCountries(catalog.countries,state({search:'ірланд'})).map(c=>c.code)).toEqual(['IE']);
  expect(ui.filterCitizenshipCountries(catalog.countries,state({cand:true}),candidates).map(c=>c.code).sort()).toEqual([...candidates].sort());
  const dual=ui.filterCitizenshipCountries(catalog.countries,state({dual:true}));expect(dual.every(c=>c.dual.policy==='allowed')).toBe(true);
  const employerFree=ui.filterCitizenshipCountries(catalog.countries,state({free:true})).map(c=>c.code);
  expect(employerFree).toContain('NL');for(const code of ['IE','DK','PL','LT'])expect(employerFree).not.toContain(code);
 });
 it('computes the weighted overall rating and sorts by it by default without pinning',()=>{
  for(const code of codes){const r=advice.scores[code];expect(ui.overallScore(advice,code)).toBeCloseTo(Math.round((0.75*r.alpha.score+0.25*r.beta.score)*10)/10,5);}
  expect(ui.citizenshipSortKey(state(),advice)).toBe('total');expect(ui.citizenshipSortKey(state(),null)).toBe('years');
  const totals=ui.sortCitizenshipCountries(catalog.countries,state(),advice).map(c=>ui.overallScore(advice,c.code)!);
  expect(totals).toEqual([...totals].sort((a,b)=>b-a));
  const reversed=ui.sortCitizenshipCountries(catalog.countries,state({sort:'total',dir:-1}),advice).map(c=>ui.overallScore(advice,c.code)!);
  expect(reversed).toEqual([...totals].sort((a,b)=>a-b));
  const alpha=ui.sortCitizenshipCountries(catalog.countries,state({sort:'r-alpha'}),advice).map(c=>advice.scores[c.code].alpha.score);
  expect(alpha).toEqual([...alpha].sort((a,b)=>b-a));
 });
 it('sorts English by level, then by EF score, and pushes unknown tax values last',()=>{
  const rank:Record<string,number>={'Рідна':0,'Офіційна':1,'Дуже висока':2,'Висока':3,'Лише в роботі':4};
  const en=ui.sortCitizenshipCountries(catalog.countries,state({sort:'en'}),null);
  const ef=(c:CountryResearch)=>Number(/EF 2025: (\d+)/u.exec(c.life.english.text)?.[1]??0);
  for(let i=1;i<en.length;i++){
   const [a,b]=[en[i-1],en[i]];const ra=rank[a.summary.english.value!],rb=rank[b.summary.english.value!];
   expect(ra<=rb).toBe(true);if(ra===rb)expect(ef(a)>=ef(b)).toBe(true);
  }
  expect(ui.sortCitizenshipCountries(catalog.countries,state({sort:'en',dir:-1}),null)[0].summary.english.value).toBe('Лише в роботі');
  const pit=ui.sortCitizenshipCountries(catalog.countries,state({sort:'pit'}),null),known=pit.filter(c=>c.summary.incomeTax.value!==null);
  expect(pit.slice(0,known.length).map(c=>c.code)).toEqual(known.map(c=>c.code));
 });
 it('renders ratings, highlights the best per criterion, keeps the baseline and drops the shared blocks',()=>{
  const html=ui.renderCitizenship(catalog,state(),false,advice);
  expect(rows(html)).toHaveLength(29);expect(html).toContain('class="cit-ref"');expect(html).toContain('для порівняння');
  expect(html).not.toMatch(/Спільне для всіх країн|Каталог 2026|cit-rec|data-cit-scenario|cit-detail/u);
  expect((html.match(/data-cit-sort="r-/gu)??[]).length).toBe(2);expect(html).toContain('data-cit-sort="total"');
  const first=rows(html)[0];expect(first).toBe(ui.sortCitizenshipCountries(catalog.countries,state(),advice)[0].code);
  expect(html).toContain('cit-top');expect(html).toContain('&lt;b&gt;');expect(html).not.toContain('<b>');
  const plain=ui.renderCitizenship(catalog,state());expect(plain).not.toContain('data-cit-sort="total"');expect(rows(plain)).toHaveLength(29);
  expect(ui.renderCitizenship(catalog,state({search:'<script>alert(1)</script>'}))).not.toContain('<script>');
  expect(ui.renderCitizenship(catalog,state({region:'baltic',search:'ірланд'}))).toContain('data-cit-reset');
  expect(ui.renderCitizenship(null,state(),true)).toContain('data-cit-retry');expect(ui.renderCitizenship(null,state())).toContain('aria-busy="true"');
 });
 it('has no tab strips: one toolbar on the overview, comparison and settings as pages with one way back',()=>{
  for(const s of [state(),state({view:'compare',compare:['IE','NL']}),state({view:'model'}),state({view:'country',country:'IE'})]){
   const html=ui.renderCitizenship(catalog,s,false,advice);
   expect(html).not.toMatch(/role="tab|cit-tabs|data-cit-view/u);
   if(s.view!=='overview')expect(html).toContain('data-cit-back');
  }
  const html=ui.renderCitizenship(catalog,state(),false,advice);
  expect(html).toContain('data-cit-filters');expect(html).toContain('data-cit-go-model');expect(html).not.toContain('id="cit-filters"');
  expect(html).toMatch(/data-cit-go-compare >Порівняти</u);
  expect(ui.renderCitizenship(catalog,state({picked:['IE']}),false,advice)).toMatch(/data-cit-go-compare disabled>Порівняти · 1</u);
  expect(ui.renderCitizenship(catalog,state({view:'compare',compare:['IE','NL']}),false,advice)).toContain('id="cit-compare-title"');
 });
});
describe('CIT-17 country page',()=>{
 it('renders a personal page for every country and a generic page without advice',()=>{
  for(const c of catalog.countries){
   const mine=ui.renderCitizenship(catalog,state({view:'country',country:c.code}),false,advice);
   expect(mine).toContain('id="cit-page-title"');expect(mine).toContain('data-cit-back');
   for(const heading of ['Твій шлях','Твої податки','Міста','Життя','Перший крок'])expect(mine).toContain(heading);
   expect(mine).toContain('Загалом для тебе');expect(mine).not.toMatch(/<iframe|<img|<script|\bonclick=/u);
   for(const city of c.life.cities)if(city.rent)expect(mine).toContain(city.rent.value);
   const plain=ui.renderCitizenship(catalog,state({view:'country',country:c.code}));
   expect(plain).not.toContain('Твій шлях');expect(plain).toContain('Шлях');expect(plain).toContain(c.fit.replace(/'/gu,'&#39;').replace(/"/gu,'&quot;'));
  }
  expect(ui.renderCitizenship(catalog,state({view:'country',country:'IE'}),false,advice)).toContain('Synthetic note &lt;img src=x&gt;');
  expect(ui.renderCitizenship(catalog,state({view:'country',country:'FI'}))).toContain('Ухвалено на майбутнє — Фінляндія');
  expect(ui.renderCitizenship(catalog,state({view:'country',country:'IE'}))).not.toContain('Ухвалено на майбутнє — Фінляндія');
 });
});
describe('CIT-13/16 comparison',()=>{
 it('shows ratings and self-employment, merges identical rows and expands prose',()=>{
  const all=ui.renderCitizenship(catalog,state({view:'compare',compare:['DE','AT']}),false,advice);
  expect(all).toContain('Synthetic alpha');expect(all).toContain('Самозайнятість');expect(all).toContain('data-cit-open="DE"');
  expect((all.match(/<td colspan="2">/gu)??[]).length).toBeGreaterThan(0);
  expect((ui.renderCitizenship(catalog,state({view:'compare',compare:['DE','AT'],diff:true}),false,advice).match(/<td colspan="2">/gu)??[]).length).toBe(0);
  const open=ui.renderCitizenship(catalog,state({view:'compare',compare:['IE','NL','GB','US'],open:['etf']}));
  expect(open).toContain('cit-prose');expect(open).toContain('PFIC');expect(open).toContain('target="_blank" rel="noopener noreferrer"');
  expect(ui.renderCitizenship(catalog,state({view:'compare',compare:['IE','NL']}))).not.toContain('cit-clamp');
  expect(ui.renderCitizenship(catalog,state({view:'compare',compare:['IE','NL'],more:true}))).toContain('cit-clamp');
 });
});

describe('CIT-20–23 review regressions',()=>{
 const row=(html:string,id:string)=>(html.match(/<tr\b[^>]*>[\s\S]*?<\/tr>/gu)??[]).find(r=>r.includes(`data-cit-xrow="${id}"`))??'';
 it('retains both residence clocks when the headline is five years, including differences-only',()=>{
  for(const diff of [false,true]){
   const html=row(ui.renderCitizenship(catalog,state({view:'compare',compare:['IE','NL'],diff,open:['years']})),'years');
   expect(html).not.toContain('colspan="2"');expect((html.match(/<td>/gu)??[])).toHaveLength(2);
   for(const code of ['IE','NL'])expect(html).toContain(catalog.countries.find(c=>c.code===code)!.naturalisation.clock.text);
  }
 });
 it('merges only complete matching facts, preserving differences in status, sources and summary conditions',()=>{
  const copy=structuredClone(catalog),ie=copy.countries.find(c=>c.code==='IE')!,nl=copy.countries.find(c=>c.code==='NL')!;
  nl.naturalisation.clock=structuredClone(ie.naturalisation.clock);
  const render=()=>ui.renderCitizenship(copy,state({view:'compare',compare:['IE','NL'],diff:true,open:['years','etf']}));
  expect(row(render(),'years')).toBe('');
  nl.naturalisation.clock.status='uncertain';expect(row(render(),'years')).not.toBe('');
  nl.naturalisation.clock.status=ie.naturalisation.clock.status;
  nl.naturalisation.clock.sources=[copy.sources.find(s=>!ie.naturalisation.clock.sources.includes(s.id))!.id];expect(row(render(),'years')).not.toBe('');
  nl.tax.funds=structuredClone(ie.tax.funds);nl.summary.funds=structuredClone(ie.summary.funds);
  expect(row(render(),'etf')).toBe('');
  nl.summary.funds.status='future';expect(row(render(),'etf')).not.toBe('');
  nl.summary.funds=structuredClone(ie.summary.funds);nl.summary.funds.detail='Synthetic additional condition';expect(row(render(),'etf')).toContain('Synthetic additional condition');
 });
 it('shows tax bases and contributions and has no non-comparable tax sort buttons',()=>{
  const html=ui.renderCitizenship(catalog,state(),false,advice);
  for(const key of ['self','etf','crypto'])expect(html).not.toContain(`data-cit-sort="${key}"`);
  expect(html).toContain('data-cit-sort="pit"');
  for(const c of catalog.countries){expect(html).toContain(c.summary.selfEmployment.taxBasis);expect(html).toContain(c.summary.selfEmployment.contributions);}
  expect(html).toContain('Внески / збори: ЄСВ: мін. 22% мінзарплати');expect(html).toContain('База: 20% обороту до €60k*');
  expect(html).toContain('прогр. / 2.2%');expect(html).toContain('соц. 25.6% + CFP 0.2% обороту');
 });
 it('keeps every matrix tax cell on one line and the full components on the page and in comparison',()=>{
  const html=ui.renderCitizenship(catalog,state(),false,advice);
  expect(html).not.toContain('cit-tax-parts');expect((html.match(/class="cit-line"/gu)??[]).length).toBe((catalog.countries.length+1)*3);
  const lines=[...html.matchAll(/<span class="cit-line"><span class="cit-lv">(.*?)<\/span><\/span><\/span>/gu)].map(m=>m[1]);
  expect(lines).toHaveLength(catalog.countries.length*3+2);
  for(const line of lines){expect(line).not.toMatch(/cit-n|cit-cond|cit-yr|в ISA|після|щороку|оборот/u);}
  expect(html).toContain('ISA');expect(html).toContain('після 6 міс.');
  expect(ui.renderCitizenship(catalog,state({view:'country',country:'PT'}),false,advice)).toContain('cit-tax-parts');
  expect(ui.renderCitizenship(catalog,state({view:'compare',compare:['PT','IT']}),false,advice)).toContain('cit-tax-parts');
  const cases:Record<string,string>={'прибуток':'','прибуток після пільг':'','прибуток; штат окремо':'','66% обороту / весь оборот*':'66% обороту','67% обороту мінус внески':'67% обороту','оборот − витрати* − внески':'оборот − витрати','55% обороту − пільга':'55% обороту','фіксоване місячне пасмо':'фікс. платіж','фіксована база класу':'фікс. база','дохід / чисті активи':'дохід','20% обороту до €60k*':'20% обороту до €60k'};
  for(const [basis,short] of Object.entries(cases))expect(ui.shortBasis(basis)).toBe(short);
 });
 it('shows entry separately from scores and keeps explanation/evidence controls keyboard accessible',()=>{
  const assessed={...advice,entry:Object.fromEntries(codes.map(code=>[code,{status:'conditions' as const,why:'Synthetic route condition'}]))};
  const html=ui.renderCitizenship(catalog,state(),false,assessed);
  expect(html).toContain('За умовами');expect(html).toContain('popovertarget="cit-rating-method"');
  expect(html).toContain('Synthetic basis');expect(html).toContain('popovertarget="cit-ref-self"');
  const plain=ui.renderCitizenship(catalog,state(),false,advice);expect(plain).toContain('Уточнити вхід');
  const country=ui.renderCitizenship(catalog,state({view:'country',country:'US'}),false,assessed);
  expect(country).toContain('Synthetic route condition');expect(country).toContain('popovertarget="cit-country-alpha"');
  const us=catalog.countries.find(c=>c.code==='US')!;
  for(const city of us.life.cities)for(const id of city.housing.sources)expect(country).toContain(catalog.sources.find(s=>s.id===id)!.url.replaceAll('&','&amp;'));
 });
});

describe('CIT-24–27 family return',()=>{
 // Synthetic equal scores verify weighting without retaining private assessments.
 const familyAdvice:CitizenshipAdvice={...advice,criteria:[
  {id:'family',title:'Користь для сім’ї',short:'Сім’я',weight:0.3,basis:'Synthetic family assessment',uses:[]},
  {id:'passport',title:'Passport',short:'Passport',weight:0.25,basis:'Synthetic',uses:[]},
  {id:'career',title:'Career',short:'Career',weight:0.2,basis:'Synthetic',uses:[]},
  {id:'sun',title:'City',short:'City',weight:0.15,basis:'Synthetic',uses:[]},
  {id:'invest',title:'Investment',short:'Investment',weight:0.1,basis:'Synthetic',uses:[]},
 ],scores:Object.fromEntries(codes.map(code=>[code,Object.fromEntries(['family','passport','career','sun','invest'].map((id,i)=>[id,{score:2+i,why:'Synthetic reason'}]))]))};
 it('reweights totals, drops the removed sort and exposes a keyboard/touch evidence button',()=>{
  expect(ui.overallScore(familyAdvice,'IE')).toBe(3.5);
  expect(ui.citizenshipSortKey(state({sort:'r-bridge'}),familyAdvice)).toBe('total');
  const html=ui.renderCitizenship(catalog,state(),false,familyAdvice);
  expect(html).toContain('Сім’я 30%');expect(html).not.toContain('r-bridge');
  expect(html).toContain('popovertarget="cit-family-IE"');
  expect(html).toContain('aria-label="Користь для сім’ї: Ірландія · 2 із 10"');
  expect(html).toContain('не пенсія з 60');
  expect(rows(html)).toHaveLength(29);
 });
 it('shows all benefit conditions on country pages and in expanded comparison',()=>{
  for(const c of catalog.countries){
   const page=ui.renderCitizenship(catalog,state({view:'country',country:c.code}));
   const comparison=ui.renderCitizenship(catalog,state({view:'compare',compare:[c.code,c.code==='IE'?'NL':'IE'],open:['family-age','family-pension','family-health','family-education','family-protection']}));
   for(const f of Object.values(c.family)){
    expect(page).toContain(f.text.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll("'",'&#39;'));
    expect(comparison).toContain(f.text.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll("'",'&#39;'));
   }
  }
  const croatia=ui.renderCitizenship(catalog,state({view:'country',country:'HR'}));
  expect(croatia).toContain('Опатія');expect(croatia).toContain('Оренда: ?');expect(croatia).not.toContain('undefined');
 });
 it('preserves different entitlement conditions even when benefit headlines match',()=>{
  const copy=structuredClone(catalog),ie=copy.countries.find(c=>c.code==='IE')!,nl=copy.countries.find(c=>c.code==='NL')!;
  nl.family.pension.value=ie.family.pension.value;
  const html=ui.renderCitizenship(copy,state({view:'compare',compare:['IE','NL'],diff:true,open:['family-pension']}));
  const row=(html.match(/<tr\b[^>]*>[\s\S]*?<\/tr>/gu)??[]).find(r=>r.includes('data-cit-xrow="family-pension"'))!;
  expect(row).not.toContain('colspan="2"');expect((row.match(/<td>/gu)??[])).toHaveLength(2);
  expect(row).toContain(ie.family.pension.text);expect(row).toContain(nl.family.pension.text);
 });
});

describe('CIT-28–31 independent dimensions and grouped investments',()=>{
 const criteria=['passport','career','family','health','education','safety','invest','sea','city'].map((id,i)=>({id,title:`Synthetic ${id}`,short:id,basis:'Synthetic criterion basis',weight:i===0?.2:.1,uses:[]}));
 const grouped:CitizenshipAdvice={...advice,criteria,scores:Object.fromEntries(codes.map(code=>[code,Object.fromEntries(criteria.map(k=>[k.id,{score:4,why:'Synthetic reason'}]))]))};
 grouped.criteria.find(k=>k.id==='invest')!.components=[{id:'etf',title:'Synthetic ETF',basis:'Synthetic ETF basis',weight:.7},{id:'near',title:'Synthetic NEAR',basis:'Synthetic NEAR basis',weight:.3}];
 for(const code of codes)grouped.scores[code].invest={score:4.9,why:'Synthetic aggregate',components:{etf:{score:4,why:'Synthetic fund <script>'},near:{score:7,why:'Synthetic crypto'}}};
 it('counts components only through the parent and keeps nine columns with stable geometry',()=>{
  expect(ui.overallScore(grouped,'IE')).toBe(4.1);
  const html=ui.renderCitizenship(catalog,state(),false,grouped);
  expect((html.match(/data-cit-sort="r-/gu)??[]).length).toBe(9);
  expect(html).not.toContain('data-cit-sort="r-etf"');expect(html).not.toContain('data-cit-sort="r-near"');
  expect(html).toContain('<colgroup>');expect(html).toContain('class="cit-sort"');
  expect(html).not.toMatch(/\sstyle=/u); // The application's CSP forbids inline style attributes.
  const geometry=html.match(/<colgroup>.*?<\/colgroup>/u)![0];
  expect(ui.renderCitizenship(catalog,state({sort:'r-health',search:'Ireland'}),false,grouped)).toContain(geometry);
  expect(ui.citizenshipSortKey(state({sort:'r-sun'}),grouped)).toBe('total');
 });
 it('opens score evidence and component shares in overview, country and comparison',()=>{
  for(const s of [state(),state({view:'country',country:'IE'}),state({view:'compare',compare:['IE','NL'],open:['r-invest','r-sea','r-safety']})]){
   const html=ui.renderCitizenship(catalog,s,false,grouped);
   expect(html).toContain('Synthetic ETF · 70% категорії');expect(html).toContain('7% загального рейтингу');
   expect(html).toContain('Synthetic NEAR · 30% категорії');expect(html).toContain('3% загального рейтингу');
   expect(html).toContain('Synthetic fund &lt;script&gt;');expect(html).not.toContain('<script>');
   expect(html).toContain('2024–2025: PM2.5');expect(html).toContain('Міграція та інтеграція');
  }
  const html=ui.renderCitizenship(catalog,state(),false,grouped);
  for(const id of ['health','education','sea','city','safety','invest'])expect(html).toContain(`popovertarget="cit-${id}-IE"`);
  const country=ui.renderCitizenship(catalog,state({view:'country',country:'IE'}),false,grouped);
  expect((country.match(/class="cit-rating cit-t/gu)??[]).length).toBe(9);
 });
 it('keeps medical and education facts outside the family rating explanation',()=>{
  const html=ui.renderCitizenship(catalog,state(),false,grouped);
  const family=html.split('id="cit-family-IE"')[1].split('</td>')[0];
  expect(family).toContain('Після 20 страхових років');expect(family).toContain('Соціальний захист');
  expect(family).not.toContain('Освіта для дітей');expect(family).not.toContain('HSE');
 });
});

describe('CIT-40–42 personal tax, culture and climate rendering',()=>{
 const ids=['passport','tax','career','family','health','education','safety','invest','sea','city','culture'];
 const weights=[.14,.25,.105,.07,.07,.07,.07,.07,.056,.049,.05];
 const personal:CitizenshipAdvice={version:2,updatedAt:'2026-10-23',profile:[],notes:{},criteria:ids.map((id,i)=>({id,title:id==='sea'?'Клімат':id==='culture'?'Культура':id==='tax'?'Податки':id,short:id==='sea'?'Клімат':id,weight:weights[i],basis:'Synthetic basis',uses:[]})),scores:Object.fromEntries(codes.map(c=>[c,Object.fromEntries(ids.map(id=>[id,{score:5,why:'Synthetic'}]))])),taxScenario:{annualIncomeEur:50000,periodStart:'2025-01-01',periodEnd:'2025-12-31',observedAt:'2026-10-23',source:'Synthetic receipts'}};
 it('shows eleven criteria and exact decimal weights with accessible effective-rate details',()=>{
  const html=ui.renderCitizenship(catalog,state(),false,personal);
  expect((html.match(/data-cit-sort="r-/gu)??[]).length).toBe(11);
  expect(html).toContain('10,5%');expect(html).toContain('5,6%');expect(html).toContain('4,9%');
  for(const code of codes)expect(html).toContain(`id="cit-self-rate-${code}"`);
  const triggers=[...html.matchAll(/popovertarget="cit-self-rate-[A-Z]{2}" aria-label="[^"]*" title="[^"]*">(.*?)<\/button>/gu)].map(m=>m[1].replace(/<[^>]*>/gu,''));
  expect(triggers).toHaveLength(30);expect(triggers.every(v=>/^≈\d+,\d(?:–\d+,\d)?%$/u.test(v))).toBe(true);
  expect(html).toContain('≈20,7%');expect(html).toContain('Клімат');expect(html).toContain('Культура');
 });
 it('uses the same personal rates and provenance on comparison and country pages',()=>{
  for(const s of [state({view:'country',country:'IE'}),state({view:'compare',compare:['IE','NL','GB','HR'],open:['self']})]){
   const html=ui.renderCitizenship(catalog,s,false,personal);
   expect(html).toContain('≈20,7%');expect(html).toContain('Synthetic receipts');expect(html).toContain('2025');expect(html).toContain('USC:');
  }
  expect(ui.renderCitizenship(catalog,state({view:'country',country:'DE'}),false,personal)).toContain('стандартна DRV');
 });
});
