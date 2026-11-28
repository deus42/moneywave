import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

// CAP-07/08: the Рахунки table names a calculated balance's basis and only a non-zero difference from the bank's figure.
const app = readFileSync('src/web/app.js', 'utf8');
const line = app.split('\n').find(l => l.trim().startsWith('const row=a=>`<tr><td>${esc(a.name)}'))!;
const row = new Function('esc', 'prettyProvider', 'date', 'cashAmount', 'money', 'signed', `${line}\nreturn row;`)(
 (v: string) => String(v), (v: string) => v, (v: string) => `D(${v})`, (minor: string, currency: string, o?: { signed?: boolean }) => `A(${minor} ${currency}${o?.signed ? ' signed' : ''})`,
 (v: string | null) => v ?? '—', (v: string | null) => v ?? '—') as (a: Record<string, unknown>) => string;
const account = { name: 'SYNTHETIC', provider: 'Erste', currency: 'EUR', startMinor: '1', endMinor: '2', savedMinor: '1', revaluationMinor: '0', carriedForward: true, calculatedFrom: null, differenceMinor: null };

it('says a calculated balance comes from operations after its observation instead of «carried forward»', () => {
 expect(row(account)).toContain('Erste · EUR · залишок перенесено з попередньої дати</small>');
 const html = row({ ...account, calculatedFrom: '2099-09-03T00:00:00' });
 expect(html).toContain('Erste · EUR · розраховано з операцій після D(2099-09-03)</small>');
 expect(html).not.toContain('перенесено');
});
it('shows the difference from the bank page only when it is not zero, hidden with the amounts', () => {
 expect(row(account)).not.toContain('різниця');
 expect(row({ ...account, calculatedFrom: '2099-09-05T15:00:00', differenceMinor: '-1000' })).toContain(' · різниця з розрахунком <span data-private>A(-1000 EUR signed)</span></small>');
});
