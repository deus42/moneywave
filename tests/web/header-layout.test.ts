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
 it('keeps the six chapters in the desktop header and five money tabs plus the citizenship header icon on phones (UIV-01, UIP-02)',()=>{
  const links=[...header.matchAll(/<a href="\/([a-z]+)" data-page="\1"><svg class="nav-icon" viewBox="0 0 24 24" aria-hidden="true">[\s\S]*?<\/svg><span>([^<]+)<\/span><\/a>/gu)].map(m=>[m[1],m[2]]);
  expect(links).toEqual([['overview','Огляд'],['investments','Інвестиції'],['budget','Бюджет'],['transactions','Операції'],['cash','Готівка'],['citizenship','Громадянство']]);
  expect(header).toContain('<a class="account-page-link citizenship-page-link" href="/citizenship" data-page="citizenship"');
  expect(css).toContain('.app-header .nav .nav-icon{display:none}');
  expect(css).toMatch(/@media\(max-width:700px\)\{\n \.app-header \.nav\{grid-template-columns:repeat\(5,minmax\(0,1fr\)\)/u);
  expect(css).toContain('.app-header .nav .nav-icon{display:block;');
  // Older narrow-screen rules sized the bar for eight or seven scrolling chapters.
  expect(readFileSync('src/web/investments.css','utf8')).not.toContain('.app-header .nav');
 });
 it('loads the theme last with one neutral token set, a white sticky header with text tabs and a full-width phone tab bar (UIP-02)',()=>{
  const theme=readFileSync('src/web/theme.css','utf8');
  const links=[...html.matchAll(/<link rel="stylesheet" href="\/([a-z]+\.css)">/gu)].map(m=>m[1]);
  expect(links).toEqual(['style.css','investments.css','theme.css','citizenship.css']);
  // Five visible phone tabs, five columns: no stylesheet may size the bar for six (Громадянство is a header icon there).
  for(const file of ['style.css','theme.css','citizenship.css'])expect(readFileSync(`src/web/${file}`,'utf8')).not.toMatch(/\.app-header \.nav\{[^}]*repeat\(6,/u);
  expect(theme.match(/^:root\{/gmu)).toHaveLength(1);
  expect(theme).toContain('.app-header{position:sticky;top:0;z-index:30;isolation:isolate;background:var(--mw-surface);border-bottom:1px solid var(--mw-hair)}');
  // No aurora, glass, glow or card shadows: cards carry a hairline ring.
  expect(theme).not.toMatch(/backdrop-filter:saturate|radial-gradient|body::before|mw-rise|linear-gradient\(180deg/u);
  expect(theme).toContain('--mw-shadow:0 0 0 1px var(--mw-hair);');
  expect(theme).toMatch(/\.app-header \.nav :is\(a,button\)\.active\{background:none;color:var\(--mw-ink\);font-weight:600;box-shadow:inset 0 -2px 0 var\(--mw-brand\)\}/u);
  expect(theme).toMatch(/@media\(max-width:700px\)\{[\s\S]*\.app-header \.nav\{position:fixed;left:0;right:0;bottom:0;/u);
  expect(theme).toMatch(/\.workspace\{padding-bottom:calc\(84px \+ env\(safe-area-inset-bottom\)\)\}/u);
  // Muted text keeps 4.5:1 on white and on the canvas (UX-05); the € is set like the number.
  expect(theme).toContain('--mw-ink-3:#63716e;');expect(theme).toContain('--mw-bg:#f5f6f5;');
  expect(theme).toContain('.ov-currency{margin-right:0;font-size:1em;font-weight:inherit;letter-spacing:inherit;color:inherit}');
  expect(theme).toMatch(/@media\(prefers-reduced-motion:reduce\)\{[^}]*animation:none\}/u);
 });
 it('keeps the period picker on screen: one column under its trigger on tablets, full width from the header on phones (QA, 2026-10-07)',()=>{
  const theme=readFileSync('src/web/theme.css','utf8');
  expect(theme).toContain('@media(max-width:1023px) and (min-width:701px){\n .app-header .period-popover{grid-template-columns:1fr;width:min(360px,calc(100vw - 32px));max-width:none;max-height:calc(100dvh - 160px);overflow-y:auto;left:auto;right:0}');
  expect(theme).toContain(' .app-header .period-years{grid-template-columns:1fr}');
  expect(theme).toContain('@media(max-width:700px){\n .app-header #periods,.app-header .period-toolbar,.app-header .period-control{position:static}\n .app-header .period-popover{left:16px;right:16px;width:auto;max-width:none}\n}');
 });
 it('shows a skeleton of cards with one screen-reader status line before the first render (UIN-08)',()=>{
  const screen=html.slice(html.indexOf('<div id="screen"'),html.indexOf('<section id="detail-page"'));
  expect(screen).toContain('<div class="mw-skeleton" aria-hidden="true">');expect(screen).toContain('<p class="mw-status">Завантаження…</p>');
 });
});
