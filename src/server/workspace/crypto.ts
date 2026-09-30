import { createHash } from 'node:crypto';
import Decimal from 'decimal.js';
import { z } from 'zod';
import type { EncryptedDatabase } from '@/server/db/database';
import type { CapitalCryptoPosition } from './crypto-history';
import type { CapitalView } from '@/server/read-model/finance-centers';
import { capitalCashBreakdown } from '@/server/read-model/finance-centers';

const Exact = Decimal.clone({precision:50,rounding:Decimal.ROUND_HALF_UP});
const minor = z.number().int().nonnegative().max(1e12);
export const cryptoObservationSchema = z.object({
  chain:z.enum(['near','ethereum']), account:z.string().min(2).max(80),
  observedAt:z.iso.datetime(), source:z.enum(['Pikespeak','Etherscan']), sourceUrl:z.url(),
  usdMinor:minor, evidenceSha256:z.string().regex(/^[a-f0-9]{64}$/u),
  parts:z.array(z.object({label:z.string().min(1).max(100),quantity:z.string().max(80).nullable(),usdMinor:minor.nullable()})).min(1).max(100),
  note:z.string().max(1000).default(''),
}).superRefine((v,ctx)=>{
  const near=v.chain==='near', account=near?v.account:v.account.toLowerCase();
  const validAccount=near?/^[a-z0-9_.-]{2,64}$/u.test(account):/^0x[a-f0-9]{40}$/u.test(account);
  const url=new URL(v.sourceUrl);
  const validSource=near?v.source==='Pikespeak'&&url.hostname==='pikespeak.ai'&&url.pathname===`/account/${account}`
    :v.source==='Etherscan'&&url.hostname==='etherscan.io'&&url.pathname.toLowerCase()===`/address/${account}`;
  if(!validAccount||!validSource||url.protocol!=='https:'||url.username||url.password||url.port)ctx.addIssue({code:'custom',message:'SOURCE_IDENTITY_MISMATCH'});
  if(v.parts.reduce((sum,p)=>sum+BigInt(p.usdMinor??0),0n)!==BigInt(v.usdMinor))ctx.addIssue({code:'custom',message:'NAV_BREAKDOWN_MISMATCH'});
});
export type CryptoObservation=z.infer<typeof cryptoObservationSchema>;
export interface CryptoPosition extends CryptoObservation {
  eurMinor:string|null;
  fx:{rate:string;source:string;publicationDate:string;stale:boolean}|null;
  market?:{capturedAt:string;sourceUrl:string;refreshed:number;retained:number;unpriced:number;observedEurMinor:string|null};
  parts:Array<CryptoObservation['parts'][number]&{asset?:string|null;eurMinor?:string|null;quoteStatus?:'market'|'snapshot'|'unpriced'|'ledger'}>;
  /** NEAR parts taken from the newer NEAR ledger: their quantity day and price date or quote time. */
  ledgerNear?:{day:string;priceAt:string};
  unpricedCount?:number;
}

