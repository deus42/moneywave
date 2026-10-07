import Decimal from 'decimal.js';
import {z} from 'zod';
import {estimateCashLineage,type EstimatedCashLineage} from './wave-cash-estimates';
import {reconstructCash,type CashReconstruction} from './wave-cash-reconstruction';
import {hasCashDepositSignal,hasCashWithdrawalSignal,hasFxSignal,hasTransferSignal,hasExternalAccountTransferSignal,hasMerchantFxPaymentSignal,hasMobileTopUpSignal} from '@/domain/transaction-signals';
import type {EncryptedDatabase} from '@/server/db/database';
import {groupWaveRoutes,type WaveGroup} from './wave-groups';
import {suggestWaveRoutes} from './wave-matching';
import {attachWaveFundingCandidates} from './wave-funding';
import {cashHistory,type CashMonthObservation} from './cash-history';
import {cashFacts,cashOutflows} from './cash-ledger';
import type {WorkspaceReport,WorkspaceState} from './model';
import {buildWaveLineage,type WaveLineage} from './wave-lineage';
import {investmentWaveEvidence} from './wave-investments';
import {projectCryptoTransfers,type CryptoTransfers} from './crypto-transfers';
import {expandOwnerWaveEvidence} from './wave-owner-evidence';
import {monoBalanceGaps} from './wave-coverage';
import {projectWaveFxCost,type WaveFxQuote} from './wave-costs';
import {applyWaveBalanceAliases,usableWaveStatementBalances,waveBalanceAccountAt} from './wave-policies';
import {readCreditBalanceProjection,type BalanceExplanation} from '@/server/read-model/credit-balances';
import {FinanceCenters,type CapitalPosition} from '@/server/read-model/finance-centers';
import {projectOwnerFlowRoutes,waveGraphScope,type WaveGraphScope} from './wave-presentation';

