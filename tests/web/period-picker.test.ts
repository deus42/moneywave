import {readFileSync} from 'node:fs';
import {describe,expect,it,vi} from 'vitest';
import {webExports} from './support/web-script';

// UIP-10: the period selector is its own module and renders from the state it is given.
type State={period:string;months:string[];range:{from:string;to:string};today:string;validPeriod:(v:string)=>boolean;rangeAnchor?:string|null};
type Picker={
 titlePeriod:(period:string)=>string;periodNeighbours:(state:State)=>[string|null,string|null];
 periodCalendarHtml:(state:State&{year?:string})=>string;renderPeriodToolbar:(state:State)=>string;
 previewRange:(root:object,anchor:string|null,target:object)=>void;openPeriodPopover:(root:object)=>boolean;closePeriodPopover:(root:object)=>boolean;
 shiftMonthKey:(month:string,n:number)=>string;monthCount:(from:string,to:string)=>number;monthRange:(v:string)=>{from:string;to:string}|null;periodIcon:(name:string,cls?:string)=>string;
};
const picker=webExports<Picker>('period-picker.js',['titlePeriod','periodNeighbours','periodCalendarHtml','renderPeriodToolbar','previewRange','openPeriodPopover','closePeriodPopover','shiftMonthKey','monthCount','monthRange','periodIcon']);
const source=readFileSync('src/web/period-picker.js','utf8'),app=readFileSync('src/web/app.js','utf8');
// Synthetic calendar: Mar 2089 – Nov 2090.
const months=[...Array.from({length:10},(_,i)=>`2089-${String(i+3).padStart(2,'0')}`),...Array.from({length:11},(_,i)=>`2090-${String(i+1).padStart(2,'0')}`)];
const validPeriod=(v:string)=>{if(v==='all'||v==='last12')return true;const r=picker.monthRange(v);return r?months.some(m=>m>=r.from&&m<=r.to):months.some(m=>m===v||m.slice(0,4)===v);};
const state=(period:string,extra:Partial<State>={}):State=>({period,months,range:{from:'2090-09-01',to:'2090-09-30'},today:'2090-11-14',validPeriod,...extra});

