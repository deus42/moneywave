import {esc} from './format.js';
/* Quiet action inbox (UIP-12, MW-063). Only deterministic facts the page already holds become items: a stale report,
   operations without an assignment, ended months without a cash balance and purchases that need reconciling. Nothing is
   inferred or counted twice, and with no item the header shows nothing at all. */

const count=value=>Number.isSafeInteger(value)&&value>0?value:0;
const word=(n,one,few,many)=>n%10===1&&n%100!==11?one:n%10>=2&&n%10<=4&&(n%100<12||n%100>14)?few:many;

/** The actionable items in display order. Each has an id, a kind, a title, a count (null where a count says nothing) and
    the navigation patch that opens the place where it is resolved. */
export function buildActionInbox({reportStale=false,reviewRowsCount=0,missingCashBalances=[],purchaseReviewCount=0,unmatchedRetailerCount=0}={}){
 const items=[];
 if(reportStale===true)items.push({id:'report',kind:'report',title:'Звіт потребує перерахунку',count:null,meta:'',actionPayload:{page:'accounts'}});
 const review=count(reviewRowsCount);
 if(review)items.push({id:'review',kind:'review',title:'Операції без призначення',count:review,meta:'',actionPayload:{page:'transactions',transactionStatus:'review'}});
 const cash=(Array.isArray(missingCashBalances)?missingCashBalances:[]).filter(m=>m&&m.accountId&&/^\d{4}-\d{2}$/u.test(String(m.period??'')));
 for(const m of cash)items.push({id:`cash:${m.accountId}:${m.period}`,kind:'cash',title:`Залишок готівки за ${m.monthLabel}${cash.length>1&&m.currency?` · ${m.currency}`:''}`,count:null,meta:'',
  actionPayload:{page:'cash',panel:{type:'cashBalance',id:null,accountId:m.accountId,period:m.period}}});
 const purchases=count(purchaseReviewCount),payments=count(unmatchedRetailerCount);
 if(purchases||payments)items.push({id:'purchases',kind:'purchases',title:'Покупки потребують звірки',count:purchases+payments,
  meta:[purchases?`${purchases} ${word(purchases,'покупка','покупки','покупок')}`:'',payments?`${payments} ${word(payments,'оплата','оплати','оплат')} без покупки`:''].filter(Boolean).join(' · '),
  // The review filter exists only while a purchase needs it; payments alone open the purchases list, where they are linked.
  actionPayload:{page:'purchases',collectionKind:purchases?'review':'all'}});
 return items;
}

/** The header control's accessible name. */
export const inboxLabel=n=>`Потребує уваги · ${n}`;

/** The modal body: one flat list of jump buttons, or one short line when nothing is left. */
export function renderActionInboxModal(items){
 if(!items?.length)return '<p class="empty-inline">Нічого не потребує уваги.</p>';
 return `<ul class="inbox-list">${items.map(item=>`<li><button type="button" class="inbox-item" data-inbox="${esc(item.id)}"><i class="inbox-dot is-${esc(item.kind)}" aria-hidden="true"></i><span class="inbox-title">${esc(item.title)}${item.meta?`<small>${esc(item.meta)}</small>`:''}</span>${item.count?`<b class="inbox-count">${esc(item.count)}</b>`:''}<span class="inbox-go" aria-hidden="true">→</span></button></li>`).join('')}</ul>`;
}
