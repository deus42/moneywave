import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,expect,it} from 'vitest';

const source=readFileSync('src/web/app.js','utf8');
const line=(name:string)=>source.split('\n').find(l=>l.startsWith(`const ${name}=`)||l.startsWith(`const ${name} =`))!;
const holdings=source.slice(source.indexOf('function capitalHoldings('),source.indexOf('const capitalTrendPoints'));
const position=(provider:string,providerCode:string,currency:string,reportMinor:string|null,type='card')=>({provider,providerCode,currency,reportMinor,type});
type Summary={groups:string;bar:string;list:string};
function render(){
 const capital={
  positions:[position('wise','wise','EUR','500000'),position('revolut','revolut','EUR','900000'),position('cash','cash','EUR','300000','cash'),position('cash','cash','USD','100000','cash'),
   position('Interactive Brokers','ibkr','USD','7500','brokerage'),position('privatbank','privatbank','UAH','-30000'),position('privatbank','privatbank','USD',null)],
  crypto:[{chain:'near',eurMinor:'2000000',market:{capturedAt:'2090-09-19T08:00:00Z'},observedAt:'2090-09-18T08:00:00Z'},{chain:'ethereum',eurMinor:'100000',historical:{quantityBasis:'unknown'},observedAt:'2090-09-18T08:00:00Z'}],
  cryptoMinor:'2100000',
 };
 const summary=runInNewContext(['esc','euro','date','providerNames','prettyProvider','cryptoValued','byValue'].map(line).join('\n')+'\n'+holdings+'\ncapitalHoldings(capital)',{capital,cryptoRefreshButton:()=>'<button class="crypto-refresh"></button>'}) as Summary;
 // Intl groups thousands with a no-break space; compare with plain spaces.
 return Object.fromEntries(Object.entries(summary).map(([key,value])=>[key,value.replace(/[\u00a0\u202f]/gu,' ')])) as Summary;
}
const row=(html:string,name:string)=>html.split('<button class="ov-holding"').find(part=>part.includes(`<span class="ov-holding-title">${name}</span>`))!;
const placeholder=(state:string)=>runInNewContext(source.slice(source.indexOf('function historyPlaceholder('),source.indexOf('function cryptoRefreshButton('))+`\nhistoryPlaceholder(${JSON.stringify(state)},'<div class="ov-scope"></div>')`,{}) as string;

describe('overview history placeholder',()=>{
 it('holds both chart places with a skeleton and one status line while capital history loads',()=>{
  const html=placeholder('loading');
  expect(html).toContain('<section class="ov-card ov-history is-loading" aria-busy="true">');
  expect(html).toContain('<div class="ov-scope"></div>');
  expect(html.match(/class="capital-chart capital-skeleton" aria-hidden="true"/gu)).toHaveLength(2);
  expect(html).toContain('capital-card-net-worth');expect(html).toContain('capital-card-components');
  expect(html.match(/role="status"/gu)).toHaveLength(1);expect(html).toContain('Завантаження історії');
 });
 it('offers a retry after a failed load and renders nothing once the history is ready',()=>{
  const html=placeholder('failed');
  expect(html).toContain('role="alert"');expect(html).toContain('data-action="retryCapitalHistory"');
  expect(html).not.toContain('ov-scope');expect(html).not.toContain('capital-skeleton');
  expect(placeholder('ready')).toBe('');
 });
});

describe('overview holdings',()=>{
 it('colours cash (bank accounts and physical cash) green by size, IBKR orange and crypto purple',()=>{
  const {list,bar}=render();
  expect(row(list,'Revolut')).toContain('ov-dot k-b0');
  expect(row(list,'Wise')).toContain('ov-dot k-b1');
  expect(row(list,'Готівка')).toContain('ov-dot k-b2');
  expect(row(list,'ПриватБанк')).toContain('ov-dot k-b3');
  expect(row(list,'IBKR')).toContain('ov-dot k-ibkr');
  expect(row(list,'NEAR')).toContain('ov-dot k-c0');
  expect(bar).toContain('<rect class="k-b2"');expect(bar).not.toContain('k-cash');
 });
 it('summarises cash, IBKR and crypto above the allocation bar, keeping their detail links and the price refresh',()=>{
  const {groups}=render();
  expect(groups).toContain('<button data-action="accounts" class="ov-group-cash"><span>Кеш ↗</span><strong data-account-total>€17 700</strong></button>');
  expect(groups).toContain('<button class="ov-group-ibkr" data-provider="Interactive Brokers"><span>IBKR ↗</span><strong>€75</strong></button>');
  expect(groups).toContain('<button data-action="crypto"><span>Крипто ↗</span><strong>€21 000</strong></button><button class="crypto-refresh"></button>');
 });
 it('keeps the price refresh a centred round button instead of stacking it like the crypto link',()=>{
  const css=readFileSync('src/web/style.css','utf8');
  expect(css).toContain('.ov-parts>.ov-crypto-group>button[data-action=crypto]{display:flex;flex-direction:column;');
  expect(css).not.toContain('.ov-parts>.ov-crypto-group>button{');
  expect(css).toContain('.ov-parts button.crypto-refresh{display:inline-flex;align-items:center;justify-content:center;');
 });
 it('keeps the provider key for detail, flags partial valuation and shortens crypto provenance',()=>{
  const {list}=render();
  expect(row(list,'IBKR')).toContain('data-provider="Interactive Brokers"');
  expect(row(list,'ПриватБанк')).toContain('<span class="ov-partial" title="Частина позицій без оцінки" aria-label="Частина позицій без оцінки">!</span><small>UAH · USD</small>');
  expect(row(list,'Готівка')).toContain('<small>EUR · USD</small>');
  expect(row(list,'NEAR')).toContain('<small>ціна 19.09.2090</small>');
  expect(row(list,'Ethereum')).toContain('<small>Кількість за період не підтверджена</small>');
  expect(list).not.toContain('Крипто ·');
 });
});
