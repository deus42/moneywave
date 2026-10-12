import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,it,expect} from 'vitest';
import {citizenshipCatalog} from '@/server/workspace/citizenship/catalog';
import type {CitizenshipCatalog,CountryResearch} from '@/server/workspace/citizenship/model';
import type {CitizenshipAdvice} from '../../scripts/citizenship-advice';
type State={view:string;country:string;compare:string[];region:string;cand:boolean;dual:boolean;free:boolean;sort:string;dir:number;diff:boolean;picked:string[];open:string[];more:boolean;search:string};
const catalog=JSON.parse(JSON.stringify(citizenshipCatalog)) as CitizenshipCatalog;
const nav=runInNewContext(readFileSync('src/web/navigation.js','utf8').replaceAll('export function ','function ')+';({normalizeCitizenshipState,navigationUrl,readNavigationUrl})',{URLSearchParams});
const ui=runInNewContext(readFileSync('src/web/citizenship.js','utf8').replaceAll('export function ','function ')+';({filterCitizenshipCountries,sortCitizenshipCountries,citizenshipSortKey,overallScore,renderCitizenship})') as {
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
});
describe('CIT-17 country page',()=>{
 it('renders a personal page for every country and a generic page without advice',()=>{
  for(const c of catalog.countries){
   const mine=ui.renderCitizenship(catalog,state({view:'country',country:c.code}),false,advice);
   expect(mine).toContain('id="cit-page-title"');expect(mine).toContain('data-cit-back');
   for(const heading of ['Твій шлях','Твої податки','Міста','Життя','Перший крок'])expect(mine).toContain(heading);
   expect(mine).toContain('Загалом для тебе');expect(mine).not.toMatch(/<iframe|<img|<script|\bonclick=/u);
   for(const city of c.life.cities)expect(mine).toContain(city.rent.value);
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
