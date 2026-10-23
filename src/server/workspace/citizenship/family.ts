import type {CountryResearch,FamilyBenefit,FamilyKey,ResearchSource,RuleStatus} from './model.js';
import seeds from './family.json';

type Source={title:string;url:string};
interface FamilySeed {
 age:string;ageDetail:string;ageStatus:string;pension:string;pensionDetail:string;pensionSources:Source[];
 health:string;healthSources:Source[];education:string;protection:string;protectionDetail:string;protectionSources:Source[];
}
type Register=(title:string,url:string,kind?:ResearchSource['kind'],checkedAt?:string)=>string;
const checkedAt='2026-10-19';
const education:Record<string,{text:string;source:Source}>={
 IE:{text:'Free Fees для вишу має окремі вимоги громадянства/статусу та проживання (зазвичай 3 з попередніх 5 років); student contribution та інші витрати не дорівнюють нулю.',source:{title:'HEA — Free Fees eligibility',url:'https://hea.ie/funding-governance-performance/funding/student-finance/course-fees/'}},
 NL:{text:'За primary school немає tuition fee; можливі добровільні внески та витрати на догляд. Це не обіцянка безплатного університету чи international school.',source:{title:'Government.nl — primary school costs',url:'https://www.government.nl/themes/education/primary-education/costs-of-primary-school'}},
 GB:{text:'State-funded school в Англії обирають через local council за admission criteria; місце в бажаній школі не гарантоване. Шкільне фінансування не визначає university home-fee status.',source:{title:'GOV.UK — school admissions in England',url:'https://www.gov.uk/schools-admissions'}},
 HR:{text:'Опатія має міські дошкільні та шкільні заклади. Місце, вартість догляду й місцеві субсидії треба перевіряти за віком дитини та реєстрацією; вони не випливають із високого PIT.',source:{title:'Grad Opatija — odgoj i obrazovanje',url:'https://opatija.hr/odgoj-i-obrazovanje/'}},
};
const health:Record<string,Source>={
 AT:{title:'Gesundheitsportal — health system and compulsory insurance',url:'https://www.gesundheit.gv.at/gesundheitsleistungen/gesundheitswesen/gesundheitssystem.html'},
 GB:{title:'GOV.UK — immigration health surcharge and NHS',url:'https://www.gov.uk/healthcare-immigration-application'},
 US:{title:'HealthCare.gov — coverage for lawfully present immigrants',url:'https://www.healthcare.gov/immigrants/lawfully-present-immigrants/'},
};

/** Public benefit conditions; no private profile, pension balance or promised retirement income. */
export function familyBenefits(c:Pick<CountryResearch,'code'|'life'>,source:Register):Record<FamilyKey,FamilyBenefit>{
 const s=(seeds as Record<string,FamilySeed>)[c.code]!;
 const refs=(items:Source[])=>items.map(x=>source(x.title,x.url,'official',checkedAt));
 const pensionRefs=refs(s.pensionSources),edu=education[c.code];
 return {
  age:{value:s.age,text:s.ageDetail,status:s.ageStatus as RuleStatus,sources:pensionRefs},
  pension:{value:s.pension,text:s.pensionDetail,status:'current',sources:pensionRefs},
  health:{value:s.health,text:c.life.health.text,sources:[...c.life.health.sources,...refs([...s.healthSources,...(health[c.code]?[health[c.code]]:[])])],status:'current',assessment:true},
  education:{value:s.education,text:[c.life.education.text,edu?.text,'Державна школа, дитсадок, англомовна приватна школа й виш — різні витрати. Особисте право на фінансування та місце ще не підтверджене.'].filter(Boolean).join(' '),sources:[...c.life.education.sources,...(edu?refs([edu.source]):[])],status:'current',assessment:true},
  protection:{value:s.protection,text:s.protectionDetail+' Особисте покриття тривалої хвороби/інвалідності, розмір і тривалість виплат ще не встановлені: потрібні медичні та страхові умови конкретної схеми.',status:'current',sources:refs(s.protectionSources)},
 };
}
