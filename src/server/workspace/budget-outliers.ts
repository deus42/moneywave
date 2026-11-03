import {effectiveRows,isCashflowRow,type ReportRow,type WorkspaceReport,type WorkspaceState} from './model';
import {policyCategoryGroup} from '@/domain/category-policy';

type Payment = {id:string;date:string;amount:number};
type Baseline = {typical:number;mad:number;upperFence:number;largest:number;sampleCount:number;monthCount:number;partialHistory:boolean;from:string;to:string;history:Payment[]};
export type BudgetOutlier = {
  id:string;date:string;description:string;category:string;provider:string;amount:number;
  typical:number;excess:number;ratio:number;cohort:'description'|'category';normalUpTo?:number;reviewAbove?:number;
  sampleCount:number;monthCount:number;partialHistory:boolean;from:string;to:string;history:Payment[];
};
export type BudgetOutliers = {items:BudgetOutlier[];considered:number;comparable:number;insufficient:number};

const monthIndex=(month:string)=>Number(month.slice(0,4))*12+Number(month.slice(5,7))-1;
const monthEnd=(month:string)=>new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5,7)),0)).toISOString().slice(0,10);
const descriptionKey=(value:string)=>value.normalize('NFKC').trim().replace(/\s+/gu,' ').toLocaleLowerCase('uk');
const cohortKey=(row:ReportRow)=>JSON.stringify([row.group,row.currency??'',descriptionKey(row.description)]);
const categoryKey=(row:ReportRow)=>JSON.stringify([row.group,row.currency??'']);
// Owner-confirmed ordinary payment ranges, independent of monthly budget limits.
const normalAmounts=new Map([['Продукти',15000],['Кафе та ресторани',15000],['Подарунки',20000]]);
const eligible=(row:ReportRow)=>isCashflowRow(row)&&!row.unresolved&&!row.splitParent&&row.eur>0
  &&(!row.operationType||row.operationType==='expense')&&!row.trip&&row.spendingType!=='settlement'
  &&row.amountBasis!=='historical'&&/^\d{4}-\d{2}-\d{2}$/u.test(row.date);
function median(values:number[]):number {
  const sorted=[...values].sort((a,b)=>a-b),middle=Math.floor(sorted.length/2);
  return sorted.length%2?sorted[middle]:(sorted[middle-1]+sorted[middle])/2;
}

/** Read-only individual-payment signals. No monthly or category total participates in detection. */
export function budgetOutliers(report:WorkspaceReport,state:WorkspaceState,range:{from:string;to:string},today:string):BudgetOutliers {
  const rows=effectiveRows(report,state,today).filter(row=>eligible(row)&&row.date<=today);
  // Completeness describes coverage; resolved individual payments remain comparison evidence.
  const complete=new Set(report.months.filter(m=>!m.partial&&!m.manualOnly&&m.unknown===0
    &&m.month+'-01'>=report.coverage.start&&monthEnd(m.month)<=report.coverage.end&&monthEnd(m.month)<today).map(m=>m.month));
  const descriptions=new Map<string,ReportRow[]>();
  const categories=new Map<string,ReportRow[]>();
  for(const row of rows){
    const category=categoryKey(row),payments=categories.get(category)??[];payments.push(row);categories.set(category,payments);
    if(!descriptionKey(row.description))continue;
    const key=cohortKey(row),group=descriptions.get(key)??[];group.push(row);descriptions.set(key,group);
  }
  const cache=new Map<string,Baseline|null>();
  const baseline=(key:string,cohort:ReportRow[],targetMonth:string):Baseline|null=>{
    const cacheKey=JSON.stringify([key,targetMonth]);
    if(cache.has(cacheKey))return cache.get(cacheKey)!;
    const target=monthIndex(targetMonth),history=cohort.filter(row=>{
      const month=row.date.slice(0,7),index=monthIndex(month);
      return index<target&&index>=target-12;
    });
    const monthCount=new Set(history.map(row=>row.date.slice(0,7))).size;
    if(!history.length){cache.set(cacheKey,null);return null;}
    const amounts=history.map(row=>row.eur).sort((a,b)=>a-b),typical=median(amounts);
    const lower=amounts[Math.ceil(amounts.length*0.25)-1],upper=amounts[Math.ceil(amounts.length*0.75)-1];
    history.sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id));
    const result={typical,mad:median(amounts.map(amount=>Math.abs(amount-typical))),upperFence:upper+1.5*(upper-lower),largest:amounts.at(-1)!,sampleCount:history.length,monthCount,
      partialHistory:history.some(row=>!complete.has(row.date.slice(0,7))),
      from:history[0].date,to:history.at(-1)!.date,history:history.slice(-8).map(row=>({id:row.id,date:row.date,amount:row.eur}))};
    cache.set(cacheKey,result);return result;
  };
  const result:BudgetOutliers={items:[],considered:0,comparable:0,insufficient:0};
  for(const row of rows){
    const month=row.date.slice(0,7);
    if(month<range.from.slice(0,7)||month>range.to.slice(0,7))continue;
    result.considered++;
    const key=cohortKey(row),matching=descriptionKey(row.description)?baseline(key,descriptions.get(key)??[],month):null;
    const cohort:BudgetOutlier['cohort']=matching&&matching.sampleCount>=3&&matching.monthCount>=3?'description':'category';
    const category=categoryKey(row),reference=cohort==='description'?matching:baseline(category,categories.get(category)??[],month);
    if(!reference||(cohort==='category'&&(reference.sampleCount<12||reference.monthCount<3))){result.insufficient++;continue;}
    result.comparable++;
    const excess=row.eur-reference.typical,ratio=row.eur/reference.typical,normalUpTo=normalAmounts.get(policyCategoryGroup(row.group));
    const reviewAbove=cohort==='category'?Math.max(policyCategoryGroup(row.group)==='Авто'?50000:20000,reference.upperFence,(matching?.largest??0)*2):undefined;
    if(row.eur<=(normalUpTo??0)||(reviewAbove!==undefined&&row.eur<=reviewAbove)||excess<(cohort==='category'?10000:5000)||ratio<2||excess<=reference.mad*3.5/0.6745)continue;
    result.items.push({id:row.id,date:row.date,description:row.description,category:row.group,provider:row.provider,amount:row.eur,
      typical:reference.typical,excess,ratio,cohort,...(normalUpTo===undefined?{}:{normalUpTo}),...(reviewAbove===undefined?{}:{reviewAbove}),sampleCount:reference.sampleCount,
      monthCount:reference.monthCount,partialHistory:reference.partialHistory,from:reference.from,to:reference.to,history:reference.history});
  }
  result.items.sort((a,b)=>b.excess-a.excess||b.amount-a.amount||b.date.localeCompare(a.date)||a.id.localeCompare(b.id));
  return result;
}
