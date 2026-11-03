import {createHash} from 'node:crypto';
import Decimal from 'decimal.js';
import {nearLedgerSchema,nearQuantities,type NearEvent,type NearLedger} from '../workspace/near-ledger';

/** One owner click brings the NEAR ledger up to date from public chain data (MW-055, near-ledger.md «One-click refresh»).
    NearBlocks only lists what happened; exact yoctoNEAR, status and logs come from archival RPC, and the account balance
    checks the result. Earlier events and epochs are never rewritten. */
const Exact=Decimal.clone({precision:80});
const YOCTO=new Exact(10).pow(24);
const API='https://api.nearblocks.io/v1/account/';
export const NEAR_RPC_HOSTS=['https://archival-rpc.mainnet.fastnear.com','https://archival-rpc.mainnet.near.org'];
const QUOTES='https://data-api.binance.vision/api/v3/klines';
const RESPONSE_LIMIT=8*1024*1024;
/** Exact chain data leaves the export-era residual unchanged, so a larger move means evidence the rules do not explain. */
export const NEAR_RESIDUAL_TOLERANCE='0.05';
const EPOCH_BLOCKS=43200n,EPOCH_DRIFT=10;
const sha=(v:Buffer|string)=>createHash('sha256').update(v).digest('hex');
const iso=(ns:string|number|bigint)=>new Date(Number(BigInt(ns)/1000000n)).toISOString();
const near=(yocto:string|bigint)=>new Exact(String(yocto)).div(YOCTO).toFixed();
/** near-staking.com rounds half up to 0.01 NEAR; archival pool views reproduce its rows with the same rule. */
const cents=(value:Decimal)=>value.toDecimalPlaces(2,Decimal.ROUND_HALF_UP).toFixed(2);

export interface NearArtifact {bytes:Buffer;kind:string}
export interface NearChainDeps {fetch?:typeof fetch;now?:()=>Date;wait?:(ms:number)=>Promise<void>;onProgress?:()=>void;budgetMs?:number}
type Action=string|{FunctionCall?:{method_name:string;deposit:string};Transfer?:{deposit:string};DeleteAccount?:{beneficiary_id:string};[kind:string]:unknown};
interface Outcome {id:string;block_hash:string;outcome:{status:Record<string,unknown>;tokens_burnt:string;logs:string[];executor_id:string}}
interface Receipt {receipt_id:string;predecessor_id:string;receiver_id:string;receipt?:{Action?:{actions:Action[]}}}
export interface NearTxStatus {status:Record<string,unknown>;transaction:{hash:string;signer_id:string;receiver_id:string;actions:Action[]};transaction_outcome:Outcome;receipts_outcome:Outcome[];receipts?:Receipt[]}
export interface NearBlockHeader {height:number;timestamp_nanosec:string;epoch_id:string}
const methodOf=(action:Action)=>{
 const kind=typeof action==='string'?action:Object.keys(action)[0];
 if(typeof action!=='string'&&action.FunctionCall)return action.FunctionCall.method_name;
 return kind.replace(/([a-z])([A-Z])/gu,'$1_$2').toUpperCase();
};
const depositOf=(actions:Action[])=>actions.reduce((sum,a)=>typeof a==='string'?sum:sum+BigInt(a.FunctionCall?.deposit??a.Transfer?.deposit??0),0n);
const failed=(status:Record<string,unknown>)=>'Failure' in status;
const direction=(account:string,from:string,to:string):NearEvent['direction']=>from===to?'self':from==='system'?'system':to===account?'in':'out';
const STAKING:Record<string,string>={deposited:'DEPOSIT',staking:'STAKE',unstaking:'UNSTAKE',withdrawing:'WITHDRAW'};

