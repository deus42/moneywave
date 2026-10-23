import type {PlaceResearch,ResearchFact,ResearchSource} from './model.js';
import air from './air-quality.json';
import {placeContext} from './place-context';

type Register=(title:string,url:string,kind?:ResearchSource['kind'],checkedAt?:string)=>string;
const checkedAt='2026-10-22';
const eeaUrl='https://www.eea.europa.eu/en/topics/in-depth/air-pollution/european-city-air-quality-viewer';
const csvUrl='https://tableau-public.discomap.eea.europa.eu/views/City_AQ_Viewer_2025/EuropeanCityRanking.csv?:showVizHome=no';
const coastalSources:Record<string,[string,string]>={
 HR:['Opatija Tourist Board — Lungomare','https://www.visitopatija.eu/en/lungomare-volosko-opatija-v23'],
 ES:['Turisme de Barcelona — Barcelona Beach City','https://barcelonaturisme.com/imgfiles/web/pdf/Barcelona_Beach_City.pdf'],
 CY:['Visit Cyprus — Akti Olympion, Limassol','https://www.visitcyprus.com/discover-cyprus/sun-sea/beaches/akti-olympion-b-beach-blue-flag/'],
 US:['NYC Health — city beaches','https://www.nyc.gov/site/doh/health/health-topics/beach-homepage.page'],
};
// Geographic/editorial context, not private ratings. One place is used for both dimensions.
const places:Record<string,[string,string,string]>={
 AT:['Відень','Місто без моря; Дунай і парки не замінюють узбережжя.','Велика столиця з метро та університетами.'],
 BE:['Брюссель','Узбережжя потребує окремої поїздки; повсякдення не біля моря.','Міжнародна столиця з метро та щільною міською інфраструктурою.'],
 BG:['Софія','Далеко від моря; гори поруч, але вони не гарантують чистого міського повітря.','Столиця з метро й міською інфраструктурою; менший міжнародний масштаб.'],
 HR:['Опатія','Адриатичне узбережжя в самому місті; локальне повітря потребує окремого виміру.','Невелике курортне місто. Рієка поруч, але це не великий мегаполіс.'],
 CY:['Лімасол','Море в місті; пил і міське забруднення перевіряються окремо.','Міжнародне прибережне місто, але невелике за масштабом і вибором транспорту.'],
 CZ:['Прага','Місто без моря; річка й парки — інший тип середовища.','Велика столиця, метро, університети, культурне життя.'],
 DK:['Копенгаген','Морське узбережжя й міські гавані; прохолодний вітряний клімат.','Щільна міжнародна столиця з метро та велосипедною інфраструктурою.'],
 EE:['Таллінн','Балтійське море в місті; короткий теплий сезон.','Компактна столиця; масштаб і розмаїття менші за великі європейські центри.'],
 FI:['Гельсінкі','Морське узбережжя й острови; холодний сезон не прибирає доступу до моря.','Столиця з метро, трамваями та університетами, помірний масштаб.'],
 FR:['Париж','Далеко від моря; озеленення й повітря оцінюються окремо від узбережжя.','Глобальний мегаполіс, метро/RER, культурні й освітні установи.'],
 DE:['Берлін','Місто без моря; озера й парки не є морським узбережжям.','Велике міжнародне місто з S/U-Bahn та широким культурним вибором.'],
 GR:['Афіни','Узбережжя агломерації доступне; спека й забруднення не зникають через близькість моря.','Велика щільна агломерація, метро, культура й університети.'],
 HU:['Будапешт','Місто без моря; Дунай не замінює морське узбережжя.','Велика столиця з метро й міськими послугами.'],
 IE:['Дублін','Дублінська затока й узбережжя поруч; море прохолодне.','Міжнародна столиця; менший масштаб, ніж Лондон чи Париж.'],
 IT:['Рим','Остія — морська частина міста; з центральних районів потрібна поїздка.','Велика столиця з університетами й міськими послугами; транспорт залежить від району.'],
 LV:['Рига','Ризька затока поруч; морське узбережжя не в кожному районі.','Столична інфраструктура; компактніше за великі мегаполіси.'],
 LT:['Вільнюс','Далеко від Балтійського моря; зелені простори — окрема перевага.','Компактна столиця, менший масштаб міжнародного міського життя.'],
 LU:['Люксембург','Місто без моря; парки та ліси поруч.','Міжнародне, але невелике місто, не мегаполіс.'],
 MT:['Валлетта','Море поруч; щільна забудова, трафік і повітря потребують окремої оцінки.','Компактна столиця та сусідні міста; це не масштаб великого мегаполіса.'],
 NL:['Амстердам','Північне море за містом; канали та IJ не є морським пляжем.','Щільне міжнародне місто з транспортом й університетами.'],
 PL:['Варшава','Далеко від моря; зимове забруднення перевіряється за вимірами.','Велика столиця, метро, університети й діловий центр.'],
 PT:['Лісабон','Тежу в місті; океанські пляжі — на узбережжі агломерації.','Велика жвава агломерація з метро та міжнародним середовищем.'],
 RO:['Бухарест','Далеко від моря; озера й парки не замінюють узбережжя.','Велика столиця з метро й університетами.'],
 SK:['Братислава','Місто без моря; Дунай і природа — інші типи дозвілля.','Невелика столиця; Відень поруч, але його масштаб не зараховується місту.'],
 SI:['Любляна','Узбережжя потребує поїздки; зелена столиця не означає відсутності забруднення.','Компактна університетська столиця, не великий мегаполіс.'],
 ES:['Барселона','Міські пляжі; морський вітер не усуває транспортне забруднення.','Велика міжнародна агломерація з метро та університетами.'],
 SE:['Стокгольм','Балтійський архіпелаг і вода в місті; прохолодний клімат.','Велика столична агломерація з метро та міжнародними компаніями.'],
 GB:['Лондон','Набережна Темзи не є морем; узбережжя потребує окремої поїздки.','Глобальний мегаполіс, метро/залізниця й університети.'],
 US:['Нью-Йорк','Атлантичні пляжі є в межах міста; доступ залежить від району.','Глобальний мегаполіс із метро та широким вибором районів, послуг і університетів.'],
};

