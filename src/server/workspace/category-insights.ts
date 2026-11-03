import {z} from 'zod';
import type {EncryptedDatabase} from '@/server/db/database';
import {budgetFor,effectiveRows,exactSum,isCashflowRow,summary,type WorkspaceReport,type WorkspaceState} from './model';
import {budgetOutliers} from './budget-outliers';

export const categoryInsightsRequest=z.object({category:z.string().trim().min(1).max(240),period:z.string().min(1).max(32),revision:z.number().int().nonnegative()}).strict();
const monthIndex=(m:string)=>Number(m.slice(0,4))*12+Number(m.slice(5,7))-1;
const monthAt=(i:number)=>`${String(Math.floor(i/12)).padStart(4,'0')}-${String(i%12+1).padStart(2,'0')}`;
const monthEnd=(m:string)=>new Date(Date.UTC(Number(m.slice(0,4)),Number(m.slice(5,7)),0)).toISOString().slice(0,10);
const exactDay=(value:string)=>/^\d{4}-\d{2}-\d{2}(?:T.*)?$/u.test(value)&&z.iso.date().safeParse(value.slice(0,10)).success;
const statementParsers=new Set(['privat_personal','privat_fop_journal','monobank_personal','erste_personal','wise_personal','revolut_personal','zen_personal']);
const operatingTypes=new Set(['bank','card','current','checking']);
const nonOperatingTypes=new Set(['cash','brokerage','broker','wallet','crypto']);
const nonStatementParsers=new Set(['manual_positions','ibkr_portfolio_analyst','ecb_broker_valuation',
  'near_transaction','near_receipt','near_staking','near_token','near_rpc_receipt','near_account_checkpoint','near_staking_epochs','near_archival_peak']);
type Account={id:string;name:string;provider:string;currency:string;kind:string;multiple?:boolean};
export type BudgetAccountEvidence={available:boolean;accounts:(Account&{through:string|null;basis:'transaction'|'balance'|null})[]};

/** Only recorded account IDs and committed statement hashes establish membership (BCI-03).
 * All report-bound statements participate, including quiet/balance-only accounts. A partial join is not a manifest.
 * No amounts, source bytes, manual valuations or account-page carry-forwards are read here.
 */
