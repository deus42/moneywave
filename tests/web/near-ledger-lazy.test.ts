import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,expect,it,vi} from 'vitest';

const source=readFileSync('src/web/app.js','utf8');
const table=source.slice(source.indexOf('let nearLedgerPage=0'),source.indexOf('function cryptoBox()'));
// Synthetic ledger with one receipt; the table needs only these fields.
const ledger={account:'synthetic.near',from:'2090-02-01',through:'2090-02-02',reconciliation:{status:'matched',residual:'0'},stakingHistory:false,stakingRewards:[],
 events:[{kind:'receipt',at:'2090-02-01T00:00:00.000Z',from:'sender.near',to:'synthetic.near',quantity:'4',direction:'in',status:'success',method:'TRANSFER',asset:'NEAR',transaction:'syntheticTransaction',priceUsdt:'5',marketEurMinor:'1000'}]};
function fixture(read:()=>Promise<unknown>){
 const context={workspace:{nearLedger:true,reportDigest:'digest-1'},activePanel:{type:'crypto'},api:vi.fn(read),open:vi.fn(),cryptoBox:()=>'SYNTHETIC box',
  inPeriod:()=>true,date:(v:string)=>v,esc:(v:unknown)=>String(v),euro:()=>'€',infoTip:(text:string)=>`<button type="button" class="mw-tip" data-tip="${text}"></button>`};
 const run=runInNewContext(table+`\n({nearLedgerTable,actions:{retryNearLedger:()=>{nearLedgerFailed=false;loadNearLedger();open('Крипто',cryptoBox());}}})`,context) as {nearLedgerTable:()=>string;actions:{retryNearLedger:()=>void}};
 return {...run,context};
}

describe('NEAR ledger outside the workspace payload',()=>{
 it('loads once with the crypto panel, shows a brief status meanwhile and redraws the panel when ready',async()=>{
  let release!:(value:unknown)=>void;const f=fixture(()=>new Promise(resolve=>{release=resolve;}));
  expect(f.nearLedgerTable()).toContain('Завантаження…');expect(f.nearLedgerTable()).toContain('Завантаження…');
  expect(f.context.api).toHaveBeenCalledOnce();expect(f.context.api).toHaveBeenCalledWith('/api/near-ledger');
  release(ledger);await vi.waitFor(()=>expect(f.context.open).toHaveBeenCalledWith('Крипто','SYNTHETIC box'));
  const html=f.nearLedgerTable();expect(html).toContain('Леджер NEAR');expect(html).toContain('Надходження');expect(html).not.toContain('Завантаження');
  expect(f.context.api).toHaveBeenCalledOnce();
  // A new report digest reads the ledger again.
  f.context.workspace.reportDigest='digest-2';f.nearLedgerTable();expect(f.context.api).toHaveBeenCalledTimes(2);
 });
 it('offers a retry after a failure instead of refetching on every redraw',async()=>{
  const f=fixture(()=>Promise.reject(new Error('REQUEST_FAILED')));
  f.nearLedgerTable();await vi.waitFor(()=>expect(f.context.open).toHaveBeenCalled());
  expect(f.nearLedgerTable()).toContain('data-action="retryNearLedger"');expect(f.context.api).toHaveBeenCalledOnce();
  // The page's own retry action is the one exercised here.
  expect(source).toContain("retryNearLedger:()=>{nearLedgerFailed=false;loadNearLedger();open('Крипто',cryptoBox());}");
  f.context.api.mockImplementation(async()=>ledger);f.actions.retryNearLedger();
  await vi.waitFor(()=>expect(f.nearLedgerTable()).toContain('Леджер NEAR'));expect(f.context.api).toHaveBeenCalledTimes(2);
 });
 it('renders nothing when the report has no NEAR ledger',()=>{
  const f=fixture(async()=>null);f.context.workspace.nearLedger=false as unknown as true;
  expect(f.nearLedgerTable()).toBe('');expect(f.context.api).not.toHaveBeenCalled();
 });
});
