import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,expect,it} from 'vitest';

// OVR-05 / AC-26: Waves live in the last overview card and load after the overview. Synthetic state only.
const source=readFileSync('src/web/app.js','utf8');
const block=source.slice(source.indexOf('const wavesKey='),source.indexOf('let refreshingCrypto'));
type State={period?:string;revision?:string;waveKey?:string;waveState?:string;waveData?:unknown};
const card=({period='2090',revision='r1',...state}:State)=>runInNewContext(`${block}\noverviewWaves()`,{waveKey:'',waveState:'idle',waveData:null,...state,period,workspace:{revision},renderFlowWaves:()=>'<div class="wv">synthetic flows</div>'}) as string;
const flat=(value:unknown)=>JSON.parse(JSON.stringify(value)) as unknown;

/** Runs the loader with a scripted API; the card element records what the loader writes into the page. */
function loader(responses:Array<()=>Promise<unknown>>){
 const written:string[]=[],mounted:unknown[]=[],requests:string[]=[],scrolls:number[]=[];
 const view={scrollY:0,scrollTo:(_x:number,y:number)=>{scrolls.push(y);view.scrollY=y;}};
 const context:Record<string,unknown>={period:'2090',workspace:{revision:'r1'},waveData:null,waveKey:'',waveState:'idle',waveRequest:0,waveScroll:null,waveRoot:'',page:'overview',detailPage:{hidden:true},capitalHistoryState:'ready',
  api:(path:string)=>{requests.push(path);return responses.shift()!();},
  $:(selector:string)=>selector==='#overview-waves'?{set outerHTML(html:string){written.push(html);}}:null,
  window:view,amountPrivacy:{refresh:()=>{}},disposeWaveSankey:()=>{},
  mountWaveSankey:(data:unknown,options:unknown)=>{mounted.push({data,options});},
  renderFlowWaves:()=>'<div class="wv">synthetic flows</div>',reload:()=>Promise.resolve(),failure:()=>{}};
 runInNewContext(block,context);
 return {context,written,mounted,requests,scrolls,load:()=>runInNewContext('loadOverviewWaves()',context),show:()=>runInNewContext('showOverviewWaves()',context)};
}
const settle=()=>new Promise(resolve=>setTimeout(resolve,0));

