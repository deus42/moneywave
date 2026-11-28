import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,it,expect} from 'vitest';
import {formatScript} from './support/web-script';
import {citizenshipCatalog} from '@/server/workspace/citizenship/catalog';
import type {CitizenshipCatalog,CountryResearch} from '@/server/workspace/citizenship/model';
import type {CitizenshipAdvice} from '../../scripts/citizenship-advice';
type State={view:string;country:string;compare:string[];region:string;cand:boolean;dual:boolean;free:boolean;sort:string;dir:number;diff:boolean;picked:string[];open:string[];more:boolean;search:string};
const catalog=JSON.parse(JSON.stringify(citizenshipCatalog)) as CitizenshipCatalog;
const nav=runInNewContext(readFileSync('src/web/navigation.js','utf8').replaceAll('export function ','function ')+';({normalizeCitizenshipState,navigationUrl,readNavigationUrl})',{URLSearchParams});
const uiSource=formatScript+'\n'+['citizenship-tax.js','citizenship-model.js','citizenship-model-ui.js','citizenship.js'].map(file=>readFileSync('src/web/'+file,'utf8').replace(/^import .*;$/gmu,'').replaceAll('export function ','function ').replaceAll('export const ','const ')).join('\n');
const ui=runInNewContext(uiSource+';({sortCitizenshipCountries,citizenshipSortKey,overallScore,renderCitizenship,shortBasis})') as {
 shortBasis:(basis:string)=>string;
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
  expect(state({country:'<script>',view:'bad',sort:'salary',compare:['IE','IE','ZZ']})).toMatchObject({country:'',view:'overview',sort:'',compare:['IE','NL','GB','HR']});
  expect(state({sort:'r-Bad Id'}).sort).toBe('');expect(state({sort:'r-alpha'}).sort).toBe('r-alpha');
  for(const sort of ['self','etf','crypto'])expect(state({sort,dir:-1})).toMatchObject({sort:'',dir:1});
  expect(nav.normalizeCitizenshipState(null)).toEqual(state());
 });
});
describe('CIT-16/19 one table',()=>{
 it('retains legacy scores while showing all five new countries without invented ratings (CIT-50)',()=>{
  const added=['CH','NO','CA','AU','NZ'];
  const old={...advice,scores:Object.fromEntries(Object.entries(advice.scores).filter(([code])=>!added.includes(code)))};
  const html=ui.renderCitizenship(catalog,state(),false,old);
  expect(rows(html)).toHaveLength(34);
  for(const code of added){
   expect(rows(html)).toContain(code);expect(ui.overallScore(old,code)).toBeNull();
   expect(html.slice(html.indexOf(`data-cit-row="${code}"`)).split('</tr>')[0]).toContain('class="cit-rank" aria-hidden="true">—</span>');
   const url=nav.navigationUrl({page:'citizenship',citizenship:state({view:'country',country:code})});
   expect(nav.readNavigationUrl(url,options).citizenship.country).toBe(code);
   expect(ui.renderCitizenship(catalog,state({view:'country',country:code}),false,old)).toContain(catalog.countries.find(c=>c.code===code)!.naturalisation.clockNote);
  }
  const sorted=ui.sortCitizenshipCountries(catalog.countries,state(),old);
  expect(sorted.slice(-5).map(c=>c.code).sort()).toEqual(added.sort());
  for(const dir of [1,-1])expect(ui.sortCitizenshipCountries(catalog.countries,state({sort:'r-alpha',dir}),old).slice(-5).map(c=>c.code).sort()).toEqual(added.sort());
  expect(ui.overallScore(old,'IE')).toBe(ui.overallScore(advice,'IE'));
  const compare=state({view:'compare',compare:['CH','NO','CA','AU']});
  expect(nav.readNavigationUrl(nav.navigationUrl({page:'citizenship',citizenship:compare}),options).citizenship.compare).toEqual(compare.compare);
  const scenario={...old,taxScenario:{annualIncomeEur:50000,periodStart:'2090-01-01',periodEnd:'2090-12-31',observedAt:'2091-01-01',source:'Synthetic'}};
  for(const code of added){
   const country=catalog.countries.find(c=>c.code===code)!;
   const profile=ui.renderCitizenship(catalog,state({view:'country',country:code}),false,scenario);
   expect(profile).not.toContain('Немає перевіреного розрахунку');expect(profile).toContain(country.tax.self.text);
   expect(profile).toContain('14 лис');
   expect(profile).not.toContain('class="cit-ratings"');
  }
 });
 it('always lists every country: filters and requirements in an old link hide nothing and fail no gate (CIT-49)',()=>{
  const link={search:'ірланд',region:'baltic',cand:true,dual:true,free:true,gateStatus:'fail',minCity:10,maxYears:1};
  const old=ui.renderCitizenship(catalog,state(link),false,advice);
  expect(rows(old)).toEqual(rows(ui.renderCitizenship(catalog,state(),false,advice)));expect(rows(old)).toHaveLength(34);
  expect(old).not.toMatch(/cit-gated|popovertarget="cit-gate-/u);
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
 it('migrates the former English sort and pushes unknown tax values last',()=>{
  expect(state({sort:'en'}).sort).toBe('r-english');
  expect(ui.citizenshipSortKey(state({sort:'en'}),null)).toBe('years');
  const pit=ui.sortCitizenshipCountries(catalog.countries,state({sort:'pit'}),null),known=pit.filter(c=>c.summary.incomeTax.value!==null);
  expect(pit.slice(0,known.length).map(c=>c.code)).toEqual(known.map(c=>c.code));
 });
 it('renders ratings, highlights the best per criterion, keeps the baseline and drops the shared blocks',()=>{
  const html=ui.renderCitizenship(catalog,state(),false,advice);
  expect(rows(html)).toHaveLength(34);expect(html).toContain('class="cit-ref"');expect(html).toContain('для порівняння');
  expect(html).not.toMatch(/Спільне для всіх країн|Каталог 2026|cit-rec|data-cit-scenario|cit-detail/u);
  expect((html.match(/data-cit-sort="r-/gu)??[]).length).toBe(2);expect(html).toContain('data-cit-sort="total"');
  const first=rows(html)[0];expect(first).toBe(ui.sortCitizenshipCountries(catalog.countries,state(),advice)[0].code);
  expect(html).toContain('cit-top');expect(html).toContain('&lt;b&gt;');expect(html).not.toContain('<b>');
  const plain=ui.renderCitizenship(catalog,state());expect(plain).not.toContain('data-cit-sort="total"');expect(rows(plain)).toHaveLength(34);
  expect(ui.renderCitizenship(null,state(),true)).toContain('data-cit-retry');expect(ui.renderCitizenship(null,state())).toContain('aria-busy="true"');
 });
 it('has no tab strips or overview toolbar, and keeps legacy pages with one way back',()=>{
  for(const s of [state(),state({view:'compare',compare:['IE','NL']}),state({view:'model'}),state({view:'country',country:'IE'})]){
   const html=ui.renderCitizenship(catalog,s,false,advice);
   expect(html).not.toMatch(/role="tab|cit-tabs|data-cit-view/u);
   if(s.view!=='overview')expect(html).toContain('data-cit-back');
  }
  const html=ui.renderCitizenship(catalog,state(),false,advice);
  // CIT-52: the overview begins with the table; methodology stays in its existing disclosure.
  expect(html).not.toMatch(/data-cit-go-model|class="cit-bar"|Налаштування рейтингу/u);
  expect(html).toContain('id="cit-rating-method"');
  for(const gone of ['data-cit-filters','id="cit-filters"','data-cit-search','data-cit-filter=','data-cit-go-compare','data-cit-pick','cit-pick'])expect(html).not.toContain(gone);
  expect(html).toContain('<span class="cit-rank" aria-hidden="true">1</span>');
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
  expect(rows(html)).toHaveLength(34);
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
  expect(triggers).toHaveLength(35);expect(triggers.every(v=>/^≈\d+,\d(?:–\d+,\d)?%$/u.test(v))).toBe(true);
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

describe('CIT-45–47 English, mobility and balanced weights',()=>{
 const allocation={passport:.10,tax:.25,career:.08,family:.12,health:.10,education:.08,safety:.04,invest:.05,sea:.04,city:.02,culture:.02,english:.05,mobility:.05};
 const criteria=Object.entries(allocation).map(([id,weight])=>({id,title:id==='english'?'Англійська в побуті':id==='mobility'?'Мобільність':id,short:id==='english'?'Англійська':id==='mobility'?'Мобільність':id,basis:'Synthetic fixed scope',weight,uses:[]}));
 const balanced:CitizenshipAdvice={version:2,updatedAt:'2026-10-24',profile:[],notes:{},criteria,scores:Object.fromEntries(codes.map(code=>[code,Object.fromEntries(criteria.map(k=>[k.id,{score:5,why:'Synthetic evidence'}]))]))};
 it('CIT-51 renders every new criterion, total, numeric rank and effective tax in one populated table',()=>{
  const complete={...balanced,taxScenario:{annualIncomeEur:50000,periodStart:'2090-01-01',periodEnd:'2090-12-31',observedAt:'2091-01-01',source:'Synthetic'}};
  const html=ui.renderCitizenship(catalog,state(),false,complete);
  for(const code of ['CH','NO','CA','AU','NZ']){
   const row=html.slice(html.indexOf(`data-cit-row="${code}"`)).split('</tr>')[0];
   expect((row.match(/class="cit-score /gu)??[])).toHaveLength(13);
   expect(row).toMatch(/class="cit-total-n">[0-9]/u);
   expect(row).toMatch(/class="cit-rank" aria-hidden="true">[0-9]/u);
   expect(row).toContain(`popovertarget="cit-self-rate-${code}"`);expect(row).toMatch(/≈[0-9]+,[0-9]+%/u);
   for(const id of ['passport','career']){const pop=row.split(`id="cit-${id}-${code}"`)[1].split('</td>')[0];expect(pop).toContain('href="https://');}
   const profile=ui.renderCitizenship(catalog,state({view:'country',country:code}),false,complete);
   expect(profile).toContain('class="cit-ratings"');expect(profile).toContain('Правила розрахунку · перевірено 14 лис 2026');
  }
 });
 it('formats component means on country cards without long floating point tails',()=>{
  const a=structuredClone(balanced),value=3*.7+5*.3;a.scores.NO.invest.score=value;
  const html=ui.renderCitizenship(catalog,state({view:'country',country:'NO'}),false,a);
  expect(html).not.toContain(String(value));expect(html).toContain('<span class="cit-rating-s">3.6<span');
 });
 it('shows English once inside the rating, with sources and a preserved legacy sort',()=>{
  const a=structuredClone(balanced);a.scores.IE.english.score=10;a.scores.HR.english.score=8;
  const html=ui.renderCitizenship(catalog,state({sort:'en'}),false,a);
  expect((html.match(/data-cit-sort="r-/gu)??[])).toHaveLength(13);
  expect(html).toContain('data-cit-active-sort="r-english"');expect(rows(html)[0]).toBe('IE');
  expect(html).not.toContain('cit-col-en"');expect(html).not.toContain('data-cit-sort="en"');
  const header=html.split('<thead>')[1].split('</thead>')[0];
  expect((header.match(/<span>Англійська<\/span>/gu)??[])).toHaveLength(1);expect(header).not.toContain('Життя');
  expect(html).toContain('popovertarget="cit-english-IE"');expect(html).toContain('Англомовне повсякдення');
  expect(ui.sortCitizenshipCountries(catalog.countries,state({sort:'r-english',dir:-1}),a).at(-1)?.code).toBe('IE');
 });
 it('keeps weights fixed with bounded influence and no family double count',()=>{
  expect(criteria.reduce((sum,k)=>sum+k.weight,0)).toBeCloseTo(1);
  expect(criteria.filter(k=>['family','health','education'].includes(k.id)).reduce((sum,k)=>sum+k.weight,0)).toBeCloseTo(.3);
  expect(ui.overallScore(balanced,'IE')).toBe(5);
  const a=structuredClone(balanced);a.scores.IE.tax.score=10;
  expect(ui.overallScore(a,'IE')).toBe(6.3); // 5 + 5 × .25, rounded only for display.
  a.scores.IE.tax.score=5;
  for(const id of ['family','health','education'])a.scores.IE[id].score=10;
  expect(ui.overallScore(a,'IE')).toBe(6.5);
  a.scores.IE.english.score=10;a.scores.IE.mobility.score=10;
  expect(ui.overallScore(a,'IE')).toBe(7);
  expect(ui.sortCitizenshipCountries(catalog.countries.filter(c=>['IE','HR'].includes(c.code)),state(),a)[0].code).toBe('IE');
 });
 it('preserves numeric mobility sorting and evidence in overview, compare and country',()=>{
  const a=structuredClone(balanced);a.scores.IE.mobility.score=3.1;a.scores.GB.mobility.score=6.5;a.scores.HR.mobility.score=7.1;a.scores.DK.mobility.score=7.3;
  expect(ui.sortCitizenshipCountries(catalog.countries.filter(c=>['IE','GB','HR','DK'].includes(c.code)),state({sort:'r-mobility'}),a).map(c=>c.code)).toEqual(['DK','HR','GB','IE']);
  for(const s of [state(),state({view:'country',country:'GB'}),state({view:'compare',compare:['IE','GB'],open:['r-english','r-mobility']})]){
   const html=ui.renderCitizenship(catalog,s,false,a);expect(html).toContain('Мобільність');expect(html).toContain('Eurostar');expect(html).toContain('LeShuttle');expect(html).toContain('Англійська в побуті');
  }
  expect(ui.renderCitizenship(catalog,state(),false,a)).not.toContain('7.1000000000000005');
 });
});
describe('CIT-49 equal score blocks',()=>{
 it('gives every block one size in equal rating columns',()=>{
  const css=readFileSync('src/web/citizenship.css','utf8');
  expect(css).toContain('.cit-m td.cit-rc>.cit-score-trigger>.cit-score{width:56px;max-width:none;min-width:0;margin:0 auto}');
  // Last in the file, so it overrides each column's heading-sized width.
  expect(css.trimEnd().endsWith('.cit-m :is([class*=cit-col-r-],.cit-col-power){width:72px}')).toBe(true);
  // The one heading wider than that column wraps instead of crossing into its neighbour.
  expect(readFileSync('src/web/citizenship.js','utf8')).toContain("replace('Мобільність','Мобіль&shy;ність')");
 });
});
describe('CIT-53 tax return column, card and comparison row',()=>{
 const roiUi=runInNewContext(uiSource+';({taxReturnValue,selfTaxEstimate,formatRatingScore,fitCitizenshipTables})') as {
  taxReturnValue:(code:string,advice:unknown,estimate:unknown)=>{score:number;service:number;taxRate:number}|null;
  selfTaxEstimate:(code:string,scenario:unknown)=>{rate:number}|null;
  formatRatingScore:(value:number)=>string;
  fitCitizenshipTables:(root:{querySelectorAll:(selector:string)=>unknown[]})=>void;
 };
 const ids=['health','family','education','safety','alpha'];
 const scenario={annualIncomeEur:50000,periodStart:'2090-01-01',periodEnd:'2090-12-31',observedAt:'2091-01-01',source:'Synthetic receipts'};
 const base:CitizenshipAdvice={version:2,updatedAt:'2090-01-01',profile:[],notes:{},criteria:ids.map(id=>({id,title:`Synthetic ${id}`,short:id,basis:'Synthetic basis',weight:.2,uses:[]})),
  scores:Object.fromEntries(codes.map((code,i)=>[code,Object.fromEntries(ids.map((id,j)=>[id,{score:1+(i*(j+3))%10,why:'Synthetic'}]))]))};
 const withRoi:CitizenshipAdvice={...base,taxScenario:scenario};
 const roiScore=(a:CitizenshipAdvice,code:string)=>roiUi.taxReturnValue(code,a,roiUi.selfTaxEstimate(code,a.taxScenario))?.score??null;
 const missing=():CitizenshipAdvice=>{const a=structuredClone(withRoi);delete (a.scores.IE as Record<string,unknown>).safety;return a;};
 const tr=(html:string,code:string)=>html.slice(html.indexOf(`data-cit-row="${code}"`)).split('</tr>')[0];
 const text=(value:string)=>value.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll("'",'&#39;').replaceAll('<','&lt;').replaceAll('>','&gt;');
 it('appears only with the tax scenario and all four public-service criteria',()=>{
  expect(ui.renderCitizenship(catalog,state(),false,withRoi)).toContain('data-cit-sort="taxRoi"');
  expect(ui.renderCitizenship(catalog,state(),false,base)).not.toMatch(/taxRoi|cit-roi/u);
  const partial={...withRoi,criteria:withRoi.criteria.filter(k=>k.id!=='education')};
  expect(ui.renderCitizenship(catalog,state(),false,partial)).not.toMatch(/taxRoi|cit-roi/u);
  expect(ui.renderCitizenship(catalog,state({view:'country',country:'NL'}),false,partial)).not.toContain('cit-tax-roi');
  expect(ui.renderCitizenship(catalog,state({view:'compare',compare:['IE','NL']}),false,partial)).not.toContain('data-cit-xrow="tax-roi"');
  expect(ui.citizenshipSortKey(state({sort:'taxRoi'}),base)).toBe('total');expect(ui.citizenshipSortKey(state({sort:'taxRoi'}),null)).toBe('years');
  expect(ui.citizenshipSortKey(state({sort:'taxRoi'}),withRoi)).toBe('taxRoi');
 });
 it('adds one sortable column after ФОП without touching rating blocks or geometry of the rest',()=>{
  const html=ui.renderCitizenship(catalog,state(),false,withRoi);
  expect(html).toContain('<col class="cit-col-self"><col class="cit-col-taxRoi"><col class="cit-col-etf">');
  expect((html.match(/data-cit-sort="r-/gu)??[])).toHaveLength(5);expect((html.match(/data-cit-sort="taxRoi"/gu)??[])).toHaveLength(1);
  expect(html).toMatch(/<th colspan="5" scope="colgroup" class="cit-gs">Податки/u);
  for(const code of codes){
   const row=tr(html,code),score=roiScore(withRoi,code);
   expect((row.match(/class="cit-score /gu)??[])).toHaveLength(5);
   expect(score).not.toBeNull();
   expect(row).toContain(`popovertarget="cit-tax_roi-${code}"`);
   expect(row).toMatch(new RegExp(`<span class="cit-roi cit-t[0-4]">${roiUi.formatRatingScore(score!).replace('.','\\.')}</span>`,'u'));
   expect(row).not.toMatch(/class="cit-roi[^"]*cit-score|class="cit-score[^"]*cit-roi/u);
  }
  const ref=html.slice(html.indexOf('class="cit-ref"')).split('</tr>')[0];expect(ref).not.toContain('cit-roi');expect(ref).not.toContain('cit-tax_roi');
  // With the personal scenario ФОП is a rate trigger; ETF and crypto keep their one-line cells.
  expect((html.match(/class="cit-line"/gu)??[]).length).toBe((catalog.countries.length+1)*2);
  expect(html).not.toMatch(/\sstyle=/u);
 });
 it('sorts best first by default, reverses on demand and keeps missing values last',()=>{
  const a=missing(),desc=ui.sortCitizenshipCountries(catalog.countries,state({sort:'taxRoi'}),a),asc=ui.sortCitizenshipCountries(catalog.countries,state({sort:'taxRoi',dir:-1}),a);
  expect(desc.at(-1)!.code).toBe('IE');expect(asc.at(-1)!.code).toBe('IE');
  const values=(list:CountryResearch[])=>list.slice(0,-1).map(c=>roiScore(a,c.code)!);
  expect(values(desc)).toEqual([...values(desc)].sort((x,y)=>y-x));expect(values(asc)).toEqual([...values(asc)].sort((x,y)=>x-y));
  const html=ui.renderCitizenship(catalog,state({sort:'taxRoi'}),false,a);
  expect(html).toContain('data-cit-active-sort="taxRoi"');expect(rows(html).at(-1)).toBe('IE');
  expect(tr(html,'IE')).not.toContain('cit-tax_roi-IE');
  expect(html).toMatch(/<th scope="col" class="" aria-sort="descending"><button type="button" class="cit-sort" id="cit-sort-taxRoi"/u);
  expect(ui.renderCitizenship(catalog,state({sort:'taxRoi',dir:-1}),false,a)).toMatch(/aria-sort="ascending"><button type="button" class="cit-sort" id="cit-sort-taxRoi"/u);
  for(const dir of [1,-1]){
   const s=state({sort:'taxRoi',dir}),url=nav.navigationUrl({page:'citizenship',citizenship:s});
   expect(url).toContain('sort=taxRoi');expect(nav.readNavigationUrl(url,options).citizenship).toMatchObject({sort:'taxRoi',dir});
  }
 });
 it('explains the score, burden, components, caveat and sourced facts in the overview disclosure',()=>{
  const html=ui.renderCitizenship(catalog,state(),false,withRoi),nl=catalog.countries.find(c=>c.code==='NL')!;
  const pop=html.split('id="cit-tax_roi-NL"')[1].split('</td>')[0],score=roiUi.formatRatingScore(roiScore(withRoi,'NL')!);
  expect(pop).toContain(`${nl.name} · Віддача податків · ${score} / 10`);
  expect(pop).toMatch(/Держсервіс \d\.\d \/ 10 при ефективному навантаженні ≈\d+,\d%/u);expect(pop).toContain('/рік із бази сценарію');
  for(const part of ['Медицина 35%','Соцзахист і пенсія 30%','Освіта 20%','Безпека 15%'])expect(pop).toContain(part);
  expect(pop).toContain('онкології');expect(pop).toContain('інвалідності');expect(pop).toContain('«Загалом»');expect(pop).toContain('не є актуарною віддачею в євро');
  for(const label of ['Медицина й покриття лікування','Соцзахист і тривала хвороба','Безпека'])expect(pop).toContain(`<h4>${label}</h4>`);
  for(const f of [nl.family.health,nl.family.protection,nl.life.safety])expect(pop).toContain(text(f.text));
  expect(pop).toContain('href="https://');
 });
 it('keeps the overall rating and its order independent of the tax return',()=>{
  for(const code of codes)expect(ui.overallScore(withRoi,code)).toBe(ui.overallScore(base,code));
  expect(ui.sortCitizenshipCountries(catalog.countries,state(),withRoi).map(c=>c.code)).toEqual(ui.sortCitizenshipCountries(catalog.countries,state(),base).map(c=>c.code));
  const totals=(html:string)=>[...html.matchAll(/class="cit-total-n">([\d.]+)</gu)].map(m=>m[1]);
  expect(totals(ui.renderCitizenship(catalog,state(),false,withRoi))).toEqual(totals(ui.renderCitizenship(catalog,state(),false,base)));
 });
 it('adds one compact card under the country taxes and leaves the rating cards unchanged',()=>{
  const html=ui.renderCitizenship(catalog,state({view:'country',country:'NL'}),false,withRoi);
  expect((html.match(/class="cit-tax cit-tax-roi"/gu)??[])).toHaveLength(1);
  const taxes=html.indexOf('id="cit-h-tax"'),card=html.indexOf('class="cit-tax cit-tax-roi"'),family=html.indexOf('id="cit-h-family"');
  expect(taxes).toBeLessThan(card);expect(card).toBeLessThan(family);expect(html.indexOf('<div class="cit-taxes">')).toBeLessThan(card);
  expect(html).toContain('popovertarget="cit-country-tax_roi-NL"');expect(html).toContain('id="cit-country-tax_roi-NL"');
  const article=html.slice(card).split('</article>')[0];
  expect(article).toContain('<h4>Віддача податків</h4>');expect(article).toContain('Медицина 35%');expect(article).toContain('онкології');expect(article).toContain('Соцзахист і тривала хвороба');
  expect((html.match(/class="cit-rating cit-t/gu)??[])).toHaveLength(5);
  const ratings=html.split('class="cit-ratings"')[1].split('</div></div>')[0];expect(ratings).not.toContain('Віддача');
  expect(html).not.toMatch(/\sstyle=/u);
  const gone=missing();expect(ui.renderCitizenship(catalog,state({view:'country',country:'IE'}),false,gone)).not.toContain('cit-tax-roi');
 });
 it('adds an expandable comparison row after ФОП with the full breakdown',()=>{
  const closed=ui.renderCitizenship(catalog,state({view:'compare',compare:['IE','NL']}),false,withRoi);
  const self=closed.indexOf('data-cit-xrow="self"'),roi=closed.indexOf('data-cit-xrow="tax-roi"'),etf=closed.indexOf('data-cit-xrow="etf"');
  expect(self).toBeGreaterThan(0);expect(self).toBeLessThan(roi);expect(roi).toBeLessThan(etf);
  expect(closed).toContain('Віддача податків</button>');expect(closed).toMatch(/class="cit-roi cit-t[0-4]">\d\.\d<\/span> <span class="cit-n">Держсервіс \d\.\d \/ 10 · ≈\d+,\d%/u);
  expect(closed).not.toContain('Соцзахист і тривала хвороба');
  const open=ui.renderCitizenship(catalog,state({view:'compare',compare:['IE','NL'],open:['tax-roi']}),false,withRoi);
  const row=(open.match(/<tr\b[^>]*>[\s\S]*?<\/tr>/gu)??[]).find(r=>r.includes('data-cit-xrow="tax-roi"'))!;
  for(const part of ['Медицина 35%','Безпека 15%','онкології','Медицина й покриття лікування','Соцзахист і тривала хвороба'])expect(row).toContain(part);
  expect(row).toContain(text(catalog.countries.find(c=>c.code==='IE')!.family.protection.text));
  const partial=ui.renderCitizenship(catalog,state({view:'compare',compare:['IE','NL'],open:['tax-roi']}),false,missing());
  const gap=(partial.match(/<tr\b[^>]*>[\s\S]*?<\/tr>/gu)??[]).find(r=>r.includes('data-cit-xrow="tax-roi"'))!;
  expect(gap).toContain('невідоме не прирівняно до нуля');expect(open).not.toMatch(/\sstyle=/u);
 });
 it('styles the column and chip while keeping the CIT-49 rule last',()=>{
  const css=readFileSync('src/web/citizenship.css','utf8');
  expect(css).toContain('.cit-m .cit-col-taxRoi{width:72px}');expect(css).toMatch(/\.cit-roi\{/u);expect(css).toMatch(/\.cit-tax-roi\{/u);
  expect(css.trimEnd().endsWith('.cit-m :is([class*=cit-col-r-],.cit-col-power){width:72px}')).toBe(true);
 });
 it('keeps popover IDs collision-free when a valid criterion is named tax-roi',()=>{
  const collisionIds=['health','family','education','safety','tax-roi'];
  const colliding:CitizenshipAdvice={...withRoi,criteria:collisionIds.map(id=>({id,title:`Synthetic ${id}`,short:id,basis:'Synthetic basis',weight:.2,uses:[]})),
   scores:Object.fromEntries(codes.map(code=>[code,Object.fromEntries(collisionIds.map(id=>[id,{score:7,why:'Synthetic'}]))]))};
  for(const s of [state(),state({view:'country',country:'NL'})]){
   const html=ui.renderCitizenship(catalog,s,false,colliding);
   const found=[...html.matchAll(/\sid="([^"]+)"/gu)].map(m=>m[1]);
   expect(new Set(found).size).toBe(found.length);
  }
  const overview=ui.renderCitizenship(catalog,state(),false,colliding);
  expect(overview).toContain('id="cit-tax-roi-NL"');expect(overview).toContain('id="cit-tax_roi-NL"');
  const country=ui.renderCitizenship(catalog,state({view:'country',country:'NL'}),false,colliding);
  expect(country).toContain('id="cit-country-tax-roi"');expect(country).toContain('id="cit-country-tax_roi-NL"');
 });
 it('clamps valid high-burden scenarios to 1.0 instead of rendering missing',()=>{
  const lowIncome:CitizenshipAdvice={...withRoi,taxScenario:{...scenario,annualIncomeEur:500}};
  expect(roiUi.selfTaxEstimate('HR',lowIncome.taxScenario)!.rate).toBeGreaterThan(100);
  const html=ui.renderCitizenship(catalog,state(),false,lowIncome);
  expect(tr(html,'HR')).toContain('popovertarget="cit-tax_roi-HR"');
  expect(tr(html,'HR')).toContain('<span class="cit-roi cit-t0">1.0</span>');
 });
 it('fits desktop ROI tables at 1366 px without breaking mobile/tablet scroll fallback',()=>{
  const runFit=(room:number,natural:number,hasRoi:boolean)=>{
   const style={zoom:''};
   const th={getBoundingClientRect:()=>({width:72})};
   const table={style,getBoundingClientRect:()=>({width:natural}),querySelector:(sel:string)=>sel==='col.cit-col-taxRoi'?(hasRoi?{}:null):sel==='#cit-sort-taxRoi'?(hasRoi?{closest:()=>th}:null):null};
   const box={clientWidth:room,querySelector:(sel:string)=>sel==='table'?table:null};
   roiUi.fitCitizenshipTables({querySelectorAll:()=>[box]});
   return style.zoom;
  };
  expect(runFit(1318,1911,true)).toBe('0.689');
  expect(runFit(1318,1911,false)).toBe('');
  expect(runFit(980,1911,true)).toBe('');
  expect(runFit(358,1911,true)).toBe('');
 });
 it('renders Barcelona suburbs and San Diego local tax sources on their own city cards only',()=>{
  const es=ui.renderCitizenship(catalog,state({view:'country',country:'ES'}),false,withRoi);
  const madrid=es.slice(es.indexOf('<h4>Мадрид</h4>')).split('</article>')[0];
  const barcelona=es.slice(es.indexOf('<h4>Барселона</h4>')).split('</article>')[0];
  expect(madrid).not.toMatch(/Castelldefels|Gavà|Sitges|R2 Sud|Gavabús/u);
  expect(barcelona).toContain('Castelldefels');expect(barcelona).toContain('Gavà Mar');expect(barcelona).toContain('R2 Sud');expect(barcelona).toContain('Gavabús');
  expect(barcelona).toContain('rodalies.gencat.cat');expect(barcelona).toContain('gavaciutat.cat');
  const us=ui.renderCitizenship(catalog,state({view:'country',country:'US'}),false,withRoi);
  const sd=us.slice(us.indexOf('<h4>Сан-Дієго</h4>')).split('</article>')[0];
  expect(sd).toContain('sandiego.gov/treasurer/taxesfees/btax/btaxfaq');
  expect(sd).toContain('sandiego.gov/lifeguards/beaches');
 });
});
