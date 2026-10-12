export const personalMailOrigins=['https://next.privat24.ua/*','https://mail.google.com/*'];

/** Runs only in the selected bank tab during an explicit local update. */
export function privatStep(job,stage,index){
 const visible=e=>e&&e.getClientRects().length>0;
 const find=(selector)=>Array.from(document.querySelectorAll(selector)).find(visible);
 if(find('button[data-qa-node="login"]'))return {state:'login',stage};
 const cards=Array.from(document.querySelectorAll('[data-qa-node="accounts-list__single-card"]')).filter(visible);
 if(stage==='wallet'){
  const wallet=Array.from(document.querySelectorAll('a')).find(e=>visible(e)&&e.textContent.trim()==='Гаманець');if(!wallet)return {state:'layout'};wallet.click();return {state:'exporting',stage:'cards'};
 }
 if(stage==='cards'){
  if(!cards.length)return {state:'exporting',stage};
  if(cards.length>20||index>=cards.length)return {state:'layout'};
  cards[index].click();return {state:'exporting',stage:'card',cards:cards.length};
 }
 if(stage==='card'){
  const selected=cards[index],identity=selected?.getAttribute('data-qa-value');
  if(!identity||!location.pathname.includes('/wallet/cards/'+identity+'/'))return {state:'exporting',stage};
  if(find('input[data-qa-node="email"]')&&find('input[data-qa-node="period"]'))return {state:'exporting',stage:'period'};
  const action=find('button[data-qa-node="statements__export-to-xls"]');if(!action)return {state:'exporting',stage};action.click();return {state:'exporting',stage:'period'};
 }
 if(stage==='period'){
  const years=Array.from(document.querySelectorAll('button[data-qa-node="year"]')).filter(visible);if(years.length===2)return {state:'exporting',stage:'from-year'};
  const period=find('input[data-qa-node="period"]');if(!period||!find('input[data-qa-node="email"]'))return {state:'exporting',stage};
  period.focus();period.click();return {state:'exporting',stage};
 }
 const boundary=stage.startsWith('from-')?job.from:job.to,parts=boundary.split('-'),side=stage.startsWith('from-')?0:1;
 const years=Array.from(document.querySelectorAll('button[data-qa-node="year"]')).filter(visible),months=Array.from(document.querySelectorAll('button[data-qa-node="month"]')).filter(visible);
 if(stage.endsWith('-year')){
  if(years.length!==2)return {state:'layout'};
  if(years[side].textContent.trim()!==parts[0]){years[side].click();return {state:'exporting',stage:stage+'-pick'};}
  return {state:'exporting',stage:(side?'to':'from')+'-month'};
 }
 if(stage.endsWith('-year-pick')){const choice=find('div[data-qa-node="year"][data-qa-value="'+parts[0]+'"]');if(!choice)return {state:'layout'};choice.click();return {state:'exporting',stage:(side?'to':'from')+'-month'};}
 if(stage.endsWith('-month')){if(months.length!==2)return {state:'layout'};months[side].click();return {state:'exporting',stage:stage+'-pick'};}
 if(stage.endsWith('-month-pick')){const choice=find('div[data-qa-node="month"][data-qa-value="'+Number(parts[1])+'"]');if(!choice)return {state:'layout'};choice.click();return {state:'exporting',stage:(side?'to':'from')+'-day'};}
 if(stage.endsWith('-day')){const choice=find('[data-qa-node="date"][data-qa-value="'+[parts[2],parts[1],parts[0]].join('.')+'"]');if(!choice)return {state:'layout'};choice.click();return {state:'exporting',stage:side?'apply':'to-year'};}
 if(stage==='apply'){
  const apply=find('button[data-qa-node="select"]');if(!apply||months.length!==2)return {state:'layout'};
  const from=job.from.split('-'),to=job.to.split('-'),expected=from[2]+' '+months[0].textContent.trim().slice(0,3)+' '+from[0]+' - '+to[2]+' '+months[1].textContent.trim().slice(0,3)+' '+to[0];
  apply.click();return {state:'exporting',stage:'email',expected};
 }
 if(stage==='email'){
  const period=find('input[data-qa-node="period"]'),email=find('input[data-qa-node="email"]');if(!period||!email||period.value!==job.expected)return {state:'layout'};
  const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')?.set;if(!setter)return {state:'layout'};
  email.focus();setter.call(email,job.recipient);email.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:job.recipient}));email.dispatchEvent(new Event('change',{bubbles:true}));email.blur();
  return {state:'exporting',stage:'confirm'};
 }
 if(stage==='confirm'){
  const email=find('input[data-qa-node="email"]'),period=find('input[data-qa-node="period"]');if(email?.value!==job.recipient||period?.value!==job.expected||document.body.textContent.includes('Введено некоректне значення'))return {state:'layout'};
  const confirmation=document.querySelector('input[data-qa-node="isConfirmed"]'),label=Array.from(document.querySelectorAll('label')).find(e=>e.textContent.includes('Я підтверджую, що правильно зазначив(ла) адресу електронної пошти'));
  if(!confirmation||!label)return {state:'layout'};if(!confirmation.checked)label.click();return {state:'exporting',stage:'send'};
 }
 if(stage==='send'){
  const action=Array.from(document.querySelectorAll('button')).find(e=>visible(e)&&e.textContent.trim()==='Надіслати');
  if(!action||action.disabled||find('input[data-qa-node="period"]')?.value!==job.expected||find('input[data-qa-node="email"]')?.value!==job.recipient)return {state:'layout'};
  action.click();return {state:'exporting',stage:'sent'};
 }
 return {state:'layout'};
}

