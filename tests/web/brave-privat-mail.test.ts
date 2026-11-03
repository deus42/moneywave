import { afterEach, expect, it, vi } from 'vitest';
// @ts-expect-error The Brave extension ships plain modules without declarations.
import { privatMailStep, privatProbe, readPrivatMail } from '../../tools/brave-extension/privat-flow.mjs';
import { layoutDetail } from '../../src/server/integrations/brave-bridge';

interface Node { text?: string; label?: string; role?: string; tag?: string; href?: string; inMessage?: boolean; onClick?: () => void; children?: Node[] }
const element = (node: Node): Record<string, unknown> => ({
  textContent: node.text ?? (node.children ?? []).map(child => child.text ?? '').join(' '),
  href: node.href,
  getAttribute: (name: string) => name === 'aria-label' ? node.label ?? null : name === 'role' ? node.role ?? null : null,
  getClientRects: () => [1],
  click: node.onClick ?? vi.fn(),
  closest: (selector: string) => selector === '[data-message-id]' && node.inMessage ? {} : null,
  querySelectorAll: (selector: string) => select(node.children ?? [], selector),
});
function select(nodes: Node[], selector: string) {
  const all = nodes.flatMap(function walk(node): Node[] { return [node, ...(node.children ?? []).flatMap(walk)]; });
  const match = (node: Node) => selector === '[aria-label]' ? node.label !== undefined
    : selector === '[role="main"]' ? node.role === 'main'
    : selector === 'tr' ? node.tag === 'tr'
    : selector === 'a[href]' ? node.tag === 'a' && Boolean(node.href)
    : selector === '[role="button"],button' ? node.tag === 'button' : false;
  return all.filter(match).map(element);
}
function page(input: { title: string; hash: string; nodes: Node[] }) {
  vi.stubGlobal('location', { hash: input.hash });
  vi.stubGlobal('document', { title: input.title, querySelectorAll: (s: string) => select(input.nodes, s), querySelector: (s: string) => select(input.nodes, s)[0] ?? null });
}
const list = '#search/in%3Aanywhere%20synthetic';
afterEach(() => { vi.unstubAllGlobals(); });

it('recognises the recipient mailbox by its page title and refuses another account', () => {
  page({ title: 'Search results - Owner@Example.test - Gmail', hash: list, nodes: [{ role: 'main', children: [{ text: 'No messages matched your search.' }] }] });
  expect(privatMailStep('owner@example.test')).toEqual({ state: 'ready', urls: [] });
  page({ title: 'Search results - other@example.test - Gmail', hash: list, nodes: [{ role: 'main', children: [] }] });
  expect(privatMailStep('owner@example.test')).toEqual({ state: 'mail_login' });
});

it('accepts the Ukrainian empty search and reports a bank-free result list as empty', () => {
  page({ title: 'owner@example.test', hash: list, nodes: [{ role: 'main', children: [{ text: 'Немає листів за вашим запитом.' }] }] });
  expect(privatMailStep('owner@example.test')).toEqual({ state: 'ready', urls: [] });
  page({ title: 'owner@example.test', hash: list, nodes: [{ role: 'main', children: [{ tag: 'tr', text: 'Synthetic newsletter' }] }] });
  expect(privatMailStep('owner@example.test')).toEqual({ state: 'empty' });
});

it('never treats an opened conversation as an empty search', () => {
  page({ title: 'owner@example.test', hash: `${list}/SYNTHETICTHREAD`, nodes: [{ role: 'main', children: [{ text: 'Loading' }] }] });
  expect(privatMailStep('owner@example.test')).toEqual({ state: 'exporting' });
});

it('lists several bank conversations, opens only the requested one and reads only bank download links (SYN-10)', () => {
  const first = vi.fn(), second = vi.fn(), ready = { tag: 'tr', text: 'ПриватБанк Історія операцій готова' };
  page({ title: 'owner@example.test', hash: list, nodes: [{ role: 'main', children: [{ ...ready, onClick: first }, { ...ready, onClick: second }, { ...ready, inMessage: true }] }] });
  expect(privatMailStep('owner@example.test')).toEqual({ state: 'list', rows: 2 });
  expect(privatMailStep('owner@example.test', 1)).toEqual({ state: 'exporting' });
  expect([first.mock.calls.length, second.mock.calls.length]).toEqual([0, 1]);
  page({ title: 'owner@example.test', hash: list, nodes: [{ role: 'main', children: Array.from({ length: 21 }, () => ({ ...ready })) }] });
  expect(privatMailStep('owner@example.test')).toEqual({ state: 'layout', why: 'rows' });
  page({ title: 'owner@example.test', hash: list, nodes: [{ role: 'main', children: [{ ...ready }, { tag: 'a', text: 'ЗАВАНТАЖИТИ ІСТОРІЮ', href: 'https://socauth.privatbank.ua/cp/api/out_click.php?synthetic=1' }] }] });
  expect(privatMailStep('owner@example.test', 0)).toEqual({ state: 'exporting' });
  page({ title: 'owner@example.test', hash: `${list}/SYNTHETICTHREAD`, nodes: [{ role: 'main', children: [{ ...ready }, { tag: 'a', text: 'ЗАВАНТАЖИТИ ІСТОРІЮ', href: 'https://tracker.example.test/synthetic' }] }] });
  expect(privatMailStep('owner@example.test')).toEqual({ state: 'layout', why: 'link' });
  const link = (n: number) => ({ tag: 'a', text: 'ЗАВАНТАЖИТИ ІСТОРІЮ', href: `https://socauth.privatbank.ua/cp/api/out_click.php?synthetic=${n}` });
  page({ title: 'owner@example.test', hash: `${list}/SYNTHETICTHREAD`, nodes: [{ role: 'main', children: Array.from({ length: 120 }, (_, n) => link(n)) }] });
  expect(privatMailStep('owner@example.test')).toMatchObject({ state: 'ready', urls: expect.arrayContaining([link(119).href]) });
  page({ title: 'owner@example.test', hash: `${list}/SYNTHETICTHREAD`, nodes: [{ role: 'main', children: Array.from({ length: 201 }, (_, n) => link(n)) }] });
  expect(privatMailStep('owner@example.test')).toEqual({ state: 'layout', why: 'links' });
  page({ title: 'owner@example.test', hash: `${list}/SYNTHETICTHREAD`, nodes: [{ role: 'main', children: [{ tag: 'a', text: 'ЗАВАНТАЖИТИ ІСТОРІЮ', href: 'https://socauth.privatbank.ua/cp/api/out_click.php?synthetic=1' }] }] });
  expect(privatMailStep('owner@example.test')).toEqual({ state: 'ready', urls: ['https://socauth.privatbank.ua/cp/api/out_click.php?synthetic=1'] });
});