export function placeResearch(code:string,mobility:ResearchFact,source:Register):PlaceResearch{
 const [city,sea,urban]=places[code]!;
 const eea=source('EEA — European city air quality ranking: methodology',eeaUrl,'statistics',checkedAt);
 const data=(air as Record<string,{area:string;period:string;pm25:number;no2:number;o3:number;rank:number;total:number}|null>)[code];
 const airFact:ResearchFact=data?{
  text:`${data.area}, ${data.period}: PM2.5 ${data.pm25} мкг/м³, NO₂ ${data.no2} мкг/м³; позиція ${data.rank} із ${data.total} за сумарним довгостроковим ризиком PM2.5/NO₂/O₃ (1 — найменший). Модельована експозиція населення; межі агломерації й район відрізняються. Це не поточний AQI.`,
  sources:[eea,source('EEA — city ranking data, 2024–2025',csvUrl,'statistics',checkedAt)],status:'current',
 }:{text:`${city}: зіставного міського спостереження повітря в цьому зрізі немає. Не підставляємо інше місто, нуль або «чисте повітря» лише через море. Оцінка середовища попередня.`,sources:[eea],status:'uncertain'};
 const coast=coastalSources[code],coastRefs=coast?[source(coast[0],coast[1],'official',checkedAt)]:mobility.sources;
 return {...placeContext(code,source),city,sea:{text:`${city}: ${sea}`,sources:coastRefs,status:'current',assessment:true},urban:{text:`${city}: ${urban} Оцінка масштабу, транспорту й послуг; культурну пропозицію оцінено окремо.`,sources:mobility.sources,status:'current',assessment:true},air:airFact};
}

export function integrationResearch(source:Register):ResearchFact{
 return {text:'Міграція та інтеграція: перевіряти володіння місцевою мовою, доступ до роботи, житлову й шкільну сегрегацію, довіру та дискримінацію. OECD дає порівняння інтеграції на рівні країн; локальна ситуація потребує даних району. Частка іноземців сама по собі не є показником злочинності. Зіставного районного індексу тут немає; окремий числовий штраф не застосовано.',sources:[source('OECD/EU — Indicators of Immigrant Integration, 2023', 'https://www.oecd.org/en/data/dashboards/indicators-of-immigrant-integration.html','statistics',checkedAt)],status:'uncertain',assessment:true};
}

export function citySafety(code:string,base:ResearchFact,source:Register):ResearchFact{
 const local:Record<string,[string,[string,string][]]>={
  GB:['Лондон: Met для року до березня 2025 наводить 3.0 robbery та 7.3 violence with injury на 1 000 мешканців; останнє нижче 8.7 по England/Wales. Крадіжки й robbery залишаються окремими ризиками, особливо в транспортних і туристичних вузлах. За повідомленням Met від 08.10.2026, street phone theft знизився на 21% за рік до серпня 2026. Тренд не гарантує безпеки конкретного району.',[
   ['Met — A New Met for London Phase 2, p.10','https://www.met.police.uk/SysSiteAssets/media/downloads/force-content/met/about-us/a-new-met-for-london/a-new-met-for-london-phase-2.pdf'],
   ['Met — phone theft update, 8 October 2026','https://news.met.police.uk/news/met-seizes-hundreds-of-stolen-phones-as-thefts-hit-four-year-low-513695'],
  ]],
  FR:['Париж, 2025: INSEE/SSMSI наводить 45.2 зареєстрованої крадіжки без застосування насильства на 1 000 мешканців проти 9.2 у метрополійній Франції. Знаменник — мешканці, тоді як потерпілі можуть бути туристами/ком’ютерами; це не ймовірність стати жертвою й не прямий аналог британської категорії robbery. Район, транспорт і час доби суттєві.',[
   ['INSEE/SSMSI — sécurité, territoires, 2025','https://www.insee.fr/fr/outil-interactif/5367857/territoires/40_SOC/46_SEC'],
  ]],
  US:['Нью-Йорк: NYPD фіксує зниження shootings, robbery та retail theft у 2025; це не усуває різниці між precincts і ризиків конкретного маршруту. Перевірка міста не переноситься на SF, Seattle або Austin. Американські категорії обліку не прирівнюються до європейських.',[
   ['NYPD — full-year 2025 crime statistics','https://www.nyc.gov/site/nypd/news/PR001/nypd-safest-year-ever-gun-violence-fewest-shooting-incidents-shooting'],
  ]],
 };
 const s=local[code];
 return s?{...base,text:`${base.text} ${s[0]}`,sources:[...base.sources,...s[1].map(([title,url])=>source(title,url,'statistics',checkedAt))]}:base;
}
