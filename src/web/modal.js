/* Centered record modal shell and the shared ⓘ popover (UIP-08, UIP-10).
   Records open in a centered modal over their page (owner, 2026-11-17); everything behind it is inert and keeps its layout
   and scroll under the backdrop. Reports, trips and purchases keep the full page, so the same shell also shows them full-page. */

/** Page parts behind the modal: inert while a record modal is open. */
export const MODAL_BACKGROUND=['#market-ticker','.app-header','.masthead','#screen','#page-aside'];
/** Page parts a full-page detail hides and a record modal keeps visible under the backdrop. */
export const PAGE_PARTS=['#screen','#periods','#page-heading'];

/** A page that had a scrollbar keeps its gutter while scrolling is locked, so nothing behind the modal reflows. */
export function lockPageScroll(on,doc=document,win=window){const root=doc.documentElement;root.style.scrollbarGutter=on&&win.innerWidth>root.clientWidth?'stable':'';}

/** The body class `has-record-modal` decides: background inert, backdrop shown, the dialog role on the modal. */
export function syncModalInert(dialog,doc=document){
 const modal=doc.body.classList.contains('has-record-modal');
 for(const selector of MODAL_BACKGROUND){const el=doc.querySelector(selector);if(el)el.inert=modal;}
 const backdrop=doc.querySelector('#record-backdrop');if(backdrop)backdrop.hidden=!modal;
 if(modal){dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true');}else{dialog.removeAttribute('role');dialog.removeAttribute('aria-modal');}
}

/** Shows `html` in the detail element: a centered record modal over the page (`modal`), or a full page in its place. */
export function openModalShell(dialog,html,modal,doc=document,win=window){
 delete dialog.dataset.layout;
 dialog.innerHTML=html;
 lockPageScroll(modal,doc,win);dialog.classList.toggle('record-modal',modal);doc.body.classList.toggle('has-record-modal',modal);dialog.scrollTop=0;
 for(const selector of PAGE_PARTS){const el=doc.querySelector(selector);if(el)el.hidden=!modal;}
 dialog.hidden=false;
 const topbar=doc.querySelector('.topbar');if(topbar)topbar.hidden=modal;
 syncModalInert(dialog,doc);
}

/** Empties and hides the detail element and gives the page back its parts, scroll and interactivity. */
export function closeModalShell(dialog,doc=document,win=window){
 dialog.hidden=true;dialog.innerHTML='';dialog.classList.remove('record-modal');doc.body.classList.remove('has-record-modal');
 lockPageScroll(false,doc,win);syncModalInert(dialog,doc);
 for(const selector of PAGE_PARTS){const el=doc.querySelector(selector);if(el)el.hidden=false;}
}

/** A click on the backdrop dismisses the modal; `dismiss` decides whether one is open. */
export function bindModalBackdrop(backdrop,dismiss){backdrop?.addEventListener('click',()=>dismiss());}

/** Popover geometry: above the mark, below when there is no room, always inside the viewport (UIP-08). */
export function tipPosition(anchor,size,viewport,gap=8,margin=8){
 const left=Math.max(margin,Math.min(anchor.left+anchor.width/2-size.width/2,viewport.width-margin-size.width));
 const above=anchor.top-gap-size.height,below=above<margin;
 return {left,top:Math.max(margin,Math.min(below?anchor.bottom+gap:above,viewport.height-margin-size.height)),below};
}

/** One shared popover for every ⓘ mark (`.mw-tip[data-tip]`), so touch screens can read it and it never clips at the edges.
    The text is read from `data-tip` when it opens, so amount privacy masks it like the attribute.
    Returns the popover controls; `dispose` removes the popover and every listener. */
export function bindInfoPopovers(doc=document,win=window){
 const pop=doc.createElement('div'),hover=win.matchMedia('(hover:hover) and (pointer:fine)'),events=new win.AbortController(),signal=events.signal;
 pop.className='mw-tip-pop';pop.setAttribute('aria-hidden','true');pop.hidden=true;doc.body.append(pop);
 let owner=null,pinned=false;
 const positionTip=tip=>{
  const {left,top,below}=tipPosition(tip.getBoundingClientRect(),pop.getBoundingClientRect(),{width:doc.documentElement.clientWidth,height:win.innerHeight});
  pop.style.left=`${left}px`;pop.style.top=`${top}px`;pop.dataset.side=below?'below':'above';
 };
 const hideTip=()=>{owner?.setAttribute('aria-expanded','false');owner=null;pinned=false;pop.hidden=true;};
 const showTip=(tip,pin)=>{
  if(owner&&owner!==tip)owner.setAttribute('aria-expanded','false');
  owner=tip;pinned=pin;tip.setAttribute('aria-expanded','true');pop.textContent=tip.dataset.tip??'';pop.hidden=false;
  positionTip(tip);
 };
 doc.addEventListener('click',event=>{const tip=event.target.closest?.('.mw-tip[data-tip]');if(tip){event.preventDefault();if(owner===tip&&pinned)hideTip();else showTip(tip,true);}else if(owner)hideTip();},{signal});
 doc.addEventListener('mouseover',event=>{const tip=hover.matches&&!pinned?event.target.closest?.('.mw-tip[data-tip]'):null;if(tip&&tip!==owner)showTip(tip,false);},{signal});
 doc.addEventListener('mouseout',event=>{if(owner&&!pinned&&event.target.closest?.('.mw-tip')===owner&&!owner.contains(event.relatedTarget))hideTip();},{signal});
 doc.addEventListener('focusin',event=>{const tip=event.target.closest?.('.mw-tip[data-tip]');if(tip&&tip.matches(':focus-visible'))showTip(tip,false);else if(owner&&!pinned)hideTip();},{signal});
 doc.addEventListener('focusout',event=>{if(event.target===owner&&!pinned)hideTip();},{signal});
 // Escape closes only the popover, before a modal or picker sees the key.
 doc.addEventListener('keydown',event=>{if(event.key==='Escape'&&owner){event.stopPropagation();event.preventDefault();hideTip();}},{capture:true,signal});
 win.addEventListener('scroll',()=>{if(owner)hideTip();},{passive:true,capture:true,signal});
 win.addEventListener('resize',()=>{if(owner)hideTip();},{signal});
 return {popover:pop,showTip,hideTip,positionTip,owner:()=>owner,dispose(){events.abort();hideTip();pop.remove();}};
}
