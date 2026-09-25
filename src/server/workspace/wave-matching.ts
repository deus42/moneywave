import type {WaveAccount,WaveEntry,WaveRoute} from './waves';

const abs=(n:bigint)=>n<0n?-n:n;
const daysBetween=(from:string,to:string)=>(Date.parse(to)-Date.parse(from))/86400000;
const stop=new Set('переказ переказу переказом коштів рахунок рахунку картку картки поповнення власних money transfer received sent payment card account from revolut privatbank monobank erste wise готівки зняття зарахування'.split(' '));
const words=(text:string)=>new Set((text.normalize('NFKC').toLocaleLowerCase().match(/\p{L}{4,}/gu)??[]).filter(w=>!stop.has(w)));
const money=(e:WaveEntry)=>{
 const original=e.sourceMoney?{minor:abs(BigInt(e.sourceMoney.minor)),currency:e.sourceMoney.currency,source:true}:null;
 if(e.cashSignal&&original)return [original];
 return [{minor:abs(BigInt(e.amountMinor)),currency:e.currency,source:false},...(original?[original]:[])];
};
interface Candidate {route:WaveRoute;score:number}
function groupBy<T>(values:T[],key:(value:T)=>string){const groups=new Map<string,T[]>();for(const value of values){const id=key(value),list=groups.get(id)??[];list.push(value);groups.set(id,list);}return groups;}
function comparison(debits:WaveEntry[],credit:WaveEntry,split:boolean){
 const right=money(credit),currencies=[...new Set(right.map(v=>v.currency))];
 const native=[];let comparableNative=false;
 for(const currency of currencies){
  const options=debits.map(e=>money(e).filter(m=>m.currency===currency));
  if(options.some(values=>!values.length))continue;
  comparableNative=true;
  let totals=[{minor:0n,source:false}];
  for(const optionsForEntry of options)totals=totals.flatMap(total=>optionsForEntry.map(value=>({minor:total.minor+value.minor,source:total.source||value.source})));
  for(const sent of totals)for(const received of right.filter(m=>m.currency===currency)){
   if(sent.minor===0n||received.minor===0n)continue;
   const difference=sent.minor-received.minor;
   if(split?difference!==0n:abs(difference)*100n>sent.minor*2n)continue;
   native.push({difference,currency,estimated:false,source:sent.source||received.source,bps:Number(abs(difference)*10000n/sent.minor)});
  }
 }
 native.sort((a,b)=>a.bps-b.bps||Number(a.source)-Number(b.source));
 if(native.length)return native[0]!;
 if(comparableNative||split||debits.some(e=>e.reportMinor===null)||credit.reportMinor===null)return null;
 // Different native currencies alone do not supply an exchange rate.
 if(debits[0]!.currency===credit.currency)return null;
 const sent=debits.reduce((s,e)=>s+abs(BigInt(e.reportMinor!)),0n),received=abs(BigInt(credit.reportMinor));
 if(sent===0n||received===0n||abs(sent-received)*100n>sent*5n)return null;
 return {difference:sent-received,currency:'EUR',estimated:true,source:false,bps:Number(abs(sent-received)*10000n/sent)};
}
/** Presentation-only matching over complete history. Selection never writes a movement group. */
export function suggestWaveRoutes(entries:WaveEntry[],accounts:WaveAccount[],includeOutsidePeriod=false):{routes:WaveRoute[];omittedCandidates:number}{
 const accountMap=new Map(accounts.map(a=>[a.id,a]));
 const cashGroups=new Set(entries.filter(e=>e.groupId&&accountMap.get(e.accountId)?.type==='cash').map(e=>e.groupId));
 const eligible=entries.filter(e=>e.date&&e.transferLike&&!e.pending&&!e.sourceConflict&&!e.groupId&&accountMap.get(e.accountId)?.type!=='cash');
 const outgoing=[...eligible.filter(e=>e.direction==='debit'),...entries.filter(e=>e.date&&e.transferLike&&!e.sourceConflict&&e.groupId&&cashGroups.has(e.groupId)&&e.cashSignal==='withdrawal')],incoming=eligible.filter(e=>e.direction==='credit');
 const candidates:Candidate[]=[],cappedCredits=new Set<string>(),selectionBlocked=new Set<string>();
 const add=(debits:WaveEntry[],credit:WaveEntry)=>{
  const split=debits.length>1,c=comparison(debits,credit,split);if(!c)return;
  const days=daysBetween(debits.map(e=>e.date!).sort()[0]!,credit.date!),shared=debits.some(d=>[...words(d.description)].filter(w=>words(credit.description).has(w)).length>=2);
  const provider=accountMap.get(credit.accountId)?.provider;
  const providerHint=provider&&['revolut','wise','erste','monobank','privatbank'].includes(provider)&&debits.some(d=>new RegExp(`\\b${provider}\\b`,'i').test(d.description));
  const cash=debits.some(d=>d.cashSignal==='withdrawal')||credit.cashSignal==='deposit';
  const route:WaveRoute={id:`candidate:${debits.map(e=>e.id).sort().join(':')}:${credit.id}`,status:'hypothesis',entryIds:[...debits.map(e=>e.id),credit.id],evidence:null,via:cash?'cash':shared?'third_party':null,
   reasons:[split?'split_native_amount':c.estimated?'near_eur_value':c.difference===0n?'same_native_amount':'near_native_amount','near_dates',...(c.source?['original_operation_amount']:[]),...(shared?['shared_description']:[]),...(providerHint?['destination_provider']:[]),...(debits.some(e=>e.groupId)?['recorded_cash_withdrawal']:[])],
   days,differenceMinor:c.difference.toString(),comparisonCurrency:c.currency,estimated:c.estimated,costs:[],fx:null};
  const time=Math.abs(days),timeScore=time===0?600:time<=1?500:time<=3?300:time<=7?100:0;
  const score=(c.estimated?2500:c.difference===0n?7000:4500)+timeScore+(providerHint?600:0)+(shared?250:0)-c.bps-(split?200:0);
  candidates.push({route,score});
 };
 for(const credit of incoming){
  const pool=outgoing.filter(d=>d.accountId!==credit.accountId&&(!d.groupId||credit.cashSignal==='deposit')&&daysBetween(d.date!,credit.date!)>=-1&&daysBetween(d.date!,credit.date!)<=14);
  for(const debit of pool)add([debit],credit);
  // Split suggestions require a transfer boundary on the receiving side, not generic income.
  if(!['transfer_in','unlinked_transfer_in','fx_buy'].includes(credit.kind)&&!credit.cashSignal)continue;
  const splitPool=pool.filter(d=>!d.groupId&&Math.abs(daysBetween(d.date!,credit.date!))<=3&&['owner_draw','transfer_out','unlinked_transfer_out','fx_sell'].includes(d.kind));
  for(const sameAccount of groupBy(splitPool,e=>e.accountId).values()){
   if(sameAccount.length>18){cappedCredits.add(credit.id);selectionBlocked.add(credit.id);for(const debit of sameAccount)selectionBlocked.add(debit.id);continue;}
   for(let i=0;i<sameAccount.length;i++)for(let j=i+1;j<sameAccount.length;j++){
    const two=[sameAccount[i]!,sameAccount[j]!];
    if(Math.abs(daysBetween(two[0]!.date!,two[1]!.date!))>3)continue;
    add(two,credit);
    for(let k=j+1;k<sameAccount.length;k++){
     const three=[...two,sameAccount[k]!],dates=three.map(e=>e.date!).sort();
     if(daysBetween(dates[0]!,dates.at(-1)!)<=3)add(three,credit);
    }
   }
  }
 }
 const byEntry=new Map<string,Candidate[]>();
 for(const c of candidates)for(const id of c.route.entryIds){const list=byEntry.get(id)??[];list.push(c);byEntry.set(id,list);}
 for(const list of byEntry.values())list.sort((a,b)=>b.score-a.score||a.route.id.localeCompare(b.route.id));
 for(const c of candidates)c.route.suggested=!c.route.reasons.includes('recorded_cash_withdrawal')&&!c.route.entryIds.some(id=>selectionBlocked.has(id))&&c.route.entryIds.every(id=>{const ranked=byEntry.get(id)!;return ranked[0]===c&&(ranked.length===1||c.score-ranked[1]!.score>=150);});
 // Cap only after global competition; discarded candidates must still prevent false uniqueness.
 const routes:WaveRoute[]=[];let omittedCandidates=cappedCredits.size;
 const inPeriod=new Set(entries.filter(e=>e.inPeriod).map(e=>e.id));
 for(const list of groupBy(candidates,c=>c.route.entryIds.at(-1)!).values()){
  list.sort((a,b)=>b.score-a.score||a.route.id.localeCompare(b.route.id));
  routes.push(...list.slice(0,5).map(c=>c.route));omittedCandidates+=Math.max(0,list.length-5);
 }
 return {routes:routes.filter(r=>includeOutsidePeriod||r.entryIds.some(id=>inPeriod.has(id))),omittedCandidates};
}