export async function readBudgetAccountEvidence(db:EncryptedDatabase,report:WorkspaceReport,today:string):Promise<BudgetAccountEvidence>{
  const hashes=[...new Set(report.sources.map(s=>s.sha256))];
  const artifacts=await db.all<{sha:string;parser:string;committed:number}>(`SELECT a.sha256 AS sha,a.parser_kind AS parser,
    EXISTS(SELECT 1 FROM import_batches b WHERE b.artifact_id=a.id AND b.status='committed') AS committed
    FROM import_artifacts a WHERE a.sha256 IN (SELECT value FROM json_each(?))`,[JSON.stringify(hashes)]);
  let available=hashes.length>0&&hashes.every(h=>artifacts.some(a=>a.sha===h&&(nonStatementParsers.has(a.parser)||(statementParsers.has(a.parser)&&a.committed))));
  const statementHashes=artifacts.filter(a=>statementParsers.has(a.parser)&&a.committed).map(a=>a.sha);
  const records=await db.all<{record:string;rowState:string;accountId:string|null;date:string|null;basis:'transaction'|'balance'|null;valid:number}>(`
    SELECT s.id AS record,s.row_state AS rowState,e.account_id AS accountId,e.occurred_at AS date,'transaction' AS basis,
      ((t.observed_amount_minor=e.amount_minor OR EXISTS(SELECT 1 FROM audit_events x WHERE x.event_code='LEDGER_AMOUNT_SETTLED' AND x.entity_id=e.id
        AND json_extract(x.safe_details_json,'$.previousAmountMinor')=CAST(t.observed_amount_minor AS TEXT)))
        AND t.observed_currency=e.currency AND t.observed_direction=e.direction) AS valid
    FROM source_records s JOIN import_batches b ON b.id=s.batch_id JOIN import_artifacts a ON a.id=b.artifact_id
    LEFT JOIN transaction_evidence t ON t.source_record_id=s.id LEFT JOIN ledger_entries e ON e.id=t.ledger_entry_id
    WHERE b.status='committed' AND a.sha256 IN (SELECT value FROM json_each(?))
    UNION ALL
    SELECT s.id,s.row_state,v.account_id,v.observed_at,'balance',1
    FROM source_records s JOIN import_batches b ON b.id=s.batch_id JOIN import_artifacts a ON a.id=b.artifact_id
    JOIN balance_snapshots v ON v.source_record_id=s.id AND v.evidence_kind='statement'
    WHERE b.status='committed' AND a.sha256 IN (SELECT value FROM json_each(?))`,[JSON.stringify(statementHashes),JSON.stringify(statementHashes)]);
  const members=new Set(records.filter(r=>r.accountId).map(r=>r.accountId!));
  // Every original bank row must have the exact canonical identity and source support, even if later excluded.
  const bankRows=report.rows.filter(r=>r.source==='ledger'||r.source==='zen_statement');
  const rowAccounts=await db.all<{id:string;accountId:string;hash:string|null}>(`SELECT e.id,e.account_id AS accountId,a.sha256 AS hash
    FROM ledger_entries e LEFT JOIN transaction_evidence t ON t.ledger_entry_id=e.id
    LEFT JOIN source_records s ON s.id=t.source_record_id LEFT JOIN import_batches b ON b.id=s.batch_id AND b.status='committed'
    LEFT JOIN import_artifacts a ON a.id=b.artifact_id WHERE e.id IN (SELECT value FROM json_each(?))`,[JSON.stringify(bankRows.map(r=>r.id))]);
  const byRow=new Map<string,typeof rowAccounts>();
  for(const link of rowAccounts){const links=byRow.get(link.id)??[];links.push(link);byRow.set(link.id,links);}
  for(const row of bankRows){
    const links=byRow.get(row.id)??[];
    if(!links.length||new Set(links.map(r=>r.accountId)).size!==1||!links.some(r=>r.hash&&statementHashes.includes(r.hash)))available=false;
    links.forEach(r=>members.add(r.accountId));
  }
  const byRecord=new Map<string,typeof records>(),byAccount=new Map<string,typeof records>();
  for(const record of records){
    const links=byRecord.get(record.record)??[];links.push(record);byRecord.set(record.record,links);
    if(record.accountId){const observations=byAccount.get(record.accountId)??[];observations.push(record);byAccount.set(record.accountId,observations);}
  }
  for(const links of byRecord.values()){
    const ids=new Set(links.filter(r=>r.accountId).map(r=>r.accountId));
    if(ids.size>1||links.some(r=>r.accountId&&!r.valid)||(!ids.size&&links.some(r=>['posted','unresolved'].includes(r.rowState))))available=false;
  }
  const accounts=await db.all<Account>(`SELECT a.id,a.display_name AS name,p.display_name AS provider,a.currency,a.account_type AS kind
    FROM accounts a JOIN providers p ON p.id=a.provider_id WHERE a.id IN (SELECT value FROM json_each(?)) ORDER BY a.id`,[JSON.stringify([...members])]);
  if(accounts.length!==members.size||accounts.some(a=>!operatingTypes.has(a.kind)&&!nonOperatingTypes.has(a.kind)))available=false;
  const result=accounts.filter(a=>operatingTypes.has(a.kind)).map(account=>{
    const observations=(byAccount.get(account.id)??[]).filter(r=>r.valid&&r.date&&exactDay(r.date)
      &&r.date.slice(0,10)>=report.coverage.start&&r.date.slice(0,10)<=report.coverage.end&&r.date.slice(0,10)<=today)
      .sort((a,b)=>b.date!.localeCompare(a.date!)||(a.basis==='balance'?-1:1));
    const latest=observations[0];
    return {...account,multiple:accounts.filter(a=>operatingTypes.has(a.kind)&&a.provider===account.provider).length>1,through:latest?.date?.slice(0,10)??null,basis:latest?.basis??null};
  });
  return {available:available&&result.length>0,accounts:result};
}