describe('period picker module (UIP-10)',()=>{
 it('names months, years, ranges and the fixed choices',()=>{
  expect(picker.titlePeriod('2090-09')).toBe('Вересень 2090');expect(picker.titlePeriod('2090')).toBe('2090');
  expect(picker.titlePeriod('2089-11..2090-02')).toBe('Лис 2089 — Лют 2090');
  expect(picker.titlePeriod('all')).toBe('Весь період');expect(picker.titlePeriod('last12')).toBe('Останні 12 місяців');
 });
 it('counts and shifts months across year boundaries and reads only ordered ranges',()=>{
  expect(picker.shiftMonthKey('2090-01',-1)).toBe('2089-12');expect(picker.shiftMonthKey('2089-11',3)).toBe('2090-02');
  expect(picker.monthCount('2089-11','2090-02')).toBe(4);expect(picker.monthCount('2090-05','2090-05')).toBe(1);
  expect(picker.monthRange('2090-01..2090-03')).toEqual({from:'2090-01',to:'2090-03'});
  expect(picker.monthRange('2090-03..2090-01')).toBeNull();expect(picker.monthRange('2090-13..2090-14')).toBeNull();expect(picker.monthRange(undefined as unknown as string)).toBeNull();
 });
 it('steps to the neighbouring month, year or same-length range and stops at the data edges',()=>{
  expect(picker.periodNeighbours(state('2090-09'))).toEqual(['2090-08','2090-10']);
  expect(picker.periodNeighbours(state('2090-11'))).toEqual(['2090-10',null]);
  expect(picker.periodNeighbours(state('2089-03'))).toEqual([null,'2089-04']);
  expect(picker.periodNeighbours(state('2090'))).toEqual(['2089',null]);
  expect(picker.periodNeighbours(state('2090-04..2090-06'))).toEqual(['2090-01..2090-03','2090-07..2090-09']);
  expect(picker.periodNeighbours(state('2090-09..2090-11'))).toEqual(['2090-06..2090-08',null]);
  expect(picker.periodNeighbours(state('all'))).toEqual([null,null]);expect(picker.periodNeighbours(state('last12'))).toEqual([null,null]);
 });
 it('draws two years of months with the selection, today and months without data',()=>{
  const html=picker.periodCalendarHtml({...state('2089-11..2090-02',{range:{from:'2089-11-01',to:'2090-02-28'}}),year:'2090'});
  expect(html).toContain('data-right="2090"');expect(html).toContain('<strong>2089</strong>');expect(html).toContain('<strong>2090</strong>');
  expect(html).toMatch(/class="period-option period-month is-start" data-range-month="2089-11"[^>]*aria-pressed="true"/u);
  expect(html).toMatch(/class="period-option period-month in-range" data-range-month="2090-01"/u);
  expect(html).toMatch(/class="period-option period-month is-end" data-range-month="2090-02"/u);
  expect(html).toMatch(/class="period-option period-month is-current" data-range-month="2090-11"/u);
  expect(html).toMatch(/data-range-month="2090-12"[^>]*disabled/u);expect(html).toMatch(/data-range-month="2089-01"[^>]*disabled/u);
  // The last year has no later year to step to; a year without data falls back to the last year.
  expect(html).toContain('data-calendar-year="2089" aria-label="Попередній рік" >');expect(html).toContain('data-calendar-year="" aria-label="Наступний рік" disabled>');
  expect(picker.periodCalendarHtml({...state('2090-09'),year:'2093'})).toContain('data-right="2090"');
  expect(html).toContain('Обери початок і кінець діапазону');
  const anchored=picker.periodCalendarHtml({...state('2090-09',{rangeAnchor:'2090-04'}),year:'2090'});
  expect(anchored).toContain('З Кві 2090 — обери кінець');expect(anchored).toMatch(/period-month is-start is-end" data-range-month="2090-04"/u);
  expect(picker.periodCalendarHtml({...state('all'),year:'2090'})).not.toMatch(/is-start|is-end|in-range|aria-pressed="true"/u);
 });
 it('renders the toolbar: steps, the trigger with the period in words and a hidden popover of choices',()=>{
  const html=picker.renderPeriodToolbar(state('2090-09'));
  expect(html).toContain('<button type="button" id="period-previous" class="period-step" data-period="2090-08" aria-label="Попередній період" >');
  expect(html).toContain('<button type="button" id="period-next" class="period-step" data-period="2090-10" aria-label="Наступний період" >');
  expect(html).toContain('<strong>Вересень 2090</strong><small>1 вер 2090 – 30 вер 2090</small>');
  expect(html).toContain('<div id="period-popover" class="period-popover" role="dialog" aria-label="Вибрати період" hidden>');
  expect(html).toMatch(/data-period="2090-11" aria-pressed="false" ><span>Цей місяць<\/span><small>Лис 2090<\/small>/u);
  expect(html).toMatch(/data-period="2090-10" aria-pressed="false" ><span>Минулий місяць<\/span>/u);
  expect(html).toContain('<small>з 2089</small>');
  // The calendar opens on the selected year; every control is an explicit button and nothing is styled inline.
  expect(html).toContain('data-right="2090"');
  for(const tag of html.match(/<button\b[^>]*>/gu)??[])expect(tag).toMatch(/^<button type="button"/u);
  expect(html).not.toMatch(/\sstyle=/u);
  const all=picker.renderPeriodToolbar(state('all',{range:{from:'2089-03-01',to:'2090-11-14'}}));
  expect(all).toMatch(/id="period-previous"[^>]*disabled/u);expect(all).toMatch(/data-period="all" aria-pressed="true"/u);
  // A month with no data disables its preset.
  expect(picker.renderPeriodToolbar(state('2090-09',{today:'2091-02-03'}))).toMatch(/data-period="2091-02" aria-pressed="false" disabled><span>Цей місяць/u);
 });
 it('shades the months between the range start and the pointer',()=>{
  const cells=['2090-01','2090-02','2090-03','2090-04'].map(m=>{const classes=new Set<string>();return {dataset:{rangeMonth:m},classes,classList:{toggle:(name:string,on:boolean)=>{if(on)classes.add(name);else classes.delete(name);}}};});
  const root={querySelectorAll:vi.fn(()=>cells)},target={closest:()=>cells[3]};
  picker.previewRange(root,null,target);expect(root.querySelectorAll).not.toHaveBeenCalled();
  picker.previewRange(root,'2090-01',target);
  expect(cells.map(c=>[...c.classes].join(' '))).toEqual(['','in-preview','in-preview','is-preview-end']);
  picker.previewRange(root,'2090-01',{closest:()=>null});expect(root.querySelectorAll).toHaveBeenCalledTimes(1);
 });
 it('opens the popover once, focusing the chosen option, and closes it only when open',()=>{
  const focus=vi.fn(),chosen={focus},trigger={attributes:{} as Record<string,string>,setAttribute(k:string,v:string){this.attributes[k]=v;}};
  const popover={hidden:true,querySelector:(s:string)=>s==='[aria-pressed=true]'?chosen:null};
  const root={querySelector:(s:string)=>s==='#period-popover'?popover:s==='#period-trigger'?trigger:null};
  expect(picker.closePeriodPopover(root)).toBe(false);
  expect(picker.openPeriodPopover(root)).toBe(true);expect(popover.hidden).toBe(false);expect(trigger.attributes['aria-expanded']).toBe('true');expect(focus).toHaveBeenCalledWith({preventScroll:true});
  expect(picker.openPeriodPopover(root)).toBe(false);
  expect(picker.closePeriodPopover(root)).toBe(true);expect(popover.hidden).toBe(true);expect(trigger.attributes['aria-expanded']).toBe('false');
  expect(picker.openPeriodPopover({querySelector:()=>null})).toBe(false);
 });
 it('is used by app.js through state, with no copy of the picker left there',()=>{
  expect(source).toContain("import {esc,monthAbbr,fullMonths,shortMonths} from './format.js';");
  expect(app).toContain("from './period-picker.js';");expect(app).toContain('const titlePeriod=()=>periodTitle(period);');
  expect(app).toContain('function renderPeriods(){$(\'#periods\').innerHTML=renderPeriodToolbar(periodState());}');
  expect(app).not.toMatch(/function (?:periodCalendar|periodNeighbours|previewRange)\(|const (?:periodIcons|shiftMonthKey|monthCount|monthRange)=/u);
 });
});
