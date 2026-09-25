import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import type {Server} from 'node:http';
import {openEncryptedDatabase,type EncryptedDatabase} from '@/server/db/database';
import {applyMigrations} from '@/server/db/migrations';
import {WorkspaceStore,ledgerFingerprint} from '@/server/workspace/store';
import {reportSchema} from '@/server/workspace/model';
import {createWorkspaceServer} from '@/server/workspace/http';
import {FinanceCenters} from '@/server/read-model/finance-centers';
import {CryptoStore} from '@/server/workspace/crypto';
import {CRYPTO_QUOTE_URL,type CryptoQuotes} from '../../scripts/crypto-market-quotes';
import {fxQuoteUrl,type FxQuotes} from '../../scripts/public-fx-quotes';
const now=()=>new Date('2090-05-16T12:00:00.000Z');
const fresh:CryptoQuotes={capturedAt:now().toISOString(),sourceUrl:CRYPTO_QUOTE_URL,evidenceSha256:'c'.repeat(64),prices:{NEARUSDT:'3',ETHUSDT:'2500',EURUSDT:'1.25'}};
describe('protected manual price refresh',()=>{
 let dir:string,db:EncryptedDatabase,store:WorkspaceStore,server:Server,origin:string,cookie:string,csrf:string,quotes:CryptoQuotes|null;
 const fx:FxQuotes={capturedAt:now().toISOString(),evidenceSha256:'b'.repeat(64),rates:{USD:{rate:'40',publicationDate:'2090-05-16',sourceUrl:fxQuoteUrl('USD','2090-05-16')},EUR:{rate:'50',publicationDate:'2090-05-16',sourceUrl:fxQuoteUrl('EUR','2090-05-16')}}};
 const indexRefresh=vi.fn(async()=>({updated:6,total:6}));
 const fxRefresh=vi.fn(async()=>fx);
 const refresh=vi.fn(async()=>{quotes=fresh;return fresh;});
 beforeEach(async()=>{
  quotes=null;indexRefresh.mockReset();indexRefresh.mockResolvedValue({updated:6,total:6});refresh.mockClear();fxRefresh.mockReset();fxRefresh.mockResolvedValue(fx);dir=await mkdtemp(join(tmpdir(),'moneywave-crypto-http-'));db=await openEncryptedDatabase(join(dir,'synthetic.db'),Buffer.alloc(32,39));await applyMigrations(db);
  store=new WorkspaceStore(db,now);await store.seed(reportSchema.parse({version:1,coverage:{start:'2090-04-01',end:'2090-05-16',generatedAt:now().toISOString()},ledgerDigest:'synthetic',sources:[],rows:[],months:[{month:'2090-04',income:0,tax:0,bank:0,fx:0,grossSpending:0,netSpending:0,partial:false},{month:'2090-05',income:0,tax:0,bank:0,fx:0,grossSpending:0,netSpending:0,partial:true}],plan:{},collections:[]}));
  const crypto=new CryptoStore(db,now);const observation={chain:'near',account:'synthetic.near',source:'Pikespeak',sourceUrl:'https://pikespeak.ai/account/synthetic.near',observedAt:'2090-05-12T12:00:00.000Z',usdMinor:10000,evidenceSha256:'a'.repeat(64),parts:[{label:'Synthetic NEAR',quantity:'25 NEAR',usdMinor:10000}]};await crypto.save(observation);await crypto.save({...observation,observedAt:'2090-04-12T12:00:00.000Z'});
  server=createWorkspaceServer({store,crypto,indexQuotes:{read:async()=>null,refresh:indexRefresh},fxQuotes:{read:async()=>fx,refresh:fxRefresh},cryptoQuotes:{read:async()=>quotes,refresh},centers:new FinanceCenters(db,now),now,staticDirectory:resolve('src/web'),sourceCurrent:true});
  await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const address=server.address();if(!address||typeof address==='string')throw new Error('TEST_ADDRESS');origin=`http://127.0.0.1:${address.port}`;
  const home=await fetch(origin);cookie=home.headers.getSetCookie()[0].split(';')[0];csrf=(await(await fetch(origin+'/api/workspace',{headers:{Cookie:cookie}})).json()).csrf;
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
  expect(await store.read()).toEqual(state);expect(await ledgerFingerprint(db)).toBe(fingerprint);expect(await db.all('SELECT * FROM crypto_observations')).toEqual(observations);
 });
 it('keeps cached estimates and safe diagnostics when a refresh fails; GET never refreshes',async()=>{
  await post();const before=await get('/api/period?period=all');refresh.mockRejectedValueOnce(new Error('sensitive upstream error'));
  const failed=await post();expect(failed.status).toBe(503);expect(await failed.json()).toEqual({error:'CRYPTO_QUOTES_UNAVAILABLE'});
  expect((await get('/api/period?period=all')).capital).toEqual(before.capital);expect(refresh).toHaveBeenCalledTimes(2);
 });
 it('refreshes public sources independently with protected empty input and no financial writes',async()=>{
  const state=await store.read(),ledger=await ledgerFingerprint(db),history=(await get('/api/period?period=2090-04')).capital;
  const ratesPost=(value:unknown={},headers:Record<string,string>={})=>fetch(origin+'/api/market-rates/refresh',{method:'POST',headers:{Cookie:cookie,Origin:origin,'Content-Type':'application/json','X-Moneywave-Csrf':csrf,...headers},body:JSON.stringify(value)});
  expect((await ratesPost({}, {Cookie:''})).status).toBe(401);
  expect((await ratesPost({}, {'X-Moneywave-Csrf':''})).status).toBe(403);
  expect((await ratesPost({}, {Origin:'https://evil.invalid'})).status).toBe(403);
  expect((await ratesPost({url:'https://evil.invalid'})).status).toBe(400);
  await get('/api/period?period=all');expect(fxRefresh).not.toHaveBeenCalled();expect(refresh).not.toHaveBeenCalled();expect(indexRefresh).not.toHaveBeenCalled();
  expect(await(await ratesPost()).json()).toEqual({fx:'updated',crypto:'updated',indices:'updated'});
  fxRefresh.mockRejectedValueOnce(new Error('private diagnostic'));
  expect(await(await ratesPost()).json()).toEqual({fx:'unavailable',crypto:'updated',indices:'updated'});
  refresh.mockRejectedValueOnce(new Error('private diagnostic'));
  expect(await(await ratesPost()).json()).toEqual({fx:'updated',crypto:'unavailable',indices:'updated'});
  indexRefresh.mockResolvedValueOnce({updated:5,total:6});
  expect(await(await ratesPost()).json()).toEqual({fx:'updated',crypto:'updated',indices:'partial'});
  indexRefresh.mockRejectedValueOnce(new Error('upstream details'));
  expect(await(await ratesPost()).json()).toEqual({fx:'updated',crypto:'updated',indices:'unavailable'});
  const current=await get('/api/period?period=all'),past=await get('/api/period?period=2090-04');
  expect(current.marketRates).toEqual(past.marketRates);expect(current.marketRates.items.find((r:{base:string;quote:string})=>r.base==='NEAR'&&r.quote==='EUR')).toMatchObject({rate:'2.4'});
  expect(past.capital).toEqual(history);expect(await store.read()).toEqual(state);expect(await ledgerFingerprint(db)).toBe(ledger);
 });

});