it('reports only visible control identifiers for a changed bank page', () => {
  const control = (name: string, tagName: string, visible = true) => ({ tagName, getAttribute: () => name, getClientRects: () => visible ? [1] : [], textContent: 'SYNTHETIC 1 000.00 UAH' });
  vi.stubGlobal('document', { querySelectorAll: () => [control('year', 'BUTTON'), control('year', 'BUTTON'), control('month', 'DIV'), control('hidden-total', 'SPAN', false), control('bad name', 'DIV')] });
  expect(privatProbe()).toEqual(['month:div', 'year:button']);
});

it('accepts a layout detail with a step and identifiers only', () => {
  expect(layoutDetail({ step: 'from-year', nodes: ['month:div', 'year:button'] })).toBe('from-year month:div,year:button');
  expect(layoutDetail({ step: '0.4.0:bank-idle:c0-period', nodes: [] })).toBe('0.4.0:bank-idle:c0-period ');
  for (const value of [{ step: 'From Year', nodes: [] }, { step: 'from-year', nodes: ['1 000.00 UAH'] }, { step: 'from-year', nodes: 'year:button' }, { step: 'from-year', nodes: Array.from({ length: 81 }, (_, i) => `n${i}:div`) }, {}])
    expect(layoutDetail(value)).toBeNull();
});

function mailbox(conversations: string[][], options: { grow?: string[]; layout?: string } = {}) {
  let view = -1, stale = false, reads = 0;
  const opened: number[] = [], states: string[] = [];
  const io = {
    tab: async () => ({ status: 'complete', url: `https://mail.google.com/mail/u/0/#search/synthetic${view < 0 ? '' : `/THREAD${view}`}` }),
    search: async () => { if (view >= 0) stale = true; view = -1; },
    pause: async () => {},
    active: () => true,
    login: vi.fn(async () => {}),
    layout: vi.fn(),
    observe: async (open: number) => {
      if (options.layout) return { state: 'layout', why: options.layout };
      if (view >= 0) { reads++; if (options.grow && reads === 1) conversations.unshift(options.grow); return { state: 'ready', urls: conversations[view] }; }
      if (stale) { stale = false; return { state: 'exporting' }; }
      if (!conversations.length) return { state: 'ready', urls: [] };
      if (open >= 0) { opened.push(open); view = open; return { state: 'exporting' }; }
      states.push(`list-${conversations.length}`); return { state: 'list', rows: conversations.length };
    },
  };
  return { io, opened, states };
}

it('reads every listed bank conversation once, each after two agreeing list checks (SYN-10)', async () => {
  const { io, opened, states } = mailbox([['https://socauth.privatbank.ua/a', 'https://socauth.privatbank.ua/b'], ['https://socauth.privatbank.ua/c']]);
  expect((await readPrivatMail(io)).sort()).toEqual(['https://socauth.privatbank.ua/a', 'https://socauth.privatbank.ua/b', 'https://socauth.privatbank.ua/c']);
  expect(opened).toEqual([0, 1]);
  expect(states).toEqual(['list-2', 'list-2', 'list-2', 'list-2', 'list-2', 'list-2']);
});

it('restarts the round when Gmail files a new statement in a new conversation (SYN-10)', async () => {
  const { io, opened } = mailbox([['https://socauth.privatbank.ua/old']], { grow: ['https://socauth.privatbank.ua/new'] });
  expect((await readPrivatMail(io)).sort()).toEqual(['https://socauth.privatbank.ua/new', 'https://socauth.privatbank.ua/old']);
  expect(opened).toEqual([0, 0, 1]);
});

it('returns an empty search and reports a layout stop with its reason (SYN-10)', async () => {
  expect(await readPrivatMail(mailbox([]).io)).toEqual([]);
  const stopped = mailbox([['https://socauth.privatbank.ua/a']], { layout: 'rows' });
  await expect(readPrivatMail(stopped.io)).rejects.toThrow('MAIL_LAYOUT');
  expect(stopped.io.layout).toHaveBeenCalledWith('rows');
  expect(await readPrivatMail({ ...mailbox([]).io, active: () => false })).toBeNull();
});
