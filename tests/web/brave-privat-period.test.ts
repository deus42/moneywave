import { afterEach, expect, it, vi } from 'vitest';
// @ts-expect-error The Brave extension ships plain modules without declarations.
import { privatStep } from '../../tools/brave-extension/privat-flow.mjs';
import { privatStatementWindow } from '../../scripts/bank-integrations';

interface Control { tag: string; node?: string; value?: string; text?: string; click?: () => void }
function form(controls: Control[]) {
  const elements = controls.map(control => ({ ...control, tagName: control.tag.toUpperCase(), textContent: control.text ?? '', getClientRects: () => [1], click: control.click ?? vi.fn(), focus: vi.fn() }));
  const select = (selector: string) => {
    const match = /^(\w+)?(?:\[data-qa-node="([^"]+)"\])?$/u.exec(selector);
    return match ? elements.filter(e => (!match[1] || e.tag === match[1]) && (!match[2] || e.node === match[2])) : [];
  };
  vi.stubGlobal('document', { querySelectorAll: select, querySelector: (s: string) => select(s)[0] ?? null, body: { textContent: '' } });
  return elements;
}
const exportForm = (period = '', chips = [1, 3, 6, 12]) => [{ tag: 'input', node: 'period', value: period }, { tag: 'input', node: 'email', value: '' }, ...chips.map(n => ({ tag: 'button', node: `select-${n}-month-chips`, click: vi.fn() })), { tag: 'button', node: 'send-button', text: 'Synthetic send' }];
const job = (from: string) => ({ from, to: '2090-11-03', recipient: 'owner@example.test', expected: 'SYNTHETIC PERIOD' });
afterEach(() => { vi.unstubAllGlobals(); });

it.each([['2090-10-04', 1], ['2090-10-03', 1], ['2090-09-01', 3], ['2090-05-04', 6], ['2089-12-01', 12]] as const)('picks the shortest preset reaching %s', (from, months) => {
  const elements = form(exportForm());
  expect(privatStep(job(from), 'period', 0)).toEqual({ state: 'exporting', stage: 'preset' });
  expect(elements.filter(e => e.node?.endsWith('-chips') && (e.click as ReturnType<typeof vi.fn>).mock.calls.length).map(e => e.node)).toEqual([`select-${months}-month-chips`]);
});

it('stops when no preset reaches the requested start', () => {
  form(exportForm());
  expect(privatStep(job('2089-10-01'), 'period', 0)).toEqual({ state: 'layout' });
});

it('sends the displayed period only after it reads back the same twice', () => {
  form(exportForm(''));
  expect(privatStep(job('2090-10-04'), 'preset', 0)).toEqual({ state: 'exporting', stage: 'preset' });
  form(exportForm('SYNTHETIC PERIOD'));
  expect(privatStep(job('2090-10-04'), 'preset', 0)).toEqual({ state: 'exporting', stage: 'preset-check', expected: 'SYNTHETIC PERIOD' });
  expect(privatStep(job('2090-10-04'), 'preset-check', 0)).toEqual({ state: 'exporting', stage: 'email' });
  form(exportForm('SYNTHETIC OTHER'));
  expect(privatStep(job('2090-10-04'), 'preset-check', 0)).toEqual({ state: 'exporting', stage: 'preset' });
});

it('needs no confirmation checkbox when the form has none and finds the send control', () => {
  const controls = exportForm('SYNTHETIC PERIOD').map(c => c.node === 'email' ? { ...c, value: 'owner@example.test' } : c);
  const elements = form(controls);
  expect(privatStep(job('2090-10-04'), 'confirm', 0)).toEqual({ state: 'exporting', stage: 'send' });
  expect(privatStep(job('2090-10-04'), 'send', 0)).toEqual({ state: 'exporting', stage: 'sent' });
  expect(elements.find(e => e.node === 'send-button')!.click).toHaveBeenCalledOnce();
});

it('accepts a preset statement reaching back up to 13 months and checks known entries from its first day', () => {
  const window = { from: '2090-10-04', to: '2090-11-03' };
  expect(privatStatementWindow(window, ['2090-08-10', '2090-11-03'])).toEqual({ accepted: true, from: '2090-08-10' });
  expect(privatStatementWindow(window, ['2090-10-20'])).toEqual({ accepted: true, from: '2090-10-04' });
  expect(privatStatementWindow(window, ['2090-11-04']).accepted).toBe(false);
  expect(privatStatementWindow(window, ['2089-09-01']).accepted).toBe(false);
});
