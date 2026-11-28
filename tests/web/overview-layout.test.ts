import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';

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
