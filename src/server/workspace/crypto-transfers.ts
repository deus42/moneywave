import Decimal from 'decimal.js';
import {z} from 'zod';
import type {NearLedger} from './near-ledger';
import {nearMarketValue} from './near-ledger';
import type {WaveAccount,WaveEntry} from './waves';

const Exact=Decimal.clone({precision:80});
const native=z.string().regex(/^[1-9]\d*$/u).max(100);
const proof=z.object({sha256:z.string().regex(/^[a-f0-9]{64}$/u),url:z.url(),kind:z.string().min(1).max(80)});
const observation=z.object({
 id:z.string().min(10).max(200),chain:z.enum(['ethereum','near']),account:z.string().min(2).max(80),
 direction:z.enum(['debit','credit']),asset:z.enum(['USDT','NEAR']),decimals:z.number().int(),contract:z.string().nullable(),
 amountMinor:native,at:z.iso.datetime(),block:z.string().regex(/^\d+$/u),transaction:z.string().min(10).max(80),
 eventId:z.string().min(1).max(100),from:z.string().min(2).max(80),to:z.string().min(2).max(80),
 status:z.literal('success'),sources:z.array(proof).min(1).max(20),
 networkFee:z.object({minor:native,currency:z.literal('ETH'),decimals:z.literal(18)}).optional(),
}).superRefine((o,ctx)=>{
 const ethereum=o.chain==='ethereum',addr=/^0x[a-f0-9]{40}$/iu;
 if(ethereum?o.direction!=='debit'||o.asset!=='USDT'||o.decimals!==6||!addr.test(o.account)||o.account.toLowerCase()!==o.from.toLowerCase()||!addr.test(o.to)||!addr.test(o.contract??'')||!/^0x[a-f0-9]{64}$/iu.test(o.transaction):o.direction!=='credit'||o.asset!=='NEAR'||o.decimals!==24||o.contract!==null||o.account!==o.to||!/^[-a-z0-9_.]{2,64}$/u.test(o.account)||o.networkFee!==undefined)ctx.addIssue({code:'custom',message:'CRYPTO_TRANSFER_IDENTITY_CONFLICT'});
 for(const s of o.sources){const u=new URL(s.url);if(u.protocol!=='https:'||u.username||u.password)ctx.addIssue({code:'custom',message:'CRYPTO_TRANSFER_SOURCE_INVALID'});}
});
export const cryptoTransfersSchema=z.object({version:z.literal(1),observations:z.array(observation).max(2000),routes:z.array(z.object({
 id:z.string().min(1).max(200),debitId:z.string(),creditId:z.string(),intermediary:z.literal('NEAR Intents'),
 settlementId:z.string().optional(),forwardFeeMinor:z.string().regex(/^\d+$/u).optional(),
 confirmedBy:z.literal('owner'),confirmedAt:z.iso.datetime(),sources:z.array(proof).min(1).max(20),
})).max(1000)}).superRefine((v,ctx)=>{
 const ids=new Set<string>(),events=new Set<string>(),used=new Set<string>(),routes=new Set<string>();
 for(const o of v.observations){const identity=`${o.chain}:${o.transaction}:${o.eventId}`;if(ids.has(o.id)||events.has(identity))ctx.addIssue({code:'custom',message:'CRYPTO_TRANSFER_DUPLICATE'});ids.add(o.id);events.add(identity);}
 for(const r of v.routes){const d=v.observations.find(o=>o.id===r.debitId),c=v.observations.find(o=>o.id===r.creditId);
  if(routes.has(r.id)||used.has(r.debitId)||used.has(r.creditId)||d?.chain!=='ethereum'||c?.chain!=='near'||!d||!c||d.at>c.at)ctx.addIssue({code:'custom',message:'CRYPTO_TRANSFER_ROUTE_CONFLICT'});
  if(r.settlementId){const settlement=v.observations.find(o=>o.id===r.settlementId);if(!d||!c||!settlement||settlement.chain!=='near'||settlement.account!==c.from||settlement.account===c.account||used.has(r.settlementId)||settlement.at<d.at||settlement.at>c.at)ctx.addIssue({code:'custom',message:'CRYPTO_TRANSFER_SETTLEMENT_CONFLICT'});used.add(r.settlementId);}
  else if(r.forwardFeeMinor!==undefined)ctx.addIssue({code:'custom',message:'CRYPTO_TRANSFER_SETTLEMENT_MISSING'});
  routes.add(r.id);used.add(r.debitId);used.add(r.creditId);
 }
 if(v.observations.some(o=>!used.has(o.id)))ctx.addIssue({code:'custom',message:'CRYPTO_TRANSFER_ROUTE_MISSING'});
});
export type CryptoTransfers=z.infer<typeof cryptoTransfersSchema>;

