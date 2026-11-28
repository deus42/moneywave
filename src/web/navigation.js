// Waves live on the overview (owner, 2026-09-27); a legacy /waves link opens it.
const pagePaths={overview:'/overview',investments:'/investments',budget:'/budget',events:'/events',purchases:'/purchases',transactions:'/transactions',cash:'/cash',accounts:'/accounts',citizenship:'/citizenship'};
const citizenshipCodes=new Set('AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE GB US CH NO CA AU NZ'.split(' '));
const citizenshipSorts=['name','years','dual','lang','free','pit','taxRoi','en','total','power'];
/** CIT-16–19 state. `view=country` is a country page; legacy CIT-07 `tab` links open it too. */
export function normalizeCitizenshipState(value={}) {
 const input=value&&typeof value==='object'?value:{};
 const one=(key,values,fallback)=>values.includes(input[key])?input[key]:fallback;
 const codes=list=>Array.isArray(list)?[...new Set(list.filter(code=>citizenshipCodes.has(code)))].slice(0,4):[];
 const flag=key=>input[key]===true||input[key]==='1'||key==='dual'&&input.dual==='allowed';
 const compare=codes(input.compare),country=citizenshipCodes.has(input.country)?input.country:'';
 // A legacy model «Вимоги» link opens the overview filter panel: requirements are filters now (owner, 2026-10-22).
 const legacy=input.view==='model'&&input.modelPart==='requirements',requested=legacy?'overview':one('view',['overview','compare','country','model'],'overview'),view=requested==='country'&&!country?'overview':requested;
 const sort=input.sort==='en'?'r-english':typeof input.sort==='string'&&(citizenshipSorts.includes(input.sort)||/^r-[a-z][a-z0-9-]{0,23}$/u.test(input.sort))?input.sort:'';
 const open=Array.isArray(input.open)?[...new Set(input.open.filter(id=>typeof id==='string'&&/^[a-zA-Z.-]{1,40}$/u.test(id)))].slice(0,40):[];
 const bounded=(key,max,fallback=0)=>input[key]!==null&&input[key]!==''&&Number.isInteger(Number(input[key]))&&Number(input[key])>=0&&Number(input[key])<=max?Number(input[key]):fallback;
 // Volatile memory only: these fields are deliberately absent from navigationUrl.
 const scenarios={};
 if(input.scenarios&&typeof input.scenarios==='object')for(const code of citizenshipCodes){
  const scenario=input.scenarios[code];if(!scenario||typeof scenario!=='object')continue;
  scenarios[code]={mode:scenario.mode==='gross'?'gross':'net',rentCopied:scenario.rentCopied===true};
  for(const key of ['net','gross','business','tax','social','rent','utilities','basket','fx'])scenarios[code][key]=typeof scenario[key]==='string'?scenario[key].slice(0,32):'';
 }
 return {view,country:view==='country'?country:'',compare:compare.length>=2?compare:['IE','NL','GB','HR'],region:one('region',['west','north','south','central','baltic','america'],''),cand:flag('cand'),dual:flag('dual'),free:flag('free'),sort,dir:input.sort&&!sort?1:input.dir===-1||input.dir==='-1'?-1:1,diff:flag('diff'),picked:codes(input.picked),open,more:input.more===true,search:typeof input.search==='string'?input.search.slice(0,100):'',filters:legacy||input.filters===true,modelPart:one('modelPart',['budget','scales','stability'],''),ranking:one('ranking',['quality','budget'],'quality'),budgetWeight:bounded('budgetWeight',30,15),maxYears:bounded('maxYears',20),minCity:bounded('minCity',10),minSafety:bounded('minSafety',10),minHealth:bounded('minHealth',10),minEducation:bounded('minEducation',10),route:one('route',['employment','self','business','talent','study','nomad'],''),noSponsor:flag('noSponsor'),hostDual:flag('hostDual'),gateStatus:one('gateStatus',['all','pass','unknown','fail'],'all'),scenarioCountry:citizenshipCodes.has(input.scenarioCountry)?input.scenarioCountry:'IE',scenarios};
}
// Поїздки and Покупки are tabs of Бюджет (owner, 2026-09-29, UIV-01); each tab keeps its own path.
const budgetTabPages=['budget','events','purchases'];
const transactionTypes=new Set(['all','expenses','spending','cash','refunds','cash_fx','excluded','review']);
/** A header chapter's aria-current for the open page: Бюджет stays current on its other tabs. */
export function chapterCurrent(chapter,page) {
 return chapter===page?'page':chapter==='budget'&&budgetTabPages.includes(page)?'true':null;
}
/** Restorable route, record and category/type selections; other filters stay in memory (MW-016). */
export function navigationUrl(state) {
 const path=Object.hasOwn(pagePaths,state.page)?pagePaths[state.page]:pagePaths.overview;
 if(state.page==='citizenship'){
  const c=normalizeCitizenshipState(state.citizenship),params=new URLSearchParams();
  params.set('view',c.view);
  if(c.country)params.set('country',c.country);
  params.set('compare',c.compare.join(','));
  if(c.region)params.set('region',c.region);
  for(const key of ['cand','dual','free','diff','noSponsor','hostDual'])if(c[key])params.set(key,'1');
  for(const key of ['maxYears','minCity','minSafety','minHealth','minEducation','route'])if(c[key])params.set(key,String(c[key]));
  if(c.gateStatus!=='all')params.set('gateStatus',c.gateStatus);
  if(c.view==='model'&&c.modelPart)params.set('modelPart',c.modelPart);
  if(c.ranking!=='quality')params.set('ranking',c.ranking);
  if(c.budgetWeight!==15)params.set('budgetWeight',String(c.budgetWeight));
  if(c.view==='model')params.set('scenarioCountry',c.scenarioCountry);
  if(c.sort)params.set('sort',c.sort);
  if(c.dir===-1)params.set('dir','-1');
  return path+'?'+params;
 }
 const params=new URLSearchParams({period:state.period});
 if(state.page==='transactions'&&typeof state.category==='string'&&state.category.length>0&&state.category.length<=240){
  params.set('category',state.category);
  if(transactionTypes.has(state.transactionStatus)&&state.transactionStatus!=='all')params.set('type',state.transactionStatus);
 }
 if(['row','operationSplit'].includes(state.panel?.type)&&state.panel.id)params.set('transaction',state.panel.id);
 return path+'?'+params;
}
export function readNavigationUrl(address,{defaults,pages,validPeriod,validCategory=()=>true}) {
 const [path,search='']=address.split('?'),pathPage=Object.keys(pagePaths).find(page=>pagePaths[page]===path.replace(/\/$/u,''));
 const params=new URLSearchParams(search),requested=params.get('period'),id=params.get('transaction');
 const page=pathPage&&Object.hasOwn(pages,pathPage)?pathPage:Object.hasOwn(pages,params.get('page'))?params.get('page'):id?'transactions':'overview';
 if(page==='citizenship')return {...defaults,page,period:defaults.period||'last12',panel:null,citizenship:normalizeCitizenshipState({...Object.fromEntries(['view','country','region','cand','dual','free','sort','dir','diff','modelPart','ranking','budgetWeight','maxYears','minCity','minSafety','minHealth','minEducation','route','noSponsor','hostDual','gateStatus','scenarioCountry'].map(k=>[k,params.get(k)])),compare:params.get('compare')?.split(',')})};
 const selected=params.get('category'),type=params.get('type');
 const category=page==='transactions'&&selected&&selected.length<=240&&validCategory(selected)?selected:'';
 return {...defaults,page,category,transactionStatus:category&&transactionTypes.has(type)?type:'all',period:validPeriod(requested)?requested:page==='overview'?'last12':'all',panel:id?{type:'row',id}:null};
}
/** Leave browser link gestures alone, including keyboard-modified and auxiliary clicks. */
export function shouldNavigateInPlace(event) {
 return !event.defaultPrevented&&event.button===0&&!event.metaKey&&!event.ctrlKey&&!event.shiftKey&&!event.altKey;
}
/** Only opaque stamps enter browser history state. Private snapshots stay in memory. */
export function createNavigation({history,listen,capture,restore,fallback,url,dirty,confirm,changed}) {
 const snapshots=new Map(),positions=new Map();
 let current=null,applying=0,revision=0,reverting=null,forceNext=false;
 const valid=s=>s&&s.kind==='moneywave-navigation-v1'&&typeof s.scope==='string'&&typeof s.id==='string'&&Number.isSafeInteger(s.index)&&s.index>=0;
 const cache=()=>{if(current&&!applying)snapshots.set(current.id,structuredClone(capture()));};
 const remember=()=>{if(!current||applying||reverting)return;cache();history.replaceState(current,'',url(capture()));};
 const apply=(stamp,snapshot)=>{
  current=stamp;positions.set(stamp.index,stamp.id);snapshots.set(stamp.id,structuredClone(snapshot));
  const token=++revision;applying=token;changed();
  const finish=()=>{if(applying===token){applying=0;changed();}};
  try {const result=restore(structuredClone(snapshot));if(result?.then)return result.finally(finish);finish();}
  catch(error){finish();throw error;}
 };
 function visit(snapshot,force=false) {
  if(!force&&dirty()){confirm(()=>visit(snapshot,true));return;}
  remember();
  const stamp={kind:'moneywave-navigation-v1',scope:current.scope,id:crypto.randomUUID(),index:current.index+1};
  for(const [index,id] of positions)if(index>=stamp.index){positions.delete(index);snapshots.delete(id);}
  history.pushState(stamp,'',url(snapshot));return apply(stamp,snapshot);
 }
 listen(event=>{
  const target=event.state;
  if(!valid(target)||target.scope!==current?.scope)return;
  if(reverting){
   if(target.id===current.id){const blocked=reverting;reverting=null;confirm(()=>{forceNext=true;history.go(blocked.index-current.index);});}
   return;
  }
  cache();
  if(!forceNext&&dirty()&&target.index!==current.index){reverting=target;history.go(current.index-target.index);return;}
  forceNext=false;
  return apply(target,snapshots.get(target.id)??fallback());
 });
 return {
  start(snapshot){
   current=valid(history.state)?history.state:{kind:'moneywave-navigation-v1',scope:crypto.randomUUID(),id:crypto.randomUUID(),index:0};
   positions.set(current.index,current.id);snapshots.set(current.id,structuredClone(snapshot));history.replaceState(current,'',url(snapshot));changed();
  },
  visit,remember,
  back(force=false){if(current?.index>0){forceNext=force;history.back();}},
  forward(){history.forward();},
  canBack:()=>Boolean(current&&current.index>0),
  canForward:()=>positions.has(current?.index+1),
  previous:()=>snapshots.get(positions.get(current?.index-1)),
 };
}
