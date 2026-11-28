import {esc} from './format.js';
/* One-click category change on Операції (UIP-11, MW-062). A click on a bank expense's category opens a small list beside it;
   choosing a category saves at once with the row's other stored fields unchanged. Everything else opens the record modal. */

const fold=value=>String(value??'').normalize('NFKC').toLocaleLowerCase('uk-UA').replace(/[’ʼ`']/gu,'\'');

/** A bank expense that is not a split, a recorded cash row or a trip payment changes its category inline;
    `bankRow` is the row as the report stores it (absent for rows the report does not hold). */
export function inlineCategoryEligible(r,bankRow){
 if(!r||!bankRow||r.splitParent||r.splitParentId||r.trip)return false;
 if(r.source==='manual_cash_expense'||r.source==='manual_cash_recurring')return false;
 return (r.operationType??(r.excluded?'excluded':'expense'))==='expense';
}

/** Categories whose name contains every word of the query; names that start with it come first, the given order otherwise. */
export function filterCategories(categories,query){
 const words=fold(query).trim().split(/\s+/u).filter(Boolean);
 if(!words.length)return categories.slice();
 const head=fold(query).trim();
 return categories.map((c,i)=>({c,i,name:fold(c.name)})).filter(x=>words.every(w=>x.name.includes(w)))
  .sort((a,b)=>Number(b.name.startsWith(head))-Number(a.name.startsWith(head))||a.i-b.i).map(x=>x.c);
}

/** The single-row correction for a new category: the stored name, note, exclusion, operation type and trip link stay as they are. */
export function inlineRowChange(override,bankRow,category){
 return {action:'row',id:bankRow.id,category,
  ...(override?.name===undefined?{}:{name:override.name}),
  note:override?.note??'',excluded:override?.excluded??Boolean(bankRow.excluded),
  ...(override?.operationType?{operationType:override.operationType}:{})};
}

/** Popover geometry: under the button and aligned to its left edge, above it when there is no room, always inside the viewport. */
export function popoverPosition(anchor,size,viewport,gap=6,margin=8){
 const left=Math.max(margin,Math.min(anchor.left,viewport.width-margin-size.width));
 const below=anchor.bottom+gap,above=anchor.top-gap-size.height,fitsBelow=below+size.height<=viewport.height-margin;
 const top=fitsBelow||above<margin?below:above;
 return {left,top:Math.max(margin,Math.min(top,viewport.height-margin-size.height)),above:!fitsBelow&&above>=margin};
}

/** The next highlighted option: arrows wrap around the list; -1 means no option. */
export function moveIndex(index,delta,count){return count?((index<0?(delta>0?-1:0):index)+delta+count)%count:-1;}

/** The list's markup; `active` is the highlighted option and `current` the row's category. */
export function categoryListHtml(categories,active,current){
 if(!categories.length)return '<li class="ic-empty" role="presentation">Нічого не знайдено</li>';
 return categories.map((c,i)=>`<li role="option" id="ic-opt-${i}" class="ic-option mw-tone-${esc(c.tone||'gray')}${c.key===current?' is-current':''}" data-key="${esc(c.key)}" aria-selected="${i===active}"><i aria-hidden="true"></i><span>${esc(c.name)}</span>${c.key===current?'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>':''}</li>`).join('');
}

/** Opens the picker beside `anchor`. `onSelect(key)` runs for a different category; Escape, Tab or a click outside close it
    without saving; `onClose(reason)` gets 'outside' for a press outside. Returns `close(restoreFocus)`. */
export function openInlineCategory({anchor,categories,current,onSelect,onClose=()=>{},doc=document,win=window}){
 const pop=doc.createElement('div'),events=new win.AbortController(),signal=events.signal;
 pop.className='ic-pop';pop.setAttribute('role','dialog');pop.setAttribute('aria-label','Категорія');
 pop.innerHTML='<input class="ic-search" type="search" placeholder="Категорія…" aria-label="Пошук категорії" role="combobox" aria-expanded="true" aria-controls="ic-list" aria-autocomplete="list" autocomplete="off" spellcheck="false"><ul id="ic-list" class="ic-list" role="listbox" aria-label="Категорії"></ul>';
 doc.body.append(pop);
 const input=pop.querySelector('.ic-search'),list=pop.querySelector('.ic-list');
 let shown=categories.slice(),active=Math.max(0,shown.findIndex(c=>c.key===current)),closed=false;
 const paint=()=>{
  list.innerHTML=categoryListHtml(shown,active,current);
  if(active>=0&&shown.length){input.setAttribute('aria-activedescendant',`ic-opt-${active}`);list.querySelector(`#ic-opt-${active}`)?.scrollIntoView?.({block:'nearest'});}
  else input.removeAttribute('aria-activedescendant');
 };
 const place=()=>{
  const {left,top,above}=popoverPosition(anchor.getBoundingClientRect(),pop.getBoundingClientRect(),{width:doc.documentElement.clientWidth,height:win.innerHeight});
  pop.style.left=`${left}px`;pop.style.top=`${top}px`;pop.dataset.side=above?'above':'below';
 };
 const close=(restore=true,reason='other')=>{
  if(closed)return;closed=true;events.abort();pop.remove();anchor.setAttribute('aria-expanded','false');
  if(restore&&anchor.isConnected)anchor.focus({preventScroll:true});
  onClose(reason);
 };
 const choose=key=>{if(key===undefined)return;close(key===current);if(key!==current)onSelect(key);};
 anchor.setAttribute('aria-expanded','true');
 paint();place();input.focus({preventScroll:true});
 input.addEventListener('input',()=>{shown=filterCategories(categories,input.value);active=shown.length?0:-1;paint();},{signal});
 pop.addEventListener('keydown',event=>{
  if(event.key==='ArrowDown'||event.key==='ArrowUp'){event.preventDefault();active=moveIndex(active,event.key==='ArrowDown'?1:-1,shown.length);paint();}
  else if(event.key==='Enter'){event.preventDefault();if(active>=0)choose(shown[active]?.key);}
  else if(event.key==='Escape'){event.preventDefault();event.stopPropagation();close(true);}
  else if(event.key==='Tab'){event.preventDefault();close(true);}
 },{signal});
 // The input keeps focus while the pointer picks an option.
 list.addEventListener('pointerdown',event=>event.preventDefault(),{signal});
 list.addEventListener('click',event=>{const option=event.target.closest?.('[role=option]');if(option)choose(option.dataset.key);},{signal});
 doc.addEventListener('pointerdown',event=>{
  if(pop.contains(event.target))return;
  // Focus goes back to the category only when the click does not land on something that takes focus itself.
  close(!event.target.closest?.('a,button,input,select,textarea,[tabindex]'),'outside');
 },{capture:true,signal});
 // Scrolling or a phone keyboard resizing the viewport moves the list with its button; a button scrolled away closes it.
 const follow=event=>{
  if(event?.target&&event.target!==doc&&pop.contains(event.target))return;
  const r=anchor.getBoundingClientRect();
  if(!anchor.isConnected||r.bottom<0||r.top>win.innerHeight)close(false);else place();
 };
 win.addEventListener('scroll',follow,{passive:true,capture:true,signal});
 win.addEventListener('resize',follow,{signal});
 return {element:pop,close};
}
