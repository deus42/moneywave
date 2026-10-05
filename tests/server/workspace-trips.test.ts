import { describe, expect, it } from 'vitest';
import { annualComparison, changeState, collectionSchema, collectionTotals, effectiveRows, initialState, reportSchema, reportingCoverage, summary } from '@/server/workspace/model';

const fixture = () => reportSchema.parse({
 version:2, coverage:{start:'2090-01-01',end:'2090-03-31',generatedAt:'2090-04-01'}, ledgerDigest:'synthetic',sources:[],plan:{'Відпустки та подорожі':20000},
 rows:[
  {id:'synthetic-flight',date:'2090-01-03',eur:12300,nativeEur:12000,group:'Транспорт',description:'SYNTHETIC flight',provider:'SYNTHETIC bank',source:'synthetic',spendingType:'transport'},
  {id:'synthetic-refund',date:'2090-03-05',eur:-4000,nativeMinor:'4000',currency:'EUR',purchaseId:'synthetic-flight',group:'Транспорт',description:'SYNTHETIC recovery',provider:'SYNTHETIC bank',source:'synthetic'},
  {id:'synthetic-history',date:'2089-06-11',eur:9000,nativeEur:8800,reportingScope:'trip_only',group:'Їжа',description:'SYNTHETIC historical meal',provider:'SYNTHETIC bank',source:'synthetic'},
 ], months:[
  {month:'2090-01',income:50000,tax:0,bank:0,netSpending:12300,grossSpending:12300,partial:false},
  {month:'2090-02',income:50000,tax:0,bank:0,netSpending:0,grossSpending:0,partial:false},
  {month:'2090-03',income:50000,tax:0,bank:0,netSpending:-4000,grossSpending:-4000,partial:false},
 ],collections:[{id:'synthetic-trip',kind:'trip',name:'SYNTHETIC trip',start:'2090-02-10',end:'2090-02-13',budget:20000,rowIds:['synthetic-flight','synthetic-refund'],payments:[
  {id:'synthetic-cash',date:'2090-02',eur:1700,description:'SYNTHETIC cash meal',spendingType:'food',sourceRefs:[{source:'synthetic sheet',row:7}]},
  {id:'synthetic-other',date:'2090-02-11',eur:5000,description:'SYNTHETIC companion payment',payer:'other',payerName:'SYNTHETIC companion'},
  {id:'synthetic-hold',date:'2090-02-11',eur:6000,description:'SYNTHETIC rental hold',disposition:'deposit'},
  {id:'synthetic-sheet-link',date:'2090-01-03',eur:11900,description:'SYNTHETIC rounded sheet flight',linkedRowId:'synthetic-flight',spendingType:'transport'},
 ]}],
});