/** Exact captured sides replace only their transfer projection, never wallet NAV or raw exports. */
export function projectCryptoTransfers(entries:WaveEntry[],accounts:WaveAccount[],input:CryptoTransfers|undefined,near:NearLedger|undefined,range:{from:string;to:string},today:string){
 if(!input)return;
 const data=cryptoTransfersSchema.parse(input),byId=new Map(data.observations.map(o=>[o.id,o]));
 for(const route of data.routes){
  const debit=byId.get(route.debitId)!,credit=byId.get(route.creditId)!;
  if(credit.at.slice(0,10)>today)continue;
  const groupId=`crypto-transfer:${route.id}`,receiptId=`near-receipt:${credit.eventId}`;
  if(entries.some(e=>e.groupId===groupId))throw new Error('CRYPTO_TRANSFER_ALREADY_PROJECTED');
  const existing=entries.find(e=>e.id===receiptId);
  if(existing&&(existing.groupId||existing.accountId!==`near:${credit.account}`||existing.direction!=='credit'||!existing.sources.some(s=>s.reference===credit.transaction)||existing.occurredAt?.slice(0,19)!==credit.at.slice(0,19)))throw new Error('CRYPTO_TRANSFER_RECEIPT_CONFLICT');
  const settlement=route.settlementId?byId.get(route.settlementId):undefined;
  for(const o of [debit,...(settlement?[settlement]:[]),credit]){
   const accountId=`${o.chain}:${o.account.toLowerCase()}`,known=accounts.find(a=>a.id===accountId);
   if(known&&(known.provider!==o.chain||known.type!=='crypto'))throw new Error('CRYPTO_TRANSFER_ACCOUNT_CONFLICT');
   if(!known)accounts.push({id:accountId,name:o.chain==='ethereum'?'Ethereum':'NEAR · власна криптопозиція',provider:o.chain,currency:o.asset,type:'crypto',scope:'PERSONAL'});
   const date=o.at.slice(0,10),sign=o.direction==='debit'?-1:1,q=new Exact(o.amountMinor).div(new Exact(10).pow(o.decimals)).mul(sign),quote=near?.prices.find(p=>p.date===date);
   const value=o.asset==='NEAR'&&near?nearMarketValue(near,date,q.toFixed())?.eurMinor??null:quote?q.div(quote.eurUsdt).mul(100).toFixed(0):null;
   const projected:WaveEntry={
    id:o.chain==='near'?`near-receipt:${o.eventId}`:`crypto-transfer:${o.id}`,accountId,amountMinor:(BigInt(o.amountMinor)*BigInt(sign)).toString(),currency:o.asset,assetDecimals:o.decimals,
    reportMinor:value,direction:o.direction,date,occurredAt:o.at,kind:o.direction==='debit'?'transfer_out':'transfer_in',
    description:`${o.chain==='ethereum'?'Ethereum':'NEAR'} · NEAR Intents`,groupId:settlement&&o===credit?`${groupId}:forward`:groupId,groupStatus:'confirmed',evidence:'owner_confirmed_chain',legKind:o.direction==='debit'?'transfer_out':'transfer_in',
    sources:[...o.sources,...route.sources].map(s=>({parser:s.kind,row:0,id:o.eventId,reference:o.transaction,sha256:s.sha256})),
    sourceMoney:null,sourceConflict:false,cashSignal:null,transferLike:true,inPeriod:date>=range.from&&date<=range.to,
    purpose:'investment_transfer',provenance:'owner_route_and_chain',...(!settlement||o!==credit?{intermediary:route.intermediary}:{}),valuationBasis:value===null?'missing_daily_price':'daily_market',
    ...(o.direction==='debit'?{fundingBasis:'observed_crypto_debit',origin:'Ethereum',missing:'Походження наявної криптопозиції перед списанням поза покриттям цих доказів'}:{}),
   };
   if(settlement&&o===credit)Object.assign(projected,{evidence:'owner_crypto_internal',purpose:'internal_position',presentation:'account_detail'});
   if(o===credit&&existing){projected.sources.push(...existing.sources);Object.keys(existing).forEach(k=>delete (existing as unknown as Record<string,unknown>)[k]);Object.assign(existing,projected);}
   else entries.push(projected);
   if(settlement&&o===credit){
    entries.push({...projected,id:`crypto-forward:${o.id}`,accountId:`near:${settlement.account}`,amountMinor:(-BigInt(o.amountMinor)).toString(),reportMinor:value===null?null:(-BigInt(value)).toString(),direction:'debit',kind:'transfer_out',legKind:'transfer_out',sourceOrder:-1});
    if(BigInt(route.forwardFeeMinor??'0')>0n){const minor=route.forwardFeeMinor!,fee=near?nearMarketValue(near,date,new Exact(minor).div('1e24').neg().toFixed())?.eurMinor??null:null;entries.push({...projected,id:`crypto-forward-fee:${o.id}`,accountId:`near:${settlement.account}`,groupId:null,groupStatus:null,legKind:null,amountMinor:(-BigInt(minor)).toString(),reportMinor:fee,direction:'debit',kind:'explicit_fee',purpose:'account_adjustment',presentation:'account_detail',transferLike:false,description:'Комісія мережі NEAR · проміжний переказ',explicitFee:{minor,currency:'NEAR'},sourceOrder:1});}
   }
  }
 }
}
