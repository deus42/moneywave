import type {WaveBalanceGap} from './wave-coverage';
import type {WaveAccount,WaveEntry,WaveRoute} from './waves';

export interface WaveRoot {id:string;kind:'salary'|'income'|'refund'|'loan_return'|'opening'|'unknown'|'external'|'advance'|'adjustment'|'investment'|'credit';label:string;accountId:string;entryIds:string[];date:string|null;currency:string;amountMinor:string;eurMinor:string|null;provenance:string;missing:string|null;inPeriod:boolean}
export interface WaveAllocation {rootId:string;minor:string;estimatedMinor?:string}
export interface WaveFlowLink {id:string;routeId:string;from:string;to:string;entryIds:string[];debitIds:string[];creditIds:string[];date:string|null;toDate:string|null;status:string;inPeriod:boolean;eurMinor:string|null;allocations:Array<{rootId:string;eurMinor:string|null}>;advance:boolean;costs:WaveRoute['costs']}
export interface WaveOpening {accountId:string;date:string;minor:string;source:string}
export interface WaveLineage {
 version:1;method:'full_history_fifo';roots:WaveRoot[];allocations:Record<string,WaveAllocation[]>;links:WaveFlowLink[];
 routes:Array<{id:string;from:string;to:string;status:string;linkIds:string[];entryIds:string[];eurMinor:string;unvalued:number;allocations:Array<{rootId:string;eurMinor:string}>}>;
 totals:{sentEurMinor:string;receivedEurMinor:string;sourceEurMinor:string;explicitFees:Array<{currency:string;minor:string}>;unvalued:number};
 coverage:{balanceGaps?:WaveBalanceGap[];undated:number;fundingGaps:number;unlinked:number;missingValuations:number;fifo:'accounting_convention'};
 repayments?:Array<{entryId:string;accountId:string;date:string;currency:string;minor:string;allocations:WaveAllocation[]}>;
}
const abs=(n:string|bigint)=>BigInt(n)<0n?-BigInt(n):BigInt(n);
/** Largest-remainder allocation. No floating point, including integers beyond JS precision. */
export function allocateMinor(total:bigint,weights:Array<{id:string;minor:bigint}>):Array<{id:string;minor:bigint}>{
 if(total<0n||weights.some(w=>w.minor<0n))throw new Error('WAVE_NEGATIVE_ALLOCATION');
 const merged=new Map<string,bigint>();for(const w of weights)merged.set(w.id,(merged.get(w.id)??0n)+w.minor);
 const positive=[...merged].filter(([,n])=>n>0n).sort(([a],[b])=>a.localeCompare(b)),sum=positive.reduce((n,[,w])=>n+w,0n);
 if(!sum){if(total)throw new Error('WAVE_ALLOCATION_WITHOUT_WEIGHT');return [];}
 const parts=positive.map(([id,w])=>({id,minor:total*w/sum,remainder:total*w%sum}));
 let remainder=total-parts.reduce((n,p)=>n+p.minor,0n);
 for(const p of [...parts].sort((a,b)=>a.remainder>b.remainder?-1:a.remainder<b.remainder?1:a.id.localeCompare(b.id))){if(!remainder)break;p.minor++;remainder--;}
 return parts.filter(p=>p.minor>0n).map(({id,minor})=>({id,minor}));
}
interface Lot {id:string;minor:bigint;offset?:bigint}
const merge=(lots:Lot[])=>{const m=new Map<string,bigint>();for(const l of lots)m.set(l.id,(m.get(l.id)??0n)+l.minor);return [...m].filter(([,n])=>n>0n).map(([id,minor])=>({id,minor}));};
function sliceLots(lots:Lot[],offset:bigint,length:bigint):Lot[]{const out:Lot[]=[];let skip=offset,left=length;for(const l of lots){if(skip>=l.minor){skip-=l.minor;continue;}const available=l.minor-skip,n=available<left?available:left;if(n)out.push({id:l.id,minor:n});left-=n;skip=0n;if(!left)break;}if(left)throw new Error('WAVE_SLICE_UNCOVERED');return out;}
/** Only accepted groups carry lineage. Every terminal debit still consumes its account queue. */
export function buildWaveLineage(entries:WaveEntry[],accounts:WaveAccount[],routes:WaveRoute[],range:{from:string;to:string},openings:WaveOpening[]=[],markCashEstimates=false):WaveLineage{
 const roots=new Map<string,WaveRoot>(),queues=new Map<string,Lot[]>(),entryLots=new Map<string,Lot[]>(),byId=new Map(entries.map(e=>[e.id,e]));
 const borrowed=new Map<string,bigint>();
 const repaidByEntry=new Map<string,bigint>();
 const neutral=new Set<string>();
 for(const r of routes.filter(r=>r.status==='confirmed')){
  const es=r.entryIds.map(id=>byId.get(id)).filter((e):e is WaveEntry=>!!e);
  if(!es.some(e=>e.purpose==='account_migration'))continue;
  if(es.length!==2||es.some(e=>e.purpose!=='account_migration'||e.accountId!==es[0]!.accountId||e.currency!==es[0]!.currency||e.date!==es[0]!.date)||es.reduce((n,e)=>n+BigInt(e.amountMinor),0n)!==0n)throw new Error('WAVE_MIGRATION_NOT_NEUTRAL');
  for(const e of es)neutral.add(e.id);
 }
 const dated=entries.filter(e=>e.date&&!e.pending&&!neutral.has(e.id)).sort((a,b)=>(a.occurredAt??a.date!).localeCompare(b.occurredAt??b.date!)||(a.sourceOrder??0)-(b.sourceOrder??0)||a.id.localeCompare(b.id));
 const accepted=routes.filter(r=>r.status==='confirmed'),byGroup=new Map(accepted.map(r=>[r.id,r])),groups=new Map<string,WaveEntry[]>(),membership=new Map<string,string>();
 for(const r of accepted){const es=r.entryIds.map(id=>byId.get(id)).filter((e):e is WaveEntry=>!!e?.date&&!e.pending&&!neutral.has(e.id));groups.set(r.id,es);for(const e of es){if(membership.has(e.id))throw new Error('WAVE_DUPLICATE_GROUP');membership.set(e.id,r.id);}}
 const key=(e:Pick<WaveEntry,'accountId'|'currency'>)=>e.accountId+':'+e.currency;
 const inRange=(date:string|null)=>!!date&&date>=range.from&&date<=range.to;
 const root=(e:WaveEntry,kind:WaveRoot['kind'],id=`root:${e.id}`,amount=abs(e.amountMinor),label?:string)=>{
  if(!roots.has(id))roots.set(id,{id,kind,label:label??(kind==='salary'?(e.origin??'Зарплата'):kind==='refund'?'Повернення':kind==='loan_return'?'Повернення позики':kind==='income'?'Дохід':kind==='unknown'?'Невідоме походження':kind==='advance'?'Аванс / компенсація':e.origin??'Зовнішнє джерело'),accountId:e.accountId,entryIds:[e.id],date:e.ownerDate??e.date,currency:e.currency,amountMinor:amount.toString(),eurMinor:e.reportMinor===null?null:abs(e.reportMinor).toString(),provenance:e.provenance??(kind==='unknown'?'coverage_gap':'statement'),missing:e.missing??null,inPeriod:inRange(e.date)});
  return id;
 };
 for(const o of openings){const a=accounts.find(a=>a.id===o.accountId);if(!a)continue;if(BigInt(o.minor)<0n&&o.source==='statement_credit_balance'){borrowed.set(key({accountId:a.id,currency:a.currency}),-BigInt(o.minor));continue;}if(BigInt(o.minor)<=0n)continue;const id=`opening:${a.id}:${a.currency}`;roots.set(id,{id,kind:'opening',label:'Початковий залишок',accountId:a.id,entryIds:[],date:o.date,currency:a.currency,amountMinor:o.minor,eurMinor:a.currency==='EUR'?o.minor:null,provenance:o.source,missing:null,inPeriod:inRange(o.date)});queues.set(key({accountId:a.id,currency:a.currency}),[{id,minor:BigInt(o.minor)}]);}
 const transit=new Map<string,{groupId:string;entry:WaveEntry}>();
 for(const e of dated){
  const k=key(e),queue=queues.get(k)??[];queues.set(k,queue);const amount=abs(e.amountMinor),groupId=membership.get(e.id),members=groupId?groups.get(groupId)!:[];
  if(e.direction==='credit'){
   let id:string;
   if(groupId&&members.some(d=>d.direction==='debit'&&d.legKind!=='explicit_fee')){id=`transit:${e.id}`;transit.set(id,{groupId,entry:e});}
   else {const kind=['account_adjustment','personal_settlement','one_off_unresolved'].includes(e.purpose??'')?'adjustment':e.purpose==='opening_balance'||(e.purpose==='own_transfer'&&!!e.origin)?'opening':['investment_return','investment_withdrawal','investment_contribution'].includes(e.purpose??'')?'investment':e.purpose==='loan_return'?'loan_return':e.kind==='business_income'?'salary':e.creditKind==='refund'?'refund':e.origin?'external':e.creditKind==='income'?'income':'unknown';id=root(e,kind,undefined,undefined,kind==='adjustment'?(e.purpose==='account_adjustment'?'Коригування рахунку':'Разові надходження'):undefined);}
   const lots=amount?[{id,minor:amount}]:[];
   const owed=borrowed.get(k)??0n,repaid=owed<amount?owed:amount;
   if(repaid){borrowed.set(k,owed-repaid);repaidByEntry.set(e.id,repaid);}
   if(amount>repaid)queue.push({id,minor:amount-repaid,offset:repaid});
   entryLots.set(e.id,lots.map(l=>({...l})));
  }else{
   let remaining=amount;const consumed:Lot[]=[];
   while(remaining&&queue.length){const lot=queue[0]!,n=lot.minor<remaining?lot.minor:remaining;consumed.push({id:lot.id,minor:n,offset:lot.offset??0n});remaining-=n;lot.minor-=n;lot.offset=(lot.offset??0n)+n;if(!lot.minor)queue.shift();}
   if(remaining){
    const credit=e.financing==='statement_credit',crypto=e.fundingBasis==='observed_crypto_debit',id=credit?`credit:${e.accountId}:${e.currency}`:crypto?`crypto-principal:${e.id}`:`gap:${e.accountId}:${e.id}`,previous=roots.get(id);
    const value=(credit||crypto)&&e.reportMinor!==null?(abs(e.reportMinor)*remaining/amount).toString():null;
    root(e,credit?'credit':crypto?'investment':'unknown',id,remaining,credit?'Кредитні кошти':crypto?e.origin??'Наявна криптопозиція':'Непокрите джерело');const r=roots.get(id)!;
    if(credit&&previous){r.amountMinor=(BigInt(r.amountMinor)+remaining).toString();r.entryIds.push(e.id);r.eurMinor=r.eurMinor!==null&&value!==null?(BigInt(r.eurMinor)+BigInt(value)).toString():null;}
    else r.eurMinor=value;
    r.provenance=credit?e.financingEvidence??'statement_negative_balance':crypto?'observed_crypto_debit':r.provenance;r.missing=credit?null:crypto?e.missing??null:'Залишку або попередніх операцій недостатньо для розподілу';
    if(credit)borrowed.set(k,(borrowed.get(k)??0n)+remaining);
    consumed.push({id,minor:remaining});
   }
   entryLots.set(e.id,consumed);
  }
 }
 // Resolve transfer placeholders only after all actual-date account queues have run.
 // This preserves a credit preceding its compensation without spending future money early.
 const cache=new Map<string,Lot[]>();
 const resolveLots=(lots:Lot[],path:Set<string>):Lot[]=>merge(lots.flatMap(l=>{
  const t=transit.get(l.id);if(!t)return [l];
  if(path.has(l.id)){const id=root(t.entry,'advance',`advance:${t.entry.id}`);roots.get(id)!.missing='Циклічна або неповна компенсація; походження не встановлено';return [{id,minor:l.minor}];}
  let basis=cache.get(l.id);
  if(!basis){
   const next=new Set(path);next.add(l.id);
   const debits=groups.get(t.groupId)!.filter(e=>e.direction==='debit'&&e.legKind!=='explicit_fee');
   const mixed=new Set(debits.map(e=>e.currency)).size>1;
   if(mixed&&debits.some(e=>e.reportMinor===null)){const id=root(t.entry,'unknown',`unpriced:${t.entry.id}`);basis=[{id,minor:abs(t.entry.amountMinor)}];}
   else basis=merge(debits.flatMap(d=>{const shares=resolveLots(entryLots.get(d.id)??[],next);return mixed?allocateMinor(abs(d.reportMinor!),shares):shares;}));
   if(!basis.length){const id=root(t.entry,'unknown',`unfunded:${t.entry.id}`);basis=[{id,minor:1n}];}
   if(markCashEstimates&&byGroup.get(t.groupId)?.evidence==='estimated_cash_proceeds')basis=basis.map(l=>{if(l.id.startsWith('estimated-root:'))return l;const r=roots.get(l.id);if(!r)throw Error('WAVE_ESTIMATE_ROOT_MISSING');const id=`estimated-root:${l.id}`;if(!roots.has(id))roots.set(id,{...r,id});return {...l,id};});
   const credits=groups.get(t.groupId)!.filter(e=>e.direction==='credit'&&e.currency===t.entry.currency).sort((a,b)=>(a.occurredAt??a.date!).localeCompare(b.occurredAt??b.date!)||(a.sourceOrder??0)-(b.sourceOrder??0)||a.id.localeCompare(b.id));
   const total=credits.reduce((n,e)=>n+abs(e.amountMinor),0n),offset=credits.slice(0,credits.findIndex(e=>e.id===t.entry.id)).reduce((n,e)=>n+abs(e.amountMinor),0n);
   const ordered=allocateMinor(total,basis).sort((a,b)=>(roots.get(a.id)?.date??'').localeCompare(roots.get(b.id)?.date??'')||a.id.localeCompare(b.id));
   basis=sliceLots(ordered,offset,abs(t.entry.amountMinor));cache.set(l.id,basis);
  }
  return sliceLots(basis,l.offset??0n,l.minor);
 }));
 const allocations:Record<string,WaveAllocation[]>={};
 for(const e of dated)allocations[e.id]=resolveLots(entryLots.get(e.id)??[],new Set()).map(l=>({rootId:l.id,minor:l.minor.toString()}));
 const repayments=[...repaidByEntry].map(([entryId,minor])=>{const e=byId.get(entryId)!;return {entryId,accountId:e.accountId,date:e.date!,currency:e.currency,minor:minor.toString(),allocations:resolveLots(sliceLots(entryLots.get(entryId)??[],0n,minor),new Set()).map(l=>({rootId:l.id,minor:l.minor.toString()}))};});
 const links:WaveFlowLink[]=[];
 const shares=(e:WaveEntry)=>e.reportMinor===null?(allocations[e.id]??[]).map(a=>({rootId:a.rootId,eurMinor:null})):allocateMinor(abs(e.reportMinor),(allocations[e.id]??[]).map(a=>({id:a.rootId,minor:BigInt(a.minor)}))).map(a=>({rootId:a.id,eurMinor:a.minor.toString()}));
 for(const r of accepted){
  // Captured forwarding inside a crypto position carries FIFO but is not a second crypto contribution.
  if(r.evidence==='owner_crypto_internal')continue;
  const es=groups.get(r.id)!,ds=es.filter(e=>e.direction==='debit'&&e.legKind!=='explicit_fee'),cs=es.filter(e=>e.direction==='credit');
  const advance=ds.length>0&&cs.some(c=>ds.some(d=>d.date!>c.date!));
  const push=(e:WaveEntry,from:string,to:string,ids:string[],debitIds:string[],creditIds:string[])=>links.push({id:`flow:${r.id}:${e.id}`,routeId:r.id,from,to,entryIds:ids,debitIds,creditIds,date:ds.map(d=>d.date!).sort()[0]??e.date,toDate:cs.map(c=>c.date!).sort().at(-1)??e.date,status:r.estimated?'owner_estimate':r.evidence?.startsWith('owner_')?'owner_confirmed':'confirmed',inPeriod:ids.some(id=>inRange(byId.get(id)?.date??null)),eurMinor:e.reportMinor===null?null:abs(e.reportMinor).toString(),allocations:shares(e),advance,costs:r.costs});
  if(ds.length===1&&cs.length){for(const c of cs)push(c,ds[0]!.accountId,c.accountId,[ds[0]!.id,c.id],[ds[0]!.id],[c.id]);}
  else if(ds.length&&cs.length){const junction=`junction:${r.id}`;for(const d of ds)push(d,d.accountId,junction,es.map(e=>e.id),[d.id],[]);for(const c of cs)push(c,junction,c.accountId,es.map(e=>e.id),[],[c.id]);}
  else for(const e of es){if(e.legKind==='explicit_fee')continue;push(e,e.direction==='credit'?`source:${r.id}`:e.accountId,e.direction==='credit'?e.accountId:`unknown:${r.id}`,es.map(e=>e.id),ds.map(d=>d.id),cs.map(c=>c.id));}
 }
 const knownProviderAccount=(provider:string)=>{const matches=accounts.filter(a=>a.provider===provider);return matches.length===1?matches[0]!.id:`boundary:${provider}`;};
 for(const e of dated){if(membership.has(e.id)||e.presentation==='account_detail')continue;if(e.direction==='debit'&&!e.transferLike)continue;const id=`entry:${e.id}`,a=allocations[e.id]??[],from=e.direction==='credit'?(e.counterpartyAccountId??(e.counterpartyProvider?knownProviderAccount(e.counterpartyProvider):`source:${a[0]?.rootId??id}`)):e.accountId,to=e.direction==='credit'?e.accountId:e.counterpartyAccountId??(e.counterpartyProvider?knownProviderAccount(e.counterpartyProvider):`unknown:${id}`);
  const includedFee=['statement_payee','confirmed_payee_history'].includes(e.provenance??'')&&e.direction==='debit'&&e.currency==='EUR'&&e.explicitFee?.currency==='EUR'?BigInt(e.explicitFee.minor):0n;
  const principal=e.reportMinor===null?null:abs(e.reportMinor)-includedFee;
  if(principal!==null&&principal<0n)throw new Error('WAVE_FEE_EXCEEDS_TRANSFER');
  const linkShares=principal===null?shares(e):includedFee?allocateMinor(principal,a.map(x=>({id:x.rootId,minor:BigInt(x.minor)}))).map(x=>({rootId:x.id,eurMinor:x.minor.toString()})):shares(e);
  links.push({id:`flow:${id}`,routeId:id,from,to,entryIds:[e.id],debitIds:e.direction==='debit'?[e.id]:[],creditIds:e.direction==='credit'?[e.id]:[],date:e.date,toDate:e.date,status:e.provenance==='statement_payee'?'statement_destination':e.provenance==='confirmed_payee_history'?'historical_destination':e.origin||e.counterpartyProvider?'owner_confirmed':e.kind==='business_income'||e.creditKind==='income'?'source':'unlinked',inPeriod:inRange(e.date),eurMinor:principal?.toString()??null,allocations:linkShares,advance:false,costs:e.explicitFee?[{method:'explicit_statement_fee',...e.explicitFee,...(e.date?{date:e.date}:{})}]:[]});
 }
 const usedRoots=new Set(Object.values(allocations).flat().map(a=>a.rootId)),visibleRoots=new Set(links.filter(l=>l.inPeriod).flatMap(l=>l.allocations.map(a=>a.rootId)));
 const aggregate=new Map<string,WaveLineage['routes'][number]>();
 for(const l of links.filter(l=>l.inPeriod)){
  const semantic=(id:string)=>id.startsWith('source:root:')?`origin:${roots.get(id.slice(7))?.kind??'unknown'}:${byId.get(l.creditIds[0]??'')?.origin??''}`:id.startsWith('unknown:')?'unknown:recipient':id.startsWith('source:')?'unknown:source':id;
  const from=semantic(l.from),to=semantic(l.to),id=JSON.stringify([from,to,l.status]),a=aggregate.get(id)??{id:`aggregate:${id}`,from,to,status:l.status,linkIds:[],entryIds:[],eurMinor:'0',unvalued:0,allocations:[]};
  a.linkIds.push(l.id);a.entryIds=[...new Set([...a.entryIds,...l.entryIds])];if(l.eurMinor!==null)a.eurMinor=(BigInt(a.eurMinor)+BigInt(l.eurMinor)).toString();else a.unvalued++;
  for(const s of l.allocations){const found=a.allocations.find(x=>x.rootId===s.rootId);if(found)found.eurMinor=(BigInt(found.eurMinor)+BigInt(s.eurMinor??0)).toString();else a.allocations.push({rootId:s.rootId,eurMinor:s.eurMinor??'0'});}aggregate.set(id,a);
 }
 const movementEntries=new Set(links.filter(l=>l.inPeriod).flatMap(l=>l.entryIds)),periodEntries=dated.filter(e=>inRange(e.date)&&movementEntries.has(e.id)),sum=(direction:string)=>periodEntries.filter(e=>e.direction===direction).reduce((n,e)=>n+(e.reportMinor===null?0n:abs(e.reportMinor)),0n).toString();
 const feeTotals=new Map<string,bigint>();for(const [id,es] of groups){for(const c of byGroup.get(id)!.costs){if(c.method!=='explicit_statement_fee')continue;const feeLegs=es.filter(e=>e.direction==='debit'&&(e.legKind==='explicit_fee'||e.kind==='explicit_fee')&&e.currency===c.currency&&abs(e.amountMinor)===abs(c.minor));const feeDate=c.date??(feeLegs.length===1?feeLegs[0]!.date:es.filter(e=>e.direction==='debit'&&e.currency===c.currency).map(e=>e.date).sort()[0]);if(inRange(feeDate??null))feeTotals.set(c.currency,(feeTotals.get(c.currency)??0n)+abs(c.minor));}}
 for(const e of dated)if(inRange(e.date)&&!membership.has(e.id)&&e.explicitFee)feeTotals.set(e.explicitFee.currency,(feeTotals.get(e.explicitFee.currency)??0n)+abs(e.explicitFee.minor));
 return {version:1,method:'full_history_fifo',repayments,roots:[...roots.values()].filter(r=>usedRoots.has(r.id)).map(r=>({...r,inPeriod:r.inPeriod||visibleRoots.has(r.id)})).sort((a,b)=>(b.date??'').localeCompare(a.date??'')||a.id.localeCompare(b.id)),allocations,links,routes:[...aggregate.values()],totals:{sentEurMinor:sum('debit'),receivedEurMinor:sum('credit'),sourceEurMinor:[...roots.values()].filter(r=>!['opening','unknown','advance','loan_return','refund','adjustment','investment','credit'].includes(r.kind)&&inRange(r.date)).reduce((n,r)=>n+BigInt(r.eurMinor??0),0n).toString(),explicitFees:[...feeTotals].map(([currency,minor])=>({currency,minor:minor.toString()})),unvalued:periodEntries.filter(e=>e.reportMinor===null).length},coverage:{undated:entries.filter(e=>!e.date).length,fundingGaps:[...roots.values()].filter(r=>r.id.startsWith('gap:')).length,unlinked:links.filter(l=>l.status==='unlinked'&&l.inPeriod).length,missingValuations:periodEntries.filter(e=>e.reportMinor===null).length,fifo:'accounting_convention'}};
}
