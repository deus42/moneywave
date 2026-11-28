import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,expect,it} from 'vitest';

// OVR-05 / AC-26: Waves live in the last overview card and load after the overview. Synthetic state only.
// WAV-27: the spending Sankey closes the card and is drawn from the period rows at once, in every Waves state.
const source=readFileSync('src/web/app.js','utf8');
const block=source.slice(source.indexOf('const wavesKey='),source.indexOf('let refreshingCrypto'));
type State={period?:string;revision?:string;waveKey?:string;waveState?:string;waveData?:unknown};
const spendingStubs=(models:unknown[]=[])=>({renderBankWaves:(_data:unknown,bank:string)=>`<section data-bank-wave="${bank}">synthetic bank</section>`,mountBankWaves:()=>{},disposeBankWaves:()=>{},view:{rows:[{id:'synthetic-row'}],refunds:0},categoryName:(c:string)=>c,
 spendingFlow:(rows:unknown,options:{key:string})=>({rows,key:options.key}),foldSpending:(model:unknown)=>model,renderSpendingFlow:()=>'<section data-spending-flow>synthetic spending</section>',mountSpendingSankey:(model:unknown)=>{models.push(model);}});
const card=({period='2090',revision='r1',show='',...state}:State&{show?:string})=>runInNewContext(`${block}\n${show?`waveShow=${JSON.stringify(show)};`:''}overviewWaves()`,{waveKey:'',waveState:'idle',waveData:null,...state,period,workspace:{revision},renderFlowWaves:(_data:unknown,flow:string)=>`<div class="wv">synthetic flows ${flow}</div>`,...spendingStubs()}) as string;
const flat=(value:unknown)=>JSON.parse(JSON.stringify(value)) as unknown;
const spendingBlock='<div class="wv wv-spending-block"><section data-spending-flow>synthetic spending</section></div></div></section>';
// UIP-08/09: real tab lists; only the selected tab sits in the Tab order, arrows move between tabs. Five primary tabs;
// Банки and Крипто open their remembered diagram and add an inline second tab list.
const tab=(id:string,label:string,selected:boolean,group='')=>`<button type="button" role="tab" data-wave-show="${id}"${group?` data-wave-group="${group}"`:''} aria-selected="${selected}" tabindex="${selected?0:-1}">${label}</button>`;
const tabs=(show:string,{bank='wise',crypto='in'}={})=>{
 const groups:[string,string,string[]][]=[['spending','Витрати',['spending']],['privat','Зарплата',['privat']],['cash','Готівка',['cash']],['banks','Банки',['wise','revolut','erste','zen']],['crypto','Крипто',['in','out']]];
 const labels:Record<string,string>={wise:'Wise',revolut:'Revolut',erste:'Erste',zen:'ZEN',in:'У крипту',out:'З крипти'};
 const current=groups.find(([,,ids])=>ids.includes(show))!;
 const primary='<div class="mw-seg" role="tablist" aria-label="Діаграма">'+groups.map(([key,label,ids])=>tab(ids.length>1?(key===current[0]?show:key==='banks'?bank:crypto):ids[0]!,label,key===current[0],key)).join('')+'</div>';
 const sub=current[2].length>1?`<div class="mw-seg ov-wave-sub" role="tablist" aria-label="${current[1]}">`+current[2].map(id=>tab(id,labels[id]!,id===show)).join('')+'</div>':'';
 return `<div class="ov-wave-tabs">${primary}${sub}</div>`;
};

