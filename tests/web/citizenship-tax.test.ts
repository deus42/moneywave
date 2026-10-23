import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,it,expect} from 'vitest';
const tax=runInNewContext(readFileSync('src/web/citizenship-tax.js','utf8').replaceAll('export function ','function ').replaceAll('export const ','const ')+';({selfTaxEstimate,progressiveTax,withTaxScores})') as {
 selfTaxEstimate:(code:string,scenario:unknown)=>null|{tax:number;social:number;extra:number;total:number;rate:number;score:number;regime:string;sources:{url:string}[];rateLow:number;rangeReason:string;alternatives:{rate:number;total:number}[]};
 withTaxScores:(advice:{taxScenario:unknown;criteria:{id:string}[];scores:Record<string,{tax:{score:number;why:string}}>})=>{scores:Record<string,{tax:{score:number;why:string}}>};
 progressiveTax:(income:number,bands:number[][])=>number;
};
const scenario=(annualIncomeEur:number)=>({annualIncomeEur});
describe('CIT-41 effective personal self-employment rates (synthetic income)',()=>{
 it('taxes only each bracket slice, not the entire income at the top rate',()=>{
  const bands=[[10000,0],[20000,.2],[Infinity,.4]];
  expect(tax.progressiveTax(10000,bands)).toBe(0);
  expect(tax.progressiveTax(20000,bands)).toBe(2000);
  expect(tax.progressiveTax(25000,bands)).toBe(4000);
 });
 it('keeps unknown scenarios and unsupported jurisdictions unavailable',()=>{
  for(const value of [undefined,{},scenario(NaN),scenario(Infinity),scenario(0),scenario(-1)])expect(tax.selfTaxEstimate('IE',value)).toBeNull();
  expect(tax.selfTaxEstimate('ZZ',scenario(50000))).toBeNull();
 });
 it('includes Irish credits, USC thresholds, non-PAYE surcharge and annual blended PRSI',()=>{
  const r=tax.selfTaxEstimate('IE',scenario(50000))!;
  expect(r.tax).toBe(7200);expect(r.social).toBe(2118.75);expect(r.extra).toBeCloseTo(1032.82);expect(r.total).toBeCloseTo(10351.57);
  expect(tax.selfTaxEstimate('IE',scenario(13000))!.extra).toBe(0);
  expect(tax.selfTaxEstimate('IE',scenario(13001))!.extra).toBeGreaterThan(0);
  expect(tax.selfTaxEstimate('IE',scenario(101000))!.extra-tax.selfTaxEstimate('IE',scenario(100000))!.extra).toBeCloseTo(110);
 });
 it('applies English allowance taper and Class 4 threshold at the stated FX rate',()=>{
  const r=tax.selfTaxEstimate('GB',scenario(50000/.84478))!;
  expect(r.tax*.84478).toBeCloseTo(7486);expect(r.social*.84478).toBeCloseTo(2245.8);
  const a=tax.selfTaxEstimate('GB',scenario(100000/.84478))!,b=tax.selfTaxEstimate('GB',scenario(101000/.84478))!;
  expect((b.tax-a.tax)*.84478).toBeCloseTo(600);
 });
 it('caps Dutch Zvw, includes nominal healthcare and limits high-band deduction relief',()=>{
  const high=tax.selfTaxEstimate('NL',scenario(200000))!,higher=tax.selfTaxEstimate('NL',scenario(210000))!;
  expect(high.social).toBeCloseTo(79409*.0485+1884);expect(higher.social).toBe(high.social);
  // Above all credit thresholds, marginal tax = 49.5% less MKB relief at 37.56%.
  expect(higher.tax-high.tax).toBeCloseTo(10000*(.495-.127*.3756));
 });
 it('does not apply Croatian paušal above its turnover ceiling',()=>{
  const low=tax.selfTaxEstimate('HR',scenario(60000))!,high=tax.selfTaxEstimate('HR',scenario(60001))!;
  expect(low.tax).toBe(1080);expect(low.social).toBe(3491.76);expect(low.regime).toContain('Paušalni');
  expect(high.regime).toContain('dohodaš');expect(high.social).toBeCloseTo(1295.45*.365*12);expect(high.tax).toBeGreaterThan(low.tax);
 });
 it('uses annual gross as the denominator and returns bounded tax scores',()=>{
  for(const code of ['IE','NL','GB','HR'])for(const income of [5000,50000,150000,1000000]){
   const r=tax.selfTaxEstimate(code,scenario(income))!;
   expect(r.total).toBeCloseTo(r.tax+r.social+r.extra);expect(r.rate).toBeCloseTo(r.total/income*100);expect(r.score).toBeGreaterThanOrEqual(1);expect(r.score).toBeLessThanOrEqual(10);
  }
 });
});

