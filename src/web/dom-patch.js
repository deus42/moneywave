/* Non-destructive screen updates (UIP-10). A re-render keeps the focused search field as the same live element,
   so typing, the caret and an IME composition survive while everything around the field follows the new markup. */

/** Puts the new markup around the kept element, which stays in place with its typed value.
    Returns false when the new markup has no element with the same id on the same element path. */
export function graftKeeping(container,fresh,keep){
 if(!keep?.id)return false;
 const find=node=>{for(const child of node.children??[]){if(child.id===keep.id)return child;const hit=find(child);if(hit)return hit;}return null;};
 const chain=(node,root)=>{const path=[];for(let n=node;n;n=n.parentNode){if(n===root)return path;path.unshift(n);}return null;};
 const twin=find(fresh),live=chain(keep,container),next=twin&&chain(twin,fresh);
 if(!live||!next||live.length!==next.length||live.some((n,i)=>n.nodeName!==next[i].nodeName))return false;
 live.forEach((node,i)=>{
  const model=next[i],before=[],after=[];
  for(let n=model.previousSibling;n;n=n.previousSibling)before.unshift(n);
  for(let n=model.nextSibling;n;n=n.nextSibling)after.push(n);
  while(node.previousSibling)node.previousSibling.remove();
  while(node.nextSibling)node.nextSibling.remove();
  node.before(...before);node.after(...after);
  // The typed value stays live; every other attribute follows the new markup.
  for(const {name} of [...node.attributes])if(name!=='value'&&!model.hasAttribute(name))node.removeAttribute(name);
  for(const {name,value} of [...model.attributes])if(name!=='value'&&node.getAttribute(name)!==value)node.setAttribute(name,value);
 });
 return true;
}

/** Fills the screen with new markup. A focused field matching `selector` inside the screen is kept live (graftKeeping);
    otherwise the screen is replaced as a whole. Returns true when the field was kept. */
export function fillScreen(screen,html,selector){
 const doc=screen.ownerDocument,active=doc.activeElement;
 const field=selector&&active?.matches?.(selector)&&screen.contains(active)?active:null;
 if(field){const template=doc.createElement('template');template.innerHTML=html;if(graftKeeping(screen,template.content,field))return true;}
 screen.innerHTML=html;
 return false;
}

/** After a search re-render the field is normally the same element; only a replaced one gets focus and caret back. */
export function keepSearchFocus(field,selector,caret,root=field.ownerDocument){
 if(field.isConnected&&root.activeElement===field)return;
 const next=root.querySelector(selector);next?.focus();next?.setSelectionRange(caret,caret);
}
