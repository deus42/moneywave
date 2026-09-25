import {createHash} from 'node:crypto';
import {parse} from 'csv-parse/sync';
import Decimal from 'decimal.js';
import {nearLedgerSchema,nearQuantities,type NearEvent} from '../workspace/near-ledger';
const Exact=Decimal.clone({precision:80});
export const nearSha=(bytes:Buffer|string)=>createHash('sha256').update(bytes).digest('hex');
export function parseNearExports(input:{account:string;capturedAt:string;through:string;csvs:Array<{kind:'transaction'|'receipt'|'staking'|'token';bytes:Buffer}>;systemCredits:string[];quotes:Array<{bytes:Buffer;url:string}>;checkpoint:{bytes:Buffer;observedAt:string}}){
 const events:NearEvent[]=[],sources:Array<{kind:string;sha256:string;url:string}>=[];
 const decimal=(v:string)=>{if(!/^-?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/iu.test(v))throw new Error('NEAR_INVALID_QUANTITY');return new Exact(v).toFixed();};
 for(const {kind,bytes} of input.csvs){
  const sha256=nearSha(bytes);sources.push({kind,sha256,url:`https://nearblocks.io/address/${input.account}`});
  const rows=parse(bytes,{columns:true,skip_empty_lines:true,bom:true}) as Record<string,string>[];
  if(!rows.length||rows.length>=5000)throw new Error('NEAR_EXPORT_COVERAGE_UNKNOWN');
  rows.forEach((r,i)=>{
   const from=kind==='staking'?r.Account:kind==='token'?r.Direction==='In'?r.Involved:r.Affected:r.From;
   const to=kind==='staking'?r.Contract:kind==='token'?r.Direction==='In'?r.Affected:r.Involved:r.To;
   if(kind==='token'?r.Affected!==input.account:![from,to].includes(input.account))throw new Error('NEAR_ACCOUNT_MISMATCH');
   if(!['Success','Failed'].includes(r.Status))throw new Error('NEAR_STATUS_UNKNOWN');
   events.push({kind,id:kind==='receipt'?r.Receipt:kind==='transaction'?r['Txn Hash']:`${sha256}:${i+2}`,transaction:r['Txn Hash'],at:r.Time.replace(' ','T')+'.000Z',block:r.Block,status:r.Status==='Success'?'success':'failed',method:r.Method??r.Type,from,to,
    quantity:decimal(r['Deposit Value']??r.Amount??r.Quantity),...(kind==='transaction'?{fee:decimal(r['Txn Fee'])}:{}),asset:kind==='token'?r.Contract:'NEAR',direction:kind==='token'?(r.Direction==='In'?'in':r.Direction==='Out'?'out':'self'):from===to?'self':from==='system'?'system':to===input.account?'in':'out',...(kind==='receipt'&&input.systemCredits.includes(r.Receipt)?{systemCredit:true}:{})});
  });
 }
 events.sort((a,b)=>a.at.localeCompare(b.at)||(BigInt(a.block)<BigInt(b.block)?-1:BigInt(a.block)>BigInt(b.block)?1:0)||a.id.localeCompare(b.id));
 const byDay=new Map<string,Record<string,{price:string;close?:string;url:string;sha:string}>>();
 for(const {bytes,url} of input.quotes){
  const u=new URL(url),pair=u.searchParams.get('symbol');
  if(!['NEARUSDT','EURUSDT'].includes(pair??'')||u.searchParams.get('interval')!=='1d')throw new Error('NEAR_QUOTE_PAIR');
  const sha=nearSha(bytes);sources.push({kind:pair!,sha256:sha,url});
  const rows=JSON.parse(bytes.toString()) as unknown[][];
  for(const row of rows){const day=new Date(Number(row[0])).toISOString().slice(0,10);if(day>input.through)continue;const record=byDay.get(day)??{};if(record[pair!]&&record[pair!].price!==String(row[1]))throw new Error('NEAR_QUOTE_CONFLICT');record[pair!]={price:decimal(String(row[1])),...(row[4]!==undefined&&Number(row[6])<Date.parse(input.capturedAt)?{close:decimal(String(row[4]))}:{}),url,sha};byDay.set(day,record);}
 }
 const prices=[...byDay.entries()].filter(([,q])=>q.NEARUSDT&&q.EURUSDT).map(([date,q])=>({date,nearUsdt:q.NEARUSDT.price,eurUsdt:q.EURUSDT.price,...(q.NEARUSDT.close&&q.EURUSDT.close?{nearCloseUsdt:q.NEARUSDT.close,eurCloseUsdt:q.EURUSDT.close}:{}),sourceUrl:q.NEARUSDT.url,evidenceSha256:q.NEARUSDT.sha})).sort((a,b)=>a.date.localeCompare(b.date));
 const checkpoint=JSON.parse(input.checkpoint.bytes.toString()).result;
 if(!checkpoint||!/^[0-9]+$/u.test(checkpoint.amount)||!/^[0-9]+$/u.test(checkpoint.locked)||checkpoint.locked!=='0')throw new Error('NEAR_CHECKPOINT_INVALID');
 const native=new Exact(checkpoint.amount).div(new Exact(10).pow(24)),reconstructed=new Exact(nearQuantities({account:input.account,events},input.through).native),residual=native.minus(reconstructed);
 return nearLedgerSchema.parse({version:1,account:input.account,capturedAt:input.capturedAt,from:events[0].at.slice(0,10),through:input.through,precision:'nearblocks_export',sources,events,prices,reconciliation:{observedAt:input.checkpoint.observedAt,nativeQuantity:native.toFixed(),reconstructedQuantity:reconstructed.toFixed(),residual:residual.toFixed(),status:residual.isZero()?'matched':'difference',evidenceSha256:nearSha(input.checkpoint.bytes)}});
}
