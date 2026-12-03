import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { HashRouter, MemoryRouter } from 'react-router-dom';
import { vi } from 'vitest';
import { App } from '../App';
import * as store from '../lib/store';
import biasesRaw from '../../test/fixtures/biases.json';
import checklist from '../../test/fixtures/bias-checklist.json';
import correlations from '../../test/fixtures/correlations.json';
import countryReads from '../../test/fixtures/country-reads.json';
import scIndex from '../../test/fixtures/scorecard-index.json';
import scorecard from '../../test/fixtures/scorecard-2026-11-30.json';

vi.mock('../lib/store', async (orig) => ({ ...(await orig<typeof store>()), loadLive: vi.fn(), update: vi.fn(), canSave: vi.fn() }));
const loadLive = vi.mocked(store.loadLive);
const update = vi.mocked(store.update);
const canSave = vi.mocked(store.canSave);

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

beforeEach(() => {
  loadLive.mockReset();
  update.mockReset();
  canSave.mockReset();
  canSave.mockReturnValue(true);
  localStorage.clear();
});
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

test('right pane lists linked markets for the selected currency', async () => {
  serve();
  at('/book/bias/USD');
  expect(await screen.findByRole('listitem', { name: /Gold vs Dollar index/ })).toBeInTheDocument();
  expect(screen.getByText('PCE price index YoY')).toBeInTheDocument();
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

describe('writing', () => {
  const openForm = async () => {
    serve();
    at('/book/bias/USD');
    fireEvent.click(await screen.findByRole('button', { name: 'Update' }));
    return screen.findByLabelText('Growth');
  };

  test('Update opens the form on the current entry', async () => {
    await openForm();
    expect(screen.getByRole('form', { name: 'Write bias for USD' })).toBeInTheDocument();
  });

  test('moving to another currency with edits asks, and stays on cancel', async () => {
    const growth = await openForm();
    fireEvent.change(growth, { target: { value: 'typed' } });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    fireEvent.click(screen.getByRole('link', { name: 'JPY +4' }));
    expect(confirm).toHaveBeenCalled();
    expect(screen.getByRole('link', { name: 'USD +3' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByLabelText('Growth')).toHaveValue('typed');
    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole('link', { name: 'JPY +4' }));
    expect(await screen.findByRole('button', { name: 'Checklist' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Growth')).toBeNull();
    confirm.mockRestore();
  });

  test('moving on with no edits does not ask', async () => {
    await openForm();
    const confirm = vi.spyOn(window, 'confirm');
    fireEvent.click(screen.getByRole('link', { name: 'JPY +4' }));
    expect(confirm).not.toHaveBeenCalled();
    expect(await screen.findByRole('button', { name: 'Checklist' })).toBeInTheDocument();
    confirm.mockRestore();
  });

  test('coming back to a currency never reopens its form', async () => {
    await openForm();
    fireEvent.click(screen.getByRole('link', { name: 'JPY +4' }));
    fireEvent.click(await screen.findByRole('link', { name: 'USD +3' }));
    expect(await screen.findByRole('button', { name: 'Update' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Growth')).toBeNull();
  });

  test('a GitHub save shows the new entry, confirms with the commit and returns to reading', async () => {
    const growth = await openForm();
    fireEvent.change(growth, { target: { value: 'fresh' } });
    const saved = {
      biases: biases.biases.map((b) =>
        b.instrument === 'USD' ? { ...b, history: [{ ...b.history[0], date: '2026-12-03', conviction: 5, text: 'Brand new view' }, ...b.history] } : b,
      ),
    };
    update.mockResolvedValue({ data: saved, commit: 'abc1234' });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('conviction 5/5 · weeks')).toBeInTheDocument();
    expect(screen.getByText('Saved, commit abc1234')).toBeInTheDocument();
    expect(screen.queryByLabelText('Growth')).toBeNull();
  });

  test('a save with no commit sha just says Saved', async () => {
    const growth = await openForm();
    fireEvent.change(growth, { target: { value: 'fresh' } });
    update.mockResolvedValue({ data: biases, commit: undefined as unknown as string });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Saved')).toBeInTheDocument();
  });

  test('a confirmed leave drops the draft: no banner on return', async () => {
    const growth = await openForm();
    fireEvent.change(growth, { target: { value: 'typed' } });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    fireEvent.click(screen.getByRole('link', { name: 'JPY +4' }));
    fireEvent.click(await screen.findByRole('link', { name: 'USD +3' }));
    expect(await screen.findByRole('button', { name: 'Update' })).toBeInTheDocument();
    expect(screen.queryByText(/Unsaved draft/)).toBeNull();
    confirm.mockRestore();
  });

  test('Discard removes the draft', async () => {
    localStorage.setItem('desk.v2.draft.USD', JSON.stringify({ econ: { growth: 'old' } }));
    serve();
    at('/book/bias/USD');
    expect(await screen.findByText(/Unsaved draft/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(screen.queryByText(/Unsaved draft/)).toBeNull();
    expect(localStorage.getItem('desk.v2.draft.USD')).toBeNull();
  });

  test('changing the hash away and back keeps the typed text: draft banner, Resume restores it', async () => {
    serve();
    window.location.hash = '#/book/bias/USD';
    render(
      <HashRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <App />
      </HashRouter>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Update' }));
    fireEvent.change(await screen.findByLabelText('Growth'), { target: { value: 'typed' } });
    // Typed hash / browser back: no link click, so no confirm. The draft is what saves the text.
    await act(async () => {
      window.location.hash = '#/book/bias/JPY';
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(await screen.findByRole('link', { name: 'JPY +4' })).toHaveAttribute('aria-current', 'page');
    expect(screen.queryByLabelText('Growth')).toBeNull();
    await act(async () => {
      window.location.hash = '#/book/bias/USD';
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(await screen.findByText(/Unsaved draft/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Growth')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
    expect(await screen.findByLabelText('Growth')).toHaveValue('typed');
    window.location.hash = '';
  });

  test('a local save says it stayed in this browser', async () => {
    const growth = await openForm();
    fireEvent.change(growth, { target: { value: 'fresh' } });
    update.mockResolvedValue({ data: biases, commit: 'local' });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Saved in this browser (local test mode)')).toBeInTheDocument();
  });
});
