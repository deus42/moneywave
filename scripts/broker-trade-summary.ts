import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const run=promisify(execFile);
export interface BrokerTradeRow {symbol:string;name:string;assetClass:string;boughtQuantity:string;boughtPrice:string;boughtProceeds:string;soldQuantity:string;soldPrice:string;soldProceeds:string}
export interface BrokerTradeSummary {sourceSha256:string;rows:BrokerTradeRow[];rounding:Array<{assetClass:string;boughtMinor:string;soldMinor:string}>;datedTrades:false}
export interface BrokerTradeSource {read():Promise<BrokerTradeSummary|null>}
const numeric=(s:string)=>{if(!/^-?(?:\d{1,3}(?:,\d{3})*|\d+)(?:\.\d+)?$/u.test(s))throw new Error('TRADE_SUMMARY_NUMBER');return s.replaceAll(',','');};
export function parseBrokerTrades(text:string,sourceSha256:string):BrokerTradeSummary{
 const rows:BrokerTradeRow[]=[],totals=new Map<string,[bigint,bigint]>();let assetClass='';
 const cents=(s:string)=>{const n=numeric(s);if(!/^-?\d+\.\d{2}$/u.test(n))throw new Error('TRADE_SUMMARY_MONEY');return BigInt(n.replace('.',''));};
 for(const page of text.split('\f').filter(p=>/^Trade Summary(?:\s| \(Cont\.\))/u.test(p)))for(const line of page.split('\n')){
  const kind=/^(ETFs|Stocks|Options) \(USD\)$/u.exec(line.trim());if(kind){assetClass=kind[1]!;continue;}
  const c=line.trim().split(/\s{2,}/u);
  if(c.length===3&&c[0]!.startsWith('Total')){const key=c[0]==='Total'?assetClass:'all';if(totals.has(key))throw new Error('TRADE_SUMMARY_DUPLICATE_TOTAL');totals.set(key,[cents(c[1]!),cents(c[2]!)]);continue;}
  if(!assetClass||c.length<2||!/^[-\d]/u.test(c.at(-1)!))continue;
  if(c.length!==9)throw new Error('TRADE_SUMMARY_LAYOUT');
  const numbers=c.slice(3).map(numeric);rows.push({symbol:c[0]!,name:c[1]!,assetClass,boughtQuantity:numbers[0]!,boughtPrice:numbers[1]!,boughtProceeds:numbers[2]!,soldQuantity:numbers[3]!,soldPrice:numbers[4]!,soldProceeds:numbers[5]!});
 }
 if(!rows.length||rows.length>1000||new Set(rows.map(r=>r.assetClass+':'+r.symbol)).size!==rows.length)throw new Error('TRADE_SUMMARY_INVALID');
 const rounding:BrokerTradeSummary['rounding']=[];
 for(const key of new Set(['all',...rows.map(r=>r.assetClass)])){
  const total=totals.get(key),selected=rows.filter(r=>key==='all'||r.assetClass===key);if(!total)throw new Error('TRADE_SUMMARY_TOTAL_MISMATCH');
  const bought=selected.reduce((n,r)=>n+cents(r.boughtProceeds),0n)-total[0],sold=selected.reduce((n,r)=>n+cents(r.soldProceeds),0n)-total[1];
  // Printed rows and totals round independently. Retain bounded residuals instead of altering source rows.
  if(bought < -2n||bought > 2n||sold < -2n||sold > 2n)throw new Error('TRADE_SUMMARY_TOTAL_MISMATCH');
  if(bought||sold)rounding.push({assetClass:key,boughtMinor:String(bought),soldMinor:String(sold)});
 }
 return {sourceSha256,rows,rounding,datedTrades:false};
}
// Host-only, parameter-free source read. Private PDF bytes remain local and never become process arguments or logs.
export class BrokerTrades implements BrokerTradeSource{
 private cached:BrokerTradeSummary|null=null;
 private readonly get:<T>(sql:string,params?:readonly (string|number)[])=>Promise<T|undefined>;
 constructor(get:<T>(sql:string,params?:readonly (string|number)[])=>Promise<T|undefined>){this.get=get;}
 async read():Promise<BrokerTradeSummary|null>{
  const r=await this.get<{report:string}>('SELECT r.payload_json AS report FROM workspace_state s JOIN workspace_reports r ON r.digest=s.report_digest WHERE s.id=1');
  const hash=r?JSON.parse(r.report).brokerage?.sourceSha256:null;if(!hash)return null;
  if(this.cached?.sourceSha256===hash)return this.cached;
  const source=await this.get<{encrypted_bytes:Buffer}>('SELECT encrypted_bytes FROM import_artifacts WHERE sha256=?',[hash]);
  if(!source||source.encrypted_bytes.length>20e6||createHash('sha256').update(source.encrypted_bytes).digest('hex')!==hash)throw new Error('BROKER_SOURCE_INVALID');
  // execFile's promisified form does not take stdin; write it into the child pipe explicitly.
  const job=run('/opt/homebrew/bin/pdftotext',['-layout','-','-'],{maxBuffer:10e6,timeout:15000});
  job.child.stdin!.end(source.encrypted_bytes);
  const {stdout}=await job;return this.cached=parseBrokerTrades(stdout,hash);
 }
}
