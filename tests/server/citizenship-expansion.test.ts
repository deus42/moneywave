import {describe,expect,it} from 'vitest';
import {citizenshipCatalog as catalog} from '@/server/workspace/citizenship/catalog';
import {ADVICE_COUNTRIES,validAdvice,type CitizenshipAdvice} from '../../scripts/citizenship-advice';

const added=['CH','NO','CA','AU','NZ'];
const get=(code:string)=>catalog.countries.find(c=>c.code===code)!;
const legacyCodes=catalog.countries.map(c=>c.code).filter(c=>!added.includes(c));
const legacy=():CitizenshipAdvice=>({version:2,updatedAt:'2090-01-01',profile:[],criteria:[{id:'synthetic',title:'Synthetic',short:'Synthetic',basis:'Synthetic',weight:1,uses:[]}],scores:Object.fromEntries(legacyCodes.map(c=>[c,{synthetic:{score:5,why:'Synthetic'}}])),notes:{},entry:Object.fromEntries(legacyCodes.map(c=>[c,{status:'unconfirmed',why:'Synthetic'}]))});

describe('CIT-50 national profiles and legacy advice',()=>{
 it('covers five non-EU national systems without the original EU/UK/US fallbacks',()=>{
  expect(catalog.countries).toHaveLength(34);expect(ADVICE_COUNTRIES.size).toBe(34);
  for(const code of added){
   const c=get(code);expect(c.eu).toBe(false);expect(c.naturalisation.clockNote).toBeTruthy();
   expect(c.life.cities[0].rent).toBeNull();expect(c.life.place.air.status).toBe('uncertain');
   expect(c.dual.ukraine.status).toBe('uncertain');expect(c.dual.ukraine.text).not.toContain('Є у переліку');
   expect(c.residenceClock.text).not.toContain('Національні правила Данії');
   expect(c.life.safety.text).not.toMatch(/FBI|Вбивства\/100тис.*undefined/u);
   expect(c.life.economy.text).not.toContain('PPS 2025');
   expect(c.life.cities[0].name).toBe(c.life.place.city);
  }
  expect(get('AU').region).toBe('oceania');expect(get('NZ').region).toBe('oceania');
 });
 it('keeps citizenship credit, prior status and national PR requirements distinct',()=>{
  expect(get('CH').naturalisation.clock.text).toMatch(/10.*3.*5.*C/u);
  expect(get('CH').naturalisation.language.text).toMatch(/B1.*A2/u);
  expect(get('NO').naturalisation.clock.text).toMatch(/8.*11.*6.*10/u);
  expect(get('NO').naturalisation.permanentRequired.text).toContain('або виконувати');
  expect(get('CA').naturalisation.clock.text).toMatch(/1095.*730/u);
  expect(get('CA').residenceClock.text).toMatch(/0.5.*365/u);
  expect(get('AU').absences.text).toMatch(/12.*4.*90/u);
  expect(get('NZ').naturalisation.clock.text).toMatch(/240.*1350/u);
  expect(get('NZ').naturalisation.permanentRequired.text).toContain('не є єдиним');
 });
 it('retains a complete legacy profile and rejects incomplete/unknown additional rows',()=>{
  const input=legacy();expect(validAdvice(input)).toBe(true);
  for(const code of added){input.scores[code]={synthetic:{score:7,why:'Synthetic added'}};expect(validAdvice(input)).toBe(true);}
  const incomplete=structuredClone(input);incomplete.scores.CH={};expect(validAdvice(incomplete)).toBe(false);
  const unknown=structuredClone(input);unknown.scores.ZZ={synthetic:{score:7,why:'Synthetic'}};expect(validAdvice(unknown)).toBe(false);
  const removed=structuredClone(input);delete removed.scores.IE;expect(validAdvice(removed)).toBe(false);
  const extra=structuredClone(input);extra.entry!.CH={status:'offer',why:'Synthetic'};expect(validAdvice(extra)).toBe(true);
 });
 it('dates new evidence without falsely refreshing the rest of the catalog',()=>{
  const newIds=new Set(added.flatMap(code=>Object.values(get(code).summary).flatMap(x=>x.sources)));
  for(const id of newIds)expect(catalog.sources.find(s=>s.id===id)?.checkedAt).toBe('2026-11-14');
  expect(catalog.sources.find(s=>s.title.startsWith('OECD —'))?.checkedAt).toBe('2026-10-11');
 });
});
