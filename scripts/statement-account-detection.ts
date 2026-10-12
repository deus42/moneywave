import {monobankCsvBinding} from './monobank-csv-binding';
import {apiStatementAdapter} from '../src/server/import/api-statement';
import {parse} from 'csv-parse/sync';
import {hmacIdentifier} from '../src/domain/privacy';
import {WiseStatementAdapter} from '../src/server/import/wise';
import {RevolutStatementAdapter} from '../src/server/import/revolut';
import type {EncryptedDatabase} from '../src/server/db/database';
import type {StatementDetection} from './account-statements';
import {deriveIdentifierHmacKey} from '../src/server/secrets/key-derivation';
import {ErsteStatementAdapter} from '../src/server/import/erste';
import {ErsteGeorgeStatementAdapter} from '../src/server/import/erste-george';
import {ZenStatementAdapter} from '../src/server/import/zen';
import {MonobankStatementAdapter} from '../src/server/import/monobank';
import {PrivatPersonalStatementAdapter} from '../src/server/import/privat-personal';
import {PrivatFopJournalAdapter} from '../src/server/import/privat-fop';

interface Identifier {identifierHash:string;currencies:string[]}
interface Inspection {provider:string;kind:'account'|'instrument';identifiers:Identifier[];fop?:boolean;allKnown?:boolean;formula?:boolean}
const result=(status:StatementDetection['status'],accountId:string|null=null):StatementDetection=>({status,accountId,basis:accountId?'identifier':null});


/** Consolidated exports contain several currency sections for the same owned IBAN.
 * This inspects document structure only; amounts and transactions are not imported. */
export function consolidatedRevolutCurrencies(bytes:Buffer):string[]|null{
 let rows:string[][];
 try{rows=parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes),{bom:true,relax_column_count:true,max_record_size:65536}) as string[][];}catch{return null;}
 if(rows[0]?.[0]!=='Current Accounts Summaries'||rows.length>100100)return null;
 const end=rows.findIndex(r=>r[0]==='Current Accounts Transaction Statements');
 if(end<0||end>1000)return null;
 const blocks=rows.slice(0,end).flatMap((r,i)=>r[0]==='Current account details'?[i]:[]);
 if(!blocks.length)return null;
 const identities=new Set<string>(),currencies=new Set<string>();
 for(let n=0;n<blocks.length;n++){
  const start=blocks[n],block=rows.slice(start,blocks[n+1]??end);
  const identity=block.find(r=>r[0]==='Account Number (IBAN)')?.[1]?.replace(/ /gu,'');
  const currency=rows[start-2]?.[0]?.match(/\b[A-Z]{3}\b/gu);
  if(!identity||!/^([A-Z]{2}\d{2}[A-Z0-9]{10,30})$/u.test(identity)||currency?.length!==1||!block.some(r=>r[0]==='Financial institution name'&&r[1]==='Revolut Bank UAB'))return null;
  identities.add(identity);currencies.add(currency[0]);
 }
 if(identities.size!==1||!rows.slice(end).some(r=>r[0]==='Date'&&r[1]==='Description'&&r[2]==='Category'&&r[3]==='Money in/out'))return null;
 return [...currencies].sort();
}

async function detectBoundStatement(database:EncryptedDatabase,bytes:Buffer,identifierKey:Buffer):Promise<StatementDetection>{
 for(const provider of ['wise','revolut'] as const){
  const bindings=await database.all<{id:string;accountId:string;identifier:string}>(`SELECT m.id,a.id AS accountId,a.identifier_hmac AS identifier FROM manual_position_series m JOIN accounts a ON a.id=m.account_id JOIN providers p ON p.id=a.provider_id WHERE m.provider_code=? AND p.code=? AND m.position_kind='bank' AND m.currency='EUR' AND a.currency='EUR'`,[provider,provider]);
  if(!bindings.length)continue;
  const consolidated=provider==='revolut'?consolidatedRevolutCurrencies(bytes):null;
  const matches=new Set<string>();let recognized=false;
  for(const binding of bindings){
   const options={identifierKey,accountIdentifier:`${provider}-local-user-binding:${binding.id}`};
   try{
    const adapter=provider==='wise'?new WiseStatementAdapter(options):new RevolutStatementAdapter(options);
    // Even consolidated files must agree with the existing explicit local binding.
    const identity=consolidated?[{identifierHash:hmacIdentifier(options.accountIdentifier,identifierKey)}]:(()=>{const parsed=adapter.parse(bytes);if('headers' in parsed&&parsed.rows.some(r=>'hasFormula' in r&&r.hasFormula))throw new Error('FORMULA_NOT_ALLOWED');return adapter.discoverAccounts(parsed as never);})();
    recognized=true;
    if(consolidated&&!consolidated.includes('EUR'))continue;
    if(identity[0]?.identifierHash===binding.identifier)matches.add(binding.accountId);
   }catch{/* No raw parser data escapes. */}
  }
  if(recognized){
   if(bindings.length!==1||matches.size>1)return result('ambiguous');
   if(matches.size===1)return {...result('matched',[...matches][0]),basis:'existing_binding',...(consolidated?{currencies:consolidated}:{})};
   return result('unmatched');
  }
 }
 return result('unsupported');
}

