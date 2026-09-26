import type {WaveAccount,WaveEntry} from './waves';
export interface StatementBalanceEvidence {accountId:string;minor:string;date:string;entryId:string|null}
export interface WaveBalanceGap {accountId:string;from:string;to:string;currency:string;differenceMinor:string}
/** Mono snapshots are per-operation balances. Equal-time operations follow original row order. */
export function monoBalanceGaps(entries:WaveEntry[],accounts:WaveAccount[],evidence:StatementBalanceEvidence[]):WaveBalanceGap[]{
 const gaps:WaveBalanceGap[]=[];
 for(const account of accounts.filter(a=>a.provider==='monobank')){
  const es=entries.filter(e=>e.accountId===account.id&&e.date&&!e.pending).sort((a,b)=>(a.occurredAt??a.date!).localeCompare(b.occurredAt??b.date!)||(a.sourceOrder??0)-(b.sourceOrder??0)||a.id.localeCompare(b.id));
  const sums=[0n];for(const e of es)sums.push(sums.at(-1)!+BigInt(e.amountMinor));
  const indices=new Map(es.map((e,i)=>[e.id,i]));
  const proofs=evidence.filter(p=>p.accountId===account.id&&p.entryId&&indices.has(p.entryId)).map(p=>({...p,index:indices.get(p.entryId!)!})).sort((a,b)=>a.index-b.index);
  let previous:typeof proofs[number]|undefined;
  for(const p of proofs){if(previous&&p.index>previous.index){const difference=BigInt(p.minor)-BigInt(previous.minor)-(sums[p.index+1]!-sums[previous.index+1]!);if(difference)gaps.push({accountId:account.id,from:es[previous.index]!.date!,to:es[p.index]!.date!,currency:account.currency,differenceMinor:difference.toString()});}previous=p;}
 }
 return gaps;
}
