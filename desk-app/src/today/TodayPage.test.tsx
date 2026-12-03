import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { vi } from 'vitest';
import { App } from '../App';
import { fmtDate } from '../lib/dates';
import * as store from '../lib/store';
import * as prices from '../lib/prices';
import biases from '../../test/fixtures/biases.json';
import checklist from '../../test/fixtures/bias-checklist.json';
import correlations from '../../test/fixtures/correlations.json';
import countryReads from '../../test/fixtures/country-reads.json';
import scIndex from '../../test/fixtures/scorecard-index.json';
import scorecard from '../../test/fixtures/scorecard-2026-11-30.json';
import news from '../../test/fixtures/news.json';
import positioning from '../../test/fixtures/positioning.json';
import drivers from '../../test/fixtures/drivers.json';

vi.mock('../lib/store', async (orig) => ({ ...(await orig<typeof store>()), loadLive: vi.fn() }));
vi.mock('../lib/prices', async (orig) => ({ ...(await orig<typeof prices>()), loadPrices: vi.fn() }));
const loadLive = vi.mocked(store.loadLive);
const loadPrices = vi.mocked(prices.loadPrices);

const files: Record<string, unknown> = {
  biases,
  'bias-checklist': checklist,
  correlations,
  'country-reads': countryReads,
  'scorecard-index': scIndex,
  'scorecard-2026-11-30': scorecard,
  news,
  positioning,
  drivers,
};
const serve = (missing: string[] = []) =>
  loadLive.mockImplementation(((name: string) => Promise.resolve(missing.includes(name) ? null : (files[name] ?? null))) as typeof store.loadLive);

const quotes = (over: Partial<prices.Prices> = {}): prices.Prices => ({
  pairs: Object.fromEntries(['EURUSD', 'USDJPY', 'GBPUSD', 'AUDUSD'].map((p) => [p, { last: 1.1, dayPct: 0.25, wtdPct: 0.5 }])),
  refAsOf: '2026-12-03T08:00:00Z',
  quoteTime: Date.now(),
  closed: false,
  refStale: false,
  lastClose: '2026-12-02',
  ...over,
});

const at = (path = '/today') =>
  render(
    <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <App />
    </MemoryRouter>,
  );
const cell = (label: string) => screen.getByText(label).closest('.dn-cell') as HTMLElement;

beforeEach(() => {
  loadLive.mockReset();
  loadPrices.mockReset();
  loadPrices.mockResolvedValue(quotes());
});
afterEach(async () => {
  await act(async () => {});
  cleanup();
});

test('renders the overnight bar, pairs, biases and daily numbers', async () => {
  serve();
  at();
  expect(await screen.findByRole('button', { name: /releases? since/ })).toBeInTheDocument();
  expect(screen.getByText('Pairs to look at')).toBeInTheDocument();
  expect(screen.getByText('My biases')).toBeInTheDocument();
  expect(screen.getByText('Daily numbers')).toBeInTheDocument();
  expect(screen.getAllByRole('link', { name: /^USD/ }).length).toBeGreaterThan(0);
  expect(within(cell('DXY')).getByText(/105\.04/)).toBeInTheDocument();
  expect(within(cell('VIX')).getByText('21.71')).toBeInTheDocument();
  expect(within(cell('Gold')).getByText(/3774/)).toBeInTheDocument();
  expect(within(cell('US 2Y')).getByText(/4\.84/)).toBeInTheDocument();
  expect(within(cell('Priced per bank')).getByText('not filled')).toBeInTheDocument();
  expect(cell('Priced per bank')).toHaveAttribute('href', '../scorecard.html');
  expect(cell('Stress')).toHaveAttribute('href', '/markets/stress');
  expect(within(cell('COT')).getByText('COT due Fri')).toBeInTheDocument();
  expect(within(cell('DXY')).getByText(fmtDate('2026-12-03'))).toBeInTheDocument();
});

test('pair rows show the pill, gap, source, link and live price', async () => {
  serve();
  at();
  const row = (await screen.findAllByRole('link', { name: /gap [+-]?\d/ }))[0];
  expect(row.getAttribute('href')).toMatch(/^\/book\/bias\/[A-Z]{6}$/);
  expect(row).toHaveTextContent(/LONG|SHORT/);
  expect(row).toHaveTextContent('score gap');
  expect(row).toHaveTextContent('+0.25%');
  expect(screen.getByText(/quotes (just now|\d+ min ago)/)).toBeInTheDocument();
});

test('missing news, positioning and drivers: the page renders and those boxes say No data yet', async () => {
  serve(['news', 'positioning', 'drivers']);
  at();
  expect(await screen.findByText('Daily numbers')).toBeInTheDocument();
  expect(within(cell('COT')).getByText('No data yet')).toBeInTheDocument();
  expect(within(cell('Stress')).getByText(/ratio/)).toBeInTheDocument();
  expect(screen.getByText('Pairs to look at')).toBeInTheDocument();
  expect(screen.getByText('My biases')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /releases? since/ }));
  expect((await screen.findAllByText('No data yet')).length).toBeGreaterThan(1);
});

test('prices unreachable: pair rows say so', async () => {
  serve();
  loadPrices.mockResolvedValue(null);
  at();
  expect((await screen.findAllByText('prices not reachable')).length).toBeGreaterThan(0);
  expect(screen.getByText('Pairs to look at')).toBeInTheDocument();
});

test('FX closed is said honestly', async () => {
  serve();
  loadPrices.mockResolvedValue(quotes({ closed: true }));
  at();
  expect(await screen.findByText(/FX closed · prices at .* close/)).toBeInTheDocument();
});

test('stale reference close says day change approximate; no quotes says live quotes unreachable', async () => {
  serve();
  loadPrices.mockResolvedValue(quotes({ refStale: true, quoteTime: null }));
  at();
  expect(await screen.findByText('day change approximate')).toBeInTheDocument();
  expect(screen.getByText(/live quotes unreachable/)).toBeInTheDocument();
});

test('slash lands on Today', async () => {
  serve();
  at('/');
  expect(await screen.findByText('Pairs to look at')).toBeInTheDocument();
});
