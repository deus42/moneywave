import { expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { WiseStatementAdapter } from '../../src/server/import/wise';
const csvHeaders=['TransferWise ID','Date','Date Time','Amount','Currency','Description','Running Balance','Total fees','Transaction Type','Transaction Details Type'];
function csv(headers=csvHeaders,date='04-05-2090 12:03:04.123'){
 return Buffer.from([headers,['SYNTHETIC-IN','04-05-2090',date,'11.25','EUR','Synthetic, quoted credit','25.75','0.00','CREDIT','CARD'],['SYNTHETIC-OUT','04-05-2090','04-05-2090 10:00:00.456','-4.50','EUR','Synthetic debit','14.50','0.00','DEBIT','TRANSFER']].map(r=>r.map(v=>`"${v.replaceAll('"','""')}"`).join(',')).join('\n'));
}
function fixture() {
 const sheet=XLSX.utils.aoa_to_sheet([
 ['ID','Date','Date Time','Amount','Currency','Description','Running Balance','Total Fees','Transaction Type','Transaction Details Type'],
 ['SYNTH-CARD',45659,45659.5,4,'EUR','Synthetic refund',94,0,'CREDIT','CARD'],
 ['SYNTH-CARD',45658,45658.5,-10,'EUR','Synthetic card',90,0,'DEBIT','CARD'],
 ['SYNTH-IN',45657,45657.5,100,'EUR','Synthetic deposit',100,0,'CREDIT','DEPOSIT'],
 ]); const book=XLSX.utils.book_new();XLSX.utils.book_append_sheet(book,sheet,'Synthetic');return XLSX.write(book,{type:'buffer',bookType:'xlsx'}) as Buffer;
}
it('handles newest-first balances and preserves a refund sharing the original ID',()=>{
 const adapter=new WiseStatementAdapter({identifierKey:Buffer.alloc(32,4),accountIdentifier:'synthetic-user-bound-wise'});
 const parsed=adapter.parse(fixture());const identifier=adapter.discoverAccounts(parsed)[0]!;
 const result=adapter.normalize(parsed,{mappingComplete:true,ownership:new Map([[identifier.identifierHash,{accountId:'synthetic-wise',ownerScope:'PERSONAL'}]])});
 expect(result.rows.map(r=>r.state)).toEqual(['posted','posted','posted']);
 expect(new Set(result.rows.map(r=>r.observations[0]!.providerReference)).size).toBe(3);
 expect(adapter.reconcile(result).issues).toEqual([]);
 expect(result.rows.map(r=>r.observations[0]!.amountMinor)).toEqual([400n,-1000n,10000n]);
});
it('parses Wise CSV aliases without coercing day-first dates and retains fractional source time',()=>{
 const adapter=new WiseStatementAdapter({identifierKey:Buffer.alloc(32,4),accountIdentifier:'synthetic-user-bound-wise'});
 const parsed=adapter.parse(csv()),identity=adapter.discoverAccounts(parsed)[0]!;
 const result=adapter.normalize(parsed,{mappingComplete:true,ownership:new Map([[identity.identifierHash,{accountId:'synthetic-wise',ownerScope:'PERSONAL'}]])});
 expect(result.rows.map(r=>r.state)).toEqual(['posted','posted']);
 expect(result.rows[0]!.observations[0]).toMatchObject({occurredAt:'2090-05-04T12:03:04',amountMinor:1125n,resultingBalanceMinor:2575n,description:'Synthetic, quoted credit',providerReference:'SYNTHETIC-IN:credit'});
 expect(result.rows[0]!.sourceMetadata.originalDateTime).toBe('04-05-2090 12:03:04.123');
 expect(adapter.reconcile(result).issues).toEqual([]);
 expect(adapter.parse(Buffer.concat([Buffer.from('\uFEFF'),csv()])).rows).toHaveLength(2);
 expect(adapter.parse(csv(csvHeaders.map(h=>h==='TransferWise ID'?'ID':h==='Total fees'?'Total Fees':h))).rows).toHaveLength(2);
});
it('rejects missing or duplicate CSV columns and invalid dates without changing ownership rules',()=>{
 const adapter=new WiseStatementAdapter({identifierKey:Buffer.alloc(32,4),accountIdentifier:'synthetic-user-bound-wise'});
 expect(()=>adapter.parse(csv(csvHeaders.map(h=>h==='TransferWise ID'?'Unknown':h)))).toThrow();
 expect(()=>adapter.parse(csv(csvHeaders.map(h=>h==='Description'?'TransferWise ID':h)))).toThrow('WISE_HEADERS_UNSUPPORTED');
 expect(()=>adapter.parse(Buffer.from(csv().toString().replaceAll('EUR','USD')))).toThrow('WISE_CURRENCY_UNSUPPORTED');
 const parsed=adapter.parse(csv(csvHeaders,'31-02-2090 12:03:04.123'));
 const result=adapter.normalize(parsed,{mappingComplete:true,ownership:new Map()});
 expect(result.rows[0]).toMatchObject({state:'rejected',reasonCode:'WISE_DATE_INVALID'});
 expect(result.rows[1]).toMatchObject({state:'unresolved',reasonCode:'OWNERSHIP_MAPPING_REQUIRED'});
});
