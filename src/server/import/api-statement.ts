import {hmacIdentifier,maskIdentifier} from '../../domain/privacy';
import {parseMinorUnits,requireInt64} from '../../domain/money';
import {apiCurrency,type ApiEnvelope} from '../integrations/api';
import type {ImportAdapter} from './adapter';
import type {NormalizationResult,NormalizedObservation,NormalizedSourceRow,OwnershipContext} from './types';
import {parseBankDate,stableDigest} from './workbook';

const integer=(value:unknown)=>{if(typeof value!=='number'||!Number.isSafeInteger(value))throw new Error('STATEMENT_API_NUMBER_INVALID');return requireInt64(BigInt(value));};
const object=(value:unknown):Record<string,unknown>=>{if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('STATEMENT_API_FORMAT_INVALID');return value as Record<string,unknown>;};
const text=(value:unknown,max=4000)=>{if(typeof value!=='string'||value.length>max)throw new Error('STATEMENT_API_FORMAT_INVALID');return value;};
const bankClock=(seconds:unknown)=>{
 if(typeof seconds!=='number'||!Number.isSafeInteger(seconds)||seconds<0)throw new Error('STATEMENT_API_DATE_INVALID');
 const date=new Date(seconds*1000);if(!Number.isFinite(date.getTime()))throw new Error('STATEMENT_API_DATE_INVALID');
 const p=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Kyiv',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(date).map(p=>[p.type,p.value]));
 return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}`;
};
export function parseApiEnvelope(bytes:Buffer):ApiEnvelope{
 let value:unknown;try{value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new Error('STATEMENT_API_FORMAT_INVALID');}
 const input=object(value);
 if(input.moneywaveAcquisition!==1||!['monobank','privatbank'].includes(String(input.provider))||typeof input.capturedAt!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u.test(input.capturedAt)||!Number.isFinite(Date.parse(input.capturedAt))||!Array.isArray(input.responses)||!input.responses.length||input.responses.length>1000)throw new Error('STATEMENT_API_FORMAT_INVALID');
 for(const item of input.responses){const response=object(item);if(!['accounts','balances','transactions'].includes(String(response.operation))||typeof response.body!=='string'||response.body.length>8*1024*1024||response.account!==undefined&&(typeof response.account!=='string'||!/^UA\d{27}$/u.test(response.account)))throw new Error('STATEMENT_API_FORMAT_INVALID');}
 return input as unknown as ApiEnvelope;
}
export function apiStatementAdapter(provider:'monobank'|'privatbank',identifierKey:Buffer):ImportAdapter{
 const parse=(bytes:Buffer)=>{const envelope=parseApiEnvelope(bytes);if(envelope.provider!==provider)throw new Error('STATEMENT_API_PROVIDER_INVALID');return envelope;};
 const identities=(envelope:ApiEnvelope)=>{
  const result=new Map<string,{identifierHash:string;display:string;currencies:string[];identifierKind:'account'}>();
  if(provider==='monobank'){
   const responses=envelope.responses.filter(r=>r.operation==='accounts');if(responses.length!==1)throw new Error('STATEMENT_API_FORMAT_INVALID');
   const info=object(JSON.parse(responses[0]!.body));if(!Array.isArray(info.accounts))throw new Error('STATEMENT_API_FORMAT_INVALID');
   for(const response of envelope.responses.filter(r=>r.operation==='transactions')){
    const found=info.accounts.map(object).filter(a=>a.iban===response.account);if(found.length!==1)throw new Error('STATEMENT_API_ACCOUNT_INVALID');
    const currency=apiCurrency(Number(found[0]!.currencyCode)),iban=text(found[0]!.iban,34);result.set(iban,{identifierHash:hmacIdentifier(iban,identifierKey),display:maskIdentifier(iban),currencies:[currency],identifierKind:'account'});
   }
  }else{
   const known=new Map<string,Set<string>>();
   for(const response of envelope.responses.filter(r=>r.operation==='balances')){const data=object(JSON.parse(response.body));if(!Array.isArray(data.balances))throw new Error('STATEMENT_API_FORMAT_INVALID');for(const b of data.balances.map(object)){const iban=text(b.acc,34),currency=text(b.currency,3);const currencies=known.get(iban)??new Set<string>();currencies.add(currency);known.set(iban,currencies);}}
   for(const response of envelope.responses.filter(r=>r.operation==='transactions')){const iban=response.account!;const currencies=known.get(iban);if(!iban||currencies?.size!==1)throw new Error('STATEMENT_API_ACCOUNT_INVALID');result.set(iban,{identifierHash:hmacIdentifier(iban,identifierKey),display:maskIdentifier(iban),currencies:[...currencies],identifierKind:'account'});}
  }
  if(!result.size)throw new Error('STATEMENT_API_ACCOUNT_INVALID');return result;
 };
 const normalize=(envelope:ApiEnvelope,context:OwnershipContext):NormalizationResult=>{
  const accounts=identities(envelope),rows:NormalizedSourceRow[]=[],references=new Map<string,string>();
  const add=(identity:string,payload:Record<string,unknown>,observation:Omit<NormalizedObservation,'id'|'sourceRecordId'|'accountId'|'ownerScope'>|null,metadata:NormalizedSourceRow['sourceMetadata'],reason?:string)=>{
   const sourceRowNumber=rows.length+1,sourceRecordId=stableDigest([provider,identity,payload]),target=context.ownership.get(accounts.get(identity)!.identifierHash),fingerprint=stableDigest([provider,identity,payload]);
   if(observation?.providerReference){const key=identity+':'+observation.providerReference,previous=references.get(key);if(previous&&previous!==fingerprint)throw new Error('STATEMENT_API_REFERENCE_CONFLICT');if(previous)return;references.set(key,fingerprint);}
   rows.push({sourceRowNumber,sourceRecordId,dedupeFingerprint:fingerprint,state:!target?'unresolved':observation?'posted':'non_posted',...(!target?{reasonCode:'OWNERSHIP_MAPPING_REQUIRED'}:reason?{reasonCode:reason}:{}),observations:target&&observation?[{...observation,id:stableDigest([sourceRecordId,target.accountId]),sourceRecordId,accountId:target.accountId,ownerScope:target.ownerScope}]:[],sourceMetadata:metadata});
  };
  for(const response of envelope.responses.filter(r=>r.operation==='transactions')){
   const iban=response.account!,account=accounts.get(iban)!;let data:unknown;try{data=JSON.parse(response.body);}catch{throw new Error('STATEMENT_API_FORMAT_INVALID');}
   const records=provider==='monobank'?data:object(data).transactions;if(!Array.isArray(records)||records.length>100_000)throw new Error('STATEMENT_API_FORMAT_INVALID');
   for(const record of records){const r=object(record),ownIdentifierHash=account.identifierHash,currency=account.currencies[0]!;
    if(provider==='monobank'){
     const amount=integer(r.amount),source=integer(r.operationAmount),balance=integer(r.balance),occurredAt=bankClock(r.time),reference=text(r.id,180),description=text(r.description),mcc=integer(r.mcc).toString();
     const pending=r.hold;if(typeof pending!=='boolean')throw new Error('STATEMENT_API_FORMAT_INVALID');
     const observation={provider,ownIdentifierHash,currency,direction:amount<0n?'debit' as const:'credit' as const,amountMinor:amount,sourceAmountMinor:source,sourceCurrency:apiCurrency(Number(r.currencyCode)),resultingBalanceMinor:balance,resultingBalanceCurrency:currency,occurredAt,providerReference:reference,description};
     add(iban,r,pending||amount===0n?null:observation,{api:'monobank@1',mcc,originalUnixTime:String(r.time),timestampBasis:'Europe/Kyiv',explicitFeeMinor:integer(r.commissionRate).toString(),explicitFeeCurrency:currency,cashbackMinor:integer(r.cashbackAmount).toString(),cashbackCurrency:currency},pending?'PENDING_TRANSACTION':amount===0n?'ZERO_TRANSACTION':undefined);
    }else{
     const sameAccount=r.AUT_MY_ACC===iban||typeof r.AUT_MY_ACC==='string'&&/^\d{1,19}$/u.test(r.AUT_MY_ACC)&&r.AUT_MY_MFO===iban.slice(4,10)&&r.AUT_MY_ACC.padStart(19,'0')===iban.slice(10);
     if(!sameAccount||r.CCY!==currency||!['C','D'].includes(String(r.TRANTYPE))||!['r','i'].includes(String(r.FL_REAL))||!['r','p','t','n'].includes(String(r.PR_PR)))throw new Error('STATEMENT_API_ACCOUNT_INVALID');
     const amount=parseMinorUnits(text(r.SUM,50),currency);if(amount<0n)throw new Error('STATEMENT_API_NUMBER_INVALID');
     const date=parseBankDate(r.DATE_TIME_DAT_OD_TIM_P);if(!date)throw new Error('STATEMENT_API_DATE_INVALID');
     const posted=r.PR_PR==='r'&&r.FL_REAL==='r',signed=r.TRANTYPE==='D'?-amount:amount;
     add(iban,r,posted&&amount!==0n?{provider,ownIdentifierHash,currency,direction:signed<0n?'debit':'credit',amountMinor:signed,occurredAt:date,providerReference:text(r.REF,160)+':'+text(r.REFN,15),description:text(r.OSND),...(typeof r.AUT_CNTR_ACC==='string'&&r.AUT_CNTR_ACC?{counterpartyIdentifierHash:hmacIdentifier(r.AUT_CNTR_ACC,identifierKey)}:{})}:null,{api:'privat-autoclient@3',bankStatus:String(r.PR_PR),bankReality:String(r.FL_REAL)},posted?'ZERO_TRANSACTION':'NOT_SETTLED');
    }
   }
  }
  if(provider==='monobank'){
   const info=object(JSON.parse(envelope.responses.find(r=>r.operation==='accounts')!.body));
   for(const value of info.accounts as unknown[]){const a=object(value),iban=String(a.iban);if(!accounts.has(iban))continue;const target=context.ownership.get(accounts.get(iban)!.identifierHash);
    const amount=integer(a.balance),currency=accounts.get(iban)!.currencies[0]!,observedAt=bankClock(Math.floor(Date.parse(envelope.capturedAt)/1000));
    add(iban,{balance:a.balance,observedAt},null,{api:'monobank@1',balanceSource:'client-info',originalCaptureAt:envelope.capturedAt},'BALANCE_OBSERVATION');
    if(target)rows.at(-1)!.balances=[{accountId:target.accountId,amountMinor:amount,currency,observedAt}];
   }
  }
  // No transactions is still a successful acquisition, not a fabricated zero-value payment.
  if(!rows.length)for(const [iban] of accounts)add(iban,{empty:true,capturedAt:envelope.capturedAt},null,{api:provider+'@1'},'NO_TRANSACTIONS');
  return {kind:provider==='monobank'?'monobank_personal':'privat_fop_journal',rows};
 };
 return {providerCode:provider,providerDisplayName:provider==='monobank'?'Monobank':'PrivatBank',parserKind:provider==='monobank'?'monobank_personal':'privat_fop_journal',parserVersion:provider==='monobank'?'monobank-api@1':'privat-api@3',ownershipPolicy:'all_discovered',
  probe:bytes=>{try{return {matched:parse(bytes).provider===provider};}catch{return {matched:false};}},
  inspect:bytes=>{const envelope=parse(bytes);return {rowCount:normalize(envelope,{ownership:new Map(),mappingComplete:false}).rows.length,identifiers:[...identities(envelope).values()]};},
  normalize:(bytes,context)=>normalize(parse(bytes),context),
  reconcile:normalization=>({rowCount:normalization.rows.length,coveredRowCount:normalization.rows.length,silentlySkippedRowCount:0,stateCounts:normalization.rows.reduce((r,row)=>{r[row.state]++;return r;},{posted:0,non_posted:0,unresolved:0,rejected:0}),issues:normalization.rows.some(r=>r.sourceMetadata.bankStatus==='t')?['STATEMENT_API_REVERSED_REVIEW']:[]})};
}
