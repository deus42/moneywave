import type {ResearchFact,ResearchSource} from './model.js';
type Register=(title:string,url:string,kind?:ResearchSource['kind'],checkedAt?:string)=>string;
const context:Record<string,string>={
 IE:'Дублін: острів без фіксованого зв’язку з континентальною Європою; поїздка туди потребує літака або порома. Авіахаб не замінює можливість просто виїхати автомобілем.',
 MT:'Валлетта: острів без мосту чи тунелю до континенту. Пором до Сицилії перевозить автомобілі, але не є безперервним сухопутним маршрутом; авіа й морські переходи залежать від розкладу.',
 CY:'Лімасол: острів без фіксованого зв’язку з континентальною Європою; основна альтернатива — перельоти через Ларнаку/Пафос. Морські маршрути потребують окремої перевірки сезону й перевезення авто.',
 GB:'Лондон: острів, але Eurostar дає залізничний зв’язок із континентом, LeShuttle перевозить автомобілі через тунель. Бронювання, термінал і прикордонні процедури відрізняють це від звичайного виїзду трасою.',
 DK:'Копенгаген: острови сполучені фіксованими мостами; Øresund має дорогу й залізницю до Швеції. Це не ізоляція Мальти/Кіпру; до центральної Європи наземний шлях довший.',
 SE:'Стокгольм: до континентальної Європи можна дістатися сушею через Данію; відстань велика, тому літак або пором часто практичніші. Острови міста не означають відсутності наземного виїзду.',
 FI:'Гельсінкі: наземний об’їзд Балтики до центральної Європи дуже довгий. Пороми й авіа часто практичніші; це транспортна периферійність, а не острівна держава.',
 HR:'Опатія: материкове узбережжя, автомобільний доступ до Словенії, Італії та далі Центральної Європи. Залізничний/авіавибір потребує під’їзду до регіональних вузлів; не прирівнювати його до столиці.',
 US:'Нью-Йорк: великий авіавузол і наземні маршрути Північної Америки, але поїздки до Європи трансатлантичні. Висока оцінка міського метро не усуває цю віддаленість.',
};
const refs:Record<string,[string,string][]>= {
 IE:[['Tourism Ireland — travel by air or ferry','https://www.ireland.com/en/plan-your-trip/travel/getting-to-ireland/']],
 MT:[['Virtu Holdings — Malta/Sicily car and passenger ferry','https://virtu.com.mt/subsidiaries/virtu-ferries/']],
 CY:[['Visit Cyprus — airports and travel information','https://www.visitcyprus.com/cyprus-travel-updates-visitors-information/']],
 GB:[['Eurostar — Channel Tunnel','https://www.eurostar.com/uk-en/travel-info/eurostar-experience/the-channel-tunnel'],['LeShuttle — vehicle crossing','https://www.leshuttle.com/uk-en/eurotunnel']],
 DK:[['Øresundsbron — road and rail connection','https://www.oresundsbron.com/en/traffic-information']],
 SE:[['Øresundsbron — road and rail connection','https://www.oresundsbron.com/en/traffic-information']],
};
/** Geographic/editorial travel context, not live schedules or a border-permission check. */
export function mobilityResearch(code:string,base:ResearchFact,register:Register):ResearchFact{
 const sources=[...base.sources,...(refs[code]??[]).map(([title,url])=>register(title,url,'official','2026-10-24'))];
 if(code!=='US')sources.push(register('European Commission — TEN-T network maps (including planned infrastructure)','https://transport.ec.europa.eu/transport-themes/infrastructure-and-investment/trans-european-transport-network-ten-t/tentec-information-system-and-ten-t-map-library/ten-t-eu-overview-maps_en','official','2026-10-24'));
 return {...base,assessment:true,text:(context[code]??base.text)+' Оцінка географії й вибору способів подорожувати, не поточних тарифів або надійності рейсів. Заплановані лінії не вважаються відкритими; право перетинати кордон перевіряється окремо.',sources:[...new Set(sources)]};
}
