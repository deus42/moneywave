import type { EncryptedDatabase } from '@/server/db/database';

export interface BalanceEntry {
  id:string; accountId:string; currency:string; amountMinor:string; occurredAt:string;
  sourceOrder:number; provider:string; scope:string; groupId:string|null; purpose:string|null;
}
export interface BalanceProof { id:string; accountId:string; minor:string; date:string; entryId:string|null; kind?:'statement'|'api' }
export interface CreditStatement {
  accountId:string; sourceId:string; from:string; to:string; observedAt:string;
  limitMinor:string; debtMinor:string|null; openingMinor:string|null; closingMinor:string;
}
export interface LimitChange {
  accountId:string; fromEntryId:string; toEntryId:string; differenceMinor:string;
}
export interface BalanceBreakdown {
  netMinor:string; ownFundsMinor:string; debtMinor:string; availableMinor:string|null; creditLimitMinor:string|null;
  observedAt:string; provenance:'statement_net_balance'|'statement_limit_reconstruction'|'reconciled_balance_bridge';
  sourceIds:string[];
}
export interface BalanceExplanation {
  kind:'credit_limit_change'|'neutral_migration'; accountId:string; entryIds:string[];
  from:string; to:string; differenceMinor:string; provenance:string;
}
export interface CreditProjection {
  snapshots:BalanceProof[]; byEntry:Map<string,BalanceBreakdown>; bySnapshot:Map<string,BalanceBreakdown>;
  explanations:BalanceExplanation[]; unavailableSnapshots:Set<string>; ignoredSnapshots:Set<string>; blockedOpeningAccounts:Set<string>;
}
const order=(a:BalanceEntry,b:BalanceEntry)=>a.occurredAt.localeCompare(b.occurredAt)||a.sourceOrder-b.sourceOrder||a.id.localeCompare(b.id);
const split=(net:bigint,at:string,sourceIds:string[],provenance:BalanceBreakdown['provenance'],available:bigint|null=null,limit:bigint|null=null):BalanceBreakdown=>({netMinor:net.toString(),ownFundsMinor:(net>0n?net:0n).toString(),debtMinor:(net<0n?-net:0n).toString(),availableMinor:available?.toString()??null,creditLimitMinor:limit?.toString()??null,observedAt:at,provenance,sourceIds});

