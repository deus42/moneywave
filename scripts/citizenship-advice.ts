import {readFile} from 'node:fs/promises';

// CIT-15–17 / MW-053: private, owner-authored ratings read from an ignored local file.
// CIT-41 permits one bounded private annual-income scenario. Never logged or shipped in an image.
const LEGACY_COUNTRIES='AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE GB US'.split(' ');
export const ADVICE_COUNTRIES=new Set([...LEGACY_COUNTRIES,'CH','NO','CA','AU','NZ']);
export interface AdviceProfileFact {text:string;source:string}
/** `weight`: share in the owner's overall rating; the weights of all criteria sum to 1. */
export interface AdviceComponent {id:string;title:string;basis:string;weight:number}
export interface AdviceCriterion {id:string;title:string;short:string;basis:string;weight:number;uses:number[];components?:AdviceComponent[]}
export interface AdviceLeafScore {score:number;why:string}
export interface AdviceScore extends AdviceLeafScore {components?:Record<string,AdviceLeafScore>}
export interface AdviceEntry {status:'offer'|'conditions'|'unconfirmed';why:string}
export interface AdviceTaxScenario {annualIncomeEur:number;periodStart:string;periodEnd:string;observedAt:string;source:string}
export interface CitizenshipAdvice {version:2;updatedAt:string;profile:AdviceProfileFact[];criteria:AdviceCriterion[];scores:Record<string,Record<string,AdviceScore>>;notes:Record<string,string>;entry?:Record<string,AdviceEntry>;taxScenario?:AdviceTaxScenario}
export interface CitizenshipAdviceSource {read():Promise<CitizenshipAdvice|null>}

const text=(v:unknown,max:number)=>typeof v==='string'&&v.trim().length>0&&v.length<=max&&!/[<>\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(v);
const list=(v:unknown,min:number,max:number):v is unknown[]=>Array.isArray(v)&&v.length>=min&&v.length<=max;
const record=(v:unknown):v is Record<string,unknown>=>Boolean(v)&&typeof v==='object'&&!Array.isArray(v);
const calendarDate=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/u.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const weight=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>0&&v<=1;
const identifier=(v:unknown):v is string=>typeof v==='string'&&/^[a-z][a-z0-9-]{0,23}$/u.test(v);
const leaf=(v:unknown):v is AdviceLeafScore=>record(v)&&Number.isInteger(v.score)&&(v.score as number)>=1&&(v.score as number)<=10&&text(v.why,160)&&v.components===undefined;
function validComponents(v:unknown):v is AdviceComponent[]{
 if(!list(v,2,4))return false;
 const ids=new Set<string>();
 for(const c of v){
  if(!record(c)||!identifier(c.id)||ids.has(c.id)||!text(c.title,40)||!text(c.basis,260)||!weight(c.weight)||c.components!==undefined)return false;
  ids.add(c.id);
 }
 return Math.abs((v as AdviceComponent[]).reduce((s,c)=>s+c.weight,0)-1)<0.000001;
}
export function validAdvice(v:unknown):v is CitizenshipAdvice{
 if(!record(v)||v.version!==2||typeof v.updatedAt!=='string'||!/^\d{4}-\d{2}-\d{2}$/u.test(v.updatedAt))return false;
 if(!list(v.profile,0,40)||!v.profile.every(p=>record(p)&&text(p.text,200)&&text(p.source,160)))return false;
 const profile=v.profile.length,ids=new Set<string>();
 if(!list(v.criteria,1,13)||!v.criteria.every(x=>{
  if(!record(x)||!identifier(x.id)||ids.has(x.id))return false;ids.add(x.id);
  return text(x.title,40)&&text(x.short,24)&&text(x.basis,260)&&weight(x.weight)&&list(x.uses,0,profile)&&x.uses.every(i=>Number.isSafeInteger(i)&&(i as number)>=0&&(i as number)<profile)&&(x.components===undefined||validComponents(x.components));
 }))return false;
 if(Math.abs((v.criteria as AdviceCriterion[]).reduce((sum,x)=>sum+x.weight,0)-1)>0.001)return false;
 // CIT-50: old advice remains valid; new countries are optional, authored rows must be complete.
 if(!record(v.scores)||!LEGACY_COUNTRIES.every(code=>Object.hasOwn(v.scores as object,code)))return false;
 for(const [code,row] of Object.entries(v.scores)){
  if(!ADVICE_COUNTRIES.has(code)||!record(row)||Object.keys(row).length!==ids.size)return false;
  for(const [id,cell] of Object.entries(row)){
   if(!ids.has(id)||!record(cell)||!text(cell.why,160))return false;
   const components=(v.criteria as AdviceCriterion[]).find(c=>c.id===id)?.components;
   if(!components){if(!leaf(cell))return false;continue;}
   if(!record(cell.components)||Object.keys(cell.components).length!==components.length)return false;
   const parts=cell.components;
   if(!components.every(c=>leaf(parts[c.id])))return false;
   const mean=components.reduce((s,c)=>s+c.weight*(parts[c.id] as AdviceLeafScore).score,0);
   if(typeof cell.score!=='number'||!Number.isFinite(cell.score)||cell.score<1||cell.score>10||Math.abs(cell.score-mean)>0.000001)return false;
  }
 }
 if(v.taxScenario!==undefined){const t=v.taxScenario;if(!record(t)||Object.keys(t).some(k=>!['annualIncomeEur','periodStart','periodEnd','observedAt','source'].includes(k))||typeof t.annualIncomeEur!=='number'||!Number.isFinite(t.annualIncomeEur)||t.annualIncomeEur<=0||t.annualIncomeEur>1e9||!text(t.source,200)||!['periodStart','periodEnd','observedAt'].every(k=>calendarDate(t[k]))||String(t.periodStart)>String(t.periodEnd)||String(t.periodEnd)>String(t.observedAt))return false;}
 if(v.entry!==undefined&&(!record(v.entry)||!LEGACY_COUNTRIES.every(code=>Object.hasOwn(v.entry as object,code))||!Object.entries(v.entry).every(([code,entry])=>ADVICE_COUNTRIES.has(code)&&record(entry)&&['offer','conditions','unconfirmed'].includes(entry.status as string)&&text(entry.why,200))))return false;
 return record(v.notes)&&Object.entries(v.notes).every(([code,note])=>ADVICE_COUNTRIES.has(code)&&text(note,200));
}
export class LocalCitizenshipAdvice implements CitizenshipAdviceSource{
 private readonly path:string;
 constructor(path:string){this.path=path;}
 async read():Promise<CitizenshipAdvice|null>{
  try{const raw=await readFile(this.path,'utf8');if(raw.length>256*1024)return null;const v:unknown=JSON.parse(raw);return validAdvice(v)?v:null;}
  catch{return null;}
 }
}
