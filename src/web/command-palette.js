import {esc} from './format.js';
/* ⌘K / Ctrl+K quick search (UIP-11, MW-062). One centered dialog searches the loaded page state only — chapters, actions,
   categories, trips and purchases, operations and loaded countries — and makes no request of its own. */

export const foldText=value=>String(value??'').normalize('NFKC').toLocaleLowerCase('uk-UA').replace(/[’ʼ`']/gu,'\'').replace(/\s+/gu,' ').trim();

/** Result groups in display order with their limits; operations need two typed characters. */
export const PALETTE_GROUPS=[
 {key:'chapters',title:'Розділи',limit:20},{key:'actions',title:'Дії',limit:20},{key:'categories',title:'Категорії',limit:6},
 {key:'collections',title:'Поїздки й покупки',limit:6},{key:'rows',title:'Операції',limit:8,min:2},{key:'countries',title:'Країни',limit:6},
];

/** How well `item` matches the folded query: 0 means no match. Every word must occur in the label or the item's other text;
    a label that starts with the query ranks first, then a label word that starts with it, then any label match. */
export function matchScore(item,query){
 const q=foldText(query);if(!q)return 1;
 const label=item.foldedLabel??foldText(item.label),text=item.foldedText??`${label} ${foldText(item.search)}`;
 if(!q.split(' ').every(word=>text.includes(word)))return 0;
 if(label.startsWith(q))return 4;
 if(label.split(/[\s·,/()«»-]+/u).some(word=>word.startsWith(q)))return 3;
 if(label.includes(q))return 2;
 return 1;
}

/** Folds every label and search text once when the palette opens, so typing compares plain strings. */
export function prepareSources(sources){
 return Object.fromEntries(Object.entries(sources).map(([key,items])=>[key,(items??[]).map(item=>{const foldedLabel=foldText(item.label);return {...item,foldedLabel,foldedText:`${foldedLabel} ${foldText(item.search)}`};})]));
}

/** Groups of matching items. Without a query only chapters and actions show; each group keeps its own order on equal scores. */
export function paletteResults(query,sources){
 const q=foldText(query);
 return PALETTE_GROUPS.flatMap(group=>{
  if(!q&&!['chapters','actions'].includes(group.key))return [];
  if(group.min&&q.length<group.min)return [];
  const items=(sources[group.key]??[]).map((item,i)=>({item,i,score:matchScore(item,q)})).filter(x=>x.score>0)
   .sort((a,b)=>b.score-a.score||a.i-b.i).slice(0,group.limit).map(x=>({...x.item,group:group.key}));
  return items.length?[{key:group.key,title:group.title,items}]:[];
 });
}

/** All options in display order, for keyboard movement and activation. */
export const flatOptions=groups=>groups.flatMap(g=>g.items);

/** The next highlighted option; arrows wrap around. */
export function moveActive(index,delta,count){return count?((index<0?(delta>0?-1:0):index)+delta+count)%count:-1;}

/** The listbox markup. Amounts carry `data-private`, so hiding amounts masks them like everywhere else. */
export function paletteHtml(groups,active){
 if(!groups.length)return '<p class="cp-empty" role="presentation">Нічого не знайдено</p>';
 let n=0;
 return groups.map((g,gi)=>`<div class="cp-group" role="group" aria-labelledby="cp-group-${gi}"><div class="cp-group-title" id="cp-group-${gi}" role="presentation">${esc(g.title)}</div>${g.items.map(item=>{
  const i=n++;
  return `<div role="option" id="cp-opt-${i}" class="cp-option" data-index="${i}" aria-selected="${i===active}">${item.tone?`<i class="cp-dot mw-tone-${esc(item.tone)}" aria-hidden="true"></i>`:''}<span class="cp-label">${esc(item.label)}</span>${item.meta?`<span class="cp-meta">${esc(item.meta)}</span>`:''}${item.amount?`<span class="cp-amount" data-private>${esc(item.amount)}</span>`:''}</div>`;
 }).join('')}</div>`).join('');
}

/** The keyboard shortcut: ⌘K or Ctrl+K, also on a Cyrillic layout (the K key position). */
export const isPaletteShortcut=event=>Boolean(event.metaKey||event.ctrlKey)&&!event.altKey&&!event.shiftKey&&(event.code==='KeyK'||String(event.key).toLowerCase()==='k');

/** Opens the palette. `sources()` returns the searchable lists; `onRun(item)` runs after the dialog closes. Everything in
    `background` is inert while it is open and gets its previous state back after. Returns `close(restoreFocus)`. */
export function openCommandPalette({sources,onRun,background=[],onClose=()=>{},doc=document,win=window}){
 const opener=doc.activeElement,events=new win.AbortController(),signal=events.signal;
 const backdrop=doc.createElement('div'),dialog=doc.createElement('div');
 backdrop.className='cp-backdrop';
 dialog.className='cp-dialog';dialog.id='command-palette';dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true');dialog.setAttribute('aria-label','Швидкий пошук');
 dialog.innerHTML='<div class="cp-search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><input id="command-input" type="search" role="combobox" aria-expanded="true" aria-controls="command-list" aria-autocomplete="list" aria-label="Швидкий пошук" placeholder="Розділ, дія, категорія або операція" autocomplete="off" spellcheck="false"></div><div id="command-list" class="cp-list" role="listbox" aria-label="Результати"></div>';
 const inert=background.map(el=>[el,el.inert]);for(const [el] of inert)el.inert=true;
 doc.body.append(backdrop,dialog);doc.body.classList.add('has-command-palette');
 const input=dialog.querySelector('#command-input'),list=dialog.querySelector('#command-list'),data=prepareSources(sources());
 let groups=[],options=[],active=-1,closed=false;
 const paint=()=>{
  list.innerHTML=paletteHtml(groups,active);
  if(active>=0){input.setAttribute('aria-activedescendant',`cp-opt-${active}`);list.querySelector(`#cp-opt-${active}`)?.scrollIntoView?.({block:'nearest'});}
  else input.removeAttribute('aria-activedescendant');
 };
 const search=()=>{groups=paletteResults(input.value,data);options=flatOptions(groups);active=options.length?0:-1;paint();};
 const close=(restore=true)=>{
  if(closed)return;closed=true;events.abort();backdrop.remove();dialog.remove();doc.body.classList.remove('has-command-palette');
  for(const [el,was] of inert)el.inert=was;
  if(restore&&opener?.isConnected)opener.focus?.({preventScroll:true});
  onClose();
 };
 const run=index=>{const item=options[index];if(!item)return;close(false);onRun(item);};
 search();input.focus({preventScroll:true});
 input.addEventListener('input',search,{signal});
 dialog.addEventListener('keydown',event=>{
  if(event.key==='ArrowDown'||event.key==='ArrowUp'){event.preventDefault();active=moveActive(active,event.key==='ArrowDown'?1:-1,options.length);paint();}
  else if(event.key==='Enter'){event.preventDefault();run(active);}
  else if(event.key==='Tab')event.preventDefault();
 },{signal});
 // Escape and the shortcut close the palette before the page sees the key (a record modal under it stays open).
 doc.addEventListener('keydown',event=>{if(event.key==='Escape'||isPaletteShortcut(event)){event.preventDefault();event.stopPropagation();close(true);}},{capture:true,signal});
 list.addEventListener('pointerdown',event=>event.preventDefault(),{signal});
 list.addEventListener('click',event=>{const option=event.target.closest?.('[role=option]');if(option)run(Number(option.dataset.index));},{signal});
 // The pointer highlights in place, without re-rendering or scrolling the list under it.
 list.addEventListener('mousemove',event=>{
  const option=event.target.closest?.('[role=option]'),i=option?Number(option.dataset.index):-1;if(i<0||i===active)return;
  list.querySelector(`#cp-opt-${active}`)?.setAttribute('aria-selected','false');option.setAttribute('aria-selected','true');active=i;input.setAttribute('aria-activedescendant',option.id);
 },{signal});
 backdrop.addEventListener('click',()=>close(true),{signal});
 return {element:dialog,close};
}