/** Runs the loader with a scripted API; the card element records what the loader writes into the page. */
function loader(responses:Array<()=>Promise<unknown>>){
 const written:string[]=[],mounted:unknown[]=[],spending:unknown[]=[],requests:string[]=[],scrolls:number[]=[];
 const view={scrollY:0,scrollTo:(_x:number,y:number)=>{scrolls.push(y);view.scrollY=y;}};
 const context:Record<string,unknown>={period:'2090',workspace:{revision:'r1'},waveData:null,waveKey:'',waveState:'idle',waveRequest:0,waveScroll:null,waveRoot:'',page:'overview',detailPage:{hidden:true},capitalHistoryState:'ready',
  api:(path:string)=>{requests.push(path);return responses.shift()!();},
  $:(selector:string)=>selector==='#overview-waves'?{set outerHTML(html:string){written.push(html);}}:null,
  document:{activeElement:null},window:view,amountPrivacy:{refresh:()=>{}},disposeWaveSankey:()=>{},
  mountWaveSankey:(data:unknown,options:unknown)=>{mounted.push({data,options});},
  renderFlowWaves:(_data:unknown,flow:string)=>`<div class="wv">synthetic flows ${flow}</div>`,reload:()=>Promise.resolve(),failure:()=>{},...spendingStubs(spending),
  mountBankWaves:(data:unknown,options:unknown)=>{mounted.push({bank:true,data,options});}};
 runInNewContext(block,context);
 return {context,written,mounted,spending,requests,scrolls,load:()=>runInNewContext('loadOverviewWaves()',context),show:()=>runInNewContext('showOverviewWaves()',context),choose:(id:string)=>runInNewContext(`waveShow=${JSON.stringify(id)}`,context)};
}
const settle=()=>new Promise(resolve=>setTimeout(resolve,0));