describe('trip costs, manual evidence and coverage',()=>{
 it('uses purchase EUR for trips, settlement EUR for cashflow, and counts recoveries once',()=>{
  const report=fixture(),state=initialState(report),rows=effectiveRows(report,state);
  const total=collectionTotals(state.collections[0],rows);
  expect(total).toMatchObject({paid:13700,recovered:4000,net:9700,bankNet:10000,count:3,estimatedCount:0});
  expect(summary(report,state,'2090').net).toBe(10000);
  expect(summary(report,state,'2090-01').net).toBe(12300);
  expect(summary(report,state,'2090-02').net).toBe(1700);
  expect(summary(report,state,'2090-03').net).toBe(-4000);
  expect(summary(report,state,'2090').income).toBe(150000);
 });
 it('excludes companion payments, deposits and linked worksheet duplicates from own spending',()=>{
  const report=fixture(),state=initialState(report),rows=effectiveRows(report,state);
  expect(rows.filter(r=>r.collectionId==='synthetic-trip')).toHaveLength(1);
  expect(rows.find(r=>r.id==='user:synthetic-trip:synthetic-cash')?.date).toBe('2090-02');
  expect(collectionTotals(state.collections[0],rows).types).toEqual([{type:'transport',eur:8000},{type:'food',eur:1700}]);
 });
 it('keeps historical trip payments out of income coverage and monthly/yearly comparisons',()=>{
  const report=fixture(),state=initialState(report);
  state.collections.push(collectionSchema.parse({id:'synthetic-old',kind:'trip',name:'SYNTHETIC old trip',start:'2089-06-10',end:'2089-06-12',budget:null,rowIds:['synthetic-history'],payments:[{id:'synthetic-old-cash',date:'2089-06',eur:1000,description:'SYNTHETIC historical cash'}]}));
  expect(reportingCoverage(report,state).coverage).toEqual(report.coverage);
  expect(reportingCoverage(report,state).months).toHaveLength(3);
  expect(summary(report,state,'2089')).toMatchObject({months:[],availableRange:null,rows:[],net:0,plan:0,fx:null});
  expect(summary(report,state,'2089-06')).toMatchObject({months:[],availableRange:null,rows:[]});
  expect(()=>summary(report,state,'2089-05')).toThrow('PERIOD_UNAVAILABLE');
  expect(summary(report,state,'all')).toMatchObject({range:{from:'2089-06-10',to:'2090-03-31'},income:150000,net:10000,plan:60000});
  expect(annualComparison(report,state,{mode:'calendar',year:2090}).previous.net).toBeNull();
  expect(collectionTotals(state.collections[1],effectiveRows(report,state)).net).toBe(9800);
 });
 it('does not invent a day for a month-precision expense in a partial date comparison',()=>{
  const report=fixture(),state=initialState(report);
  const comparison=annualComparison(report,state,{mode:'trailing',asOf:'2090-02-15'});
  expect(comparison.current).toMatchObject({net:null,complete:false,undatedExpenses:true});
 });
 it('keeps the underlying category editable while charging the trip budget',()=>{
  const report=fixture();const state=changeState(report,initialState(report),{action:'row',revision:0,id:'synthetic-flight',category:'Покупки',note:'',excluded:false});
  const rows=effectiveRows(report,state);
  expect(rows.find(r=>r.id==='synthetic-flight')).toMatchObject({group:'Відпустки та подорожі',baseCategory:'Покупки',spendingType:'shopping'});
 });
 it('prevents reused payment identities and dangling bank links',()=>{
  const report=fixture(),state=initialState(report),c=state.collections[0];
  expect(()=>changeState(report,state,{action:'collection',revision:0,collection:{...c,payments:[c.payments![0],c.payments![0]]}})).toThrow('PAYMENT_ID_DUPLICATE');
  expect(()=>changeState(report,state,{action:'collection',revision:0,collection:{...c,payments:[{id:'synthetic-bad',date:'2090-02',eur:2000,description:'SYNTHETIC missing bank link',linkedRowId:'absent'}]}})).toThrow('PAYMENT_LINK_INVALID');
 });
 it('labels non-EUR fallback estimates and leaves purchase collection valuation unchanged',()=>{
  const report=fixture(),state=initialState(report);
  delete report.rows[0].nativeEur;
  const rows=effectiveRows(report,state),trip=state.collections[0];
  expect(collectionTotals(trip,rows)).toMatchObject({estimatedCount:1,net:10000});
  report.rows[0].nativeEur=12000;
  expect(collectionTotals({...trip,kind:'purchase'},effectiveRows(report,state)).net).toBe(10000);
 });
 it('reads version-one collections and their legacy manual payment without duplicating it',()=>{
  const report=fixture();report.version=1;
  report.collections=[collectionSchema.parse({id:'synthetic-legacy',kind:'purchase',name:'SYNTHETIC legacy',start:'2090-02-01',end:'2090-02-01',budget:null,rowIds:[],manualPayment:{date:'2090-02-01',eur:2500}})];
  const state=initialState(report);
  expect(collectionTotals(state.collections[0],effectiveRows(report,state)).net).toBe(2500);
 });
});


