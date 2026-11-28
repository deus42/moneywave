import { afterEach, expect, it, vi } from 'vitest';
// @ts-expect-error The Brave extension ships plain modules without declarations.
import { ersteBalance } from '../../tools/brave-extension/export-flow.mjs';

// CAP-08 on synthetic George-like pages: a minimal element tree with the DOM members the reader uses.
class Element {
 parentElement: Element | null = null;
 constructor(readonly tag: string, readonly own = '', readonly children: Element[] = [], readonly hidden = false) { for (const child of children) child.parentElement = this; }
 get textContent(): string { return this.own + this.children.map(c => c.textContent).join(''); }
 get previousElementSibling(): Element | null { const siblings = this.parentElement?.children ?? []; return siblings[siblings.indexOf(this) - 1] ?? null; }
 getClientRects() { return this.hidden ? [] : [1]; }
 descendants(): Element[] { return this.children.flatMap(c => [c, ...c.descendants()]); }
 querySelectorAll(selector: string) { if (selector !== '*') throw new Error('SELECTOR'); return this.descendants(); }
 closest(selector: string): Element | null { return selector.split(',').includes(this.tag) ? this : this.parentElement?.closest(selector) ?? null; }
}
const el = (tag: string, children: Array<Element | string> = [], hidden = false) =>
 new Element(tag, children.filter(c => typeof c === 'string').join(''), children.filter((c): c is Element => typeof c !== 'string'), hidden);
function page(main: Element, origin = 'https://george.erstebank.hr') {
 const all = [main, ...main.descendants()];
 const accountLinks = all.filter(e => e.tag === 'a' && e.parentElement?.tag === 'h3');
 vi.stubGlobal('location', { origin });
 vi.stubGlobal('document', { querySelectorAll: (s: string) => s === 'main h3 a' ? accountLinks : [], querySelector: (s: string) => s === 'main' ? main : null });
}
afterEach(() => { vi.unstubAllGlobals(); });
const pair = (label: string, value: string) => el('div', [el('span', [label]), el('strong', [value])]);

it('reads the balance inside the exported account card on the overview, never the available amount', () => {
 page(el('main', [el('ul', [el('li', [el('h3', [el('a', ['SYNTHETIC current account'])]), pair('Balance', '9.611,34 EUR'), pair('Available', '10.611,34 EUR')])]), pair('Total', '99.999,99 EUR')]));
 expect(ersteBalance()).toBe('9.611,34 EUR');
});
it('takes the balance-labelled amount on the account page among transaction amounts', () => {
 page(el('main', [el('header', [pair('Balance', '9.611,34 EUR'), pair('Available balance', '10.611,34 EUR')]), el('ul', [el('li', [el('span', ['SYNTHETIC SHOP']), el('span', ['-12,30 EUR'])])])]));
 expect(ersteBalance()).toBe('9.611,34 EUR');
});
it('keeps one unlabelled amount and joins an amount split over spans', () => {
 page(el('main', [el('ul', [el('li', [el('h3', [el('a', ['SYNTHETIC account'])]), el('div', [el('span', ['9.611']), el('span', [',34']), el('span', [' EUR'])])])])]));
 expect(ersteBalance()).toBe('9.611,34 EUR');
});
it('records nothing for an available-only, ambiguous, hidden or foreign page', () => {
 page(el('main', [el('ul', [el('li', [el('h3', [el('a', ['SYNTHETIC account'])]), pair('Available', '10.611,34 EUR')])])]));
 expect(ersteBalance()).toBeNull();
 page(el('main', [el('div', [el('span', ['SYNTHETIC A']), el('span', ['1,00 EUR'])]), el('div', [el('span', ['SYNTHETIC B']), el('span', ['2,00 EUR'])])]));
 expect(ersteBalance()).toBeNull();
 page(el('main', [el('ul', [el('li', [el('h3', [el('a', ['SYNTHETIC account'])]), el('strong', ['9.611,34 EUR'], true)])])]));
 expect(ersteBalance()).toBeNull();
 page(el('main', [pair('Balance', '9.611,34 EUR')]), 'https://example.invalid');
 expect(ersteBalance()).toBeNull();
});
