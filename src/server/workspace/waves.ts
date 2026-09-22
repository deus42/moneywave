import {hasCashDepositSignal,hasCashWithdrawalSignal,hasFxSignal,hasTransferSignal} from '@/domain/transaction-signals';
import type {EncryptedDatabase} from '@/server/db/database';
import {cashHistory,type CashMonthObservation} from './cash-history';
import type {WorkspaceReport,WorkspaceState} from './model';

export interface WaveAccount {id:string;name:string;provider:string;currency:string;type:string;scope:string}
export interface WaveEntry {
 id:string;accountId:string;amountMinor:string;currency:string;reportMinor:string|null;direction:'debit'|'credit';date:string|null;kind:string;description:string;
 groupId:string|null;groupStatus:string|null;evidence:string|null;legKind:string|null;
 sources:Array<{parser:string;row:number}>;sourceMoney:{minor:string;currency:string}|null;sourceConflict:boolean;
 cashSignal:'withdrawal'|'deposit'|null;transferLike:boolean;inPeriod:boolean;
 pending?:boolean;
}
export interface WaveRoute {
 id:string;status:'confirmed'|'unlinked'|'hypothesis';entryIds:string[];evidence:string|null;via:'cash'|'third_party'|null;
 reasons:string[];days:number|null;differenceMinor:string|null;comparisonCurrency:string|null;estimated:boolean;
 costs:Array<{method:string;minor:string;currency:string}>;fx:{soldMinor:string;soldCurrency:string;receivedMinor:string;receivedCurrency:string}|null;
}
export interface CashExplanation {
 id:string;accountId:string|null;name:string;currency:string;from:string|null;to:string;observations:CashMonthObservation[];
 startMinor:string|null;endMinor:string|null;changeMinor:string|null;recordedMinor:string|null;expensesMinor:string|null;residualMinor:string|null;
 entryIds:string[];conflict:boolean;spansMonths:boolean;
 suggestions:Array<{entryIds:string[];amountMinor:string;differenceMinor:string;estimated:boolean}>;candidatesTruncated:boolean;
}
export interface WavesView {
 range:{from:string;to:string};accounts:WaveAccount[];entries:WaveEntry[];routes:WaveRoute[];cash:CashExplanation[];
 counts:{credits:number;confirmed:number;unlinked:number;hypotheses:number;undated:number;omittedCandidates:number};
}
const abs=(n:bigint)=>n<0n?-n:n;
const day=(s:string|null)=>s?.slice(0,10)??null;
const endOfMonth=(s:string)=>new Date(Date.UTC(Number(s.slice(0,4)),Number(s.slice(5,7)),0)).toISOString().slice(0,10);
const nextDay=(s:string)=>new Date(Date.parse(s+'T00:00:00Z')+86400000).toISOString().slice(0,10);
const transferKinds=new Set(['owner_draw','transfer_in','transfer_out','fx_sell','fx_buy']);
const expenseKinds=new Set(['tax','mandatory_payment','business_expense','explicit_fee','business_income','terminal_personal_expense']);
const blankRoute=(id:string,status:WaveRoute['status'],entryIds:string[]):WaveRoute=>({id,status,entryIds,evidence:null,via:null,reasons:[],days:null,differenceMinor:null,comparisonCurrency:null,estimated:false,costs:[],fx:null});
function words(text:string){
 const stop=new Set('переказ переказу переказом коштів рахунок рахунку картку картки поповнення власних money transfer received sent payment card account from revolut privatbank monobank erste wise готівки зняття зарахування'.split(' '));
 return new Set((text.normalize('NFKC').toLocaleLowerCase().match(/\p{L}{4,}/gu)??[]).filter(w=>!stop.has(w)));
}
function cashValue(entry:WaveEntry,currency:string){
 if(entry.sourceConflict)return null;
 if(entry.cashSignal&&entry.sourceMoney?.currency===currency)return {minor:abs(BigInt(entry.sourceMoney.minor)),estimated:false};
 if(entry.currency===currency)return {minor:abs(BigInt(entry.amountMinor)),estimated:false};
 if(currency==='EUR'&&entry.reportMinor!==null)return {minor:abs(BigInt(entry.reportMinor)),estimated:true};
 return null;
}
/** Exact arithmetic and local, labelled suggestions only; no inference is persisted. */
export function explainCash(observations:CashMonthObservation[],entries:WaveEntry[],accounts:WaveAccount[],state:WorkspaceState,range:{from:string;to:string}):CashExplanation[]{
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
   const expensesMinor=valid?state.cashExpenses.filter(e=>e.accountId===current.accountId&&e.currency===current.currency&&e.date>=from!&&e.date<=to).reduce((s,e)=>s+BigInt(e.amountMinor),0n):null;
   const change=valid?BigInt(current.amountMinor!)-BigInt(previous!.amountMinor!):null;
   const residual=change===null?null:change-recordedMinor!+expensesMinor!;
   const explanation:CashExplanation={id:`cash:${identity}:${current.period}`,accountId:current.accountId,name:current.name,currency:current.currency,from,to,observations:previous?[previous,current]:[current],startMinor:previous?.amountMinor??null,endMinor:current.amountMinor,changeMinor:change?.toString()??null,recordedMinor:recordedMinor?.toString()??null,expensesMinor:expensesMinor?.toString()??null,residualMinor:residual?.toString()??null,entryIds:recorded.map(e=>e.id),conflict,spansMonths:Boolean(previous&&nextDay(endOfMonth(previous.period)).slice(0,7)!==current.period),suggestions:[],candidatesTruncated:false};
   if(residual!==null&&residual!==0n){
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
     CAST(v.converted_amount_minor AS TEXT) AS reportMinor,e.direction,substr(e.occurred_at,1,10) AS date,e.entry_kind AS kind,COALESCE(e.private_description,'') AS description,
     g.movement_group_id AS groupId,g.status AS groupStatus,g.evidence_kind AS evidence,g.leg_kind AS legKind,
     (SELECT COALESCE(json_extract(s.source_metadata_json,'$.sourceCategory'),json_extract(s.source_metadata_json,'$.statementCategory')) FROM transaction_evidence t JOIN source_records s ON s.id=t.source_record_id WHERE t.ledger_entry_id=e.id ORDER BY t.rowid LIMIT 1) AS sourceCategory,
     (SELECT CAST(json_extract(s.source_metadata_json,'$.mcc') AS TEXT) FROM transaction_evidence t JOIN source_records s ON s.id=t.source_record_id WHERE t.ledger_entry_id=e.id ORDER BY t.rowid LIMIT 1) AS mcc
    FROM ledger_entries e LEFT JOIN ledger_entry_valuations v ON v.ledger_entry_id=e.id AND v.target_currency='EUR'
    LEFT JOIN accepted g ON g.ledger_entry_id=e.id WHERE e.occurred_at IS NULL OR substr(e.occurred_at,1,10)<=? ORDER BY e.occurred_at,e.id`,[today]),
   this.db.all<{entryId:string;minor:string|null;currency:string|null;parser:string;row:number}>(`SELECT t.ledger_entry_id AS entryId,CAST(t.source_amount_minor AS TEXT) AS minor,t.source_currency AS currency,a.parser_kind AS parser,s.source_row_number AS row FROM transaction_evidence t JOIN source_records s ON s.id=t.source_record_id JOIN import_batches b ON b.id=s.batch_id JOIN import_artifacts a ON a.id=b.artifact_id ORDER BY t.ledger_entry_id,t.rowid`),
   cashHistory(this.db,today),
   this.db.all<{groupId:string;method:string;minor:string;currency:string}>('SELECT movement_group_id AS groupId,method,CAST(amount_minor AS TEXT) AS minor,currency FROM cost_components ORDER BY id'),
   this.db.all<{groupId:string;soldMinor:string;soldCurrency:string;receivedMinor:string;receivedCurrency:string}>('SELECT movement_group_id AS groupId,CAST(sold_amount_minor AS TEXT) AS soldMinor,sold_currency AS soldCurrency,CAST(received_amount_minor AS TEXT) AS receivedMinor,received_currency AS receivedCurrency FROM fx_conversions ORDER BY id'),
   this.db.all<{id:string;accountId:string;amountMinor:string;currency:string;direction:'debit'|'credit';description:string;parser:string;row:number}>(`SELECT u.id,u.account_id AS accountId,CAST(u.amount_minor AS TEXT) AS amountMinor,u.currency,u.direction,COALESCE(u.private_description,'') AS description,a.parser_kind AS parser,s.source_row_number AS row FROM unresolved_observations u JOIN source_records s ON s.id=u.source_record_id JOIN import_batches b ON b.id=s.batch_id JOIN import_artifacts a ON a.id=b.artifact_id WHERE u.status='pending' AND s.row_state='unresolved' ORDER BY u.id`),
  ]);
  const accountMap=new Map(accounts.map(a=>[a.id,a])),reportMap=new Map(report.rows.map(r=>[r.id,r]));
  const sourcesById=new Map<string,typeof sources>();for(const source of sources){const list=sourcesById.get(source.entryId)??[];list.push(source);sourcesById.set(source.entryId,list);}
  const entries:WaveEntry[]=raw.map(row=>{
   const {sourceCategory,mcc,...entry}=row,ownSources=sourcesById.get(row.id)??[],money=ownSources.filter(s=>s.minor!==null||s.currency!==null);
   const sourceConflict=money.some(s=>s.minor===null||!s.currency||BigInt(s.minor)===0n)||new Set(money.map(s=>`${s.currency}:${s.minor===null?'':abs(BigInt(s.minor))}`)).size>1;
   const sourceMoney=!sourceConflict&&money.length?{minor:abs(BigInt(money[0]!.minor!)).toString(),currency:money[0]!.currency!}:null;
   const signal={direction:row.direction,mcc,description:`${sourceCategory??''} ${row.description}`};
   const cashSignal=accountMap.get(row.accountId)?.type==='cash'?null:hasCashWithdrawalSignal(signal)?'withdrawal':hasCashDepositSignal(signal)?'deposit':null;
   const correction=state.overrides[row.id],reportRow=reportMap.get(row.id);
   const operation=correction?.operationType;
   const explicitMovement=operation==='cash_fx'||operation==='fx'||operation==='excluded'||Boolean(reportRow?.excluded);
   const correctedExpense=Boolean(correction&&(correction.operationType==='expense'||correction.excluded===false))||Boolean(reportRow&&!reportRow.excluded&&!explicitMovement);
   const transferLike=!correctedExpense&&(explicitMovement||(!expenseKinds.has(row.kind)&&(transferKinds.has(row.kind)||hasTransferSignal(signal.description)||hasFxSignal(signal.description)||cashSignal!==null||row.kind==='unclassified')));
   return {...entry,date:day(row.date),reportMinor:row.currency==='EUR'?row.amountMinor:row.reportMinor,sources:ownSources.map(s=>({parser:s.parser,row:s.row})),sourceMoney,sourceConflict,cashSignal,transferLike,inPeriod:row.date?row.date>=range.from&&row.date<=range.to:includeUndated};
  });
  if(includeUndated)for(const row of undated)entries.push({id:`pending:${row.id}`,accountId:row.accountId,amountMinor:row.amountMinor,currency:row.currency,direction:row.direction,description:row.description,reportMinor:null,date:null,kind:'unclassified',groupId:null,groupStatus:null,evidence:null,legKind:null,sources:[{parser:row.parser,row:row.row}],sourceMoney:null,sourceConflict:false,cashSignal:null,transferLike:false,inPeriod:true,pending:true});
  const entryMap=new Map(entries.map(e=>[e.id,e])),groups=new Map<string,WaveEntry[]>();
  for(const entry of entries)if(entry.groupId){const list=groups.get(entry.groupId)??[];list.push(entry);groups.set(entry.groupId,list);}
  const routes:WaveRoute[]=[];
  for(const [id,legs] of groups)if(legs.some(e=>e.inPeriod)){
   const route=blankRoute(`group:${id}`,'confirmed',legs.map(e=>e.id));route.evidence=legs[0]!.evidence;route.via=legs.some(e=>accountMap.get(e.accountId)?.type==='cash')?'cash':null;
   route.costs=costs.filter(c=>c.groupId===id).map(({method,minor,currency})=>({method,minor,currency}));
   const conversion=fx.find(f=>f.groupId===id);if(conversion){const {soldMinor,soldCurrency,receivedMinor,receivedCurrency}=conversion;route.fx={soldMinor,soldCurrency,receivedMinor,receivedCurrency};}
   routes.push(route);
  }
  for(const entry of entries)if(entry.inPeriod&&!entry.groupId&&(entry.direction==='credit'||entry.transferLike||entry.pending))routes.push(blankRoute(`entry:${entry.id}`,'unlinked',[entry.id]));
  const confirmedCashGroup=new Set(entries.filter(e=>e.groupId&&accountMap.get(e.accountId)?.type==='cash').map(e=>e.groupId));
  const outgoing=entries.filter(e=>e.date&&e.transferLike&&e.direction==='debit'&&accountMap.get(e.accountId)?.type!=='cash'&&(!e.groupId||(confirmedCashGroup.has(e.groupId)&&e.cashSignal==='withdrawal'))&&!e.sourceConflict);
  const incoming=entries.filter(e=>e.date&&e.transferLike&&e.direction==='credit'&&accountMap.get(e.accountId)?.type!=='cash'&&!e.groupId&&!e.sourceConflict);
  let omittedCandidates=0;
  for(const credit of incoming){
   const alternatives:WaveRoute[]=[];
   for(const debit of outgoing){
    if(debit.accountId===credit.accountId||(!debit.inPeriod&&!credit.inPeriod))continue;
    const days=Math.round((Date.parse(credit.date!)-Date.parse(debit.date!))/86400000);if(days< -1||days>14)continue;
    if(debit.groupId&&credit.cashSignal!=='deposit')continue;
    const left=debit.cashSignal&&debit.sourceMoney?{currency:debit.sourceMoney.currency,minor:debit.sourceMoney.minor}:{currency:debit.currency,minor:debit.amountMinor};
    const right=credit.cashSignal&&credit.sourceMoney?{currency:credit.sourceMoney.currency,minor:credit.sourceMoney.minor}:{currency:credit.currency,minor:credit.amountMinor};
    const native=left.currency===right.currency;
    const sent=native?abs(BigInt(left.minor)):debit.reportMinor===null?null:abs(BigInt(debit.reportMinor));
    const received=native?abs(BigInt(right.minor)):credit.reportMinor===null?null:abs(BigInt(credit.reportMinor));
    if(sent===null||received===null||sent===0n||received===0n)continue;
    const difference=sent-received;if(abs(difference)*100n>sent*(native?2n:5n))continue;
    const shared=[...words(debit.description)].filter(w=>words(credit.description).has(w)).length;
    const route=blankRoute(`candidate:${debit.id}:${credit.id}`,'hypothesis',[debit.id,credit.id]);
    route.via=debit.cashSignal==='withdrawal'||credit.cashSignal==='deposit'?'cash':shared>=2?'third_party':null;
    route.reasons=[native?(difference===0n?'same_native_amount':'near_native_amount'):'near_eur_value','near_dates',...(shared>=2?['shared_description']:[]),...(debit.groupId?['recorded_cash_withdrawal']:[])];
    route.days=days;route.differenceMinor=difference.toString();route.comparisonCurrency=native?left.currency:'EUR';route.estimated=!native;alternatives.push(route);
   }
   alternatives.sort((a,b)=>Number(a.estimated)-Number(b.estimated)||(a.differenceMinor==='0'?0:1)-(b.differenceMinor==='0'?0:1)||Number(b.reasons.includes('shared_description'))-Number(a.reasons.includes('shared_description'))||Math.abs(a.days!)-Math.abs(b.days!)||a.id.localeCompare(b.id));
   routes.push(...alternatives.slice(0,5));omittedCandidates+=Math.max(0,alternatives.length-5);
  }
  const cash=explainCash(observations,entries,accounts,state,range);
  const retained=new Set([...routes.flatMap(r=>r.entryIds),...cash.flatMap(c=>[...c.entryIds,...c.suggestions.flatMap(s=>s.entryIds)])]);
  const kept=entries.filter(e=>retained.has(e.id));
  const visibleRange=includeUndated?{from:[...entries.flatMap(e=>e.date?[e.date]:[]),...observations.map(o=>o.period+'-01')].sort()[0]??today,to:range.to}:range;
  routes.sort((a,b)=>{const latest=(r:WaveRoute)=>r.entryIds.map(id=>entryMap.get(id)?.date??'').sort().at(-1)??'';return latest(b).localeCompare(latest(a))||a.id.localeCompare(b.id);});
  return {range:visibleRange,accounts,entries:kept,routes,cash,counts:{credits:entries.filter(e=>e.inPeriod&&e.direction==='credit'&&!e.pending).length,confirmed:routes.filter(r=>r.status==='confirmed').length,unlinked:routes.filter(r=>r.status==='unlinked').length,hypotheses:routes.filter(r=>r.status==='hypothesis').length,undated:undated.length+entries.filter(e=>!e.date&&!e.pending).length,omittedCandidates}};
 }
}
