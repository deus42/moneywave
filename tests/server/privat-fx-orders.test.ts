import {describe,it,expect,beforeEach,afterEach} from 'vitest';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openEncryptedDatabase,type EncryptedDatabase} from '@/server/db/database';
import {applyMigrations} from '@/server/db/migrations';
import {matchPrivatFxOrders,resolvePrivatFxOrder} from '@/server/reconciliation/privat-fx-orders';
import type {ParsedFopJournal} from '@/server/import/privat-fop';
const order=(row:number):ParsedFopJournal['rows'][number]=>({sourceRowNumber:row,hasFormula:false,sourceNumber:'SYNTHETIC',conductedAt:null,amount:'123.00',currency:'USD',senderAccount:'SYNTHETIC_USD',senderName:'SYNTHETIC',recipientAccount:'SYNTHETIC_UAH',recipientName:'SYNTHETIC',purpose:'Продаж валюти',status:'Сплачено',createdAt:null,valueDate:null});
const settlement=(row:number)=>({...order(row),conductedAt:'2090-02-03T00:00:00',amount:'4920.00',currency:'UAH',senderAccount:'SYNTHETIC_BANK',purpose:'Гривнi вiд продажу 123 USD по курсу 40',status:'Отримано'});
describe('original FX journal matching',()=>{
 it('resolves repeated amounts through unique adjacent pair assignment in either row order',()=>{
  const {matches,unresolved}=matchPrivatFxOrders([settlement(2),order(3),settlement(4),order(5)]);
  expect(unresolved).toEqual([]);expect(matches.map(x=>[x.order.sourceRowNumber,x.settlement.sourceRowNumber]).sort()).toEqual([[3,2],[5,4]]);
 });
 it('refuses non-adjacent, wrong-account and ambiguous evidence',()=>{
  expect(matchPrivatFxOrders([order(2),settlement(4)]).matches).toHaveLength(0);
  expect(matchPrivatFxOrders([order(2),{...settlement(3),recipientAccount:'OTHER'}]).matches).toHaveLength(0);
  expect(matchPrivatFxOrders([settlement(2),order(3),settlement(4)]).matches).toHaveLength(0);
  expect(matchPrivatFxOrders([order(2),settlement(3),order(4)]).matches).toHaveLength(0);
 });
});
let db:EncryptedDatabase,dir:string;
beforeEach(async()=>{
 dir=await mkdtemp(join(tmpdir(),'synthetic-fx-order-'));db=await openEncryptedDatabase(join(dir,'test.db'),Buffer.alloc(32,11));await applyMigrations(db);
 await db.run("INSERT INTO providers(id,code,display_name) VALUES('p','privatbank','SYNTHETIC')");
 for(const currency of ['USD','UAH'])await db.run("INSERT INTO accounts(id,provider_id,owner_scope,account_type,currency,display_name) VALUES(?,'p','SOLE_PROPRIETOR','bank',?,'SYNTHETIC')",[currency,currency]);
 await db.run("INSERT INTO import_artifacts(id,sha256,encrypted_bytes,size_bytes,parser_kind,parser_version) VALUES('artifact',?,x'01',1,'privat_fop_journal','synthetic')",['1'.repeat(64)]);
 await db.run("INSERT INTO import_batches(id,artifact_id,status,row_count,posted_count,non_posted_count,unresolved_count,rejected_count) VALUES('batch','artifact','committed',2,1,0,1,0)");
 for(const [id,row,state] of [['order',2,'unresolved'],['settlement',3,'posted']])await db.run("INSERT INTO source_records(id,batch_id,source_row_number,dedupe_fingerprint,row_state) VALUES(?,'batch',?,?,?)",[id,row,String(row).repeat(64),state]);
 for(const [id,currency,minor,direction] of [['d','USD','-12300','debit'],['c','UAH','12300','credit']])await db.run("INSERT INTO unresolved_observations(id,source_record_id,position,account_id,amount_minor,currency,direction) VALUES(?,'order',?,?,CAST(? AS INTEGER),'USD',?)",[id,id==='d'?0:1,currency,minor,direction]);
 await db.run("INSERT INTO ledger_entries(id,account_id,amount_minor,currency,direction,occurred_at,entry_kind) VALUES('proceeds','UAH',492000,'UAH','credit','2090-02-03T00:00:00','fx_buy')");
 await db.run("INSERT INTO transaction_evidence(id,ledger_entry_id,source_record_id,observed_amount_minor,observed_currency,observed_direction) VALUES('te','proceeds','settlement',492000,'UAH','credit')");
 await db.run("INSERT INTO movement_groups(id,status,evidence_kind) VALUES('g','reconciled','provider_fx_description')");
 await db.run("INSERT INTO movement_legs(id,movement_group_id,ledger_entry_id,leg_kind,position) VALUES('l','g','proceeds','fx_buy',0)");
 await db.run("INSERT INTO fx_conversions(id,movement_group_id,sold_amount_minor,sold_currency,received_amount_minor,received_currency,executed_rate_text,formula_version) VALUES('f','g',12300,'USD',492000,'UAH','40','synthetic')");
});
afterEach(async()=>{await db.close();await rm(dir,{recursive:true,force:true});});
it('adds only the debit, retaining the foreign-credit observation as conversion evidence',async()=>{
 await db.transaction(()=>resolvePrivatFxOrder(db,{sourceId:'order',proceedsId:'proceeds'}));
 const entries=await db.all<{account:string;currency:string;minor:string}>('SELECT account_id AS account,currency,CAST(amount_minor AS TEXT) AS minor FROM ledger_entries ORDER BY amount_minor');
 expect(entries).toEqual([{account:'USD',currency:'USD',minor:'-12300'},{account:'UAH',currency:'UAH',minor:'492000'}]);
 expect(await db.get('SELECT resolved_ledger_entry_id AS entry FROM unresolved_observations WHERE id=\'c\'')).toEqual({entry:'proceeds'});
 expect((await db.get<{metadata:string}>('SELECT source_metadata_json AS metadata FROM source_records WHERE id=\'order\''))?.metadata).toContain('waveOriginalDateMissing');
 await expect(db.transaction(()=>resolvePrivatFxOrder(db,{sourceId:'order',proceedsId:'proceeds'}))).rejects.toThrow('FX_ORDER_NOT_PENDING');
 expect(await db.get('SELECT count(*) AS n FROM ledger_entries')).toEqual({n:2});
});
it('rolls back when the sold amount does not match',async()=>{
 await db.run('UPDATE fx_conversions SET sold_amount_minor=12301');
 await expect(db.transaction(()=>resolvePrivatFxOrder(db,{sourceId:'order',proceedsId:'proceeds'}))).rejects.toThrow('FX_ORDER_PROCEEDS_CONFLICT');
 expect(await db.get('SELECT count(*) AS n FROM ledger_entries')).toEqual({n:1});
 expect(await db.get("SELECT count(*) AS n FROM unresolved_observations WHERE status='pending'")).toEqual({n:2});
});
