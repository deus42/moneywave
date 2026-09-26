import {parse} from 'csv-parse/sync';
import {parseMinorUnits} from '@/domain/money';
import {hmacIdentifier,maskIdentifier} from '@/domain/privacy';
import {parseBankDate,stableDigest} from './workbook';
import type {NormalizationResult,NormalizedSourceRow,OwnershipContext,ProbeResult,ReconciliationSummary,StatementAdapter} from './types';

export const ZEN_HEADERS=['Date','Transaction type','Description','Settlement amount','Settlement currency','Original amount','Original currency','Currency rate','Fee description','Fee amount','Fee currency','Balance'];
interface ParsedZen {identifier:string;from:string;to:string;opening:bigint;closing:bigint;income:bigint;outcome:bigint;rows:Array<{line:number;values:string[]}>}
const abs=(n:bigint)=>n<0n?-n:n;
function date(value:string){
 const m=value.trim().match(/^(\d{1,2}) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d{4})$/u);
 if(!m)throw new Error('ZEN_DATE_INVALID');
 const result=parseBankDate(`${m[1]}.${['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'].indexOf(m[2]!)+1}.${m[3]}`);
 if(!result)throw new Error('ZEN_DATE_INVALID');return result;
}
/** Settlement includes the statement's signed fee; originals are evidence, not extra legs. */
export class ZenStatementAdapter implements StatementAdapter<ParsedZen>{
 constructor(private readonly options:{identifierKey:Buffer}){}
 probe(bytes:Buffer):ProbeResult{try{this.parse(bytes);return {matched:true,kind:'zen_personal'};}catch{return {matched:false,reasonCode:'FORMAT_UNSUPPORTED'};}}
 parse(bytes:Buffer):ParsedZen{
  if(!bytes.length||bytes.length>25*1024*1024)throw new Error('ZEN_ARTIFACT_SIZE');
  let records:Array<{record:string[];info:{lines:number}}>;
  try{records=parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes),{bom:true,relax_column_count:true,info:true,max_record_size:65536}) as unknown as typeof records;}catch{throw new Error('ZEN_CSV_INVALID');}
  const header=records.findIndex(r=>JSON.stringify(r.record)===JSON.stringify(ZEN_HEADERS));
  if(header<0||header>100||records.length>100100)throw new Error('ZEN_HEADERS_UNSUPPORTED');
  const meta=records.slice(0,header).map(r=>r.record),identifiers=meta.filter(r=>r.length===1&&/^Local IBAN\s*\/\s*Account Number:/iu.test(r[0]!)).flatMap(r=>r[0]!.match(/\b[A-Z]{2}\d{2}[A-Z0-9]{10,30}\b/gu)??[]);
  const period=meta.find(r=>r.length===1&&/^Date:/u.test(r[0]!))?.[0]?.match(/^Date: (.+) to (.+)$/u);
  if(identifiers.length!==1||!period)throw new Error('ZEN_METADATA_INVALID');
  const control=(name:string)=>{const r=meta.filter(r=>r[0]===name);if(r.length!==1||r[0]!.length!==3||r[0]![2]!=='EUR')throw new Error('ZEN_CONTROL_INVALID');return parseMinorUnits(r[0]![1]!,'EUR');};
  const rows=records.slice(header+1).filter(r=>r.record.some(v=>v.trim())&&!(r.record.length===1&&/^(This is a computer-generated document\.|UAB ZEN\.COM is an electronic money institution)/u.test(r.record[0]!))).map(r=>({line:r.info.lines,values:r.record}));
  return {identifier:identifiers[0]!,from:date(period[1]!),to:date(period[2]!),opening:control('Opening balance:'),closing:control('Closing balance:'),income:control('Total income:'),outcome:abs(control('Total outcome:')),rows};
 }
 discoverAccounts(parsed:ParsedZen){return [{identifierHash:hmacIdentifier(parsed.identifier,this.options.identifierKey),display:maskIdentifier(parsed.identifier),currencies:['EUR']}];}
 normalize(parsed:ParsedZen,context:OwnershipContext):NormalizationResult{
  const ownIdentifierHash=this.discoverAccounts(parsed)[0]!.identifierHash;
  return {kind:'zen_personal',rows:parsed.rows.map(({line,values:v}):NormalizedSourceRow=>{
   const fingerprint=stableDigest([ownIdentifierHash,...v]),sourceRecordId=stableDigest([line,fingerprint]);
   const base={sourceRowNumber:line,sourceRecordId,dedupeFingerprint:fingerprint,observations:[],sourceMetadata:{}};
   try{
    if(v.length!==12||v[4]!=='EUR')throw new Error('ZEN_ROW_FORMAT');
    const occurredAt=date(v[0]!),amountMinor=parseMinorUnits(v[3]!,'EUR'),balance=parseMinorUnits(v[11]!,'EUR');
    const fee=v[9]?parseMinorUnits(v[9],v[10]!):0n;
    if(occurredAt<parsed.from||occurredAt>parsed.to||fee>0n||(fee!==0n&&v[10]!=='EUR')||abs(fee)>abs(amountMinor))throw new Error('ZEN_ROW_CONTROL');
    const sourceAmountMinor=v[5]?parseMinorUnits(v[5],v[6]!):undefined;
    const direction=amountMinor<0n?'debit':'credit';
    const sourceMetadata={datePrecision:'day',providerType:v[1]!,statementCategory:/transfer/iu.test(v[1]!)?'transfer':v[1]==='Exchange money'?'currency exchange':null,explicitFeeMinor:abs(fee).toString(),explicitFeeCurrency:'EUR',feeDescription:v[8]!,currencyRate:v[7]!,balanceMinor:balance.toString(),statementFrom:parsed.from,statementTo:parsed.to,openingMinor:parsed.opening.toString(),closingMinor:parsed.closing.toString(),incomeMinor:parsed.income.toString(),outcomeMinor:parsed.outcome.toString()};
    const target=context.ownership.get(ownIdentifierHash);
    if(!target)return {...base,sourceMetadata,state:'unresolved',reasonCode:'OWNERSHIP_MAPPING_REQUIRED'};
    const tokens=v[2]!.match(/\b[A-Z]{2}\d{2}[A-Z0-9]{10,30}\b/gu)??[];
    return {...base,sourceMetadata,state:'posted',direction,observations:[{id:stableDigest([sourceRecordId,target.accountId]),sourceRecordId,provider:'zen',accountId:target.accountId,ownerScope:target.ownerScope,direction,amountMinor,currency:'EUR',occurredAt,ownIdentifierHash,description:v[2]!,resultingBalanceMinor:balance,resultingBalanceCurrency:'EUR',...(tokens.length===1?{counterpartyIdentifierHash:hmacIdentifier(tokens[0]!,this.options.identifierKey)}:{}),...(sourceAmountMinor!==undefined?{sourceAmountMinor,sourceCurrency:v[6]!}:{}),...(fee<0n?{explicitFeeMinor:-fee,explicitFeeCurrency:'EUR'}:{})}]};
   }catch(e){return {...base,state:'rejected',reasonCode:e instanceof Error&&/^[A-Z_]+$/u.test(e.message)?e.message:'ZEN_ROW_INVALID'};}
  })};
 }
 reconcile(normalized:NormalizationResult):ReconciliationSummary{
  const stateCounts={posted:0,non_posted:0,unresolved:0,rejected:0};for(const row of normalized.rows)stateCounts[row.state]++;
  const issues=new Set<string>(),rows=normalized.rows,first=rows[0];
  if(first&&stateCounts.posted===rows.length){
   let running=BigInt(first.sourceMetadata.openingMinor!),income=0n,outcome=0n,previous='';
   for(const row of rows){const o=row.observations[0]!;running+=o.amountMinor;if(running!==o.resultingBalanceMinor)issues.add('BALANCE_DISCONTINUITY');if(o.occurredAt<previous)issues.add('ZEN_DATE_ORDER_INVALID');previous=o.occurredAt;if(o.amountMinor>0n)income+=o.amountMinor;else outcome-=o.amountMinor;}
   if(running!==BigInt(first.sourceMetadata.closingMinor!)||income!==BigInt(first.sourceMetadata.incomeMinor!)||outcome!==BigInt(first.sourceMetadata.outcomeMinor!))issues.add('ZEN_TOTAL_MISMATCH');
  }
  return {rowCount:rows.length,coveredRowCount:rows.length,silentlySkippedRowCount:0,stateCounts,issues:[...issues]};
 }
}
