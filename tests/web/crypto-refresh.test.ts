import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,expect,it,vi} from 'vitest';

const source=readFileSync('src/web/app.js','utf8');
const api=source.slice(source.indexOf('async function api('),source.indexOf('function formError('));
const refresh=source.slice(source.indexOf('function cryptoRefreshState('),source.indexOf('const quoteTime='));
const json=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status});
function fixture(initialCode:string|null='SESSION_REQUIRED',allRates=false){
 const workspace={csrf:'synthetic-old-token',revision:7,state:{note:'SYNTHETIC unsaved edit'}},original={capital:{synthetic:1},currentCapital:{synthetic:1},cryptoQuoteTime:'before',other:'preserved'};
 const button={disabled:false,classList:{toggle:vi.fn()},setAttribute:vi.fn(),focus:vi.fn()};
 let attempts=0;
 const fetcher=vi.fn(async(path:string,options?:RequestInit):Promise<Response>=>{
  if(path===(allRates?'/api/market-rates/refresh':'/api/crypto/refresh')){
   attempts++;
   if(attempts===1&&initialCode)return json({error:initialCode},initialCode==='SESSION_REQUIRED'?401:initialCode==='CRYPTO_QUOTES_UNAVAILABLE'?503:403);
   if((options?.headers as Record<string,string>)['X-Moneywave-Csrf']!==(initialCode?'synthetic-fresh-token':'synthetic-old-token'))return json({error:'CHANGE_DENIED'},403);
   return json(allRates?{fx:'unavailable',crypto:'updated',indices:'partial'}:{capturedAt:'after'});
  }
  if(path==='/')return new Response('SYNTHETIC bootstrap');
  if(path==='/api/workspace')return json({csrf:'synthetic-fresh-token',revision:8,state:{note:'SYNTHETIC server edit'}});
  if(path.startsWith('/api/period?'))return json({capital:{synthetic:2},currentCapital:{synthetic:2},cryptoQuoteTime:'after'});
  if(path==='/api/capital-history?wait=0')return json([{synthetic:2}]);
  throw new Error('UNEXPECTED_TEST_REQUEST');
 });
 const context={workspace,view:original,capitalHistory:[{synthetic:1}],period:'2090-05',generation:1,page:'overview',investmentData:null,investmentPeriod:'',refreshingCrypto:false,activePanel:null,
  // Analytics retries and polls wait through setTimeout; here they resume at once.
  window:{AbortSignal},setTimeout:(resume:()=>void)=>setTimeout(resume,0),
  fetch:fetcher,notice:vi.fn(),render:vi.fn(),renderCapitalHistory:vi.fn(),document:{activeElement:{matches:()=>true},querySelectorAll:()=>[button],querySelector:()=>button}};
 const run=runInNewContext(api+'\n'+refresh+'\nrefreshCrypto',context) as (allRates?:boolean)=>Promise<void>;
 return {run,context,fetcher,button,original,paths:()=>fetcher.mock.calls.map(([path])=>path)};
}

