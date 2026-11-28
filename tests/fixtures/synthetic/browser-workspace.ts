import type {EncryptedDatabase} from '../../../src/server/db/database';
import {reportSchema} from '../../../src/server/workspace/model';
import {WorkspaceStore} from '../../../src/server/workspace/store';
import {buildWaveLineage} from '../../../src/server/workspace/wave-lineage';
import {syntheticFlow} from './wave-flow';

export const browserNow=()=>new Date('2090-04-12T12:00:00Z');
export const foodCategory='Синтетична їжа';
export const bookCategory='Синтетичні книги';
export const travelCategory='Синтетичний транспорт';
export const activeCashMinor=4250;

export async function seedBrowserWorkspace(db:EncryptedDatabase,{clean=false}={}){
 const store=new WorkspaceStore(db,browserNow);
 const operation=(id:string,date:string,eur:number,group:string,description:string)=>({
  id,date,eur,group,homeGroup:group,description,provider:'SYNTHETIC bank',source:'ledger',
  currency:'EUR',nativeMinor:String(-eur),
 });
 const rows=[
  operation('synthetic-pantry','2090-01-10',2400,foodCategory,'SYNTHETIC Pantry'),
  operation('synthetic-book','2090-02-14',1600,bookCategory,'SYNTHETIC Books'),
  operation('synthetic-market','2090-02-20',3200,foodCategory,'SYNTHETIC Market'),
  operation('synthetic-bus','2090-03-08',9000,travelCategory,'SYNTHETIC Shuttle'),
  ...clean?[]:[
   {...operation('synthetic-review','2090-03-09',1000,travelCategory,'SYNTHETIC Unassigned'),excluded:true,unresolved:true},
   operation('synthetic-retailer','2090-03-10',4500,bookCategory,'SYNTHETIC Amazon'),
  ],
 ];
 const months=[['2090-01',50000,2400],['2090-02',45000,4800],['2090-03',100,clean?9000:13500]] as const;
 await store.seed(reportSchema.parse({
  version:2,coverage:{start:'2090-01-01',end:'2090-03-31',generatedAt:'2090-04-01'},ledgerDigest:'synthetic-ui',
  sources:[],rows,months:months.map(([month,income,spent])=>({month,income,tax:1000,bank:20,fx:30,netSpending:spent,grossSpending:spent,partial:false})),
  plan:{[bookCategory]:6000,[foodCategory]:7000,[travelCategory]:6000},collections:[],
 }));
 await db.run("INSERT INTO providers(id,code,display_name) VALUES('synthetic-ui','synthetic-ui','SYNTHETIC provider')");
 for(const [id,type,currency] of [['synthetic-bank','bank','EUR'],['synthetic-cash-eur','cash','EUR'],['synthetic-cash-usd','cash','USD']]){
  await db.run("INSERT INTO accounts(id,provider_id,owner_scope,account_type,currency,display_name) VALUES(?,'synthetic-ui','PERSONAL',?,?,?)",[id,type,currency,`SYNTHETIC ${type} ${currency}`]);
  if(type==='cash')await db.run("INSERT INTO cash_opening_balances(account_id,opening_date,balance_minor,currency,evidence_kind) VALUES(?,'2090-01-01',100000,?,'user_asserted')",[id,currency]);
 }
 for(const [date,minor] of [['2090-01-31',200000],['2090-02-28',220000],['2090-03-31',240000]]){
  await db.run("INSERT INTO balance_snapshots(id,account_id,balance_minor,currency,observed_at,evidence_kind) VALUES(?,'synthetic-bank',?,'EUR',?,'statement')",[`synthetic-bank-${date}`,minor,date]);
 }
 let revision=0;
 for(const [accountId,period] of [
  ['synthetic-cash-eur','2090-01'],['synthetic-cash-eur','2090-02'],
  ['synthetic-cash-usd','2090-02'],['synthetic-cash-usd','2090-03'],
  ...clean?[['synthetic-cash-eur','2090-03']]:[],
 ]){
  await store.mutate({action:'cashBalance',revision:revision++,mode:'create',balance:{id:`${accountId}-${period}`,accountId,period,amountMinor:'90000'}});
 }
 for(const [id,amountMinor,endMonth] of [
  ['synthetic-active-a',3000,null],['synthetic-active-b',1250,null],['synthetic-ended',8550,'2090-02'],
 ] as const){
  await store.mutate({action:'cashRecurring',revision:revision++,mode:'create',recurring:{id,accountId:'synthetic-cash-eur',amountMinor,category:foodCategory,description:`SYNTHETIC ${id}`,startDate:'2090-01-12',endMonth}});
 }
 return store;
}

export function browserWaves(range:{from:string;to:string}){
 const {entries,accounts,routes,counts,cash}=syntheticFlow();
 accounts.push(
  {id:'wallet',provider:'near',name:'SYNTHETIC wallet',currency:'EUR',scope:'PERSONAL',type:'investment'},
  {id:'cash',provider:'cash',name:'SYNTHETIC cash',currency:'EUR',scope:'PERSONAL',type:'cash'},
 );
 for(const [id,from,to,amount,date] of [
  ['crypto-in','b','wallet',2500,'2090-02-14'],
  ['crypto-out','wallet','c',1200,'2090-02-19'],
  ['cash-in','b','cash',1000,'2090-02-22'],
 ] as const){
  const entryIds=[`${id}-debit`,`${id}-credit`];
  for(const [index,accountId] of [from,to].entries()){
   const minor=String(index?amount:-amount);
   entries.push({...entries[0]!,id:entryIds[index]!,accountId,amountMinor:minor,reportMinor:minor,date,occurredAt:date+'T12:00:00',
    direction:index?'credit':'debit',kind:index?'transfer_in':'transfer_out',inPeriod:date>=range.from&&date<=range.to});
  }
  routes.push({...routes[0]!,id,entryIds});
 }
 const scoped=entries.map(e=>({...e,inPeriod:!!e.date&&e.date>=range.from&&e.date<=range.to}));
 return {accounts,entries:scoped,accountEntryIds:scoped.map(e=>e.id),routes,range,flow:buildWaveLineage(scoped,accounts,routes,range),counts,cash};
}