/** Explicit captured explorer evidence only; page reads never contact a wallet or provider. */
export class CryptoStore {
  constructor(private readonly db:EncryptedDatabase,private readonly now=()=>new Date()){}
  async save(input:unknown){
    const observation=cryptoObservationSchema.parse(input);
    if(observation.observedAt>this.now().toISOString())throw new Error('FUTURE_CRYPTO_OBSERVATION');
    if(observation.chain==='ethereum')observation.account=observation.account.toLowerCase();
    const payload=JSON.stringify(observation),digest=createHash('sha256').update(payload).digest('hex');
    const key=`${observation.chain}:${observation.account}`;
    const prior=await this.db.get<{digest:string}>('SELECT digest FROM crypto_observations WHERE wallet_key=? AND observed_at=?',[key,observation.observedAt]);
    if(prior&&prior.digest!==digest)throw new Error('CRYPTO_OBSERVATION_CONFLICT');
    await this.db.run('INSERT OR IGNORE INTO crypto_observations(digest,wallet_key,observed_at,payload_json) VALUES(?,?,?,?)',[digest,key,observation.observedAt,payload]);
    return digest;
  }
  async positions(asOf:string):Promise<CryptoPosition[]>{
    return (await this.positionsForDates([asOf])).get(asOf)??[];
  }
  /** Load immutable observations and cached FX once for a dense local timeline. */
  async positionsForDates(dates:readonly string[]):Promise<Map<string,CryptoPosition[]>>{
    const through=[...dates].sort().at(-1)??this.now().toISOString().slice(0,10);
    const rows=await this.db.all<{payload_json:string}>(`SELECT payload_json FROM crypto_observations WHERE substr(observed_at,1,10)<=? ORDER BY observed_at DESC`,[through]);
    const observations=rows.map(row=>cryptoObservationSchema.parse(JSON.parse(row.payload_json)));
    const rates=await this.db.all<{rate:string;source:string;publicationDate:string;requestedDate:string}>(`SELECT rate,source,publicationDate,requestedDate FROM (
      SELECT base_currency AS base,quote_currency AS target,rate_text AS rate,source,publication_date AS publicationDate,requested_date AS requestedDate FROM fx_rate_cache
      UNION SELECT source_currency,target_currency,rate_text,source,publication_date,requested_date FROM ledger_entry_valuations WHERE source!='identity'
      UNION SELECT source_currency,target_currency,rate_text,source,publication_date,requested_date FROM balance_snapshot_valuations WHERE source!='identity'
    ) WHERE base='USD' AND target='EUR' AND publicationDate<=? AND requestedDate<=?
      ORDER BY publicationDate DESC,CASE source WHEN 'ECB' THEN 0 ELSE 1 END,requestedDate DESC`,[through,through]);
    return new Map(dates.map(date=>{
      const day=[date,this.now().toISOString().slice(0,10)].sort()[0];
      const fx=rates.find(r=>r.publicationDate<=day&&r.requestedDate<=day);
      const valid=fx&&new Exact(fx.rate).isFinite()&&new Exact(fx.rate).gt(0)?fx:null;
      const wallets=new Set<string>();
      const positions=observations.filter(o=>{
        const key=o.chain+':'+o.account;
        if(o.observedAt.slice(0,10)>day||wallets.has(key))return false;
        wallets.add(key);return true;
      }).map(o=>({...o,eurMinor:valid?new Exact(o.usdMinor).mul(valid.rate).toFixed(0):null,
        fx:valid?{rate:valid.rate,source:valid.source,publicationDate:valid.publicationDate,stale:Date.parse(day)-Date.parse(valid.publicationDate)>7*86400000}:null}));
      return [date,positions];
    }));
  }
}

export function addCryptoToCapital(base:CapitalView,crypto:CapitalCryptoPosition[]){
  const valued=crypto.filter(p=>p.eurMinor!==null);
  const total=valued.reduce((sum,p)=>sum+BigInt(p.eurMinor!),0n);
  const broker=base.positions.filter(p=>p.type==='brokerage').reduce((n,p)=>n+BigInt(p.reportMinor??0),0n);
  const cash=capitalCashBreakdown(base);
  return {...base,...cash,bankAccountMinor:(BigInt(base.knownNetMinor)-broker-BigInt(cash.cashMinor)).toString(),bankNetMinor:(BigInt(base.knownNetMinor)-broker).toString(),brokerMinor:broker.toString(),crypto,cryptoMinor:total.toString(),investmentMinor:(broker+total).toString(),
    cryptoUnpricedCount:crypto.reduce((n,p)=>n+(p.market?.unpriced??p.unpricedCount??p.parts.filter(part=>part.usdMinor===null).length),0),
    knownAssetsMinor:(BigInt(base.knownAssetsMinor)+total).toString(),
    knownNetMinor:(BigInt(base.knownNetMinor)+total).toString(),
    unvaluedCount:base.unvaluedCount+crypto.length-valued.length};
}
