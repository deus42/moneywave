import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,it,expect} from 'vitest';
interface Estimate {tax:number;social:number;extra:number;total:number;rate:number;score:number;checkedAt:string;sources:{url:string}[];note:string}
const estimate=runInNewContext(readFileSync('src/web/citizenship-tax.js','utf8').replaceAll('export function ','function ').replaceAll('export const ','const ')+';selfTaxEstimate') as (code:string,scenario:{annualIncomeEur:number})=>Estimate|null;
const fx={CH:.9312,NO:10.6955,CA:1.5946,AU:1.6032,NZ:1.9968};
const local=(code:keyof typeof fx,income:number)=>{const r=estimate(code,{annualIncomeEur:income/fx[code]})!;return {...r,tax:r.tax*fx[code],social:r.social*fx[code],extra:r.extra*fx[code]};};

describe('CIT-51 five additional resident sole-trader models (synthetic income)',()=>{
 it.each(Object.keys(fx) as (keyof typeof fx)[])('%s has dated evidence and includes every modeled component once',code=>{
  const r=estimate(code,{annualIncomeEur:50000})!;
  expect(r).not.toBeNull();expect(r.checkedAt).toBe('2026-11-14');expect(r.sources.length).toBeGreaterThan(2);
  expect(r.sources.every(x=>x.url.startsWith('https://'))).toBe(true);
  expect(r.total).toBeCloseTo(r.tax+r.social+r.extra);expect(r.rate).toBeCloseTo(r.total/500);
  expect(r.score).toBe(Math.max(1,Math.min(10,Math.round(10-r.rate/5))));
 });
 it('Norway uses business contributions, ordinary allowance and every bracket slice',()=>{
  expect(local('NO',99650).social).toBe(0);expect(local('NO',100000).social).toBeCloseTo(87.5);
  expect(local('NO',114540).tax).toBe(0);
  const r=local('NO',1000000);
  expect(r.social).toBeCloseTo(108000);
  expect(r.tax).toBeCloseTo((1000000-114540)*.22+92200*.017+406750*.04+255050*.137+19900*.168);
  for(const [threshold,rate] of [[226100,.017],[318300,.04],[725050,.137],[980100,.168],[1467200,.178]]){
   expect(local('NO',threshold+10).tax-local('NO',threshold).tax).toBeCloseTo(10*(.22+rate));
  }
 });
 it('Ontario caps both self-employed CPP parts, deducts enhanced/employer amounts and credits only employee base CPP',()=>{
  const r=local('CA',100000),base=94226.55;
  expect(r.social).toBeCloseTo(9292.9);
  expect(r.tax).toBeCloseTo(58523*.14+(base-58523)*.205-(16452+3519.45)*.14+53891*.0505+(base-53891)*.0915-(12989+3519.45)*.0505);
  expect(r.extra).toBeCloseTo(750);
  expect(local('CA',200000).social).toBeCloseTo(r.social);
  expect(local('CA',3500).social).toBe(0);
  expect(local('CA',74610).social-local('CA',74600).social).toBeCloseTo(.8);
  expect(local('CA',85010).social-local('CA',85000).social).toBeCloseTo(0);
 });
 it('Ontario includes high-income surtax, BPA clawback and the health-premium ceiling',()=>{
  const r=local('CA',500000),b=494226.55;
  const federal=58523*.14+58522*.205+64395*.26+77042*.29+(b-258482)*.33-(14829+3519.45)*.14;
  const basic=53891*.0505+53894*.0915+42215*.1116+70000*.1216+(b-220000)*.1316-(12989+3519.45)*.0505;
  expect(r.tax).toBeCloseTo(federal+basic+(basic-5818)*.2+(basic-7446)*.36);
  expect(r.extra).toBeCloseTo(900);expect(local('CA',15000).tax).toBe(0);
 });
 it('Australia uses the July 2026 15% band, LITO and full Medicare rather than a stale 16% band',()=>{
  expect(local('AU',40000).tax).toBeCloseTo(21800*.15-575);
  expect(local('AU',45000).tax).toBeCloseTo(26800*.15-325);
  const r=local('AU',100000);expect(r.tax).toBeCloseTo(26800*.15+55000*.3);expect(r.social).toBeCloseTo(2000);expect(r.extra).toBe(0);
  expect(estimate('AU',{annualIncomeEur:39999/fx.AU})).toBeNull();
 });
 it('Australia includes uninsured single MLS at each 2026/27 threshold and all remaining PIT bands',()=>{
  for(const [amount,rate] of [[105000,0],[105001,.01],[123000,.01],[123001,.0125],[164000,.0125],[164001,.015]])expect(local('AU',amount).extra).toBeCloseTo(amount*rate);
  const r=local('AU',200000);expect(r.tax).toBeCloseTo(4020+90000*.3+55000*.37+10000*.45);
 });
 it('NZ applies full-time ACC minimum, cap, CU 78340, steady deductible contributions and recoverable GST',()=>{
  const r=local('NZ',100000),social=100000*.0162/1.0162,b=100000-social;
  expect(r.social).toBeCloseTo(social);expect(r.tax).toBeCloseTo(15600*.105+37900*.175+24600*.30+(b-78100)*.33);
  expect(local('NZ',200000).social).toBeCloseTo(156641*.0162);
  expect(local('NZ',10000).social).toBeCloseTo(50501*.0162*1.15);
  expect(local('NZ',30000).tax).toBeCloseTo(15600*.105+(30000-50501*.0162*1.15-15600)*.175-520);
  const a=local('NZ',300000),c=local('NZ',300010);expect(c.tax-a.tax).toBeCloseTo(3.9);
 });
 it('Zurich uses its 2026 cantonal/city multipliers, social costs, federal table and explicit adult OKP premium',()=>{
  const r=local('CH',100000),ahvBase=100000/1.0145,social=ahvBase*.1+(100000-ahvBase);
  expect(r.social).toBeCloseTo(social);expect(r.extra).toBeCloseTo(7680);
  expect(r.tax).toBeCloseTo(1502.95+3900*.066+(4046+7900*.09)*2.14);
  expect(r.note).toContain('95%');expect(r.note).toContain('119%');expect(r.note).toContain('не персональна');
  expect(local('CH',1000).social).toBeCloseTo(530+(1000*.01025+26.5)/1.01025);
 });
 it('does not flatten Swiss health premiums into zero at low income or uncapped FAK at high income',()=>{
  for(const amount of [1000,20000,50000,100000,500000,1000000]){
   const r=local('CH',amount);expect(r.extra).toBeCloseTo(7680);expect(Number.isFinite(r.total)).toBe(true);expect(r.tax).toBeGreaterThanOrEqual(0);
  }
  const high=local('CH',1000000);expect(high.social).toBeGreaterThan(100000);expect(high.social).toBeLessThan(103000);
 });
});