export interface WaveAccount {id:string;name:string;provider:string;currency:string;type:string;scope:string;visualInstitution?:{id:string;label:string}}
export interface WaveEntry {
 id:string;accountId:string;amountMinor:string;currency:string;assetDecimals?:number;reportMinor:string|null;direction:'debit'|'credit';date:string|null;kind:string;description:string;
 groupId:string|null;groupStatus:string|null;evidence:string|null;legKind:string|null;
 sources:Array<{parser:string;row:number;id?:string;artifactId?:string;sha256?:string;reference?:string}>;sourceMoney:{minor:string;currency:string}|null;sourceConflict:boolean;
 cashSignal:'withdrawal'|'deposit'|null;transferLike:boolean;inPeriod:boolean;
 explicitFee?:{minor:string;currency:string};
 pending?:boolean;creditKind?:'income'|'refund'|null;
 compensationEntryId?:string;refundDebitId?:string;refundReportRowId?:string;presentation?:string;
 originalAccountId?:string;
 counterpartyProvider?:string;counterpartyName?:string;valuationBasis?:string;
 counterpartyAccountId?:string;fundingBasis?:'observed_crypto_debit';
 intermediary?:string;sourceRoute?:string[];
 declaredDestination?:'cash';
 cashIntent?:'exchange';
 financing?:'statement_credit';financingEvidence?:string;
 fundingOrigin?:string;fundingMissing?:string;
 occurredAt?:string;sourceOrder?:number;origin?:string;provenance?:string;missing?:string;purpose?:string;ownerDate?:string;ownerMoney?:{currency:string;sentMinor:string;receivedMinor:string};
}
export interface WaveFundingCandidate {accountId:string;entryIds:string[];days:number}
export interface WaveRoute {
 intermediaries?:string[];
 fxBenchmark?:{rate:string;source:string;publicationDate:string;onDate:string};
 sourceCandidates?:WaveFundingCandidate[];
 suggested?:boolean;
 id:string;status:'confirmed'|'unlinked'|'hypothesis';entryIds:string[];evidence:string|null;via:'cash'|'third_party'|null;
 reasons:string[];days:number|null;differenceMinor:string|null;comparisonCurrency:string|null;estimated:boolean;
 costs:Array<{method:string;minor:string;currency:string;date?:string}>;fx:{soldMinor:string;soldCurrency:string;receivedMinor:string;receivedCurrency:string}|null;
}
export interface CashExplanation {
 id:string;accountId:string|null;name:string;currency:string;from:string|null;to:string;observations:CashMonthObservation[];
 startMinor:string|null;endMinor:string|null;changeMinor:string|null;recordedMinor:string|null;expensesMinor:string|null;residualMinor:string|null;
 approximate?:boolean;
 entryIds:string[];conflict:boolean;spansMonths:boolean;
 suggestions:Array<{entryIds:string[];amountMinor:string;differenceMinor:string;estimated:boolean}>;candidatesTruncated:boolean;
}
export interface WavesView {
 /** Complete canonical activity for the four foreign-bank tabs, independent of route retention. */
 accountEntryIds?:string[];
 cryptoTransfers?:CryptoTransfers;
 graphScope?:WaveGraphScope;
 balances?:{asOf:string;positions:Array<Pick<CapitalPosition,'id'|'currency'|'nativeMinor'|'observedAt'|'precision'|'source'|'status'|'carriedForward'|'manualEvidence'|'balanceBreakdown'>>};
 mapping?:{status:'needs_evidence'|'ready';unresolvedTransfers:Array<{entryId:string;reason:string}>;materialBankTransfers:Array<{entryId:string;reason:string}>;minorBankTransfers:number;investmentCounterpartGaps:number;otherUnresolvedTransfers:number;uncoveredDebitRoots:string[];knownRouteMissingEvidence:number;excludedDetails:number};
 flow?:WaveLineage;
 creditExplanations?:BalanceExplanation[];
 estimatedFlow?:EstimatedCashLineage & {graphScope?:WaveGraphScope};
 cashReconstruction?:CashReconstruction;
 intermediaryGroups?:Array<{id:string;label:string;providers:string[];names:string[]}>;
 sourceCoverage?:Array<{kind:string;from:string;to:string;records:number;flows:number;status:string}>;
 investmentEvents?:ReturnType<typeof investmentWaveEvidence>['details'];
 range:{from:string;to:string};waves?:WaveGroup[];contextWaves?:WaveGroup[];accounts:WaveAccount[];entries:WaveEntry[];routes:WaveRoute[];cash:CashExplanation[];contextCash?:CashExplanation[];
 counts:{credits:number;confirmed:number;unlinked:number;hypotheses:number;undated:number;omittedCandidates:number};
}
const abs=(n:bigint)=>n<0n?-n:n;
const day=(s:string|null)=>s?.slice(0,10)??null;
const endOfMonth=(s:string)=>new Date(Date.UTC(Number(s.slice(0,4)),Number(s.slice(5,7)),0)).toISOString().slice(0,10);
const nextDay=(s:string)=>new Date(Date.parse(s+'T00:00:00Z')+86400000).toISOString().slice(0,10);
const transferKinds=new Set(['owner_draw','transfer_in','transfer_out','unlinked_transfer_in','unlinked_transfer_out','fx_sell','fx_buy']);
const expenseKinds=new Set(['tax','mandatory_payment','business_expense','explicit_fee','business_income','terminal_personal_expense']);
const blankRoute=(id:string,status:WaveRoute['status'],entryIds:string[]):WaveRoute=>({id,status,entryIds,evidence:null,via:null,reasons:[],days:null,differenceMinor:null,comparisonCurrency:null,estimated:false,costs:[],fx:null});
function cashValue(entry:WaveEntry,currency:string){
 if(entry.sourceConflict)return null;
 if(entry.cashSignal&&entry.sourceMoney?.currency===currency)return {minor:abs(BigInt(entry.sourceMoney.minor)),estimated:false};
 if(entry.currency===currency)return {minor:abs(BigInt(entry.amountMinor)),estimated:false};
 if(currency==='EUR'&&entry.reportMinor!==null)return {minor:abs(BigInt(entry.reportMinor)),estimated:true};
 return null;
}
/** Exact arithmetic and local, labelled suggestions only; no inference is persisted. */
export function explainCash(observations:CashMonthObservation[],entries:WaveEntry[],accounts:WaveAccount[],state:WorkspaceState,range:{from:string;to:string},approximate=false):CashExplanation[]{
 const byIdentity=new Map<string,CashMonthObservation[]>(),accountMap=new Map(accounts.map(a=>[a.id,a]));
 for(const observation of observations){const id=observation.accountId??`series:${observation.seriesId}`,list=byIdentity.get(id)??[];list.push(observation);byIdentity.set(id,list);}
 const result:CashExplanation[]=[];
 for(const [identity,history] of byIdentity){
  history.sort((a,b)=>a.period.localeCompare(b.period));
  for(let i=0;i<history.length;i++){
   const current=history[i]!,previous=history[i-1],to=endOfMonth(current.period),from=previous?nextDay(endOfMonth(previous.period)):null;
   if(to<range.from||current.period>range.to.slice(0,7))continue;
   const interval=(e:WaveEntry)=>Boolean(from&&e.date&&e.date>=from&&e.date<=to);
   const recorded=entries.filter(e=>e.accountId===current.accountId&&e.currency===current.currency&&interval(e));
   const conflict=current.conflicting||Boolean(previous?.conflicting)||(previous!==undefined&&previous.currency!==current.currency);
   const valid=Boolean(previous&&from&&!conflict&&previous.amountMinor!==null&&current.amountMinor!==null&&current.accountId);
   const recordedMinor=valid?recorded.reduce((s,e)=>s+BigInt(e.amountMinor),0n):null;
   const expensesMinor=valid?cashOutflows(state,to).filter(e=>e.accountId===current.accountId&&e.currency===current.currency&&e.date>=from!&&e.date<=to).reduce((s,e)=>s+BigInt(e.amountMinor),0n):null;
   const change=valid?BigInt(current.amountMinor!)-BigInt(previous!.amountMinor!):null;
   const residual=change===null?null:change-recordedMinor!+expensesMinor!;
   const explanation:CashExplanation={id:`cash:${identity}:${current.period}`,accountId:current.accountId,name:current.name,currency:current.currency,from,to,observations:previous?[previous,current]:[current],startMinor:previous?.amountMinor??null,endMinor:current.amountMinor,changeMinor:change?.toString()??null,recordedMinor:recordedMinor?.toString()??null,expensesMinor:expensesMinor?.toString()??null,residualMinor:residual?.toString()??null,approximate,entryIds:recorded.map(e=>e.id),conflict,spansMonths:Boolean(previous&&nextDay(endOfMonth(previous.period)).slice(0,7)!==current.period),suggestions:[],candidatesTruncated:false};
   if(!approximate&&residual!==null&&residual!==0n){
    const pool=entries.filter(e=>interval(e)&&e.transferLike&&accountMap.get(e.accountId)?.type!=='cash'&&!e.groupId&&e.direction===(residual>0n?'debit':'credit')).flatMap(e=>{const v=cashValue(e,current.currency);return v&&v.minor>0n?[{entry:e,...v}]:[];});
    const target=abs(residual);
    pool.sort((a,b)=>{const x=abs(a.minor-target),y=abs(b.minor-target);return x<y?-1:x>y?1:a.entry.id.localeCompare(b.entry.id);});
    explanation.candidatesTruncated=pool.length>24;
    const choices=pool.slice(0,24),combinations:Array<{entryIds:string[];amountMinor:string;differenceMinor:string;estimated:boolean}>=[];
    const add=(items:typeof choices)=>{const total=items.reduce((s,v)=>s+v.minor,0n);combinations.push({entryIds:items.map(v=>v.entry.id),amountMinor:total.toString(),differenceMinor:(target-total).toString(),estimated:items.some(v=>v.estimated)});};
    for(let a=0;a<choices.length;a++){add([choices[a]!]);for(let b=a+1;b<choices.length;b++){add([choices[a]!,choices[b]!]);for(let c=b+1;c<choices.length;c++)add([choices[a]!,choices[b]!,choices[c]!]);}}
    combinations.sort((a,b)=>{const x=abs(BigInt(a.differenceMinor)),y=abs(BigInt(b.differenceMinor));return x<y?-1:x>y?1:a.entryIds.length-b.entryIds.length||a.entryIds.join().localeCompare(b.entryIds.join());});
    explanation.suggestions=combinations.filter(c=>abs(BigInt(c.differenceMinor))*100n<=target*5n).slice(0,3);
    // Unmatched source records may still explain part of a monthly net change; retain the exact remaining difference.
    if(!explanation.suggestions.length)explanation.suggestions=combinations.filter(c=>c.entryIds.length===1&&BigInt(c.amountMinor)<=target).slice(0,3);
   }
   result.push(explanation);
  }
 }
 return result.sort((a,b)=>b.to.localeCompare(a.to)||a.id.localeCompare(b.id));
}

