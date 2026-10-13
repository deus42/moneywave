import {readFile} from 'node:fs/promises';

// CIT-15–17 / MW-053: private, owner-authored ratings read from an ignored local file.
// Qualitative only; never fetched, written, logged or shipped in an image.
export const ADVICE_COUNTRIES=new Set('AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE GB US'.split(' '));
export interface AdviceProfileFact {text:string;source:string}
/** `weight`: share in the owner's overall rating; the weights of all criteria sum to 1. */
export interface AdviceCriterion {id:string;title:string;short:string;basis:string;weight:number;uses:number[]}
export interface AdviceScore {score:number;why:string}
export interface AdviceEntry {status:'offer'|'conditions'|'unconfirmed';why:string}
export interface CitizenshipAdvice {version:2;updatedAt:string;profile:AdviceProfileFact[];criteria:AdviceCriterion[];scores:Record<string,Record<string,AdviceScore>>;notes:Record<string,string>;entry?:Record<string,AdviceEntry>}
export interface CitizenshipAdviceSource {read():Promise<CitizenshipAdvice|null>}

const text=(v:unknown,max:number)=>typeof v==='string'&&v.trim().length>0&&v.length<=max&&!/[<>\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(v);
const list=(v:unknown,min:number,max:number):v is unknown[]=>Array.isArray(v)&&v.length>=min&&v.length<=max;
const record=(v:unknown):v is Record<string,unknown>=>Boolean(v)&&typeof v==='object'&&!Array.isArray(v);
export function validAdvice(v:unknown):v is CitizenshipAdvice{
 if(!record(v)||v.version!==2||typeof v.updatedAt!=='string'||!/^\d{4}-\d{2}-\d{2}$/u.test(v.updatedAt))return false;
 if(!list(v.profile,0,40)||!v.profile.every(p=>record(p)&&text(p.text,200)&&text(p.source,160)))return false;
 const profile=v.profile.length,ids=new Set<string>();
 if(!list(v.criteria,1,8)||!v.criteria.every(x=>{
  if(!record(x)||typeof x.id!=='string'||!/^[a-z][a-z0-9-]{0,23}$/u.test(x.id)||ids.has(x.id))return false;ids.add(x.id);
  return text(x.title,40)&&text(x.short,14)&&text(x.basis,260)&&typeof x.weight==='number'&&x.weight>0&&x.weight<=1&&list(x.uses,0,profile)&&x.uses.every(i=>Number.isSafeInteger(i)&&(i as number)>=0&&(i as number)<profile);
 }))return false;
 if(Math.abs((v.criteria as AdviceCriterion[]).reduce((sum,x)=>sum+x.weight,0)-1)>0.001)return false;
 // Every catalog country is rated on every criterion; partial tables would silently skew a ranking.
 if(!record(v.scores)||Object.keys(v.scores).length!==ADVICE_COUNTRIES.size)return false;
 for(const [code,row] of Object.entries(v.scores)){
  if(!ADVICE_COUNTRIES.has(code)||!record(row)||Object.keys(row).length!==ids.size)return false;
  for(const [id,cell] of Object.entries(row))if(!ids.has(id)||!record(cell)||!Number.isInteger(cell.score)||(cell.score as number)<1||(cell.score as number)>10||!text(cell.why,160))return false;
 }
 if(v.entry!==undefined&&(!record(v.entry)||Object.keys(v.entry).length!==ADVICE_COUNTRIES.size||!Object.entries(v.entry).every(([code,entry])=>ADVICE_COUNTRIES.has(code)&&record(entry)&&['offer','conditions','unconfirmed'].includes(entry.status as string)&&text(entry.why,200))))return false;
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
