import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
import {webExports} from './support/web-script';

// UIP-09 (2026-11-28): a balanced overview — Капітал and Дохід side by side, Рахунки across the row below, Хвилі last.
const source=readFileSync('src/web/app.js','utf8'),theme=readFileSync('src/web/theme.css','utf8');
const slice=(from:string,to:string)=>{const start=source.indexOf(from),end=source.indexOf(to,start);if(start<0||end<0)throw Error(`SLICE_MISSING:${from}`);return source.slice(start,end);};

describe('overview landing layout (UIP-09)',()=>{
 it('orders the cards Капітал, Дохід, Рахунки, then the Waves card',()=>{
  const overview=slice('function overview() {','/* Waves (owner, 2026-09-27)');
  expect(overview).toContain('`<div class="ov-dashboard mw-overview">${capital}<section class="ov-card ov-summary ov-income period-flow">${head}${income}</section>${accounts}</div>${overviewWaves()}`');
  expect(overview).toContain('<section class="ov-card mw-networth');expect(overview).toContain('<section class="ov-card mw-accounts"');
 });
 it('puts Капітал and Дохід in one equal-height row from 1000 px and spans Рахунки across both columns',()=>{
  expect(theme).toContain('.ov-dashboard.mw-overview{grid-template-columns:minmax(0,1.45fr) minmax(320px,1fr);grid-template-rows:none;gap:16px;align-items:stretch}');
  expect(theme).toContain('.mw-overview>.mw-accounts{grid-column:1/-1}');expect(theme).not.toContain('.mw-overview>.mw-networth{grid-column:1/-1}');
  // The income rows share the stretched height instead of leaving a blank strip under them.
  expect(theme).toContain('.mw-overview>.ov-summary>.ov-row-e{flex:1 0 auto}');
  expect(theme).toMatch(/@media\(min-width:701px\) and \(max-width:999px\)\{\n \.ov-dashboard\.mw-overview\{grid-template-columns:minmax\(0,1fr\)\}/u);
  const phone=theme.slice(theme.indexOf('@media(max-width:700px){'));expect(phone).toContain(' .ov-dashboard.mw-overview{grid-template-columns:minmax(0,1fr);gap:12px}');
 });
 it('lays the holdings out in as many columns as fit, one on phones, without overflow',()=>{
  expect(theme).toContain('.mw-accounts .ov-holdings{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(290px,100%),1fr));column-gap:32px;clip-path:inset(1px -8px -8px -8px)}');
  expect(theme).not.toContain('.mw-accounts .ov-holdings{display:block}');
 });
 it('drops the legacy account history line from the accounts page',()=>{
  const accounts=slice('function showAccounts(','const savingsCache=');
  expect(accounts).not.toMatch(/chart\(\)|account-history|Історія рахунків і готівки/u);expect(source).not.toContain('function chart()');
 });
 it('keeps the Waves card free of stacked hidden diagrams',()=>{
  expect(theme).not.toMatch(/#overview-waves:not\(\[data-show=|visibility:hidden;pointer-events:none/u);
  expect(theme).toContain('.ov-wave-tabs{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px;min-width:0;max-width:100%}');
 });
});

// UIP-12 (MW-063): the Капітал change over the selected period, exact and never a return. Synthetic values only.
describe('capital period change (UIP-12)',()=>{
 type Point={asOf:string;knownMinor:string|null;valuedCount:number};
 const {capitalPeriodDelta}=webExports<{capitalPeriodDelta:(points:Point[])=>{diffMinor:string;from:string}|null}>('capital-chart.js',['capitalPeriodDelta'],{Intl,BigInt});
 const p=(asOf:string,knownMinor:string|null,valuedCount=1):Point=>({asOf,knownMinor,valuedCount});
 it('subtracts the first valued point from the last one exactly',()=>{
  expect(capitalPeriodDelta([p('2090-01-01','1000000'),p('2090-02-01','1200000'),p('2090-03-01','2245000')])).toEqual({diffMinor:'1245000',from:'2090-01-01'});
  expect(capitalPeriodDelta([p('2090-01-01','500000'),p('2090-03-01','180000')])).toEqual({diffMinor:'-320000',from:'2090-01-01'});
  expect(capitalPeriodDelta([p('2090-01-01','9007199254740993'),p('2090-03-01','9007199254740995')])!.diffMinor).toBe('2');
  // Unvalued points are skipped at either end.
  expect(capitalPeriodDelta([p('2089-12-31',null,0),p('2090-01-01','100',0),p('2090-01-02','300'),p('2090-02-01','700'),p('2090-02-02',null)])).toEqual({diffMinor:'400',from:'2090-01-02'});
 });
 it('is omitted with fewer than two valued points',()=>{
  expect(capitalPeriodDelta([])).toBeNull();expect(capitalPeriodDelta([p('2090-01-01','100')])).toBeNull();
  expect(capitalPeriodDelta([p('2090-01-01','100'),p('2090-02-01',null)])).toBeNull();
 });
 it('shows one private signed figure with its start date and an ⓘ beside the hero, only with history',()=>{
  const overview=slice('function overview() {','/* Waves (owner, 2026-09-27)'),change=slice('function capitalChange(points){','\nfunction overview() {');
  expect(overview).toContain('<div class="ov-capital-hero"><div class="capital-amount ov-hero-amount" data-private>${hero(total)}</div>${history?capitalChange(capitalTrendPoints(c)):\'\'}</div>');
  expect(change).toContain('<span class="${tone}" data-private>${diff>0n?\'+\':\'\'}${exactEuro(change.diffMinor)}</span><span class="ov-capital-from">з ${date(change.from)}</span>${infoTip(capitalChangeTip)}');
  expect(source).toContain("const capitalChangeTip='Зміна капіталу за період з урахуванням рухів і переоцінки';");
  expect(change).not.toMatch(/%|percent/u);
  expect(theme).toContain('.ov-capital-change .is-up{color:var(--mw-brand)}');expect(theme).toContain('.ov-capital-change .is-down{color:var(--mw-neg)}');
 });
});
