import {describe,it,expect} from 'vitest';
import {projectOwnerFlowRoutes,waveGraphScope} from '@/server/workspace/wave-presentation';
import {buildWaveLineage} from '@/server/workspace/wave-lineage';
import {syntheticFlow} from '../fixtures/synthetic/wave-flow';

describe('owner routing and independent history scope',()=>{
 it.each(['confirmed','reconciled'])('lets a %s movement supersede an earlier partial route without changing canonical evidence',status=>{
  const data=syntheticFlow(),credit=data.entries.find(e=>e.id==='c1')!,account=data.accounts.find(a=>a.id===credit.accountId)!;
  Object.assign(credit,{groupId:'first',groupStatus:status,evidence:'synthetic',legKind:'transfer_in'});
  const values={flowRoutes:[{entryId:credit.id,provider:account.provider,direction:'credit',origin:'SYNTHETIC obsolete origin',counterpartyAccountId:'SYNTHETIC absent old account',purpose:'investment_contribution',missing:'SYNTHETIC formerly missing side'}]};
  const before=JSON.stringify(data),flow=buildWaveLineage(data.entries,data.accounts,data.routes,data.range);
  projectOwnerFlowRoutes(data.entries,data.accounts,values);projectOwnerFlowRoutes(data.entries,data.accounts,values);
  expect(JSON.stringify(data)).toBe(before);
  expect(buildWaveLineage(data.entries,data.accounts,data.routes,data.range)).toEqual(flow);
  expect(()=>projectOwnerFlowRoutes(data.entries,data.accounts,{flowRoutes:[{...values.flowRoutes[0],provider:'SYNTHETIC wrong provider'}]})).toThrow('WAVE_OWNER_ROUTE_CONFLICT');
  expect(()=>projectOwnerFlowRoutes(data.entries,data.accounts,{flowRoutes:[{...values.flowRoutes[0],direction:'debit'}]})).toThrow('WAVE_OWNER_ROUTE_CONFLICT');
  expect(()=>projectOwnerFlowRoutes(data.entries,data.accounts,{flowRoutes:[...values.flowRoutes,...values.flowRoutes]})).toThrow('WAVE_OWNER_ROUTE_DUPLICATE');
 });
 it('applies a pinned source without creating cash or matching an absent bank side',()=>{
  const data=syntheticFlow(),credit=data.entries.find(e=>e.id==='pay1')??data.entries.find(e=>e.direction==='credit')!;
  credit.groupId=null;const account=data.accounts.find(a=>a.id===credit.accountId)!;
  const before=data.entries.map(e=>({id:e.id,amount:e.amountMinor,date:e.date,account:e.accountId}));
  projectOwnerFlowRoutes(data.entries,data.accounts,{flowRoutes:[{entryId:credit.id,provider:account.provider,direction:'credit',origin:'SYNTHETIC previous funds',sourceRoute:['synthetic-old-bank',account.provider],purpose:'investment_contribution',missing:'SYNTHETIC missing bank statement'}]});
  expect(credit).toMatchObject({origin:'SYNTHETIC previous funds',provenance:'owner_route_and_statement',groupId:null});
  expect(data.entries.map(e=>({id:e.id,amount:e.amountMinor,date:e.date,account:e.accountId}))).toEqual(before);
  const flow=buildWaveLineage([credit],data.accounts,[],{from:'2089-01-01',to:'2099-12-31'});
  expect(flow.roots[0]).toMatchObject({kind:'investment',missing:'SYNTHETIC missing bank statement'});
  expect(flow.totals.sourceEurMinor).toBe('0');
 });
 it('rejects conflicting identities and directions instead of applying another record’s testimony',()=>{
  const data=syntheticFlow(),e=data.entries[0]!,a=data.accounts.find(a=>a.id===e.accountId)!;
  const route={entryId:e.id,provider:'wrong-provider',direction:e.direction,purpose:'investment_contribution',missing:'SYNTHETIC'};
  expect(()=>projectOwnerFlowRoutes(data.entries,data.accounts,{flowRoutes:[route]})).toThrow('WAVE_OWNER_ROUTE_CONFLICT');
  e.groupId=null;e.direction='debit';
  expect(()=>projectOwnerFlowRoutes(data.entries,data.accounts,{flowRoutes:[{...route,provider:a.provider,direction:'debit',origin:'SYNTHETIC'}]})).toThrow('WAVE_OWNER_ROUTE_DIRECTION');
 });
 it('records only a declared cash destination and leaves native allocations unchanged',()=>{
  const data=syntheticFlow(),e=data.entries.find(e=>e.direction==='debit')!;
  Object.assign(e,{purpose:'cash_fx',intermediary:'SYNTHETIC helper',provenance:'owner_confirmed_cash_route'});
  const before=JSON.stringify(data.flow),count=data.entries.length;
  projectOwnerFlowRoutes(data.entries,data.accounts,{});
  expect(e.declaredDestination).toBe('cash');expect(data.entries).toHaveLength(count);expect(JSON.stringify(data.flow)).toBe(before);
 });
 it.each(['privatbank','near'])('keeps an owner terminal %s debit in FIFO without an onward route',provider=>{
  const data=syntheticFlow(),income=data.entries.find(e=>e.id==='pay1')!,debit=data.entries.find(e=>e.id==='d1')!;
  const accounts=[{...data.accounts[0]!,provider}],entries=[income,debit],range={from:'2090-01-01',to:'2090-12-31'};
  if(provider==='near')for(const e of entries){e.currency='NEAR';e.amountMinor=(BigInt(e.amountMinor)*10n**22n).toString();accounts[0]!.currency='NEAR';}
  Object.assign(debit,{purpose:'cash_fx',origin:'SYNTHETIC stale origin',intermediary:'SYNTHETIC intermediary',counterpartyProvider:'synthetic-helper',missing:'SYNTHETIC obsolete gap',declaredDestination:'cash'});
  const before=buildWaveLineage(entries,accounts,[],range),money=entries.map(e=>[e.id,e.amountMinor,e.date,e.accountId]);
  const policy={terminalOutflows:[{entryId:debit.id,provider,purpose:'personal_outflow',note:'SYNTHETIC owner answer'}]};
  projectOwnerFlowRoutes(entries,accounts,policy);
  const after=buildWaveLineage(entries,accounts,[],range);
  expect(debit).toMatchObject({kind:'terminal_personal_expense',presentation:'account_detail',transferLike:false,provenance:'owner_confirmed'});
  expect(debit.missing).toBeUndefined();expect(debit.intermediary).toBeUndefined();expect(debit.counterpartyProvider).toBeUndefined();expect(debit.origin).toBeUndefined();expect(debit.declaredDestination).toBeUndefined();
  expect(after.allocations[debit.id]).toEqual(before.allocations[debit.id]);
  expect(after.links.some(l=>l.entryIds.includes(debit.id))).toBe(false);
  expect(entries.map(e=>[e.id,e.amountMinor,e.date,e.accountId])).toEqual(money);
  const once=JSON.stringify(entries);projectOwnerFlowRoutes(entries,accounts,policy);expect(JSON.stringify(entries)).toBe(once);
 });
 it('rejects terminal testimony for credits, another provider, paired entries and duplicate IDs',()=>{
  const data=syntheticFlow(),credit=data.entries[0]!,debit=data.entries.find(e=>e.direction==='debit')!,provider=data.accounts[0]!.provider;
  const apply=(entryId:string,bank=provider)=>projectOwnerFlowRoutes(data.entries,data.accounts,{terminalOutflows:[{entryId,provider:bank,purpose:'donation'}]});
  expect(()=>apply(credit.id)).toThrow('WAVE_OWNER_TERMINAL_CONFLICT');
  expect(()=>apply(debit.id,'SYNTHETIC other provider')).toThrow('WAVE_OWNER_TERMINAL_CONFLICT');
  debit.groupId='SYNTHETIC confirmed group';expect(()=>apply(debit.id)).toThrow('WAVE_OWNER_TERMINAL_CONFLICT');debit.groupId=null;
  const terminal={entryId:debit.id,provider,purpose:'utilities'};
  expect(()=>projectOwnerFlowRoutes(data.entries,data.accounts,{terminalOutflows:[terminal,terminal]})).toThrow('WAVE_OWNER_ROUTE_DUPLICATE');
 });
 it('separates legacy funding after the cutoff without filtering or recalculating FIFO',()=>{
  const data=syntheticFlow(),f=data.flow!,first=f.links[0]!,later=f.links.at(-1)!;
  for(const id of first.entryIds)data.entries.find(e=>e.id===id)!.date='2089-12-20';
  const values={graphHistory:{cutoff:'2090-01-01',legacyEntryIds:later.entryIds}},before=JSON.stringify(data);
  const scope=waveGraphScope(f,data.entries,values)!;
  expect(scope.historicalLinkIds).toContain(first.id);expect(scope.historicalLinkIds).toContain(later.id);
  expect(new Set(scope.historicalLinkIds).size).toBe(scope.historicalLinkIds.length);expect(scope.unavailableOwnerEntries).toBe(0);
  expect(JSON.stringify(data)).toBe(before);
  data.entries.find(e=>e.id===first.entryIds.at(-1))!.date='2090-01-01';
  expect(waveGraphScope(f,data.entries,{graphHistory:{cutoff:'2090-01-01',legacyEntryIds:['SYNTHETIC absent']}})).toMatchObject({unavailableOwnerEntries:1});
  expect(waveGraphScope(f,data.entries,{graphHistory:{cutoff:'2090-01-01',legacyEntryIds:[]}})!.historicalLinkIds).not.toContain(first.id);
 });
});


