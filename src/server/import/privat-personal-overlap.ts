import type {EncryptedDatabase} from '../db/database';
import type {NormalizedObservation} from './types';

/** A changed amount with matching day/description is unresolved evidence, not a new payment. */
export async function validatePrivatPersonalOverlap(database:EncryptedDatabase,observations:NormalizedObservation[]){
 const groups=new Map<string,NormalizedObservation[]>();
 for(const observation of observations){
  const description=observation.description?.trim();if(!description)continue;
  const identity=JSON.stringify([observation.accountId,observation.occurredAt.slice(0,10),observation.currency,description]);
  const group=groups.get(identity)??[];group.push(observation);groups.set(identity,group);
 }
 for(const group of groups.values()){
  const first=group[0]!;
  const prior=await database.all<{amount:string}>("SELECT CAST(amount_minor AS TEXT) AS amount FROM ledger_entries WHERE account_id=? AND substr(occurred_at,1,10)=? AND currency=? AND trim(private_description)=?",[first.accountId,first.occurredAt.slice(0,10),first.currency,first.description!.trim()]);
  if(!prior.length)continue;
  const counts=new Map<string,number>();for(const observation of group){const amount=observation.amountMinor.toString();counts.set(amount,(counts.get(amount)??0)+1);}
  for(const entry of prior){const count=counts.get(entry.amount)??0;if(!count)throw new Error('STATEMENT_SOURCE_OVERLAP_UNRESOLVED');counts.set(entry.amount,count-1);}
 }
}
