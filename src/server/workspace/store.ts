import {validateOperationSplits} from './operation-splits';
import { createHash } from 'node:crypto';
import {validCryptoCloses,validCryptoQuotes,type CryptoCloses,type CryptoQuotes} from '../../../scripts/crypto-market-quotes';
import {cryptoHistorySchema} from './crypto-history';
import {validateInvestmentBinding} from './investments';
import type { EncryptedDatabase } from '@/server/db/database';
import { changeState, initialState, isCashflowRow, mutationSchema, reportSchema, stateSchema, type WorkspaceReport, type WorkspaceState } from './model';
import {inheritNewRefundCorrections,normalizeReportCategories,normalizeWorkspaceCategories} from './category-policy';
import {cashAccounts,prepareCashExpense} from './cash-expenses';
import {cashHistory} from './cash-history';
import {CASH_ACTIONS,CASH_FIELDS,cashFacts,prepareCashBalance,prepareCashRecurring} from './cash-ledger';
import {policyCategoryGroup} from '@/domain/category-policy';
import {nearPerformance,readNearPerformanceEvidence} from './near-performance';
import {categoryInsights,categoryInsightsRequest,readBudgetAccountEvidence} from './category-insights';

export async function ledgerFingerprint(db: EncryptedDatabase): Promise<string> {
  const hash = createHash('sha256');
  for (const table of ['ledger_entries','source_records','import_artifacts','balance_snapshots','category_assignments','movement_groups','movement_legs','cost_components','manual_position_facts']) {
    hash.update(table);
    // Hash the entire original evidence locally, including bytes, without logging it.
    for (const row of await db.all<Record<string, unknown>>(`SELECT * FROM ${table}${table==='import_artifacts'?" WHERE parser_kind<>'statement_upload'":''} ORDER BY rowid`)) hash.update(JSON.stringify(row));
  }
  return hash.digest('hex');
}