describe('overview Waves card',()=>{
 it('follows the overview dashboard and replaces the separate chapter',()=>{
  expect(source).toContain('historyPlaceholder(capitalHistoryState)}</div>${overviewWaves()}`;');
  expect(source).toContain("if(page==='overview')showOverviewWaves(wavesHeight);");
  const pages=source.split('\n').find(line=>line.startsWith('const pages ='))!;
  expect(pages).not.toContain('waves');expect(source).not.toContain("page==='waves'");
 });
 it('keeps its place with a skeleton and one status line until the selected period has loaded',()=>{
  for(const html of [card({}),card({waveKey:'2089|r1',waveState:'ready',waveData:{flow:{}}}),card({waveKey:'2090|r1',waveState:'loading'})]){
   expect(html).toContain('<section id="overview-waves" class="ov-card ov-waves is-loading" aria-labelledby="overview-waves-title" aria-busy="true">');
   expect(html).toContain('<h2 id="overview-waves-title">Хвилі</h2>');
   expect(html.match(/role="status"/gu)).toHaveLength(1);expect(html).toContain('Завантаження хвиль');expect(html).not.toContain('synthetic flows');
  }
 });
 it('shows the three Sankeys once loaded, a retry after a failure and nothing without the Waves reader',()=>{
  const ready=card({waveKey:'2090|r1',waveState:'ready',waveData:{flow:{}}});
  expect(ready).toContain('<div class="wv">synthetic flows</div>');expect(ready).not.toContain('aria-busy');expect(ready).not.toContain('role="status"');
  const failed=card({waveKey:'2090|r1',waveState:'failed'});
  expect(failed).toContain('role="alert"');expect(failed).toContain('data-action="retryWaves"');expect(failed).not.toContain('aria-busy');
  expect(card({waveKey:'2090|r1',waveState:'unavailable'})).toBe('');
  expect(card({waveKey:'2090|r1',waveState:'ready',waveData:{}})).toBe('');
 });
 it('loads once per period and revision, then mounts the Sankeys with the selected salary',async()=>{
  const data={revision:'r1',flow:{}},run=loader([()=>Promise.resolve(data)]);
  run.context.waveRoot='root:synthetic';run.load();run.load();
  expect(run.requests).toEqual(['/api/waves?period=2090']);expect(run.context.waveState).toBe('loading');
  await settle();
  expect(run.context.waveState).toBe('ready');expect(run.context.waveData).toBe(data);
  expect(run.written.at(-1)).toContain('synthetic flows');expect(flat(run.mounted)).toEqual([{data,options:{root:'root:synthetic'}}]);
 });
 it('rejects Waves from another data revision and ignores a response for a superseded period',async()=>{
  const changed=loader([()=>Promise.resolve({revision:'r2',flow:{}})]);changed.load();await settle();
  expect(changed.context.waveState).toBe('failed');expect(changed.context.waveData).toBeNull();expect(changed.written.at(-1)).toContain('data-action="retryWaves"');expect(changed.mounted).toHaveLength(0);
  let release:(value:unknown)=>void=()=>{};
  const stale=loader([()=>new Promise(resolve=>{release=resolve;}),()=>Promise.resolve({revision:'r1',flow:{},marker:'current'})]);
  stale.load();stale.context.period='2091';stale.load();await settle();
  release({revision:'r1',flow:{},marker:'stale'});await settle();
  expect(stale.requests).toEqual(['/api/waves?period=2090','/api/waves?period=2091']);
  expect(stale.context.waveKey).toBe('2091|r1');expect((stale.context.waveData as {marker:string}).marker).toBe('current');
 });
 it('omits the card when the server has no Waves reader and waits for a closed detail page before drawing',async()=>{
  const unavailable=loader([()=>Promise.reject(new Error('WAVES_UNAVAILABLE'))]);unavailable.load();await settle();
  expect(unavailable.context.waveState).toBe('unavailable');expect(unavailable.written).toEqual(['']);
  const hidden=loader([()=>Promise.resolve({revision:'r1',flow:{}})]);hidden.context.detailPage={hidden:false};hidden.load();await settle();
  expect(hidden.context.waveState).toBe('ready');expect(hidden.written).toHaveLength(0);expect(hidden.mounted).toHaveLength(0);
 });

 it('completes a Back/Forward position that the short loading card cut off, unless the reader scrolled meanwhile',async()=>{
  const cut=loader([()=>Promise.resolve({revision:'r1',flow:{}})]);cut.load();
  (cut.context.window as {scrollY:number}).scrollY=700;cut.context.waveScroll={y:1200,at:700};await settle();
  expect(cut.scrolls).toEqual([700,1200]);expect(cut.context.waveScroll).toBeNull();
  const moved=loader([()=>Promise.resolve({revision:'r1',flow:{}})]);moved.load();
  (moved.context.window as {scrollY:number}).scrollY=300;moved.context.waveScroll={y:1200,at:700};await settle();
  expect(moved.scrolls).toEqual([300]);expect(moved.context.waveScroll).toBeNull();
 });

 it('waits for the history chart before reading Waves, so the heavy read never delays it',()=>{
  const waiting=loader([()=>Promise.resolve({revision:'r1',flow:{}})]);waiting.context.capitalHistoryState='loading';waiting.show();
  expect(waiting.requests).toHaveLength(0);expect(waiting.context.waveState).toBe('idle');
  waiting.context.capitalHistoryState='ready';waiting.show();expect(waiting.requests).toEqual(['/api/waves?period=2090']);
 });
});
