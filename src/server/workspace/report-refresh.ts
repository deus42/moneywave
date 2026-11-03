import {CATEGORY_GROUPS,policyCategoryCode} from '@/domain/category-policy';
import type {WorkspaceReport} from './model';
import {projectWaveReimbursements,type WaveReimbursementEvidence} from './wave-reimbursements';

/** One ledger entry after the derived-state refresh, with its classification before the refresh (RRF-01). */
export interface RefreshEntry {
 id:string;accountId:string;provider:string;scope:string;date:string;
 minor:string;currency:string;direction:'debit'|'credit';
 kind:string;kindBefore:string|null;description:string|null;
 categoryCode:string|null;categoryName:string|null;
 /** Signed EUR value (ledger sign); null when no valuation exists. */
 eur:string|null;
 movementLeg:boolean;
 sourceRecordId:string|null;sourceRow:number|null;parser:string|null;artifactSha:string|null;
 refundReportRowId:string|null;
}
export interface RefreshInput {report:WorkspaceReport;entries:RefreshEntry[];now:string;ledgerDigest:string;currentMonth:string;sourceLabel:string;
 /** The owner's row corrections; merchant history counts a corrected row in its corrected group and skips excluded rows. */
 overrides?:Readonly<Record<string,{category:string;excluded:boolean}>>}
export interface RefreshSummary {
 rows:{merchantHistory:number;category:number;unresolved:number;unknownTransfer:number;reimbursement:number};
 ignored:Record<string,number>;olderUnrepresented:number;
 income:number;tax:number;fees:number;olderUnclassified:number;monthsTouched:string[];monthsCreated:string[];sourcesAdded:number;
 rowsByMonth:Record<string,number>;evidenceByMonth:Record<string,number>;
}

const UNKNOWN_GROUP='Призначення не з’ясоване',UNRESOLVED_GROUP='Інше';
const baseGroup=(row:WorkspaceReport['rows'][number])=>row.homeGroup??row.group;
const positive=(eur:string|null)=>{if(eur===null)throw new Error('RRF_VALUATION_MISSING');const v=BigInt(eur);const abs=v<0n?-v:v;if(abs>BigInt(Number.MAX_SAFE_INTEGER))throw new Error('RRF_AMOUNT_RANGE');return Number(abs);};

/** The report group for a ledger category: its exact name when the report already uses it, else the category policy group. */
export function groupForCategory(groups:ReadonlySet<string>,code:string|null,name:string|null):string|undefined{
 if(name&&groups.has(name))return name;
 if(!code)return undefined;
 const policy=CATEGORY_GROUPS[policyCategoryCode(code.replace(/^personal-/u,'').replace(/-/gu,'_'))];
 return policy&&groups.has(policy)?policy:undefined;
}

