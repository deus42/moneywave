import {describe,expect,it} from 'vitest';
import {ErsteGeorgeStatementAdapter} from '@/server/import/erste-george';
import {ErsteStatementAdapter,ERSTE_HEADERS} from '@/server/import/erste';

describe('Erste structured payee evidence',()=>{
 it('retains the George partner separately from invoice text and references',()=>{
  const bytes=Buffer.from('Own IBAN,Booking Date,Amount,Currency,Partner Name,Text,Reference\nHR1210010051863000160,01.01.2090,-10.00,EUR,Synthetic Utility Ltd,SYNTHETIC invoice · unrelated text,SYNTHETIC-9001');
  const adapter=new ErsteGeorgeStatementAdapter({identifierKey:Buffer.alloc(32,7)}),parsed=adapter.parse(bytes);
  const id=adapter.discoverAccounts(parsed)[0]!.identifierHash;
  const row=adapter.normalize(parsed,{mappingComplete:true,ownership:new Map([[id,{accountId:'synthetic',ownerScope:'PERSONAL'}]])}).rows[0]!;
  expect(row.state).toBe('posted');expect(row.sourceMetadata.counterpartyName).toBe('Synthetic Utility Ltd');
  expect(row.observations[0]!.description).toBe('SYNTHETIC invoice · unrelated text · Synthetic Utility Ltd');
  expect(row.observations[0]!.providerReference).toBe('SYNTHETIC-9001');
 });
 it('retains the classic export payee separately from its location',()=>{
  const bytes=Buffer.from(['Promet po racunu HR1210010051863000160 Valuta EUR',ERSTE_HEADERS.join(';'),['1','01.01.2090','01.01.2090','SYNTHETIC invoice','','10,00','','90,00','','','Synthetic Utility Ltd','Synthetic City','SYNTHETIC-9002'].join(';')].join('\n'));
  const adapter=new ErsteStatementAdapter({identifierKey:Buffer.alloc(32,7)}),parsed=adapter.parse(bytes),id=adapter.discoverAccounts(parsed)[0]!.identifierHash;
  const row=adapter.normalize(parsed,{mappingComplete:true,ownership:new Map([[id,{accountId:'synthetic',ownerScope:'PERSONAL'}]])}).rows[0]!;
  expect(row.state).toBe('posted');expect(row.sourceMetadata.counterpartyName).toBe('Synthetic Utility Ltd');
  expect(row.observations[0]!.description).toBe('SYNTHETIC invoice · Synthetic Utility Ltd · Synthetic City');
 });
});
