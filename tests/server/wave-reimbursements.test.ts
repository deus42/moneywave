import {describe,expect,it} from 'vitest';
import {projectWaveReimbursements,type WaveReimbursementEvidence} from '@/server/workspace/wave-reimbursements';
import {reportSchema} from '@/server/workspace/model';

const report=()=>reportSchema.parse({version:1,coverage:{start:'2099-01-01',end:'2099-02-28',generatedAt:'2099-03-01'},ledgerDigest:'synthetic',sources:[],rows:[{id:'synthetic-purchase',date:'2099-01-10',eur:19000,group:'SYNTHETIC dining',description:'SYNTHETIC purchase',provider:'synthetic-other-bank',source:'ledger',sourceRefs:[],excluded:false,unresolved:false}],months:[],plan:{},collections:[]});
const credit=(extra:Partial<WaveReimbursementEvidence>={}):WaveReimbursementEvidence=>({id:'synthetic-credit',date:'2099-02-11',minor:'170000',currency:'UAH',direction:'credit',eur:'3500',provider:'monobank',sourceId:'synthetic-source',sourceRow:3,parser:'synthetic-bank',refundReportRowId:'synthetic-purchase',...extra});
describe('owner-confirmed native reimbursements',()=>{
 it('projects a partial cross-bank reimbursement once with actual date, valuation and purchase category',()=>{
  const r=report(),original=structuredClone(r.rows[0]),e=credit(),before=structuredClone(e);
  expect(projectWaveReimbursements(r,[e,e])).toBe(1);expect(projectWaveReimbursements(r,[e])).toBe(0);
  expect(r.rows).toHaveLength(2);expect(r.rows[0]).toEqual(original);expect(e).toEqual(before);
  expect(r.rows[1]).toMatchObject({id:e.id,date:e.date,eur:-3500,nativeMinor:'170000',nativeEur:3500,currency:'UAH',provider:'monobank',group:'SYNTHETIC dining',purchaseId:'synthetic-purchase',sourceRefs:[{ledgerEntryId:e.id,sourceRecordId:e.sourceId}]});
  r.rows[1]!.group='SYNTHETIC owner edit';expect(projectWaveReimbursements(r,[e])).toBe(0);expect(r.rows[1]!.group).toBe('SYNTHETIC owner edit');
 });
 it('uses exact EUR minor units without requiring an FX quote',()=>{
  const r=report();projectWaveReimbursements(r,[credit({currency:'EUR',minor:'2700',eur:null,provider:'revolut'})]);expect(r.rows[1]!.eur).toBe(-2700);
 });
 it.each([{eur:null},{direction:'debit'},{refundReportRowId:'absent'},{date:'2099-03-01'},{sourceId:''},{eur:'0'}])('rejects missing or incompatible evidence %j',extra=>{
  const r=report();expect(()=>projectWaveReimbursements(r,[credit(extra)])).toThrow('WAVE_REIMBURSEMENT_LINK_INVALID');expect(r.rows).toHaveLength(1);
 });
 it('rejects a conflicting or duplicate existing projection without changing owner data',()=>{
  const r=report(),e=credit();projectWaveReimbursements(r,[e]);r.rows[1]!.eur--;
  const before=structuredClone(r);expect(()=>projectWaveReimbursements(r,[e])).toThrow('WAVE_REIMBURSEMENT_PROJECTION_CONFLICT');expect(r).toEqual(before);
 });
});