/** Incremental append of new ledger operations to the curated report (RRF-03/04). Never rewrites existing rows or untouched months. */
export function projectReportRefresh(input:RefreshInput):{report:WorkspaceReport;summary:RefreshSummary}{
 const report:WorkspaceReport=structuredClone(input.report);
 const summary:RefreshSummary={rows:{merchantHistory:0,category:0,unresolved:0,unknownTransfer:0,reimbursement:0},ignored:{},olderUnrepresented:0,income:0,tax:0,fees:0,olderUnclassified:0,monthsTouched:[],monthsCreated:[],sourcesAdded:0,rowsByMonth:{},evidenceByMonth:{}};
 const represented=new Set(report.rows.flatMap(r=>[r.id,...r.sourceRefs.map(s=>s.ledgerEntryId).filter((v):v is string=>typeof v==='string')]));
 const byId=new Map(input.entries.map(e=>[e.id,e]));
 const lastRowDate=new Map<string,string>();
 // A row represents its own ledger entry and any entry bound through sourceRefs (e.g. original ZEN statement rows).
 for(const row of report.rows)for(const id of [row.id,...row.sourceRefs.map(s=>s.ledgerEntryId)]){const entry=typeof id==='string'?byId.get(id):undefined;if(entry&&(lastRowDate.get(entry.accountId)??'')<row.date)lastRowDate.set(entry.accountId,row.date);}
 const merchant=new Map<string,Set<string>>();
 for(const row of report.rows){
  const fix=input.overrides&&Object.hasOwn(input.overrides,row.id)?input.overrides[row.id]:undefined;
  if((fix?fix.excluded:row.excluded)||row.eur<=0||!['ledger','zen_statement'].includes(row.source))continue;
  const k=`${row.provider}|${row.description}`;const set=merchant.get(k)??new Set<string>();set.add(fix?.category??baseGroup(row));merchant.set(k,set);
 }
 const groups=new Set(report.rows.filter(r=>!r.excluded&&r.eur>0).map(baseGroup));
 const months=new Map(report.months.map(m=>[m.month,m]));
 const before=new Map(report.months.map(m=>[m.month,JSON.stringify(m)]));
 const touch=(month:string)=>{let m=months.get(month);if(!m){m={month,income:0,tax:0,bank:0,netSpending:0,grossSpending:0,partial:true,unknown:0,fx:null,manualOnly:false};months.set(month,m);summary.monthsCreated.push(month);}return m;};
 const contributing=new Set<string>();let latest=report.coverage.end;
 const note=(e:RefreshEntry)=>{if(e.artifactSha)contributing.add(e.artifactSha);if(e.date>latest)latest=e.date;};
 const counted=(e:RefreshEntry)=>{const k=`${e.provider}|${e.date.slice(0,7)}`;summary.rowsByMonth[k]=(summary.rowsByMonth[k]??0)+1;};
 const refs=(e:RefreshEntry)=>[{source:'canonical_statement',ledgerEntryId:e.id,sourceRecordId:e.sourceRecordId,parser:e.parser,row:e.sourceRow}];
 const reimbursements:WaveReimbursementEvidence[]=[];
 for(const e of input.entries){
  if(e.scope!=='PERSONAL'||represented.has(e.id))continue;
  const cutoff=lastRowDate.get(e.accountId);
  if(!cutoff||e.date<=cutoff){if(e.kind==='terminal_personal_expense')summary.olderUnrepresented++;continue;}
  // A payment to a person without a known recipient history has an unknown purpose, like the curated unknown transfers.
  const unknownPayee=e.kind==='terminal_personal_expense'&&e.categoryCode==='personal-p2p'&&merchant.get(`${e.provider}|${e.description??''}`)?.size!==1;
  if((e.kind==='unlinked_transfer_out'||unknownPayee)&&e.direction==='debit'){
   const eur=positive(e.eur);summary.rows.unknownTransfer++;
   report.rows.push({id:e.id,date:e.date,eur,group:UNKNOWN_GROUP,homeGroup:UNKNOWN_GROUP,description:e.description??'',provider:e.provider,source:'ledger',sourceRefs:refs(e),nativeEur:eur,nativeMinor:e.minor,currency:e.currency,originalCategory:e.categoryName,excluded:true,unresolved:true});
   touch(e.date.slice(0,7)).unknown+=eur;note(e);counted(e);continue;
  }
  if(e.kind==='terminal_personal_expense'&&e.direction==='debit'){
   const eur=positive(e.eur),history=merchant.get(`${e.provider}|${e.description??''}`);
   const fromHistory=history?.size===1?[...history][0]:undefined,fromCategory=groupForCategory(groups,e.categoryCode,e.categoryName);
   const group=fromHistory??fromCategory??UNRESOLVED_GROUP;
   if(fromHistory)summary.rows.merchantHistory++;else if(fromCategory)summary.rows.category++;else summary.rows.unresolved++;
   report.rows.push({id:e.id,date:e.date,eur,group,homeGroup:group,description:e.description??'',provider:e.provider,source:'ledger',sourceRefs:refs(e),nativeEur:eur,nativeMinor:e.minor,currency:e.currency,originalCategory:e.categoryName,excluded:false,unresolved:!fromHistory&&!fromCategory});
   // The summary subtracts unresolved cashflow rows from `unknown`; adding them here keeps unexplained transfers unchanged.
   const m=touch(e.date.slice(0,7));m.grossSpending+=eur;m.netSpending+=eur;if(!fromHistory&&!fromCategory)m.unknown+=eur;note(e);counted(e);continue;
  }
  if(e.direction==='credit'&&e.refundReportRowId){reimbursements.push({id:e.id,date:e.date,minor:e.minor,currency:e.currency,direction:e.direction,eur:e.eur===null?null:String(positive(e.eur)),provider:e.provider,sourceId:e.sourceRecordId??'',sourceRow:e.sourceRow??0,parser:e.parser??'',refundReportRowId:e.refundReportRowId});note(e);continue;}
  summary.ignored[e.kind]=(summary.ignored[e.kind]??0)+1;
 }
 // Business income, taxes and explicit fees count once: only entries classified by this refresh and dated after the
 // account's already-processed horizon. Older entries that were never classified are counted, not added to curated months.
 const horizon=new Map<string,string>();
 for(const e of input.entries)if(e.kindBefore&&e.kindBefore!=='unclassified'&&(horizon.get(e.accountId)??'')<e.date)horizon.set(e.accountId,e.date);
 const costIds=new Set(report.costRows.map(c=>c.sourceId).filter(Boolean));
 for(const e of input.entries){
  if(e.kindBefore===e.kind)continue;
  const processed=horizon.get(e.accountId);
  if(!processed||e.date<=processed){if(['business_income','tax','mandatory_payment','explicit_fee'].includes(e.kind))summary.olderUnclassified++;continue;}
  const tally=(kind:string)=>{const k=`${kind}|${e.date.slice(0,7)}`;summary.evidenceByMonth[k]=(summary.evidenceByMonth[k]??0)+1;};
  if(e.kind==='business_income'&&e.direction==='credit'){touch(e.date.slice(0,7)).income+=positive(e.eur);summary.income++;tally('income');note(e);}
  else if(['tax','mandatory_payment'].includes(e.kind)&&e.direction==='debit'&&!costIds.has(e.id)){const eur=positive(e.eur);touch(e.date.slice(0,7)).tax+=eur;report.costRows.push({date:e.date,eur,kind:'tax',label:(e.description??'Податок').slice(0,240),sourceId:e.id});summary.tax++;tally('tax');note(e);}
  else if(e.kind==='explicit_fee'&&e.direction==='debit'&&!e.movementLeg&&!costIds.has(e.id)){const eur=positive(e.eur);touch(e.date.slice(0,7)).bank+=eur;report.costRows.push({date:e.date,eur,kind:'bank',label:`${e.provider} · Комісія`,sourceId:e.id});summary.fees++;tally('fee');note(e);}
 }
 report.coverage={...report.coverage,end:latest>report.coverage.end?latest:report.coverage.end,generatedAt:input.now};
 const added=projectWaveReimbursements(report,reimbursements);summary.rows.reimbursement=added;
 for(const e of reimbursements){const row=report.rows.find(r=>r.id===e.id);if(row&&!input.report.rows.some(r=>r.id===e.id)){const m=touch(e.date.slice(0,7));m.grossSpending+=row.eur;m.netSpending+=row.eur;}}
 for(const [month,m] of months)if(before.get(month)!==JSON.stringify(m)||summary.monthsCreated.includes(month)){if(month===input.currentMonth)m.partial=true;summary.monthsTouched.push(month);}
 report.months=[...months.values()].sort((a,b)=>a.month.localeCompare(b.month));
 const known=new Set(report.sources.map(s=>s.sha256));
 for(const sha of [...contributing].sort())if(!known.has(sha)){report.sources.push({name:input.sourceLabel,sha256:sha});summary.sourcesAdded++;}
 report.ledgerDigest=input.ledgerDigest;
 summary.monthsTouched.sort();summary.monthsCreated.sort();
 return {report,summary};
}
