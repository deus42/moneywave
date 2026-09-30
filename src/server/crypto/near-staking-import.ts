import {z} from 'zod';
import {nearSha} from './near-import';
import type {NearLedger} from '../workspace/near-ledger';

const decimal=z.string().regex(/^-?\d+\.\d{2}$/u);
const row=z.object({epoch:z.string().regex(/^\d+$/u),epochDate:z.string().regex(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/u),stakedBalance:decimal,unstakedBalance:decimal,rewards:decimal});
const capture=z.object({sourceUrl:z.url(),pool:z.string().min(2),capturedAt:z.iso.datetime(),precision:z.literal(2),pages:z.array(z.object({page:z.string(),rows:z.array(row)})).min(1)});

/** Convert the explorer's rendered local minute using its captured browser time zone. */
export function stakingSourceTime(value:string,timeZone:string){
 const format=new Intl.DateTimeFormat('en-CA',{timeZone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 const wanted=Date.parse(value.replace(' ','T')+':00Z');let candidate=wanted;
 for(let i=0;i<3;i++){
  const parts=Object.fromEntries(format.formatToParts(candidate).map(p=>[p.type,p.value]));
  const rendered=Date.parse(`${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:00Z`);
  if(rendered===wanted)return new Date(candidate).toISOString();
  candidate+=wanted-rendered;
 }
 throw new Error('NEAR_STAKING_TIME_INVALID');
}

/** Source rows are epoch-end balances, not individual transactions or epoch-start state. */
export function parseStakingPages(bytes:Buffer,account:string,timeZone:string):NonNullable<NearLedger['stakingHistory']>['observations']{
 const data=capture.parse(JSON.parse(bytes.toString())),url=new URL(data.sourceUrl);
 if(url.protocol!=='https:'||url.hostname!=='near-staking.com'||url.pathname!==`/user/${account}`)throw new Error('NEAR_STAKING_ACCOUNT_MISMATCH');
 let count=0,total:number|undefined;
 for(const page of data.pages){
  const m=/^(\d+)-(\d+) of (\d+)$/u.exec(page.page);
  if(!m||Number(m[1])!==count+1||Number(m[2])-count!==page.rows.length||(total!==undefined&&total!==Number(m[3])))throw new Error('NEAR_STAKING_PAGE_GAP');
  count=Number(m[2]);total=Number(m[3]);
 }
 if(count!==total)throw new Error('NEAR_STAKING_PAGE_GAP');
 const rows=data.pages.flatMap(p=>p.rows).sort((a,b)=>BigInt(a.epoch)<BigInt(b.epoch)?-1:1),evidenceSha256=nearSha(bytes);
 return rows.map((r,i)=>{
  const start=BigInt(r.epoch),end=i+1<rows.length?BigInt(rows[i+1].epoch):start+43200n;
  if(end-start<43200n||end-start>43210n)throw new Error('NEAR_STAKING_EPOCH_GAP');
  const at=stakingSourceTime(r.epochDate,timeZone);
  if(at>data.capturedAt||(i&&at<=stakingSourceTime(rows[i-1].epochDate,timeZone)))throw new Error('NEAR_STAKING_TIME_INVALID');
  return {pool:data.pool,epoch:r.epoch,endBlock:String(end),at,staked:r.stakedBalance,unstaked:r.unstakedBalance,reward:r.rewards,evidenceSha256};
 });
}

type StakingObservation=NonNullable<NearLedger['stakingHistory']>['observations'][number];
/** A later capture may repeat recent epochs of an earlier one. A repeated epoch must match in time, end block,
    balances and reward; it is kept once, with the evidence of the capture listed first. Any difference fails closed. */
export function mergeStakingObservations(captures:StakingObservation[][]):StakingObservation[]{
 const merged=new Map<string,StakingObservation>();
 for(const observation of captures.flat()){
  const key=observation.pool+':'+observation.epoch,prior=merged.get(key);
  if(!prior){merged.set(key,observation);continue;}
  if((['at','endBlock','staked','unstaked','reward'] as const).some(field=>prior[field]!==observation[field]))throw new Error('NEAR_STAKING_SOURCE_CONFLICT');
 }
 return [...merged.values()];
}