describe('CIT-43 all-country effective tax scenarios',()=>{
 const codes=['IE','NL','GB','HR','AT','BE','DE','LU','DK','EE','FI','SE','BG','HU','CZ','PL','SK','LV','LT','RO','GR','CY','MT','FR','IT','PT','ES','US','SI'];
 it.each(codes)('%s calculates the same synthetic income, with finite components and evidence',code=>{
  const r=tax.selfTaxEstimate(code,scenario(50000))!;
  expect(r).not.toBeNull();expect(r.rate).toBeGreaterThan(0);expect(r.rate).toBeLessThan(65);
  expect(r.total).toBeCloseTo(r.tax+r.social+r.extra);expect(r.rate).toBeCloseTo(r.total/500);
  expect(r.sources.length).toBeGreaterThan(0);expect(r.sources.every(s=>s.url.startsWith('https://'))).toBe(true);
  expect(r.score).toBe(Math.max(1,Math.round(10-r.rate/5)));
 });
 it('includes Ukrainian SSC in the reference percentage',()=>{
  const r=tax.selfTaxEstimate('UA',scenario(50000))!;expect(r.tax).toBe(3000);expect(r.social).toBeCloseTo(22828.08/50.3138);
 });
 it('stops the NYC scenario before positive UBT requires additional deduction interactions',()=>{
  expect(tax.selfTaxEstimate('US',scenario(89999/1.1181))!.extra).toBe(0);
  expect(tax.selfTaxEstimate('US',scenario(90001/1.1181))).toBeNull();
 });
 it('uses named calculated alternatives and their upper burden for scoring',()=>{
  for(const code of ['DE','EE','CZ','PL','SK','FR','IT']){
   const r=tax.selfTaxEstimate(code,scenario(50000))!;
   expect(r.alternatives).toHaveLength(2);expect(r.rangeReason.length).toBeGreaterThan(20);
   expect(r.rateLow).toBe(Math.min(...r.alternatives.map(v=>v.rate)));
   expect(r.rate).toBe(Math.max(...r.alternatives.map(v=>v.rate)));
  }
 });
 it('does not extrapolate a favourable regime beyond its verified ceiling',()=>{
  for(const [code,limit] of [['FR',83600],['IT',85000],['HU',38736000/365.13],['CZ',2000000/24.391],['SI',120000],['PT',200000],['ES',600000],['LV',105300]] as const){
   expect(tax.selfTaxEstimate(code,scenario(limit-.001))).not.toBeNull();
   expect(tax.selfTaxEstimate(code,scenario(limit+.001))).toBeNull();
  }
 });
 it('includes Austrian GFB in both tax and insurance bases and caps GSVG',()=>{
  const r=tax.selfTaxEstimate('AT',scenario(50000))!;
  const contributionBase=(50000-155.4-4950)/1.0153;
  expect(r.social).toBeCloseTo(contributionBase*.2683+155.4);
  expect(tax.selfTaxEstimate('AT',scenario(200000))!.social).toBeCloseTo(26185.866);
 });
 it('solves Belgian contributions on net income including the fund fee',()=>{
  const r=tax.selfTaxEstimate('BE',scenario(50000))!;
  expect(r.social/(50000-r.social)).toBeCloseTo(.205*1.0395);
 });
 it('includes Czech flat-tax contributions once and uses the revised first band',()=>{
  const a=tax.selfTaxEstimate('CZ',scenario(1000000/24.391))!;
  expect(a.total*24.391).toBeCloseTo(9162*12);
  const b=tax.selfTaxEstimate('CZ',scenario(1700000/24.391))!;
  expect(b.alternatives.map(v=>Math.round(v.total*24.391))).toEqual([16745*12,27139*12]);
 });
 it('weights Bulgarian contribution ceilings across the August change',()=>{
  expect(tax.selfTaxEstimate('BG',scenario(50000))!.social).toBeCloseTo((2111.64*7+2300*5)*.278);
 });
 it('deducts Polish social insurance and half the health payment from turnover tax',()=>{
  const r=tax.selfTaxEstimate('PL',scenario(200000/4.385))!;
  const expectedBase=200000-1649.82*12-830.58*6;
  expect(r.tax*4.385).toBeCloseTo(expectedBase*.15);
  expect(r.social*4.385).toBeCloseTo((1649.82+830.58)*12);
  expect(r.extra*4.385).toBeCloseTo(138.47*12);
 });
 it('does not deduct Lithuanian mandatory contributions a second time from deemed expenses',()=>{
  const r=tax.selfTaxEstimate('LT',scenario(20000/.7))!;
  expect(r.tax).toBeCloseTo(1000);expect(r.social).toBeCloseTo(18000*.195);
 });
 it('uses the Romanian 72-salary CASS cap and minimum 24-salary CAS',()=>{
  const r=tax.selfTaxEstimate('RO',scenario(400000/5.337))!;
  expect(r.social*5.337).toBeCloseTo(24300+29160);
  expect(r.tax*5.337).toBeCloseTo(34654);
 });
 it('uses age-appropriate Maltese weekly cap without deducting SSC from PIT',()=>{
  const r=tax.selfTaxEstimate('MT',scenario(50000))!;
  expect(r.tax).toBe(9100);expect(r.social).toBeCloseTo(83.89*52);
 });
 it('adds Slovenian contributions back before assessing a steady annual insurance base',()=>{
  const r=tax.selfTaxEstimate('SI',scenario(80000))!;
  expect(r.tax).toBe(6400);
  expect(r.social).toBeCloseTo(((32000)*.75*.402+37.17*2+39.36*10)/(1-.75*.402));
 });
 it('caps the Finnish credit reduction at 50550 per enacted 2026 law, not the stale English page',()=>{
  const a=tax.selfTaxEstimate('FI',scenario(100000))!,b=tax.selfTaxEstimate('FI',scenario(101000))!;
  // Both above the final state band: no further credit clawback.
  expect(b.tax-a.tax).toBeCloseTo((1000*(1-.244)*.95-1000*.0111)*(.375+.053));
 });
 it('keeps all tax scores derived without mutating stored advice',()=>{
  const input={taxScenario:scenario(50000),criteria:[{id:'tax'}],scores:Object.fromEntries(codes.map(c=>[c,{tax:{score:5,why:'Synthetic old score'}}]))};
  const actual=tax.withTaxScores(input);
  for(const code of codes)expect(actual.scores[code].tax.score).toBe(tax.selfTaxEstimate(code,input.taxScenario)!.score);
  expect(input.scores.IE.tax.score).toBe(5);expect(input.scores.IE.tax.why).toBe('Synthetic old score');
 });
});