export function categoryInsights(report:WorkspaceReport,state:WorkspaceState,category:string,period:string,today:string,evidence:BudgetAccountEvidence){
  const selected=summary(report,state,period,today),context=selected.categories.find(c=>c.category===category);
  if(!context)throw new Error('CATEGORY_NOT_FOUND');
  const rows=effectiveRows(report,state,today).filter(r=>isCashflowRow(r)&&r.group===category);
  const complete=(month:string)=>{const m=report.months.find(m=>m.month===month);return !!m&&!m.partial&&!m.manualOnly&&m.unknown===0
    &&month+'-01'>=report.coverage.start&&monthEnd(month)<=report.coverage.end&&monthEnd(month)<today;};
  const hasPlan=(month:string)=>{
    const current=state.budgets.filter(b=>b.category===category&&b.from<=month).sort((a,b)=>b.from.localeCompare(a.from))[0];
    return current?(!current.to||month<=current.to):!state.budgetCategories.includes(category)&&Object.hasOwn(report.plan,category);
  };
  const monthly=(month:string)=>{
    const m=report.months.find(m=>m.month===month),known=rows.filter(r=>r.date.startsWith(month));
    const hasData=!!m||known.length>0;
    let actual:number|null=null;
    if(hasData){try{actual=summary(report,state,month,today).categories.find(c=>c.category===category)?.actual??0;}catch(error){if(!(error instanceof Error)||error.message!=='PERIOD_UNAVAILABLE')throw error;}}
    const plan=hasPlan(month)?budgetFor(report,state,category,month):null;
    return {month,actual,plan,excess:actual!==null&&plan!==null?Math.max(0,actual-plan):null,
      status:complete(month)?'complete':hasData?'partial':'missing',edge:period.length!==7&&(month+'-01'<selected.range.from||monthEnd(month)>selected.range.to)};
  };
  // A year/range that reaches past today stops at the current month; future months have no data to show.
  const end=period.length===7||today<selected.range.from?selected.range.to:[selected.range.to,today].sort()[0];
  const last=monthIndex(end),first=period.length===7?last-5:Math.max(monthIndex(selected.range.from),last-11);
  const months=Array.from({length:last-first+1},(_,i)=>monthly(monthAt(first+i)));
  const unavailable=(reason:string,limiters:BudgetAccountEvidence['accounts']=[])=>({available:false as const,reason,limiters});
  const compare=()=>{
    if(period.length!==7)return unavailable('monthly_only');
    const prior=monthAt(monthIndex(period)-1);
    if(!complete(prior))return unavailable('previous_incomplete');
    let to=monthEnd(period),priorTo=monthEnd(prior),basis:'report_complete'|'known_payments'='report_complete',limiters:BudgetAccountEvidence['accounts']=[];
    if(period===today.slice(0,7)){
      basis='known_payments';
      if(!evidence.available)return unavailable('account_scope_unknown',evidence.accounts.filter(a=>!a.through));
      const missing=evidence.accounts.filter(a=>!a.through);if(missing.length)return unavailable('account_evidence_missing',missing);
      const cutoff=evidence.accounts.map(a=>a.through!).sort()[0];
      limiters=evidence.accounts.filter(a=>a.through===cutoff);
      if(cutoff<period+'-01')return unavailable('account_evidence_stale',limiters);
      const end=[cutoff,today,report.coverage.end].sort()[0];
      const day=Math.min(Number(end.slice(8)),Number(monthEnd(prior).slice(8)));
      to=`${period}-${String(day).padStart(2,'0')}`;priorTo=`${prior}-${String(day).padStart(2,'0')}`;
      if(period+'-01'<report.coverage.start)return unavailable('current_incomplete');
      if(rows.some(r=>r.date.length!==10&&(r.date.startsWith(period)||r.date.startsWith(prior))))return unavailable('day_precision_missing',limiters);
    }else if(!complete(period))return unavailable('current_incomplete');
    const window=(from:string,to:string)=>({from,to,actual:exactSum(rows.filter(r=>r.date.length===7?r.date+'-01'>=from&&monthEnd(r.date)<=to:r.date>=from&&r.date<=to).map(r=>r.eur))});
    const current=window(period+'-01',to),previous=window(prior+'-01',priorTo),delta=exactSum([current.actual,-previous.actual]);
    return {available:true as const,basis,current,previous,delta,percent:previous.actual>0?delta/previous.actual*100:null,limiters};
  };
  const findings=budgetOutliers(report,state,selected.range,today).items;
  const candidates=new Map<string,{id:string;rowId:string;rowIds:string[];description:string;provider:string;date:string;amount:number;split:boolean;findings:typeof findings}>();
  for(const row of selected.rows.filter(r=>r.group===category&&r.eur>0&&!r.unresolved&&!r.splitParent&&r.amountBasis!=='historical'&&exactDay(r.date)&&(!r.operationType||r.operationType==='expense'))){
    const id=row.splitParentId??row.id,existing=candidates.get(id);
    if(existing){existing.amount=exactSum([existing.amount,row.eur]);existing.rowIds.push(row.id);existing.findings.push(...findings.filter(f=>f.id===row.id));}
    else candidates.set(id,{id,rowId:row.id,rowIds:[row.id],description:row.splitParentId?report.rows.find(r=>r.id===id)?.description??row.description:row.description,
      provider:row.provider,date:row.date,amount:row.eur,split:!!row.splitParentId,findings:findings.filter(f=>f.id===row.id)});
  }
  const ranked=[...candidates.values()].sort((a,b)=>b.amount-a.amount||b.date.localeCompare(a.date)||a.id.localeCompare(b.id));
  return {category,period,context,planDefined:selected.months.some(m=>hasPlan(m.month)),months,comparison:compare(),top:{items:ranked.slice(0,3),remaining:exactSum(ranked.slice(3).map(r=>r.amount)),count:ranked.length,partial:selected.partial||selected.manualOnly||selected.unknown!==0||selected.months.some(m=>!complete(m.month))}};
}
