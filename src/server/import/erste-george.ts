import {parse} from 'csv-parse/sync';
import {foreignStatementCategory} from '@/domain/foreign-statement-semantics';
import {parseMinorUnits} from '@/domain/money';
import {hmacIdentifier,maskIdentifier} from '@/domain/privacy';
import {parseBankDate,stableDigest} from './workbook';
import type {NormalizationResult,NormalizedSourceRow,OwnershipContext,ProbeResult,StatementAdapter} from './types';

const required=['Own IBAN','Booking Date','Amount','Currency','Partner Name','Text','Reference'];
const allowed=[...required,'Own account name','Partner IBAN','BIC/SWIFT','Partner Account Number','Bank code'];
interface GeorgeExport {rows:Array<{line:number;values:Record<string,string>}>;identities:string[]}
/** George transaction exports contain no observed balance. */
export class ErsteGeorgeStatementAdapter implements StatementAdapter<GeorgeExport>{
 constructor(private readonly options:{identifierKey:Buffer}){}
 probe(bytes:Buffer):ProbeResult{try{this.parse(bytes);return {matched:true,kind:'erste_personal'};}catch{return {matched:false,reasonCode:'FORMAT_UNSUPPORTED'};}}
 parse(bytes:Buffer):GeorgeExport{
  if(!bytes.length||bytes.length>8*1024*1024)throw new Error('ERSTE_ARTIFACT_SIZE');
  const encoding=bytes[0]===0xff&&bytes[1]===0xfe?'utf-16le':bytes[0]===0xfe&&bytes[1]===0xff?'utf-16be':'utf-8';
  let records:Array<{record:string[];info:{lines:number}}>;
  try{const text=new TextDecoder(encoding,{fatal:true}).decode(bytes);records=parse(text,{delimiter:',',bom:true,info:true,max_record_size:65536,skip_empty_lines:true}) as unknown as typeof records;}catch{throw new Error('ERSTE_CSV_INVALID');}
  if(records.length<2||records.length>100001)throw new Error('ERSTE_CSV_INVALID');
  const headers=records[0]!.record;if(new Set(headers).size!==headers.length||required.some(h=>!headers.includes(h))||headers.some(h=>!allowed.includes(h)))throw new Error('ERSTE_HEADERS_UNSUPPORTED');
  const rows=records.slice(1).map(({record,info})=>({line:info.lines,values:Object.fromEntries(headers.map((h,i)=>[h,record[i]??'']))}));
  const identities=new Set<string>();for(const {values:v} of rows){if(!/^HR\d{19}$/u.test(v['Own IBAN']!)||v.Currency!=='EUR')throw new Error('ERSTE_METADATA_INVALID');identities.add(v['Own IBAN']!);}
  return {rows,identities:[...identities]};
 }
 discoverAccounts(parsed:GeorgeExport){return parsed.identities.map(iban=>({identifierHash:hmacIdentifier(iban,this.options.identifierKey),display:maskIdentifier(iban),currencies:['EUR']}));}
 normalize(parsed:GeorgeExport,context:OwnershipContext):NormalizationResult{
  return {kind:'erste_personal',rows:parsed.rows.map(({line,values:v}):NormalizedSourceRow=>{
   const ownIdentifierHash=hmacIdentifier(v['Own IBAN']!,this.options.identifierKey),fingerprint=stableDigest(['erste-george@2',ownIdentifierHash,...Object.keys(v).sort().map(k=>[k,v[k]])]),sourceRecordId=stableDigest([line,fingerprint]);
   const base={sourceRowNumber:line,sourceRecordId,dedupeFingerprint:fingerprint,observations:[],sourceMetadata:{format:'george-csv',datePrecision:'day',referencePresence:v.Reference!.trim()?'present':'absent'}};
   try{
    if(!/^-?(?:\d+|\d{1,3}(?:,\d{3})+)\.\d{2}$/u.test(v.Amount!))throw new Error('ERSTE_AMOUNT_INVALID');
    const occurredAt=parseBankDate(v['Booking Date']);if(!occurredAt||occurredAt.slice(11)!=='00:00:00')throw new Error('ERSTE_DATE_INVALID');
    const amountMinor=parseMinorUnits(v.Amount!,'EUR'),direction=amountMinor<0n?'debit':'credit',reference=v.Reference!.trim()||undefined;
    const sourceMetadata={...base.sourceMetadata,counterpartyName:v['Partner Name']!.trim(),statementCategory:foreignStatementCategory('erste',{},direction,v.Text!)},target=context.ownership.get(ownIdentifierHash);
    if(!target)return {...base,sourceMetadata,state:'unresolved',reasonCode:'OWNERSHIP_MAPPING_REQUIRED'};
    return {...base,sourceMetadata,state:'posted',direction,observations:[{id:stableDigest([sourceRecordId,target.accountId]),sourceRecordId,provider:'erste',accountId:target.accountId,ownerScope:target.ownerScope,direction,amountMinor,currency:'EUR',occurredAt,ownIdentifierHash,providerReference:reference,description:[v.Text,v['Partner Name']].filter(s=>s?.trim()).join(' · ')}]};
   }catch(error){return {...base,state:'rejected',reasonCode:error instanceof Error&&/^ERSTE_[A-Z_]+$/u.test(error.message)?error.message:'ERSTE_ROW_INVALID'};}
  })};
 }
 reconcile(normalized:NormalizationResult){const stateCounts={posted:0,non_posted:0,unresolved:0,rejected:0};for(const row of normalized.rows)stateCounts[row.state]++;return {rowCount:normalized.rows.length,coveredRowCount:normalized.rows.length,silentlySkippedRowCount:0,stateCounts,issues:[]};}
}
