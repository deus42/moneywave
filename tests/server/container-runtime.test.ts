import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { openEncryptedDatabase } from '@/server/db/database';
import { CURRENT_SCHEMA_VERSION } from '@/server/db/migrations';
import { openContainerDatabase } from '@/server/workspace/container-runtime';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const directories:string[]=[];
afterEach(async()=>{await Promise.all(directories.splice(0).map(path=>rm(path,{recursive:true,force:true})));});
async function scratch(){const path=await mkdtemp(join(tmpdir(),'moneywave-container-synthetic-'));directories.push(path);return path;}
describe('container key and shared store boundary',()=>{
  it('allows only bounded fixed statement operations and no caller SQL or paths',async()=>{
    const {allowedStatementCommand}=await import(pathToFileURL(resolve('scripts/stage-supervisor.mjs')).href);
    expect(allowedStatementCommand({method:'statementsRead',sql:'',parameters:[]})).toBe(true);
    for(const method of ['statementSave','statementDetect']){
      const command={method,sql:'',parameters:['{"filename":"SYNTHETIC.csv"}',Buffer.from('SYNTHETIC')]};
      expect(allowedStatementCommand(command)).toBe(true);
      for(const change of [{sql:'DELETE FROM accounts'},{parameters:['/private/path']},{parameters:['x'.repeat(4097),Buffer.alloc(1)]},{parameters:['{}',Buffer.alloc(8*1024*1024+1)]},{parameters:['{}','SYNTHETIC']}])expect(allowedStatementCommand({...command,...change})).toBe(false);
    }
    expect(allowedStatementCommand({method:'statementProgress',sql:'',parameters:[]})).toBe(true);
    expect(allowedStatementCommand({method:'statementProcess',sql:'',parameters:['11111111-1111-1111-1111-111111111111']})).toBe(true);
    for(const parameters of [['../private'],[],['11111111-1111-1111-1111-111111111111','path']])expect(allowedStatementCommand({method:'statementProcess',sql:'',parameters})).toBe(false);
    expect(allowedStatementCommand({method:'statementParseArbitrary',sql:'',parameters:[]})).toBe(false);
  });
  it('accepts only fixed public quote operations with no caller URLs, payload or symbols',async()=>{
    const {allowedCryptoCommand}=await import(pathToFileURL(resolve('scripts/stage-supervisor.mjs')).href);
    for(const method of ['investmentReferencesRead','brokerTradesRead','citizenshipAdviceRead','cryptoQuotesRead','cryptoQuotesRefresh','cryptoClosesRefresh','cryptoRefreshBackup','fxQuotesRead','fxQuotesRefresh','indexQuotesRead','indexQuotesRefresh']){
      expect(allowedCryptoCommand({method,sql:'',parameters:[]})).toBe(true);
      expect(allowedCryptoCommand({method,sql:'https://evil.invalid',parameters:[]})).toBe(false);
      expect(allowedCryptoCommand({method,sql:'',parameters:['PRIVATE']})).toBe(false);
    }
    expect(allowedCryptoCommand({method:'investmentReferencesRefresh',sql:'',parameters:[]})).toBe(false);
    expect(allowedCryptoCommand({method:'brokerTradesRefresh',sql:'',parameters:[]})).toBe(false);
    expect(allowedCryptoCommand({method:'citizenshipAdviceWrite',sql:'',parameters:[]})).toBe(false);
    expect(allowedCryptoCommand({method:'fetch',sql:'',parameters:[]})).toBe(false);
    // Daily closes are fixed requests: no caller-chosen symbol, interval or range.
    expect(allowedCryptoCommand({method:'cryptoClosesRefresh',sql:'',parameters:['NEARUSDT']})).toBe(false);
    expect(allowedCryptoCommand({method:'cryptoClosesRead',sql:'',parameters:[]})).toBe(false);
  });
  it('accepts the owner report refresh only as one fixed operation without SQL or parameters (RRF-07)',async()=>{
    const {allowedReportRefreshCommand,allowedQuery}=await import(pathToFileURL(resolve('scripts/stage-supervisor.mjs')).href);
    expect(allowedReportRefreshCommand({method:'reportRefresh',sql:'',parameters:[]})).toBe(true);
    for(const change of [{sql:'UPDATE workspace_state SET revision=0'},{parameters:['--commit']},{parameters:[Buffer.from('SYNTHETIC')]},{parameters:'SYNTHETIC'},{method:'reportRefreshCommit'}])expect(allowedReportRefreshCommand({method:'reportRefresh',sql:'',parameters:[],...change})).toBe(false);
    expect(allowedQuery('reportRefresh','')).toBe(false);
  });
  it('restricts the host query channel to reads, workspace writes and transaction boundaries',async()=>{
    const {allowedQuery}=await import(pathToFileURL(resolve('scripts/stage-supervisor.mjs')).href);
    expect(allowedQuery('get','SELECT * FROM accounts')).toBe(true);
    expect(allowedQuery('run','UPDATE workspace_state SET revision=? WHERE id=1')).toBe(true);
    expect(allowedQuery('run','INSERT INTO workspace_history(revision) VALUES(?)')).toBe(true);
    expect(allowedQuery('exec','BEGIN IMMEDIATE')).toBe(true);
    for(const sql of ['UPDATE ledger_entries SET amount_minor=0','DELETE FROM workspace_state','ATTACH DATABASE x AS other','PRAGMA writable_schema=ON'])for(const method of ['run','exec'])expect(allowedQuery(method,sql)).toBe(false);
  });
  it('never creates a missing database or upgrades an incompatible schema',async()=>{
    const path=join(await scratch(),'synthetic.db'),key=randomBytes(32);
    await expect(openContainerDatabase(path,key)).rejects.toThrow('STAGE_DATABASE_MISSING');
    expect(await stat(path).catch(()=>null)).toBeNull();
    const db=await openEncryptedDatabase(path,key);await db.exec('CREATE TABLE synthetic(value TEXT); PRAGMA user_version=1');await db.close();
    await expect(openContainerDatabase(path,key)).rejects.toThrow('STAGE_SCHEMA_MISMATCH');
    const unchanged=await openEncryptedDatabase(path,key);expect((await unchanged.get<{user_version:number}>('PRAGMA user_version'))?.user_version).toBe(1);await unchanged.close();
  });
  it('keeps the existing journal mode when opening the native host store',async()=>{
    const path=join(await scratch(),'synthetic.db'),key=randomBytes(32),db=await openEncryptedDatabase(path,key);
    await db.exec(`CREATE TABLE synthetic(value TEXT); PRAGMA user_version=${CURRENT_SCHEMA_VERSION}`);await db.close();
    const opened=await openContainerDatabase(path,key);await opened.exec('PRAGMA journal_mode=WAL');await opened.close();
    const retained=await openContainerDatabase(path,key);expect((await retained.get<{journal_mode:string}>('PRAGMA journal_mode'))?.journal_mode).toBe('wal');await retained.close();
  });
});