/** The ledger rows of one executed transaction: the signer's fee, every receipt touching the account and pool log events. */
export async function nearTransactionEvents(account:string,tx:NearTxStatus,block:(hash:string)=>Promise<NearBlockHeader>):Promise<NearEvent[]>{
 if('Unknown' in tx.status||!tx.receipts_outcome.every(o=>!('Unknown' in o.outcome.status)))throw new Error('NEAR_TRANSACTION_PENDING');
 const hash=tx.transaction.hash,{signer_id:signer,receiver_id:receiver,actions}=tx.transaction,events:NearEvent[]=[];
 if([signer,receiver].includes(account)){
  const head=await block(tx.transaction_outcome.block_hash);
  const fee=[tx.transaction_outcome,...tx.receipts_outcome].reduce((sum,o)=>sum+BigInt(o.outcome.tokens_burnt),0n);
  events.push({kind:'transaction',id:hash,transaction:hash,at:iso(head.timestamp_nanosec),block:String(head.height),status:failed(tx.status)?'failed':'success',method:methodOf(actions[0]),from:signer,to:receiver,quantity:near(depositOf(actions)),fee:near(fee),asset:'NEAR',direction:direction(account,signer,receiver)});
 }
 const outcomes=new Map(tx.receipts_outcome.map(o=>[o.id,o]));
 // RPC omits the local receipt of a transaction signed to itself; it carries the transaction's own actions.
 const first=tx.transaction_outcome.outcome.status.SuccessReceiptId as string|undefined,receipts=[...(tx.receipts??[])];
 if(first&&!receipts.some(r=>r.receipt_id===first))receipts.unshift({receipt_id:first,predecessor_id:signer,receiver_id:receiver,receipt:{Action:{actions}}});
 // Only protocol-issued beneficiary payouts from a successful DeleteAccount are classified as credits (as in the export import).
 const credit=!failed(tx.status)&&actions.some(a=>typeof a!=='string'&&a.DeleteAccount?.beneficiary_id===account);
 for(const r of receipts){
  const own=r.receipt?.Action?.actions,outcome=outcomes.get(r.receipt_id);
  if(!own||!outcome||![r.predecessor_id,r.receiver_id].includes(account))continue;
  const head=await block(outcome.block_hash);
  events.push({kind:'receipt',id:r.receipt_id,transaction:hash,at:iso(head.timestamp_nanosec),block:String(head.height),status:failed(outcome.outcome.status)?'failed':'success',method:own.length?methodOf(own[0]):'',from:r.predecessor_id,to:r.receiver_id,quantity:near(depositOf(own)),asset:'NEAR',direction:direction(account,r.predecessor_id,r.receiver_id),...(credit&&r.predecessor_id==='system'&&r.receiver_id===account?{systemCredit:true}:{})});
 }
 const log=new RegExp(`^@${account.replace(/[.\\-]/gu,'\\$&')} (deposited|staking|unstaking|withdrawing) (\\d+)`,'u');let index=0;
 for(const o of tx.receipts_outcome)for(const line of o.outcome.logs){
  const m=log.exec(line);if(!m)continue;
  const head=await block(o.block_hash);
  events.push({kind:'staking',id:`${hash}:${index++}`,transaction:hash,at:iso(head.timestamp_nanosec),block:String(head.height),status:failed(o.outcome.status)?'failed':'success',method:STAKING[m[1]],from:account,to:o.outcome.executor_id,quantity:near(m[2]),asset:'NEAR',direction:direction(account,account,o.outcome.executor_id)});
 }
 return events;
}

export interface NearTokenRow {event_index:string;affected_account_id:string;involved_account_id:string|null;delta_amount:string;cause:string;transaction_hash:string;block_timestamp:string;block:{block_height:number};outcomes:{status:boolean};ft:{contract:string;decimals:number}}
export function nearTokenEvent(account:string,row:NearTokenRow):NearEvent{
 if(row.affected_account_id!==account||!/^-?\d+$/u.test(row.delta_amount))throw new Error('NEAR_ACCOUNT_MISMATCH');
 const incoming=!row.delta_amount.startsWith('-'),involved=row.involved_account_id??'system',quantity=new Exact(row.delta_amount.replace('-','')).div(new Exact(10).pow(row.ft.decimals));
 const from=incoming?involved:account,to=incoming?account:involved;
 return {kind:'token',id:`${row.transaction_hash}:${row.event_index}`,transaction:row.transaction_hash,at:iso(row.block_timestamp),block:String(row.block.block_height),status:row.outcomes.status?'success':'failed',method:row.cause,from,to,quantity:quantity.toFixed(),asset:row.ft.contract,direction:incoming?'in':'out'};
}