export class WorkspaceWavesReader {
 constructor(private readonly db:EncryptedDatabase){}
 async read(range:{from:string;to:string},report:WorkspaceReport,state:WorkspaceState,today:string,includeUndated=false):Promise<WavesView>{
  const [accounts,raw,sources,observations,costs,fx,undated]=await Promise.all([
   this.db.all<WaveAccount>(`SELECT a.id,a.display_name AS name,p.code AS provider,a.currency,a.account_type AS type,a.owner_scope AS scope FROM accounts a JOIN providers p ON p.id=a.provider_id ORDER BY p.code,a.display_name,a.id`),
   this.db.all<Omit<WaveEntry,'sources'|'sourceMoney'|'sourceConflict'|'cashSignal'|'transferLike'|'inPeriod'>&{sourceCategory:string|null;mcc:string|null}>(`
    WITH accepted AS (SELECT l.ledger_entry_id,l.movement_group_id,l.leg_kind,g.status,g.evidence_kind FROM movement_legs l JOIN movement_groups g ON g.id=l.movement_group_id WHERE g.status IN ('confirmed','reconciled'))
    SELECT e.id,e.account_id AS accountId,CAST(e.amount_minor AS TEXT) AS amountMinor,e.currency,
     CAST(v.converted_amount_minor AS TEXT) AS reportMinor,e.direction,substr(e.occurred_at,1,10) AS date,e.occurred_at AS occurredAt,e.entry_kind AS kind,COALESCE(e.private_description,'') AS description,
     g.movement_group_id AS groupId,g.status AS groupStatus,g.evidence_kind AS evidence,g.leg_kind AS legKind,
     (SELECT COALESCE(json_extract(s.source_metadata_json,'$.sourceCategory'),json_extract(s.source_metadata_json,'$.statementCategory')) FROM transaction_evidence t JOIN source_records s ON s.id=t.source_record_id WHERE t.ledger_entry_id=e.id ORDER BY t.rowid LIMIT 1) AS sourceCategory,
     (SELECT CAST(json_extract(s.source_metadata_json,'$.mcc') AS TEXT) FROM transaction_evidence t JOIN source_records s ON s.id=t.source_record_id WHERE t.ledger_entry_id=e.id ORDER BY t.rowid LIMIT 1) AS mcc
    FROM ledger_entries e LEFT JOIN ledger_entry_valuations v ON v.ledger_entry_id=e.id AND v.target_currency='EUR'
    LEFT JOIN accepted g ON g.ledger_entry_id=e.id WHERE e.occurred_at IS NULL OR substr(e.occurred_at,1,10)<=? ORDER BY e.occurred_at,e.id`,[today]),
   this.db.all<{entryId:string;minor:string|null;currency:string|null;parser:string;row:number;metadata:string;id:string;artifactId:string;sha256:string}>(`SELECT s.id,a.id AS artifactId,a.sha256,t.ledger_entry_id AS entryId,CAST(t.source_amount_minor AS TEXT) AS minor,t.source_currency AS currency,a.parser_kind AS parser,s.source_row_number AS row,s.source_metadata_json AS metadata FROM transaction_evidence t JOIN source_records s ON s.id=t.source_record_id JOIN import_batches b ON b.id=s.batch_id JOIN import_artifacts a ON a.id=b.artifact_id ORDER BY t.ledger_entry_id,t.rowid`),
   cashHistory(this.db,today,cashFacts(state,today)),
   this.db.all<{groupId:string;method:string;minor:string;currency:string;date?:string}>('SELECT movement_group_id AS groupId,method,CAST(amount_minor AS TEXT) AS minor,currency FROM cost_components ORDER BY id'),
   this.db.all<{groupId:string;soldMinor:string;soldCurrency:string;receivedMinor:string;receivedCurrency:string}>('SELECT movement_group_id AS groupId,CAST(sold_amount_minor AS TEXT) AS soldMinor,sold_currency AS soldCurrency,CAST(received_amount_minor AS TEXT) AS receivedMinor,received_currency AS receivedCurrency FROM fx_conversions ORDER BY id'),
   this.db.all<{id:string;accountId:string;amountMinor:string;currency:string;direction:'debit'|'credit';description:string;parser:string;row:number;sourceId:string}>(`SELECT s.id AS sourceId,u.id,u.account_id AS accountId,CAST(u.amount_minor AS TEXT) AS amountMinor,u.currency,u.direction,COALESCE(u.private_description,'') AS description,a.parser_kind AS parser,s.source_row_number AS row FROM unresolved_observations u JOIN source_records s ON s.id=u.source_record_id JOIN import_batches b ON b.id=s.batch_id JOIN import_artifacts a ON a.id=b.artifact_id WHERE u.status='pending' AND s.row_state='unresolved' ORDER BY u.id`),
  ]);
  const accountMap=new Map(accounts.map(a=>[a.id,a])),reportMap=new Map(report.rows.map(r=>[r.id,r]));
  // These existing report categories identify final consumption despite a P2P bank rail.
  const finalPaymentGroups=new Set(['Оренда','Психолог','Здоров’я та краса','Покупки, техніка, одяг, подарунки, дім']);
  const finalPattern=(row:{accountId:string;description:string})=>JSON.stringify([row.accountId,row.description]);
  const finalPatterns=new Map<string,number>();
  for(const row of raw){const r=reportMap.get(row.id);if(row.direction!=='debit'||!r||r.excluded||!finalPaymentGroups.has(r.group)||/^(?:На картку|Переказ на картку|Transfer|Card transfer)$/iu.test(row.description.trim()))continue;const key=finalPattern(row);finalPatterns.set(key,(finalPatterns.get(key)??0)+1);}
  const sourcesById=new Map<string,typeof sources>();for(const source of sources){const list=sourcesById.get(source.entryId)??[];list.push(source);sourcesById.set(source.entryId,list);}
  const entries:WaveEntry[]=raw.map(row=>{
   const {sourceCategory,mcc,...entry}=row,ownSources=sourcesById.get(row.id)??[],money=ownSources.filter(s=>s.minor!==null||s.currency!==null);
   const meta=Object.assign({},...ownSources.map(s=>JSON.parse(s.metadata))) as Record<string,string>;
   if(meta.waveFundingProvenance==='owner_confirmed'&&meta.waveFundingOrigin){entry.fundingOrigin=meta.waveFundingOrigin;entry.fundingMissing=meta.waveFundingMissing;}
   const sourceConflict=money.some(s=>s.minor===null||!s.currency||BigInt(s.minor)===0n)||new Set(money.map(s=>`${s.currency}:${s.minor===null?'':abs(BigInt(s.minor))}`)).size>1;
   const sourceMoney=!sourceConflict&&money.length?{minor:abs(BigInt(money[0]!.minor!)).toString(),currency:money[0]!.currency!}:null;
   const signal={direction:row.direction,mcc,description:`${sourceCategory??''} ${row.description}`};
   const cashSignal=accountMap.get(row.accountId)?.type==='cash'?null:hasCashWithdrawalSignal(signal)?'withdrawal':hasCashDepositSignal(signal)?'deposit':null;
   const correction=state.overrides[row.id],reportRow=reportMap.get(row.id);
   const operation=correction?.operationType;
   const explicitMovement=operation==='cash_fx'||operation==='fx'||operation==='excluded'||Boolean(reportRow?.excluded);
   const establishedFinal=Boolean(reportRow&&!reportRow.excluded&&finalPaymentGroups.has(reportRow.group))||(!reportRow&&(finalPatterns.get(finalPattern(row))??0)>=3);
   const statementTransfer=!establishedFinal&&(sourceCategory==='Перекази'||mcc==='4829'||(meta.statementCategory==='transfer'&&(!reportRow||reportRow.excluded)));
   const merchantEvidence=/^Card payment$/iu.test(meta.providerType??'')||sourceCategory==='Merchant'||['Авто','Супермаркети та продукти','Платежі до бюджету','Цифрові товари','Ресторани, кафе, бари','Готелі','АЗС'].includes(sourceCategory??'')||/^\d{4}$/u.test(mcc??'')&&!/^(?:4829|60\d\d|65\d\d)$/u.test(mcc!);
   const terminalPayment=row.direction==='debit'&&merchantEvidence&&!row.groupId&&!explicitMovement&&!statementTransfer&&!cashSignal&&!hasFxSignal(signal.description)&&meta.wavePurpose!=='cash_fx';
   const correctedExpense=terminalPayment||Boolean(correction&&(correction.operationType==='expense'||correction.excluded===false))||Boolean(reportRow&&!reportRow.excluded&&!explicitMovement&&!statementTransfer);
   const transferLike=meta.wavePresentation==='account_detail'?false:meta.wavePurpose==='cash_fx'?true:!correctedExpense&&(explicitMovement||statementTransfer||(!expenseKinds.has(row.kind)&&!hasMobileTopUpSignal(signal.description)&&!hasMerchantFxPaymentSignal(signal.description)&&(transferKinds.has(row.kind)||hasTransferSignal(signal.description)||hasExternalAccountTransferSignal(signal.description)||(hasFxSignal(signal.description)&&!hasMerchantFxPaymentSignal(signal.description))||cashSignal!==null||row.kind==='unclassified'||(row.kind==='personal_income'&&row.direction==='credit'))));
   const creditKind=row.direction==='credit'&&(meta.wavePurpose==='refund'||/refund/iu.test(meta.providerType??'')||/^(?:Refund from|Скасування\.|ПОВЕРНЕННЯ КОШТІВ)/iu.test(entry.description)||(/Temporary Hold/iu.test(entry.description)&&meta.detailsType==='CARD'))?'refund':row.direction==='credit'&&meta.statementCategory==='interest'?'income':row.direction==='credit'&&!explicitMovement?(correctedExpense?'refund':row.kind==='business_income'?'income':statementTransfer?null:expenseKinds.has(row.kind)?'refund':null):null;
   const fees=[...new Set(ownSources.flatMap(s=>{const m=JSON.parse(s.metadata);return /^\d+$/u.test(String(m.explicitFeeMinor))&&BigInt(m.explicitFeeMinor)>0n&&m.explicitFeeCurrency?[JSON.stringify({minor:m.explicitFeeMinor,currency:m.explicitFeeCurrency})]:[];}))];
   const source=ownSources.find(s=>s.parser!=='privat_fop_journal')??ownSources[0];
   return {...entry,...(operation==='cash_fx'?{cashIntent:'exchange' as const}:{}),...(fees.length===1?{explicitFee:JSON.parse(fees[0]!)}:{}),creditKind,date:day(row.date),reportMinor:row.currency==='EUR'?row.amountMinor:row.reportMinor,sources:ownSources.map(s=>({parser:s.parser,row:s.row,id:s.id,artifactId:s.artifactId,sha256:s.sha256})),sourceMoney,sourceConflict,cashSignal,transferLike:meta.statementCategory==='interest'||/^Card (?:payment|refund)$/iu.test(meta.providerType??'')?false:transferLike,inPeriod:row.date?row.date>=range.from&&row.date<=range.to:includeUndated,sourceOrder:source?(source.parser==='erste_personal'||source.parser==='zen_personal'?source.row:-source.row):0,...(meta.waveOrigin?{origin:meta.waveOrigin}:{}),...(meta.waveCompensationEntryId?{compensationEntryId:meta.waveCompensationEntryId}:{}),...(meta.waveRefundDebitId?{refundDebitId:meta.waveRefundDebitId}:{}),...(meta.waveRefundReportRowId?{refundReportRowId:meta.waveRefundReportRowId}:{}),...(meta.waveCounterpartyProvider?{counterpartyProvider:meta.waveCounterpartyProvider}:{}),...(meta.waveCounterpartyName?{counterpartyName:meta.waveCounterpartyName}:{}),...(meta.wavePresentation?{presentation:meta.wavePresentation}:{}),...(meta.waveProvenance?{provenance:meta.waveProvenance}:{}),...(meta.waveMissing?{missing:meta.waveMissing}:{}),...(meta.wavePurpose?{purpose:meta.wavePurpose}:{}),...(['interest','bank_fee'].includes(meta.statementCategory??'')?{presentation:'account_detail',purpose:'account_adjustment',...(meta.statementCategory==='bank_fee'&&entry.direction==='debit'?{kind:'explicit_fee',explicitFee:{minor:abs(BigInt(entry.amountMinor)).toString(),currency:entry.currency}}:{})}:{}),...(meta.waveManualDate?{ownerDate:meta.waveManualDate,ownerMoney:{currency:meta.waveManualCurrency!,sentMinor:meta.waveManualSentMinor!,receivedMinor:meta.waveManualReceivedMinor!}}:{})};
  });
  for(const e of entries){
   if(e.creditKind==='refund'){e.presentation='account_detail';e.transferLike=false;}
   if(e.direction==='credit'&&/кешбек|cashback/iu.test(e.description)){e.presentation='account_detail';e.purpose='account_adjustment';e.transferLike=false;}
   if(accountMap.get(e.accountId)?.provider==='zen'&&e.direction==='debit'&&/^(?:Monthly Subscription Fee|Fee for transaction|High Risk Transfer Processing Fee)/iu.test(e.description.trim())){e.presentation='account_detail';e.purpose='account_adjustment';e.kind='explicit_fee';e.transferLike=false;e.explicitFee={minor:abs(BigInt(e.amountMinor)).toString(),currency:e.currency};}
  }
  for(const reversal of entries.filter(e=>e.direction==='credit'&&!e.groupId&&/ reversal$/iu.test(e.description)&&e.date)){
   const original=entries.filter(e=>!e.groupId&&e.accountId===reversal.accountId&&e.date===reversal.date&&e.direction==='debit'&&BigInt(e.amountMinor)===-BigInt(reversal.amountMinor)&&e.description===reversal.description.replace(/ reversal$/iu,''));
   if(original.length!==1)continue;
   for(const e of [original[0]!,reversal]){e.presentation='account_detail';e.purpose='account_adjustment';e.transferLike=false;}
   reversal.creditKind='refund';
  }
  const policyRows=await this.db.all<{id:string;payload:string}>(`SELECT entity_id AS id,safe_details_json AS payload FROM audit_events WHERE event_code='WAVE_OWNER_SOURCE_POLICY' AND rowid IN (SELECT MAX(rowid) FROM audit_events WHERE event_code='WAVE_OWNER_SOURCE_POLICY' GROUP BY entity_id)`);
  const policies=new Map(policyRows.map(p=>[p.id,JSON.parse(p.payload) as Record<string,unknown>]));
  const balanceAliases=applyWaveBalanceAliases(entries,accounts,policies.get('accounts')?.balanceAliases);
  const intermediaryGroups=z.array(z.object({id:z.string(),label:z.string(),providers:z.array(z.string()),names:z.array(z.string())})).parse(policies.get('accounts')?.intermediaryGroups??[]);
  const ownerZenRoutes=policies.get('zen')?.routes;
  const salaryLabel=policies.get('accounts')?.salaryLabel;
  if(typeof salaryLabel==='string'&&salaryLabel.trim())for(const e of entries)if(e.kind==='business_income')e.origin=salaryLabel;
  for(const e of entries){
   const meta=Object.assign({},...(sourcesById.get(e.id)??[]).map(s=>JSON.parse(s.metadata))) as Record<string,string>;
   if(meta.waveVia)e.intermediary=meta.waveVia;
   if(!e.groupId&&e.direction==='debit'&&!e.counterpartyProvider&&/\*{2}\d{4}/u.test(e.description)){
    const prior=entries.filter(x=>x.groupId&&x.accountId===e.accountId&&x.direction==='debit'&&x.description===e.description&&x.date&&e.date&&x.date<e.date);
    if(prior.length>=2){
     const providers=prior.map(x=>entries.filter(y=>y.groupId===x.groupId&&y.direction==='credit').map(y=>accountMap.get(y.accountId)?.provider).filter((p):p is string=>!!p));
     if(providers.every(group=>group.length>0)&&new Set(providers.flat()).size===1){e.counterpartyProvider=providers[0]![0]!;e.provenance='confirmed_payee_history';e.missing='Одержувач встановлений за попередніми підтвердженими переказами на ту саму картку; зарахування за цю дату не зіставлено';}
    }
   }
   if(accountMap.get(e.accountId)?.provider==='zen'&&e.direction==='debit'&&!e.groupId&&/Interactive Brokers LLC/iu.test(e.description)){
    e.counterpartyProvider='ibkr';e.purpose='investment_contribution';e.provenance='statement_payee';e.missing='Отримувач IBKR відомий з Zen; брокерського зарахування за цю дату немає у наявній виписці';
   }
   if(accountMap.get(e.accountId)?.provider==='zen'&&e.direction==='credit'&&e.origin&&Array.isArray(ownerZenRoutes)){
    const routes=ownerZenRoutes.filter((r):r is string[]=>Array.isArray(r)&&r.every(x=>typeof x==='string')&&r[0]===e.origin!.toLowerCase()&&r.at(-1)==='zen');
    if(routes.length===1){e.sourceRoute=routes[0];e.counterpartyProvider='binance';}
   }
  }
  const investment=investmentWaveEvidence(report,range,today,policies.get('near'));accounts.push(...investment.accounts);entries.push(...investment.entries);
  projectOwnerFlowRoutes(entries,accounts,policies.get('dispositions'));
  projectCryptoTransfers(entries,accounts,report.cryptoTransfers,report.nearLedger,range,today);
  for(const provider of new Set(entries.flatMap(e=>e.counterpartyProvider?[e.counterpartyProvider]:[]))){
   if(accounts.some(a=>a.provider===provider))continue;
   const label=provider==='olya'?entries.find(e=>e.counterpartyProvider===provider&&e.intermediary?.trim())?.intermediary?.trim():undefined;
   accounts.push({id:`boundary:${provider}`,provider,name:label??(provider==='binance'?'Binance':'Посередник'),currency:'MULTI',type:'declared_custody',scope:'OWNER_CONFIRMED_ROUTE'});
  }
  const ownerRates=await this.db.all<WaveFxQuote>(`SELECT DISTINCT requested_date AS date,source_currency AS currency,rate_text AS rate,source,publication_date AS publicationDate FROM ledger_entry_valuations WHERE target_currency='EUR' AND source_currency<>'EUR' ORDER BY requested_date`);
  for(const r of report.brokerage?.fx.rates??[])ownerRates.push({date:r.date,currency:'USD',rate:new Decimal(1).div(r.usdPerEur).toSignificantDigits(24).toString(),source:'ECB',publicationDate:r.date});
  costs.push(...expandOwnerWaveEvidence(entries,accounts,state,ownerRates,range));
  for(const a of accounts){const g=intermediaryGroups.find(g=>g.providers.includes(a.provider));if(g)a.visualInstitution={id:g.id,label:g.label};accountMap.set(a.id,a);}
  for(const a of investment.accounts)accountMap.set(a.id,a);
  const balanceProjection=await readCreditBalanceProjection(this.db);
  const openingEvidence=usableWaveStatementBalances(balanceProjection.snapshots).map(b=>({...b,accountId:waveBalanceAccountAt(b.accountId,b.date,balanceAliases)}));
  const creditProviders=policies.get('accounts')?.creditProviders;
  const mayUseCredit=(accountId:string)=>Array.isArray(creditProviders)&&creditProviders.includes(accountMap.get(accountId)?.provider)&&accountMap.get(accountId)?.scope==='PERSONAL';
  for(const e of entries){const proof=balanceProjection.byEntry.get(e.id);if(mayUseCredit(e.accountId)&&proof&&BigInt(proof.netMinor)<0n){e.financing='statement_credit';e.financingEvidence=proof.provenance;}}
  const openings=[];
  for(const account of accounts){if(balanceProjection.blockedOpeningAccounts.has(account.id))continue;const history=entries.filter(e=>e.accountId===account.id&&e.date).sort((a,b)=>(a.occurredAt??a.date!).localeCompare(b.occurredAt??b.date!)||(a.sourceOrder??0)-(b.sourceOrder??0)||a.id.localeCompare(b.id));const proof=openingEvidence.find(b=>b.accountId===account.id&&history.some(e=>e.id===b.entryId));if(!proof||!history.length)continue;const index=history.findIndex(e=>e.id===proof.entryId),net=history.slice(0,index+1).reduce((n,e)=>n+BigInt(e.amountMinor),0n),minor=BigInt(proof.minor)-net;if(minor>0n||(minor<0n&&mayUseCredit(account.id)))openings.push({accountId:account.id,date:history[0]!.date!,minor:minor.toString(),source:minor<0n?'statement_credit_balance':'statement_balance_bridge'});}
  if(includeUndated)for(const row of undated)entries.push({id:`pending:${row.id}`,accountId:row.accountId,amountMinor:row.amountMinor,currency:row.currency,direction:row.direction,description:row.description,reportMinor:null,date:null,kind:'unclassified',groupId:null,groupStatus:null,evidence:null,legKind:null,sources:[{parser:row.parser,row:row.row}],sourceMoney:null,sourceConflict:false,cashSignal:null,transferLike:false,inPeriod:true,pending:true});
  const entryMap=new Map(entries.map(e=>[e.id,e])),groups=new Map<string,WaveEntry[]>();
  for(const entry of entries)if(entry.groupId){const list=groups.get(entry.groupId)??[];list.push(entry);groups.set(entry.groupId,list);}
  const routes:WaveRoute[]=[];
  for(const [id,legs] of groups){
   const route=blankRoute(`group:${id}`,'confirmed',legs.map(e=>e.id));route.evidence=legs[0]!.evidence;route.via=legs.some(e=>accountMap.get(e.accountId)?.type==='cash')?'cash':null;
   route.intermediaries=[...new Set(legs.flatMap(e=>e.intermediary?[e.intermediary]:[]))];if(route.intermediaries.length&&!route.via)route.via='third_party';
   route.costs=costs.filter(c=>c.groupId===id).map(({method,minor,currency,date})=>({method,minor,currency,...(date?{date}:{})}));route.estimated=route.evidence==='owner_cash_fx_estimate';
   const conversion=fx.find(f=>f.groupId===id);if(conversion){const {soldMinor,soldCurrency,receivedMinor,receivedCurrency}=conversion;route.fx={soldMinor,soldCurrency,receivedMinor,receivedCurrency};}
   if(!route.costs.some(c=>c.method==='explicit_statement_fee'))route.costs.push(...legs.flatMap(e=>e.explicitFee?[{method:'explicit_statement_fee',...e.explicitFee,...(e.date?{date:e.date}:{})}]:[]));
   projectWaveFxCost(route,legs,ownerRates);
   routes.push(route);
  }
  for(const entry of entries)if(!entry.groupId&&(entry.direction==='credit'||entry.transferLike||entry.pending)){const route=blankRoute(`entry:${entry.id}`,'unlinked',[entry.id]);if(entry.explicitFee)route.costs.push({method:'explicit_statement_fee',...entry.explicitFee,...(entry.date?{date:entry.date}:{})});routes.push(route);}
  const suggestions=suggestWaveRoutes(entries,accounts,true);
  routes.push(...suggestions.routes);
  attachWaveFundingCandidates(routes,entries,accounts);
  const omittedCandidates=suggestions.omittedCandidates;
  const cashConsumption:WaveEntry[]=cashOutflows(state,today).map(e=>({id:`cash-expense:${e.id.replace(/^cash:/u,'')}`,accountId:e.accountId,amountMinor:(-BigInt(e.amountMinor)).toString(),currency:e.currency,reportMinor:e.currency==='EUR'?(-BigInt(e.amountMinor)).toString():null,direction:'debit',date:e.date,kind:'terminal_personal_expense',description:'Внесені витрати готівки',groupId:null,groupStatus:null,evidence:null,legKind:null,sources:[],sourceMoney:null,sourceConflict:false,cashSignal:null,transferLike:false,inPeriod:e.date>=range.from&&e.date<=range.to}));
  const flow=buildWaveLineage([...entries,...cashConsumption],accounts,routes,range,openings);flow.coverage.undated=new Set(undated.map(e=>e.sourceId)).size;flow.coverage.balanceGaps=monoBalanceGaps(entries,accounts,openingEvidence).filter(g=>g.to>=range.from&&g.to<=range.to);
  const allCash=explainCash(observations,entries,accounts,state,{from:'0001-01-01',to:today},policies.get('cash')?.workbookPrecision==='approximate');
  const cash=allCash.filter(c=>c.to>=range.from&&c.to.slice(0,7)<=range.to.slice(0,7)),contextCash=allCash.filter(c=>!cash.includes(c));
  const allWaves=groupWaveRoutes(routes,entries),waves=allWaves.filter(w=>w.entryIds.some(id=>entryMap.get(id)?.inPeriod));
  const contextWaves=allWaves.filter(w=>!waves.includes(w));
  const waveRouteIds=new Set(waves.flatMap(w=>w.routeIds));
  const visibleRoutes=routes.filter(r=>waveRouteIds.has(r.id)||r.entryIds.some(id=>entryMap.get(id)?.inPeriod));
  const retained=new Set([...routes.flatMap(r=>r.entryIds),...allCash.flatMap(c=>[...c.entryIds,...c.suggestions.flatMap(s=>s.entryIds)])]);
  for(const r of flow.roots.filter(r=>r.id.startsWith('gap:'))){
   r.entryIds.forEach(id=>retained.add(id));
   const a=accountMap.get(r.accountId);if(a?.scope==='SOLE_PROPRIETOR'){const journal=entries.filter(e=>e.accountId===a.id&&e.date&&e.sources.some(s=>s.parser==='privat_fop_journal')).map(e=>e.date!).sort();if(journal.length&&r.date&&(r.date<journal[0]!||r.date>journal.at(-1)!)){r.label='Приват ФОП · поза покриттям виписки';r.provenance='statement_coverage_gap';r.missing=`Операція відома; журнал ФОП покриває ${journal[0]} — ${journal.at(-1)}, а це списання поза його межами`;}}
   const origin=entries.find(e=>r.entryIds.includes(e.id)&&e.direction==='debit'&&e.fundingOrigin);
   if(origin){r.label=origin.fundingOrigin!+' · поза покриттям виписки';r.provenance='owner_confirmed_missing_statement';r.missing=origin.fundingMissing??r.missing;}
  }
  for(const r of flow.repayments??[])retained.add(r.entryId);
  const estimatedFlow=estimateCashLineage([...entries,...cashConsumption],accounts,routes,flow,range,openings,ownerRates,policies.get('cash'));
  const cashReconstruction=reconstructCash(entries,accounts,estimatedFlow,allCash,policies.get('cash'));
  if(estimatedFlow)for(const r of estimatedFlow.flow.roots){const known=flow.roots.find(x=>x.id===r.id);if(known&&['statement_coverage_gap','owner_confirmed_missing_statement'].includes(known.provenance))Object.assign(r,{label:known.label,provenance:known.provenance,missing:known.missing});}
  const bankProviders=new Set(['wise','revolut','erste','zen']);
  const accountEntryIds=raw.filter(e=>bankProviders.has(accountMap.get(e.accountId)?.provider??'')).map(e=>e.id);
  const accountEntries=new Set(accountEntryIds);
  const kept=[...entries,...cashConsumption].filter(e=>retained.has(e.id)||e.presentation==='account_detail'||accountEntries.has(e.id)||e.fundingOrigin);
  const visibleRange=includeUndated?{from:[...entries.flatMap(e=>e.date?[e.date]:[]),...observations.map(o=>o.period+'-01')].sort()[0]??today,to:range.to}:range;
  routes.sort((a,b)=>{const latest=(r:WaveRoute)=>r.entryIds.map(id=>entryMap.get(id)?.date??'').sort().at(-1)??'';return latest(b).localeCompare(latest(a))||a.id.localeCompare(b.id);});
  const bankCoverage=[...new Set(raw.map(e=>accountMap.get(e.accountId)?.provider).filter((p):p is string=>!!p&&p!=='cash'))].map(provider=>{const es=raw.filter(e=>accountMap.get(e.accountId)?.provider===provider),dates=es.flatMap(e=>e.date?[e.date]:[]).sort();return {kind:provider,from:dates[0]??'',to:dates.at(-1)??'',records:es.length,flows:entries.filter(e=>accountMap.get(e.accountId)?.provider===provider&&(e.direction==='credit'||e.transferLike)).length,status:'available_statements'};});
  const unresolvedTransfers=entries.filter(e=>!e.groupId&&!e.origin&&!e.counterpartyProvider&&e.presentation!=='account_detail'&&e.kind!=='business_income'&&e.creditKind!=='income'&&(e.transferLike||e.pending)).map(e=>({entryId:e.id,reason:e.missing??(e.direction==='credit'?'source_not_mapped':'recipient_not_mapped')}));
  const unresolvedIds=new Set(unresolvedTransfers.map(e=>e.entryId));
  const investmentProviders=new Set(['ibkr','near','binance','ethereum']);
  const bankUnresolved=unresolvedTransfers.filter(u=>{const account=accountMap.get(entryMap.get(u.entryId)?.accountId??'');return account&&account.type!=='cash'&&!investmentProviders.has(account.provider);});
  const materialBankTransfers=bankUnresolved.filter(u=>{const minor=entryMap.get(u.entryId)?.reportMinor;return minor===null||minor===undefined||abs(BigInt(minor))>=10000n;});
  const investmentCounterpartGaps=unresolvedTransfers.filter(u=>investmentProviders.has(accountMap.get(entryMap.get(u.entryId)?.accountId??'')?.provider??'')).length;
  const otherUnresolvedTransfers=unresolvedTransfers.length-bankUnresolved.length-investmentCounterpartGaps;
  const uncoveredDebitRoots=flow.roots.filter(r=>r.kind==='unknown'&&r.id.startsWith('gap:')).map(r=>r.id);
  const capital=await new FinanceCenters(this.db,()=>new Date(today+'T12:00:00Z')).capital([range.to,today].sort()[0],'EUR',undefined,cashFacts(state,today),balanceProjection);
  const balances={asOf:capital.asOf,positions:capital.positions.map(({id,currency,nativeMinor,observedAt,precision,source,status,carriedForward,manualEvidence,balanceBreakdown})=>({id,currency,nativeMinor,observedAt,precision,source,status,carriedForward,manualEvidence,...(balanceBreakdown?{balanceBreakdown}:{})}))};
  return {flow,accountEntryIds,...(cashReconstruction?{cashReconstruction}:{}),...(report.cryptoTransfers?{cryptoTransfers:report.cryptoTransfers}:{}),...(estimatedFlow?{estimatedFlow:{...estimatedFlow,graphScope:waveGraphScope(estimatedFlow.flow,[...entries,...estimatedFlow.entries],policies.get('dispositions'))}}:{}),intermediaryGroups,creditExplanations:balanceProjection.explanations,graphScope:waveGraphScope(flow,entries,policies.get('dispositions')),balances,investmentEvents:investment.details,mapping:{status:materialBankTransfers.length||otherUnresolvedTransfers||uncoveredDebitRoots.length?'needs_evidence':'ready',unresolvedTransfers,materialBankTransfers,minorBankTransfers:bankUnresolved.length-materialBankTransfers.length,investmentCounterpartGaps,otherUnresolvedTransfers,uncoveredDebitRoots,knownRouteMissingEvidence:entries.filter(e=>(e.origin||e.counterpartyProvider||e.purpose==='loan_principal')&&e.missing).length,excludedDetails:entries.filter(e=>e.presentation==='account_detail').length},sourceCoverage:[...bankCoverage,...investment.coverage],range:visibleRange,waves,contextWaves,accounts,entries:kept,routes,cash,contextCash,counts:{credits:entries.filter(e=>e.inPeriod&&e.direction==='credit'&&!e.pending).length,confirmed:visibleRoutes.filter(r=>r.status==='confirmed').length,unlinked:visibleRoutes.filter(r=>r.status==='unlinked'&&r.entryIds.some(id=>unresolvedIds.has(id))).length,hypotheses:visibleRoutes.filter(r=>r.status==='hypothesis').length,undated:undated.length+entries.filter(e=>!e.date&&!e.pending).length,omittedCandidates}};
 }
}
