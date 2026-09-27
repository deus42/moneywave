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
  expect(app).toContain("link.setAttribute('aria-current','page')");
 });
});
