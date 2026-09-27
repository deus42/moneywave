import {investmentAttributionSchema} from '../workspace/investments';

const money=(value:string)=>{
 if(!/^-?(?:\d{1,3}(?:,\d{3})*|\d+)\.\d{2}$/u.test(value))throw new Error('INVESTMENT_AMOUNT_INVALID');
 return Number(value.replace(/[,.]/gu,''));
};

/** Aggregate source results only. Corporate-action symbols and option contracts keep their source identities. */
export function parseInvestmentAttribution(text:string,source:{sourceSha256:string;start:string;end:string}){
 const pages=text.split('\f').filter(p=>/^Performance by Symbol(?:\s| \(Cont\.\))/mu.test(p));
 let assetClass:'Stocks'|'ETFs'|'Options'|null=null,realized:number|undefined,unrealized:number|undefined;
 const instruments=[];
 for(const page of pages)for(const line of page.split('\n')){
  const columns=line.trim().split(/\s{2,}/u);
  if(['Stocks','ETFs','Options'].includes(line.trim())){assetClass=line.trim() as 'Stocks'|'ETFs'|'Options';continue;}
  if(columns[0]==='Cash'){assetClass=null;continue;}
  if(columns[0]==='Total'&&columns.length===6){unrealized=money(columns[4]);realized=money(columns[5]);continue;}
  if(!['Yes','No'].includes(columns.at(-1)??''))continue;
  if(!assetClass)continue;
  if(columns.length!==9)throw new Error('INVESTMENT_ATTRIBUTION_LAYOUT');
  instruments.push({symbol:columns[0],name:columns[1],assetClass,unrealized:money(columns[6]),realized:money(columns[7]),open:columns[8]==='Yes'});
 }
 if(realized===undefined||unrealized===undefined)throw new Error('INVESTMENT_ATTRIBUTION_MISSING');
 return investmentAttributionSchema.parse({...source,realized,unrealized,instruments});
}