describe('COL-07 operation trip assignment',()=>{
 const edit=(tripId:string|null)=>({action:'row' as const,revision:0,id:'synthetic-history',category:'Їжа',name:'SYNTHETIC edited meal',note:'SYNTHETIC note',excluded:false,tripId});
 it('links outside dates, reassigns and removes atomically while preserving purchases and source money',()=>{
  const report=fixture(),before=structuredClone(report),state=initialState(report);
  state.collections.push(collectionSchema.parse({id:'synthetic-purchase',kind:'purchase',name:'SYNTHETIC purchase',start:'2089-06-11',end:'2089-06-11',budget:null,rowIds:['synthetic-history']}));
  state.collections.push(collectionSchema.parse({id:'synthetic-event',kind:'event',name:'SYNTHETIC event',start:'2090-12-01',end:'2090-12-02',budget:null,rowIds:[]}));
  const linked=changeState(report,state,edit('synthetic-trip'));
  expect(linked.collections[0].rowIds).toContain('synthetic-history');
  expect(linked.overrides['synthetic-history'].name).toBe('SYNTHETIC edited meal');
  const moved=changeState(report,linked,edit('synthetic-event'));
  expect(moved.collections.find(c=>c.id==='synthetic-trip')?.rowIds).not.toContain('synthetic-history');
  expect(moved.collections.find(c=>c.id==='synthetic-event')?.rowIds).toEqual(['synthetic-history']);
  expect(moved.collections.find(c=>c.id==='synthetic-purchase')?.rowIds).toEqual(['synthetic-history']);
  const removed=changeState(report,moved,edit(null));
  expect(removed.collections.filter(c=>c.kind!=='purchase').some(c=>c.rowIds.includes('synthetic-history'))).toBe(false);
  expect(summary(report,linked,'2090').net).toBe(summary(report,state,'2090').net);
  expect(report).toEqual(before);expect(state.overrides).toEqual({});
 });
 it('rejects missing, purchase, excluded and duplicate manual assignments without mutating input',()=>{
  const report=fixture(),state=initialState(report),before=structuredClone(state);
  expect(()=>changeState(report,state,edit('missing'))).toThrow('COLLECTION_NOT_FOUND');
  expect(()=>changeState(report,state,{...edit('synthetic-trip'),excluded:true})).toThrow('LINK_INELIGIBLE');
  state.collections.push(collectionSchema.parse({id:'synthetic-purchase-target',kind:'purchase',name:'SYNTHETIC purchase',start:'2090-01-01',end:'2090-01-01',budget:null,rowIds:[]}));
  expect(()=>changeState(report,state,edit('synthetic-purchase-target'))).toThrow('COLLECTION_NOT_FOUND');
  report.rows.find(r=>r.id==='synthetic-history')!.unresolved=true;
  expect(()=>changeState(report,state,edit('synthetic-trip'))).toThrow('LINK_INELIGIBLE');
  report.rows.find(r=>r.id==='synthetic-history')!.unresolved=false;
  state.collections.push(collectionSchema.parse({id:'manual',kind:'trip',name:'SYNTHETIC manual',start:'2090-01-01',end:'2090-01-01',budget:null,rowIds:[],manualPayment:{date:'2090-01-01',eur:100}}));
  expect(()=>changeState(report,state,edit('manual'))).toThrow('MANUAL_PAYMENT_WITH_BANK_DEBIT');
  expect(state.overrides).toEqual(before.overrides);
 });
 it('keeps linked worksheet evidence pinned and preserves trip links for old row edits',()=>{
  const report=fixture(),state=initialState(report);
  expect(()=>changeState(report,state,{...edit(null),id:'synthetic-flight'})).toThrow('PAYMENT_LINK_LOCKED');
  const unchanged=changeState(report,state,{action:'row',revision:0,id:'synthetic-flight',category:'Транспорт',note:'',excluded:false});
  expect(unchanged.collections).toEqual(state.collections);
 });
});