describe('manual crypto refresh session recovery',()=>{
 it.each(['SESSION_REQUIRED','CHANGE_DENIED'])('renews %s once without replacing local state or selection',async code=>{
  const f=fixture(code),state=f.context.workspace.state;
  await f.run();
  expect(f.paths()).toEqual(['/api/crypto/refresh','/','/api/workspace','/api/crypto/refresh','/api/capital-history?wait=0','/api/period?period=2090-05']);
  expect(f.fetcher.mock.calls[1][1]).toEqual({credentials:'same-origin',cache:'no-store'});
  expect(f.context.workspace).toEqual({csrf:'synthetic-fresh-token',revision:7,state});
  expect(f.context.workspace.state).toBe(state);expect(f.context.period).toBe('2090-05');
  expect(f.context.view).toEqual({...f.original,capital:{synthetic:2},currentCapital:{synthetic:2},cryptoQuoteTime:'after'});
  expect(f.context.capitalHistory).toEqual([{synthetic:2}]);expect(f.context.notice).toHaveBeenLastCalledWith('Курси криптовалют оновлено');
  expect(f.button.disabled).toBe(false);expect(f.button.focus).toHaveBeenCalledOnce();
 });
 it.each(['CRYPTO_QUOTES_UNAVAILABLE','REQUEST_DENIED'])('does not renew or replay a provider/identity failure: %s',async code=>{
  const f=fixture(code);await f.run();
  expect(f.paths()).toEqual(['/api/crypto/refresh']);expect(f.context.view).toBe(f.original);
  expect(f.context.capitalHistory).toEqual([{synthetic:1}]);expect(f.context.render).not.toHaveBeenCalled();expect(f.button.disabled).toBe(false);
 });
 it('stops after one unsuccessful recovery and preserves prior estimates',async()=>{
  const f=fixture(),base=f.fetcher.getMockImplementation()!;
  f.fetcher.mockImplementation((path,options)=>path==='/api/crypto/refresh'?Promise.resolve(json({error:'SESSION_REQUIRED'},401)):base(path,options));
  await f.run();
  expect(f.paths()).toEqual(['/api/crypto/refresh','/','/api/workspace','/api/crypto/refresh']);
  expect(f.context.view).toBe(f.original);expect(f.context.notice).toHaveBeenLastCalledWith('Не вдалося відновити сесію. Онови сторінку та спробуй ще раз.');
 });
 it('stops if the owner-protected bootstrap refuses access',async()=>{
  const f=fixture(),base=f.fetcher.getMockImplementation()!;
  f.fetcher.mockImplementation((path,options)=>path==='/'?Promise.resolve(json({error:'REQUEST_DENIED'},403)):base(path,options));
  await f.run();expect(f.paths()).toEqual(['/api/crypto/refresh','/']);expect(f.context.workspace.csrf).toBe('synthetic-old-token');expect(f.context.view).toBe(f.original);
 });
 it('shows the current figures but keeps the old charts when their reload fails, and asks for a page reload',async()=>{
  const f=fixture(null),base=f.fetcher.getMockImplementation()!;
  f.fetcher.mockImplementation((path,options)=>path==='/api/capital-history?wait=0'?Promise.resolve(json({error:'REQUEST_FAILED'},500)):base(path,options));
  await f.run();expect(f.context.view.capital).toEqual({synthetic:2});expect(f.context.capitalHistory).toEqual([{synthetic:1}]);
  expect(f.context.renderCapitalHistory).not.toHaveBeenCalled();expect(f.paths().filter(path=>path==='/api/capital-history?wait=0')).toHaveLength(3);
  expect(f.context.notice).toHaveBeenLastCalledWith('Курси оновлено, але не вдалося завантажити нову оцінку. Онови сторінку.');
  expect(f.paths()).not.toContain('/');
 });
 it('keeps the busy control disabled and coalesces repeated clicks throughout renewal',async()=>{
  const f=fixture(),base=f.fetcher.getMockImplementation()!;let release!:()=>void;
  f.fetcher.mockImplementation(async(path,options)=>{if(path==='/')await new Promise<void>(resolve=>{release=resolve;});return base(path,options);});
  const pending=f.run();await vi.waitFor(()=>expect(release).toBeTypeOf('function'));
  expect(f.button.disabled).toBe(true);await f.run();expect(f.paths()).toEqual(['/api/crypto/refresh','/']);
  release();await pending;expect(f.paths().filter(path=>path==='/api/crypto/refresh')).toHaveLength(2);expect(f.button.disabled).toBe(false);
 });
 it('recovers the combined refresh once and reports a partial provider failure without dropping the readback',async()=>{
  const f=fixture('SESSION_REQUIRED',true);await f.run(true);
  expect(f.paths()).toEqual(['/api/market-rates/refresh','/','/api/workspace','/api/market-rates/refresh','/api/capital-history?wait=0','/api/period?period=2090-05']);
  expect(f.context.notice).toHaveBeenLastCalledWith('Оновлено частково. Недоступні: FX, індекси. Попередні котирування збережено.');
  expect(f.context.view.capital).toEqual({synthetic:2});expect(f.button.disabled).toBe(false);
 });
 it('draws the current figures first and the recomputed charts when ready, busy until then (CRY-04 refresh days)',async()=>{
  const f=fixture(null),base=f.fetcher.getMockImplementation()!;let ready=false;
  f.fetcher.mockImplementation((path,options)=>path==='/api/capital-history?wait=0'&&!ready?Promise.resolve(json({pending:true},202)):base(path,options));
  const pending=f.run();
  await vi.waitFor(()=>expect(f.context.render).toHaveBeenCalledOnce());
  expect(f.context.view.capital).toEqual({synthetic:2});expect(f.context.capitalHistory).toEqual([{synthetic:1}]);expect(f.button.disabled).toBe(true);
  ready=true;await pending;
  expect(f.context.capitalHistory).toEqual([{synthetic:2}]);expect(f.context.renderCapitalHistory).toHaveBeenCalledOnce();
  expect(f.button.disabled).toBe(false);expect(f.context.notice).toHaveBeenLastCalledWith('Курси криптовалют оновлено');
 });
 it('says plainly when NEAR movements could not be fetched or need another click, and reloads the ledger after a change',async()=>{
  for(const [near,message] of [['failed','Курси оновлено, а рухи NEAR отримати не вдалося. Спробуй ще раз.'],['partial','NEAR оновлено не до кінця. Натисни ще раз, щоб дотягнути решту.']] as const){
   const f=fixture(null),base=f.fetcher.getMockImplementation()!;
   const context=f.context as typeof f.context&{nearLedgerData:unknown};context.nearLedgerData={synthetic:1};
   f.fetcher.mockImplementation((path,options)=>path==='/api/crypto/refresh'?Promise.resolve(json({capturedAt:'after',near})):base(path,options));
   await f.run();expect(f.context.notice).toHaveBeenLastCalledWith(message);
   expect(context.nearLedgerData).toEqual(near==='partial'?null:{synthetic:1});
  }
  const f=fixture(null),base=f.fetcher.getMockImplementation()!;
  const context=f.context as typeof f.context&{nearLedgerData:unknown};context.nearLedgerData={synthetic:1};
  f.fetcher.mockImplementation((path,options)=>path==='/api/crypto/refresh'?Promise.resolve(json({capturedAt:'after',near:'updated'})):base(path,options));
  await f.run();expect(context.nearLedgerData).toBeNull();expect(f.context.notice).toHaveBeenLastCalledWith('Курси криптовалют оновлено');
 });
 it('keeps asking while the server answers that the click is still running',async()=>{
  const f=fixture(null),base=f.fetcher.getMockImplementation()!;let polls=0;
  f.fetcher.mockImplementation((path,options)=>path==='/api/crypto/refresh'&&polls++<2?Promise.resolve(json({pending:true},202)):base(path,options));
  await f.run();
  expect(polls).toBe(3);expect(f.context.notice).toHaveBeenLastCalledWith('Курси криптовалют оновлено');
 });
 it('advances only its own persisted quote revision and refreshes the investment data with capital',async()=>{
  const f=fixture(null),base=f.fetcher.getMockImplementation()!,state=f.context.workspace.state;
  f.context.page='investments';
  f.fetcher.mockImplementation((path,options)=>path==='/api/crypto/refresh'?Promise.resolve(json({capturedAt:'after',previousRevision:7,revision:8})):path.startsWith('/api/investments?')?Promise.resolve(json({revision:8,nearQuote:{capturedAt:'after'}})):path.startsWith('/api/period?')?Promise.resolve(json({revision:8,capital:{synthetic:2},currentCapital:{synthetic:2},cryptoQuoteTime:'after'})):base(path,options));
  await f.run();expect(f.context.workspace.revision).toBe(8);expect(f.context.workspace.state).toBe(state);
  expect(f.context.investmentData).toEqual({revision:8,nearQuote:{capturedAt:'after'}});expect(f.context.investmentPeriod).toBe('2090-05|8');
 });
 it('preserves an edited form revision when another writer changed the workspace before quote persistence',async()=>{
  const f=fixture(null),base=f.fetcher.getMockImplementation()!;
  f.fetcher.mockImplementation((path,options)=>path==='/api/crypto/refresh'?Promise.resolve(json({capturedAt:'after',previousRevision:8,revision:9})):base(path,options));
  await f.run();expect(f.context.workspace.revision).toBe(7);
 });
 it('reports storage failure without recovering authentication or replacing the saved display',async()=>{
  const f=fixture(null);f.fetcher.mockResolvedValue(json({error:'CRYPTO_QUOTES_SAVE_FAILED'},503));
  await f.run();expect(f.paths()).toEqual(['/api/crypto/refresh']);expect(f.context.view).toBe(f.original);
  expect(f.context.notice).toHaveBeenLastCalledWith('Не вдалося зберегти криптооцінку. Попередню оцінку збережено. Спробуй ще раз.');
 });

});
