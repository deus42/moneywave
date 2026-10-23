import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,expect,it} from 'vitest';
const source=readFileSync('src/web/app.js','utf8');
const render=source.slice(source.indexOf('function marketRateStrip()'),source.indexOf('function overview()'));
const item={base:'USD',quote:'UAH',rate:'50.125',source:'НБУ',asOf:'2090-05-16',stale:false};
function strip(items:unknown[],busy=false,page='overview',view:unknown={marketRates:{today:'2090-05-16',items},marketRateRefresh:true}){return runInNewContext(render+';marketRateStrip()',{
 view,page,citizenshipRates:page==='citizenship'?{today:'2090-05-16',items}:null,refreshingCrypto:busy,marketPaused:false,Intl,
 date:(s:string)=>s.split('-').reverse().join('.'),esc:(s:string)=>s,quoteTime:()=> '16.05, 14:00',
 });}
describe('public market ticker',()=>{
 it('duplicates only inaccessible motion content and presents index points with signed change',()=>{
  const html=strip([{...item,base:'S&P 500',quote:null,changePercent:'-0.5',delayed:true}]);
  expect(html).toContain('aria-hidden="true" inert');expect(html).not.toContain('pauseMarket');expect(html).not.toContain('Ринки');expect(html).not.toContain('market-day');expect(html).not.toContain('market-strip-heading');expect(html.match(/<button\b/g)).toHaveLength(1);expect(html).toContain('data-action="refreshMarketRates"');
  expect(html).toContain('−0,50%');expect(html).toContain('із затримкою');expect(html).not.toContain(' / null');
 });
 it('keeps pair units, source/date and decimals separate from financial amounts',()=>{
  const html=strip([item,{...item,base:'NEAR',quote:'USDT',rate:'3',source:'Binance',asOf:'2090-05-16T12:00:00.000Z'}]);
  expect(html).toContain('USD<span> / UAH');expect(html).toContain('NEAR<span> / USDT');expect(html).toContain('50,125');expect(html).toContain('3,00');expect(html).toContain('НБУ · 16.05.2090');
  // UIN-02: one visible line per quote; the source and date stay in the quote's title and its screen-reader line.
  expect(html).toContain('role="listitem" title="НБУ · 16.05.2090"');expect(html).toContain('<div class="market-quote-meta">НБУ · 16.05.2090</div>');
 });
 it('keeps missing and older quotes explicit and exposes an accessible busy button',()=>{
  const html=strip([{...item,rate:null,asOf:null},{...item,stale:true,asOf:'2090-05-15'}],true);
  expect(html).toContain('Немає котирування');expect(html).toContain('15.05.2090 · збережено');expect(html).toContain('<strong>—</strong>');
  expect(html).toContain('aria-label="Оновити курси та індекси"');expect(html).toContain('aria-busy="true" disabled');
 });
 it('shows public quotes on the citizenship chapter without a refresh that reloads finance (CIT-39)',()=>{
  for(const view of [undefined,{marketRates:{today:'2090-05-16',items:[item]},marketRateRefresh:true}]){
   const html=strip([item],false,'citizenship',view);
   expect(html).toContain('USD<span> / UAH');expect(html).not.toContain('refreshMarketRates');
  }
 });
});
