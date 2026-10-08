import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,expect,it} from 'vitest';

const module=readFileSync('src/web/merchant-name.js','utf8').replaceAll('export function','function');
const {merchantName}=runInNewContext(module+';({merchantName})',{}) as {merchantName:(text:string|null|undefined)=>string};

// UIP-06 (owner, 2026-10-06): clean display names from bank text; obviously synthetic descriptors only.
describe('merchant names',()=>{
 it('resolves card-processor wrappers and drops their references',()=>{
  expect(merchantName('PAYPAL *SYNTHMUSIC 4029357733 LU')).toBe('Synthmusic');
  expect(merchantName('SUMUP *KAVIARNIA SYNTH KYIV UA')).toBe('Kaviarnia Synth');
  expect(merchantName('SYNTH STORE*AB12CD34')).toBe('Synth Store');
 });
 it('drops the bank wording around a counterparty',()=>{
  expect(merchantName('Sent money to SYNTH Person')).toBe('SYNTH Person');
  expect(merchantName('Received money from SYNTH Company Ltd')).toBe('SYNTH Company Ltd');
  expect(merchantName('Card transaction of 12.34 EUR issued by Synthbolt.eu TALLINN')).toBe('Synthbolt.eu');
  expect(merchantName('Sent money to')).toBe('Sent money to');
 });
 it('drops terminal numbers, postal codes, dates, times and trailing places',()=>{
  expect(merchantName('POS 4412 1234 SYNTHMARKT FILIALE 1100 WIEN 12.03 14:22')).toBe('Synthmarkt Filiale');
  expect(merchantName('SYNTHSHOP 5168****1234')).toBe('Synthshop');
  expect(merchantName('Synth Bakery Nr 12 Bratislava SK')).toBe('Synth Bakery');
  expect(merchantName('Оплата: Синтетик Маркет, Київ UA')).toBe('Синтетик Маркет');
 });
 it('drops phones, accounts, codes and dated references that keep long digit runs',()=>{
  expect(merchantName('SYNTH SHOP +380000000000')).toBe('Synth SHOP');
  expect(merchantName('Synth Store 12345678, Kyiv')).toBe('Synth Store');
  expect(merchantName('SYNTHPAY ID-123456, SYNTH MARKET')).toBe('Synthpay Synth Market');
  expect(merchantName('Synth Rent UA000000000000000000000000000')).toBe('Synth Rent');
  expect(merchantName('Synth fee v.01.02.2090')).toBe('Synth fee');
 });
 it('keeps acronyms and mixed-case names as they are',()=>{
  expect(merchantName('SYNTH OMV 123456')).toBe('Synth OMV');
  expect(merchantName('Synth Cafe Riverside')).toBe('Synth Cafe Riverside');
  expect(merchantName('СИНТЕТИК АТБ')).toBe('Синтетик АТБ');
  expect(merchantName('synth.example/help#pay')).toBe('synth.example');
 });
 it('drops reference codes but keeps ordinary words with letters only',()=>{
  expect(merchantName('SYNTHAIR BOOKING TX99812A')).toBe('Synthair Booking');
  expect(merchantName('Synth Air booking')).toBe('Synth Air booking');
 });
 it('drops a reference code followed by a comma, semicolon or colon (QA, 2026-10-07)',()=>{
  expect(merchantName('SYNTH9B5GQA9Z6G958Y, synthpay.example Amsterdam')).toBe('synthpay.example');
  expect(merchantName('SYNTHAB12CD34; Synth Market')).toBe('Synth Market');
  expect(merchantName('Synth Store X5M50D, Graz')).toBe('Synth Store');
 });
 it('falls back to the bank text when too little would remain',()=>{
  expect(merchantName('1234 5678')).toBe('1234 5678');
  expect(merchantName('POS')).toBe('POS');
  expect(merchantName('  POS   4412  ')).toBe('POS 4412');
  expect(merchantName('')).toBe('');expect(merchantName(null)).toBe('');
 });
 it('never adds words: every word of the result comes from the bank text',()=>{
  for(const text of ['PAYPAL *SYNTHMUSIC 4029357733 LU','POS 4412 SYNTHMARKT 1100 WIEN','Оплата: Синтетик Маркет, Київ UA','SYNTH STORE*AB12CD34']){
   const source=text.toLocaleLowerCase('uk');
   for(const word of merchantName(text).toLocaleLowerCase('uk').split(/[\s,]+/u).filter(Boolean))expect(source).toContain(word);
  }
 });
});
