import { expect, it } from 'vitest';
import { WiseStatementAdapter } from '../../src/server/import/wise';
import { alignWiseReferenceTimes, type WiseReferenceCandidate } from '../../src/server/import/wise-overlap';

const headers=['TransferWise ID','Date','Date Time','Amount','Currency','Description','Running Balance','Total fees','Transaction Type','Transaction Details Type'];
function exported(time:string){
 const adapter=new WiseStatementAdapter({identifierKey:Buffer.alloc(32,4),accountIdentifier:'synthetic-user-bound-wise'});
 const bytes=Buffer.from([headers,['SYNTHETIC-NEW','06-10-2090','06-10-2090 09:00:00.100','-3.00','EUR','Synthetic debit','17.00','0.00','DEBIT','TRANSFER'],['SYNTHETIC-OLD','05-10-2090',`05-10-2090 ${time}.200`,'20.00','EUR','Synthetic deposit','20.00','0.00','CREDIT','DEPOSIT']].map(r=>r.map(c=>`"${c}"`).join(',')).join('\n'));
 const parsed=adapter.parse(bytes),identity=adapter.discoverAccounts(parsed)[0]!;
 return adapter.normalize(parsed,{mappingComplete:true,ownership:new Map([[identity.identifierHash,{accountId:'synthetic-wise',ownerScope:'PERSONAL'}]])});
}
const stored=(overrides:Partial<WiseReferenceCandidate>={}):WiseReferenceCandidate=>({id:'entry-old',providerReference:'SYNTHETIC-OLD:credit',occurredAt:'2090-10-05T10:30:15',amountMinor:'2000',currency:'EUR',direction:'credit',balanceMinor:'2000',...overrides});
const old=(result:ReturnType<typeof exported>)=>result.rows.find(r=>r.observations[0]?.providerReference==='SYNTHETIC-OLD:credit')!;

it('keeps an identical re-export unchanged',()=>{
 const result=exported('10:30:15');
 expect(alignWiseReferenceTimes(result,[stored()])).toBe(0);
 expect(old(result).observations[0]!.occurredAt).toBe('2090-10-05T10:30:15');
 expect(old(result).sourceMetadata.providerOccurredAt).toBeUndefined();
});

it.each(['09:30:15','11:30:15','08:30:15'])('keeps the stored time when a known reference moves by whole hours (%s)',time=>{
 const result=exported(time);
 expect(alignWiseReferenceTimes(result,[stored()])).toBe(1);
 expect(old(result).observations[0]!.occurredAt).toBe('2090-10-05T10:30:15');
 expect(old(result).sourceMetadata).toMatchObject({providerOccurredAt:`2090-10-05T${time}`,overlapTimestampPreserved:'true',originalDateTime:`05-10-2090 ${time}.200`});
 // New references keep the time the export writes.
 expect(result.rows.find(r=>r.observations[0]?.providerReference==='SYNTHETIC-NEW:debit')!.observations[0]!.occurredAt).toBe('2090-10-06T09:00:00');
});

it.each([
 ['three hours','07:30:15',{}],
 ['half an hour','10:00:15',{}],
 ['seconds','09:30:16',{}],
 ['a different balance','09:30:15',{balanceMinor:'1999'}],
 ['no stored balance','09:30:15',{balanceMinor:null}],
 ['a different amount','10:30:15',{amountMinor:'1999'}],
 ['a different currency','10:30:15',{currency:'USD'}],
] as const)('stops on %s',(_label,time,overrides)=>{
 const result=exported(time);
 expect(()=>alignWiseReferenceTimes(result,[stored(overrides)])).toThrow('WISE_REFERENCE_CONFLICT');
 expect(old(result).observations[0]!.occurredAt).toBe(`2090-10-05T${time}`);
});

it('stops when one reference belongs to several stored entries',()=>{
 expect(()=>alignWiseReferenceTimes(exported('10:30:15'),[stored(),stored({id:'entry-other'})])).toThrow('WISE_REFERENCE_AMBIGUOUS');
});

it('accepts one entry that carries the reference on several evidence rows',()=>{
 const result=exported('09:30:15');
 expect(alignWiseReferenceTimes(result,[stored(),stored()])).toBe(1);
});
