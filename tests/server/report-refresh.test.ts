import { describe, expect, it } from 'vitest';
import { reportSchema } from '@/server/workspace/model';
import { groupForCategory, projectReportRefresh, type RefreshEntry } from '@/server/workspace/report-refresh';

// Obviously synthetic data (RRF-06): year 2090, SYNTHETIC names, round amounts.
const report = () => reportSchema.parse({version:1,coverage:{start:'2090-01-01',end:'2090-02-10',generatedAt:'2090-02-11'},ledgerDigest:'old',sources:[],
 rows:[
  {id:'r-coffee',date:'2090-02-05',eur:500,group:'Кава',homeGroup:'Кава',description:'SYNTHETIC CAFE',provider:'synthbank',source:'ledger'},
  {id:'r-food',date:'2090-02-06',eur:4000,group:'Продукти',homeGroup:'Продукти',description:'SYNTHETIC MARKET',provider:'synthbank',source:'ledger'},
  {id:'r-taxi',date:'2090-01-20',eur:900,group:'Авто',homeGroup:'Авто',description:'SYNTHETIC TAXI',provider:'synthbank',source:'ledger'},
  {id:'r-mom',date:'2090-01-21',eur:20000,group:'Допомога мамі',homeGroup:'Допомога мамі',description:'SYNTHETIC PERSON A',provider:'synthbank',source:'ledger'},
 ],
 months:[{month:'2090-01',income:100000,tax:5000,bank:100,netSpending:20900,grossSpending:20900,partial:false,fx:50},{month:'2090-02',income:0,tax:0,bank:0,netSpending:4500,grossSpending:4500,partial:true,fx:null}],
 plan:{},collections:[],costRows:[{date:'2090-01-15',eur:5000,kind:'tax',label:'SYNTHETIC tax',sourceId:'old-tax'}]});
const entry = (patch:Partial<RefreshEntry>):RefreshEntry => ({id:'x',accountId:'card',provider:'synthbank',scope:'PERSONAL',date:'2090-02-20',minor:'-1000',currency:'EUR',direction:'debit',kind:'terminal_personal_expense',kindBefore:'unclassified',description:'SYNTHETIC',categoryCode:null,categoryName:null,eur:'-1000',movementLeg:false,sourceRecordId:'src',sourceRow:1,parser:'synthetic@1',artifactSha:'a'.repeat(64),refundReportRowId:null,...patch});
// Existing rows belong to the same card; their ledger entries are part of the input.
const existing = ['r-coffee','r-food','r-taxi','r-mom'].map(id=>entry({id,kind:'terminal_personal_expense',kindBefore:'terminal_personal_expense',date:'2090-02-06'}));
const run = (entries:RefreshEntry[]) => projectReportRefresh({report:report(),entries:[...existing,...entries],now:'2090-03-03T10:00:00.000Z',ledgerDigest:'new',currentMonth:'2090-03',sourceLabel:'Statement refresh 2090-03-03'});