type Price=NearLedger['prices'][number];
/** Later candles of the day complete an earlier capture only when they are the same candle: the open must match. */
export function mergeNearPrices(prior:Price[],candles:Array<{bytes:Buffer;url:string;pair:'NEARUSDT'|'EURUSDT'}>,capturedAt:string,through:string):Price[]{
 const byDay=new Map<string,Partial<Record<'NEARUSDT'|'EURUSDT',{open:string;close?:string;url:string;sha:string}>>>();
 for(const {bytes,url,pair} of candles){
  const rows=JSON.parse(bytes.toString()) as unknown[][];
  if(!Array.isArray(rows))throw new Error('NEAR_QUOTE_INVALID');
  for(const row of rows){
   const day=new Date(Number(row[0])).toISOString().slice(0,10);if(day>through)continue;
   const open=new Exact(String(row[1])),close=new Exact(String(row[4]));
   if(!open.gt(0)||!close.gt(0))throw new Error('NEAR_QUOTE_INVALID');
   (byDay.get(day)??byDay.set(day,{}).get(day)!)[pair]={open:open.toFixed(),...(Number(row[6])<Date.parse(capturedAt)?{close:close.toFixed()}:{}),url,sha:sha(bytes)};
  }
 }
 const merged=new Map(prior.map(p=>[p.date,p]));
 for(const [date,{NEARUSDT:n,EURUSDT:e}] of byDay){
  if(!n||!e)continue;
  const old=merged.get(date);
  if(old&&(old.nearCloseUsdt!==undefined||!new Exact(old.nearUsdt).eq(n.open)||!new Exact(old.eurUsdt).eq(e.open)||!n.close||!e.close))continue;
  merged.set(date,{date,nearUsdt:old?.nearUsdt??n.open,eurUsdt:old?.eurUsdt??e.open,...(n.close&&e.close?{nearCloseUsdt:n.close,eurCloseUsdt:e.close}:{}),sourceUrl:n.url,evidenceSha256:n.sha});
 }
 return [...merged.values()].sort((a,b)=>a.date.localeCompare(b.date));
}

type Observation=NonNullable<NearLedger['stakingHistory']>['observations'][number];
const poolEvents=(events:NearEvent[],pool:string)=>events.filter(e=>e.kind==='staking'&&e.to===pool&&e.status==='success'&&['DEPOSIT','WITHDRAW'].includes(e.method));
const principal=(events:NearEvent[],after:bigint,through:bigint|null)=>events.reduce((sum,e)=>{const block=BigInt(e.block);return block>after&&(through===null||block<=through)?(e.method==='DEPOSIT'?sum.add(e.quantity):sum.minus(e.quantity)):sum;},new Exact(0));

/** The ledger with everything new added: prior rows stay as they are and the account balance checks the result. */
export function mergeNearSupplement(prior:NearLedger,input:{events:NearEvent[];observations:Observation[];prices:Price[];sources:NearLedger['sources'];checkpoint:{amount:string;locked:string};checkpointBytes:Buffer;capturedAt:string}):{ledger:NearLedger;changed:boolean}{
 const known=new Set(prior.events.map(e=>e.kind+':'+e.id)),added=input.events.filter(e=>!known.has(e.kind+':'+e.id));
 const events=[...prior.events,...added].sort((a,b)=>a.at.localeCompare(b.at)||(BigInt(a.block)<BigInt(b.block)?-1:BigInt(a.block)>BigInt(b.block)?1:0)||a.id.localeCompare(b.id));
 const seen=new Set((prior.stakingHistory?.observations??[]).map(o=>o.pool+':'+o.epoch)),observations=input.observations.filter(o=>!seen.has(o.pool+':'+o.epoch));
 const pricesChanged=JSON.stringify(input.prices)!==JSON.stringify(prior.prices),changed=added.length>0||observations.length>0||pricesChanged;
 if(!/^[0-9]+$/u.test(input.checkpoint.amount)||input.checkpoint.locked!=='0')throw new Error('NEAR_CHECKPOINT_INVALID');
 const through=[prior.through,input.capturedAt.slice(0,10)].sort().at(-1)!;
 const native=new Exact(input.checkpoint.amount).div(YOCTO),reconstructed=new Exact(nearQuantities({account:prior.account,events},through).native),residual=native.minus(reconstructed);
 if(residual.minus(prior.reconciliation.residual).abs().gt(NEAR_RESIDUAL_TOLERANCE))throw new Error('NEAR_RESIDUAL_JUMP');
 const known256=new Set(prior.sources.map(s=>s.sha256));
 return {changed,ledger:nearLedgerSchema.parse({...prior,capturedAt:input.capturedAt,through,events,prices:input.prices,sources:[...prior.sources,...input.sources.filter(s=>!known256.has(s.sha256))],...(prior.stakingHistory?{stakingHistory:{...prior.stakingHistory,source:observations.length?'near-staking.com+archival-rpc':prior.stakingHistory.source,observations:[...prior.stakingHistory.observations,...observations]}}:{}),reconciliation:{observedAt:input.capturedAt,nativeQuantity:native.toFixed(),reconstructedQuantity:reconstructed.toFixed(),residual:residual.toFixed(),status:residual.isZero()?'matched':'difference',evidenceSha256:sha(input.checkpointBytes)}})};
}