it('draws an evidenced business-account origin without a fabricated debit or a generic opening edge',()=>{
 const data=syntheticFlow(),credit=data.entries.find(e=>e.direction==='credit')!;
 credit.groupId=null;credit.kind='personal_income';credit.origin='SYNTHETIC prior business funds';credit.purpose='own_transfer';
 const receiving=data.accounts.find(a=>a.id===credit.accountId)!;
 const sender={...receiving,id:'synthetic-business-origin',provider:'privatbank',scope:'SOLE_PROPRIETOR'};
 const accounts=[...data.accounts,sender],before=credit.amountMinor;
 projectOwnerFlowRoutes([credit],accounts,{flowRoutes:[{entryId:credit.id,provider:receiving.provider,direction:'credit',counterpartyAccountId:sender.id,purpose:'own_transfer',missing:'SYNTHETIC unavailable source journal'}]});
 const flow=buildWaveLineage([credit],accounts,[],{from:'2089-01-01',to:'2099-12-31'});
 expect(flow.links).toHaveLength(1);expect(flow.links[0]).toMatchObject({from:sender.id,to:credit.accountId,debitIds:[]});
 expect(flow.roots[0]).toMatchObject({kind:'opening',missing:'SYNTHETIC unavailable source journal'});expect(credit.amountMinor).toBe(before);expect(flow.totals.sourceEurMinor).toBe('0');
 expect(()=>projectOwnerFlowRoutes([credit],accounts,{flowRoutes:[{entryId:credit.id,provider:receiving.provider,direction:'credit',counterpartyAccountId:'absent-synthetic-account',purpose:'own_transfer',missing:'SYNTHETIC'}]})).toThrow('WAVE_OWNER_COUNTERPARTY_ACCOUNT_CONFLICT');
});


