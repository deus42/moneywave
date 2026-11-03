import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {mkdtemp,rm} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import type {Server} from 'node:http';
import {openEncryptedDatabase,type EncryptedDatabase} from '@/server/db/database';
import {applyMigrations} from '@/server/db/migrations';
import {createVerifiedBackup} from '@/server/db/backup';
import {WorkspaceStore,ledgerFingerprint} from '@/server/workspace/store';
import {reportSchema} from '@/server/workspace/model';
import {createWorkspaceServer} from '@/server/workspace/http';
import {FinanceCenters} from '@/server/read-model/finance-centers';
import {CryptoStore} from '@/server/workspace/crypto';
import {CRYPTO_PAIRS,CRYPTO_QUOTE_URL,cryptoCloseUrl,type CryptoCloses,type CryptoQuotes} from '../../scripts/crypto-market-quotes';
import {fxQuoteUrl,type FxQuotes} from '../../scripts/public-fx-quotes';
import type {NearLedgerSource} from '../../scripts/near-ledger-refresh';
let time=new Date('2090-05-16T12:00:00.000Z');
const now=()=>time;
const fresh:CryptoQuotes={capturedAt:now().toISOString(),sourceUrl:CRYPTO_QUOTE_URL,evidenceSha256:'c'.repeat(64),prices:{NEARUSDT:'3',ETHUSDT:'2500',EURUSDT:'1.25'}};
describe('protected manual price refresh',()=>{
 let nearLedger:NearLedgerSource|null=null,answerAfter=0;
 let dir:string,db:EncryptedDatabase,store:WorkspaceStore,server:Server,origin:string,cookie:string,csrf:string,quotes:CryptoQuotes|null;
 const fx:FxQuotes={capturedAt:now().toISOString(),evidenceSha256:'b'.repeat(64),rates:{USD:{rate:'40',publicationDate:'2090-05-16',sourceUrl:fxQuoteUrl('USD','2090-05-16')},EUR:{rate:'50',publicationDate:'2090-05-16',sourceUrl:fxQuoteUrl('EUR','2090-05-16')}}};
 const indexRefresh=vi.fn(async()=>({updated:6,total:6}));
 const fxRefresh=vi.fn(async()=>fx);
 const refresh=vi.fn(async()=>{quotes=fresh;return fresh;});
 // Daily closes are unavailable unless a test provides them.
 const closesRefresh=vi.fn(async():Promise<CryptoCloses>=>{throw new Error('CRYPTO_CLOSES_UNAVAILABLE');});
 const closesFor=(dates:string[],near:Record<string,string>={}):CryptoCloses=>({capturedAt:now().toISOString(),evidenceSha256:'e'.repeat(64),sources:CRYPTO_PAIRS.map(pair=>({pair,url:cryptoCloseUrl(pair),sha256:'f'.repeat(64)})),days:dates.map(date=>({date,prices:{NEARUSDT:near[date]??'3',ETHUSDT:'2500',EURUSDT:'1.25'}}))});
 const backup=vi.fn(async()=>{await createVerifiedBackup({database:db,key:Buffer.alloc(32,39),destinationPath:join(dir,randomUUID()+'.backup'),reason:'manual'});});
 async function start(){
  server=createWorkspaceServer({store,crypto:new CryptoStore(db,now),backupCryptoRefresh:backup,...(nearLedger?{nearLedger}:{}),...(answerAfter?{refreshAnswerAfterMs:answerAfter}:{}),indexQuotes:{read:async()=>null,refresh:indexRefresh},fxQuotes:{read:async()=>fx,refresh:fxRefresh},cryptoQuotes:{read:async()=>quotes,refresh},cryptoCloses:{refresh:closesRefresh},centers:new FinanceCenters(db,now),now,staticDirectory:resolve('src/web'),sourceCurrent:true});
  await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const address=server.address();if(!address||typeof address==='string')throw new Error('TEST_ADDRESS');origin=`http://127.0.0.1:${address.port}`;
  const home=await fetch(origin);cookie=home.headers.getSetCookie()[0].split(';')[0];csrf=(await(await fetch(origin+'/api/workspace',{headers:{Cookie:cookie}})).json()).csrf;
 }
 beforeEach(async()=>{
  time=new Date('2090-05-16T12:00:00.000Z');backup.mockClear();nearLedger=null;answerAfter=0;
  quotes=null;indexRefresh.mockReset();indexRefresh.mockResolvedValue({updated:6,total:6});refresh.mockClear();closesRefresh.mockClear();fxRefresh.mockReset();fxRefresh.mockResolvedValue(fx);dir=await mkdtemp(join(tmpdir(),'moneywave-crypto-http-'));db=await openEncryptedDatabase(join(dir,'synthetic.db'),Buffer.alloc(32,39));await applyMigrations(db);
  store=new WorkspaceStore(db,now);await store.seed(reportSchema.parse({version:1,coverage:{start:'2090-04-01',end:'2090-05-16',generatedAt:now().toISOString()},ledgerDigest:'synthetic',sources:[],rows:[],months:[{month:'2090-04',income:0,tax:0,bank:0,fx:0,grossSpending:0,netSpending:0,partial:false},{month:'2090-05',income:0,tax:0,bank:0,fx:0,grossSpending:0,netSpending:0,partial:true}],plan:{},collections:[]}));
  const crypto=new CryptoStore(db,now);const observation={chain:'near',account:'synthetic.near',source:'Pikespeak',sourceUrl:'https://pikespeak.ai/account/synthetic.near',observedAt:'2090-05-12T12:00:00.000Z',usdMinor:10000,evidenceSha256:'a'.repeat(64),parts:[{label:'Synthetic NEAR',quantity:'25 NEAR',usdMinor:10000}]};await crypto.save(observation);await crypto.save({...observation,observedAt:'2090-04-12T12:00:00.000Z'});
  await start();
 });
 afterEach(async()=>{await new Promise<void>(r=>server.close(()=>r()));await db.close();await rm(dir,{recursive:true,force:true});});
 const get=async(path:string)=>(await fetch(origin+path,{headers:{Cookie:cookie}})).json();
 const post=(value:unknown={},headers:Record<string,string>={})=>fetch(origin+'/api/crypto/refresh',{method:'POST',headers:{Cookie:cookie,Origin:origin,'Content-Type':'application/json','X-Moneywave-Csrf':csrf,...headers},body:JSON.stringify(value)});
 it('rejects missing session, origin, CSRF and caller-selected input before contacting a provider',async()=>{
  expect((await post({}, {Cookie:''})).status).toBe(401);
  expect((await post({}, {Origin:'https://evil.invalid'})).status).toBe(403);
  expect((await post({}, {'X-Moneywave-Csrf':''})).status).toBe(403);
  expect((await post({url:'https://evil.invalid',symbols:['PRIVATE']})).status).toBe(400);
  expect(refresh).not.toHaveBeenCalled();
  expect(backup).not.toHaveBeenCalled();expect(await store.cryptoQuotes()).toEqual([]);
 });
 it('updates current capital/details/chart once while preserving snapshots, historical selection and workspace',async()=>{
  const state=await store.read(),fingerprint=await ledgerFingerprint(db),observations=await db.all('SELECT * FROM crypto_observations');
  const historical=await get('/api/period?period=2090-04');
  expect((await post()).status).toBe(200);
  const current=await get('/api/period?period=all'),chart=await get('/api/capital-history');
  expect(current.capital).toMatchObject({cryptoMinor:'6000',knownNetMinor:'6000'});
  expect(current.capital.crypto).toHaveLength(1);expect(current.capital.crypto[0]).toMatchObject({market:{refreshed:1},observedAt:'2090-05-12T12:00:00.000Z'});
  expect(chart.at(-1)).toMatchObject({asOf:'2090-05-16',cryptoMinor:'6000'});
  expect((await get('/api/period?period=2090-04')).capital).toEqual(historical.capital);
  expect(await store.read()).toEqual({...state,revision:state.revision+1});expect(await ledgerFingerprint(db)).toBe(fingerprint);expect(await db.all('SELECT * FROM crypto_observations')).toEqual(observations);
  expect(await store.cryptoQuotes()).toEqual([fresh]);expect(backup).toHaveBeenCalledOnce();
 });
 it('brings the NEAR ledger up to date in the same click and reports the base revision of the whole click',async()=>{
  const {revision}=await store.read();await new Promise<void>(r=>server.close(()=>r()));
  nearLedger={refresh:vi.fn(async()=>{await db.run('UPDATE workspace_state SET revision=revision+1 WHERE id=1');return {status:'updated' as const,partial:false,revision:revision+1,previousRevision:revision,events:3,epochs:1};})};
  await start();
  const value=await (await post()).json();
  expect(value).toMatchObject({near:'updated',previousRevision:revision,revision:revision+2});
  expect(nearLedger.refresh).toHaveBeenCalledOnce();expect(await store.cryptoQuotes()).toEqual([fresh]);
  nearLedger=null;
 });
 it('answers a long click with 202, keeps one job and hands its result to the next POST',async()=>{
  await new Promise<void>(r=>server.close(()=>r()));
  let finish:()=>void=()=>undefined;
  const {revision}=await store.read(),gate=new Promise<void>(r=>{finish=r;});
  answerAfter=20;
  nearLedger={refresh:vi.fn(async()=>{await gate;return {status:'current' as const,partial:false,revision,previousRevision:revision,events:0,epochs:0};})};
  await start();
  const first=await post();expect(first.status).toBe(202);expect(await first.json()).toEqual({pending:true});
  const second=await post();expect(second.status).toBe(202);
  expect(nearLedger.refresh).toHaveBeenCalledOnce();expect(refresh).not.toHaveBeenCalled();
  finish();
  await vi.waitFor(async()=>expect(await store.cryptoQuotes()).toEqual([fresh]));
  const done=await post();expect(done.status).toBe(200);expect((await done.json()).near).toBe('current');
  expect(nearLedger.refresh).toHaveBeenCalledOnce();
  nearLedger=null;
 });
 it('still refreshes prices when the NEAR ledger cannot be updated',async()=>{
  await new Promise<void>(r=>server.close(()=>r()));
  nearLedger={refresh:vi.fn(async()=>{throw new Error('sensitive upstream error');})};
  await start();
  const response=await post(),value=await response.json();
  expect(response.status).toBe(200);expect(value.near).toBe('failed');expect(JSON.stringify(value)).not.toContain('sensitive');
  expect(await store.cryptoQuotes()).toEqual([fresh]);
  nearLedger=null;
 });
 it('keeps cached estimates and safe diagnostics when a refresh fails; GET never refreshes',async()=>{
  await post();const before=await get('/api/period?period=all');refresh.mockRejectedValueOnce(new Error('sensitive upstream error'));
  const failed=await post();expect(failed.status).toBe(503);expect(await failed.json()).toEqual({error:'CRYPTO_QUOTES_UNAVAILABLE'});
  expect((await get('/api/period?period=all')).capital).toEqual(before.capital);expect(refresh).toHaveBeenCalledTimes(2);
 });
 it('refreshes public sources independently while only journaling validated crypto quotes',async()=>{
  const state=await store.read(),ledger=await ledgerFingerprint(db),history=(await get('/api/period?period=2090-04')).capital;
  const ratesPost=(value:unknown={},headers:Record<string,string>={})=>fetch(origin+'/api/market-rates/refresh',{method:'POST',headers:{Cookie:cookie,Origin:origin,'Content-Type':'application/json','X-Moneywave-Csrf':csrf,...headers},body:JSON.stringify(value)});
  expect((await ratesPost({}, {Cookie:''})).status).toBe(401);
  expect((await ratesPost({}, {'X-Moneywave-Csrf':''})).status).toBe(403);
  expect((await ratesPost({}, {Origin:'https://evil.invalid'})).status).toBe(403);
  expect((await ratesPost({url:'https://evil.invalid'})).status).toBe(400);
  await get('/api/period?period=all');expect(fxRefresh).not.toHaveBeenCalled();expect(refresh).not.toHaveBeenCalled();expect(indexRefresh).not.toHaveBeenCalled();
  expect(await(await ratesPost()).json()).toMatchObject({fx:'updated',crypto:'updated',indices:'updated'});
  fxRefresh.mockRejectedValueOnce(new Error('private diagnostic'));
  expect(await(await ratesPost()).json()).toMatchObject({fx:'unavailable',crypto:'updated',indices:'updated'});
  refresh.mockRejectedValueOnce(new Error('private diagnostic'));
  expect(await(await ratesPost()).json()).toMatchObject({fx:'updated',crypto:'unavailable',indices:'updated'});
  indexRefresh.mockResolvedValueOnce({updated:5,total:6});
  expect(await(await ratesPost()).json()).toMatchObject({fx:'updated',crypto:'updated',indices:'partial'});
  indexRefresh.mockRejectedValueOnce(new Error('upstream details'));
  expect(await(await ratesPost()).json()).toMatchObject({fx:'updated',crypto:'updated',indices:'unavailable'});
  const current=await get('/api/period?period=all'),past=await get('/api/period?period=2090-04');
  expect(current.marketRates).toEqual(past.marketRates);expect(current.marketRates.items.find((r:{base:string;quote:string})=>r.base==='NEAR'&&r.quote==='EUR')).toMatchObject({rate:'2.4'});
  expect(past.capital).toEqual(history);expect(await store.read()).toEqual({...state,revision:state.revision+1});expect(await ledgerFingerprint(db)).toBe(ledger);
  expect(backup).toHaveBeenCalledOnce();
 });

 it('reads saved estimates after a database/server restart, cache loss, a new session and the next day without fetching',async()=>{
  const history=(await get('/api/period?period=2090-04')).capital;
  await post();const before=await get('/api/period?period=all'),calls=refresh.mock.calls.length;
  await new Promise<void>(r=>server.close(()=>r()));await db.close();
  time=new Date('2090-05-17T00:01:00.000Z');quotes=null;
  db=await openEncryptedDatabase(join(dir,'synthetic.db'),Buffer.alloc(32,39));store=new WorkspaceStore(db,now);await start();
  const after=await get('/api/period?period=all'),chart=await get('/api/capital-history');
  expect(after.capital.crypto).toEqual(before.capital.crypto);expect(after.capital.cryptoMinor).toBe('6000');
  expect(after.cryptoQuoteTime).toBe(fresh.capturedAt);expect(chart.at(-1)).toMatchObject({asOf:'2090-05-17',cryptoMinor:'6000'});
  expect((await get('/api/investments?period=all')).nearQuote).toMatchObject({nearUsdt:'3',capturedAt:fresh.capturedAt});
  expect((await get('/api/period?period=2090-04')).capital).toEqual(history);expect(refresh).toHaveBeenCalledTimes(calls);
 });
 it('coalesces concurrent refreshes through backup and storage and makes the same quote idempotent',async()=>{
  let release!:()=>void,requests=0;const realBackup=backup.getMockImplementation()!;
  server.on('request',req=>{if(req.url==='/api/crypto/refresh')requests++;});
  backup.mockImplementationOnce(async()=>{await new Promise<void>(r=>{release=r;});await realBackup();});
  const a=post();await vi.waitFor(()=>expect(release).toBeTypeOf('function'));const b=post();
  await vi.waitFor(()=>expect(requests).toBe(2));expect(refresh).toHaveBeenCalledOnce();release();
  const replies=await Promise.all([a,b]);expect(replies.every(r=>r.status===200)).toBe(true);
  await post();expect(await store.cryptoQuotes()).toEqual([fresh]);expect(await store.revision()).toBe(1);expect(backup).toHaveBeenCalledOnce();
 });
 it('retains the saved estimate when backup fails even if the public cache already contains newer prices',async()=>{
  await post();const before=(await get('/api/period?period=all')).capital,state=await store.read();
  time=new Date('2090-05-16T12:01:00.000Z');
  const newer={...fresh,capturedAt:now().toISOString(),prices:{...fresh.prices,NEARUSDT:'9'}};
  refresh.mockImplementationOnce(async()=>{quotes=newer;return newer;});backup.mockRejectedValueOnce(new Error('private backup detail'));
  const result=await post();expect(result.status).toBe(503);expect(await result.json()).toEqual({error:'CRYPTO_QUOTES_SAVE_FAILED'});
  expect((await get('/api/period?period=all')).capital).toEqual(before);expect(await store.read()).toEqual(state);expect(await store.cryptoQuotes()).toEqual([fresh]);
 });
 it('keeps each refresh day in the capital history at its own quote and leaves days without a refresh out (MW-036)',async()=>{
  time=new Date('2090-05-19T09:00:00.000Z');
  const first={...fresh,capturedAt:now().toISOString()};
  refresh.mockImplementationOnce(async()=>{quotes=first;return first;});await post();
  time=new Date('2090-05-21T09:00:00.000Z');
  const newer={...fresh,capturedAt:now().toISOString(),prices:{...fresh.prices,NEARUSDT:'9'}};
  refresh.mockImplementationOnce(async()=>{quotes=newer;return newer;});await post();
  const chart=await get('/api/capital-history') as Array<{asOf:string;cryptoMinor:string}>;
  expect(chart.find(p=>p.asOf==='2090-05-19')).toMatchObject({cryptoMinor:'6000'});
  expect(chart.some(p=>p.asOf==='2090-05-20')).toBe(false);
  expect(chart.at(-1)).toMatchObject({asOf:'2090-05-21',cryptoMinor:'18000'});
 });
 it('backfills missing days with saved daily closes in the same backup and revalues from them without rebuilding banks',async()=>{
  await post();expect(closesRefresh).not.toHaveBeenCalled();
  time=new Date('2090-05-19T09:00:00.000Z');
  const banks=vi.spyOn(FinanceCenters.prototype,'capitalHistory');
  await get('/api/capital-history');const builds=banks.mock.calls.length;
  const newer={...fresh,capturedAt:now().toISOString(),prices:{...fresh.prices,NEARUSDT:'9'}};
  refresh.mockImplementationOnce(async()=>{quotes=newer;return newer;});
  closesRefresh.mockResolvedValueOnce(closesFor(['2090-05-15','2090-05-16','2090-05-17','2090-05-18'],{'2090-05-17':'4','2090-05-18':'5'}));
  const before=await store.revision(),backups=backup.mock.calls.length;
  expect(await(await post()).json()).toMatchObject({closes:2,revision:before+2,previousRevision:before});
  expect(closesRefresh).toHaveBeenCalledOnce();expect(backup.mock.calls.length).toBe(backups+1);
  expect((await store.cryptoCloses()).flatMap(c=>c.days.map(d=>d.date))).toEqual(['2090-05-17','2090-05-18']);
  const chart=await get('/api/capital-history') as Array<{asOf:string;cryptoMinor:string}>;
  expect(banks.mock.calls.length).toBe(builds);
  expect(Object.fromEntries(chart.filter(p=>p.asOf>='2090-05-16').map(p=>[p.asOf,p.cryptoMinor]))).toEqual({'2090-05-16':'6000','2090-05-17':'8000','2090-05-18':'10000','2090-05-19':'18000'});
  // A cold rebuild gives the same history; quote and close evidence stays out of undo.
  await new Promise<void>(r=>server.close(()=>r()));await start();
  expect(await get('/api/capital-history')).toEqual(chart);expect(banks.mock.calls.length).toBeGreaterThan(builds);banks.mockRestore();
  await expect(store.mutate({action:'undo',revision:await store.revision()})).rejects.toThrow('NOTHING_TO_UNDO');
  // Nothing is missing any more, so the next refresh asks for no closes.
  time=new Date('2090-05-19T10:00:00.000Z');const later={...newer,capturedAt:now().toISOString()};
  refresh.mockImplementationOnce(async()=>{quotes=later;return later;});await post();expect(closesRefresh).toHaveBeenCalledOnce();
 });
 it('saves the quote when daily closes are unavailable and keeps those days out',async()=>{
  await post();time=new Date('2090-05-19T09:00:00.000Z');
  const newer={...fresh,capturedAt:now().toISOString()};refresh.mockImplementationOnce(async()=>{quotes=newer;return newer;});
  expect(await(await post()).json()).toMatchObject({closes:0});expect(closesRefresh).toHaveBeenCalledOnce();
  expect(await store.cryptoQuotes()).toEqual([newer,fresh]);expect(await store.cryptoCloses()).toEqual([]);
  expect((await get('/api/capital-history') as Array<{asOf:string}>).some(p=>p.asOf==='2090-05-17'||p.asOf==='2090-05-18')).toBe(false);
 });
 it('retains each dated quote when a later refresh changes current capital, with no historical backfill',async()=>{
  await post();time=new Date('2090-06-01T12:00:00.000Z');
  const old=await get('/api/period?period=2090-05');
  const newer={...fresh,capturedAt:now().toISOString(),prices:{...fresh.prices,NEARUSDT:'9'}};
  refresh.mockImplementationOnce(async()=>{quotes=newer;return newer;});await post();
  expect((await get('/api/period?period=all')).capital.cryptoMinor).toBe('18000');
  expect((await get('/api/period?period=2090-05')).capital).toEqual(old.capital);
  expect((await get('/api/period?period=2090-05')).currentCapital.cryptoMinor).toBe('18000');
  expect(await store.cryptoQuotes()).toEqual([newer,fresh]);
 });
 it('rolls back both journal and revision on failed readback and never permits undo of quote evidence',async()=>{
  const base=db.get.bind(db),spy=vi.spyOn(db,'get');
  spy.mockImplementation(async(sql,params)=>sql.startsWith('SELECT after_json FROM workspace_history WHERE revision=')?undefined:base(sql,params));
  expect((await post()).status).toBe(503);spy.mockRestore();expect(await store.revision()).toBe(0);expect(await store.cryptoQuotes()).toEqual([]);
  await post();await expect(store.mutate({action:'undo',revision:1})).rejects.toThrow('NOTHING_TO_UNDO');
  await store.mutate({action:'budget',revision:1,category:'synthetic',from:'2090-05',amount:100});
  await store.mutate({action:'undo',revision:2});
  expect(await store.cryptoQuotes()).toEqual([fresh]);
 });

});