/** All public reads of one click: bounded, no credentials or redirects, only the public account and its returned hashes. */
export async function fetchNearSupplement(prior:NearLedger,deps:NearChainDeps={}){
 const request=deps.fetch??fetch,now=deps.now??(()=>new Date()),wait=deps.wait??(ms=>new Promise<void>(r=>setTimeout(r,ms))),deadline=now().getTime()+(deps.budgetMs??200_000);
 const artifacts:NearArtifact[]=[],sources:NearLedger['sources']=[],account=prior.account;
 const evidence=(bytes:Buffer,kind:string,url:string)=>{artifacts.push({bytes,kind});sources.push({kind,sha256:sha(bytes),url});};
 const spent=()=>now().getTime()>=deadline;
 async function bounded(url:string,init:RequestInit={}){
  const response=await request(url,{...init,redirect:'error',credentials:'omit',signal:AbortSignal.timeout(25_000)} as RequestInit);
  if(response.status===429)return null;
  if(!response.ok)throw new Error('NEAR_SOURCE_UNAVAILABLE');
  const bytes=Buffer.from(await response.arrayBuffer());
  if(bytes.length>RESPONSE_LIMIT)throw new Error('NEAR_SOURCE_TOO_LARGE');
  return bytes;
 }
 // Public archives limit anonymous clients: wait and alternate between them within the click's budget.
 async function rpc(method:string,params:unknown):Promise<{bytes:Buffer;result:never}>{
  const body=JSON.stringify({jsonrpc:'2.0',id:'moneywave',method,params});
  for(let attempt=0;;attempt++){
   deps.onProgress?.();
   let bytes:Buffer|null=null,reason='';
   try{bytes=await bounded(NEAR_RPC_HOSTS[attempt%NEAR_RPC_HOSTS.length],{method:'POST',headers:{'Content-Type':'application/json'},body});}catch{reason='NEAR_SOURCE_UNAVAILABLE';}
   if(bytes){
    const parsed=JSON.parse(bytes.toString()) as {result?:unknown;error?:{cause?:{name?:string}}};
    if(parsed.error){if(parsed.error.cause?.name==='UNKNOWN_BLOCK')throw new Error('NEAR_UNKNOWN_BLOCK');reason='NEAR_RPC_FAILED';}
    else return {bytes,result:parsed.result as never};
   }
   if(attempt>=7||spent())throw new Error(reason||'NEAR_RPC_LIMITED');
   await wait(1500*(attempt+1));
  }
 }
 async function listed<T extends {block?:{block_height:number};receipt_block?:{block_height:number}}>(path:string,after:bigint,kind:string):Promise<T[]>{
  const rows:T[]=[];let cursor='';
  for(let page=0;page<40;page++){
   const url=`${API}${encodeURIComponent(account)}/${path}?per_page=25&order=desc${cursor?`&cursor=${encodeURIComponent(cursor)}`:''}`;
   let bytes:Buffer|null=null;
   for(let attempt=0;attempt<5&&!bytes;attempt++){deps.onProgress?.();bytes=await bounded(url);if(!bytes){if(spent())break;await wait(13_000);}}
   if(!bytes)throw new Error('NEAR_LIST_LIMITED');
   evidence(bytes,kind,url);
   const data=JSON.parse(bytes.toString()) as {txns?:T[];cursor?:string};
   if(!Array.isArray(data.txns))throw new Error('NEAR_LIST_INVALID');
   rows.push(...data.txns);
   const lowest=data.txns.at(-1),height=lowest?BigInt(lowest.receipt_block?.block_height??lowest.block?.block_height??0):0n;
   if(!data.cursor||!data.txns.length||height<=after)return rows.filter(r=>BigInt(r.receipt_block?.block_height??r.block?.block_height??0)>after);
   cursor=data.cursor;
  }
  throw new Error('NEAR_LIST_TOO_LONG');
 }
 const lastBlock=(kind:NearEvent['kind'])=>prior.events.reduce((max,e)=>e.kind===kind&&BigInt(e.block)>max?BigInt(e.block):max,0n);

 const checkpoint=await rpc('query',{request_type:'view_account',finality:'final',account_id:account});
 evidence(checkpoint.bytes,'near_account_checkpoint',NEAR_RPC_HOSTS[0]);
 const transactions=await listed<{transaction_hash:string;signer_account_id:string;block:{block_height:number}}>('txns-only',lastBlock('transaction'),'near_activity_list');
 const receipts=await listed<{transaction_hash:string;predecessor_account_id:string;receipt_block:{block_height:number}}>('receipts',lastBlock('receipt'),'near_activity_list');
 const tokens=await listed<NearTokenRow>('ft-txns',lastBlock('token'),'near_activity_list');

 const blocks=new Map<string,Promise<NearBlockHeader>>();
 const block=(id:string|number)=>{const key=String(id);if(!blocks.has(key))blocks.set(key,rpc('block',{block_id:id}).then(r=>(r.result as {header:NearBlockHeader}).header));return blocks.get(key)!;};
 const signers=new Map<string,string>();
 for(const r of receipts)signers.set(r.transaction_hash,r.predecessor_account_id);
 for(const t of transactions)signers.set(t.transaction_hash,t.signer_account_id);
 const events:NearEvent[]=[];
 for(const [hash,signer] of signers){
  const status=await rpc('EXPERIMENTAL_tx_status',{tx_hash:hash,sender_account_id:signer,wait_until:'NONE'}).catch(error=>{if(signer===account)throw error;return rpc('EXPERIMENTAL_tx_status',{tx_hash:hash,sender_account_id:account,wait_until:'NONE'});});
  evidence(status.bytes,'near_rpc_receipt',NEAR_RPC_HOSTS[0]);
  events.push(...await nearTransactionEvents(account,status.result as NearTxStatus,block));
 }
 events.push(...tokens.map(row=>nearTokenEvent(account,row)));

 const capturedAt=now().toISOString(),through=[prior.through,capturedAt.slice(0,10)].sort().at(-1)!;
 const firstOpen=prior.prices.find(p=>p.nearCloseUsdt===undefined)?.date,last=prior.prices.at(-1)?.date??prior.from;
 const start=firstOpen??new Date(Date.parse(last)+86_400_000).toISOString().slice(0,10);
 let prices=prior.prices;
 if(start<=through){
  const candles=[];
  for(const pair of ['NEARUSDT','EURUSDT'] as const){
   const url=`${QUOTES}?symbol=${pair}&interval=1d&startTime=${Date.parse(start)}&endTime=${Date.parse(through)+86_399_999}&limit=1000`;
   deps.onProgress?.();
   const bytes=await bounded(url);if(!bytes)throw new Error('NEAR_QUOTES_LIMITED');
   evidence(bytes,pair,url);candles.push({bytes,url,pair});
  }
  prices=mergeNearPrices(prior.prices,candles,capturedAt,through);
 }

 const all=[...prior.events,...events.filter(e=>!prior.events.some(p=>p.kind===e.kind&&p.id===e.id))];
 const observations:Observation[]=[];let partial=false;
 const known=prior.stakingHistory?.observations??[],pools=[...new Set(all.filter(e=>e.kind==='staking').map(e=>e.to))];
 if(prior.stakingHistory)try{
  const final=BigInt(((await rpc('block',{finality:'final'})).result as {header:NearBlockHeader}).header.height);
  /** The epoch after the one marked by `from`: near-staking.com numbers an epoch by the last block of the previous one. */
  async function nextEpochEnd(from:bigint):Promise<bigint|null>{
   const epoch=(await existing(from+1n)).epoch_id;
   for(let extra=0n;extra<=BigInt(EPOCH_DRIFT);extra++){
    const candidate=from+EPOCH_BLOCKS+extra;
    if(candidate>=final)return null;
    if((await existing(candidate+1n)).epoch_id!==epoch)return candidate;
   }
   throw new Error('NEAR_STAKING_EPOCH_GAP');
  }
  async function existing(height:bigint):Promise<NearBlockHeader>{
   for(let skipped=0n;skipped<5n;skipped++){try{return await block(Number(height+skipped));}catch(error){if((error as Error).message!=='NEAR_UNKNOWN_BLOCK')throw error;}}
   throw new Error('NEAR_UNKNOWN_BLOCK');
  }
  /** A skipped height has no state of its own: the block before it holds the same balance. */
  async function poolView(pool:string,height:bigint){
   const args_base64=Buffer.from(JSON.stringify({account_id:account})).toString('base64');
   for(let back=0n;;back++){
    try{return await rpc('query',{request_type:'call_function',block_id:Number(height-back),account_id:pool,method_name:'get_account',args_base64});}
    catch(error){if((error as Error).message!=='NEAR_UNKNOWN_BLOCK'||back>=4n)throw error;}
   }
  }
  const ends=new Map<bigint,Promise<bigint|null>>();
  for(const pool of pools){
   const moves=poolEvents(all,pool),rows=known.filter(o=>o.pool===pool).sort((a,b)=>BigInt(a.epoch)<BigInt(b.epoch)?-1:1),point=rows.at(-1);
   // A pool without an epoch row keeps its gap visible; its first row needs the grid of another pool.
   if(!point)continue;
   let from=BigInt(point.endBlock),total=new Exact(point.staked).add(point.unstaked);
   for(;;){
    const left=total.add(principal(moves,from,null));
    if(left.abs().lt('0.01')&&!moves.some(e=>BigInt(e.block)>from))break;
    if(spent()){partial=true;break;}
    if(!ends.has(from))ends.set(from,nextEpochEnd(from));
    const end=await ends.get(from)!;
    if(end===null)break;
    const view=await poolView(pool,end);
    const raw=Buffer.from((view.result as {result:number[]}).result),data=JSON.parse(raw.toString()) as {staked_balance:string;unstaked_balance:string};
    if(!/^\d+$/u.test(data.staked_balance)||!/^\d+$/u.test(data.unstaked_balance))throw new Error('NEAR_ARCHIVE_QUANTITY_INVALID');
    const staked=new Exact(data.staked_balance).div(YOCTO),unstaked=new Exact(data.unstaked_balance).div(YOCTO),next=staked.add(unstaked);
    const head=await block(Number(end)).catch(()=>existing(end));
    evidence(view.bytes,'near_archival_epoch',NEAR_RPC_HOSTS[0]);
    observations.push({pool,epoch:String(from),endBlock:String(end),at:new Date(Math.floor(Number(BigInt(head.timestamp_nanosec)/1000000n)/60000)*60000).toISOString(),staked:cents(staked),unstaked:cents(unstaked),reward:cents(Exact.max(0,next.minus(total).minus(principal(moves,from,end)))),evidenceSha256:sha(view.bytes)});
    total=next;from=end;
   }
  }
 }catch(error){if(!['NEAR_RPC_LIMITED','NEAR_RPC_FAILED','NEAR_SOURCE_UNAVAILABLE'].includes((error as Error).message))throw error;partial=true;}

 return {events,observations,prices,artifacts,sources,partial,capturedAt,checkpoint:checkpoint.result as {amount:string;locked:string},checkpointBytes:checkpoint.bytes};
}
