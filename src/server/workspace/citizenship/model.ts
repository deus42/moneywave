/** Public, manually reviewed research. Never accepts workspace/ledger input. */
export type RuleStatus = 'current' | 'future' | 'proposal' | 'uncertain';
export type RouteKind = 'employment' | 'self' | 'business' | 'talent' | 'study' | 'nomad';
export type Region = 'west' | 'north' | 'south' | 'central' | 'baltic' | 'america' | 'oceania';
export type DualPolicy = 'allowed' | 'exception' | 'renounce';
export interface ResearchSource { id: string; title: string; publisher: string; url: string; checkedAt: string; kind: 'official' | 'statistics' | 'market'; }
export interface ResearchFact { text: string; sources: string[]; status: RuleStatus; assessment?: boolean; }
export interface MigrationRoute {
 kind: RouteKind; name: string; sponsor: boolean; independentEntry: boolean; entry: ResearchFact;
 work: ResearchFact; renewal: ResearchFact; settlement: ResearchFact;
}
/** Matrix short values (CIT-14). `value:null` is an explicit gap and renders «?». */
export type SummaryKey = 'language' | 'processing' | 'permanent' | 'incomeTax' | 'selfEmployment' | 'funds' | 'crypto' | 'english';
export interface SummaryValue { value: string | null; note?: string; conditional?: boolean; yearly?: string; status: RuleStatus; sources: string[]; detail?: string; taxBasis?: string; contributions?: string; }
/** `rent`: dated market observation for a one-bedroom city-centre flat, never the owner's budget. */
export interface CityResearch { name: string; rent: { value: string; observedAt: string } | null; housing: ResearchFact; character: ResearchFact; localTax?: ResearchFact; }
export type FamilyKey = 'age' | 'pension' | 'health' | 'education' | 'protection';
export interface FamilyBenefit extends ResearchFact { value: string; }
/** One city anchors both environmental and urban-life assessments. Missing air is not zero. */
export interface PlaceResearch { city:string; sea:ResearchFact; urban:ResearchFact; air:ResearchFact; climate:ResearchFact; culture:ResearchFact; }
export interface CountryResearch {
 code: string; name: string; englishName: string; region: Region; eu: boolean;
 fit: string; tradeoff: string; entryGate: string;
 routes: MigrationRoute[];
 permanent: ResearchFact; residenceClock: ResearchFact; absences: ResearchFact;
 naturalisation: { years: number | null; clockNote?:string; clock: ResearchFact; conditions: ResearchFact; language: ResearchFact; permanentRequired: ResearchFact; processing: ResearchFact; fees: ResearchFact; accelerated: ResearchFact; };
 dual: { policy: DualPolicy; host: ResearchFact; ukraine: ResearchFact; };
 tax: { employment: ResearchFact; self: ResearchFact; residence: ResearchFact; foreignClients: ResearchFact; contributions: ResearchFact; administration: ResearchFact; incentives: ResearchFact; funds: ResearchFact; crypto: ResearchFact; staking: ResearchFact; wealthExit: ResearchFact; };
 summary: Record<SummaryKey, SummaryValue>;
 family: Record<FamilyKey, FamilyBenefit>;
 life: { cities: CityResearch[]; health: ResearchFact; education: ResearchFact; english: ResearchFact; safety: ResearchFact; mobility: ResearchFact; career: ResearchFact; economy: ResearchFact; place:PlaceResearch; integration:ResearchFact; };
}
/** Ukraine as an unrated baseline row (CIT-19); not a destination record. `null` values render «?». */
export interface ReferenceCountry { code: string; name: string; summary: Record<'incomeTax' | 'selfEmployment' | 'funds' | 'crypto' | 'english', SummaryValue>; rent: { city: string; value: string; observedAt: string; sources: string[] } | null; }
export interface CitizenshipCatalog {
 version: string; checkedAt: string; countries: CountryResearch[]; sources: ResearchSource[];
 conclusions: { title: string; text: string; countries: string[] }[];
 shared: { title: string; fact: ResearchFact; countries?: string[] }[];
 reference: ReferenceCountry;
}
