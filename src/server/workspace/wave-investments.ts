import Decimal from 'decimal.js';
import type {WorkspaceReport} from './model';
import type {WaveAccount,WaveEntry} from './waves';
import {nearMarketValue} from './near-ledger';
import type {NearEvent} from './near-ledger';
import {z} from 'zod';
const Exact=Decimal.clone({precision:80});
const nearPolicySchema=z.object({exchangePeers:z.array(z.string()).default([]),assets:z.array(z.object({id:z.string(),symbol:z.string(),decimals:z.number().int().min(0).max(24)})).default([]),fundingSources:z.array(z.string()).default([]),fundingCohorts:z.array(z.object({from:z.iso.date(),to:z.iso.date(),peer:z.string(),origin:z.string(),via:z.array(z.string())})).default([])});
export interface InvestmentWaveDetail {event:NearEvent;role:'failed'|'transaction_evidence'|'staking'|'internal_position'|'external_transfer'|'unclassified_token';entryId:string|null;marketEurMinor:string|null;valuationBasis:string|null}
export function investmentWaveEvidence(report:WorkspaceReport,range:{from:string;to:string},today:string,nearPolicy?:Record<string,unknown>){
 const accounts:WaveAccount[]=[],entries:WaveEntry[]=[],coverage:Array<{kind:string;from:string;to:string;records:number;flows:number;status:string}>=[];
 const details:InvestmentWaveDetail[]=[];
 const entry=(id:string,accountId:string,date:string,minor:string,currency:string,eur:string|null,description:string,source:string,row:number):WaveEntry=>({id,accountId,date,occurredAt:date+'T00:00:00',amountMinor:minor,currency,reportMinor:eur,direction:BigInt(minor)<0n?'debit':'credit',kind:'unlinked_transfer',description,groupId:null,groupStatus:null,evidence:null,legKind:null,sources:[{parser:source,row}],sourceOrder:row,sourceMoney:null,sourceConflict:false,cashSignal:null,transferLike:true,inPeriod:date>=range.from&&date<=range.to,provenance:'statement',missing:'Банківська сторона не зіставлена'});
 const b=report.brokerage;
 if(b){
  const accountId=`broker:${b.accountKey}`;accounts.push({id:accountId,name:'IBKR',provider:'ibkr',currency:'USD',type:'brokerage',scope:'PERSONAL'});
  if(b.statistics.beginningNav>0&&b.start<=today)entries.push({...entry(`broker-opening:${b.sourceSha256}`,accountId,b.start,String(b.statistics.beginningNav),'USD',null,'Початковий NAV IBKR','IBKR PortfolioAnalyst',0),kind:'opening_balance',purpose:'opening_balance',origin:'Початковий капітал IBKR',presentation:'account_detail',transferLike:false,missing:undefined});
  for(const [i,f] of (b.cashFlows??[]).entries()){if(f.date>today||f.amountMinor===0)continue;const fx=b.fx.rates.filter(r=>r.date<=f.date&&Date.parse(f.date)-Date.parse(r.date)<=7*86400000).sort((a,b)=>a.date.localeCompare(b.date)).at(-1),eur=fx?new Exact(f.amountMinor).div(fx.usdPerEur).toFixed(0):null;entries.push({...entry(`broker-flow:${b.sourceSha256}:${i}`,accountId,f.date,String(f.amountMinor),'USD',eur,f.amountMinor>0?'Внесення в IBKR':'Виведення з IBKR','IBKR PortfolioAnalyst',i+1),sources:[{parser:'IBKR PortfolioAnalyst',row:i+1,sha256:b.sourceSha256,reference:'cashFlows'}]});}
  // This queue represents portfolio value, not the broker's cash subaccount.
  // The observed NAV bridge captures performance once without inventing deposits.
  let priorNav=BigInt(b.statistics.beginningNav),priorDate=b.start;
  for(const [i,o] of b.observations.filter(o=>o.source==='statement'&&o.date<=b.end).entries()){
   if(o.date>today)break;
   const flows=(b.cashFlows??[]).filter(f=>(i===0?f.date>=priorDate:f.date>priorDate)&&f.date<=o.date).reduce((n,f)=>n+BigInt(f.amountMinor),0n);
   const result=BigInt(o.nav)-priorNav-flows;
   if(result){const fx=b.fx.rates.filter(r=>r.date<=o.date&&Date.parse(o.date)-Date.parse(r.date)<=7*86400000).at(-1);entries.push({...entry(`broker-result:${b.sourceSha256}:${o.date}`,accountId,o.date,result.toString(),'USD',fx?new Exact(result.toString()).div(fx.usdPerEur).toFixed(0):null,'Результат портфеля IBKR за інтервал спостережень','IBKR NAV bridge',i+1),occurredAt:o.date+'T23:59:59',kind:'portfolio_result',purpose:'investment_return',origin:'Результат IBKR',provenance:'statement_nav_bridge',presentation:'account_detail',transferLike:false,missing:undefined,sources:[{parser:'IBKR NAV bridge',row:i+1,sha256:b.sourceSha256,reference:`${priorDate}/${o.date}`} ]});}
   priorNav=BigInt(o.nav);priorDate=o.date;
  }
  coverage.push({kind:'IBKR',from:b.start,to:b.end,records:b.observations.length,flows:b.cashFlows?.length??0,status:'bank_counterparts_missing'});
 }
 const n=report.nearLedger;
 if(n){
  const policy=nearPolicySchema.parse(nearPolicy??{}),exchangePeers=new Set(policy.exchangePeers);
  const accountId=`near:${n.account}`,pools=new Set([...n.events.filter(e=>e.kind==='staking').map(e=>e.to),...(n.stakingHistory?.observations??[]).map(p=>p.pool)]);accounts.push({id:accountId,name:'NEAR · власна криптопозиція',provider:'near',currency:'NEAR',type:'crypto',scope:'PERSONAL'});
  const transactions=new Map(n.events.filter(e=>e.kind==='transaction').map(e=>[e.id,e]));
  const internalMethods=new Set(['collect_rewards','storage_deposit','storage_withdraw','deposit','register_token','sale_deposit_in_token','sale_claim_out_tokens','bet','nft_mint','nft_buy','nft_approve','create_account','stake','deposit_and_stake','withdraw_all','add_liquidity','add_simple_pool','unwrap','close','set','grant_write_permission','request_execution']);
  const receiptActivityMethods=new Set([...internalMethods,'claim','add_proposal']);
  const external=n.events.filter(e=>{
   if(e.kind!=='receipt'||e.status!=='success'||e.from===e.to||e.from==='system'||e.to==='system'||pools.has(e.from)||pools.has(e.to)||e.from==='wrap.near'||e.to==='wrap.near'||!new Exact(e.quantity).gt(0)||(e.from!==n.account&&e.to!==n.account))return false;
   // Receipts of the owner's contract calls are internal investment activity,
   // including collateral refunds, liquidity, NFT and storage movements.
   // Their parent transaction distinguishes them from external wallet funding.
   const parent=transactions.get(e.transaction);
   // Generic multisig confirm/execute wrappers can contain a real withdrawal.
   // Keep those unless the more specific receipt/staking evidence excludes them.
   return !parent||!internalMethods.has(parent.method.toLowerCase());
  });
  for(const [i,e] of external.entries()){const date=e.at.slice(0,10);if(date>today)continue;const q=new Exact(e.quantity).mul(e.to===n.account?1:-1),value=nearMarketValue(n,date,q.toFixed());entries.push({...entry(`near-receipt:${e.id}`,accountId,date,q.mul('1e24').toFixed(0),'NEAR',value?.eurMinor??null,`NEAR · ${e.method} · ${e.from} → ${e.to}`,'NearBlocks receipt',i+1),occurredAt:e.at,sources:[{parser:'NearBlocks receipt',row:i+1,id:e.id,reference:e.transaction}]});}
  for(const e of entries.filter(e=>e.accountId===accountId)){
   const receipt=n.events.find(r=>r.kind==='receipt'&&r.id===e.sources[0]?.id)!;
   e.valuationBasis=e.reportMinor===null?'missing_daily_price':'daily_market';
   // A multisig wrapper can hide the specific action at the transaction layer.
   // Keep the native debit in FIFO; only its contract classification changes.
   if(e.direction==='debit'&&receiptActivityMethods.has(receipt.method.toLowerCase())&&!exchangePeers.has(receipt.to)){
    Object.assign(e,{kind:'investment_activity',purpose:'investment_activity',provenance:'chain_contract_activity',presentation:'account_detail',transferLike:false,missing:undefined});
    continue;
   }
   if(exchangePeers.has(e.direction==='credit'?receipt.from:receipt.to)){e.counterpartyProvider='binance';e.missing='Операція мережі відома; біржове виконання та комісія поза покриттям';}
   const cohorts=policy.fundingCohorts.filter(c=>e.direction==='credit'&&receipt.from===c.peer&&e.date!>=c.from&&e.date!<=c.to);
   if(cohorts.length>1)throw new Error('WAVE_NEAR_COHORT_CONFLICT');
   if(cohorts.length===1){e.origin=cohorts[0]!.origin;e.sourceRoute=cohorts[0]!.via;e.purpose='investment_contribution';e.provenance='owner_route_and_chain';e.missing='Джерело підтверджене; денна оцінка NEAR не є сумою банківського переказу';}
   if(e.direction==='credit'&&!e.origin&&!e.counterpartyProvider&&policy.fundingSources.length===2&&policy.fundingSources.some(s=>/privat/iu.test(s))&&policy.fundingSources.some(s=>/ibkr/iu.test(s))){
    e.origin='Приват (старий баланс) або IBKR';e.purpose='investment_contribution';e.provenance='owner_source_constraint';
    e.missing='Клас джерела підтверджений власником; конкретний банківський переказ і біржове виконання не зіставлені';
   }
  }
  // Every fungible-token event remains inspectable. Only identified quantities
  // enter asset queues; mint/burn layers never duplicate native wrap principal.
  for(const [i,e] of n.events.entries()){
   if(e.kind!=='token'||e.status!=='success'||e.at.slice(0,10)>today||e.from===e.to||!new Exact(e.quantity).gt(0)||['MINT','BURN'].includes(e.method.toUpperCase()))continue;
   const token=policy.assets.find(a=>a.id===e.asset);if(!token)continue;
   if(e.from!==n.account&&e.to!==n.account)continue;
   const date=e.at.slice(0,10),incoming=e.to===n.account,q=new Exact(e.quantity).mul(incoming?1:-1),minor=q.mul(new Exact(10).pow(token.decimals));
   if(!minor.isInteger())throw new Error('WAVE_TOKEN_PRECISION_CONFLICT');
   // EUR/USDT is observed. USDC is not assumed to equal either USD or USDT.
   const price=token.symbol==='USDT'?n.prices.find(p=>p.date===date):undefined;
   const eur=e.asset==='wrap.near'?nearMarketValue(n,date,q.toFixed())?.eurMinor??null:price?q.div(price.eurUsdt).mul(100).toFixed(0):null,peer=incoming?e.from:e.to,isExchange=exchangePeers.has(peer);
   entries.push({...entry(`near-token:${e.id}`,accountId,date,minor.toFixed(0),token.symbol,eur,`${token.symbol} · ${e.method}`,'NearBlocks token',i+1),assetDecimals:token.decimals,occurredAt:e.at,kind:isExchange?'unlinked_transfer':'investment_activity',purpose:isExchange?'investment_transfer':'investment_return',origin:incoming&&!isExchange?'Результат криптопозиції NEAR':undefined,provenance:'chain',presentation:isExchange?undefined:'account_detail',transferLike:isExchange,counterpartyProvider:isExchange?'binance':undefined,valuationBasis:eur!==null?'daily_market':'missing_token_price',missing:isExchange?'Біржове виконання та комісія поза покриттям':undefined,sources:[{parser:'NearBlocks token',row:i+1,id:e.id,reference:e.transaction}]});
  }
  // Transaction fees consume native lots once. Their receipts carry principal separately.
  for(const e of n.events.filter(e=>e.kind==='transaction'&&e.from===n.account&&new Exact(e.fee??0).gt(0))){const date=e.at.slice(0,10);if(date>today)continue;const q=new Exact(e.fee!).neg(),value=nearMarketValue(n,date,q.toFixed());entries.push({...entry(`near-fee:${e.id}`,accountId,date,q.mul('1e24').toFixed(0),'NEAR',value?.eurMinor??null,'Комісія мережі NEAR','NearBlocks transaction',0),occurredAt:e.at,kind:'explicit_fee',transferLike:false,presentation:'account_detail',explicitFee:{minor:q.abs().mul('1e24').toFixed(0),currency:'NEAR'},missing:undefined,sources:[{parser:'NearBlocks transaction',row:0,id:e.id,reference:e.transaction}]});}
  for(const event of n.events){
   if(event.at.slice(0,10)>today)continue;
   const projected=entries.find(e=>e.sources.some(s=>s.id===event.id&&s.parser===`NearBlocks ${event.kind}`));
   const role:InvestmentWaveDetail['role']=event.status!=='success'?'failed':event.kind==='transaction'?'transaction_evidence':event.kind==='staking'?'staking':projected?.transferLike?'external_transfer':event.kind==='token'&&!policy.assets.some(a=>a.id===event.asset)&&event.asset!=='wrap.near'?'unclassified_token':'internal_position';
   details.push({event,role,entryId:projected?.id??null,marketEurMinor:projected?.reportMinor??null,valuationBasis:projected?.valuationBasis??null});
  }
  coverage.push({kind:'NEAR',from:n.from,to:n.through,records:n.events.length,flows:entries.filter(e=>e.sources[0]?.parser==='NearBlocks receipt'&&e.transferLike).length,status:n.reconciliation.status});
  coverage.push({kind:'NEAR tokens',from:n.from,to:n.through,records:n.events.filter(e=>e.kind==='token').length,flows:entries.filter(e=>e.sources[0]?.parser==='NearBlocks token'&&e.transferLike).length,status:details.some(d=>d.role==='unclassified_token')?'unpriced_tokens_retained':'available_evidence'});
 }
 return {accounts,entries,coverage,details};
}
