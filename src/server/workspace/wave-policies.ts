import {z} from 'zod';
import type {WaveAccount,WaveEntry} from './waves';

export const balanceAliasSchema=z.object({accountId:z.string(),targetId:z.string(),from:z.iso.datetime({local:true}),to:z.iso.datetime({local:true})});
export type WaveBalanceAlias=z.infer<typeof balanceAliasSchema>;
export interface WavePolicy {id:string;values:Record<string,unknown>}

/** Dated, owner-confirmed balance bindings. Original ledger account IDs remain evidence. */
export function applyWaveBalanceAliases(entries:WaveEntry[],accounts:WaveAccount[],values:unknown){
 const aliases=z.array(balanceAliasSchema).parse(values??[]),byId=new Map(accounts.map(a=>[a.id,a]));
 for(const a of aliases){
  const source=byId.get(a.accountId),target=byId.get(a.targetId);
  if(!source||!target||a.accountId===a.targetId||source.provider!==target.provider||source.currency!==target.currency||a.from>a.to||aliases.some(b=>b.accountId===a.targetId))throw new Error('WAVE_ALIAS_IDENTITY_CONFLICT');
  if(aliases.some(b=>b!==a&&b.accountId===a.accountId&&b.from<=a.to&&a.from<=b.to))throw new Error('WAVE_ALIAS_PERIOD_CONFLICT');
 }
 for(const e of entries){
  const at=e.occurredAt??e.date;if(!at)continue;
  const a=aliases.find(a=>a.accountId===e.accountId&&a.from<=at&&at<=a.to);
  if(!a)continue;
  if(e.currency!==byId.get(a.targetId)!.currency)throw new Error('WAVE_ALIAS_CURRENCY_CONFLICT');
  e.originalAccountId=e.accountId;e.accountId=a.targetId;
 }
 return aliases;
}

/** Project statement balance evidence to the same dated calculation identity as its ledger row. */
export function waveBalanceAccountAt(accountId:string,observedAt:string,aliases:WaveBalanceAlias[]){
 const alias=aliases.find(a=>a.accountId===accountId&&a.from<=observedAt&&observedAt<=a.to);
 return alias?.targetId??accountId;
}

/** A repeated period-end total is not a running balance for opening-lot derivation. */
export function usableWaveStatementBalances<T extends {accountId:string;minor:string}>(snapshots:T[]):T[]{
 const byAccount=new Map<string,T[]>();for(const snapshot of snapshots){const list=byAccount.get(snapshot.accountId)??[];list.push(snapshot);byAccount.set(snapshot.accountId,list);}
 return snapshots.filter(snapshot=>{const series=byAccount.get(snapshot.accountId)!;return series.length===1||new Set(series.map(s=>s.minor)).size>1;});
}