describe('overview Waves card',()=>{
 it('follows the overview dashboard and replaces the separate chapter',()=>{
  expect(source).toContain('<div class="ov-dashboard mw-overview">${capital}<section class="ov-card ov-summary ov-income period-flow">${head}${income}</section>${accounts}</div>${overviewWaves()}`;');
  expect(source).toContain("if(page==='overview'){showOverviewWaves(wavesHeight);");
  const pages=source.split('\n').find(line=>line.startsWith('const pages ='))!;
  expect(pages).not.toContain('waves');expect(source).not.toContain("page==='waves'");
 });
 it('keeps its place with a skeleton and one status line until the selected period has loaded',()=>{
  for(const state of [{},{waveKey:'2089|r1',waveState:'ready',waveData:{flow:{}}},{waveKey:'2090|r1',waveState:'loading'}]){
   // The spending Sankey does not wait for the route Sankeys: it is the only diagram while they load.
   const spending=card(state);
   expect(spending).toBe('<section id="overview-waves" class="ov-card ov-waves" data-show="spending" aria-labelledby="overview-waves-title"><div class="ov-card-head"><div class="ov-card-title"><h2 id="overview-waves-title">Хвилі</h2></div>'+tabs('spending')+'</div><div class="mw-wave-stack">'+spendingBlock);
   // A route tab keeps its place with a skeleton and one status line; no spending Sankey is rendered behind it.
   const html=card({...state,show:'privat'});
   expect(html).toContain('<section id="overview-waves" class="ov-card ov-waves is-loading" data-show="privat" aria-labelledby="overview-waves-title" aria-busy="true">');
   expect(html).toContain('<h2 id="overview-waves-title">Хвилі</h2></div>'+tabs('privat')+'</div><div class="mw-wave-stack">');
   expect(html.match(/role="status"/gu)).toHaveLength(1);expect(html).toContain('Завантаження хвиль');expect(html).not.toContain('synthetic flows');expect(html).not.toContain('synthetic spending');
  }
 });
 it('shows the three Sankeys once loaded, a retry after a failure and only the spending Sankey without the Waves reader',()=>{
  // UIP-09: only the shown diagram is rendered — one route, one bank or the spending Sankey.
  const loaded={waveKey:'2090|r1',waveState:'ready',waveData:{flow:{}}};
  for(const flow of ['privat','cash','in','out']){
   const ready=card({...loaded,show:flow});
   expect(ready).toContain(`<div class="mw-wave-stack"><div class="wv">synthetic flows ${flow}</div></div></section>`);expect(ready).not.toContain('synthetic spending');expect(ready).not.toContain('data-bank-wave');
   expect(ready).not.toContain('aria-busy');expect(ready).not.toContain('role="status"');
  }
  for(const bank of ['wise','revolut','erste','zen']){
   const ready=card({...loaded,show:bank});
   expect(ready).toContain(`<div class="mw-wave-stack"><section data-bank-wave="${bank}">synthetic bank</section></div></section>`);expect(ready).not.toContain('synthetic flows');expect(ready).not.toContain('synthetic spending');
   expect(ready).toContain(tabs(bank,{bank}));
  }
  expect(card({...loaded,show:'out'})).toContain(tabs('out',{crypto:'out'}));
  expect(card({...loaded,show:'spending'}).endsWith('<div class="mw-wave-stack">'+spendingBlock)).toBe(true);
  const failed=card({waveKey:'2090|r1',waveState:'failed',show:'cash'});
  expect(failed).toContain('role="alert"');expect(failed).toContain('data-action="retryWaves"');expect(failed).not.toContain('aria-busy');expect(failed).not.toContain('synthetic spending');
  for(const state of [{waveState:'unavailable'},{waveState:'ready',waveData:{}}]){
   const html=card({waveKey:'2090|r1',...state});
   expect(html).toBe('<section id="overview-waves" class="ov-card ov-waves" data-show="spending" aria-labelledby="overview-waves-title"><div class="ov-card-head"><div class="ov-card-title"><h2 id="overview-waves-title">Хвилі</h2></div></div><div class="mw-wave-stack">'+spendingBlock);
  }
  // The chosen diagram lasts for the page session; without the Waves reader the card falls back to spending without tabs.
  expect(card({...loaded,show:'privat'})).toContain('data-show="privat"');
  expect(card({waveKey:'2090|r1',waveState:'unavailable',show:'privat'})).toContain('data-show="spending"');
  expect(source).toContain("if(b.dataset.waveShow){selectOverviewWave(b.dataset.waveShow,b.dataset.waveGroup??'');return;}");
 });
 it('draws the spending Sankey from the period rows at once, before and without the route Sankeys',()=>{
  const waiting=loader([]);waiting.context.capitalHistoryState='loading';waiting.show();
  expect(waiting.requests).toHaveLength(0);expect(flat(waiting.spending)).toEqual([{rows:[{id:'synthetic-row'}],key:'2090|r1'}]);
  const failed=loader([()=>Promise.reject(new Error('SYNTHETIC_FAILURE'))]);failed.show();
  return settle().then(()=>{expect(failed.context.waveState).toBe('failed');expect(failed.spending).toHaveLength(2);expect(failed.written.at(-1)).toContain('synthetic spending');});
 });
 it('loads once per period and revision, then mounts the Sankeys with the selected salary',async()=>{
  const data={revision:'r1',flow:{}},run=loader([()=>Promise.resolve(data)]);
  run.context.waveRoot='root:synthetic';run.load();run.load();
  expect(run.requests).toEqual(['/api/waves?period=2090']);expect(run.context.waveState).toBe('loading');
  await settle();
  expect(run.context.waveState).toBe('ready');expect(run.context.waveData).toBe(data);
  // The spending tab stays shown: the card redraws with its spending Sankey only; no route Sankey is rendered or mounted.
  expect(run.written.at(-1)).toContain('synthetic spending');expect(run.written.at(-1)).not.toContain('synthetic flows');
  expect(flat(run.spending)).toEqual([{rows:[{id:'synthetic-row'}],key:'2090|r1'}]);expect(run.mounted).toHaveLength(0);
  // Showing the salary diagram mounts only that route, with the selected salary.
  run.choose('privat');run.show();
  expect(flat(run.mounted)).toEqual([{data,options:{root:'root:synthetic',flow:'privat'}}]);expect(run.spending).toHaveLength(1);
  run.choose('erste');run.show();
  expect(flat(run.mounted.at(-1))).toEqual({bank:true,data,options:{bank:'erste'}});expect(run.mounted).toHaveLength(2);
 });
 it('switches by disposing the shown diagram and drawing only the next one, remembering the bank and crypto choice (UIP-09)',async()=>{
  const data={revision:'r1',flow:{}},run=loader([()=>Promise.resolve(data)]);let disposed=0;
  Object.assign(run.context,{CSS:{escape:(v:string)=>v},disposeWaveSankey:()=>{disposed++;},disposeBankWaves:()=>{disposed++;}});
  run.load();await settle();
  const select=(id:string,group='')=>runInNewContext(`selectOverviewWave(${JSON.stringify(id)},${JSON.stringify(group)})`,run.context);
  const before=run.written.length;disposed=0;
  select('zen');
  expect(disposed).toBe(2);expect(run.written).toHaveLength(before+1);
  const zen=run.written.at(-1)!;
  expect(zen).toContain('<section data-bank-wave="zen">synthetic bank</section>');expect(zen.match(/data-bank-wave=/gu)).toHaveLength(1);
  expect(zen).not.toContain('synthetic spending');expect(zen).not.toContain('synthetic flows');
  expect(flat(run.mounted.at(-1))).toEqual({bank:true,data,options:{bank:'zen'}});
  // Back to spending: the Банки tab now opens ZEN, the Крипто tab its default direction.
  select('spending','spending');
  const spending=run.written.at(-1)!;
  expect(spending).toContain('data-wave-show="zen" data-wave-group="banks" aria-selected="false"');expect(spending).toContain('data-wave-show="in" data-wave-group="crypto"');
  expect(spending).not.toContain('ov-wave-sub');expect(run.spending.length).toBeGreaterThan(1);
  select('out');select('cash','cash');
  expect(run.written.at(-1)).toContain('data-wave-show="out" data-wave-group="crypto"');
  expect(flat(run.mounted.at(-1))).toEqual({data,options:{root:'',flow:'cash'}});
  // Choosing the shown diagram again draws nothing; an unknown id is ignored.
  const count=run.written.length;select('cash','cash');select('synthetic-unknown');expect(run.written).toHaveLength(count);
 });
 it('rejects Waves from another data revision and ignores a response for a superseded period',async()=>{
  const changed=loader([()=>Promise.resolve({revision:'r2',flow:{}})]);changed.choose('privat');changed.load();await settle();
  expect(changed.context.waveState).toBe('failed');expect(changed.context.waveData).toBeNull();expect(changed.written.at(-1)).toContain('data-action="retryWaves"');expect(changed.mounted).toHaveLength(0);
  let release:(value:unknown)=>void=()=>{};
  const stale=loader([()=>new Promise(resolve=>{release=resolve;}),()=>Promise.resolve({revision:'r1',flow:{},marker:'current'})]);
  stale.load();stale.context.period='2091';stale.load();await settle();
  release({revision:'r1',flow:{},marker:'stale'});await settle();
  expect(stale.requests).toEqual(['/api/waves?period=2090','/api/waves?period=2091']);
  expect(stale.context.waveKey).toBe('2091|r1');expect((stale.context.waveData as {marker:string}).marker).toBe('current');
 });
 it('keeps only the spending Sankey when the server has no Waves reader and waits for a closed detail page before drawing',async()=>{
  const unavailable=loader([()=>Promise.reject(new Error('WAVES_UNAVAILABLE'))]);unavailable.load();await settle();
  expect(unavailable.context.waveState).toBe('unavailable');expect(unavailable.written).toHaveLength(1);
  expect(unavailable.written[0]).not.toContain('synthetic flows');expect(unavailable.written[0]).not.toContain('aria-busy');expect(unavailable.written[0]!.endsWith(spendingBlock)).toBe(true);
  expect(unavailable.spending).toHaveLength(1);
  const hidden=loader([()=>Promise.resolve({revision:'r1',flow:{}})]);hidden.context.detailPage={hidden:false};hidden.load();await settle();
  expect(hidden.context.waveState).toBe('ready');expect(hidden.written).toHaveLength(0);expect(hidden.mounted).toHaveLength(0);expect(hidden.spending).toHaveLength(0);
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
