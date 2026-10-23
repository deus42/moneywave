// Public rule arithmetic only. Private scenario comes through the existing owner-only advice read.
// CIT-41/43: calendar 2026; England 2026/27. No network, storage, ledger or side effects.
export function progressiveTax(income,bands){
 let previous=0,total=0;
 for(const [ceiling,rate] of bands){total+=Math.max(0,Math.min(income,ceiling)-previous)*rate;previous=ceiling;}
 return total;
}
const positive=n=>Math.max(0,n);
const source=(title,url)=>({title,url});
const gbp=.84478; // ECB 2026-10-12 observed reference, scenario conversion, not a tax return FX rate.
export const selfTaxSources={
 IE:[source('Revenue — rates and credits 2026','https://www.revenue.ie/en/personal-tax-credits-reliefs-and-exemptions/tax-relief-charts/index.aspx'),source('Revenue — USC','https://www.revenue.ie/en/jobs-and-pensions/usc/standard-rates-thresholds.aspx'),source('DSP — Class S PRSI','https://www.gov.ie/en/department-of-social-protection/publications/prsi-class-s-rates/')],
 NL:[source('Belastingdienst — deductions 2026','https://www.belastingdienst.nl/wps/wcm/connect/fisin/fisin2026/ondernemersaftrek_en_investeringsaftrek'),source('Belastingdienst — tax credits 2026','https://www.belastingdienst.nl/wps/wcm/connect/fisin/fisin2026/heffingskortingen'),source('Belastingdienst — MKB deduction cap','https://www.belastingdienst.nl/wps/wcm/connect/bldcontentnl/belastingdienst/zakelijk/winst/inkomstenbelasting/veranderingen-inkomstenbelasting-2026/mkb-winstvrijstelling-2026'),source('Belastingdienst — Zvw','https://www.belastingdienst.nl/wps/wcm/connect/bldcontentnl/belastingdienst/prive/werk_en_inkomen/zorgverzekeringswet/bijdrage_zorgverzekeringswet/tabel_werkgeversheffing_zvw_of_bijdrage_zvw/'),source('Rijksoverheid — health premium 2026','https://www.rijksoverheid.nl/documenten/vraag-en-antwoord/zorgverzekering/premie-zorgverzekering')],
 GB:[source('HMRC — income tax','https://www.gov.uk/income-tax-rates'),source('HMRC — Class 4 NI','https://www.gov.uk/government/publications/rates-and-allowances-national-insurance-contributions/rates-and-allowances-national-insurance-contributions'),source('ECB — EUR/GBP','https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/eurofxref-graph-gbp.en.html')],
 HR:[source('Government — personal allowance and bands','https://gov.hr/hr/porez-na-dohodak/1466'),source('NN — contribution bases 2026','https://narodne-novine.nn.hr/clanci/sluzbeni/2025_12_150_2237.html'),source('HOK — paušalni obrt','https://www.hok.hr/gospodarstvo-i-savjetovanje/obrtnicka-pocetnica/pausalno-oporezivanje-dohotka')],
};
/** Standard ongoing sole activity, no actual business costs/other income/dependant relief. Not an eligibility decision. */
export function selfTaxEstimate(code,scenario){
 const g=scenario?.annualIncomeEur;
 if(!Number.isFinite(g)||g<=0)return null;
 let tax,social,regime,note,taxLabel='Податок на дохід',extra=0;
 if(code==='IE'){
  tax=positive(progressiveTax(g,[[44000,.2],[Infinity,.4]])-2000-Math.min(2000,g*.2));
  const usc=g<=13000?0:progressiveTax(g,[[12012,.005],[28700,.02],[70044,.03],[100000,.08],[Infinity,.11]]);
  social=g<5000?0:Math.max(650,g*.042375);
  extra=usc;regime='Sole trader · 2026';note='Окреме оподаткування однієї особи: €2 000 personal + до €2 000 earned credit; USC і середньорічний Class S 4,2375%. Без rent/pension/family relief.';
 }else if(code==='GB'){
  const profit=g*gbp,allowance=positive(12570-positive(profit-100000)/2),base=positive(profit-allowance);
  tax=progressiveTax(base,[[37700,.2],[125140-allowance,.4],[Infinity,.45]])/gbp;
  social=progressiveTax(profit,[[12570,0],[50270,.06],[Infinity,.02]])/gbp;
  regime='Sole trader · Англія 2026/27';note=`Personal Allowance зі скороченням після £100 000; Class 4 NI. EUR/GBP ${gbp}, ECB 12.10.2026. IHS та візові збори залежать від дозволу й не включені; це не повна ціна переїзду.`;
 }else if(code==='NL'){
  const deduction=Math.min(1200,g)+(positive(g-1200)*.127),base=g-deduction;
  const ahk=positive(3115-positive(base-29736)*.06398);
  const work=g<=11965?g*.08324:g<=25845?996+(g-11965)*.31009:g<=45592?5300+(g-25845)*.0195:positive(5685-(g-45592)*.0651);
  const cappedRelief=Math.min(deduction,positive(g-78426))*(.495-.3756);
  tax=positive(progressiveTax(base,[[38883,.3575],[78426,.3756],[Infinity,.495]])+cappedRelief-ahk-work);
  social=Math.min(base,79409)*.0485+1884;
  taxLabel='Box 1 з national insurance';regime='ZZP · 2026';note='Умова: підприємець для PIT і ≥1 225 годин; €1 200 aftrek, MKB 12,7%, обмеження вигоди 37,56%, загальний/трудовий кредити. Zvw + модельний базовий поліс €1 884/рік для однієї особи. Без startersaftrek, Box 3, zorgtoeslag, франшизи та добровільної пенсії; поліс сім’ї окремо.';
 }else if(code==='HR'){
  if(g>1000000)return null; // Above this boundary corporate profit taxation must be assessed separately.
  if(g<=60000){const ceilings=[11300,15300,19900,30600,40000,50000,60000],dues=[203.4,275.4,358.2,550.8,720,900,1080];tax=dues[ceilings.findIndex(c=>g<=c)];social=290.98*12;regime='Paušalni obrt · 2026';note='Повний рік основної діяльності, поза звичайним ПДВ, оборот ≤€60 000; внески €290,98/місяць. Право на реєстрацію й критерії незалежності — окремо.';}
  else {social=1295.45*.365*12;const base=positive(g-social-7200);tax=progressiveTax(base,[[60000,.2],[Infinity,.3]]);regime='Obrt-dohodaš · Опатія 2026';note='Оборот перевищує €60 000: paušal не застосовано. База внесків 0,65 середньої зарплати, ставки 20% пенсія +16,5% медицина; особисте вирахування €7 200. Місцева шкала 20/30%. Для slobodno zanimanje база внесків вища; форма реєстрації потребує підтвердження.';}
 }else return additionalSelfTaxEstimate(code,g);
 const total=tax+social+extra,rate=total/g*100;
 return {tax,social,extra,total,rate,taxRate:tax/g*100,socialRate:social/g*100,extraRate:extra/g*100,taxLabel,extraLabel:'USC',regime,note,sources:selfTaxSources[code],score:Math.max(1,Math.min(10,Math.round(10-rate/5)))};
}

