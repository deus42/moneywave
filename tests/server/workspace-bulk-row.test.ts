import {afterEach,beforeEach,describe,expect,it} from 'vitest';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openEncryptedDatabase,type EncryptedDatabase} from '@/server/db/database';
import {applyMigrations} from '@/server/db/migrations';
import {WorkspaceStore,ledgerFingerprint} from '@/server/workspace/store';
import {changeState,effectiveRows,initialState,mutationSchema,reportSchema} from '@/server/workspace/model';

// UIP-11 (MW-062): one atomic, undoable edit of several operations. Synthetic rows only.
const fixture=()=>reportSchema.parse({version:2,coverage:{start:'2090-01-01',end:'2090-01-31',generatedAt:'2090-02-01'},ledgerDigest:'synthetic',sources:[],plan:{'Подарунки':20000,'Їжа':30000},
 rows:[
  {id:'synthetic-a',date:'2090-01-10',eur:12000,group:'Подарунки',description:'SYNTHETIC shop A',provider:'SYNTHETIC bank',source:'synthetic'},
  {id:'synthetic-b',date:'2090-01-11',eur:3000,group:'Подарунки',description:'SYNTHETIC shop B',provider:'SYNTHETIC bank',source:'synthetic'},
  {id:'synthetic-refund',date:'2090-01-12',eur:-1000,group:'Подарунки',description:'SYNTHETIC refund A',provider:'SYNTHETIC bank',source:'synthetic',purchaseId:'synthetic-a'},
  {id:'synthetic-transfer',date:'2090-01-13',eur:5000,group:'Перекази',description:'SYNTHETIC own transfer',provider:'SYNTHETIC bank',source:'synthetic',excluded:true},
 ],
 months:[{month:'2090-01',income:50000,tax:0,bank:0,netSpending:14000,grossSpending:14000,partial:false}],
 collections:[{id:'synthetic-trip',kind:'trip',name:'SYNTHETIC trip',start:'2090-01-09',end:'2090-01-14',budget:null,rowIds:[]}]});