/** Immutable statement balances remain evidence; this projection supplies their economic basis. */
export function projectCreditBalances(entries:BalanceEntry[],proofs:BalanceProof[],statements:CreditStatement[],changes:LimitChange[]):CreditProjection {
  const result:CreditProjection={snapshots:[],byEntry:new Map(),bySnapshot:new Map(),explanations:[],unavailableSnapshots:new Set(),ignoredSnapshots:new Set(),blockedOpeningAccounts:new Set()};
  const neutral=new Set<string>(),groups=new Map<string,BalanceEntry[]>();
  for(const e of entries)if(e.groupId){const g=groups.get(e.groupId)??[];g.push(e);groups.set(e.groupId,g);}
  for(const es of groups.values())if(es.some(e=>e.purpose==='account_migration')){
    if(es.length!==2||es.some(e=>e.purpose!=='account_migration'||e.accountId!==es[0]!.accountId||e.currency!==es[0]!.currency||e.occurredAt.slice(0,10)!==es[0]!.occurredAt.slice(0,10))||es.reduce((n,e)=>n+BigInt(e.amountMinor),0n)!==0n)continue;
    es.forEach(e=>neutral.add(e.id));
    result.explanations.push({kind:'neutral_migration',accountId:es[0]!.accountId,entryIds:es.map(e=>e.id),from:es.map(e=>e.occurredAt).sort()[0]!,to:es.map(e=>e.occurredAt).sort().at(-1)!,differenceMinor:'0',provenance:'accepted_zero_net_migration'});
  }
  for(const accountId of new Set(proofs.map(p=>p.accountId))){
    for(const p of proofs)if(p.accountId===accountId&&neutral.has(p.entryId??''))result.ignoredSnapshots.add(p.id);
    const es=entries.filter(e=>e.accountId===accountId&&!neutral.has(e.id)).sort(order),index=new Map(es.map((e,i)=>[e.id,i]));
    const sums=[0n];for(const e of es)sums.push(sums.at(-1)!+BigInt(e.amountMinor));
    const raw=proofs.filter(p=>p.accountId===accountId&&!neutral.has(p.entryId??''));
    const context=statements.filter(s=>s.accountId===accountId).sort((a,b)=>b.to.localeCompare(a.to)||b.observedAt.localeCompare(a.observedAt))[0];
    const bounded=es[0]?.provider==='monobank'&&context;
    const covered=(p:BalanceProof)=>!bounded||p.date.slice(0,10)>=context.from&&p.date.slice(0,10)<=context.to;
    if(bounded&&es.some(e=>e.occurredAt.slice(0,10)<context.from))result.blockedOpeningAccounts.add(accountId);
    for(const p of raw)if(!covered(p))result.unavailableSnapshots.add(p.id);
    const indexed=raw.filter(p=>p.entryId&&index.has(p.entryId)).sort((a,b)=>index.get(a.entryId!)!-index.get(b.entryId!)!);
    const unique:BalanceProof[]=[],conflicted=new Set<string>();
    for(const p of indexed){const last=unique.at(-1);if(last?.entryId===p.entryId){if(last.minor!==p.minor){indexed.filter(v=>v.entryId===p.entryId).forEach(v=>{result.unavailableSnapshots.add(v.id);conflicted.add(v.id);});if(covered(p))result.blockedOpeningAccounts.add(accountId);}continue;}unique.push(p);}
    const net=new Map<string,{value:bigint;limit:bigint|null;sourceIds:string[]}>(),apiNet=new Map<string,{value:bigint;limit:bigint|null;sourceIds:string[]}>();
    if(es[0]?.provider==='monobank'&&context){
      const period=unique.filter(covered),last=period.at(-1);
      const closingNet=BigInt(context.closingMinor)-BigInt(context.limitMinor),closingDebt=closingNet<0n?-closingNet:0n;
      // An old limit cannot explain a newer balance or an incompatible statement close.
      if(!last||last.minor!==context.closingMinor||context.debtMinor!==null&&BigInt(context.debtMinor)!==closingDebt||last.date.slice(0,10)>context.to||context.observedAt<context.to||Date.parse(context.observedAt)-Date.parse(context.to)>86400000){
        raw.forEach(p=>result.unavailableSnapshots.add(p.id));result.blockedOpeningAccounts.add(accountId);
      }else{
        let limit=BigInt(context.limitMinor),valid=limit>=0n;
        for(let i=period.length-1;i>=0;i--){
          const p=period[i]!,next=period[i+1];
          if(result.unavailableSnapshots.has(p.id))valid=false;
          if(next&&valid){
            const difference=BigInt(next.minor)-BigInt(p.minor)-(sums[index.get(next.entryId!)!+1]!-sums[index.get(p.entryId!)!+1]!);
            if(difference){
              const approved=changes.filter(c=>c.accountId===accountId&&c.fromEntryId===p.entryId&&c.toEntryId===next.entryId&&BigInt(c.differenceMinor)===difference);
              if(approved.length!==1||limit-difference<0n)valid=false;
              else{result.explanations.push({kind:'credit_limit_change',accountId,entryIds:[p.entryId!,next.entryId!],from:p.date,to:next.date,differenceMinor:difference.toString(),provenance:'owner_authorized_statement_reconstruction'});limit-=difference;}
            }
          }
          if(valid&&!result.unavailableSnapshots.has(p.id))net.set(p.entryId!,{value:BigInt(p.minor)-limit,limit,sourceIds:[context.sourceId]});
          else{result.unavailableSnapshots.add(p.id);result.blockedOpeningAccounts.add(accountId);}
        }
        // Owner amendment 2026-10-13 (WAV-24): after the header the limit continues only across exactly continuous balances or an
        // approved change; a monobank limit change always shows as a balance jump. API observations join the chain at their time.
        const anchor=net.get(last.entryId!);
        if(anchor){
          const upTo=(date:string)=>es.filter(e=>e.occurredAt.slice(0,19)<=date.slice(0,19)).length;
          const later=[
            ...indexed.filter(p=>p.date.slice(0,10)>context.to).map(p=>({p,position:index.get(p.entryId!)!+1})),
            ...raw.filter(p=>p.kind==='api'&&p.date.slice(0,10)>context.to).map(p=>({p,position:upTo(p.date)})),
          ].sort((a,b)=>a.position-b.position||Number(a.p.kind==='api')-Number(b.p.kind==='api'));
          let limit=anchor.limit!,previous={minor:BigInt(last.minor),position:index.get(last.entryId!)!+1,entryId:last.entryId as string|null,date:last.date},open=true;
          for(const {p,position} of later){
            if(conflicted.has(p.id))open=false;
            if(open){
              const difference=BigInt(p.minor)-previous.minor-(sums[position]!-sums[previous.position]!);
              if(difference){
                const approved=p.entryId&&previous.entryId?changes.filter(c=>c.accountId===accountId&&c.fromEntryId===previous.entryId&&c.toEntryId===p.entryId&&BigInt(c.differenceMinor)===difference):[];
                if(approved.length!==1||limit+difference<0n)open=false;
                else{result.explanations.push({kind:'credit_limit_change',accountId,entryIds:[previous.entryId!,p.entryId!],from:previous.date,to:p.date,differenceMinor:difference.toString(),provenance:'owner_authorized_statement_reconstruction'});limit+=difference;}
              }
            }
            if(!open){result.unavailableSnapshots.add(p.id);continue;}
            result.unavailableSnapshots.delete(p.id);
            const value={value:BigInt(p.minor)-limit,limit,sourceIds:[context.sourceId,p.id]};
            if(p.entryId)net.set(p.entryId,value);else apiNet.set(p.id,value);
            previous={minor:BigInt(p.minor),position,entryId:p.entryId,date:p.date};
          }
        }
      }
    }
    for(const p of raw){
      if(result.unavailableSnapshots.has(p.id))continue;
      const normalized=p.entryId?net.get(p.entryId):apiNet.get(p.id);
      if(es[0]?.provider==='monobank'&&context&&!normalized){result.unavailableSnapshots.add(p.id);continue;}
      const value=normalized?.value??BigInt(p.minor),basis=normalized?'statement_limit_reconstruction':'statement_net_balance';
      const detail=split(value,p.date,normalized?.sourceIds??[p.id],basis,normalized?BigInt(p.minor):null,normalized?.limit??null);
      result.bySnapshot.set(p.id,detail);if(p.entryId)result.byEntry.set(p.entryId,detail);
      // API observations value the account; statement proofs alone feed the Waves opening lots.
      if(p.kind!=='api')result.snapshots.push({...p,minor:value.toString()});
    }
    // Infer missing intermediate balances only inside an exactly closed, bounded segment.
    for(let i=1;i<unique.length;i++){
      const a=unique[i-1]!,b=unique[i]!,left=result.bySnapshot.get(a.id),right=result.bySnapshot.get(b.id);
      if(!left||!right)continue;
      const start=index.get(a.entryId!)!,end=index.get(b.entryId!)!;
      if(BigInt(left.netMinor)+sums[end+1]!-sums[start+1]!==BigInt(right.netMinor))continue;
      let running=BigInt(left.netMinor);
      for(const e of es.slice(start+1,end+1)){running+=BigInt(e.amountMinor);if(!result.byEntry.has(e.id))result.byEntry.set(e.id,split(running,e.occurredAt,[a.id,b.id],'reconciled_balance_bridge'));}
    }
  }
  return result;
}