describe('report refresh projection (RRF-03/04)',()=>{
 it('adds new spending by merchant history, ledger category and policy, and leaves the rest unresolved',()=>{
  const {report:r,summary}=run([
   entry({id:'n-coffee',description:'SYNTHETIC CAFE',eur:'-300',minor:'-300'}),
   entry({id:'n-food',description:'SYNTHETIC NEW SHOP',categoryCode:'personal-groceries',categoryName:'Продукти',eur:'-2000',minor:'-2000'}),
   entry({id:'n-fuel',description:'SYNTHETIC FUEL',categoryCode:'personal-fuel',categoryName:'Пальне',date:'2090-03-01',currency:'UAH',minor:'-50000',eur:'-1100'}),
   entry({id:'n-odd',description:'SYNTHETIC ODD',eur:'-700',minor:'-700'}),
  ]);
  const by=(id:string)=>r.rows.find(x=>x.id===id)!;
  expect([by('n-coffee').group,by('n-food').group,by('n-fuel').group,by('n-odd').group]).toEqual(['Кава','Продукти','Авто','Інше']);
  expect(by('n-odd').unresolved).toBe(true);expect(by('n-fuel')).toMatchObject({eur:1100,nativeEur:1100,nativeMinor:'-50000',currency:'UAH',originalCategory:'Пальне'});
  expect(by('n-coffee').sourceRefs).toEqual([{source:'canonical_statement',ledgerEntryId:'n-coffee',sourceRecordId:'src',parser:'synthetic@1',row:1}]);
  expect(summary.rows).toMatchObject({merchantHistory:1,category:2,unresolved:1});
  const feb=r.months.find(m=>m.month==='2090-02')!,mar=r.months.find(m=>m.month==='2090-03')!;
  expect(feb).toMatchObject({grossSpending:4500+300+2000+700,netSpending:4500+300+2000+700,unknown:700});
  expect(mar).toMatchObject({grossSpending:1100,partial:true,fx:null,income:0});
  expect(summary.monthsCreated).toEqual(['2090-03']);expect(r.coverage).toEqual({start:'2090-01-01',end:'2090-03-01',generatedAt:'2090-03-03T10:00:00.000Z'});
  expect(r.ledgerDigest).toBe('new');expect(r.sources).toEqual([{name:'Statement refresh 2090-03-03',sha256:'a'.repeat(64)}]);
 });
 it('follows the owner\'s row corrections in merchant history and skips rows the owner excluded (RRF-03)',()=>{
  const entries=[...existing,entry({id:'n-food',description:'SYNTHETIC MARKET',eur:'-100',minor:'-100'}),entry({id:'n-coffee',description:'SYNTHETIC CAFE',categoryCode:'personal-groceries',categoryName:'Продукти',eur:'-100',minor:'-100'})];
  const corrected=projectReportRefresh({report:report(),overrides:{'r-food':{category:'Покупки',excluded:false},'r-coffee':{category:'Кава',excluded:true}},entries,now:'2090-03-03T10:00:00.000Z',ledgerDigest:'new',currentMonth:'2090-03',sourceLabel:'Statement refresh 2090-03-03'});
  const by=(id:string)=>corrected.report.rows.find(x=>x.id===id)!;
  expect([by('n-food').group,by('n-coffee').group]).toEqual(['Покупки','Продукти']);
  expect(corrected.summary.rows).toMatchObject({merchantHistory:1,category:1});
  expect(run(entries.slice(existing.length)).report.rows.find(x=>x.id==='n-food')!.group).toBe('Продукти');
 });
 it('keeps existing rows and untouched months byte-identical and does not mutate its input',()=>{
  const input=report(),copy=JSON.stringify(input);
  const {report:r}=projectReportRefresh({report:input,entries:[...existing,entry({id:'n',date:'2090-02-21'})],now:'2090-03-03',ledgerDigest:'new',currentMonth:'2090-03',sourceLabel:'S'});
  expect(JSON.stringify(input)).toBe(copy);expect(r.rows.slice(0,4)).toEqual(input.rows);
  expect(r.months.find(m=>m.month==='2090-01')).toEqual(input.months.find(m=>m.month==='2090-01'));
 });
 it('marks unknown transfers and payments to unknown people as unknown purpose outside spending',()=>{
  const {report:r,summary}=run([
   entry({id:'n-unlinked',kind:'unlinked_transfer_out',eur:'-5000',minor:'-5000'}),
   entry({id:'n-person',description:'SYNTHETIC PERSON B',categoryCode:'personal-p2p',categoryName:'Перекази людям',eur:'-3000',minor:'-3000'}),
   entry({id:'n-mom',description:'SYNTHETIC PERSON A',categoryCode:'personal-p2p',categoryName:'Перекази людям',eur:'-20000',minor:'-20000'}),
  ]);
  for(const id of ['n-unlinked','n-person'])expect(r.rows.find(x=>x.id===id)).toMatchObject({group:'Призначення не з’ясоване',excluded:true,unresolved:true});
  expect(r.rows.find(x=>x.id==='n-mom')).toMatchObject({group:'Допомога мамі',excluded:false});
  expect(r.months.find(m=>m.month==='2090-02')).toMatchObject({unknown:8000,grossSpending:4500+20000});expect(summary.rows.unknownTransfer).toBe(2);
 });
 it('ignores transfers, FX, credits, older entries and business accounts as rows',()=>{
  const {report:r,summary}=run([
   entry({id:'t',kind:'transfer_out'}),entry({id:'f',kind:'fx_buy'}),entry({id:'c',kind:'personal_income',direction:'credit',minor:'1000',eur:'1000'}),
   entry({id:'old',date:'2090-02-01'}),entry({id:'other',accountId:'unseen'}),entry({id:'fop',scope:'SOLE_PROPRIETOR',accountId:'fop',kind:'business_expense'}),
  ]);
  expect(r.rows).toHaveLength(4);expect(summary.ignored).toEqual({transfer_out:1,fx_buy:1,personal_income:1});expect(summary.olderUnrepresented).toBe(2);
 });
 it('adds income, taxes and fees only for entries classified by this refresh',()=>{
  const fop={scope:'SOLE_PROPRIETOR',accountId:'fop'};
  const {report:r,summary}=run([
   entry({...fop,id:'inc',kind:'business_income',direction:'credit',minor:'90000',eur:'90000',date:'2090-02-15'}),
   entry({...fop,id:'inc-old',kind:'business_income',kindBefore:'business_income',direction:'credit',minor:'1',eur:'1',date:'2090-02-01'}),
   entry({...fop,id:'tax',kind:'tax',eur:'-4000',minor:'-4000',description:'SYNTHETIC single tax'}),
   entry({...fop,id:'old-tax',kind:'tax',eur:'-5000',minor:'-5000',date:'2090-01-15'}),
   entry({id:'fee',kind:'explicit_fee',eur:'-50',minor:'-50'}),entry({id:'leg-fee',kind:'explicit_fee',eur:'-60',minor:'-60',movementLeg:true}),
  ]);
  expect(r.months.find(m=>m.month==='2090-02')).toMatchObject({income:90000,tax:4000,bank:50});
  expect(r.months.find(m=>m.month==='2090-01')).toEqual(report().months[0]);
  expect(r.costRows.slice(1)).toEqual([{date:'2090-02-20',eur:4000,kind:'tax',label:'SYNTHETIC single tax',sourceId:'tax'},{date:'2090-02-20',eur:50,kind:'bank',label:'synthbank · Комісія',sourceId:'fee'}]);
  expect(summary).toMatchObject({income:1,tax:1,fees:1,olderUnclassified:1});
 });
 it('projects linked reimbursements and is idempotent on a second run',()=>{
  const refund=entry({id:'n-refund',kind:'personal_income',direction:'credit',minor:'200',eur:'200',refundReportRowId:'r-food'});
  const first=run([refund,entry({id:'n-cafe',description:'SYNTHETIC CAFE',eur:'-300'})]);
  expect(first.report.rows.find(x=>x.id==='n-refund')).toMatchObject({eur:-200,group:'Продукти',purchaseId:'r-food'});
  expect(first.report.months.find(m=>m.month==='2090-02')!.grossSpending).toBe(4500+300-200);
  const settled=[...existing,refund,entry({id:'n-cafe',description:'SYNTHETIC CAFE',eur:'-300'})].map(e=>({...e,kindBefore:e.kind}));
  const second=projectReportRefresh({report:first.report,entries:settled,now:'2090-03-04',ledgerDigest:'new',currentMonth:'2090-03',sourceLabel:'S'});
  expect(second.report.rows).toEqual(first.report.rows);expect(second.report.months).toEqual(first.report.months);expect(second.summary.monthsTouched).toEqual([]);
 });
 it('uses rows bound through sourceRefs for the account cutoff',()=>{
  const base=report();base.rows.push({id:'zen-statement-row',date:'2090-02-25',eur:100,group:'Кава',homeGroup:'Кава',description:'SYNTHETIC ZEN',provider:'zen',source:'zen_statement',sourceRefs:[{ledgerEntryId:'z-bound'}],excluded:false,unresolved:false});base.months[1]!.grossSpending+=100;base.months[1]!.netSpending+=100;
  const zen=(id:string,date:string)=>entry({id,accountId:'zen-card',provider:'zen',date,kindBefore:id==='z-bound'?'terminal_personal_expense':'unclassified'});
  const {report:r,summary}=projectReportRefresh({report:base,entries:[...existing,zen('z-bound','2090-02-25'),zen('z-inside','2090-02-24'),zen('z-after','2090-02-26')],now:'2090-03-03',ledgerDigest:'new',currentMonth:'2090-03',sourceLabel:'S'});
  expect(r.rows.map(x=>x.id)).toContain('z-after');expect(r.rows.map(x=>x.id)).not.toContain('z-inside');expect(summary.olderUnrepresented).toBe(1);
 });
 it('refuses a spending entry without an EUR value',()=>{
  expect(()=>run([entry({id:'n',currency:'UAH',eur:null})])).toThrow('RRF_VALUATION_MISSING');
 });
 it('maps a ledger category by exact report name first, then by policy',()=>{
  const groups=new Set(['Продукти','Авто']);
  expect(groupForCategory(groups,'personal-groceries','Продукти')).toBe('Продукти');
  expect(groupForCategory(groups,'personal-parking','Паркування')).toBe('Авто');
  expect(groupForCategory(groups,'personal-dining','Кафе')).toBeUndefined();
 });
});
