import type {WorkspaceReport} from './model';

export interface WaveReimbursementEvidence {
 id:string;date:string;minor:string;currency:string;direction:string;eur:string|null;provider:string;
 sourceId:string;sourceRow:number;parser:string;refundReportRowId:string|null;
}

/** Exact owner links reuse canonical credit valuations; no new bank leg or inferred purchase. */
export function projectWaveReimbursements(report:WorkspaceReport,entries:WaveReimbursementEvidence[]):number {
 let added=0;
 for(const e of entries){
  if(!e.refundReportRowId)continue;
  const purchase=report.rows.filter(r=>r.id===e.refundReportRowId);
  const eur=e.currency==='EUR'?e.minor:e.eur;
  if(purchase.length!==1||purchase[0]!.eur<=0||purchase[0]!.excluded||e.direction!=='credit'||BigInt(e.minor)<=0n||eur===null||BigInt(eur)<=0n||!Number.isSafeInteger(Number(eur))||!e.sourceId||e.date<report.coverage.start||e.date>report.coverage.end)throw new Error('WAVE_REIMBURSEMENT_LINK_INVALID');
  const existing=report.rows.filter(r=>r.id===e.id||r.sourceRefs.some(s=>s.ledgerEntryId===e.id));
  if(existing.length){
   const r=existing[0]!;
   if(existing.length!==1||r.id!==e.id||r.purchaseId!==e.refundReportRowId||r.eur!==-Number(eur)||r.date!==e.date||r.provider!==e.provider||r.nativeMinor!==e.minor||r.currency!==e.currency)throw new Error('WAVE_REIMBURSEMENT_PROJECTION_CONFLICT');
   continue;
  }
  report.rows.push({id:e.id,date:e.date,eur:-Number(eur),group:purchase[0]!.group,description:'Компенсація спільної витрати',provider:e.provider,source:'ledger',sourceRefs:[{source:'canonical_statement',ledgerEntryId:e.id,sourceRecordId:e.sourceId,parser:e.parser,row:e.sourceRow}],nativeMinor:e.minor,nativeEur:Number(eur),currency:e.currency,purchaseId:purchase[0]!.id,excluded:false,unresolved:false});
  added++;
 }
 return added;
}