export function withTaxScores(advice){
 if(!advice?.taxScenario||!advice.criteria.some(c=>c.id==='tax'))return advice;
 const scores=Object.fromEntries(Object.entries(advice.scores).map(([code,row])=>{
  const value=selfTaxEstimate(code,advice.taxScenario);
  return [code,value?{...row,tax:{score:value.score,why:`${value.rateLow!==undefined?`Сценарії ≈${value.rateLow.toFixed(1)}–${value.rate.toFixed(1)}%; бал за верхньою межею`:`Сценарій ${value.regime}: ≈${value.rate.toFixed(1)}%`}. Податок та обов’язкові внески від повного доходу; припущення в деталях.`}}:row];
 }));
 return {...advice,scores};
}

// Public 2026 rules, read 2026-10-23. FX is one common ECB observation, not filing FX.
const fx={USD:1.1181,CZK:24.391,DKK:7.4748,HUF:365.13,PLN:4.385,RON:5.337,SEK:11.1965};
const fxSource=source('ECB — 12.10.2026','https://www.ecb.europa.eu/stats/exchange/eurofxref/shared/pdf/2026/10/20261012.pdf');
const taxClamp=(n,min,max)=>Math.min(max,Math.max(min,n));
// Solve a contribution assessed on profit after that same deductible contribution.
function netContribution(g,assess){let lo=0,hi=Math.max(g,assess(0));for(let i=0;i<60;i++){const m=(lo+hi)/2;if(m<assess(positive(g-m)))lo=m;else hi=m;}return (lo+hi)/2;}
const publicRules={
 AT:[['WKO — PIT / profit allowance','https://www.wko.at/steuern/wahl-rechtsform-steuerliche-sicht'],['WKO — GSVG 2026','https://www.wko.at/entlohnung/beitragswesen-selbstaendige-2026'],['WKO — assessment base','https://www.wko.at/sozialversicherung/gewerbliche-sozialversicherungsbeitraege-ausmass'],['RIS — GSVG §25','https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=10008422&Paragraf=25']],
 BE:[['FPS Finance — income tax 2026','https://fin.belgium.be/en/private-individuals/tax-return/tax-rates-income/tax-rates'],['INASTI — contributions','https://www.rsvz-inasti.fgov.be/fr/faq/combien-de-cotisations-sociales-dois-je-payer'],['Liantis — fund fee','https://www.liantis.be/fr/devenir-independant/cotisations-sociales/calculer'],['Brussels — municipal surcharge','https://www.bruxelles.be/taxes-communales']],
 DE:[['BMF — §32a 2026','https://grsth.bundesfinanzministerium.de/lsth/2026/A-Einkommensteuergesetz/IV-Tarif-31-34b/Paragraf-32a/inhalt.html'],['BMG — health','https://www.bundesgesundheitsministerium.de/beitraege.html'],['BMG — care','https://www.bundesgesundheitsministerium.de/themen/pflege/online-ratgeber-pflege/die-pflegeversicherung/finanzierung.html'],['DRV — self-employed pension','https://www.deutsche-rentenversicherung.de/DRV/DE/Rente/Arbeitnehmer-und-Selbststaendige/03_Selbststaendige/selbststaendige_node.html']],
 LU:[['CCSS — 2026 social parameters','https://ccss.public.lu/fr/parametres-sociaux.html'],['ACD — tax tariff','https://impotsdirects.public.lu/dam-assets/fr/legislation/LIR/LIR2025.pdf'],['ACD — CII / CO2 2026','https://impotsdirects.public.lu/fr/az/c/CII/credit-indep-2026.html']],
 DK:[['SKAT — rates / deductions 2026','https://skat.dk/en-us/help/tax-rates'],['Copenhagen — 2026 municipal rate','https://www.kk.dk/politik/budget-og-regnskab/tidligere-budgetter/budget-2026']],
 EE:[['EMTA — FIE social tax','https://www.emta.ee/en/business-client/registration-business/businesses/self-employed-persons/social-tax'],['Ministry of Finance — 2026 taxes','https://www.fin.ee/en/taxes']],
 FI:[['Vero — 2026 tax parameters','https://vero.fi/henkiloasiakkaat/verokortti-ja-veroilmoitus/verokortti/veroprosentti-ja-tuloraja/veroperusteet/'],['Finlex — §125 work credit','https://www.finlex.fi/fi/lainsaadanto/1992/1535'],['Vero — health assessment','https://www.vero.fi/syventavat-vero-ohjeet/ohje-hakusivu/338472/vakuutetun-sairausvakuutusmaksu2/'],['Elo — YEL 2026','https://www.elo.fi/en/self-employed-person/instructions-for-entrepreneurs/yel-insurance-2026']],
 SE:[['Skatteverket — 2026 calculation specification','https://www.skatteverket.se/download/18.1522bf3f19aea8075ba55c/1766385913260/teknisk-beskrivning-skv-433-2026-utgava-36.pdf'],['Skatteverket — egenavgifter','https://www.skatteverket.se/egenavgifter'],['Stockholm — tax rates','https://start.stockholm/om-stockholms-stad/utredningar-statistik-och-fakta/statistik/ekonomi/']],
 BG:[['NOI — contribution bases from August 2026','https://nssi.bg/dohod01082026/'],['NRA — independent activity','https://nra.bg/wps/portal/nra/taxes/godishen-danak-varhu-dohdite/Start-v-biznesa']],
 HU:[['NAV — flat-rate 2026','https://nav.gov.hu/print/ado/szja/Kedvezo_valtozasok_az_atalanyadozasban'],['NAV — contributions 2026','https://nav.gov.hu/pfile/file?path=%2Fnyomtatvanyok%2Fletoltesek%2Fnyomtatvanykitolto_programok_nav%2F2658%2F2658-kitoltesi-utmutato']],
 CZ:[['Financial Administration — flat tax 2026, July revision','https://financnisprava.gov.cz/cs/dane/dane/dan-z-prijmu/pausalni-dan/informace-k-institutu-pausalni-dane-pro-rok-2025'],['CSSZ — July 2026 reduction','https://www.cssz.gov.cz/-/informace-pro-osvc-o-zmene-pojistneho-na-duchodove-pojisteni-od-1-7-2026']],
 PL:[['ZUS — contributions 2026','https://www.zus.pl/documents/10182/13364587/Sk%C5%82adki%2Bprzedsi%C4%99biorc%C3%B3w%2Bw%2B2026%2Broku_DFF.pdf'],['Ministry of Finance — rates / limits','https://www.podatki.gov.pl/podatki-firmowe/pit/stawki-i-limity/']],
 SK:[['Financial Administration — sole traders','https://www.financnasprava.sk/sk/podnikatelia/dane/dan-z-prijmov/fyzicke-osoby/zivnostnici'],['Financial Administration — 2026 PIT','https://www.financnasprava.sk/sk/podnikatelia/dane/dan-z-prijmov/fyzicke-osoby/informovanie-dan-prijem-fo'],['Social Insurance — changes 2026','https://www.socpoist.sk/socialne-poistenie/zmeny-v-socialnom-poisteni/najdolezitejsie-zmeny-v-socialnom-poisteni-od-1-1']],
 LV:[['VID — self-employed 2026','https://www.vid.gov.lv/lv/saimnieciskas-darbibas-veiceji']],
 LT:[['VMI — 2026 rates / credit','https://www.vmi.lt/evmi/5725'],['VMI — deductions','https://www.vmi.lt/evmi/leid%C5%BEiami-/-neleid%C5%BEiami-atskaitymai1'],['Sodra — individual activity','https://sodra.lt/imokos/vykdau-individualia-veikla?lang=lt']],
 RO:[['ANAF — independent activity 2026','https://static.anaf.ro/static/10/Cluj/cj_DU_activ_indep_22apr2026.pdf']],
 GR:[['Ministry of Finance — PIT 2026','https://minfin.gov.gr/en/tax-policy/tax-guide/income-taxation/'],['Ministry of Labour — insurance classes','https://ypergasias.gov.gr/koinoniki-asfalisi/asfalismenoi-eisfores-kai-paroches/asfalistikes-eisfores/']],
 CY:[['Government — PIT / self-employment','https://www.businessincyprus.gov.cy/doing-business-in-cyprus/start-your-business/registering-for-income-tax-and-value-added-tax/'],['Government — insurance bases','https://www.businessincyprus.gov.cy/social-insurance-registration-and-contributions/'],['Social Insurance — 2026 occupational bases','https://www.mlsi.gov.cy/mlsi/sid/sidv2.nsf/cf8047131ac6cde5c225786f0042b6bc/0f22381a65cd1059c225786f0042d9e5'],['Tax Department — deduction limit 2026','https://www.gov.cy/media/sites/29/2026/01/IR59_2026_English__.pdf'],['Ministry of Labour — mandatory levy from 6 April','https://www.gov.cy/ergasia-kai-koinonikes-asfaliseis/ypourgeio-ergasias-kai-koinonikon-asfaliseon-dilosi-gia-tin-entaxi-ton-aftotelos-ergazomenon-stis-drastiriotites-tis-anad/']],
 MT:[['MTCA — 2026 PIT','https://mtca.gov.mt/docs/default-source/documents/2026-tax-rates.pdf?sfvrsn=37563fb2_11'],['MTCA — Class 2 2026','https://mtca.gov.mt/personal-tax/fss/social-security-contribution-rates/class-2---social-security-contribution-rates']],
 FR:[['Service Public — micro contributions','https://entreprendre.service-public.fr/vosdroits/F33339'],['BOFiP — micro ceilings 2026','https://bofip.impots.gouv.fr/bofip/14069-PGP.html/identifiant=BOI-BAREME-000044-20260819'],['Service Public — latest enacted PIT scale','https://www.service-public.gouv.fr/particuliers/vosdroits/F1419'],['Service Public — CFE 2026 minimum base','https://entreprendre.service-public.gouv.fr/vosdroits/F23999'],['Paris — published CFE rates (2023)','https://www.paris.fr/pages/taxes-et-impots-2318']],
 IT:[['Agenzia Entrate — forfettario','https://infoprecompilata.agenziaentrate.gov.it/portale/quadro-lm'],['INPS — Gestione Separata 2026','https://www.inps.it/content/dam/inps-site/it/scorporati/circolari-e-messaggi/2026/02/Circolare_15153/Allegati/16573_Circolare-numero-8-del-03-02-2026.pdf']],
 PT:[['AT — CIRS art. 68 enacted rates','https://info.portaldasfinancas.gov.pt/pt/informacao_fiscal/codigos_tributarios/cirs_rep/Pages/irs68.aspx'],['AT — CIRS art. 31 deemed expenses','https://info.portaldasfinancas.gov.pt/pt/informacao_fiscal/codigos_tributarios/cirs_rep/Pages/irs31.aspx'],['Social Security — self-employed','https://www.seg-social.pt/ptss/pssd/menu/ajuda/perguntas-frequentes/faq-definicao-codigo-regimes-contributivos']],
 ES:[['Social Security — RETA 2026','https://portal.seg-social.gob.es/wps/portal/importass/importass/Colectivos/Trabajo%20Autonomo/guia'],['Ibermutua — 2026 statutory bases / rates','https://www.ibermutua.es/wp-content/uploads/2026/04/BASES-Y-TIPOS-DE-COTIZACION-A-LA-SEGURIDAD-SOCIAL-PARA-2026.pdf'],['Catalan Tax Agency — IRPF','https://atc.gencat.cat/es/tributs/irpf/']],
 US:[['IRS — 2026 brackets / QBI','https://www.irs.gov/irb/2025-45_IRB'],['IRS — self-employment tax','https://www.irs.gov/businesses/small-businesses-self-employed/self-employment-tax-social-security-and-medicare-taxes'],['New York — 2026 state / city / MCTMT','https://www.tax.ny.gov/pdf/current_forms/it/it2105i.pdf'],['NYC — UBT','https://www.nyc.gov/site/finance/business/business-unincorporated-business-tax-ubt.page']],
 UA:[['ДПС — ФОП 3 група, 2026','https://ck.tax.gov.ua/media-ark/local-news/print-970505.html'],['НБУ — EUR/UAH, 12.10.2026','https://bank.gov.ua/NBUStatService/v1/statdirectory/exchange?valcode=EUR&date=20261012&json']],
 SI:[['SPOT — normirani 2026','https://spot.gov.si/sl/teme/davek-od-dohodka-iz-dejavnosti'],['FURS — monthly insurance bases 2026','https://www.fu.gov.si/davki_in_druge_dajatve/podrocja/prispevki_za_socialno_varnost/osnove_za_placilo_ter_zneski_prispevkov_za_socialno_varnost/'],['SPOT — contributions','https://spot.gov.si/sl/teme/prispevki-za-socialno-varnost'],['PISRS — normirani contribution base','https://pisrs.si/pregledPredpisa?id=PRAV11769&tab=analiticni']],
};
for(const [code,rows] of Object.entries(publicRules))selfTaxSources[code]=rows.map(([title,url])=>source(title,url));
function estimateResult(code,g,tax,social,regime,note,extra=0,extraLabel='Інші обов’язкові збори',currency){
 const exchange=currency?fx[currency]:1;
 tax/=exchange;social/=exchange;extra/=exchange;
 const total=tax+social+extra,rate=total/g*100;
 return {tax,social,extra,total,rate,taxRate:tax/g*100,socialRate:social/g*100,extraRate:extra/g*100,taxLabel:'Податок на дохід',extraLabel,regime,note:note+(currency?` EUR/${currency} ${exchange}; ECB 12.10.2026, незмінний курс сценарію.`:''),sources:currency?[...selfTaxSources[code],fxSource]:selfTaxSources[code],score:taxClamp(Math.round(10-rate/5),1,10)};
}
function alternatives(values,reason){
 const sorted=[...values].sort((a,b)=>a.rate-b.rate),low=sorted[0],high=sorted.at(-1);
 return {...high,rateLow:low.rate,alternatives:sorted,rangeReason:reason};
}
function additionalSelfTaxEstimate(code,g){
 const result=(tax,social,regime,note,extra=0,label,currency)=>estimateResult(code,g,tax,social,regime,note,extra,label,currency);
 if(code==='UA'){
  if(g*50.3138>10091049)return null;
  return result(g*.06,22828.08/50.3138,'ФОП 3 група · Україна 2026','5% єдиний податок +1% військовий збір із обороту, мінімальний ЄСВ 1 902,34 грн/місяць, без ПДВ і без звільнення від ЄСВ. Ліміт 10 091 049 грн; курс сценарію НБУ 12.10.2026: 50,3138 грн/€; не курс кожного фактичного надходження.');
 }
 if(code==='AT'){
  // No investment-backed allowance or optional expense forfait. SV/Vorsorge and accident reduce their own base.
  let base=taxClamp(g,6613.2,97020);
  for(let i=0;i<60;i++){const allowance=Math.min(positive(g-base*.2683-155.4)*.15,4950);base=taxClamp((g-155.4-allowance)/1.0153,6613.2,97020);}
  const social=base*.2683+155.4,profit=positive(g-social),allowance=Math.min(profit*.15,4950);
  return result(progressiveTax(profit-allowance,[[13539,0],[21992,.2],[36458,.3],[70365,.4],[104859,.48],[1000000,.5],[Infinity,.55]]),social,'Neue Selbständige · 2026','GSVG: 18,5% пенсія +6,8% медицина +1,53% Vorsorge та €155,40 accident/рік; min/max бази, автоматичний GFB 15% до €4 950. Без інвестиційного GFB та опційної витратної паушалі. Сценарій вільної професії без Gewerbeschein; WKO-збори при іншій класифікації окремо.');
 }
 if(code==='BE'){
  const social=netContribution(g,b=>progressiveTax(taxClamp(b,17374.08,110562.42),[[75024.54,.205],[110562.42,.1416]])*1.0395),b=positive(g-social);
  const pit=positive(progressiveTax(b,[[16720,.25],[29510,.4],[51070,.45],[Infinity,.5]])-11180*.25);
  return result(pit*1.06,social,'Indépendant · Брюссель 2026','Основна діяльність; внески з чистої бази після внесків, модель фонду Liantis +3,95% до внеску. Особистий мінімум €11 180. Муніципальна надбавка — модель 6% за останнім підтвердженим тарифом міста (2025); звірити муніципалітет реєстрації.');
 }
 if(code==='DE'){
  const health=taxClamp(g,1318.33*12,69750)*(.14+.029+.042);
  const assess=pension=>{const b=Math.floor(positive(g-health-pension)),y=(b-12348)/10000,z=(b-17799)/10000;
   const pit=positive(b<=12348?0:b<=17799?(914.51*y+1400)*y:b<=69878?(173.10*z+2397)*z+1034.87:b<=277825?.42*b-11135.63:.45*b-19470.38);
   return result(pit,health+pension,`Freiberufler · 2026${pension?' · DRV':' · без DRV'}`,'Німеччина: індивідуальне оподаткування, GKV без Krankengeld, середній Zusatzbeitrag 2,9%, Pflege 4,2% для бездітної особи. Freiberufler без Gewerbesteuer та церковного податку; класифікація ІТ потребує підтвердження. DRV за залежності від одного клієнта: модель стандартного внеску €735,63/місяць; добровільні внески не додано.',Math.min(pit*.055,positive(pit-20350)*.119),'Solidaritätszuschlag');};
  return alternatives([assess(0),assess(735.63*12)],'Без обов’язкової DRV / стандартна DRV за діяльності переважно для одного клієнта. Верхня межа використана в балі; індивідуальна база DRV може відрізнятися.');
 }
 if(code==='LU'){
  const minimum=2703.74*5+2771.33*7,cap=minimum*5,base=taxClamp(g,minimum,cap),deductible=base*.2375,dependency=positive(g-minimum/4)*.014,b=positive(g-deductible);
  const bands=[[13230,0],[15435,.08],[17640,.09],[19845,.10],[22050,.11],...[.12,.14,.16,.18,.20,.22,.24,.26,.28,.30,.32,.34,.36,.38].map((r,i)=>[24345+i*2295,r]),[117450,.39],[176160,.40],[234870,.41],[Infinity,.42]];
  const cii=g<936?0:g<=11265?300+(g-936)*.029:g<=40000?600:positive(600-(g-40000)*.015),co2=g<936?0:positive(216-positive(g-40000)*.0054);
  return result(positive(progressiveTax(b,bands)*(b>150000?1.09:1.07)-cii-co2),deductible+dependency,'Profession libérale · Люксембург 2026','Клас 1; пенсія 17%, медицина 6,1%, accident 0,65% (bonus-malus 1), dépendance 1,4%. Бази Jan–May / Jun–Dec зважені за місяцями. CII/CO2 та employment-fund surcharge враховані. Вільна професія без муніципального commercial tax; бізнес-класифікація окремо.');
 }
 if(code==='DK'){
  const local=g*fx.DKK,am=local*.08,b=local-am,work=Math.min(local*.1275,63300),job=Math.min(positive(local-235200)*.045,3100);
  const tax=positive(b-54100)*.1201+positive(b-54100-work-job)*.2339+positive(b-641200)*.075+positive(b-777900)*.075+positive(b-2592700)*.05;
  return result(tax,am,'Enkeltmandsvirksomhed · Копенгаген 2026','AM 8%, municipal 23,39%, bundskat 12,01%, mellemskat/topskat/toptopskat; personfradrag 54 100 DKK, employment/job deductions. Без церковного податку й добровільного ATP; без накопичення прибутку у VSO.',0,undefined,'DKK');
 }
 if(code==='EE'){
  const social=taxClamp(g*.33/1.33,292.38*12,36867.6),base=positive(g-social);
  const assess=p=>result(positive(base-p-8400)*.22,social+p,`FIE · Естонія 2026${p?' · II pillar 2%':''}`,'Social tax 33% з бази після цього внеску, річні min/max з підвищенням min wage у квітні. PIT 22%, загальний мінімум €8 400. Рахунок підприємця 20% не використано: інший ліміт/режим.');
  return alternatives([assess(0),assess(base*.02)],'Без II пенсійного рівня / базове членство 2%; добровільні підвищені ставки 4/6% не моделюються.');
 }
 if(code==='FI'){
  const yelBase=taxClamp(g,9423.09,214000),yel=yelBase*.244,daily=yelBase*(yelBase>=17255?.0111:.0023),earned=positive((g-yel)*.95),net=positive(earned-daily),basic=Math.min(net,positive(4265-positive(net-4265)*.18)),b=net-basic;
  const credit=positive(Math.min(3430,earned*.18)-Math.min(positive(earned-35000),15550)*.02),healthNet=positive(yelBase-daily),healthBasic=Math.min(healthNet,positive(4265-positive(healthNet-4265)*.18)),care=positive(healthNet-healthBasic)*.011;
  const pit=positive(progressiveTax(b,[[22000,.1264],[32600,.19],[40100,.3025],[52100,.3325],[Infinity,.375]])+b*.053-credit);
  return result(pit,yel+daily+care,'Toiminimi · Гельсінкі 2026','YEL: 24,4% від модельної вартості праці, прийнятої рівною прибутку (це припущення, не автоматична законна база); без стартової знижки. 5% yrittäjävähennys, work credit за чинним §125, municipal 5,3%, health/daily та Yle. Нуль чистих бізнес-активів, весь прибуток — earned income, без church tax.',Math.min(160,positive(Math.max(earned,yelBase)-15150)*.025),'Yle');
 }
 if(code==='SE'){
  const local=g*fx.SEK,social=netContribution(local,b=>b*.2897-(b>40000?Math.min(15000,b*.075):0)),earned=Math.floor(positive(local-social)/100)*100,pbb=59200;
  const gaRaw=earned<=.99*pbb?.423*pbb:earned<=2.72*pbb?.423*pbb+(earned-.99*pbb)*.2:earned<=3.11*pbb?.77*pbb:earned<=7.88*pbb?.77*pbb-(earned-3.11*pbb)*.1:.293*pbb;
  const ga=Math.min(earned,Math.ceil(gaRaw/100)*100),b=positive(earned-ga),creditBase=earned<=.91*pbb?earned:earned<=3.24*pbb?.91*pbb+.3874*(earned-.91*pbb):earned<=8.08*pbb?1.813*pbb+.251*(earned-3.24*pbb):3.027*pbb;
  const credit=Math.floor(positive(creditBase-ga)*.3055),otherCredit=Math.floor(Math.min(1500,positive(b-40000)*.0075));
  return result(positive(b*.3055-credit-otherCredit)+positive(b-643000)*.2,social,'Enskild firma · Стокгольм 2026','Egenavgifter 28,97% із пільгою до 15 000 SEK, чиста база після внесків. Grundavdrag, jobbskatteavdrag 2026, municipal 30,55%, state 20% понад 643 000 taxable SEK. Загальний пенсійний внесок повністю перекривається кредитом; не дублюється. Без church tax.',b*.0007+Math.min(1184,b*.01),'Burial / public service', 'SEK');
 }
 if(code==='BG'){
  const profit=g*.75,social=(taxClamp(profit/12,550.66,2111.64)*7+taxClamp(profit/12,620.20,2300)*5)*.278;
  return result(positive(profit-social)*.10,social,'Вільна професія · Болгарія 2026','25% нормативні витрати, PIT 10%; пенсійне 19,8% (включно з II рівнем) +медичне 8%. Зміна min/max страхових баз із серпня врахована. Добровільні sickness/maternity +3,5% не включені; не режим одноосібного торговця ET.');
 }
 if(code==='HU'){
  const local=g*fx.HUF;if(local>38736000)return null;
  const b=positive(local*.55-1936800),social=Math.max(b,373200*12)*.315;
  const hipa=local<=12000000?50000:local<=18000000?120000:local<=25000000?170000:local*.02;
  return result(b*.15,social,'Átalányadó · Будапешт 2026','45% нормативні витрати; неоподатковувана частина 1 936 800 HUF, PIT 15%. TB 18,5% +szocho 13%; модель кваліфікованої основної діяльності з min base 373 200 HUF/місяць і рівномірним доходом. Ліміт режиму 38 736 000 HUF. HIPA 2%: спрощені бази лише до 25 млн; chamber 5 000 HUF.',hipa+5000,'HIPA / chamber', 'HUF');
 }
 if(code==='CZ'){
  const local=g*fx.CZK;if(local>2000000)return null;
  const assess=(expense,label)=>{const band=expense===.6?(local<=1500000?0:1):(local<=1000000?0:local<=1500000?1:2),taxes=[100,4963,9320],dues=[9062,11782,17819];
   return result(taxes[band]*12,dues[band]*12,`Paušální daň · Чехія 2026 · ${label}`,'Повний рік, основна діяльність, не звичайний VAT payer, ≥75% обороту відповідного виду. I/II/III смуги включають PIT, pension і health; додатково не нараховуються. I смуга 9 162 CZK/місяць після ретроактивного перегляду липня 2026. Не стартова знижка.',0,undefined,'CZK');};
  return alternatives([assess(.6,'IT trade 60%'),assess(.4,'profession 40%')],'Смуга залежить від реєстрації IT trade (60% категорія витрат) чи вільної професії (40%). Це класифікація для flat-tax, не фактичні витрати.');
 }
 if(code==='PL'){
  const local=g*fx.PLN;if(g>2000000)return null;
  const insurance=(1103.27+452.16+94.39)*12,labour=138.47*12,health=(local-insurance<=60000?498.35:local-insurance<=300000?830.58:1495.04)*12,base=positive(local-insurance-health*.5);
  const assess=rate=>result(base*rate,insurance+health,'Ryczałt · Польща 2026 · '+Math.round(rate*100)+'%','Повний ZUS без пільг, мінімальна стандартна база, без добровільного chorobowe. Health за річною смугою обороту; внески ZUS і 50% health віднімаються від PIT-бази, Fundusz Pracy не віднімається. Без IP Box.',labour,'Fundusz Pracy','PLN');
  return alternatives([assess(.12),assess(.15)],'12% для кваліфікованих ІТ-послуг / 15% для відповідних консультаційних послуг; потрібен PKWiU фактичного контракту.');
 }
 if(code==='SK'){
  const assess=forfait=>{const profit=positive(g-(forfait?Math.min(g*.6,20000):0)),base=profit/1.486,social=taxClamp(base,914.4*12,16764*12)*.3315+Math.max(base,762*12)*.16,before=positive(profit-social),allowance=before<=26083.13?5966.73:positive(14661.11-before/3),b=positive(before-allowance);
   return result(g<=100000?b*.15:progressiveTax(b,[[43983.32,.19],[60349.21,.25],[75010.32,.3],[Infinity,.35]]),social,`Živnosť · Словаччина 2026${forfait?' · паушальні витрати':' · фактичні витрати'}`,'Основна діяльність без стартового відтермінування; social 33,15% з бази profit/1,486, health 16% без верхньої межі, мінімальні бази враховані. Особисте вирахування зі спаданням. Повний рік із незмінним доходом замість тимчасових авансових платежів.');};
  return alternatives([assess(true),assess(false)],'60% нормативних витрат (max €20 000) доступні лише якщо немає VAT-реєстрації протягом усього року; інакше фактичні витрати €0.');
 }
 if(code==='LV'){
  if(g>105300)return null;
  const monthly=g/12,social=(monthly>=780?780*.3107+positive(monthly-780)*.1:monthly*.1)*12;
  return result(positive(g-social-6600)*.255,social,'Saimnieciskā darbība · Латвія 2026','VSAOI з мінімальної обраної бази €780/місяць: 31,07% +10% пенсійних із решти прибутку. PIT 25,5%, особистий мінімум €6 600. Рівномірний місячний прибуток; без мікроподаткового рахунку й підвищення пенсійної бази. Модель обмежена доходом до €105 300.');
 }
 if(code==='LT'){
  const profit=g*.7,base=Math.min(profit*.9,99422.45),social=base*.1252+Math.max(base*.0698,80.48*12),credit=profit<=20000?profit*.15:profit<=42500?profit*positive(.15-(profit-20000)/150000):0;
  const pit=profit<=42500?profit*.2-credit:progressiveTax(profit,[[83237.4,.2],[138729,.25],[Infinity,.32]]);
  return result(pit,social,'Individuali veikla · Литва 2026','30% нормативних витрат; VSD/PSD не віднімаються повторно від PIT при цьому методі. Social: 12,52% +6,98% від 90% прибутку, min health і 43 VDU cap; без добровільних +3% пенсії. PIT 5–20% до €42 500 прибутку, далі загальні 20/25/32%.');
 }
 if(code==='RO'){
  const local=g*fx.RON,cas=local<48600?0:local<97200?12150:24300,cass=taxClamp(local,24300,291600)*.10;
  return result(positive(local-cas-cass)*.1,cas+cass,'PFA · Румунія 2026','Sistem real, PIT 10% після CAS/CASS. CAS 25% мінімальної бази 12/24 зарплати; CASS 10% із min 6 / max 72 зарплат. Для річних порогів використано зарплату на 1 січня — 4 050 RON. Річний дохід, не нормативний режим IT.',0,undefined,'RON');
 }
 if(code==='GR'){
  const social=260.77*12,b=positive(g-social);
  return result(progressiveTax(b,[[10000,.09],[20000,.2],[30000,.26],[40000,.34],[60000,.39],[Infinity,.44]]),social,'Ατομική επιχείρηση · Греція 2026','Перша стандартна e-EFKA категорія €250,77 +€10 unemployment щомісяця; без стартових знижок. Шкала 2026 для 40-річної особи без дитячих пільг. Аванс наступного PIT — касовий зсув, не додатковий річний податок. Не зареєстрований інженер із додатковою професійною касою.');
 }
 if(code==='CY'){
  const insurance=Math.min(g,1325*52)*.166,health=Math.min(g,180000)*.04,levy=Math.min(g,1325*52)*.005*39/52,b=positive(g-Math.min(insurance+health,g*.2)-levy);
  return result(progressiveTax(b,[[22000,0],[32000,.2],[42000,.25],[72000,.3],[Infinity,.35]]),insurance+health,'Self-employed · Кіпр 2026','Модель внесків за фактичним доходом: потрібне погодження Social Insurance замість професійної нормативної бази. SIF 16,6% до €1 325/тиждень, GeSY 4% до €180 000; PIT-вирахування внесків обмежено 1/5. HRDA 0,5% із 6 квітня (39/52 тижнів). Без non-dom пільги на активний дохід.',levy,'HRDA');
 }
 if(code==='MT'){
  const social=taxClamp(g*.15,36.18*52,83.89*52);
  return result(progressiveTax(g,[[12000,0],[16000,.15],[60000,.25],[Infinity,.35]]),social,'Self-occupied · Мальта 2026','Single rates; Class 2 для народженого після 1961 року: 15%, min €36,18 / max €83,89 на тиждень. 52 тижні, незмінний прибуток попереднього року; особисті SSC не зменшують PIT. Без спеціального nomad-режиму.');
 }
 if(code==='FR'){
  if(g>83600)return null;
  const grossTax=progressiveTax(g*.66,[[11600,0],[29579,.11],[84577,.3],[181917,.41],[Infinity,.45]]),pit=positive(grossTax-positive(897-grossTax*.4525)),social=g*.256,cfp=g*.002;
  const baseMax=g<=10000?597:g<=32600?1194:2509;
  const assess=base=>result(pit,social,'Micro-BNC · Франція 2026','Ліміт €83 600; 25,6% micro-social +0,2% CFP; PIT із 66% обороту. Без ACRE і без непідтвердженого versement libératoire. Для PIT — остання ухвалена шкала декларації 2026 (доходи 2025); шкалу для доходів 2026 ще не ухвалено. CFE: робота вдома без окремого офісу, національні межі minimum base 2026 × останні опубліковані ставки Парижа (2023), включно з annexes і management 3%.',cfp+(g<=5000?0:base*(.1652+.0028+.00893+.00231+.000109)*1.03),'CFP / модель CFE');
  return alternatives([assess(250),assess(baseMax)],'Діапазон CFE за законними межами мінімальної бази: адреса й актуальне місцеве повідомлення ще не визначені. Це сценарна межа, не підтверджений рахунок Парижа.');
 }
 if(code==='IT'){
  if(g>85000)return null;
  const assess=coefficient=>{const profit=g*coefficient,social=Math.min(profit,122295)*.2607;return result(positive(profit-social)*.15,social,`Forfettario · Італія 2026 · coeff. ${coefficient*100}%`,'Стандартні 15% замість тимчасових 5%; INPS Gestione Separata 26,07% і їх вирахування з податкової бази. Ліміт обороту €85 000 та інші умови доступу; немає іншого страхування/найму. Не artisan/commercial INPS з фіксованими внесками.');};
  return alternatives([assess(.67),assess(.78)],'67% коефіцієнт для IT ATECO / 78% для відповідної професійної консультаційної класифікації; фінальний код діяльності ще не встановлено.');
 }
 if(code==='PT'){
  if(g>200000)return null;
  const ias=537.13,social=Math.max(240,Math.min(g*.7,144*ias)*.214),b=positive(g*.75-positive(social-g*.1)+positive(g*.15-Math.max(8.54*ias,social)));
  return result(progressiveTax(b,[[8342,.125],[12587,.157],[17838,.212],[23089,.241],[29397,.311],[43090,.349],[46566,.431],[86634,.446],[Infinity,.48]])+positive(Math.min(b,250000)-80000)*.025+positive(b-250000)*.05,social,'Categoria B simplificado · Португалія 2026','Професійні послуги: коефіцієнт 0,75, внески 21,4% від 70% доходу, cap 12 IAS/місяць. Надлишок внесків понад 10% доходу віднімається, дефіцит підтвердження 15% витрат додається. Чинна шкала CIRS art.68; анонсоване вересневе зниження не застосовано без опублікованої норми. Без NHR/IFICI, startup-пільг і сімейних/споживчих кредитів.');
 }
 if(code==='ES'){
  if(g>600000)return null;
  const ceilings=[670,900,1166.7,1300,1500,1700,1850,2030,2330,2760,3190,3620,4050,6000,Infinity],bases=[653.59,718.95,849.67,950.98,960.78,960.78,1143.79,1209.15,1274.51,1356.21,1437.91,1519.61,1601.31,1732.03,1928.1];
  const social=bases[ceilings.findIndex(x=>g*.93/12<=x)]*.315*12,profit=positive(g-social),b=positive(profit-Math.min(2000,profit*.05));
  const national=[[12450,.095],[20200,.12],[35200,.15],[60000,.185],[300000,.225],[Infinity,.245]],regional=[[12500,.095],[22000,.125],[33000,.16],[53000,.19],[90000,.215],[120000,.235],[175000,.245],[Infinity,.255]];
  return result(positive(progressiveTax(b,national)-progressiveTax(Math.min(b,5550),national))+positive(progressiveTax(b,regional)-progressiveTax(Math.min(b,5550),regional)),social,'Autónomo · Барселона 2026','Мінімально обрана RETA-база смуги після 7% generic reduction; 31,5% із MEI 0,9%. IRPF national +Catalonia, personal minimum €5 550, estimación directa simplificada 5% витрат до €2 000. Остання опублікована Catalonia-шкала 2025, без заявлених змін для 2026; без tarifa plana і Beckham.');
 }
 if(code==='US'){
  const local=g*fx.USD,seBase=local*.9235,social=Math.min(seBase,184500)*.124+seBase*.029,agi=local-social/2;
  // Higher NY AGI requires recapture worksheets; do not extrapolate this verified scenario.
  if(agi>107650||local>90000)return null; // Positive UBT also needs federal deduction/QBI interactions.
  const beforeQbi=positive(agi-16100),b=beforeQbi*.8,nyBase=positive(agi-8000),state=progressiveTax(nyBase,[[8500,.039],[11700,.044],[13900,.0515],[80650,.054],[215400,.059],[Infinity,.0685]]),city=progressiveTax(nyBase,[[12000,.03078],[25000,.03762],[50000,.03819],[Infinity,.03876]]);
  const ubtBefore=positive(local-5000)*.04,ubt=ubtBefore<=3400?0:ubtBefore<5400?ubtBefore*(ubtBefore-3400)/2000:ubtBefore;
  // NYC resident UBT credit: 100% at <=42k AGI, decreasing to 23% at 142k.
  const ubtCredit=ubt*(agi<=42000?1:Math.max(.23,1-(agi-42000)*.0000077));
  const fed=progressiveTax(b,[[12400,.1],[50400,.12],[105700,.22],[201775,.24],[256225,.32],[640600,.35],[Infinity,.37]]);
  return result(fed+state+positive(city-ubtCredit),social,'Sole proprietor · Нью-Йорк 2026','Single resident, federal standard deduction $16 100, ½ SE deduction, QBI 20% у дозволеному діапазоні; NY standard $8 000, state +NYC +UBT credits. MCTMT із 2026 лише понад $150 000 — тут не виникає. Медичний поліс не включено: у Нью-Йорку немає обов’язкового individual-mandate платежу; Medicare tax не дає медстрахування у 40 років. Модель до $90 000 доходу, де UBT повністю перекрито кредитом; без утриманців/інших доходів.',ubt,'NYC UBT','USD');
 }
 if(code==='SI'){
  if(g>120000)return null;
  const profit=positive(g-Math.min(g,60000)*.8),pit=progressiveTax(profit,[[72000,.2],[Infinity,.35]]);
  // Normirani deemed expenses already include contributions: add them back before the 25% reduction.
  let social=0;for(let i=0;i<60;i++){const monthlyBase=(profit+social)*.75/12;social=(taxClamp(monthlyBase,1436.95,8382.21)+11*taxClamp(monthlyBase,1521.62,8876.11))*.402+37.17*2+39.36*10;}
  return result(pit,social,'Normirani s.p. · Словенія 2026','Повна самозайнятість із виконанням 75% річного страхового часу; 80% нормативних витрат лише до €60 000 обороту, вище — 0%. PIT 20% бази до €72 000 /35% вище. Страхова база 75% (прибуток +внески), min/max за місяцями; 38,2% +2% long-term care та OZP. Без стартового зниження pension. Попередній рік моделюється з тим самим доходом; новий мінімум із лютого, OZP із березня.');
 }
 return null;
}