/** Existing parsers discover explicit identity; no normalization or financial writes. */
export async function detectStatementAccount(database:EncryptedDatabase,bytes:Buffer,databaseKey:Buffer):Promise<StatementDetection>{
 const identifierKey=deriveIdentifierHmacKey(databaseKey);
 try{
  const options={identifierKey};
  const inspectors:Array<()=>Inspection>=[
   ...(['monobank','privatbank'] as const).map(provider=>()=>{const adapter=apiStatementAdapter(provider,identifierKey),info=adapter.inspect(bytes);return {provider,kind:'account' as const,identifiers:info.identifiers,allKnown:true,...(provider==='privatbank'?{fop:true}:{})};}),
   ()=>{const a=new ErsteStatementAdapter(options),p=a.parse(bytes);return {provider:'erste',kind:'account',identifiers:a.discoverAccounts(p)};},
   ()=>{const a=new ErsteGeorgeStatementAdapter(options),p=a.parse(bytes);return {provider:'erste',kind:'account',identifiers:a.discoverAccounts(p),allKnown:true};},
   ()=>{const a=new ZenStatementAdapter(options),p=a.parse(bytes);return {provider:'zen',kind:'account',identifiers:a.discoverAccounts(p)};},
   ()=>{const a=new MonobankStatementAdapter(options),p=a.parse(bytes);return {provider:'monobank',kind:'account',identifiers:a.discoverAccounts(p),formula:p.rows.some(r=>r.hasFormula)};},
   ()=>{const a=new PrivatPersonalStatementAdapter(options),p=a.parse(bytes);return {provider:'privatbank',kind:'instrument',identifiers:a.discoverInstruments(p),formula:p.rows.some(r=>r.hasFormula)};},
   ()=>{const a=new PrivatFopJournalAdapter(options),p=a.parse(bytes);return {provider:'privatbank',kind:'account',identifiers:a.discoverAccounts(p),fop:true,formula:p.rows.some(r=>r.hasFormula)};},
  ];
  let inspection:Inspection|undefined;
  for(const inspect of inspectors){try{inspection=inspect();break;}catch{/* Unsupported input is data, never a raw parser error. */}}
  if(!inspection){const csv=await monobankCsvBinding(database,bytes);if(csv.status!=='unsupported')return {...result(csv.status,csv.accountId??null),basis:csv.accountId?'existing_binding':null};return await detectBoundStatement(database,bytes,identifierKey);}
  if(inspection.formula)return result('unsupported');
  const accounts=await database.all<{id:string;currency:string;scope:string;identifier:string|null}>(`SELECT a.id,a.currency,a.owner_scope AS scope,${inspection.kind==='instrument'?'i.identifier_hmac':'a.identifier_hmac'} AS identifier FROM accounts a JOIN providers p ON p.id=a.provider_id ${inspection.kind==='instrument'?'JOIN account_instruments i ON i.account_id=a.id':''} WHERE p.code=?`,[inspection.provider]);
  const matched=new Set<string>();let missing=false,conflicting=false;
  for(const identity of inspection.identifiers){
   for(const currency of identity.currencies){
    const known=accounts.filter(a=>a.identifier===identity.identifierHash&&a.currency===currency&&(!inspection!.fop||a.scope==='SOLE_PROPRIETOR'));
    if(!known.length)missing=true;
    if(new Set(known.map(a=>a.id)).size>1)conflicting=true;
    for(const account of known)matched.add(account.id);
   }
  }
  if(conflicting||matched.size>0&&missing&&(!inspection.fop||inspection.allKnown))return result('ambiguous');
  if(matched.size){const accountIds=[...matched].sort();return {...result('matched',accountIds[0]),...(accountIds.length>1?{accountIds}:{})};}
  return result('unmatched');
 }finally{identifierKey.fill(0);}
}