export async function readCreditBalanceProjection(db:EncryptedDatabase):Promise<CreditProjection>{
  const [entries,proofs,contexts,policy]=await Promise.all([
    db.all<BalanceEntry>(`SELECT e.id,e.account_id AS accountId,e.currency,CAST(e.amount_minor AS TEXT) AS amountMinor,e.occurred_at AS occurredAt,p.code AS provider,a.owner_scope AS scope,
      COALESCE((SELECT -s.source_row_number FROM transaction_evidence t JOIN source_records s ON s.id=t.source_record_id WHERE t.ledger_entry_id=e.id ORDER BY t.rowid LIMIT 1),0) AS sourceOrder,
      (SELECT l.movement_group_id FROM movement_legs l JOIN movement_groups g ON g.id=l.movement_group_id WHERE l.ledger_entry_id=e.id AND g.status IN ('confirmed','reconciled') LIMIT 1) AS groupId,
      (SELECT json_extract(s.source_metadata_json,'$.wavePurpose') FROM transaction_evidence t JOIN source_records s ON s.id=t.source_record_id WHERE t.ledger_entry_id=e.id ORDER BY t.rowid DESC LIMIT 1) AS purpose
      FROM ledger_entries e JOIN accounts a ON a.id=e.account_id JOIN providers p ON p.id=a.provider_id WHERE e.occurred_at IS NOT NULL AND p.code IN ('monobank','privatbank') AND a.owner_scope='PERSONAL'`),
    db.all<BalanceProof>(`SELECT b.id,b.account_id AS accountId,CAST(b.balance_minor AS TEXT) AS minor,b.observed_at AS date,b.evidence_kind AS kind,
      (SELECT t.ledger_entry_id FROM transaction_evidence t JOIN ledger_entries e ON e.id=t.ledger_entry_id WHERE t.source_record_id=b.source_record_id AND e.account_id=b.account_id LIMIT 1) AS entryId
      FROM balance_snapshots b WHERE b.evidence_kind='statement' OR b.evidence_kind='api' AND b.account_id IN (SELECT a.id FROM accounts a JOIN providers p ON p.id=a.provider_id WHERE p.code='monobank') ORDER BY b.observed_at,b.rowid`),
    db.all<CreditStatement>(`SELECT DISTINCT e.account_id AS accountId,b.artifact_id AS sourceId,
      json_extract(s.source_metadata_json,'$.statementFrom') AS 'from',json_extract(s.source_metadata_json,'$.statementTo') AS 'to',
      json_extract(s.source_metadata_json,'$.statementCreditAsOf') AS observedAt,json_extract(s.source_metadata_json,'$.statementCreditLimitMinor') AS limitMinor,
      json_extract(s.source_metadata_json,'$.statementDebtMinor') AS debtMinor,json_extract(s.source_metadata_json,'$.statementOpeningMinor') AS openingMinor,json_extract(s.source_metadata_json,'$.statementClosingMinor') AS closingMinor
      FROM source_records s JOIN transaction_evidence t ON t.source_record_id=s.id JOIN ledger_entries e ON e.id=t.ledger_entry_id JOIN import_batches b ON b.id=s.batch_id
      WHERE json_extract(s.source_metadata_json,'$.statementCreditLimitMinor') IS NOT NULL AND json_extract(s.source_metadata_json,'$.statementCreditAsOf') IS NOT NULL AND json_extract(s.source_metadata_json,'$.statementTo') IS NOT NULL`),
    db.get<{payload:string}>("SELECT safe_details_json AS payload FROM audit_events WHERE event_code='WAVE_OWNER_SOURCE_POLICY' AND entity_id='accounts' ORDER BY rowid DESC LIMIT 1"),
  ]);
  const candidate:unknown=JSON.parse(policy?.payload??'{}').creditLimitChanges;
  const changes:Array<LimitChange>=Array.isArray(candidate)?candidate.filter((v):v is LimitChange=>!!v&&typeof v==='object'&&['accountId','fromEntryId','toEntryId','differenceMinor'].every(k=>typeof v[k]==='string')&&/^-?\d+$/u.test(v.differenceMinor)):[];
  return projectCreditBalances(entries,proofs,contexts,changes);
}
