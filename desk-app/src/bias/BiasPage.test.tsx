import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { vi } from 'vitest';
import { App } from '../App';
import * as store from '../lib/store';
import biasesRaw from '../../test/fixtures/biases.json';
import checklist from '../../test/fixtures/bias-checklist.json';
import correlations from '../../test/fixtures/correlations.json';
import countryReads from '../../test/fixtures/country-reads.json';
import scIndex from '../../test/fixtures/scorecard-index.json';
import scorecard from '../../test/fixtures/scorecard-2026-11-30.json';

vi.mock('../lib/store', async (orig) => ({ ...(await orig<typeof store>()), loadLive: vi.fn() }));
const loadLive = vi.mocked(store.loadLive);

// The fixture is today's real file. The page tests use the earlier state the task was written against:
// USD and AUD at +3 (previous entry), EUR with no bias.
const biases = {
  biases: biasesRaw.biases
    .filter((b) => b.instrument !== 'EUR')
    .map((b) => ({ ...b, history: b.history.length > 1 ? b.history.slice(1) : b.history })),
};

const files: Record<string, unknown> = {
  biases,
  'bias-checklist': checklist,
  correlations,
  'country-reads': countryReads,
  'scorecard-index': scIndex,
  'scorecard-2026-11-30': scorecard,
};
const serve = (over: Record<string, unknown> = {}) =>
  loadLive.mockImplementation(((name: string) => {
    const v = name in over ? over[name] : files[name];
    if (v === 'hang') return new Promise(() => {});
    if (v instanceof Error) return Promise.reject(v);
    return Promise.resolve(v ?? null);
  }) as typeof store.loadLive);

const at = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <App />
    </MemoryRouter>,
  );

beforeEach(() => loadLive.mockReset());
// Let the second-stage scorecard load settle inside act before the test ends.
afterEach(async () => {
  await act(async () => {});
});

test('currency list shows signed scores and a dot when there is no bias', async () => {
  serve();
  at('/book/bias/USD');
  expect(await screen.findByRole('link', { name: 'USD +3' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'JPY +4' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'AUD +3' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'EUR ·' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'USD +3' })).toHaveAttribute('aria-current', 'page');
  expect(screen.getByText('+4')).toHaveClass('bull');
});

test('a neutral bias shows 0, not the no-bias dot', async () => {
  serve({ biases: biasesRaw });
  at('/book/bias/USD');
  expect(await screen.findByRole('link', { name: 'EUR 0' })).toBeInTheDocument();
});

test('currency without a bias says so', async () => {
  serve();
  at('/book/bias/EUR');
  expect(await screen.findByText('No bias yet')).toBeInTheDocument();
});

test('currency with a bias shows its latest entry', async () => {
  serve();
  at('/book/bias/JPY');
  expect(await screen.findByText(/S&P Global Japan Manufacturing PMI/)).toBeInTheDocument();
});

test('suggested pairs are listed with a muted tag', async () => {
  serve({ biases: biasesRaw });
  at('/book/bias/USD');
  const nav = await screen.findByRole('navigation', { name: 'Pages' });
  const row = await within(nav).findByRole('link', { name: /EURUSD/ });
  expect(within(row).getByText('suggested')).toBeInTheDocument();
});

test('shows Loading while files load', () => {
  serve(Object.fromEntries(Object.keys(files).map((k) => [k, 'hang'])));
  at('/book/bias/USD');
  expect(screen.getAllByText('Loading…').length).toBeGreaterThan(0);
});

test('a failed correlations load still renders the middle pane', async () => {
  serve({ correlations: new Error('boom') });
  at('/book/bias/JPY');
  expect(await screen.findByText(/S&P Global Japan Manufacturing PMI/)).toBeInTheDocument();
  expect(screen.getByText('Linked markets unavailable')).toBeInTheDocument();
});

test('loads the current week scorecard named by the index', async () => {
  serve();
  at('/book/bias/USD');
  await waitFor(() => expect(loadLive).toHaveBeenCalledWith('scorecard-2026-11-30', true));
  await screen.findByRole('link', { name: 'USD +3' });
});

test('no dots while loading: a dot means no bias', () => {
  serve(Object.fromEntries(Object.keys(files).map((k) => [k, 'hang'])));
  at('/book/bias/USD');
  expect(screen.getByRole('link', { name: 'USD' })).toBeInTheDocument();
  expect(screen.queryByText('·')).toBeNull();
});

test('picks the newest week on or before today even when the index is oldest first', async () => {
  serve({ 'scorecard-index': { weeks: [...scIndex.weeks].reverse() } });
  at('/book/bias/USD');
  await waitFor(() => expect(loadLive).toHaveBeenCalledWith('scorecard-2026-11-30', true));
  await screen.findByRole('link', { name: 'USD +3' });
});

test('middle pane is the reading view with the This week strip from the scorecard', async () => {
  serve();
  at('/book/bias/USD');
  expect(await screen.findByText(/^conviction \d\/5 · /)).toBeInTheDocument();
  const strip = await screen.findByRole('link', { name: /This week/ });
  expect(strip).toHaveTextContent('Hawkish. Growth normal, falling.');
});

test('currency with no bias can open the checklist', async () => {
  serve();
  at('/book/bias/EUR');
  fireEvent.click(await screen.findByRole('button', { name: 'Checklist' }));
  expect(await screen.findByText('What is the economy saying?')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Back' }));
  expect(await screen.findByText('No bias yet')).toBeInTheDocument();
});

test('legacy text-only entry renders and opens the checklist', async () => {
  const legacy = { biases: [{ id: 'l', instrument: 'CHF', group: 'currency', history: [{ date: '2026-11-01', direction: 'bearish', conviction: 'medium', timeframe: 'weeks', text: 'Old view.', watch: '' }] }] };
  serve({ biases: legacy });
  at('/book/bias/CHF');
  expect(await screen.findByText('Old view.')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Checklist' }));
  expect(await screen.findByText('What is the economy saying?')).toBeInTheDocument();
});

test('a failed bias-checklist load still shows the bias, nav scores, and a checklist notice', async () => {
  serve({ 'bias-checklist': new Error('boom') });
  at('/book/bias/USD');
  expect(await screen.findByText(/^conviction \d\/5 · /)).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'USD +3' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Checklist' }));
  expect(await screen.findByText('Checklist unavailable')).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'USD' })).toBeInTheDocument();
});

test('switching item returns to read mode', async () => {
  serve();
  at('/book/bias/USD');
  fireEvent.click(await screen.findByRole('button', { name: 'Checklist' }));
  expect(await screen.findByText('What is the economy saying?')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('link', { name: 'JPY +4' }));
  expect(await screen.findByRole('button', { name: 'Checklist' })).toBeInTheDocument();
  expect(screen.queryByText('What is the economy saying?')).toBeNull();
});
