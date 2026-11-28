import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,expect,it} from 'vitest';
import {formatDeclarations} from './support/web-script';

const source=readFileSync('src/web/app.js','utf8');
const monogram=runInNewContext(readFileSync('src/web/identity.js','utf8').replaceAll('export function','function').replaceAll('export const','const')+';monogram',{}) as (name:string,options?:{cash?:boolean})=>string;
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
 const summary=runInNewContext(formatDeclarations('esc','shortMonths','providerNames','prettyProvider')+'\n'+['euro','date','cryptoValued','byValue'].map(line).join('\n')+'\n'+holdings+'\ncapitalHoldings(capital)',{capital,monogram}) as Summary;
 // Intl groups thousands with a no-break space; compare with plain spaces.
 return Object.fromEntries(Object.entries(summary).map(([key,value])=>[key,value.replace(/[\u00a0\u202f]/gu,' ')])) as Summary;
}
const row=(html:string,name:string)=>html.split('<button class="ov-holding"').find(part=>part.includes(`<span class="ov-holding-title">${name}</span>`))!;
const placeholder=(state:string)=>runInNewContext(source.slice(source.indexOf('function historyPlaceholder('),source.indexOf('function cryptoRefreshState('))+`\nhistoryPlaceholder(${JSON.stringify(state)})`,{}) as string;

describe('overview history placeholder',()=>{
 it('holds the chart place inside the Net Worth block with a skeleton and one status line while capital history loads (UIN-04)',()=>{
  const html=placeholder('loading');
  expect(html.startsWith('<figure class="capital-card capital-card-overview">')).toBe(true);expect(html).not.toContain('<section');
  expect(html.match(/class="capital-chart capital-skeleton" aria-hidden="true"/gu)).toHaveLength(1);
  expect(html.match(/role="status"/gu)).toHaveLength(1);expect(html).toContain('Завантаження історії');
  // One stacked chart without a view switch (owner, 2026-10-24); the block is busy while the history loads.
  expect(source).not.toContain('capitalModeSwitch');expect(source).toContain("${loading?' aria-busy=\"true\"':''}");
 });
 it('offers a retry after a failed load and renders nothing once the history is ready',()=>{
  const html=placeholder('failed');
  expect(html).toContain('role="alert"');expect(html).toContain('data-action="retryCapitalHistory"');
  expect(html).not.toContain('capital-skeleton');expect(html).not.toContain('<section');
  expect(placeholder('ready')).toBe('');
 });
});

describe('overview holdings',()=>{
 it('colours cash (bank accounts and physical cash) green by size, IBKR orange and crypto purple, as account tiles (UIN-03)',()=>{
  const {list,bar}=render();
  expect(row(list,'Revolut')).toContain('<span class="mw-mono k-b0" aria-hidden="true">R</span>');
  expect(row(list,'Wise')).toContain('<span class="mw-mono k-b1" aria-hidden="true">W</span>');
  expect(row(list,'Готівка')).toMatch(/<span class="mw-mono k-b2" aria-hidden="true"><svg class="mw-icon"/u);
  expect(row(list,'ПриватБанк')).toContain('<span class="mw-mono k-b3" aria-hidden="true">П</span>');
  expect(row(list,'IBKR')).toContain('<span class="mw-mono k-ibkr" aria-hidden="true">IB</span>');
  expect(row(list,'NEAR')).toContain('<span class="mw-mono k-c0" aria-hidden="true">N</span>');expect(row(list,'Ethereum')).toContain('>Ξ</span>');
  expect(bar).toContain('<rect class="k-b2"');expect(bar).not.toContain('k-cash');
 });
 it('summarises cash, IBKR and crypto above the allocation bar with their detail links; prices refresh from the header (owner, 2026-10-08)',()=>{
  const {groups}=render();
  expect(groups).toContain('<button type="button" data-action="accounts" class="ov-group-cash"><span>Гроші</span><strong data-account-total>€17 700</strong></button>');
  expect(groups).toContain('<button type="button" class="ov-group-ibkr" data-provider="Interactive Brokers"><span>IBKR</span><strong>€75</strong></button>');
  expect(groups).toContain('<div class="ov-crypto-group"><button type="button" data-action="crypto"><span>Крипто</span><strong>€21 000</strong></button></div>');expect(groups).not.toContain('crypto-refresh');
 });
 it('stacks the crypto link like the others, with no refresh button beside it (owner, 2026-10-08)',()=>{
  const css=readFileSync('src/web/style.css','utf8');
  expect(css).toContain('.ov-parts>.ov-crypto-group>button[data-action=crypto]{display:flex;flex-direction:column;');
  expect(css).not.toContain('.ov-parts>.ov-crypto-group>button{');
  expect(css).not.toContain('.ov-parts button.crypto-refresh');expect(source).not.toContain('cryptoRefreshButton');
 });
 it('keeps the provider key for detail, flags partial valuation and shortens crypto provenance',()=>{
  const {list}=render();
  expect(row(list,'IBKR')).toContain('data-provider="Interactive Brokers"');
  expect(row(list,'ПриватБанк')).toContain('<span class="ov-partial" title="Частина позицій без оцінки" aria-label="Частина позицій без оцінки">!</span><small>UAH · USD</small>');
  expect(row(list,'Готівка')).toContain('<small>EUR · USD</small>');
  expect(row(list,'NEAR')).toContain('<small>ціна 19 вер 2090</small>');
  expect(row(list,'Ethereum')).toContain('<small>Кількість за період не підтверджена</small>');
  expect(list).not.toContain('Крипто ·');
 });
 it('lists each holding on one line — tile, name and detail, amount, share — without size bars or inline styles (UIP-03)',()=>{
  const {list}=render();
  expect(list).not.toContain('mw-share');expect(list).not.toContain('style=');
  expect(row(list,'Revolut')).toMatch(/<\/small><\/span><strong>€[^<]+<\/strong><span class="ov-share">\d+%<\/span><\/button>/u);
 });
});
