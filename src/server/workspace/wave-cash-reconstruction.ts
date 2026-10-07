import {z} from 'zod';
import type {CashEstimate,EstimatedCashLineage} from './wave-cash-estimates';
import type {CashExplanation,WaveAccount,WaveEntry} from './waves';

const ids=z.array(z.string().min(1)).min(1).refine(a=>new Set(a).size===a.length);
const policySchema=z.object({reconstruction:z.object({
 method:z.literal('reference_fx_owner_origins_v1'),confirmedOn:z.iso.date(),
 origins:z.array(z.object({sourceEntryIds:ids,depositEntryIds:ids})),
}).optional()});
export interface CashOrigin {
 sourceEntryIds:string[];depositEntryIds:string[];cashAccountId:string;currency:'EUR';
 depositMinor:string;estimatedSourceMinor:string|null;estimatedRemainderMinor:string|null;
 provenance:'owner_confirmed';pooled:boolean;
}
export interface ReconstructedCashReceipt {
 entryId:string;accountId:string;currency:'EUR';conditionalDate:string;estimatedMinor:string;
 provenance:CashEstimate['provenance'];window:{from:string;to:string|null};
 linkedDepositMinor:string|null;pooled:boolean;
}
export interface CashReconstruction {
 method:'reference_fx_owner_origins_v1';confirmedOn:string;origins:CashOrigin[];
 receipts:ReconstructedCashReceipt[];
 observations:Array<{observationId:string;estimatedInMinor:string;conditionalResidualMinor:string|null;timingUncertain:boolean}>;
}
function requireEvidence(ok:unknown):asserts ok {if(!ok)throw new Error('CASH_RECONSTRUCTION_EVIDENCE_CONFLICT');}

/** Owner origin statements constrain interpretation, not bank rows, FIFO or observed cash balances. */
export function reconstructCash(entries:WaveEntry[],accounts:WaveAccount[],estimated:EstimatedCashLineage|undefined,observations:CashExplanation[],values:unknown):CashReconstruction|undefined {
 const policy=policySchema.parse(values??{}).reconstruction;if(!policy)return undefined;
 const byId=new Map(entries.map(e=>[e.id,e])),accountById=new Map(accounts.map(a=>[a.id,a]));
 const estimates=new Map((estimated?.estimates??[]).map(e=>[e.entryId,e]));
 const sourcesUsed=new Set<string>(),depositsUsed=new Set<string>();
 const origins:CashOrigin[]=policy.origins.map(group=>{
  const sources=group.sourceEntryIds.map(id=>byId.get(id)),deposits=group.depositEntryIds.map(id=>byId.get(id));
  for(const source of sources){
   requireEvidence(source&&source.date&&source.direction==='debit'&&BigInt(source.amountMinor)<0n&&!source.groupId&&source.declaredDestination==='cash'&&source.purpose==='cash_fx'&&source.provenance?.startsWith('owner_')&&!source.sourceConflict&&!sourcesUsed.has(source.id));
   sourcesUsed.add(source.id);
  }
  const cashAccounts=new Set<string>();
  for(const deposit of deposits){
   requireEvidence(deposit&&deposit.date&&deposit.direction==='credit'&&BigInt(deposit.amountMinor)>0n&&deposit.currency==='EUR'&&deposit.cashSignal==='deposit'&&deposit.groupId&&accountById.get(deposit.accountId)?.type==='bank'&&!deposit.sourceConflict&&!depositsUsed.has(deposit.id));
   const peers=entries.filter(e=>e.groupId===deposit.groupId&&e.id!==deposit.id);
   requireEvidence(peers.length===1&&peers[0]!.direction==='debit'&&peers[0]!.currency==='EUR'&&BigInt(peers[0]!.amountMinor)===-BigInt(deposit.amountMinor)&&peers[0]!.date===deposit.date&&accountById.get(peers[0]!.accountId)?.type==='cash');
   requireEvidence(sources.every(s=>s!.date!<=deposit.date!));
   cashAccounts.add(peers[0]!.accountId);depositsUsed.add(deposit.id);
  }
  requireEvidence(cashAccounts.size===1);
  const cashAccountId=[...cashAccounts][0]!;
  requireEvidence(group.sourceEntryIds.every(id=>!estimates.has(id)||estimates.get(id)!.accountId===cashAccountId));
  const depositMinor=deposits.reduce((n,e)=>n+BigInt(e!.amountMinor),0n);
  const estimate=group.sourceEntryIds.every(id=>estimates.has(id))?group.sourceEntryIds.reduce((n,id)=>n+BigInt(estimates.get(id)!.minor),0n):null;
  return {...group,sourceEntryIds:[...group.sourceEntryIds],depositEntryIds:[...group.depositEntryIds],cashAccountId,currency:'EUR',depositMinor:depositMinor.toString(),estimatedSourceMinor:estimate?.toString()??null,estimatedRemainderMinor:estimate===null?null:(estimate-depositMinor).toString(),provenance:'owner_confirmed',pooled:group.sourceEntryIds.length>1};
 });
 const receipts:ReconstructedCashReceipt[]=[...estimates.values()].map(e=>{
  const origin=origins.find(g=>g.sourceEntryIds.includes(e.entryId));
  const dates=origin?.depositEntryIds.map(id=>byId.get(id)!.date!).sort()??[];
  return {entryId:e.entryId,accountId:e.accountId,currency:e.currency,conditionalDate:e.conditionalDate,estimatedMinor:e.minor,provenance:e.provenance,
   window:{from:e.conditionalDate,to:dates.length?(origin!.pooled?dates.at(-1)!:dates[0]!):null},linkedDepositMinor:origin&&!origin.pooled?origin.depositMinor:null,pooled:origin?.pooled??false};
 });
 const checks=observations.map(o=>{
  const same=receipts.filter(r=>r.accountId===o.accountId&&r.currency===o.currency);
  const eligible=!!o.from&&o.residualMinor!==null&&!o.conflict&&!!o.accountId;
  const amount=eligible?same.filter(r=>r.conditionalDate>=o.from!&&r.conditionalDate<=o.to).reduce((n,r)=>n+BigInt(r.estimatedMinor),0n):0n;
  // An open-ended or crossing window can move a receipt between months; never present the conditional check as a reconciliation.
  const timingUncertain=eligible&&same.some(r=>r.window.from<=o.to&&(r.window.to===null||r.window.to>=o.from!)&&(r.window.from<o.from!||r.window.to===null||r.window.to>o.to));
  return {observationId:o.id,estimatedInMinor:amount.toString(),conditionalResidualMinor:eligible?(BigInt(o.residualMinor!)-amount).toString():null,timingUncertain};
 });
 return {method:policy.method,confirmedOn:policy.confirmedOn,origins,receipts,observations:checks};
}
