import Decimal from 'decimal.js';
import type {WaveAccount,WaveEntry} from './waves';
import type {WorkspaceState} from './model';
/** Persisted owner facts become separately labelled view evidence, never fabricated bank rows. */
export function expandOwnerWaveEvidence(entries:WaveEntry[],accounts:WaveAccount[],state:WorkspaceState,rates:Array<{date:string;currency:string;rate:string}>,range:{from:string;to:string}){
 const added:WaveEntry[]=[],costs:Array<{groupId:string;method:string;minor:string;currency:string;date?:string}>=[];
 const eur=(minor:string,currency:string,date:string)=>currency==='EUR'?minor:(()=>{const quote=rates.filter(r=>r.currency===currency&&r.date<=date&&Date.parse(date)-Date.parse(r.date)<=7*86400000).sort((a,b)=>b.date.localeCompare(a.date))[0];return quote?new Decimal(minor).mul(quote.rate).toFixed(0):null;})();
 for(const e of entries){
  if(e.groupId||!e.date)continue;
  if(e.ownerMoney&&e.ownerDate&&e.direction==='credit'){
   const confirmedDate=e.ownerDate;
   const m=e.ownerMoney,accountId=`owner-currency:${e.accountId}:${m.currency}`,base=accounts.find(a=>a.id===e.accountId)!;
   if(!accounts.some(a=>a.id===accountId))accounts.push({...base,id:accountId,name:`${base.provider} ${m.currency} · підтверджено тобою`,currency:m.currency});
   const id=`owner-receipt:${e.id}`,debitId=`owner-conversion:${e.id}`,groupId=`owner-fx:${e.id}`;
   const receipt:WaveEntry={...e,explicitFee:undefined,id,accountId,amountMinor:m.receivedMinor,currency:m.currency,date:e.ownerDate,occurredAt:e.ownerDate+'T00:00:00',reportMinor:eur(m.receivedMinor,m.currency,e.ownerDate),kind:'personal_income',creditKind:null,groupId:null,groupStatus:null,evidence:'owner_confirmation',legKind:null,description:'Отримання валюти, підтверджене власником',sources:[{parser:'Owner confirmation',row:0,reference:e.id},...e.sources],inPeriod:e.ownerDate>=range.from&&e.ownerDate<=range.to,sourceMoney:null,ownerMoney:undefined,ownerDate:undefined};
   const compensation=entries.find(d=>d.id===e.compensationEntryId&&d.direction==='debit'&&!d.groupId);
   if(compensation){const exchange=`owner-compensation:${e.id}`;for(const leg of [compensation,receipt]){leg.groupId=exchange;leg.groupStatus='confirmed';leg.evidence='owner_exchange';leg.legKind=leg.direction==='debit'?'transfer_out':'transfer_in';leg.kind=leg.legKind;leg.provenance='owner_confirmed';leg.purpose='own_transfer';}receipt.missing='USD-сторона підтверджена власником; банківська USD-виписка відсутня';}
   added.push(receipt);
   added.push({...e,explicitFee:undefined,id:debitId,accountId,amountMinor:(-BigInt(m.receivedMinor)).toString(),currency:m.currency,reportMinor:eur((-BigInt(m.receivedMinor)).toString(),m.currency,e.date),kind:'fx_sell',direction:'debit',creditKind:null,groupId,groupStatus:'confirmed',evidence:'owner_exchange',legKind:'fx_sell',description:'Продаж отриманої валюти; сума підтверджена власником',sourceMoney:null,ownerMoney:undefined,ownerDate:undefined,origin:undefined,intermediary:undefined});
   e.groupId=groupId;e.groupStatus='confirmed';e.evidence='owner_exchange';e.legKind='fx_buy';e.ownerDate=undefined;e.intermediary=undefined;
   if(BigInt(m.sentMinor)>BigInt(m.receivedMinor))costs.push({groupId,method:'unexplained_gap',minor:(BigInt(m.sentMinor)-BigInt(m.receivedMinor)).toString(),currency:m.currency,date:confirmedDate});
  }else if(e.direction==='debit'&&state.overrides[e.id]?.operationType==='cash_fx'&&e.reportMinor!==null){
   // The owner confirms a cash purchase, not its unknown native proceeds.
   // Consuming the known debit is valid; creating an estimated cash lot is not.
   e.missing=e.missing??'Купівля готівки підтверджена; сума отриманої валюти й день передачі не встановлені';
  }
 }
 for(const credit of entries.filter(e=>e.refundDebitId&&e.direction==='credit'&&!e.groupId)){
  const debit=entries.find(e=>e.id===credit.refundDebitId&&e.direction==='debit'&&!e.groupId);if(!debit)continue;
  for(const e of [debit,credit]){e.groupId=`owner-refund:${credit.id}`;e.groupStatus='confirmed';e.evidence='owner_refund';e.legKind=e.direction==='credit'?'transfer_in':'transfer_out';}
 }
 entries.push(...added);return costs;
}
