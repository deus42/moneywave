/* Category and account identity (owner, 2026-09-30; UIN-03). Presentation only: one colour and one line icon per category,
   the same wherever it appears. Owner categories keep their own names, so known words choose the icon and colour and any
   other name gets a stable colour from its name with a neutral icon. Account tiles use their asset-class colour.
   Colours travel as tone classes (theme.css), because the content security policy allows no inline styles. */
const paths={
 plane:'<path d="M21 15.5v-1.8l-7.5-4.6V4.3a1.5 1.5 0 0 0-3 0v4.8L3 13.7v1.8l7.5-2.2v4.9l-2 1.5V21l3.5-1 3.5 1v-1.3l-2-1.5v-4.9Z"/>',
 basket:'<path d="M4 10h16l-1.6 8.1A2.5 2.5 0 0 1 15.9 20H8.1a2.5 2.5 0 0 1-2.5-1.9Z"/><path d="m8.5 10 3-5.5M15.5 10l-3-5.5M9.5 14v2.5M14.5 14v2.5"/>',
 coffee:'<path d="M5 9h11v5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5Z"/><path d="M16 10h1.5a2.5 2.5 0 0 1 0 5H16"/><path d="M9 3.5c-.8 1 .8 2 0 3M12.5 3.5c-.8 1 .8 2 0 3"/>',
 food:'<path d="M6 3v6a2 2 0 0 0 4 0V3M8 11v10"/><path d="M17 21V3c-2 1-3.5 3.5-3.5 7v3H17"/>',
 car:'<path d="M5 17v2.2M19 17v2.2"/><path d="M3.5 13.5 5.3 8.2A2 2 0 0 1 7.2 6.8h9.6a2 2 0 0 1 1.9 1.4l1.8 5.3V17H3.5Z"/><path d="M7.2 13.4h.01M16.8 13.4h.01"/>',
 repeat:'<path d="M4 12a7 7 0 0 1 12-4.9L18 9"/><path d="M18 4v5h-5"/><path d="M20 12a7 7 0 0 1-12 4.9L6 15"/><path d="M6 20v-5h5"/>',
 pulse:'<path d="M3 12h4l2.5-6 5 12 2.5-6h4"/>',
 heart:'<path d="M12 20.5s-7.5-4.6-7.5-10.4A4.1 4.1 0 0 1 12 7.6a4.1 4.1 0 0 1 7.5 2.5c0 5.8-7.5 10.4-7.5 10.4Z"/>',
 home:'<path d="M4 11 12 4l8 7"/><path d="M6 9.5V20h12V9.5"/><path d="M10 20v-5h4v5"/>',
 bolt:'<path d="M13 3 5 14h6l-1 7 8-11h-6Z"/>',
 bag:'<path d="M5.5 8h13l-1 12.5h-11Z"/><path d="M9 10V7a3 3 0 0 1 6 0v3"/>',
 gift:'<path d="M4 11h16v9H4Z"/><path d="M3 7.5h18V11H3ZM12 7.5V20"/><path d="M12 7.5C10.5 4 7 4 7 6s3 1.5 5 1.5ZM12 7.5c1.5-3.5 5-3.5 5-1.5s-3 1.5-5 1.5Z"/>',
 ticket:'<path d="M4 8a2 2 0 0 0 2-2h12a2 2 0 0 0 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 0-2 2H6a2 2 0 0 0-2-2v-2a2 2 0 0 0 0-4Z"/><path d="M13 6v12" stroke-dasharray="2 2.5"/>',
 book:'<path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H11v16H5.5A1.5 1.5 0 0 1 4 18.5ZM20 5.5A1.5 1.5 0 0 0 18.5 4H13v16h5.5a1.5 1.5 0 0 0 1.5-1.5Z"/>',
 child:'<circle cx="12" cy="6" r="2.5"/><path d="M8 21v-5l-2-3.5L9.5 10h5l3.5 2.5-2 3.5v5"/>',
 paw:'<circle cx="7.5" cy="9.5" r="1.6"/><circle cx="11" cy="6.5" r="1.6"/><circle cx="15" cy="6.8" r="1.6"/><circle cx="17.8" cy="10.4" r="1.6"/><path d="M8.5 17.5c0-2.5 1.8-5 3.9-5s3.9 2.5 3.9 5c0 1.6-1.4 2.3-3.9 1.6-2.5.7-3.9 0-3.9-1.6Z"/>',
 percent:'<path d="M18 6 6 18"/><circle cx="7.5" cy="7.5" r="2.2"/><circle cx="16.5" cy="16.5" r="2.2"/>',
 dots:'<circle cx="6" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="18" cy="12" r="1.3"/>',
 tag:'<path d="M3.5 12.2V4.5a1 1 0 0 1 1-1h7.7l8.3 8.3a1.4 1.4 0 0 1 0 2l-6.2 6.2a1.4 1.4 0 0 1-2 0Z"/><circle cx="8" cy="8" r="1.4"/>',
 bus:'<rect x="5" y="3.5" width="14" height="14" rx="3"/><path d="M5 11h14M8 20.5v-3M16 20.5v-3M8.5 14.5h.01M15.5 14.5h.01"/>',
 sparkle:'<path d="M12 3.5 13.8 9l5.7 1.8-5.7 1.8L12 18l-1.8-5.4-5.7-1.8L10.2 9Z"/><path d="M18.5 16.5v4M16.5 18.5h4"/>',
 spray:'<path d="M9 9h6v11.5H9Z"/><path d="M10.5 9V6h3v3M13.5 6h2.5l1.5-2M18 7h1.5M18 9.5h1.5"/>',
 users:'<circle cx="9" cy="8.5" r="3"/><path d="M3.5 19.5a5.5 5.5 0 0 1 11 0"/><circle cx="17" cy="9.5" r="2.4"/><path d="M15.5 14.4a4.6 4.6 0 0 1 5 4.6"/>',
 send:'<path d="M20.5 3.5 10 14"/><path d="m20.5 3.5-6.5 17-4-6.5-6.5-4Z"/>',
 undo:'<path d="M9 8H4.5V3.5"/><path d="M4.8 8A8 8 0 1 1 4 13"/>',
 shield:'<path d="M12 3.5 19 6v5.5c0 4.4-3 8-7 9.5-4-1.5-7-5.1-7-9.5V6Z"/><path d="m9 12 2 2 4-4"/>',
 building:'<path d="M4 20.5h16M6 20.5V9l6-4.5L18 9v11.5M9.5 20.5v-6h5v6"/>',
 briefcase:'<rect x="3.5" y="7.5" width="17" height="12" rx="2.5"/><path d="M9 7.5V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5v2M3.5 12.5h17"/>',
 screen:'<rect x="3.5" y="4.5" width="17" height="11.5" rx="2"/><path d="M9 20h6M12 16v4"/>',
 cash:'<rect x="3" y="6.5" width="18" height="11" rx="2.5"/><circle cx="12" cy="12" r="2.4"/><path d="M6.5 9.5h.01M17.5 14.5h.01"/>',
};
/** Tone classes of theme.css and their colours (the Sankey needs the value itself). */
export const tones={sky:'#2b9fe0',green:'#2f9e73',brown:'#a36a43',orange:'#e07b39',indigo:'#5a67d8',pink:'#d0568f',cyan:'#0e9fb5',teal:'#1c9c8c',slate:'#6f8190',amber:'#c99a22',purple:'#9b5bd0',rose:'#e0567a',magenta:'#c2458a',steel:'#3f7fa6',yellow:'#e39b2e',tan:'#b07a4a',olive:'#8a6d3b',gray:'#8f9d9e',lime:'#6aa84f',violet:'#7c5cd6',navy:'#34568b',coral:'#e5735f'};
// The word that appears first in the name decides («Кафе, ресторани, кава» is a restaurant category); rule order breaks ties.
const rules=[
 [/подорож|відпуст|поїздк|travel|trip/iu,'plane','sky'],
 [/продукт|супермаркет|groc/iu,'basket','green'],
 [/кав[аиіяю’'ʼ]|coffee/iu,'coffee','brown'],
 [/кафе|ресторан|їжа|доставк|dining|food/iu,'food','orange'],
 [/авто|пальн|паркув|такс|car|fuel|taxi|parking/iu,'car','indigo'],
 [/транспорт|метро|автобус|transport/iu,'bus','steel'],
 [/підписк|стрим|стрім|subscr|stream/iu,'repeat','pink'],
 [/цифров|сервіс|digital/iu,'screen','violet'],
 [/спорт|фітнес|sport|fitness/iu,'pulse','cyan'],
 [/здоров|аптек|медиц|добавк|психолог|терап|лікар|стоматолог|клінік|health|pharm|medic|doctor|therap/iu,'heart','teal'],
 [/краса|догляд|beauty|care/iu,'sparkle','magenta'],
 [/оренд|іпотек|житло|rent|mortgage|housing/iu,'home','slate'],
 [/комунал|зв[’'ʼ]?язок|інтернет|мобільн|utilit/iu,'bolt','amber'],
 [/хоз|побут|господар|household/iu,'spray','tan'],
 [/покупк|одяг|взутт|техні|дім|shopping|clothing|electron|home/iu,'bag','purple'],
 [/подарун|благодій|gift|charit/iu,'gift','rose'],
 [/розваг|дозвіл|кіно|культур|ігр|entertain|leisure|game/iu,'ticket','yellow'],
 [/освіт|курс|книг|educat/iu,'book','navy'],
 [/діт|дитин|kid|child/iu,'child','coral'],
 [/^сім|сімейн|родин|допомог|батьк|family|parent/iu,'users','coral'],
 [/тварин|pet/iu,'paw','lime'],
 [/страхув|insur/iu,'shield','steel'],
 [/державн|держ|government/iu,'building','slate'],
 [/професійн|послуг|service/iu,'briefcase','navy'],
 [/податк|комісі|tax|fee/iu,'percent','olive'],
 [/виплат|переказ|transfer|payout/iu,'send','violet'],
 [/повернен|refund/iu,'undo','gray'],
 ];
// «Інше» only when no other word matched («Інший транспорт» is transport).
const other=[/^інш|^other|різне/iu,'dots','gray'];
const fallback=['sky','orange','indigo','green','pink','amber','purple','teal','rose','lime','violet','coral'];
const cache=new Map();
/** Icon, tone class and colour of a category, from its displayed name (and its key when the name says nothing). */
export function categoryIdentity(name,key=name){
 const id=`${name}\u0000${key}`;if(cache.has(id))return cache.get(id);
 const text=`${name??''} ${key??''}`;let rule=null,at=Infinity;
 for(const candidate of rules){const m=candidate[0].exec(text);if(m&&m.index<at){rule=candidate;at=m.index;}}
 if(!rule&&other[0].test(text))rule=other;
 let hash=0;for(const c of String(key??name??''))hash=(hash*31+c.codePointAt(0))>>>0;
 const [icon,tone]=rule?[rule[1],rule[2]]:['tag',fallback[hash%fallback.length]];
 const identity={icon,tone,color:tones[tone]};
 cache.set(id,identity);return identity;
}
export const iconSvg=(name,cls='mw-icon')=>`<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${paths[name]??paths.tag}</svg>`;
/** A decorative category tile; the category's name is always shown next to it. */
export function categoryTile(name,key=name,cls=''){const {icon,tone}=categoryIdentity(name,key);return `<span class="mw-cat mw-tone-${tone}${cls?' '+cls:''}" aria-hidden="true">${iconSvg(icon)}</span>`;}
/** A category chip: the tone dot and the name. */
export function categoryChip(name,key=name,cls=''){const {tone}=categoryIdentity(name,key);return `<span class="mw-chip mw-tone-${tone}${cls?' '+cls:''}"><i aria-hidden="true"></i>${String(name).replace(/[&<>"']/gu,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}</span>`;}
/** Letters of an account tile: Interactive Brokers «IB», Ethereum «Ξ», otherwise the name's first letter; physical cash draws a banknote. */
export function monogram(name,{cash=false}={}){
 if(cash)return iconSvg('cash');
 const text=String(name??'').trim();
 if(/^ibkr$|interactive brokers/iu.test(text))return 'IB';
 if(/^ethereum$/iu.test(text))return 'Ξ';
 return [...text][0]??'·';
}
