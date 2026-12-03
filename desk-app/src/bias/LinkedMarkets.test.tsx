import { render, screen, within } from '@testing-library/react';
import { LinkedMarkets } from './LinkedMarkets';
import { fmtDate } from '../lib/dates';
import type { CountryReads, Link } from '../lib/links';
import correlations from '../../test/fixtures/correlations.json';
import countryReads from '../../test/fixtures/country-reads.json';
import checklist from '../../test/fixtures/bias-checklist.json';

const links = correlations.links as unknown as Link[];
const reads = countryReads as unknown as CountryReads;
const ids = (c: string) => (checklist.links as Record<string, string[]>)[c];
const setup = (ccy: string, over: Partial<React.ComponentProps<typeof LinkedMarkets>> = {}) =>
  render(<LinkedMarkets ccy={ccy} links={links} ids={ids(ccy)} reads={reads} {...over} />);
const rows = () => screen.getAllByRole('listitem').filter((li) => li.classList.contains('link-row'));

test('USD shows its three links, gold vs dollar says not holding now', () => {
  setup('USD');
  expect(rows()).toHaveLength(3);
  const row = screen.getByRole('listitem', { name: /Gold vs Dollar index/ });
  expect(within(row).getByText('not holding now')).toBeInTheDocument();
  expect(within(row).getByText('Gold is priced in dollars.')).toBeInTheDocument();
});

test('value row shows both latest values, changes and dates', () => {
  setup('USD');
  const row = screen.getByRole('listitem', { name: /Dollar index vs US 2Y yield/ });
  expect(within(row).getByText(/105\.04/)).toBeInTheDocument();
  expect(within(row).getByText(/\+0\.19%/)).toBeInTheDocument();
  expect(within(row).getByText(/4\.84/)).toBeInTheDocument();
  expect(within(row).getByText(/\+0\.10/)).toBeInTheDocument();
  expect(within(row).getByText(new RegExp(fmtDate('2026-12-01')))).toBeInTheDocument();
});

test('meter has an accessible label with r and the usual range; amber dot only when warn', () => {
  setup('USD');
  const ok = screen.getByRole('listitem', { name: /Dollar index vs US 2Y yield/ });
  expect(within(ok).getByRole('img', { name: 'r 0.49, usual range 0.16 to 0.71' })).toBeInTheDocument();
  expect(ok.querySelector('.meter-dot')).not.toHaveClass('warn');
  const warn = screen.getByRole('listitem', { name: /Gold vs Dollar index/ });
  expect(warn.querySelector('.meter-dot')).toHaveClass('warn');
});

test('a link with no data says no data yet and the other rows still render', () => {
  setup('NZD');
  expect(rows()).toHaveLength(4);
  const row = screen.getByRole('listitem', { name: /NZDUSD vs GDT|Global Dairy/i });
  expect(within(row).getByText('no data yet')).toBeInTheDocument();
  expect(within(row).queryByRole('img')).toBeNull();
  expect(screen.getAllByText('no data yet')).toHaveLength(2); // gdt + spread_nzd
  expect(screen.getAllByText('not holding now').length).toBeGreaterThan(0);
});

test('unknown ids are skipped and a union of ids works', () => {
  setup('USD', { ids: [...ids('USD'), 'nope', ...ids('EUR')] });
  expect(rows()).toHaveLength(5);
});

test('prints block shows series, actual vs consensus, previous and released date', () => {
  setup('USD');
  const block = screen.getByRole('region', { name: "This economy's latest prints" });
  const row = within(block).getByText('PCE price index YoY').closest('li')!;
  expect(within(row).getByText('Oct 2026')).toBeInTheDocument();
  expect(within(row).getByText(/3\.8 vs 3\.8 expected/)).toBeInTheDocument();
  expect(within(row).getByText(/previous 3\.7/)).toBeInTheDocument();
  expect(within(row).getByText(`Inflation · released ${fmtDate('2026-11-25')}`)).toBeInTheDocument();
});

test('a pair shows the latest prints of both economies', () => {
  setup('USD', { ccy: ['USD', 'CHF'], ids: [...ids('USD'), ...ids('CHF')] });
  const usd = screen.getByRole('region', { name: 'USD latest prints' });
  expect(within(usd).getByText('PCE price index YoY')).toBeInTheDocument();
  const chf = screen.getByRole('region', { name: 'CHF latest prints' });
  expect(within(chf).getByText('CPI YoY')).toBeInTheDocument();
  expect(screen.queryByRole('region', { name: "This economy's latest prints" })).toBeNull();
});

test('an id shared by two currencies shows once', () => {
  setup('USD', { ccy: ['USD', 'CHF'], ids: [...ids('USD'), 'dxy-us2y', ...ids('CHF')] });
  expect(rows()).toHaveLength(5);
  expect(screen.getAllByRole('listitem', { name: /Dollar index vs US 2Y yield/ })).toHaveLength(1);
});

test('missing reads still render the markets', () => {
  setup('USD', { reads: null });
  expect(rows()).toHaveLength(3);
  expect(screen.queryByRole('region', { name: "This economy's latest prints" })).toBeNull();
});

test('corner shows the newest data date across shown rows', () => {
  setup('USD');
  expect(screen.getByText(`newest data ${fmtDate('2026-12-03')}`)).toBeInTheDocument();
});
