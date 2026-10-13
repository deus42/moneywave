import {expect,it} from 'vitest';
import {projectCreditBalances,type BalanceEntry,type BalanceProof,type CreditStatement} from '@/server/read-model/credit-balances';

const entry=(id:string,amountMinor:string,day:number,extra:Partial<BalanceEntry>={}):BalanceEntry=>({id,amountMinor,accountId:'synthetic-card',currency:'UAH',occurredAt:`2099-01-${String(day).padStart(2,'0')}T12:00:00`,sourceOrder:day,provider:'monobank',scope:'PERSONAL',groupId:null,purpose:null,...extra});
const proof=(e:BalanceEntry,minor:string):BalanceProof=>({id:'proof:'+e.id,entryId:e.id,accountId:e.accountId,date:e.occurredAt,minor});
function fixture(){
 const entries=[entry('a','1000',1),entry('b','-2500',2),entry('c','1000',3),entry('d','-500',4)];
 const proofs=entries.map((e,i)=>proof(e,['4000','1500','4500','4000'][i]!));
 const statement:CreditStatement={accountId:'synthetic-card',sourceId:'synthetic-artifact',from:'2099-01-01',to:'2099-01-04',observedAt:'2099-01-05',limitMinor:'5000',debtMinor:'1000',openingMinor:'3000',closingMinor:'4000'};
 const changes=[{accountId:'synthetic-card',fromEntryId:'b',toEntryId:'c',differenceMinor:'2000'}];return {entries,proofs,statement,changes};
}
it('separates own funds and debt from an anchored available balance without changing facts',()=>{
 const x=fixture(),before=structuredClone(x),p=projectCreditBalances(x.entries,x.proofs,[x.statement],x.changes);
 expect(p.byEntry.get('a')).toMatchObject({netMinor:'1000',ownFundsMinor:'1000',debtMinor:'0',creditLimitMinor:'3000',availableMinor:'4000'});
 expect(p.byEntry.get('b')).toMatchObject({netMinor:'-1500',debtMinor:'1500'});
 expect(p.byEntry.get('d')).toMatchObject({netMinor:'-1000',debtMinor:'1000',creditLimitMinor:'5000'});
 expect(p.explanations).toMatchObject([{kind:'credit_limit_change',entryIds:['b','c'],from:x.entries[1]!.occurredAt,to:x.entries[2]!.occurredAt}]);
 expect(x).toEqual(before);
});
it('does not turn an unapproved discontinuity into a limit change or guessed opening',()=>{
 const x=fixture(),p=projectCreditBalances(x.entries,x.proofs,[x.statement],[]);
 expect(p.byEntry.has('b')).toBe(false);expect(p.blockedOpeningAccounts.has('synthetic-card')).toBe(true);
 expect(p.byEntry.get('d')?.netMinor).toBe('-1000');expect(p.explanations).toEqual([]);
});
it('ignores only an accepted neutral migration and its intermediate snapshots',()=>{
 const x=fixture(),migration=[entry('move-out','-777',2,{groupId:'synthetic-migration',purpose:'account_migration',sourceOrder:3}),entry('move-in','777',2,{groupId:'synthetic-migration',purpose:'account_migration',sourceOrder:4})];
 const p=projectCreditBalances([...x.entries,...migration],[...x.proofs,proof(migration[0]!,'2222'),proof(migration[1]!,'9999')],[x.statement],x.changes);
 expect(p.ignoredSnapshots.size).toBe(2);expect(p.byEntry.has('move-in')).toBe(false);
 expect(p.byEntry.get('d')?.netMinor).toBe('-1000');expect(p.explanations.map(e=>e.kind).sort()).toEqual(['credit_limit_change','neutral_migration']);
});
it('proves a missing fee balance only through an exactly reconciled negative segment',()=>{
 const es=[entry('start','-1000',1,{provider:'privatbank'}),entry('fee','-400',2,{provider:'privatbank'}),entry('end','-600',3,{provider:'privatbank'})];
 const ps=[proof(es[0]!,'-2000'),proof(es[2]!,'-3000')];
 expect(projectCreditBalances(es,ps,[],[]).byEntry.get('fee')).toMatchObject({netMinor:'-2400',provenance:'reconciled_balance_bridge',sourceIds:['proof:start','proof:end']});
 ps[1]!.minor='-3001';expect(projectCreditBalances(es,ps,[],[]).byEntry.has('fee')).toBe(false);
});
it('rejects incompatible closing evidence and never extrapolates an old limit',()=>{
 const x=fixture();x.statement.closingMinor='4001';const p=projectCreditBalances(x.entries,x.proofs,[x.statement],x.changes);
 expect(p.byEntry.size).toBe(0);expect(p.unavailableSnapshots.size).toBe(4);
});
it('retains the proved statement period when later balances have no compatible credit header',()=>{
 const x=fixture(),later=entry('later','-200',8);
 const p=projectCreditBalances([...x.entries,later],[...x.proofs,proof(later,'3800'),{...proof(later,'3801'),id:'later-conflict'}],[x.statement],x.changes);
 expect(p.byEntry.get('b')?.netMinor).toBe('-1500');expect(p.byEntry.get('d')?.netMinor).toBe('-1000');
 expect(p.byEntry.has('later')).toBe(false);
 expect(p.blockedOpeningAccounts.has('synthetic-card')).toBe(false);
 for(const id of ['proof:later','later-conflict'])expect(p.unavailableSnapshots.has(id)).toBe(true);
 expect(p.snapshots).toHaveLength(4);
});
it('does not derive an opening across entries preceding the available credit context',()=>{
 const x=fixture(),before=entry('before','500',0,{occurredAt:'2098-12-31T12:00:00'});
 const p=projectCreditBalances([before,...x.entries],[proof(before,'9000'),...x.proofs],[x.statement],x.changes);
 expect(p.byEntry.get('d')?.netMinor).toBe('-1000');expect(p.byEntry.has('before')).toBe(false);
 expect(p.blockedOpeningAccounts.has('synthetic-card')).toBe(true);
});
it('requires the header debt to agree with the closing available balance and limit',()=>{
 const x=fixture();x.statement.debtMinor='999';const p=projectCreditBalances(x.entries,x.proofs,[x.statement],x.changes);
 expect(p.byEntry.size).toBe(0);expect(p.blockedOpeningAccounts.has('synthetic-card')).toBe(true);
});
it('blocks every conflicting copy and earlier reconstruction, including a third repeated proof',()=>{
 const x=fixture(),p=x.proofs[1]!;x.proofs.push({...p,id:'conflict',minor:'1501'},{...p,id:'repeated'});
 const projected=projectCreditBalances(x.entries,x.proofs,[x.statement],x.changes);
 expect(projected.byEntry.has('a')).toBe(false);expect(projected.byEntry.has('b')).toBe(false);
 for(const id of ['proof:b','conflict','repeated'])expect(projected.bySnapshot.has(id)).toBe(false);
 expect(projected.byEntry.get('d')?.netMinor).toBe('-1000');
});
// Owner amendment 2026-10-13 (WAV-24): the anchored limit continues only across exactly continuous balances.
it('continues the anchored limit across continuous later balances and API observations',()=>{
 const x=fixture(),later=entry('later','-200',8),api:BalanceProof={id:'api-1',entryId:null,accountId:'synthetic-card',date:'2099-01-09T08:00:00',minor:'3800',kind:'api'};
 const p=projectCreditBalances([...x.entries,later],[...x.proofs,proof(later,'3800'),{...proof(later,'3800'),id:'later-copy'},api],[x.statement],x.changes);
 expect(p.byEntry.get('later')).toMatchObject({netMinor:'-1200',debtMinor:'1200',creditLimitMinor:'5000',availableMinor:'3800'});
 for(const id of ['proof:later','later-copy','api-1'])expect(p.unavailableSnapshots.has(id)).toBe(false);
 expect(p.bySnapshot.get('api-1')).toMatchObject({netMinor:'-1200',creditLimitMinor:'5000'});
 expect(p.snapshots.map(s=>s.id)).not.toContain('api-1');
});
it('stops continuation at the first unexplained jump and keeps every later balance unavailable',()=>{
 const x=fixture(),jump=entry('jump','-200',8),after=entry('after','-100',9),api:BalanceProof={id:'api-2',entryId:null,accountId:'synthetic-card',date:'2099-01-10T08:00:00',minor:'3700',kind:'api'};
 const p=projectCreditBalances([...x.entries,jump,after],[...x.proofs,proof(jump,'3900'),proof(after,'3800'),api],[x.statement],x.changes);
 for(const id of ['proof:jump','proof:after','api-2'])expect(p.unavailableSnapshots.has(id)).toBe(true);
 expect(p.byEntry.get('d')?.netMinor).toBe('-1000');
});
it('applies an owner-approved limit change after the header period',()=>{
 const x=fixture(),raised=entry('raised','-200',8);
 const p=projectCreditBalances([...x.entries,raised],[...x.proofs,proof(raised,'8800')],[x.statement],[...x.changes,{accountId:'synthetic-card',fromEntryId:'d',toEntryId:'raised',differenceMinor:'5000'}]);
 expect(p.byEntry.get('raised')).toMatchObject({netMinor:'-1200',creditLimitMinor:'10000'});
 expect(p.explanations.at(-1)).toMatchObject({kind:'credit_limit_change',entryIds:['d','raised'],differenceMinor:'5000'});
});
it('stops continuation at a conflicting later copy',()=>{
 const x=fixture(),later=entry('later','-200',8),next=entry('next','-100',9);
 const p=projectCreditBalances([...x.entries,later,next],[...x.proofs,proof(later,'3800'),{...proof(later,'3801'),id:'later-conflict'},proof(next,'3700')],[x.statement],x.changes);
 for(const id of ['proof:later','later-conflict','proof:next'])expect(p.unavailableSnapshots.has(id)).toBe(true);
});
