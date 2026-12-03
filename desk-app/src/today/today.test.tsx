import { fireEvent, render, screen } from '@testing-library/react';
import { HashRouter } from 'react-router-dom';
import { OvernightBar } from './OvernightBar';
import { BiasFreshness, MyBiases } from './MyBiases';
import { PairsToLook } from './PairsToLook';
import { fmtDate } from '../lib/dates';
import { biasRows, overnight } from '../lib/today';
import type { Bias, Checklist } from '../lib/bias';
import type { CountryReads, Link } from '../lib/links';
import biasesRaw from '../../test/fixtures/biases.json';
import checklist from '../../test/fixtures/bias-checklist.json';
import correlations from '../../test/fixtures/correlations.json';
import countryReads from '../../test/fixtures/country-reads.json';
import news from '../../test/fixtures/news.json';

const biases = biasesRaw.biases as unknown as Bias[];
const reads = countryReads as unknown as CountryReads;
const links = correlations.links as unknown as Link[];
const router = { v7_startTransition: true, v7_relativeSplatPath: true };
const since = '2026-12-01';
const ov = overnight(reads, biases, since);

const bar = (over: Partial<React.ComponentProps<typeof OvernightBar>> = {}) =>
  render(<OvernightBar overnight={ov} reads={reads} news={news as never} since={since} today="2026-12-03" {...over} />);

test('collapsed bar shows the counts, no detail yet', () => {
  bar();
  expect(ov.rows.length).toBeGreaterThan(0);
  expect(screen.getByRole('button', { name: new RegExp(`${ov.rows.length} releases since Tuesday, ${ov.touching} touch my biases`) })).toBeInTheDocument();
  expect(screen.queryByText(ov.rows[0].print.series)).not.toBeInTheDocument();
});

test('click shows a release row, the brief summary and the dates', () => {
  bar();
  fireEvent.click(screen.getByRole('button'));
  expect(screen.getAllByText(ov.rows[0].print.series).length).toBeGreaterThan(0);
  expect(screen.getByText(news.brief.summary[0])).toBeInTheDocument();
  expect(screen.getByText(/Country reads updated/)).toBeInTheDocument();
  expect(screen.getByText(/Brief written/)).toBeInTheDocument();
  expect(screen.queryByText('old')).not.toBeInTheDocument();
});

test('old pill when the brief is more than a day behind', () => {
  bar({ today: '2026-12-05' });
  fireEvent.click(screen.getByRole('button'));
  expect(screen.getByText('old')).toBeInTheDocument();
});

test('missing reads and news say No data yet and do not crash', () => {
  bar({ overnight: overnight(null, biases, since), reads: null, news: null });
  fireEvent.click(screen.getByRole('button'));
  expect(screen.getAllByText('No data yet').length).toBe(2);
});

const rows = () => biasRows(biases, checklist as unknown as Checklist, links, reads, '2026-12-03', since);
const biasList = (r = rows()) =>
  render(
    <HashRouter future={router}>
      <MyBiases rows={r} />
    </HashRouter>,
  );

test('MyBiases renders 8 rows and USD links to its bias', () => {
  biasList();
  expect(screen.getAllByRole('link')).toHaveLength(8);
  expect(screen.getByRole('link', { name: /^USD/ })).toHaveAttribute('href', '#/book/bias/USD');
});

test('flags: not holding amber with detail, no bias text, old age amber', () => {
  biasList([
    { ccy: 'USD', score: 3, age: 9, flag: 'not holding', detail: 'Gold-Dollar: not holding now' },
    { ccy: 'EUR', score: -2, age: 1, flag: 'new data', detail: 'HICP' },
    { ccy: 'GBP', score: null, age: null, flag: 'no bias', detail: '' },
  ]);
  expect(screen.getByText('Gold-Dollar: not holding now')).toBeInTheDocument();
  expect(screen.getByText('not holding')).toHaveClass('warn');
  expect(screen.getByText('+3')).toHaveClass('bull');
  expect(screen.getByText('-2')).toHaveClass('bear');
  expect(screen.getByText('9 days old')).toHaveClass('warn');
  expect(screen.getByText('no bias yet')).toBeInTheDocument();
});

test('missing reads: collapsed line says No data yet, not zero releases', () => {
  bar({ overnight: overnight(null, biases, since), reads: null });
  const line = screen.getByRole('button');
  expect(line).toHaveTextContent('No data yet');
  expect(line).not.toHaveTextContent('0 releases');
});

test('collapsed line shows the reads date, amber only when older than today', () => {
  const { unmount } = bar();
  const ok = screen.getByText(`reads ${fmtDate('2026-12-03')}`);
  expect(ok).not.toHaveClass('warn');
  unmount();
  bar({ reads: { ...reads, updated: '2026-12-02' } });
  expect(screen.getByText(`reads ${fmtDate('2026-12-02')}`)).toHaveClass('pill', 'warn');
});

test('a brief without a date is not rendered and does not throw', () => {
  bar({ news: { brief: { summary: ['should not show'] } } as never });
  fireEvent.click(screen.getByRole('button'));
  expect(screen.queryByText('should not show')).not.toBeInTheDocument();
  expect(screen.queryByText(/Brief written/)).not.toBeInTheDocument();
});

test('My biases freshness line shows links and prints dates; older than today is amber', () => {
  const { unmount } = render(<BiasFreshness links="2026-12-03" prints="2026-12-03" today="2026-12-03" />);
  expect(screen.getByText(`links ${fmtDate('2026-12-03')}`)).toBeInTheDocument();
  expect(screen.getByText(`prints ${fmtDate('2026-12-03')}`)).toBeInTheDocument();
  expect(document.querySelector('.warn')).toBeNull();
  unmount();
  render(<BiasFreshness links="2026-12-03" prints="2026-12-02" today="2026-12-03" />);
  expect(screen.getByText(`prints ${fmtDate('2026-12-02')}`)).toHaveClass('pill', 'warn');
  expect(screen.getByText(`links ${fmtDate('2026-12-03')}`)).not.toHaveClass('warn');
});

test('a pair row shows the gap magnitude, not its sign', () => {
  render(
    <HashRouter future={router}>
      <PairsToLook pairs={[{ pair: 'EURUSD', dir: 'SHORT', gap: -6, from: ['gap'] }]} prices={undefined} />
    </HashRouter>,
  );
  expect(screen.getByText('gap 6')).toBeInTheDocument();
});