describe('bulk operation edit (UIP-11)',()=>{
 let root:string,db:EncryptedDatabase,store:WorkspaceStore;
 beforeEach(async()=>{root=await mkdtemp(join(tmpdir(),'moneywave-bulk-synthetic-'));db=await openEncryptedDatabase(join(root,'test.db'),Buffer.alloc(32,87));await applyMigrations(db);store=new WorkspaceStore(db);await store.seed(fixture());});
 afterEach(async()=>{await db.close();await rm(root,{recursive:true,force:true});});

 it('changes the category of every row in one revision, keeps names and notes, and one undo restores all',async()=>{
  await store.mutate({action:'row',revision:0,id:'synthetic-b',category:'Подарунки',name:'SYNTHETIC renamed B',note:'SYNTHETIC note',excluded:false});
  const before=await store.read(),fingerprint=await ledgerFingerprint(db);
  expect(await store.mutate({action:'bulkRow',revision:1,ids:['synthetic-a','synthetic-b'],category:'Їжа'})).toEqual({revision:2});
  let w=await store.read();
  expect(w.state.overrides['synthetic-a']).toEqual({category:'Їжа',note:'',excluded:false});
  expect(w.state.overrides['synthetic-b']).toEqual({category:'Їжа',name:'SYNTHETIC renamed B',note:'SYNTHETIC note',excluded:false});
  // The linked reimbursement follows its purchase, exactly as a single-row edit.
  expect(w.state.overrides['synthetic-refund']).toMatchObject({category:'Їжа',excluded:false,operationType:'expense'});
  const rows=effectiveRows(w.report,w.state);
  expect(rows.find(r=>r.id==='synthetic-b')).toMatchObject({group:'Їжа',description:'SYNTHETIC renamed B'});
  expect(rows.find(r=>r.id==='synthetic-a')).toMatchObject({group:'Їжа',description:'SYNTHETIC shop A'});
  expect((await store.history())[0]).toMatchObject({revision:2,action:'bulkRow'});
  expect(await ledgerFingerprint(db)).toBe(fingerprint);
  await store.mutate({action:'undo',revision:2});w=await store.read();
  expect(w.state).toEqual(before.state);
 });

 it('links and unlinks several rows to a trip atomically without touching their categories',async()=>{
  await store.mutate({action:'bulkRow',revision:0,ids:['synthetic-a','synthetic-b'],tripId:'synthetic-trip'});
  let w=await store.read();
  expect(w.state.collections[0].rowIds).toEqual(['synthetic-a','synthetic-b']);
  expect(w.state.overrides).toEqual({});
  await store.mutate({action:'bulkRow',revision:1,ids:['synthetic-a','synthetic-b'],tripId:null});
  w=await store.read();expect(w.state.collections[0].rowIds).toEqual([]);expect(w.state.overrides).toEqual({});
 });

 it('aborts the whole edit when one row is invalid and stores nothing',async()=>{
  const before=await store.read();
  await expect(store.mutate({action:'bulkRow',revision:0,ids:['synthetic-a','synthetic-missing'],category:'Їжа'})).rejects.toThrow('ROW_NOT_FOUND');
  await expect(store.mutate({action:'bulkRow',revision:0,ids:['synthetic-a','synthetic-transfer'],tripId:'synthetic-trip'})).rejects.toThrow('LINK_INELIGIBLE');
  await expect(store.mutate({action:'bulkRow',revision:0,ids:['synthetic-a'],tripId:'synthetic-absent'})).rejects.toThrow('COLLECTION_NOT_FOUND');
  const after=await store.read();
  expect(after.revision).toBe(0);expect(after.state).toEqual(before.state);
  expect(await store.history()).toHaveLength(before.revision);
 });

 it('switches rows out of and back into spending with consistent operation types',()=>{
  const report=fixture();let state=initialState(report);
  state=changeState(report,state,{action:'bulkRow',revision:0,ids:['synthetic-a','synthetic-b'],excluded:true});
  expect(state.overrides['synthetic-a']).toMatchObject({excluded:true,operationType:'excluded',category:'Подарунки'});
  state=changeState(report,state,{action:'bulkRow',revision:0,ids:['synthetic-a','synthetic-b'],excluded:false});
  expect(effectiveRows(report,state).find(r=>r.id==='synthetic-b')).toMatchObject({excluded:false,operationType:'expense'});
 });

 it('does not recategorize reimbursements on a trip-only edit and preserves legacy FX on a repeated exclusion',()=>{
  const report=fixture();let state=initialState(report);
  state=changeState(report,state,{action:'row',revision:0,id:'synthetic-refund',category:'Їжа',note:'SYNTHETIC distinct category',excluded:false});
  state=changeState(report,state,{action:'row',revision:1,id:'synthetic-transfer',category:'Купівля валюти',note:'',excluded:true});
  const before=structuredClone(state.overrides);
  state=changeState(report,state,{action:'bulkRow',revision:2,ids:['synthetic-a','synthetic-b'],tripId:'synthetic-trip'});
  expect(state.overrides).toEqual(before);
  state=changeState(report,state,{action:'bulkRow',revision:3,ids:['synthetic-transfer'],excluded:true});
  expect(effectiveRows(report,state).find(r=>r.id==='synthetic-transfer')?.operationType).toBe('fx');
 });

 it('rejects reserved correction keys inherited from linked report rows without changing the input state',()=>{
  const report=fixture(),state=initialState(report),before=structuredClone(state);
  report.rows[2].id='constructor';
  expect(()=>changeState(report,state,{action:'bulkRow',revision:0,ids:['synthetic-a'],category:'Їжа'})).toThrow('ID_INVALID');
  expect(state).toEqual(before);
 });

 it('rejects empty, duplicate, oversized and prototype-key requests',()=>{
  const base={action:'bulkRow',revision:0};
  expect(mutationSchema.safeParse({...base,ids:['synthetic-a']}).success).toBe(false);
  expect(mutationSchema.safeParse({...base,ids:[],category:'Їжа'}).success).toBe(false);
  expect(mutationSchema.safeParse({...base,ids:['synthetic-a','synthetic-a'],category:'Їжа'}).success).toBe(false);
  expect(mutationSchema.safeParse({...base,ids:Array.from({length:201},(_,i)=>`synthetic-${i}`),category:'Їжа'}).success).toBe(false);
  for(const key of ['__proto__','constructor','prototype'])expect(mutationSchema.safeParse({...base,ids:[key],category:'Їжа'}).success).toBe(false);
  expect(mutationSchema.safeParse({...base,ids:Array.from({length:200},(_,i)=>`synthetic-${i}`),category:'Їжа'}).success).toBe(true);
 });
});
