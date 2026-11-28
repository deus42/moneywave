import {readdirSync,readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,expect,it} from 'vitest';
import {formatScript} from './support/web-script';

type Format={esc:(v:unknown)=>string;shortMonths:string[];monthAbbr:string[];fullMonths:string[];providerNames:Record<string,string>;prettyProvider:(v:unknown)=>unknown;echartsLocale:{time:{month:string[];monthAbbr:string[];dayOfWeek:string[];dayOfWeekAbbr:string[]}}};
const format=runInNewContext(formatScript+'\n({esc,shortMonths,monthAbbr,fullMonths,providerNames,prettyProvider,echartsLocale})',{}) as Format;
const modules=readdirSync('src/web').filter(file=>file.endsWith('.js')&&file!=='format.js');

describe('shared presentation helpers (src/web/format.js)',()=>{
 it('escapes every HTML-significant character and treats null as empty',()=>{
  expect(format.esc(`<a href="x" title='y'>&</a>`)).toBe('&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;');
  expect(format.esc(null)).toBe('');expect(format.esc(undefined)).toBe('');expect(format.esc(0)).toBe('0');
 });
 it('names twelve months in the three site forms',()=>{
  for(const months of [format.shortMonths,format.monthAbbr,format.fullMonths])expect(months).toHaveLength(12);
  expect([format.shortMonths[8],format.monthAbbr[8],format.fullMonths[8]]).toEqual(['вер','Вер','Вересень']);
 });
 it('uses one provider name per institution and leaves unknown codes as they are',()=>{
  expect(format.prettyProvider('privatbank')).toBe('ПриватБанк');expect(format.prettyProvider('PrivatBank')).toBe('ПриватБанк');
  expect(format.prettyProvider('cash')).toBe('Готівка');expect(format.prettyProvider('ibkr')).toBe('IBKR');
  expect(format.prettyProvider('synthetic-bank')).toBe('synthetic-bank');expect(format.prettyProvider(null)).toBeNull();
 });
 it('gives ECharts Ukrainian month and weekday names',()=>{
  expect(format.echartsLocale.time.month).toEqual(format.fullMonths);expect(format.echartsLocale.time.monthAbbr).toEqual(format.monthAbbr);
  expect(format.echartsLocale.time.dayOfWeekAbbr).toEqual(['нд','пн','вт','ср','чт','пт','сб']);
 });
 it('formats exact signed EUR values without a Number conversion',()=>{
  const exactEuro=runInNewContext(formatScript+'\nexactEuro',{}) as (minor:string|null,digits?:number)=>string;
  expect(exactEuro('900719925474099301')).toBe('€9 007 199 254 740 993,01');
  expect(exactEuro('-150',0)).toBe('−€2');
  expect(exactEuro(null)).toBe('—');
 });
 it('keeps the simple declarations on one line so tests can take single helpers',()=>{
  const exports=readFileSync('src/web/format.js','utf8').split('\n').filter(line=>line.startsWith('export const '));
  expect(exports).toHaveLength(9);for(const line of exports)expect(line).toMatch(/^export const \w+=.*;$/u);
 });
 it('is the only copy: no other module declares its own escaper, month list, provider map or chart locale',()=>{
  for(const file of modules){
   const source=readFileSync(`src/web/${file}`,'utf8');
   expect(source,file).not.toMatch(/^const (esc|escape)=/mu);
   expect(source,file).not.toMatch(/\[['"]січ['"],|\[['"]Січ['"],|\[['"]Січень['"],/u);
   expect(source,file).not.toMatch(/privatbank:['"]ПриватБанк['"]/u);
   expect(source,file).not.toMatch(/dayOfWeekAbbr/u);
  }
 });
});
