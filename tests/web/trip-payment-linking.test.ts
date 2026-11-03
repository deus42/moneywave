import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,expect,it} from 'vitest';
const source=readFileSync('src/web/app.js','utf8');
const picker=source.slice(source.indexOf('function collectionLinkCandidates('),source.indexOf('function renderLinks('));
const c={id:'synthetic-trip',kind:'trip',start:'2090-06-10',end:'2090-06-14',rowIds:['early'],payments:[] as {linkedRowId:string}[]};
const rows=[['early','2090-02-01','SYNTHETIC Booking'],['during','2090-06-11','SYNTHETIC Meal'],['late','2090-08-01','SYNTHETIC Refund'],['occupied','2090-06-12','SYNTHETIC Ticket']].map(([id,date,description])=>({id,date,description,provider:'synthetic',source:'synthetic',eur:id==='late'?-200:1000,excluded:false}));
function candidates(collection=c,search='',scope='dates',selected=['early'],extra:object[]=[]){return runInNewContext(picker+'\ncollectionLinkCandidates(rows,collections,c,new Set(selected),search,scope)',{rows:[...rows,...extra],collections:[c,{id:'other',kind:'event',name:'SYNTHETIC other',rowIds:['occupied']},{id:'purchase',kind:'purchase',name:'SYNTHETIC purchase',rowIds:['during']}],c:collection,selected,search,scope,prettyProvider:()=> 'SYNTHETIC bank'}) as {id:string;linkReason:string}[];}
describe('COL-07 existing payment picker',()=>{
 it('suggests dates while retaining early selections, without selecting suggestions',()=>{
  expect(candidates().map(r=>r.id)).toEqual(['early','occupied','during']);
  expect(candidates().find(r=>r.id==='occupied')?.linkReason).toContain('SYNTHETIC other');
  expect(candidates().find(r=>r.id==='during')?.linkReason).toBe('');
  expect(c.rowIds).toEqual(['early']);
 });
 it('refreshes date suggestions and searches pre-trip bookings and late refunds across all history',()=>{
  expect(candidates({...c,start:'2090-08-01',end:'2090-08-02'}).map(r=>r.id)).toEqual(['early','late']);
  expect(candidates(c,'  refund  ').map(r=>r.id)).toEqual(['early','late']);
  expect(candidates(c,'Booking','dates',[]).map(r=>r.id)).toEqual(['early']);
  expect(candidates(c,'','all',[])).toHaveLength(4);
  expect(candidates(c,'SYNTHETIC bank','dates',[])).toHaveLength(4);
 });
 it('excludes manual, cash, split and unresolved records; pins linked worksheet evidence',()=>{
  // A regular cash occurrence counts in the budget (CSH-07) but is still no linkable bank payment.
  const extra=['user','cash','recurring','split','pending','excluded'].map(id=>({...rows[1],id:id==='cash'?'cash:synthetic':id==='recurring'?'cash-recurring:synthetic:2090-06':id,source:id==='user'?'user':'synthetic',splitParent:id==='split',unresolved:id==='pending',excluded:id==='excluded'}));
  expect(candidates(c,'','all',[],extra)).toHaveLength(4);
  expect(candidates({...c,payments:[{linkedRowId:'early'}]} as typeof c)[0].linkReason).toContain('джерело');
 });
 it('routes trip add to existing links and wires immediate date and atomic operation saves',()=>{
  const page=source.slice(source.indexOf('function tripPage('),source.indexOf('function collectionBudgetCard('));
  expect(page).toContain('data-link-payments=');expect(page).not.toContain('data-payment=');
  expect(source).toContain("['start','end'].includes(event.target.name)");
  expect(source).toContain("...(data.has('tripId')?{tripId:data.get('tripId')||null}:{})");
  expect(source).toContain('categoryOptions(override?.category??r.baseCategory??r.homeGroup??r.group)');
 });
});
