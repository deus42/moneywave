import {describe,it,expect} from 'vitest';
import {ZenStatementAdapter,ZEN_HEADERS} from '../../src/server/import/zen';
import {parseBankDate} from '../../src/server/import/workbook';
const adapter=new ZenStatementAdapter({identifierKey:Buffer.alloc(32,7)});
function statement(rows:string[],closing='48.00'){
 return Buffer.from(['Local IBAN / Account Number: LT121234567890123456','Date: 01 Jan 2030 to 31 Jan 2030','Opening balance:,0.00,EUR',`Closing balance:,${closing},EUR`,'Total income:,150.00,EUR','Total outcome:,-102.00,EUR',ZEN_HEADERS.join(','),...rows,'This is a computer-generated document.'].join('\n'));
}
describe('Zen immutable source normalization',()=>{
 it('checks gross settlement including fee against balances and controls',()=>{
  const parsed=adapter.parse(statement(['02 Jan 2030,Incoming transfer,Example funding,150.00,EUR,150.00,EUR,1,,0.00,EUR,150.00','04 Jan 2030,Outgoing transfer,Example bank,-102.00,EUR,-100.00,EUR,1,Transfer fee,-2.00,EUR,48.00']));
  const id=adapter.discoverAccounts(parsed)[0]!.identifierHash;
  const normalized=adapter.normalize(parsed,{mappingComplete:true,ownership:new Map([[id,{accountId:'synthetic-zen',ownerScope:'PERSONAL'}]])});
  expect(adapter.reconcile(normalized).issues).toEqual([]);
  expect(normalized.rows[1]!.observations[0]).toMatchObject({amountMinor:-10200n,explicitFeeMinor:200n,sourceAmountMinor:-10000n,occurredAt:'2030-01-04T00:00:00'});
  expect(normalized.rows).toHaveLength(2);
  const broken=adapter.normalize({...parsed,closing:4900n},{mappingComplete:true,ownership:new Map([[id,{accountId:'synthetic-zen'}]])});
  expect(adapter.reconcile(broken).issues).toContain('ZEN_TOTAL_MISMATCH');
 });
 it('retains unknown ownership and rejects malformed dated rows',()=>{
  const parsed=adapter.parse(statement(['32 Jan 2030,Incoming transfer,Example,150.00,EUR,150.00,EUR,1,,0.00,EUR,150.00']));
  expect(adapter.normalize(parsed,{mappingComplete:true,ownership:new Map()}).rows[0]!.state).toBe('rejected');
 });
 it('pads all date components and rejects invalid clock values',()=>{
  expect(parseBankDate('04.01.2030')).toBe('2030-01-04T00:00:00');
  expect(parseBankDate('04.01.2030 9:15')).toBe('2030-01-04T09:15:00');
  expect(parseBankDate('04.01.2030 25:15')).toBeNull();
 });
});
