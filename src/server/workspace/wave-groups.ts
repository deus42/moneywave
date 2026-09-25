import {createHash} from 'node:crypto';
import type {WaveEntry,WaveRoute} from './waves';

export interface WaveConnection {fromRouteId:string;toRouteId:string;accountId:string;currency:string;days:number;kind:'account_activity'|'repeated_path'|'possible_fx_source'}
export interface WaveContinuation {waveId:string;accountId:string;currency:string;direction:'before'|'after';days:number;possible?:boolean}
export interface WaveGroup {id:string;routeIds:string[];entryIds:string[];from:string|null;to:string|null;connections?:WaveConnection[];continuations?:WaveContinuation[]}
interface Item {route:WaveRoute;entries:WaveEntry[];from:string|null;to:string|null;eligible:boolean;path:string}
const days=(from:string,to:string)=>(Date.parse(to)-Date.parse(from))/86400000;
const side=(entries:WaveEntry[],direction:'debit'|'credit')=>entries.filter(e=>e.direction===direction&&e.legKind!=='explicit_fee');
const identity=(e:WaveEntry)=>`${e.accountId}:${e.currency}`;
/** Activity continuity, not an allocation of pooled funds or an inferred missing transfer. */
export function groupWaveRoutes(routes:WaveRoute[],entries:WaveEntry[]):WaveGroup[]{
 const byEntry=new Map(entries.map(e=>[e.id,e]));
 const covered=new Set(routes.filter(r=>r.suggested).flatMap(r=>r.entryIds));
 const items:Item[]=routes.filter(r=>r.status==='confirmed'||r.suggested||r.status==='unlinked'&&!r.entryIds.some(id=>covered.has(id))).flatMap(route=>{
  const rows=route.entryIds.map(id=>byEntry.get(id)!);
  if(rows.some(e=>e.pending))return [];
  const dates=rows.flatMap(e=>e.date?[e.date]:[]).sort(),debits=side(rows,'debit'),credits=side(rows,'credit');
  const path=debits.length&&credits.length?[debits,credits].map(side=>[...new Set(side.map(identity))].sort().join('|')).join('→'):'';
  return [{route,entries:rows,from:dates[0]??null,to:dates.at(-1)??null,path,eligible:rows.every(e=>e.date&&!e.sourceConflict)}];
 }).sort((a,b)=>(a.from??'').localeCompare(b.from??'')||a.route.id.localeCompare(b.route.id));
 const parents=items.map((_,i)=>i),root=(i:number):number=>parents[i]===i?i:parents[i]=root(parents[i]!);
 const links:WaveConnection[]=[],future:WaveConnection[]=[];
 const join=(a:number,b:number,link:WaveConnection)=>{parents[root(b)]=root(a);links.push(link);};
 for(let i=0;i<items.length;i++){
  const left=items[i]!;if(!left.eligible)continue;
  for(let j=i+1;j<items.length;j++){
   const right=items[j]!;if(!right.eligible)continue;
   if(left.path&&left.path===right.path&&days(left.from!,right.to!)<=3){
    const e=side(left.entries,'debit')[0]!;join(i,j,{fromRouteId:left.route.id,toRouteId:right.route.id,accountId:e.accountId,currency:e.currency,days:days(left.from!,right.from!),kind:'repeated_path'});
   }
  }
  for(const credit of side(left.entries,'credit')){
   const candidates=items.flatMap((right,j)=>right.eligible&&j!==i?side(right.entries,'debit').filter(d=>identity(d)===identity(credit)&&d.date!>=credit.date!).map(debit=>({right,j,debit,gap:days(credit.date!,debit.date!)})):[]);
   for(const {right,j,gap} of candidates){
    const link:WaveConnection={fromRouteId:left.route.id,toRouteId:right.route.id,accountId:credit.accountId,currency:credit.currency,days:gap,kind:'account_activity'};
    if(gap<=14)join(i,j,link);else future.push(link);
   }
  }
 }
 for(let i=0;i<items.length;i++){
  const item=items[i]!;if(!item.eligible||item.route.sourceCandidates?.length!==1)continue;
  const hint=item.route.sourceCandidates[0]!;
  for(let j=0;j<items.length;j++){
   const previous=items[j]!;if(i===j||!previous.eligible||!previous.route.entryIds.some(id=>hint.entryIds.includes(id)))continue;
   const link:WaveConnection={fromRouteId:previous.route.id,toRouteId:item.route.id,accountId:hint.accountId,currency:previous.entries.find(e=>hint.entryIds.includes(e.id))!.currency,days:hint.days,kind:'possible_fx_source'};
   if(hint.days<=14)join(j,i,link);else future.push(link);
  }
 }
 const bundles=new Map<number,Item[]>();for(let i=0;i<items.length;i++){const id=root(i),list=bundles.get(id)??[];list.push(items[i]!);bundles.set(id,list);}
 const waves=[...bundles.values()].map(members=>{
  const routeIds=members.map(m=>m.route.id),entryIds=[...new Set(members.flatMap(m=>m.route.entryIds))],dates=members.flatMap(m=>[m.from,m.to]).filter((d):d is string=>d!==null).sort();
  return {id:routeIds.length===1?routeIds[0]!: `wave:${createHash('sha256').update(JSON.stringify([...routeIds].sort())).digest('hex').slice(0,24)}`,routeIds,entryIds,from:dates[0]??null,to:dates.at(-1)??null,connections:links.filter(l=>routeIds.includes(l.fromRouteId)&&routeIds.includes(l.toRouteId)),continuations:[] as WaveContinuation[]};
 });
 const homes=new Map(waves.flatMap(w=>w.routeIds.map(id=>[id,w] as const)));
 const external=future.filter(l=>homes.get(l.fromRouteId)!==homes.get(l.toRouteId));
 for(const link of external){
  if(link.kind!=='possible_fx_source'&&external.some(other=>other.kind===link.kind&&homes.get(other.fromRouteId)===homes.get(link.fromRouteId)&&other.accountId===link.accountId&&other.currency===link.currency&&other.days<link.days))continue;
  const from=homes.get(link.fromRouteId)!,to=homes.get(link.toRouteId)!;if(from===to)continue;
  const add=(a:typeof from,b:typeof to,direction:WaveContinuation['direction'])=>{
   const previous=a.continuations.find(c=>c.waveId===b.id&&c.accountId===link.accountId&&c.currency===link.currency&&c.direction===direction);
   if(previous){previous.days=Math.min(previous.days,link.days);previous.possible=Boolean(previous.possible)&&link.kind==='possible_fx_source';}
   else a.continuations.push({waveId:b.id,accountId:link.accountId,currency:link.currency,direction,days:link.days,...(link.kind==='possible_fx_source'?{possible:true}:{})});
  };
  add(from,to,'after');add(to,from,'before');
 }
 return waves.sort((a,b)=>(b.to??'').localeCompare(a.to??'')||a.id.localeCompare(b.id));
}
