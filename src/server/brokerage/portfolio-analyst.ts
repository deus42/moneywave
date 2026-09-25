import {brokerObservationSchema} from '../workspace/brokerage';
const months=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const money=(v:string)=>{if(!/^-?(?:\d{1,3}(?:,\d{3})*|\d+)\.\d{2}$/u.test(v))throw new Error('BROKER_AMOUNT_INVALID');return Number(v.replace(/[,.]/gu,''));};
const day=(v:string)=>{const m=/^(\w+) (\d{1,2}), (\d{4})$/u.exec(v);if(!m)throw new Error('BROKER_DATE_INVALID');const month=months.indexOf(m[1].slice(0,3))+1;if(!month)throw new Error('BROKER_DATE_INVALID');return `${m[3]}-${String(month).padStart(2,'0')}-${m[2].padStart(2,'0')}`;};
const endOfMonth=(m:string)=>new Date(Date.UTC(Number(m.slice(0,4)),Number(m.slice(5,7)),0)).toISOString().slice(0,10);
/** Only the explicitly supported English PortfolioAnalyst layout, never source prose instructions. */
export function parsePortfolioAnalyst(text:string){
 const pages=text.split('\f'),overview=pages.find(p=>/^Account Overview\s/mu.test(p));
 if(!overview||!overview.includes('TWR')||!overview.includes('BASE CURRENCY')||!/^\s*USD\s*$/mu.test(overview))throw new Error('BROKER_LAYOUT_UNSUPPORTED');
 const period=/Analysis Period: (\w+ \d{1,2}, \d{4}) - (\w+ \d{1,2}, \d{4})/u.exec(overview);
 const identity=/ACCOUNT:\s+(U\d+)/u.exec(overview);
 if(!period||!identity)throw new Error('BROKER_IDENTITY_MISSING');
 const start=day(period[1]),end=day(period[2]);
 const allocation=pages.filter(p=>/^Allocation by Asset Class(?:\s| \(Cont\.\))/mu.test(p));
 if(!allocation.length)throw new Error('BROKER_NAV_MISSING');
 const observations=[];
 for(const page of allocation)for(const line of page.split('\n')){
  const m=/^\s*([A-Z][a-z]{2}) (\d{4})\s+(-?[\d,]+\.\d{2})\s+(-?[\d,]+\.\d{2})\s+(-?[\d,]+\.\d{2})\s+(-?[\d,]+\.\d{2})\s*$/u.exec(line);
  if(!m)continue;
  const index=months.indexOf(m[1]);if(index<0)throw new Error('BROKER_DATE_INVALID');
  const month=`${m[2]}-${String(index+1).padStart(2,'0')}`,boundary=endOfMonth(month),date=boundary>end?end:boundary;
  observations.push(brokerObservationSchema.parse({date,precision:boundary>end?'day':'month',source:'statement',equities:money(m[3]),fixedIncome:money(m[4]),cash:money(m[5]),nav:money(m[6])}));
 }
 const count=(Number(end.slice(0,4))-Number(start.slice(0,4)))*12+Number(end.slice(5,7))-Number(start.slice(5,7))+1;
 if(observations.length!==count||observations[0]?.date.slice(0,7)!==start.slice(0,7)||observations.at(-1)?.date!==end)throw new Error('BROKER_NAV_COVERAGE');
 for(let i=1;i<observations.length;i++){
  const prior=observations[i-1].date.slice(0,7),next=new Date(`${prior}-01T00:00:00Z`);next.setUTCMonth(next.getUTCMonth()+1);
  if(observations[i].date.slice(0,7)!==next.toISOString().slice(0,7))throw new Error('BROKER_NAV_COVERAGE');
 }
 const amount=(label:string)=>{const m=new RegExp(`${label}\\s+(-?[\\d,]+\\.\\d{2})`,'u').exec(overview);if(!m)throw new Error('BROKER_STATISTIC_MISSING');return money(m[1]);};
 const twr=/(-?[\d,.]+)%[^\n]*\n\s*CUMULATIVE RETURN/u.exec(overview),drawdown=/Max Drawdown\s+([\d.]+)%/u.exec(overview);
 if(!twr||!drawdown)throw new Error('BROKER_STATISTIC_MISSING');
 const annualReturns:Array<{year:number;twr:number}>=[];
 for(const page of pages.filter(p=>p.startsWith('Historical Performance Benchmark Comparison (Cont.)'))){
  let years:number[]=[];
  for(const line of page.split('\n')){
   if(/^\s*(?:20\d\d\s+)*20\d\d\s*$/u.test(line))years=line.trim().split(/\s+/u).map(Number);
   if(/^Year\s/u.test(line)){
    const values=line.trim().split(/\s+/u).slice(1);
    if(values.length!==years.length*4)throw new Error('BROKER_RETURNS_LAYOUT');
    years.forEach((year,i)=>{const value=values[i*4+3];if(value!=='-')annualReturns.push({year,twr:Number(value)});});
   }
  }
 }
 const statistics={twr:Number(twr[1].replaceAll(',','')),drawdown:Number(drawdown[1]),beginningNav:amount('Beginning NAV'),endingNav:amount('Ending NAV'),mtm:amount('MTM'),netDeposits:amount('Deposits & Withdrawals'),dividends:amount('Dividends'),interest:amount('Interest'),fees:amount('Fees & Commissions'),other:amount('Other'),annualReturns:annualReturns.sort((a,b)=>a.year-b.year)};
 if(statistics.endingNav!==observations.at(-1)!.nav)throw new Error('BROKER_ENDING_NAV_MISMATCH');
 const cashFlows=[];
 for(const page of pages.filter(p=>/^Deposits and Withdrawals(?:\s| \(Cont\.\))/u.test(p)))for(const line of page.split('\n')){
  const m=/^\s*(\d{2})\/(\d{2})\/(\d{4})\s+(Deposit|Withdrawal)\s+.+?\s+(-?[\d,]+\.\d{2})\s*$/u.exec(line);
  if(!m)continue;
  const date=`${m[3]}-${m[1]}-${m[2]}`,amountMinor=money(m[5]);
  if((m[4]==='Deposit')!==(amountMinor>0)||date<start||date>end)throw new Error('BROKER_CASHFLOW_INVALID');
  cashFlows.push({date,amountMinor});
 }
 if(cashFlows.length&&Math.abs(cashFlows.reduce((n,f)=>n+f.amountMinor,0)-statistics.netDeposits)>2)throw new Error('BROKER_CASHFLOW_MISMATCH');
 return {identity:identity[1],start,end,observations,statistics,...(cashFlows.length?{cashFlows}: {})};
}
