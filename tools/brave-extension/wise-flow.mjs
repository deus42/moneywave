/** Fixed EUR statement recipe, serialized into the already approved Wise origin. */
export function wiseStep(job,stage){
 if(window.__moneywaveExportStep!==stage){console.info('MoneyWave export step: '+stage);window.__moneywaveExportStep=stage;}
 const visible=e=>Boolean(e&&e.getClientRects().length),text=e=>(e?.textContent||'').trim();
 const buttons=()=>[...document.querySelectorAll('button')].filter(visible),exact=name=>buttons().filter(e=>text(e)===name);
 const field=name=>{const labels=[...document.querySelectorAll('label')].filter(e=>visible(e)&&text(e)===name);if(labels.length!==1)return null;return document.getElementById(labels[0].htmlFor);};
 const dateLabel=d=>new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(d+'T00:00:00Z'));
 const waiting=next=>({state:'exporting',stage:next||stage}),click=(items,next)=>{if(items.length!==1||items[0].disabled)return {state:'layout'};items[0].focus();items[0].click();return waiting(next);};
 if(location.origin!=='https://wise.com')return {state:'layout'};
 if(/\/login\b/.test(location.pathname)||[...document.querySelectorAll('input[type=password]')].some(visible)||document.querySelector('h1')?.textContent.includes('Verify with your passkey'))return {state:'login',stage};
 if(stage==='account'){
  if([...document.querySelectorAll('h1')].some(e=>visible(e)&&text(e)==='Create a statement'))return waiting('form');
  if(exact('Create a statement').length)return click(exact('Create a statement'),'form');
  const statementChoice=field('StatementsCreate a statement or download a past one.');
  if(statementChoice&&statementChoice.tagName==='BUTTON'&&visible(statementChoice))return click([statementChoice],'account');
  const statements=buttons().filter(e=>/^StatementsCreate a statement or download a past one\.$/.test(text(e)));if(statements.length)return click(statements,'account');
  const links=[...document.querySelectorAll('a[href]')].filter(e=>visible(e)&&new URL(e.href,location.href).origin===location.origin);
  const statementLink=links.filter(e=>new URL(e.href,location.href).pathname.replace(/\/$/,'')==='/balances/statements');
  if(statementLink.length===1){statementLink[0].click();return waiting();}
  if(exact('Download statement').length)return click(exact('Back'),'account');
  if(location.pathname.startsWith('/balances/statements')||location.pathname.replace(/\/$/,'')==='/your-account')return waiting();
  const profile=links.filter(e=>new URL(e.href,location.href).pathname.replace(/\/$/,'')==='/your-account');
  if(profile.length===1){profile[0].click();return waiting();}return waiting();
 }
 if(stage==='form'){
  const from=field('Start date');if(!from||!field('End date'))return waiting();
  from.click();return waiting('from-calendar:0');
 }
 if(/^(from|to)-calendar:\d+$/.test(stage)){
  const [side,attempt]=stage.split('-calendar:'),date=side==='from'?job.from:job.to;
  const day=buttons().filter(e=>e.getAttribute('aria-label')===dateLabel(date)||e.getAttribute('aria-label')===dateLabel(date)+', selected day');
  if(day.length===1)return click(day,side==='from'?'to-open':'currency');
  const headers=buttons().filter(e=>e.getAttribute('aria-label')==='Go to 20 year view'||text(e).includes('Go to 20 year view'));
  const months=['January','February','March','April','May','June','July','August','September','October','November','December'];
  const header=headers.length===1?text(headers[0]).match(/(January|February|March|April|May|June|July|August|September|October|November|December) (\d{4})/):null;
  if(!header){if(Number(attempt)>3)return {state:'layout'};return waiting(`${side}-calendar:${Number(attempt)+1}`);}
  const month=`${header[2]}-${String(months.indexOf(header[1])+1).padStart(2,'0')}`;
  if(month===date.slice(0,7)||Number(attempt)>=120)return {state:'layout'};
  const moves=buttons().filter(e=>e.getAttribute('aria-label')===(month>date.slice(0,7)?'previous month':'next month'));
  return click(moves,`${side}-calendar:${Number(attempt)+1}`);
 }
 if(stage==='to-open'){const to=field('End date');if(!to)return {state:'layout'};to.click();return waiting('to-calendar:0');}
 if(stage==='currency'){
  const currency=field('Your currencies');if(!currency)return waiting();if(text(currency)==='EUR')return waiting('format');currency.click();return waiting('currency-select');
 }
 if(stage==='currency-select'){
  const options=[...document.querySelectorAll('[role=option]')].filter(e=>visible(e)&&text(e).startsWith('Euro')&&text(e).includes('EUR'));
  if(!options.length)return waiting();return click(options,'format');
 }
 if(stage==='format'){
  const csv=[...document.querySelectorAll('input[type=radio]')].filter(e=>visible(e)&&text(document.querySelector(`label[for="${e.id}"]`))==='CSVFor spreadsheet imports');
  if(!csv.length)return waiting();if(csv.length!==1)return {state:'layout'};if(!csv[0].checked)csv[0].click();return waiting('preferences');
 }
 if(stage==='preferences'){
  const name=field('Statement name'),fees=[...document.querySelectorAll('input[type=checkbox]')].filter(e=>visible(e)&&e.id.includes('splitFees'));
  if(!name||fees.length!==1)return waiting();if(fees[0].checked)fees[0].click();
  name.focus();Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(name,'MoneyWave '+job.id);
  name.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText'}));name.dispatchEvent(new Event('change',{bubbles:true}));name.blur();return waiting('verify');
 }
 if(stage==='verify'){
  const csv=[...document.querySelectorAll('input[type=radio]')].filter(e=>visible(e)&&e.checked&&text(document.querySelector(`label[for="${e.id}"]`))==='CSVFor spreadsheet imports');
  const from=field('Start date'),to=field('End date'),currency=field('Your currencies'),schedule=field('Or choose a recurring statement schedule'),language=field('Statement language'),name=field('Statement name');
  if(!from||!to||!currency||!schedule||!language||!name||!text(from).includes(dateLabel(job.from))||!text(to).includes(dateLabel(job.to))||text(currency)!=='EUR'||text(schedule)!=="Don't repeat"||text(language)!=='English (UK)'||name.value!=='MoneyWave '+job.id||csv.length!==1||[...document.querySelectorAll('input[type=checkbox]')].some(e=>visible(e)&&e.id.includes('splitFees')&&e.checked))return waiting();
  return click(exact('Generate'),'generating');
 }
 if(stage==='generating'){const download=exact('Download statement');if(download.length===1&&!download[0].disabled)return waiting('ready');return waiting();}
 if(stage==='ready')return click(exact('Download statement'),'capture');
 return {state:'layout'};
}
