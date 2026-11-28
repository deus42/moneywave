import type {CitizenshipCatalog,CountryResearch,ResearchFact,ResearchSource,RouteKind,RuleStatus} from './model.js';
import {legalSeeds} from './legal.js';
import {taxSeeds} from './tax.js';
import {lifeSeeds} from './life.js';
import {mobilityResearch} from './mobility.js';
import taxSources from './tax-sources.json';
import migrationSources from './migration-sources.json';
import routeSources from './route-sources.json';
import nomadSources from './nomad-sources.json';
import {routeDetails} from './route-details.js';
import livingSources from './living-sources.json';
import safety from './safety.json';
import {fees,processing} from './details.js';
import housing from './housing.json';
import health from './health.json';
import {countrySummary} from './summary.js';
import {referenceCountry} from './reference.js';
import {familyBenefits} from './family.js';
import {citySafety,integrationResearch,placeResearch} from './place.js';
import {additionalCountries} from './additional-countries.js';

const checkedAt='2026-10-11';
const sources:ResearchSource[]=[];
function source(title:string,url:string,kind:ResearchSource['kind']='official',checked=checkedAt):string {
 const found=sources.find(s=>s.url===url);if(found){if(checked>found.checkedAt)found.checkedAt=checked;return found.id;}
 const id=`cit-${sources.length+1}`;
 sources.push({id,title,url,kind,checkedAt:checked,publisher:new URL(url).hostname.replace(/^www\./u,'')});return id;
}
const fact=(text:string,refs:string[],status:RuleStatus='current',assessment=false):ResearchFact=>({text,sources:refs,status,...(assessment?{assessment:true}:{})});
const eu=source('EU long-term residence — Directive 2003/109/EC','https://eur-lex.europa.eu/eli/dir/2003/109');
const ua=source('ДМС — множинне громадянство з 16 січня 2026','https://dmsu.gov.ua/news/dms/20205.html');
const uaList=source('КМУ №589 — перелік держав, 8 травня 2026','https://www.kmu.gov.ua/storage/app/uploads/public/6a0/1dd/9c0/6a01dd9c01972675497354.pdf');
const uaCurrent=source('ДМС — чинний перелік, постанови №589 та №826','https://dmsu.gov.ua/vazhlivo/21122.html');
const gdp=source('Eurostat — GDP per capita PPS, 2025 preliminary / 25.03.2026','https://ec.europa.eu/eurostat/statistics-explained/SEPDF/cache/103399.pdf','statistics');
const ict=source('Eurostat — ICT specialists, 2025 / 27.05.2026','https://ec.europa.eu/eurostat/en/web/products-eurostat-news/w/ddn-20260527-2','statistics');
const english=source('EF EPI 2025 — voluntary test sample, not a population census','https://www.ef.com/wwen/epi/','statistics');
const education=source('European Commission — Study in Europe','https://education.ec.europa.eu/study-in-europe','official');
const crime=source('Eurostat — intentional homicide, 2024, per 100,000','https://ec.europa.eu/eurostat/databrowser/view/crim_off_cat/default/table?lang=en','statistics');
const usCareer=source('BLS — software careers, 2024–2034 projection','https://www.bls.gov/ooh/computer-and-information-technology/software-developers.htm','statistics');
const ukEducation=source('UK Parliament — international students, 2026','https://commonslibrary.parliament.uk/research-briefings/cbp-7976/');
const usEducation=source('EducationUSA — finance your studies','https://educationusa.state.gov/your-5-steps-us-study/finance-your-studies');
const ukProposal=source('Home Office — earned settlement consultation','https://www.gov.uk/government/consultations/earned-settlement/a-fairer-pathway-to-settlement-statement-and-accompanying-consultation-on-earned-settlement-accessible');
const wa=source('Washington DOR — income tax effective 2028','https://dor.wa.gov/taxes-rates/income-tax');
const more:Record<string,[string,string][]>= {
 IE:[['Stamp 4 upgrades — 21 / 57 months','https://www.irishimmigration.ie/registering-your-immigration-permission/how-to-renew-your-current-permission/information-on-stamp-4-upgrades/'],['Immigration permission stamps','https://www.irishimmigration.ie/registering-your-immigration-permission/information-on-registering/immigration-permission-Stamps/']],
 NL:[['IND — Ukrainian renunciation postponement','https://ind.nl/en/ukraine/flexible-handling-of-residence-permits-ukrainians'],['IND — temporary/non-temporary purposes','https://ind.nl/en/becoming-a-dutch-national-temporary-and-non-temporary-purposes-of-residence']],
 GB:[['Skilled Worker ILR — current rules','https://www.gov.uk/indefinite-leave-to-remain-tier-2-t2-skilled-worker-visa'],['Global Talent','https://www.gov.uk/global-talent/overview']],
 US:[['USCIS — naturalisation eligibility','https://www.uscis.gov/sites/default/files/document/guides/chapter4.pdf']],
 HR:[['MUP — digital nomads','https://mup.gov.hr/aliens-281621/stay-in-the-republic-of-croatia/temporary-stay-of-digital-nomads/286833']],
 SI:[['Slovenia — digital nomads since 21.11.2025','https://www.gov.si/en/news/2025-11-21-temporary-residence-permit-for-digital-nomads/']],
 FI:[['Migri — permanent residence changes 2026','https://migri.fi/en/amendments-to-aliens-act-regarding-permanent-residence-permits-2026']],
 BG:[['MVR — digital nomad legislation, article 24(1)(23)','https://pitay.government.bg/application/19295/view']],
};
const entrySources:Record<string,[string,string][]>= {
 IE:[['DETE — Critical Skills Employment Permit','https://enterprise.gov.ie/en/what-we-do/workplace-and-skills/employment-permits/permit-types/critical-skills-employment-permit/']],
 NL:[['IND — highly skilled migrant','https://ind.nl/en/residence-permits/work/highly-skilled-migrant'],['IND — start-up','https://ind.nl/en/residence-permits/work/start-up']],
 GB:[['Home Office — Skilled Worker visa','https://www.gov.uk/skilled-worker-visa']],
 US:[['US State Department — temporary workers','https://travel.state.gov/content/travel/en/us-visas/employment/temporary-worker-visas.html'],['US State Department — employment-based immigration','https://travel.state.gov/content/travel/en/us-visas/immigrate/employment-based-immigrant-visas.html']],
 DK:[['SIRI — work schemes','https://www.nyidanmark.dk/en-GB/Words%20and%20Concepts%20Front%20Page/SIRI/Erhvervsordninger%20i%20SIRI%20-%20en%20oversigt'],['SIRI — Startup Denmark','https://www.nyidanmark.dk/en-GB/You-want-to-apply/Work/Start-up-Denmark']],
};
const routeNames:Record<RouteKind,string>={employment:'Найм',self:'Самозайнятість',business:'Підприємництво',talent:'Talent / високі кваліфікації',study:'Навчання',nomad:'Digital nomad'};
const residence:Record<string,string>={
 US:'Green Card test або substantial presence test (зважені дні за 3 роки), treaty exceptions окремо. Громадяни США й зазвичай resident aliens декларують світовий дохід. Переїзд не припиняє citizen taxation.',
 GB:'Statutory Residence Test: automatic overseas/UK tests, ties та split-year за умовами. Це не лише 183 дні. Робота з Англії для foreign client зазвичай не стає іноземним пасивним доходом.',
 IE:'183 дні за рік або 280 за два роки з мінімумом 30 у кожному; residence, ordinary residence та domicile — окремі тести. Non-dom remittance basis не універсально звільняє працю, виконану в Ірландії.',
 CY:'183-day або окремий 60-day rule з сукупністю умов: немає іншої tax residence, постійне житло та qualifying business/employment/office. Non-dom — інший тест.',
};
const statusFor=(text:string):RuleStatus=>/потребу[єють]*.*(?:перевір|звір|підтверд|уточ)|потрібно підтвердити|потрібне підтвердження|потребують окрем|Статус.*перевір|уточнити|Чинний тариф/iu.test(text)?'uncertain':'current';
const drafts:(Omit<CountryResearch,'summary'|'family'|'life'>&{life:Omit<CountryResearch['life'],'place'|'integration'>})[]=legalSeeds.map(l=>{
 const primary=source(`${l.name} — громадянство та умови`,l.source);
 const extra=(more[l.code]??[]).map(([title,url])=>source(title,url));
 const migration=(migrationSources as Record<string,{title:string;url:string}>)[l.englishName];
 const entryRefs=(entrySources[l.code]??[]).map(([title,url])=>source(title,url));
 const routeRefs=migration?[source(migration.title,migration.url),...entryRefs,...extra]:[...entryRefs,...extra,primary];
 const routePages=(routeSources as Record<string,Record<string,{title:string;url:string}>>)[l.englishName];
 const nomad=(nomadSources as Record<string,{title:string;url:string}>)[l.code];
 const legalRefs=[primary,...extra];
 const fee=fees[l.code],duration=processing[l.code];
 const t=taxSeeds[l.code]!;
 const taxes=((taxSources as Record<string,{title:string;url:string}[]>)[l.code]??[]).map(s=>source(s.title,s.url));
 const life=lifeSeeds[l.code]!;
 const hs=health.find(h=>h.code===l.code)!;
 const hRef=source(`OECD — ${l.name}, health indicators 2025${l.code==='BG'?' / review 2026':''}`,hs.url,'statistics');
 const euCountry=!['GB','US'].includes(l.code);
 const living=(livingSources as Record<string,{title:string;url:string}>)[l.englishName];
 const livingRefs=living?[source(living.title,living.url)]:[l.code==='US'?usCareer:ukEducation];
 const hasEuLtr=euCountry&&!['IE','DK'].includes(l.code);
 const defaultClock='EU LTR: навчання/професійна підготовка зазвичай зараховуються наполовину після переходу на qualifying status; temporary protection виключений. Для національного ПМП і громадянства діє окремий національний відлік — не переносити EU LTR правило автоматично.';
 const otherClock=l.code==='US'?'Навчання, робочі nonimmigrant visas, parole і temporary protection не запускають citizenship clock. Початок — дата LPR/Green Card. До неї потрібна окрема імміграційна підстава; тимчасовий захист сам не конвертується у Green Card.':l.code==='GB'?'Student/Graduate та українські тимчасові схеми не є п’ятирічним Skilled Worker settlement route. Для громадянства важлива законна residence history, але без ILR подання неможливе. Окремий long residence має власні включення/винятки.':'Національні правила Данії; EU LTR не застосовується. Навчання саме не замінює вимоги трудового стажу для PR. Зарахування українського special-act residence потрібно підтвердити за конкретною історією дозволів.';
 const ukraine=fact('Є у переліку КМУ; див. спільні правила України.',[ua,uaList,uaCurrent]);
 return {
  code:l.code,name:l.name,englishName:l.englishName,region:l.region,eu:euCountry,fit:l.fit,tradeoff:l.tradeoff,entryGate:l.gate,
  routes:(Object.entries(l.routes) as [RouteKind,string][]).map(([kind,text])=>{
   const page=kind==='nomad'?nomad:routePages?.[kind==='employment'?'employed-worker':kind==='study'?'student':''];
   const refs=page?[source(page.title,page.url),...entryRefs,...extra]:routeRefs;
   const detail=routeDetails[l.code]?.[kind];
   return {kind,name:routeNames[kind],sponsor:kind==='employment',independentEntry:!(kind==='self'&&['IE','GB','US','LT','PL'].includes(l.code)),entry:fact(text,refs,statusFor(text)),
   work:detail?.work?fact(detail.work,refs):fact(kind==='employment'?'Робота в межах дозволу/контракту; зміна роботодавця може вимагати нового дозволу або повідомлення. До незалежного статусу не прирівнювати дозвіл на найм до права вести бізнес.':kind==='study'?'Основна мета — навчання; праця обмежена умовами студентського статусу. Випуск не гарантує робочого дозволу.':kind==='nomad'?'Дистанційна робота на дозволеного іноземного роботодавця/клієнтів; місцевий найм і business activity перевіряються окремо.': 'Діяльність у межах схваленого бізнесу/таланту та умов конкретного дозволу. Право вести бізнес не означає автоматично необмежений найм.',refs,kind==='employment'?'current':'uncertain'),
   renewal:detail?fact(detail.renewal,refs):fact(kind==='nomad'&&['HR','SI'].includes(l.code)?'Строк і перерва зазначені в умовах входу. Перехід на іншу підставу потребує окремої заяви до завершення законного перебування; новий DN не є автоматичним продовженням.':'Продовження до закінчення дозволу: збережена підстава, дохід/ресурси, страхування й виконання умов. Точний строк картки та пакет залежать від обраного підвиду дозволу.',refs,'uncertain'),
   settlement:fact(kind==='nomad'?'Не вважати nomad час автоматично придатним до ПМП/паспорта. Перевірити зарахування й перехід на qualifying residence перед вибором цього маршруту.':l.permanent,kind==='nomad'?refs:legalRefs,kind==='nomad'?'uncertain':'current'),
  };}),
  permanent:fact(l.permanent,[...legalRefs,...(euCountry&&!['IE','DK'].includes(l.code)?[eu]:[])]),
  residenceClock:fact(l.counting??(hasEuLtr?defaultClock:otherClock), [...legalRefs,...(euCountry&&!['IE','DK'].includes(l.code)?[eu]:[])],l.counting?'current':'uncertain'),
  absences:fact(l.absences??(hasEuLtr?'EU LTR: до отримання статусу стандартно відсутності коротші за 6 місяців поспіль і не більше 10 місяців сумарно за 5 років; винятки окремо. Після отримання: 12 місяців поза ЄС або 6 років поза державою видачі можуть призвести до втрати, з національними/Blue Card винятками. Національний статус і громадянство мають окремі правила.':'Переїзд або тривала відсутність може припинити національний дозвіл. Межі залежать від типу дозволу; до виїзду потрібне підтвердження міграційного органу. Ліміт EU LTR тут не застосовується.'),l.absences||!hasEuLtr?legalRefs:[eu],l.absences?'current':'uncertain'),
  naturalisation:{years:l.years,clock:fact(l.clock,legalRefs),conditions:fact('Потрібні законне фактичне проживання, підтвердження особи та виконання умов конкретного маршруту; перевіряються судимості/поведінка, інтеграція й, де вимагається, самозабезпечення. '+l.gate,legalRefs),language:fact(l.language,legalRefs),permanentRequired:fact(l.pr,legalRefs,statusFor(l.pr)),processing:duration?fact(duration.text,[source(duration.title,duration.url)]):fact(l.processing,legalRefs,statusFor(l.processing)),fees:fee?fact(fee.text,[source(fee.title,fee.url),...legalRefs]):fact(l.fees,legalRefs,statusFor(l.fees)),accelerated:fact(l.accelerated,legalRefs)},
  dual:{policy:l.dual,host:fact(l.host,legalRefs),ukraine},
  tax:{employment:fact(t.employment,taxes),self:fact(t.self,taxes),contributions:fact(t.contributions,taxes),funds:fact(t.funds,taxes,statusFor(t.funds)),crypto:fact(t.crypto,taxes,statusFor(t.crypto)),staking:fact(t.staking,taxes,'uncertain'),wealthExit:fact(t.wealthExit,taxes,statusFor(t.wealthExit)),incentives:fact(t.incentives,taxes),
   residence:fact(residence[l.code]??'Резидентство визначається місцевим законом: дні перебування, доступне житло та центр життєвих/економічних інтересів. 183 дні — не універсальна індульгенція. При dual residence застосовується відповідна податкова угода.',taxes,'uncertain'),
   foreignClients:fact('Український ФОП і рахунок в Україні самі по собі не звільняють працю, виконану з цієї країни. Потрібно узгодити місцеву реєстрацію, право працювати, джерело доходу, treaty credit та соціальне страхування; український єдиний податок не завжди є заліковим податком за угодою.',taxes,'uncertain'),
   administration:fact('Крім PIT: соціальні/медичні внески, страхування, VAT/реєстрація для cross-border послуг за умовами, облік, декларації та професійні збори. Бухгалтерські тарифи ринкові; без виду діяльності й бази all-in ставка невідома, не 0%.',taxes,'uncertain'),
  },
  life:{
   cities:housing.filter(h=>h.code===l.code).map(h=>({name:h.name,rent:{value:h.rent,observedAt:h.observedAt},housing:fact(`Орієнтир ${h.rent}/місяць: квартира з 1 спальнею в центрі, без комунальних; зріз ${h.observedAt}, Numbeo. ${life.housing}`,[source(`Numbeo — ${h.name}, ${h.observedAt}`,h.url,'market')]),character:fact(life.mobility,livingRefs, 'current',true),...(l.code==='US'?{localTax:usCityTax(h.name)}:{})})),
   health:fact((hs.note??`${hs.life===null?'':`OECD Health at a Glance 2025: очікувана тривалість життя ${hs.life} року (рік спостереження див. джерело); `}${hs.unmet===null?'Порівнянне значення unmet needs у цій серії не наведене. ':`незадоволена потреба в допомозі ${hs.unmet}% (OECD середнє 3.4%). `}`)+life.health,[hRef]),
   education:fact(life.education,euCountry?[education,...livingRefs]:[l.code==='US'?usEducation:ukEducation],'current',true),english:fact(life.english,life.english.startsWith('EF ')?[english]:livingRefs,'current',!life.english.startsWith('EF ')),
   safety:euCountry?fact(`Вбивства/100тис., 2024: ${(safety as Record<string,number>)[l.code]}.`,[crime]):l.code==='GB'?fact('Англія та Уельс, рік до березня 2024: 9.5 вбивства на мільйон (0.95 на 100 тис.). Це не окремий індекс Лондона/Манчестера; район і нічний маршрут потребують власної перевірки.',[source('ONS — homicide, year ending March 2024','https://www.ons.gov.uk/peoplepopulationandcommunity/crimeandjustice/articles/homicideinenglandandwales/yearendingmarch2024','statistics')]):fact('FBI: у 2024 оцінена кількість murder/non-negligent manslaughter знизилася на 14.9% проти 2023. Національне поліпшення не гарантує безпеки конкретного району; перевіряти міський police dashboard перед орендою.',[source('FBI — reported crime 2024','https://www.fbi.gov/news/press-releases/fbi-releases-2024-reported-crimes-in-the-nation-statistics','statistics')]),
   mobility:mobilityResearch(l.code,fact(life.mobility,livingRefs,'current',true),source),career:fact(life.career,euCountry?[ict,...livingRefs]:livingRefs,'current',true),
   economy:fact(euCountry?`PPS 2025 / ЄС=100: ${life.gdp}.`:'Поза рядом Eurostat EU=100; для порівняння офера потрібні місцеві ціни, податки та immigration eligibility.',euCountry?[gdp]:livingRefs,'current',!euCountry),
  },
 };
});
function usCityTax(city:string):ResearchFact {
 if(city==='Остін')return fact('Texas: немає personal state income tax; federal tax, sales/property taxes і страхування залишаються.',[source('Texas Comptroller — no personal income tax','https://star.comptroller.texas.gov/documents-by-subject/12777')]);
 if(city==='Сіетл')return fact('Washington: у 2026 немає загального податку штату на зарплату; qualifying long-term gains — 7%, понад $1m оподатковуваних gains — 9.9%, після deduction. B&O та payroll programmes окремо. Ухвалений income tax з 2028 показано окремо.',[source('Washington — capital gains rates','https://dor.wa.gov/forms-publications/publications-subject/special-notices/new-tiered-rates-washingtons-capital-gains-tax'),wa]);
 if(city==='Сан-Дієго')return fact('California: прогресивний state income tax додатково до federal; capital gains без окремої пільгової ставки штату. Місцеві business tax/registration Сан-Дієго перевіряються окремо; правила San Francisco gross receipts тут не застосовуються.',[source('FTB — capital gains and losses','https://www.ftb.ca.gov/file/personal/income-types/capital-gains-and-losses.html'),source('City of San Diego — Business Tax FAQ','https://www.sandiego.gov/treasurer/taxesfees/btax/btaxfaq','official','2026-11-28')]);
 if(city==='Сан-Франциско')return fact('California: прогресивний state income tax додатково до federal; capital gains без окремої пільгової ставки штату. Для self-employed перевірити San Francisco business registration/gross-receipts rules.',[source('FTB — capital gains and losses','https://www.ftb.ca.gov/file/personal/income-types/capital-gains-and-losses.html')]);
 return fact('New York: federal + state + NYC resident income tax; для self-employed можливі NYC unincorporated business tax і MCTMT. Порівнювати з офером поза NYC лише після перевірки actual residence.',[source('New York — current tax tables','https://www.tax.ny.gov/pit/file/tax-tables/')]);
}
// CIT-14 matrix values; researched gaps were checked on 2026-10-12.
const opatija=source('Grad Opatija — odgoj i obrazovanje','https://opatija.hr/odgoj-i-obrazovanje/','official','2026-10-19');
drafts.find(c=>c.code==='HR')!.life.cities.unshift({name:'Опатія',rent:null,
 housing:fact('Порівнянного датованого спостереження оренди для Опатії немає; ціни Загреба не підставляються.',[opatija],'uncertain',true),
 character:fact('Міські дитсадок і школи — локальний орієнтир для сім’ї. Умови зарахування та фінансування перевіряються безпосередньо в місті.',[opatija]),
});
// CIT-53: coastal and family city options. No dated market rent was captured, so none is copied from another city.
const coastalChecked='2026-11-28';
const noRent='Порівнянного датованого спостереження оренди для цього міста в каталозі немає; ціну іншого міста або сімейний бюджет не підставлено.';
const livingRef=(country:string)=>{const s=(livingSources as Record<string,{title:string;url:string}>)[country]!;return source(s.title,s.url);};
const valencia=source('Ajuntament de València — portal municipal','https://www.valencia.es/cas/inicio','official',coastalChecked);
const rodaliesR2s=source('Rodalies de Catalunya — línia R2 Sud','https://rodalies.gencat.cat/ca/sobre-rodalies/linies-i-estacions/servei_rodalia_barcelona/r2s/','official',coastalChecked);
const gavabus=source('Ajuntament de Gavà — Gavabús','https://www.gavaciutat.cat/ciutat/mobilitat-i-transports/gavabus','official',coastalChecked);
const cascais=source('Câmara Municipal de Cascais — educação','https://www.cascais.pt/educacao','official',coastalChecked);
const sanDiego=source('City of San Diego — official website','https://www.sandiego.gov/','official',coastalChecked);
const sanDiegoBeaches=source('City of San Diego — beaches and lifeguards','https://www.sandiego.gov/lifeguards/beaches','official',coastalChecked);
const barcelona=drafts.find(c=>c.code==='ES')!.life.cities.find(c=>c.name==='Барселона')!;
barcelona.character=fact(`${barcelona.character.text} Прибережні сімейні передмістя Барселони — Castelldefels, Gavà та Sitges — сполучені приміською залізницею R2 Sud; до прибережної зони Gavà Mar підвозить муніципальний Gavabús. Щоденну дорогу до офісу перевіряти окремо.`,[...barcelona.character.sources,rodaliesR2s,gavabus],barcelona.character.status,true);
drafts.find(c=>c.code==='ES')!.life.cities.push({name:'Валенсія',rent:null,
 housing:fact(noRent,[valencia,livingRef('Spain')],'uncertain',true),
 character:fact('Валенсія: море й міські пляжі, м’якша зима, ніж у Мадриді, та менший масштаб за Барселону. Державна школа іспанською/валенсійською; міжнародні школи й район перевіряються окремо.',[valencia,livingRef('Spain')],'uncertain',true),
});
drafts.find(c=>c.code==='PT')!.life.cities.push({name:'Кашкайш / Оейраш',rent:null,
 housing:fact(noRent,[cascais,livingRef('Portugal')],'uncertain',true),
 character:fact('Кашкайш / Оейраш: прибережні муніципалітети біля Лісабона з приміською залізницею лінії Cascais; міжнародні школи поруч. Щоденна дорога до Лісабона й ціна житла перевіряються на конкретному районі.',[cascais,livingRef('Portugal')],'uncertain',true),
});
drafts.find(c=>c.code==='US')!.life.cities.push({name:'Сан-Дієго',rent:null,
 housing:fact(noRent,[sanDiego],'uncertain',true),
 character:fact('Сан-Дієго: океанське узбережжя з міськими пляжами й м’яким кліматом; район, школа та авто визначають щоденний побут. До Європи — довгий переліт.',[sanDiego,sanDiegoBeaches],'uncertain',true),
 localTax:usCityTax('Сан-Дієго'),
});
const countries:CountryResearch[]=drafts.map(c=>{
 const life={...c.life,place:placeResearch(c.code,c.life.mobility,source),integration:integrationResearch(source),safety:citySafety(c.code,c.life.safety,source)};
 const base={...c,life,family:familyBenefits({...c,life},source)};
 return {...base,summary:countrySummary(base,source,'2026-10-12')};
});
countries.push(...additionalCountries(source));
const reference=referenceCountry(source,'2026-10-12');
export const citizenshipCatalog:CitizenshipCatalog={version:'2026-11-28.1',checkedAt:'2026-11-28',countries,sources,reference,
 conclusions:[
  {title:'Англомовний паспортний маршрут',text:'Оцінка: Ірландія — перший кандидат за поєднанням англійської, подвійного громадянства й 5 зараховуваних років. Вхід через реальний qualifying offer; житло та ETF tax — головні компроміси.',countries:['IE','GB']},
  {title:'Континентальна кар’єра',text:'Оцінка: Нідерланди сильні для міжнародного найму, але відмова від попереднього громадянства — принциповий бар’єр. Німеччина, Бельгія та Люксембург заслуговують порівняння, якщо готовий вчити місцеву мову.',countries:['NL','DE','BE','LU']},
  {title:'Низькі податки і паспорт — різні оптимізації',text:'Оцінка: кіпрські режими варто моделювати під конкретну діяльність. Хорватський nomad може бути тимчасовою базою, але його перерви та residence clock погано замінюють довгостроковий settlement route. США мають сенс за сильного immigration case та офера.',countries:['CY','HR','US']},
 ],shared:[
  {title:'Українське громадянство — обидві сторони',fact:fact('З 16.01.2026 закон визнає визначені випадки множинного громадянства. Офіційний перелік КМУ №589 з актуалізацією №826 охоплює початкові 29 країн каталогу (ЄС, Британія, США). Для п’яти доданих країн український бік перевіряється окремо. Це не скасовує вимогу країни натуралізації вийти з українського громадянства. Україна у відносинах із такою особою визнає її громадянином України; конкретний спосіб набуття й оформлення виходу перевіряються до заяви.',[ua,uaList,uaCurrent])},
  {title:'Чинні правила ≠ пропозиції',countries:['GB'],fact:fact('Британська консультація earned settlement пропонує базовий 10-річний строк. Вона не підміняє чинний 5-річний Skilled Worker ILR у каталозі; застосування майбутніх змін і перехідні правила не гарантовані.',[ukProposal],'proposal')},
  {title:'Ухвалено на майбутнє — Washington',countries:['US'],fact:fact('З 01.01.2028 Washington запроваджує 9.9% income tax понад $1m annual adjusted gross income за правилами нового закону. Це окремо від чинного capital gains tax і не застосовано як ставка зарплати 2026.',[wa],'future')},
  {title:'Ухвалено на майбутнє — Фінляндія',countries:['FI'],fact:fact('Новий citizenship test / вимога знання суспільства застосовуватиметься до заяв із 01.03.2027, після набрання законом чинності 01.01.2027. Передбачені альтернативні освітні докази та винятки; це окремо від чинної мовної вимоги.',[source('Migri — citizenship test law 2027','https://migri.fi/en/-/finland-to-introduce-citizenship-test-as-changes-to-citizenship-act-take-effect-on-1-january-2027?languageId=fi_FI')],'future')},
  {title:'Як читати податки',fact:fact('Ставки наведені для визначеної бази/типу доходу. Універсальне навантаження ≤12% не підтверджене: потрібні внески, страхування, витрати та структура доходу. Реальний переїзд не стирає минулі податкові зобов’язання. Перед продажем NEAR/ETF потрібні cost basis, історія rewards, дата disposal і фактичне резидентство.',countries.flatMap(c=>c.tax.residence.sources).slice(0,3),'uncertain')},
  {title:'Зіставність життя',fact:fact('Оренда — датований crowdsourced орієнтир Numbeo, не офер і не сімейний бюджет. OECD health series має різні роки та знаменники; unmet needs не дорівнює часу очікування. Статистика вбивств — національна, не оцінка конкретної адреси; системи обліку різняться. EF — добровільна вибірка тестованих дорослих. GDP PPS не є зарплатою; Luxembourg та Ireland особливо спотворені транскордонною роботою/мультинаціональними компаніями.',[gdp,english,crime,source('OECD — health profile methodology','https://www.oecd.org/en/about/projects/country-health-profiles.html','statistics')])},
 ]};
