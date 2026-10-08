/* Clean operation names (owner, 2026-10-06; UIP-06). Presentation only: the stored bank text stays searchable and is shown
   in the record panel, and a name the owner entered always wins (the caller decides). The function removes card-processor
   wrappers, card masks, reference codes, dates, generic payment words and trailing places, and title-cases capitalised words
   of five or more letters (shorter ones are usually acronyms). It never adds words; when too little is left it returns the text. */
const L='\\p{L}',edge=`(?<![${L}\\p{N}])`,end=`(?![${L}\\p{N}])`;
const processor=/^(?:paypal|pp|sq|sumup|sp|tst|zettle|izettle|iz|google|stripe|lsp|fs)\s*\*\s*/iu;
// Bank wording around the counterparty (Wise): «Sent money to …», «Received money from …», «Card transaction of 12.34 EUR issued by …».
const wording=/^(?:sent money to|received money from|card transaction of [\d.,]+ [a-z]{3} issued by)\s+/iu;
const leading=new RegExp(`^(?:оплата|покупка|платіж|payment|purchase|pos|card|kartenzahlung|bezahlung|zahlung)${end}[\\s:,.-]*`,'iu');
const noise=new RegExp(`${edge}(?:POS|VISA|MASTERCARD|MAESTRO|DEBIT|CONTACTLESS|KONTAKTLOS|KARTE|KARTENZAHLUNG)${end}`,'gu');
const places=new Set(['UA','UKR','AT','AUT','DE','DEU','PL','POL','GB','GBR','UK','US','USA','NL','NLD','IE','IRL','LT','LTU','LV','LVA','EE','EST','CZ','CZE','SK','SVK','HU','HUN','FR','FRA','IT','ITA','ES','ESP','PT','PRT','BE','BEL','LU','LUX','CH','CHE','SE','SWE','DK','DNK','NO','NOR','FI','FIN','RO','ROU','BG','BGR','GR','GRC','HR','HRV','SI','SVN','CY','CYP','MT','MLT','TR','TUR','GE','GEO','MD','MDA','IL','ISR','AE','ARE','CA','CAN','AU','AUS']);
const cities=/^(?:kyiv|kiev|київ|lviv|львів|odesa|odessa|одеса|dnipro|дніпро|kharkiv|харків|wien|vienna|graz|linz|salzburg|innsbruck|bratislava|praha|prague|budapest|warszawa|warsaw|krakow|kraków|berlin|munchen|muenchen|münchen|hamburg|london|dublin|amsterdam|paris|vilnius|riga|tallinn|lisboa|lisbon|madrid|barcelona|roma|rome|milano|milan|luxembourg|zurich|zürich|geneva|stockholm|copenhagen|oslo|helsinki|brussels|bruxelles|tbilisi|chisinau|istanbul)$/iu;
const letters=text=>(text.match(/\p{L}/gu)??[]).length;
const shout=text=>letters(text)>0&&!/\p{Ll}/u.test(text);

/** A clean display name for a bank description, or the description itself when cleaning would leave too little. */
export function merchantName(description){
 const original=String(description??'').normalize('NFKC').replace(/\s+/gu,' ').trim();
 let text=original.replace(wording,'').replace(processor,'').replace(/https?:\/\//giu,'').replace(/(?<![\p{L}\p{N}])www\./giu,'');
 text=text.replace(/\s*\*\s*(?=[A-Za-z0-9]*\d)[A-Za-z0-9]{3,}/gu,' ').replace(/\*/gu,' ');
 text=text.replace(/(\S+?\.[a-z]{2,})\/\S*/giu,'$1');
 text=text.replace(/(?:^|\s)\d{0,6}[*Xx•]{3,}\d{2,6}(?=\s|$)/gu,' ');
 text=text.replace(/(?:^|\s)\d{1,2}[./-]\d{1,2}(?:[./-]\d{2,4})?(?=\s|$)/gu,' ').replace(/(?:^|\s)\d{1,2}:\d{2}(?::\d{2})?(?=\s|$)/gu,' ');
 text=text.replace(/(?:^|\s)(?:#|nr\.?\s?|no\.?\s?)\d+(?=\s|$)/giu,' ').replace(/(?:^|\s)\d{4,}(?=\s|$)/gu,' ');
 text=text.replace(/(?:^|\s)(?=[A-Z0-9-]*\d)(?=[A-Z0-9-]*[A-Z])[A-Z0-9-]{6,}[,;:]?(?=\s|$)/gu,' ');
 for(let i=0;i<3&&leading.test(text.trim());i++)text=text.trim().replace(leading,'');
 text=text.replace(noise,' ');
 // Any word that still carries four or more digits in a row is a reference: a phone, an account, a code or a date.
 const words=text.replace(/\s+/gu,' ').trim().split(' ').filter(word=>word&&!/\d{4,}/u.test(word));
 const bare=w=>w.replace(/^[,.;:/\\#–—-]+|[,.;:/\\#–—-]+$/gu,'');
 while(words.length>1){const last=bare(words.at(-1));if(!last||places.has(last)||cities.test(last)||/^\d+$/u.test(last))words.pop();else break;}
 text=words.join(' ').replace(/\s+([,.;:])/gu,'$1').replace(/^[\s,.;:/\\#–—-]+|[\s,.;:/\\#–—*-]+$/gu,'').replace(/([,;:])(?=\S)/gu,'$1 ').replace(/\s+/gu,' ').trim();
 if(shout(text))text=text.replace(/\p{L}[\p{L}'’]*/gu,word=>letters(word)>=5?word[0]+word.slice(1).toLocaleLowerCase('uk'):word);
 return letters(text)>=2?text:original;
}