/** Inspect the searched bank conversation, never general inbox contents. */
export function privatMailStep(recipient){
 const visible=e=>e&&e.getClientRects().length>0;
 const owner=Array.from(document.querySelectorAll('[aria-label]')).some(e=>/Google.*(?:Account|обліковий|аккаунт)|(?:Обліковий|Аккаунт).*Google/i.test(e.getAttribute('aria-label')||'')&&(e.getAttribute('aria-label')||'').includes(recipient));
 if(!owner)return {state:'mail_login'};
 const main=document.querySelector('[role="main"]');if(!main)return {state:'exporting'};
 const rows=Array.from(main.querySelectorAll('tr')).filter(e=>visible(e)&&/історія операцій готова/i.test(e.textContent||'')&&/ПриватБанк/i.test(e.textContent||''));
 if(rows.length>1)return {state:'layout'};
 if(rows.length===1){rows[0].click();return {state:'exporting'};}
 const expand=Array.from(document.querySelectorAll('[role="button"],button')).find(e=>visible(e)&&e.getAttribute('aria-label')==='Розгорнути всі');if(expand){expand.click();return {state:'exporting'};}
 const urls=[];
 for(const link of main.querySelectorAll('a[href]')){
  if(link.textContent.trim()!=='ЗАВАНТАЖИТИ ІСТОРІЮ')continue;
  try{
   const wrapper=new URL(link.href),part=wrapper.origin==='https://socauth.privatbank.ua'?wrapper.href:wrapper.hostname.endsWith('.awstrack.me')?wrapper.pathname.split('/').find(s=>/^https?(?::|%3A)/i.test(s)):null;
   if(!part)return {state:'layout'};
   const target=new URL(wrapper.origin==='https://socauth.privatbank.ua'?part:decodeURIComponent(part));
   if(target.origin!=='https://socauth.privatbank.ua'||target.pathname!=='/cp/api/out_click.php'||target.username||target.password||target.hash)return {state:'layout'};
   urls.push(target.href);
  }catch{return {state:'layout'};}
 }
 if(urls.length>20)return {state:'layout'};
 if(urls.length)return {state:'ready',urls:[...new Set(urls)]};
 if(main.textContent.includes('Немає листів за вашим запитом.'))return {state:'ready',urls:[]};
 return {state:'exporting'};
}
