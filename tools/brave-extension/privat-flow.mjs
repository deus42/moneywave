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
  // SYN-10: preset periods replaced the calendar; the shortest one reaching the requested start.
  const presets=[1,3,6,12],chips=presets.map(n=>find('button[data-qa-node="select-'+n+'-month-chips"]'));
  if(chips.some(Boolean)){
   const [y,m,d]=job.to.split('-').map(Number),months=presets.find((n,i)=>chips[i]&&new Date(Date.UTC(y,m-1-n,d)).toISOString().slice(0,10)<=job.from);
   if(!months)return {state:'layout'};
   chips[presets.indexOf(months)].click();return {state:'exporting',stage:'preset'};
  }
  period.focus();period.click();return {state:'exporting',stage};
 }
 // Proceed only after the displayed period stays the same on two consecutive checks.
 if(stage==='preset'){const period=find('input[data-qa-node="period"]');if(!period?.value)return {state:'exporting',stage};return {state:'exporting',stage:'preset-check',expected:period.value};}
 if(stage==='preset-check'){const period=find('input[data-qa-node="period"]');return period?.value&&period.value===job.expected?{state:'exporting',stage:'email'}:{state:'exporting',stage:'preset'};}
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
  if(!confirmation&&!label)return {state:'exporting',stage:'send'};
  if(!confirmation||!label)return {state:'layout'};if(!confirmation.checked)label.click();return {state:'exporting',stage:'send'};
 }
 if(stage==='send'){
  const action=Array.from(document.querySelectorAll('button')).find(e=>visible(e)&&e.textContent.trim()==='Надіслати')||find('button[data-qa-node="send-button"]');
  if(!action||action.disabled||find('input[data-qa-node="period"]')?.value!==job.expected||find('input[data-qa-node="email"]')?.value!==job.recipient)return {state:'layout'};
  action.click();return {state:'exporting',stage:'sent'};
 }
 return {state:'layout'};
}

/** SYN-10 diagnostics: visible control identifiers and tags only; never text, values or data-qa-value. */
export function privatProbe(){
 const seen=new Set();
 for(const e of document.querySelectorAll('[data-qa-node]')){const name=e.getAttribute('data-qa-node')||'';if(e.getClientRects().length&&/^[\w-]{1,40}$/u.test(name))seen.add(name+':'+e.tagName.toLowerCase());if(seen.size>=80)break;}
 return [...seen].sort();
}

/** Inspect the searched bank conversation, never general inbox contents. */
export function privatMailStep(recipient,open=-1){
 const visible=e=>e&&e.getClientRects().length>0,mailbox=recipient.toLowerCase();
 const owner=document.title.toLowerCase().includes(mailbox)||Array.from(document.querySelectorAll('[aria-label]')).some(e=>/Google.*(?:Account|обліковий|аккаунт)|(?:Обліковий|Аккаунт).*Google/i.test(e.getAttribute('aria-label')||'')&&(e.getAttribute('aria-label')||'').toLowerCase().includes(mailbox));
 if(!owner)return {state:'mail_login'};
 const main=document.querySelector('[role="main"]');if(!main)return {state:'exporting'};
 const links=Array.from(main.querySelectorAll('a[href]')).filter(link=>link.textContent.trim()==='ЗАВАНТАЖИТИ ІСТОРІЮ');
 // SYN-10: the search list; a conversation still rendering after the return to it is not a list yet.
 if(/^#search\/[^/]+$/u.test(location.hash)){
  if(links.length)return {state:'exporting'};
  const rows=Array.from(main.querySelectorAll('tr')).filter(e=>visible(e)&&!e.closest('[data-message-id]')&&/історія операцій готова/i.test(e.textContent||'')&&/ПриватБанк/i.test(e.textContent||''));
  if(rows.length>20)return {state:'layout',why:'rows'};
  if(rows.length){if(open>=0&&open<rows.length){rows[open].click();return {state:'exporting'};}return {state:'list',rows:rows.length};}
  if(['Немає листів за вашим запитом.','No messages matched your search.'].some(empty=>main.textContent.includes(empty)))return {state:'ready',urls:[]};
  // A result list without a bank conversation; the caller needs it on consecutive checks.
  return {state:'empty'};
 }
 const expand=Array.from(document.querySelectorAll('[role="button"],button')).find(e=>visible(e)&&e.getAttribute('aria-label')==='Розгорнути всі');if(expand){expand.click();return {state:'exporting'};}
 const urls=[];
 for(const link of links){
  try{
   const wrapper=new URL(link.href),part=wrapper.origin==='https://socauth.privatbank.ua'?wrapper.href:wrapper.hostname.endsWith('.awstrack.me')?wrapper.pathname.split('/').find(s=>/^https?(?::|%3A)/i.test(s)):null;
   if(!part)return {state:'layout',why:'link'};
   const target=new URL(wrapper.origin==='https://socauth.privatbank.ua'?part:decodeURIComponent(part));
   if(target.origin!=='https://socauth.privatbank.ua'||target.pathname!=='/cp/api/out_click.php'||target.username||target.password||target.hash)return {state:'layout',why:'link'};
   urls.push(target.href);
  }catch{return {state:'layout',why:'link'};}
 }
 // Gmail keeps about 100 messages in one conversation, one download link each.
 if(urls.length>200)return {state:'layout',why:'links'};
 return urls.length?{state:'ready',urls:[...new Set(urls)]}:{state:'exporting'};
}
/**
 * SYN-10: every bank download link of the bounded Gmail search, one listed bank conversation at a time. A conversation
 * opens only after two consecutive list checks agree on the count; a changed count restarts the round. Returns null
 * when the job ends.
 */
export async function readPrivatMail({tab,observe,search,pause,active,login,layout}){
 const urls=new Set();let idle=0,empty=0,index=0,rows=null,seen=null,open=-1;
 while(active()){
  const found=await tab();if(found.status==='loading'){await pause();continue;}
  // Google sign-in lies outside the granted origin: wait for the owner, then search again.
  if(!found.url?.startsWith('https://mail.google.com/')){await login();await pause();continue;}
  if(!found.url.includes('#search/')){await search();await pause();continue;}
  const result=await observe(open);open=-1;
  if(!result||result.state==='layout'){layout(result?.why||'none');throw new Error('MAIL_LAYOUT');}
  if(result.state==='mail_login'){await login();await pause();continue;}
  if(result.state==='list'){
   if(seen!==result.rows){seen=result.rows;await pause();continue;}
   if(rows!==null&&rows!==result.rows)index=0;rows=result.rows;
   if(index>=rows)return [...urls];
   open=index;seen=null;continue;
  }
  if(result.state==='ready'){
   // Only the search list reports an empty search; a conversation reached without the list is read from the list again.
   if(rows===null){if(!result.urls.length)return [...urls];await search();await pause();continue;}
   for(const url of result.urls)urls.add(url);index++;seen=null;idle=0;await search();await pause();continue;
  }
  empty=result.state==='empty'?empty+1:0;if(empty>=3)return [...urls];
  if(idle++>60)throw new Error('MAIL_IDLE');await pause();
 }
 return null;
}
