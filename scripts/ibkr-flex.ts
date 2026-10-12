import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {isDeepStrictEqual} from 'node:util';
import type {EncryptedDatabase} from '../src/server/db/database';
import {parseXml} from '../src/server/integrations/api';
import {brokerageSchema,brokerObservationSchema} from '../src/server/workspace/brokerage';
import {parseMinorUnits} from '../src/domain/money';
const hash=(bytes:Buffer|string)=>createHash('sha256').update(bytes).digest('hex');
const list=(value:unknown):Record<string,unknown>[]=>{const rows=Array.isArray(value)?value:[value];if(rows.some(r=>!r||typeof r!=='object'||Array.isArray(r)))throw new Error('INTEGRATION_FLEX_LAYOUT');return rows as Record<string,unknown>[];};
const record=(v:unknown)=>list(v)[0]!;
const money=(value:unknown)=>{if(typeof value!=='string'||! /^-?\d+(?:\.\d{1,2})?$/u.test(value))throw new Error('INTEGRATION_FLEX_LAYOUT');const n=Number(parseMinorUnits(value,'USD'));if(!Number.isSafeInteger(n))throw new Error('INTEGRATION_FLEX_LAYOUT');return n;};
export function parseFlexNav(bytes:Buffer,identity:string,today:string){
 const root=record(parseXml(bytes.toString('utf8')).FlexQueryResponse),statements=list(record(root.FlexStatements).FlexStatement);
 if(statements.length!==1||statements[0]!.accountId!==identity)throw new Error('INTEGRATION_ACCOUNT_UNRECOGNIZED');
 const statement=statements[0]!,info=record(statement.AccountInformation);
 if(info.accountId!==identity||info.currency!=='USD')throw new Error('INTEGRATION_CURRENCY_UNSUPPORTED');
 const rows=list(record(statement.EquitySummaryInBase).EquitySummaryByReportDateInBase);
 if(!rows.length||rows.length>1200)throw new Error('INTEGRATION_FLEX_LAYOUT');
 const observations=rows.map(r=>{
  if(r.accountId!==identity||typeof r.reportDate!=='string'||!/^\d{8}$/u.test(r.reportDate))throw new Error('INTEGRATION_FLEX_LAYOUT');
  const date=`${r.reportDate.slice(0,4)}-${r.reportDate.slice(4,6)}-${r.reportDate.slice(6,8)}`;
  // The current product has three asset buckets. Never hide unrepresented positions or accruals inside them.
  for(const field of ['options','commodities','notes','interestAccruals','softDollars','dividendAccruals','slbCashCollateral','slbDirectSecuritiesBorrowed','slbDirectSecuritiesLent'])if(money(r[field])!==0)throw new Error('INTEGRATION_FLEX_ASSETS_UNSUPPORTED');
  if(date>today)throw new Error('INTEGRATION_FLEX_DATE');
  return brokerObservationSchema.parse({date,precision:'day',source:'statement',format:'flex',sourceSha256:hash(bytes),nav:money(r.total),cash:money(r.cash),equities:money(r.stock),fixedIncome:money(r.bonds)});
 }).sort((a,b)=>a.date.localeCompare(b.date));
 if(new Set(observations.map(o=>o.date)).size!==observations.length)throw new Error('INTEGRATION_FLEX_DATE');return observations;
}
export async function importFlexStatement(input:{database:EncryptedDatabase;bytes:Buffer;backup:()=>Promise<void>;now?:()=>Date;pdfIdentity?:(bytes:Buffer)=>Promise<string>}){
 const db=input.database,raw=await db.get<{report:string;state:string;revision:number}>(`SELECT r.payload_json AS report,s.payload_json AS state,s.revision FROM workspace_state s JOIN workspace_reports r ON r.digest=s.report_digest WHERE s.id=1`);
 if(!raw)throw new Error('INTEGRATION_FLEX_UNAVAILABLE');const report=JSON.parse(raw.report),prior=brokerageSchema.parse(report.brokerage);
 const source=await db.get<{bytes:Buffer}>('SELECT encrypted_bytes AS bytes FROM import_artifacts WHERE sha256=?',[prior.sourceSha256]);
 if(!source||hash(source.bytes)!==prior.sourceSha256||source.bytes.length>20e6)throw new Error('INTEGRATION_FLEX_BINDING');
 let identity:string;
 try{identity=await (input.pdfIdentity??(async bytes=>{
  const job=promisify(execFile)('/opt/homebrew/bin/pdftotext',['-layout','-','-'],{maxBuffer:10e6,timeout:15_000});job.child.stdin!.end(bytes);const {stdout}=await job;
  const ids=[...new Set([...stdout.matchAll(/ACCOUNT:\s+(U\d+)/gu)].map(m=>m[1]!))];if(ids.length!==1)throw new Error('INTEGRATION_FLEX_BINDING');return ids[0]!;
 }))(source.bytes);}finally{source.bytes.fill(0);}
 const root=record(parseXml(input.bytes.toString('utf8')).FlexQueryResponse),statements=list(record(root.FlexStatements).FlexStatement);
 if(statements.length!==1||statements[0]!.accountId!==identity)throw new Error('INTEGRATION_ACCOUNT_UNRECOGNIZED');
 const digest=hash(input.bytes),saved=await db.get<{bytes:Buffer}>('SELECT encrypted_bytes AS bytes FROM import_artifacts WHERE sha256=?',[digest]);
 if(saved){try{if(hash(saved.bytes)!==digest)throw new Error('INTEGRATION_FLEX_READBACK');}finally{saved.bytes.fill(0);}}
 await input.backup();
 // Retain owned report bytes even when NAV processing is unsupported; no ledger or report values are inferred.
 await db.transaction(async()=>{
  await db.run('INSERT OR IGNORE INTO import_artifacts(id,sha256,encrypted_bytes,size_bytes,parser_kind,parser_version) VALUES(?,?,?,?,?,?)',['flex:'+digest,digest,input.bytes,input.bytes.length,'ibkr_flex','1']);
  const check=await db.get<{bytes:Buffer}>('SELECT encrypted_bytes AS bytes FROM import_artifacts WHERE sha256=?',[digest]);try{if(!check||hash(check.bytes)!==digest)throw new Error('INTEGRATION_FLEX_READBACK');}finally{check?.bytes.fill(0);}
 });
 const observations=parseFlexNav(input.bytes,identity,(input.now?.()??new Date()).toISOString().slice(0,10)),merged=[...prior.observations];
 for(const next of observations){const old=merged.find(o=>o.date===next.date);if(old){if(old.nav!==next.nav||old.cash!==next.cash||old.equities!==next.equities||old.fixedIncome!==next.fixedIncome)throw new Error('INTEGRATION_FLEX_CONFLICT');}else merged.push(next);}
 const data=brokerageSchema.parse({...prior,observations:merged.sort((a,b)=>a.date.localeCompare(b.date))});
 if(saved&&isDeepStrictEqual(data,prior))return;
 await db.transaction(async()=>{
  const current=await db.get<{report:string;state:string;revision:number}>(`SELECT r.payload_json AS report,s.payload_json AS state,s.revision FROM workspace_state s JOIN workspace_reports r ON r.digest=s.report_digest WHERE s.id=1`);
  if(!isDeepStrictEqual(current,raw))throw new Error('INTEGRATION_BUSY');
  await db.run('INSERT OR IGNORE INTO import_artifacts(id,sha256,encrypted_bytes,size_bytes,parser_kind,parser_version) VALUES(?,?,?,?,?,?)',['flex:'+digest,digest,input.bytes,input.bytes.length,'ibkr_flex','1']);
  const payload=JSON.stringify({...report,brokerage:data}),reportDigest=hash(payload);
  await db.run('INSERT OR IGNORE INTO workspace_reports(digest,payload_json) VALUES(?,?)',[reportDigest,payload]);
  await db.run("INSERT INTO workspace_history(revision,action,before_json,after_json) VALUES(?,'report_refresh',?,?)",[raw.revision+1,raw.state,raw.state]);
  await db.run('UPDATE workspace_state SET report_digest=?,revision=? WHERE id=1',[reportDigest,raw.revision+1]);
  const check=await db.get<{report:string;state:string}>(`SELECT r.payload_json AS report,s.payload_json AS state FROM workspace_state s JOIN workspace_reports r ON r.digest=s.report_digest WHERE s.id=1`),artifact=await db.get<{bytes:Buffer}>('SELECT encrypted_bytes AS bytes FROM import_artifacts WHERE sha256=?',[digest]);
  try{if(check?.report!==payload||check.state!==raw.state||!artifact||hash(artifact.bytes)!==digest)throw new Error('INTEGRATION_FLEX_READBACK');}finally{artifact?.bytes.fill(0);}
 });
}