it('uses an evidenced institution scope without guessing one of its currency accounts',()=>{
 const data=syntheticFlow(),credit=data.entries.find(e=>e.direction==='credit')!;credit.groupId=null;
 const account=data.accounts.find(a=>a.id===credit.accountId)!;
 const accounts=[...data.accounts,{...account,id:'synthetic-business-a',provider:'privatbank',scope:'SOLE_PROPRIETOR'},{...account,id:'synthetic-business-b',provider:'privatbank',scope:'SOLE_PROPRIETOR'}];
 const values={flowRoutes:[{entryId:credit.id,provider:account.provider,direction:'credit',origin:'SYNTHETIC business source',purpose:'own_transfer',counterpartyProvider:'privatbank',counterpartyScope:'SOLE_PROPRIETOR',missing:'SYNTHETIC journal outside coverage'}]};
 projectOwnerFlowRoutes([credit],accounts,values);projectOwnerFlowRoutes([credit],accounts,values);
 expect(accounts.filter(a=>a.id==='boundary:privatbank:SOLE_PROPRIETOR')).toHaveLength(1);
 const flow=buildWaveLineage([credit],accounts,[],{from:'2089-01-01',to:'2099-12-31'});
 expect(flow.links[0].from).toBe('boundary:privatbank:SOLE_PROPRIETOR');expect(flow.links[0].debitIds).toEqual([]);expect(flow.roots[0].kind).toBe('opening');
});
