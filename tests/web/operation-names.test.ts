import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,expect,it} from 'vitest';

// UIP-05/UIP-06 (owner, 2026-10-06): clean names for bank rows, the owner's names as entered, one-line rows. Synthetic only.
const source=readFileSync('src/web/app.js','utf8');
const names=readFileSync('src/web/merchant-name.js','utf8').replaceAll('export function','function');
const helpers=source.slice(source.indexOf('/* UIP-06: a bank-sourced row'),source.indexOf("/** A row's tile"));
const esc=(v:unknown)=>String(v??'').replace(/[&<>"']/gu,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
type Row={id:string;description:string;provider?:string;splitParentId?:string};
function setup(){
 const workspace={report:{rows:[{id:'bank',description:'POS 4412 SYNTHMARKT 1100 WIEN'},{id:'renamed',description:'SYNTHSHOP 5168****1234'},{id:'parent',description:'PAYPAL *SYNTHMUSIC 4029357733 LU'}]},
  state:{collections:[{id:'buy',name:'SYNTHETIC навушники',kind:'purchase'}]},purchaseLinkAudit:{rowLinks:{bank:['buy']},unmatchedRetailerRows:['renamed']}};
 return runInNewContext(names+'\n'+helpers+'\n({bankText,displayName,accountLabel,rowTags})',{workspace,esc,cashSigns:{EUR:'€',USD:'$',UAH:'₴'},prettyProvider:(v:string)=>({wise:'Wise'} as Record<string,string>)[v]??v}) as {
  bankText:(r:Row)=>string|null;displayName:(r:Row)=>string;accountLabel:(r:Row)=>string;rowTags:(r:Row,flagged:Set<string>)=>string;
 };
}
describe('operation names and rows',()=>{
 it('shows a clean name for an unrenamed bank row and the owner’s name as entered',()=>{
  const api=setup();
  expect(api.displayName({id:'bank',description:'POS 4412 SYNTHMARKT 1100 WIEN'})).toBe('Synthmarkt');
  expect(api.displayName({id:'renamed',description:'SYNTHETIC моя назва'})).toBe('SYNTHETIC моя назва');
  // A split part reads its parent's bank text; a manual or cash record has none and keeps its name.
  expect(api.displayName({id:'split:parent:1',splitParentId:'parent',description:'PAYPAL *SYNTHMUSIC 4029357733 LU'})).toBe('Synthmusic');
  expect(api.bankText({id:'user:trip:1',description:'SYNTHETIC оплата'})).toBeNull();expect(api.displayName({id:'cash:1',description:'SYNTHETIC базар'})).toBe('SYNTHETIC базар');
 });
 it('names cash wallets with their currency sign and other accounts as elsewhere on the site',()=>{
  const api=setup();
  expect(api.accountLabel({id:'c',description:'',provider:'Готівка UAH'})).toBe('Готівка ₴');expect(api.accountLabel({id:'w',description:'',provider:'wise'})).toBe('Wise');
 });
 it('puts compact tags beside the name: the purchase, a shop payment without one and an unusual amount',()=>{
  const api=setup();
  expect(api.rowTags({id:'bank',description:''},new Set())).toBe('<button type="button" class="mw-tag is-link" data-collection="buy" aria-label="Покупка: SYNTHETIC навушники" title="Покупка: SYNTHETIC навушники">Покупка</button>');
  expect(api.rowTags({id:'renamed',description:''},new Set(['renamed']))).toBe('<span class="mw-tag is-warn" title="Оплата в магазині без прив’язаної покупки">без покупки</span><button type="button" class="mw-tag is-warn tx-outlier-link" data-outlier="renamed">незвична</button>');
  expect(api.rowTags({id:'other',description:''},new Set())).toBe('');
 });
 it('keeps the stored name unless the owner edits it, and shows the bank text once in the record panel',()=>{
  expect(source).toContain('<input name="name" value="${esc(shown)}" data-shown="${esc(shown)}" data-stored="${esc(r.description)}" maxlength="4000" required>');
  expect(source).toContain('name:nameField&&name===nameField.dataset.shown?nameField.dataset.stored:name,');
  expect(source).toContain('${raw&&raw!==shown?`<p class="op-bank-text">У виписці: <span>${esc(raw)}</span></p>`:\'\'}');
  expect(source).not.toContain('Оригінальний опис банку');
  // Search finds both the clean name and the bank text; a day's total shows only for two or more counted rows.
  expect(source).toContain('${r.description} ${displayName(r)} ${bankText(r)??\'\'}');
  expect(source).toContain('${shown.length>1?euro(shown.reduce((sum,r)=>sum+r.eur,0),2):\'\'}');
 });
});
