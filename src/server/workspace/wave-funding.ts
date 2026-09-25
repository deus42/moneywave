import type {WaveAccount,WaveEntry,WaveRoute} from './waves';
const days=(from:string,to:string)=>(Date.parse(to)-Date.parse(from))/86400000;
/** Local account hypothesis only. No missing debit, FIFO allocation, or financial mutation. */
export function attachWaveFundingCandidates(routes:WaveRoute[],entries:WaveEntry[],accounts:WaveAccount[]):void {
 const byEntry=new Map(entries.map(e=>[e.id,e])),byAccount=new Map(accounts.map(a=>[a.id,a]));
 for(const route of routes){
  if(route.status!=='confirmed'||route.evidence!=='provider_fx_description'||!route.fx)continue;
  const rows=route.entryIds.map(id=>byEntry.get(id)!);
  if(rows.some(e=>e.direction==='debit'&&e.legKind!=='explicit_fee')||rows.some(e=>e.sourceConflict||!e.date))continue;
  const credit=rows.find(e=>e.direction==='credit'),owner=credit&&byAccount.get(credit.accountId);
  if(!credit||owner?.scope!=='SOLE_PROPRIETOR')continue;
  route.sourceCandidates=accounts.filter(a=>a.id!==owner.id&&a.provider===owner.provider&&a.scope===owner.scope&&a.currency===route.fx!.soldCurrency).flatMap(account=>{
   const previous=entries.filter(e=>e.accountId===account.id&&e.direction==='credit'&&e.kind==='business_income'&&e.creditKind==='income'&&e.currency===route.fx!.soldCurrency&&!e.sourceConflict&&!e.pending&&e.date&&days(e.date,credit.date!)>=0&&days(e.date,credit.date!)<=62);
   const date=previous.map(e=>e.date!).sort().at(-1);if(!date)return [];
   return [{accountId:account.id,entryIds:previous.filter(e=>e.date===date).map(e=>e.id).sort(),days:days(date,credit.date!)}];
  }).sort((a,b)=>a.accountId.localeCompare(b.accountId));
 }
}
