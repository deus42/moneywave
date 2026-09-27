import {z} from 'zod';
import type {WaveAccount,WaveEntry} from './waves';
import type {WaveLineage} from './wave-lineage';

const routeSchema=z.object({entryId:z.string(),provider:z.string(),direction:z.enum(['credit','debit']),origin:z.string().optional(),sourceRoute:z.array(z.string()).min(2).optional(),counterpartyProvider:z.string().optional(),purpose:z.string(),missing:z.string()});
const policySchema=z.object({flowRoutes:z.array(routeSchema).default([]),graphHistory:z.object({cutoff:z.iso.date(),legacyEntryIds:z.array(z.string())}).optional()});
export interface WaveGraphScope {cutoff:string;historicalLinkIds:string[];unavailableOwnerEntries:number}

/** Exact-ID owner routes enrich provenance without adding amounts, entries or paired legs. */
export function projectOwnerFlowRoutes(entries:WaveEntry[],accounts:WaveAccount[],values:unknown){
 const policy=policySchema.parse(values??{}),seen=new Set<string>();
 for(const route of policy.flowRoutes){
  if(seen.has(route.entryId))throw new Error('WAVE_OWNER_ROUTE_DUPLICATE');seen.add(route.entryId);
  const e=entries.find(e=>e.id===route.entryId);if(!e)continue;
  if(e.direction!==route.direction||accounts.find(a=>a.id===e.accountId)?.provider!==route.provider||e.groupId)throw new Error('WAVE_OWNER_ROUTE_CONFLICT');
  if(route.sourceRoute&&(e.direction!=='credit'||route.sourceRoute.at(-1)!==route.provider)||route.origin&&e.direction!=='credit')throw new Error('WAVE_OWNER_ROUTE_DIRECTION');
  Object.assign(e,{purpose:route.purpose,missing:route.missing,provenance:'owner_route_and_statement',...(route.origin?{origin:route.origin}:{}),...(route.sourceRoute?{sourceRoute:route.sourceRoute}:{}),...(route.counterpartyProvider?{counterpartyProvider:route.counterpartyProvider}:{})});
 }
 // This is a known destination, not evidence of a native cash amount or handover date.
 for(const e of entries)if(e.purpose==='cash_fx'&&e.direction==='debit'&&e.intermediary&&e.provenance?.startsWith('owner_'))e.declaredDestination='cash';
 return policy;
}

/** Partition only after complete-history FIFO; cross-boundary transfers stay together. */
export function waveGraphScope(flow:WaveLineage,entries:WaveEntry[],values:unknown):WaveGraphScope|undefined{
 const policy=policySchema.parse(values??{}),history=policy.graphHistory;if(!history)return undefined;
 const legacy=new Set(history.legacyEntryIds),byId=new Map(entries.map(e=>[e.id,e]));
 const historicalLinkIds=flow.links.filter(l=>l.entryIds.some(id=>legacy.has(id))||l.entryIds.length>0&&l.entryIds.every(id=>{const date=byId.get(id)?.date;return !!date&&date<history.cutoff;})).map(l=>l.id);
 const configured=new Set([...history.legacyEntryIds,...policy.flowRoutes.map(r=>r.entryId)]);
 return {cutoff:history.cutoff,historicalLinkIds,unavailableOwnerEntries:[...configured].filter(id=>!byId.has(id)).length};
}