export class WorkspaceStore {
  #queue: Promise<unknown> = Promise.resolve();
  constructor(private readonly db: EncryptedDatabase, private readonly now = () => new Date()) {}
  serialize<T>(operation:()=>Promise<T>):Promise<T>{const pending=this.#queue.then(operation);this.#queue=pending.catch(()=>undefined);return pending;}
  cashAccounts(){return cashAccounts(this.db);}
  async categoryInsights(input:unknown){
    const request=categoryInsightsRequest.parse(input);
    return this.serialize(async()=>{
      const stamp=await this.version(),current=await this.read();
      if(current.revision!==request.revision)throw new Error('REVISION_CONFLICT');
      const today=this.now().toISOString().slice(0,10);
      const evidence=await readBudgetAccountEvidence(this.db,current.report,today);
      const result=categoryInsights(current.report,current.state,request.category,request.period,today,evidence);
      if(await this.version()!==stamp)throw new Error('REVISION_CONFLICT');
      return {...result,revision:current.revision,reportDigest:current.digest};
    });
  }
  cashHistory(state:WorkspaceState){const today=this.now().toISOString().slice(0,10);return cashHistory(this.db,today,cashFacts(state,today));}
  async nearPerformance(report:WorkspaceReport,asOf:string){
    if(!report.nearLedger)return null;
    const evidence=await readNearPerformanceEvidence(this.db,report.nearLedger),eur=nearPerformance(report,asOf,evidence);
    return eur?{...eur,usdt:nearPerformance(report,asOf,evidence,'USDT')}:null;
  }
  /** The workspace revision alone: chapter switches reuse loaded data while it is unchanged (UIN-08). */
  async revision():Promise<number> {
    const row = await this.db.get<{revision:number}>('SELECT revision FROM workspace_state WHERE id=1');
    if (!row) throw new Error('WORKSPACE_NOT_INITIALIZED');
    return row.revision;
  }
  /** Saved public valuation evidence; no network request or financial write on reads. */
  async cryptoQuotes():Promise<CryptoQuotes[]> {
    const rows=await this.db.all<{after_json:string}>(`SELECT after_json FROM workspace_history WHERE action='crypto_quote_refresh' ORDER BY revision DESC`);
    return rows.map(row=>{
      const quote:unknown=JSON.parse(row.after_json);
      if(!validCryptoQuotes(quote,this.now()))throw new Error('CRYPTO_QUOTES_INVALID');
      return quote;
    });
  }
  /** Saved public daily closes for days that no owner refresh covered (capital history backfill). */
  async cryptoCloses():Promise<CryptoCloses[]> {
    const rows=await this.db.all<{after_json:string}>(`SELECT after_json FROM workspace_history WHERE action='crypto_daily_close' ORDER BY revision DESC`);
    return rows.map(row=>{
      const closes:unknown=JSON.parse(row.after_json);
      if(!validCryptoCloses(closes,this.now()))throw new Error('CRYPTO_CLOSES_INVALID');
      return closes;
    });
  }
  /** Existing encrypted journal, verified backup first, with source/report/overlay bytes preserved. Daily closes, when
      given, join the same backup and transaction; `versions` are the store stamps around that transaction. */
  saveCryptoQuotes(input:CryptoQuotes,backup:()=>Promise<void>,closes:CryptoCloses|null=null):Promise<{revision:number;previousRevision:number;versions?:{before:string;after:string}}> {
    const payload=JSON.stringify(input),closesPayload=closes?JSON.stringify(closes):null;
    const pending=this.#queue.then(async()=>{
      const quote:unknown=JSON.parse(payload);
      if(!validCryptoQuotes(quote,this.now()))throw new Error('CRYPTO_QUOTES_INVALID');
      if(closesPayload&&!validCryptoCloses(JSON.parse(closesPayload),this.now()))throw new Error('CRYPTO_CLOSES_INVALID');
      const prior=(await this.cryptoQuotes())[0];
      if(prior&&quote.capturedAt<=prior.capturedAt){
        if(JSON.stringify(quote)!==JSON.stringify(prior))throw new Error('CRYPTO_QUOTES_CONFLICT');
        if(!closesPayload){const revision=await this.revision();return {revision,previousRevision:revision};}
      }
      await backup();
      return this.db.transaction(async()=>{
        // Another native connection may have saved the same quote while our backup was verifying.
        const latest=(await this.cryptoQuotes())[0],newQuote=!latest||quote.capturedAt>latest.capturedAt;
        if(!newQuote&&JSON.stringify(quote)!==JSON.stringify(latest))throw new Error('CRYPTO_QUOTES_CONFLICT');
        if(!newQuote&&!closesPayload){const revision=await this.revision();return {revision,previousRevision:revision};}
        const before=await this.version(),previousRevision=await this.revision(),entries:Array<[string,string]>=[];
        if(newQuote)entries.push(['crypto_quote_refresh',payload]);
        if(closesPayload)entries.push(['crypto_daily_close',closesPayload]);
        for(const [offset,[action,json]] of entries.entries())await this.db.run('INSERT INTO workspace_history(revision,action,before_json,after_json) VALUES(?,?,?,?)',[previousRevision+offset+1,action,'{}',json]);
        const revision=previousRevision+entries.length;
        await this.db.run('UPDATE workspace_state SET revision=? WHERE id=1',[revision]);
        for(const [offset,[action,json]] of entries.entries()){
          const saved=await this.db.get<{after_json:string}>('SELECT after_json FROM workspace_history WHERE revision=? AND action=?',[previousRevision+offset+1,action]);
          if(saved?.after_json!==json)throw new Error('CRYPTO_QUOTES_READBACK_FAILED');
        }
        if(await this.revision()!==revision)throw new Error('CRYPTO_QUOTES_READBACK_FAILED');
        return {revision,previousRevision,versions:{before,after:await this.version()}};
      });
    });
    this.#queue=pending.catch(()=>undefined);
    return pending;
  }
  /** Cheap change stamp for read caches: the workspace revision and report, commits by other database connections
      (data_version) and every change made through this connection (total_changes). */
  async version():Promise<string> {
    const row = await this.db.get<{revision:number;digest:string;dataVersion:number;changes:number}>(`
      SELECT s.revision, s.report_digest AS digest, (SELECT data_version FROM pragma_data_version) AS dataVersion,
        total_changes() AS changes FROM workspace_state s WHERE s.id=1`);
    if (!row) throw new Error('WORKSPACE_NOT_INITIALIZED');
    return `${row.revision}:${row.digest}:${row.dataVersion}:${row.changes}`;
  }
  async read() {
    const row = await this.db.get<{revision:number; state:string; report:string; digest:string}>(`
      SELECT s.revision, s.payload_json AS state, r.payload_json AS report, r.digest
      FROM workspace_state s JOIN workspace_reports r ON r.digest=s.report_digest WHERE s.id=1`);
    if (!row) throw new Error('WORKSPACE_NOT_INITIALIZED');
    const state=stateSchema.parse(JSON.parse(row.state));
    // Older released readers strip unknown overlay fields on save. The existing append-only cash action
    // history preserves the authoritative facts, including undo; each cash field comes from the newest
    // payload that carries it, so an older reader's cash write cannot erase a newer field (CSH-06).
    const actions=CASH_ACTIONS.map(()=>'?').join(',');
    for(const field of CASH_FIELDS){
      const journal=await this.db.get<{value:string}>(`SELECT json_extract(payload,'$.${field}') AS value FROM (
        SELECT h.revision,CASE WHEN h.action='undo' THEN p.before_json ELSE h.after_json END AS payload
        FROM workspace_history h LEFT JOIN workspace_history p ON p.revision=h.revision-1
        WHERE h.revision<=? AND (h.action IN (${actions}) OR (h.action='undo' AND p.action IN (${actions}))))
        WHERE json_type(payload,'$.${field}')='array' ORDER BY revision DESC LIMIT 1`,[row.revision,...CASH_ACTIONS,...CASH_ACTIONS]);
      if(journal)Object.assign(state,{[field]:stateSchema.shape[field].parse(JSON.parse(journal.value))});
    }
    for(const expense of [...state.cashExpenses,...state.cashRecurring])expense.category=policyCategoryGroup(expense.category);
    return { revision: row.revision, digest: row.digest, report: reportSchema.parse(JSON.parse(row.report)), state };
  }
  async seed(input: WorkspaceReport, refresh = false) {
    const report = normalizeReportCategories(reportSchema.parse(input));
    const existing = await this.db.get<{report_digest:string}>('SELECT report_digest FROM workspace_state WHERE id=1');
    if(existing&&report.cryptoHistory===undefined)report.cryptoHistory=(await this.read()).report.cryptoHistory;
    if(existing&&report.brokerage===undefined)report.brokerage=(await this.read()).report.brokerage;
    if(existing&&report.nearLedger===undefined)report.nearLedger=(await this.read()).report.nearLedger;
    if(existing&&report.cryptoTransfers===undefined)report.cryptoTransfers=(await this.read()).report.cryptoTransfers;
    if(existing&&report.investments===undefined)report.investments=(await this.read()).report.investments;
    if(report.investments)validateInvestmentBinding(report,report.investments);
    const payload = JSON.stringify(report), digest = createHash('sha256').update(payload).digest('hex');
    if (existing) {
      const current = await this.read();
      if (JSON.stringify(current.report) === payload) return { inserted: false, digest: existing.report_digest };
      if (!refresh) throw new Error('WORKSPACE_ALREADY_INITIALIZED');
    }
    const uniqueIds = new Set(report.rows.map(r => r.id));
    if (uniqueIds.size !== report.rows.length) throw new Error('DUPLICATE_REPORT_ROW');
    for (const m of report.months) {
      const actual = report.rows.filter(r => r.date.startsWith(m.month) && isCashflowRow(r)).reduce((a,r) => a + BigInt(r.eur),0n);
      if (actual !== BigInt(m.grossSpending)) throw new Error('REPORT_MONTH_MISMATCH');
    }
    if (existing) {
      await this.db.transaction(async () => {
        const current = await this.read();
        const referenced = [...Object.keys(current.state.overrides), ...current.state.collections.flatMap(c=>c.rowIds)];
        if (referenced.some(id=>!uniqueIds.has(id))) throw new Error('REFRESH_WOULD_ORPHAN_EDITS');
        let next = normalizeWorkspaceCategories(current.report,current.state);
        validateOperationSplits(report,next);
        for (const c of report.collections) {
          const edited = next.collections.find(old=>old.id===c.id);
          const oldSource = current.report.collections.find(old=>old.id===c.id);
          if (!edited || (oldSource && JSON.stringify(edited) === JSON.stringify(oldSource) && JSON.stringify(c) !== JSON.stringify(oldSource))) next = changeState(report,next,{action:'collection',revision:current.revision,collection:c});
        }
        inheritNewRefundCorrections(report,next);
        await this.db.run('INSERT OR IGNORE INTO workspace_reports(digest,payload_json) VALUES(?,?)',[digest,payload]);
        await this.db.run('INSERT INTO workspace_history(revision,action,before_json,after_json) VALUES(?,?,?,?)',[current.revision+1,'report_refresh',JSON.stringify(current.state),JSON.stringify(next)]);
        await this.db.run('UPDATE workspace_state SET report_digest=?,revision=?,payload_json=? WHERE id=1',[digest,current.revision+1,JSON.stringify(next)]);
      });
      return { inserted: true, digest };
    }
    let state = normalizeWorkspaceCategories(report,initialState(report));
    state.collections = [];
    for (const collection of report.collections) state = changeState(report,state,{action:'collection',revision:0,collection});
    await this.db.transaction(async () => {
      await this.db.run('INSERT INTO workspace_reports(digest,payload_json) VALUES(?,?)',[digest,payload]);
      await this.db.run('INSERT INTO workspace_state(id,report_digest,revision,payload_json) VALUES(1,?,0,?)',[digest,JSON.stringify(state)]);
    });
    return { inserted: true, digest };
  }
  /** Operator-only after a verified backup; preserve report and overlay bytes outside this field. */
  async installCryptoHistory(input:unknown,expectedRevision:number){
    const history=cryptoHistorySchema.parse(input);
    const pending=this.#queue.then(()=>this.db.transaction(async()=>{
      const current=await this.db.get<{revision:number;report:string;state:string}>(`SELECT s.revision,r.payload_json AS report,s.payload_json AS state FROM workspace_state s JOIN workspace_reports r ON r.digest=s.report_digest WHERE s.id=1`);
      if(!current)throw new Error('WORKSPACE_NOT_INITIALIZED');
      if(current.revision!==expectedRevision)throw new Error('REVISION_CONFLICT');
      const report=JSON.parse(current.report);
      if(JSON.stringify(report.cryptoHistory)===JSON.stringify(history))return {revision:current.revision,inserted:false};
      const payload=JSON.stringify({...report,cryptoHistory:history}),digest=createHash('sha256').update(payload).digest('hex');
      await this.db.run('INSERT OR IGNORE INTO workspace_reports(digest,payload_json) VALUES(?,?)',[digest,payload]);
      await this.db.run('INSERT INTO workspace_history(revision,action,before_json,after_json) VALUES(?,?,?,?)',[current.revision+1,'report_refresh',current.state,current.state]);
      await this.db.run('UPDATE workspace_state SET report_digest=?,revision=? WHERE id=1',[digest,current.revision+1]);
      return {revision:current.revision+1,inserted:true};
    }));
    this.#queue=pending.catch(()=>undefined);
    return pending;
  }
  async history() {
    return this.db.all<{revision:number; action:string; createdAt:string}>('SELECT revision,action,created_at AS createdAt FROM workspace_history ORDER BY revision DESC LIMIT 30');
  }
  /** Operator-only, backed-up reconciliation. A report and its reviewed overlay move together. */
  async reconcile(input: WorkspaceReport, overlay: WorkspaceState, expectedRevision: number) {
    const report=normalizeReportCategories(reportSchema.parse(input));
    if(report.cryptoHistory===undefined)report.cryptoHistory=(await this.read()).report.cryptoHistory;
    if(report.brokerage===undefined)report.brokerage=(await this.read()).report.brokerage;
    if(report.nearLedger===undefined)report.nearLedger=(await this.read()).report.nearLedger;
    if(report.cryptoTransfers===undefined)report.cryptoTransfers=(await this.read()).report.cryptoTransfers;
    if(report.investments===undefined)report.investments=(await this.read()).report.investments;
    if(report.investments)validateInvestmentBinding(report,report.investments);
    if(report.version!==2)throw new Error('RECONCILIATION_VERSION_REQUIRED');
    const state=stateSchema.parse(overlay),ids=new Set(report.rows.map(r=>r.id));
    if(ids.size!==report.rows.length)throw new Error('DUPLICATE_REPORT_ROW');
    for(const month of report.months)if(report.rows.filter(r=>isCashflowRow(r)&&r.date.startsWith(month.month)).reduce((n,r)=>n+BigInt(r.eur),0n)!==BigInt(month.grossSpending))throw new Error('REPORT_MONTH_MISMATCH');
    if(Object.keys(state.overrides).some(id=>!ids.has(id)))throw new Error('REFRESH_WOULD_ORPHAN_EDITS');
    let validated:WorkspaceState={...state,operationSplits:undefined,collections:[] as WorkspaceState['collections']};
    for(const collection of state.collections)validated=changeState(report,validated,{action:'collection',revision:expectedRevision,collection});
    validated.operationSplits=state.operationSplits;validateOperationSplits(report,validated);
    const payload=JSON.stringify(report),digest=createHash('sha256').update(payload).digest('hex');
    const pending=this.#queue.then(()=>this.db.transaction(async()=>{
      const current=await this.read();
      if(current.revision!==expectedRevision)throw new Error('REVISION_CONFLICT');
      if(current.report.ledgerDigest!==report.ledgerDigest)throw new Error('REPORT_LEDGER_CHANGED');
      if([...Object.keys(current.state.overrides),...current.state.collections.flatMap(c=>c.rowIds)].some(id=>!ids.has(id)))throw new Error('REFRESH_WOULD_ORPHAN_EDITS');
      if(current.digest===digest&&JSON.stringify(current.state)===JSON.stringify(validated))return {revision:current.revision,digest,inserted:false};
      await this.db.run('INSERT OR IGNORE INTO workspace_reports(digest,payload_json) VALUES(?,?)',[digest,payload]);
      await this.db.run('INSERT INTO workspace_history(revision,action,before_json,after_json) VALUES(?,?,?,?)',[current.revision+1,'report_refresh',JSON.stringify(current.state),JSON.stringify(validated)]);
      await this.db.run('UPDATE workspace_state SET report_digest=?,revision=?,payload_json=? WHERE id=1',[digest,current.revision+1,JSON.stringify(validated)]);
      return {revision:current.revision+1,digest,inserted:true};
    }));
    this.#queue=pending.catch(()=>undefined);
    return pending;
  }
  mutate(input: unknown): Promise<{revision:number}> {
    const mutation = mutationSchema.parse(input);
    const pending = this.#queue.then(() => this.db.transaction(async () => {
      const current = await this.read();
      if (mutation.revision !== current.revision) throw new Error('REVISION_CONFLICT');
      if (mutation.action === 'collection' && mutation.collection.manualPayment && mutation.collection.manualPayment.date > this.now().toISOString().slice(0,10)) throw new Error('FUTURE_MANUAL_PAYMENT');
      if (mutation.action === 'collection' && mutation.collection.payments?.some(p=>p.date>this.now().toISOString().slice(0,p.date.length))) throw new Error('FUTURE_MANUAL_PAYMENT');
      let next;
      if (mutation.action === 'undo') {
        const previous = await this.db.get<{before_json:string;action:string}>('SELECT before_json,action FROM workspace_history WHERE revision=?',[current.revision]);
        if (!previous || ['undo','report_refresh','statementUpload','statementProcess','crypto_quote_refresh','crypto_daily_close'].includes(previous.action)) throw new Error('NOTHING_TO_UNDO');
        next = stateSchema.parse(JSON.parse(previous.before_json));
        if(!CASH_ACTIONS.includes(previous.action))for(const field of CASH_FIELDS)Object.assign(next,{[field]:current.state[field]});
      } else if(mutation.action==='cashExpense'){
        const previous=current.state.cashExpenses.find(e=>e.id===mutation.expense.id);
        if(mutation.mode==='create'&&previous)throw new Error('CASH_EXPENSE_EXISTS');
        if(mutation.mode==='update'&&!previous)throw new Error('CASH_EXPENSE_NOT_FOUND');
        const expense=await prepareCashExpense(this.db,mutation.expense,this.now().toISOString().slice(0,10),previous);
        next=stateSchema.parse({...current.state,cashExpenses:[...current.state.cashExpenses.filter(e=>e.id!==expense.id),expense]});
      } else if(mutation.action==='cashRecurring'){
        const previous=current.state.cashRecurring.some(e=>e.id===mutation.recurring.id);
        if(mutation.mode==='create'&&previous)throw new Error('CASH_RECURRING_EXISTS');
        if(mutation.mode==='update'&&!previous)throw new Error('CASH_RECURRING_NOT_FOUND');
        const recurring=await prepareCashRecurring(this.db,mutation.recurring);
        next=stateSchema.parse({...current.state,cashRecurring:[...current.state.cashRecurring.filter(e=>e.id!==recurring.id),recurring]});
      } else if(mutation.action==='cashBalance'){
        const previous=current.state.cashBalances.some(e=>e.id===mutation.balance.id);
        if(mutation.mode==='create'&&previous)throw new Error('CASH_BALANCE_EXISTS');
        if(mutation.mode==='update'&&!previous)throw new Error('CASH_BALANCE_NOT_FOUND');
        const balance=await prepareCashBalance(this.db,mutation.balance,this.now().toISOString().slice(0,10),current.state.cashBalances);
        next=stateSchema.parse({...current.state,cashBalances:[...current.state.cashBalances.filter(e=>e.id!==balance.id),balance]});
      } else next = changeState(current.report,current.state,mutation);
      const revision = current.revision + 1;
      await this.db.run('INSERT INTO workspace_history(revision,action,before_json,after_json) VALUES(?,?,?,?)',[revision,mutation.action,JSON.stringify(current.state),JSON.stringify(next)]);
      await this.db.run('UPDATE workspace_state SET revision=?,payload_json=? WHERE id=1',[revision,JSON.stringify(next)]);
      return {revision};
    }));
    this.#queue = pending.catch(() => undefined);
    return pending;
  }
}
