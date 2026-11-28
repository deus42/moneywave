export const integrationIds = ['monobank','privat-fop','privat-personal','wise','revolut','erste','zen','ibkr'] as const;
export type IntegrationId = typeof integrationIds[number];
export const isIntegrationId = (value: unknown): value is IntegrationId => typeof value === 'string' && integrationIds.includes(value as IntegrationId);
export type IntegrationState = 'disconnected'|'ready'|'waiting'|'running'|'complete'|'failed'|'cancelled'|'unavailable';
export interface IntegrationStatus {id:IntegrationId;mode:'api'|'browser'|'file';state:IntegrationState;verified:boolean;code?:string;detail?:string;balanceObserved?:boolean;lastSuccessfulAt?:string;files:number;report:'unchanged'|'refresh_required';progress?:{phase:'opening'|'authenticating'|'exporting'|'acquiring'|'queued'|'checking'|'backup'|'importing'|'verifying';completed:number;total:number|null}}
export interface IntegrationSource {read():Promise<IntegrationStatus[]>;connect(id:IntegrationId):Promise<void>;start(id:IntegrationId):Promise<void>;cancel(id:IntegrationId):Promise<void>}
export const providers:Record<IntegrationId,{name:string;provider:string;mode:IntegrationStatus['mode'];url:string;domains:string[]}>={
 monobank:{name:'monobank',provider:'monobank',mode:'api',url:'https://api.monobank.ua/',domains:['monobank.ua']},
 'privat-fop':{name:'Приват ФОП',provider:'privatbank',mode:'api',url:'https://otp24.privatbank.ua/',domains:['privatbank.ua']},
 'privat-personal':{name:'ПриватБанк',provider:'privatbank',mode:'browser',url:'https://www.privat24.ua/',domains:['privat24.ua','privatbank.ua']},
 wise:{name:'Wise',provider:'wise',mode:'browser',url:'https://wise.com/login/',domains:['wise.com','wiseusercontent.com']},
 revolut:{name:'Revolut',provider:'revolut',mode:'browser',url:'https://app.revolut.com/',domains:['revolut.com']},
 erste:{name:'Erste / George',provider:'erste',mode:'browser',url:'https://george.erstebank.hr/',domains:['erstebank.hr']},
 zen:{name:'ZEN',provider:'zen',mode:'browser',url:'https://my.zen.com/',domains:['zen.com']},
 ibkr:{name:'IBKR',provider:'ibkr',mode:'api',url:'https://www.interactivebrokers.com/sso/Login',domains:['interactivebrokers.com']},
};
