import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {describe,expect,it} from 'vitest';

type Identity={icon:string;tone:string;color:string};
const module=readFileSync('src/web/identity.js','utf8').replaceAll('export function','function').replaceAll('export const','const');
const {categoryChip,categoryIdentity,categoryTile,monogram,tones}=runInNewContext(module+';({categoryChip,categoryIdentity,categoryTile,monogram,tones})',{}) as {
 categoryChip:(name:string,key?:string)=>string;categoryIdentity:(name:string,key?:string)=>Identity;categoryTile:(name:string,key?:string)=>string;
 monogram:(name:string,options?:{cash?:boolean})=>string;tones:Record<string,string>;
};

// UIN-03 (owner, 2026-09-30): one colour and one icon per category everywhere; synthetic names only.
describe('category identity',()=>{
 it('recognises the usual categories by their words, specific groups before broad ones',()=>{
  const icon=(name:string)=>categoryIdentity(name).icon;
  expect(icon('Продукти')).toBe('basket');expect(icon('Кафе та ресторани')).toBe('food');expect(icon('Кав’ярні')).toBe('coffee');
  expect(icon('Відпустки та подорожі')).toBe('plane');expect(icon('Транспорт')).toBe('bus');expect(icon('Авто та пальне')).toBe('car');expect(icon('Підписки')).toBe('repeat');expect(icon('Стримінг')).toBe('repeat');
  expect(icon('Здоров’я')).toBe('heart');expect(icon('Спорт і фітнес')).toBe('pulse');expect(icon('Оренда та іпотека')).toBe('home');
  expect(icon('Комунальні та звʼязок')).toBe('bolt');expect(icon('Дім і покупки')).toBe('bag');expect(icon('Покупки, техніка, одяг, подарунки, дім')).toBe('bag');
  expect(icon('Подарунки й благодійність')).toBe('gift');expect(icon('Податки й комісії')).toBe('percent');expect(icon('Інше')).toBe('dots');
  // The first word decides a combined name; «Інше» only when nothing else matched.
  expect(icon('Кафе, ресторани, кава')).toBe('food');expect(icon('Дім, здоров’я та догляд')).toBe('bag');expect(icon('Дозвілля, спорт')).toBe('ticket');
  expect(icon('Інший транспорт')).toBe('bus');expect(icon('Інші виплати')).toBe('send');expect(icon('Інші підтверджені витрати')).toBe('dots');
  expect(icon('Сімейні виплати')).toBe('users');expect(icon('Допомога батькам')).toBe('users');expect(icon('Психолог')).toBe('heart');expect(icon('Хозтовари')).toBe('spray');
  expect(icon('Повернення без категорії')).toBe('undo');expect(icon('Краса та догляд')).toBe('sparkle');expect(icon('Цифрові сервіси')).toBe('screen');
  expect(icon('Страхування')).toBe('shield');expect(icon('Домашні тварини')).toBe('paw');expect(icon('Державні послуги')).toBe('building');expect(icon('Освіта')).toBe('book');
 });
 it('gives any other name a stable colour from its key and a neutral icon, independent of its display name',()=>{
  const a=categoryIdentity('SYNTHETIC Лижі','synthetic-key'),b=categoryIdentity('SYNTHETIC перейменовано','synthetic-key');
  expect(a.icon).toBe('tag');expect(a.tone).toBe(b.tone);expect(Object.keys(tones)).toContain(a.tone);expect(a.color).toBe(tones[a.tone]);
  expect(categoryIdentity('SYNTHETIC Лижі','synthetic-key')).toBe(a);
 });
 it('renders decorative tiles and chips through tone classes, never inline styles (the CSP allows none)',()=>{
  const tile=categoryTile('Продукти'),chip=categoryChip('Кафе <та> ресторани');
  expect(tile).toBe('<span class="mw-cat mw-tone-green" aria-hidden="true"><svg class="mw-icon" viewBox="0 0 24 24" aria-hidden="true">'+tile.split('aria-hidden="true">')[2]);
  expect(chip).toBe('<span class="mw-chip mw-tone-orange"><i aria-hidden="true"></i>Кафе &lt;та&gt; ресторани</span>');
  expect(tile+chip).not.toContain('style=');
  const theme=readFileSync('src/web/theme.css','utf8');
  for(const [tone,color] of Object.entries(tones))expect(theme).toContain(`.mw-tone-${tone}{--c:${color}}`);
 });
 it('labels account tiles with their initial, IB, Ξ or a banknote for physical cash',()=>{
  expect(monogram('Wise')).toBe('W');expect(monogram('monobank')).toBe('m');expect(monogram('IBKR')).toBe('IB');expect(monogram('Interactive Brokers')).toBe('IB');
  expect(monogram('Ethereum')).toBe('Ξ');expect(monogram('Готівка',{cash:true})).toMatch(/^<svg class="mw-icon"/u);expect(monogram('')).toBe('·');
 });
});
