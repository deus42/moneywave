import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';

const html=readFileSync('src/web/index.html','utf8'),css=readFileSync('src/web/style.css','utf8'),app=readFileSync('src/web/app.js','utf8');
const header=html.slice(html.indexOf('<header class="app-header">'),html.indexOf('</header>'));
const masthead=html.slice(html.indexOf('<div class="masthead">'),html.indexOf('<div id="screen"'));

describe('header layout (owner, 2026-09-27)',()=>{
 it('puts the shared period calendar in the header between the chapters and the tools, not above the page',()=>{
  expect(header).toContain('<div id="periods"></div>');expect(masthead).not.toContain('id="periods"');
  expect(header.indexOf('id="periods"')).toBeGreaterThan(header.indexOf('</nav>'));expect(header.indexOf('id="periods"')).toBeLessThan(header.indexOf('class="header-tools"'));
 });
 it('hides chapter titles visually but keeps them as focusable screen-reader headings, and fills the current chapter',()=>{
  expect(css).toContain('#page-heading .head h1{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap;border:0}');
  expect(css).toContain('.app-header .nav :is(a,button).active{background:#e2f1e9;color:var(--green);font-weight:650;');
  expect(app).toMatch(/\.app-header \.nav \[data-page\][^\n]*chapterCurrent\(link\.dataset\.page,page\)[^\n]*setAttribute\('aria-current',current\)/u);
 });
 it('keeps five chapters readable in the header and as an icon bottom bar on phones (owner, 2026-09-29, UIV-01)',()=>{
  const links=[...header.matchAll(/<a href="\/([a-z]+)" data-page="\1"><svg class="nav-icon" viewBox="0 0 24 24" aria-hidden="true">[\s\S]*?<\/svg><span>([^<]+)<\/span><\/a>/gu)].map(m=>[m[1],m[2]]);
  expect(links).toEqual([['overview','Огляд'],['investments','Інвестиції'],['budget','Бюджет'],['transactions','Операції'],['cash','Готівка']]);
  expect(css).toContain('.app-header .nav .nav-icon{display:none}');
  expect(css).toMatch(/@media\(max-width:700px\)\{\n \.app-header \.nav\{grid-template-columns:repeat\(5,minmax\(0,1fr\)\)/u);
  expect(css).toContain('.app-header .nav .nav-icon{display:block;');
  // Older narrow-screen rules sized the bar for eight or seven scrolling chapters.
  expect(readFileSync('src/web/investments.css','utf8')).not.toContain('.app-header .nav');
 });
 it('loads the MoneyWave Next theme last with one token set, a sticky translucent header and a floating phone capsule (UIN-01, UIN-02)',()=>{
  const theme=readFileSync('src/web/theme.css','utf8');
  const links=[...html.matchAll(/<link rel="stylesheet" href="\/([a-z]+\.css)">/gu)].map(m=>m[1]);
  expect(links).toEqual(['style.css','investments.css','theme.css']);
  expect(theme.match(/^:root\{/gmu)).toHaveLength(1);
  expect(theme).toContain('.app-header{position:sticky;top:0;');expect(theme).toMatch(/\.app-header::before\{[^}]*backdrop-filter:saturate\(1\.8\) blur\(20px\)/u);
  expect(theme).toMatch(/\.app-header \.nav :is\(a,button\)\.active\{background:#fff;/u);
  expect(theme).toMatch(/@media\(max-width:700px\)\{[\s\S]*\.app-header \.nav\{left:12px;right:12px;bottom:calc\(12px \+ env\(safe-area-inset-bottom\)\)/u);
  expect(theme).toMatch(/\.workspace\{padding-bottom:calc\(108px \+ env\(safe-area-inset-bottom\)\)\}/u);
  // Muted text keeps 4.5:1 (UX-05); the light glyph tone is only for large currency signs.
  expect(theme).toContain('--mw-ink-3:#5f7376;');expect(theme).toMatch(/\.ov-currency\{[^}]*color:var\(--mw-glyph\)/u);
  expect(theme).toMatch(/@media\(prefers-reduced-motion:reduce\)\{[^}]*animation:none\}/u);
 });
 it('shows a skeleton of cards with one screen-reader status line before the first render (UIN-08)',()=>{
  const screen=html.slice(html.indexOf('<div id="screen"'),html.indexOf('<section id="detail-page"'));
  expect(screen).toContain('<div class="mw-skeleton" aria-hidden="true">');expect(screen).toContain('<p class="mw-status">Завантаження…</p>');
 });
});
