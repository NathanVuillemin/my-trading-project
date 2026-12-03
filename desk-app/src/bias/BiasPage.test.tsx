import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { HashRouter, MemoryRouter } from 'react-router-dom';
import { vi } from 'vitest';
import { App } from '../App';
import { ymd } from '../lib/dates';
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

test('currency without a bias opens straight onto the form with its checklist items', async () => {
  serve();
  at('/book/bias/NZD');
  expect(await screen.findByRole('form', { name: 'Write bias for NZD' })).toBeInTheDocument();
  expect(screen.getByText('CPI (quarterly)')).toBeInTheDocument();
});

test('a viewer who cannot save opens a currency with no bias in checklist mode, not the form', async () => {
  canSave.mockReturnValue(false);
  serve();
  at('/book/bias/NZD');
  expect(await screen.findByText('CPI (quarterly)')).toBeInTheDocument();
  expect(screen.queryByRole('form', { name: 'Write bias for NZD' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Back' })).toBeInTheDocument();
});

test('cancelling the form on a currency without a bias says so', async () => {
  serve();
  at('/book/bias/EUR');
  fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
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

describe('current week on a weekend (as v1: Sat/Sun roll forward to the coming Monday)', () => {
  afterEach(() => vi.useRealTimers());
  const saturday = () => vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 5, 12, 0, 0) });

  test('uses the coming Monday week when the index has it', async () => {
    saturday();
    serve({ 'scorecard-index': { weeks: [{ monday: '2026-12-07', pairs: [], scores: {} }, ...scIndex.weeks] } });
    at('/book/bias/USD');
    await waitFor(() => expect(loadLive).toHaveBeenCalledWith('scorecard-2026-12-07', true));
  });

  test('falls back to the newest week on or before it when the coming Monday is not indexed', async () => {
    saturday();
    serve();
    at('/book/bias/USD');
    await waitFor(() => expect(loadLive).toHaveBeenCalledWith('scorecard-2026-11-30', true));
    expect(loadLive).not.toHaveBeenCalledWith('scorecard-2026-12-07', true);
  });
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
  fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Checklist' }));
  expect(await screen.findByText('What is the economy saying?')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Back' }));
  expect(await screen.findByText('No bias yet')).toBeInTheDocument();
});

test('checklist mode shows ask, where and this currency items per step', async () => {
  serve();
  at('/book/bias/USD');
  fireEvent.click(await screen.findByRole('button', { name: 'Checklist' }));
  expect(await screen.findByText(checklist.steps[0].ask)).toBeInTheDocument();
  expect(screen.getByText(checklist.steps[0].where[0])).toBeInTheDocument();
  expect(screen.getByText(checklist.currencies.USD.economy[0])).toBeInTheDocument();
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

  test('clicking the link to the item being edited is a no-op: no confirm, text and draft kept', async () => {
    const growth = await openForm();
    fireEvent.change(growth, { target: { value: 'typed' } });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    fireEvent.click(screen.getByRole('link', { name: 'USD +3' }));
    expect(confirm).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Growth')).toHaveValue('typed');
    expect(localStorage.getItem('desk.v2.draft.USD')).not.toBeNull();
    // still dirty: leaving elsewhere still asks
    fireEvent.click(screen.getByRole('link', { name: 'JPY +4' }));
    expect(confirm).toHaveBeenCalledTimes(1);
    confirm.mockRestore();
  });

  test('Delete removes the bias, returns to reading and says so', async () => {
    await openForm();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    update.mockResolvedValue({ data: { biases: biases.biases.filter((b) => b.instrument !== 'USD') }, commit: 'abc1234' });
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('No bias yet')).toBeInTheDocument();
    expect(update.mock.calls[0][2]).toBe('Bias: delete USD (desk v2)');
    expect(screen.queryByLabelText('Growth')).toBeNull();
    expect(screen.getByRole('link', { name: 'USD ·' })).toBeInTheDocument();
    expect(screen.getByText('Deleted USD')).toBeInTheDocument();
    confirm.mockRestore();
  });

  test('Delete on another market lands on USD', async () => {
    serve();
    at('/book/bias/JPY');
    fireEvent.click(await screen.findByRole('button', { name: 'Update' }));
    await screen.findByLabelText('Growth');
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    update.mockResolvedValue({ data: { biases: biases.biases.filter((b) => b.instrument !== 'JPY') }, commit: 'abc1234' });
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(screen.getByRole('link', { name: 'USD +3' })).toHaveAttribute('aria-current', 'page'));
    expect(screen.getByRole('link', { name: 'JPY ·' })).toBeInTheDocument();
    confirm.mockRestore();
  });

  test('a refused token on save shows the connect panel to paste a new one', async () => {
    const growth = await openForm();
    fireEvent.change(growth, { target: { value: 'fresh' } });
    update.mockRejectedValue(new store.HttpError('GitHub save: HTTP 401', 401));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('region', { name: 'Connect GitHub' })).toBeInTheDocument();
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

describe('pairs and other markets', () => {
  const base = biasesRaw.biases.find((b) => b.instrument === 'USD')!;
  const entry = (o: Record<string, unknown>) => ({ date: '2026-12-02', direction: 'bullish', conviction: 3, timeframe: 'weeks', text: 'Plain.', watch: '', ...o });
  const usd = { ...base, history: [entry({ timeframe: 'months', econ: { growth: 'Growth slows.' } })] };
  const chf = { id: 'b-chf', instrument: 'CHF', group: 'currency', history: [entry({ direction: 'bearish', conviction: 2, timeframe: 'days', text: 'Franc weak.' })] };
  const pairState = { biases: [...biases.biases.filter((b) => b.instrument !== 'USD'), usd, chf] };

  test('a pair route shows both views side by side and the gap', async () => {
    serve({ biases: pairState });
    at('/book/bias/USDCHF');
    expect(await screen.findByRole('region', { name: 'USD view' })).toHaveTextContent('Growth slows.');
    expect(screen.getByRole('region', { name: 'CHF view' })).toHaveTextContent('Franc weak.');
    expect(screen.getByText('gap +5')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'USDCHF suggested' })).toHaveAttribute('aria-current', 'page');
  });

  test('a pair shows the This week strip for both currencies', async () => {
    serve({ biases: pairState });
    at('/book/bias/USDCHF');
    expect(await screen.findAllByRole('link', { name: /This week/ })).toHaveLength(2);
  });

  test('the right pane of a pair shows the links and the latest prints of both currencies', async () => {
    serve({ biases: pairState });
    at('/book/bias/USDCHF');
    expect(await screen.findByRole('listitem', { name: /Dollar index vs US 2Y yield/ })).toBeInTheDocument(); // USD
    expect(screen.getAllByRole('listitem').some((li) => /VIX/i.test(li.getAttribute('aria-label') ?? ''))).toBe(true); // CHF
    expect(screen.getAllByRole('listitem').filter((li) => li.classList.contains('link-row'))).toHaveLength(5);
    expect(within(screen.getByRole('region', { name: 'USD latest prints' })).getByText('PCE price index YoY')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'CHF latest prints' })).getByText('CPI YoY')).toBeInTheDocument();
  });

  test('Confirm saves the v1 entry as a pair bias and the page shows it from the returned file', async () => {
    serve({ biases: pairState });
    at('/book/bias/USDCHF');
    update.mockImplementation((async (_n: string, fn: (d: unknown) => unknown) => ({ data: fn(pairState), commit: 'abc1234' })) as never);
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm as pair bias' }));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    const [name, fn, msg] = update.mock.calls[0] as unknown as [string, (d: unknown) => { biases: { instrument: string; group: string; history: Record<string, any>[] }[] }, string];
    expect(name).toBe('biases');
    expect(msg).toBe('Bias: confirm USDCHF (desk v2)');
    const item = fn(pairState).biases.find((b) => b.instrument === 'USDCHF')!;
    expect(item.group).toBe('pair');
    expect(item.history[0]).toMatchObject({
      date: ymd(), direction: 'bullish', conviction: 3, timeframe: 'days', watch: '',
      text: 'USD bullish 3/5 vs CHF bearish 2/5.',
    });
    expect(item.history[0].legs.base).toMatchObject({ ccy: 'USD', direction: 'bullish', conviction: 3, timeframe: 'months' });
    expect(item.history[0].legs.quote).toMatchObject({ ccy: 'CHF', conviction: 2, timeframe: 'days' });
    // Refreshed from the saved file: the confirmed bias replaces the button.
    expect(await screen.findByText('USD bullish 3/5 vs CHF bearish 2/5.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Confirm as pair bias' })).toBeNull();
    expect(screen.getByText('Saved, commit abc1234')).toBeInTheDocument();
    expect(loadLive.mock.calls.filter((c) => c[0] === 'biases')).toHaveLength(1); // no refetch
  });

  test('a failed confirm shows the message and keeps the button', async () => {
    serve({ biases: pairState });
    at('/book/bias/USDCHF');
    update.mockRejectedValue(new Error('HTTP 409'));
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm as pair bias' }));
    expect(await screen.findByText('HTTP 409')).toBeInTheDocument();
  });

  test('a refused token on confirm shows the connect panel under the error', async () => {
    serve({ biases: pairState });
    at('/book/bias/USDCHF');
    update.mockRejectedValue(new store.HttpError('GitHub save: HTTP 403', 403));
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm as pair bias' }));
    expect(await screen.findByText('GitHub save: HTTP 403')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Connect GitHub' })).toBeInTheDocument();
  });

  test('a confirmed pair whose leg moved shows the drift text', async () => {
    const pair = {
      id: 'b-p', instrument: 'USDCHF', group: 'pair',
      history: [entry({ text: 'USD bullish 3/5 vs CHF bearish 2/5.', legs: {
        base: { ccy: 'USD', direction: 'bullish', conviction: 3, date: '2026-12-02', timeframe: 'months' },
        quote: { ccy: 'CHF', direction: 'bearish', conviction: 2, date: '2026-11-20', timeframe: 'days' },
      } })],
    };
    serve({ biases: { biases: [...pairState.biases, pair] } });
    at('/book/bias/USDCHF');
    expect(await screen.findByText('CHF view changed since')).toBeInTheDocument();
  });

  test('Update on a pair opens the form and saves the legs with the entry', async () => {
    serve({ biases: pairState });
    at('/book/bias/USDCHF');
    fireEvent.click(await screen.findByRole('button', { name: 'Write a bias' }));
    fireEvent.change(await screen.findByLabelText('My reasoning'), { target: { value: 'my own view' } });
    update.mockImplementation((async (_n: string, fn: (d: unknown) => unknown) => ({ data: fn(pairState), commit: 'c1' })) as never);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(update).toHaveBeenCalled());
    const fn = update.mock.calls[0][1] as unknown as (d: unknown) => { biases: { instrument: string; history: Record<string, any>[] }[] };
    const e = fn(pairState).biases.find((b) => b.instrument === 'USDCHF')!.history[0];
    expect(e.legs.base.ccy).toBe('USD');
    expect(e.legs.quote.ccy).toBe('CHF');
  });

  const spx = { id: 'b-spx1', instrument: 'SPX', group: 'equity', history: [entry({ text: 'Index view.' })] };

  test('other markets list under Other and route by bias id', async () => {
    serve({ biases: { biases: [...pairState.biases, spx] } });
    at('/book/bias/b-spx1');
    expect(await screen.findByText('Index view.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /^SPX/ })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: /^SPX/ })).toHaveAttribute('href', '/book/bias/b-spx1');
    expect(screen.getByRole('heading', { name: 'SPX' })).toBeInTheDocument();
  });

  test('+ New asks for a group and an instrument, then writes and opens the new item by id', async () => {
    serve({ biases: pairState });
    at('/book/bias/new');
    const group = await screen.findByLabelText('Group');
    expect(within(group).getAllByRole('option').map((o) => o.textContent)).toEqual(['Equity', 'Commodity']);
    expect(screen.queryByRole('form', { name: /Write bias/ })).toBeNull();
    for (const v of ['g', 'go', 'gol', 'gold']) fireEvent.change(screen.getByLabelText('Instrument'), { target: { value: v } });
    fireEvent.change(group, { target: { value: 'commodity' } });
    expect(screen.queryByLabelText('My reasoning')).toBeNull(); // no form until the name is committed
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    fireEvent.change(await screen.findByLabelText('My reasoning'), { target: { value: 'Safe haven bid.' } });
    const gold = { id: 'b-gold1', instrument: 'GOLD', group: 'commodity', history: [entry({ text: 'Safe haven bid.' })] };
    update.mockImplementation((async (_n: string, fn: (d: unknown) => unknown, msg: string) => {
      const d = fn(pairState) as { biases: { instrument: string; group: string }[] };
      expect(d.biases.find((b) => b.instrument === 'GOLD')?.group).toBe('commodity');
      expect(msg).toBe('Bias: GOLD (desk v2)');
      return { data: { biases: [...pairState.biases, gold] }, commit: 'c2' };
    }) as never);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.getByRole('link', { name: /^GOLD/ })).toHaveAttribute('aria-current', 'page'));
    expect(screen.getByRole('link', { name: /^GOLD/ })).toHaveAttribute('href', '/book/bias/b-gold1');
    expect(await screen.findByText('Safe haven bid.')).toBeInTheDocument();
    expect(screen.queryByLabelText('My reasoning')).toBeNull();
    expect(screen.getByText('Saved, commit c2')).toBeInTheDocument();
  });

  test('+ New: the name and group are locked once started; Change asks first when text was typed', async () => {
    serve({ biases: pairState });
    at('/book/bias/new');
    fireEvent.change(await screen.findByLabelText('Instrument'), { target: { value: 'spx' } });
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    const box = await screen.findByLabelText('My reasoning');
    expect(screen.getByLabelText('Instrument')).toBeDisabled();
    expect(screen.getByLabelText('Group')).toBeDisabled();
    fireEvent.change(box, { target: { value: 'typed text' } });
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    expect(ask).toHaveBeenCalled();
    expect(screen.getByLabelText('My reasoning')).toHaveValue('typed text');
    ask.mockReturnValue(true);
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    expect(screen.queryByLabelText('My reasoning')).toBeNull();
    expect(screen.getByLabelText('Instrument')).toBeEnabled();
    expect(localStorage.getItem('desk.v2.draft.SPX')).toBeNull(); // no orphan draft
    ask.mockRestore();
  });

  test('+ New rejects currency codes and pair names, which have their own pages', async () => {
    serve({ biases: pairState });
    at('/book/bias/new');
    for (const name of ['usd', 'AUD/JPY']) {
      fireEvent.change(await screen.findByLabelText('Instrument'), { target: { value: name } });
      expect(screen.getByRole('button', { name: 'Start' })).toBeDisabled();
      expect(screen.getByText(/has its own page/)).toBeInTheDocument();
    }
  });

  test('+ New with a name that already exists links to it by id instead of writing a duplicate', async () => {
    const spx = { id: 'b-spx1', instrument: 'SPX', group: 'equity', history: [entry({ text: 'Index view.' })] };
    serve({ biases: { biases: [...pairState.biases, spx] } });
    at('/book/bias/new');
    fireEvent.change(await screen.findByLabelText('Instrument'), { target: { value: 'spx' } });
    expect(screen.getByRole('link', { name: 'Open it' })).toHaveAttribute('href', '/book/bias/b-spx1');
    expect(screen.getByRole('button', { name: 'Start' })).toBeDisabled();
  });

  test('an unknown id says so, with a way back and no Write button', async () => {
    serve({ biases: pairState });
    at('/book/bias/b-nope');
    expect(await screen.findByText('No market with that name')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to USD' })).toHaveAttribute('href', '/book/bias/USD');
    expect(screen.queryByRole('button', { name: 'Write a bias' })).toBeNull();
    expect(screen.queryByText('No bias yet')).toBeNull();
  });

  test('equity items have no Checklist button and no scorecard strip', async () => {
    const spx = { id: 'b-spx1', instrument: 'SPX', group: 'equity', history: [entry({ text: 'Index view.' })] };
    serve({ biases: { biases: [...pairState.biases, spx] } });
    at('/book/bias/b-spx1');
    expect(await screen.findByText('Index view.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Checklist' })).toBeNull();
    expect(screen.queryByText('No scorecard this week')).toBeNull();
    expect(screen.queryByRole('link', { name: /This week/ })).toBeNull();
    expect(screen.getByText('No linked markets for SPX')).toBeInTheDocument();
  });

  test('a link id both currencies share shows once on the pair page', async () => {
    const shared = { ...checklist, links: { ...checklist.links, CHF: [...checklist.links.CHF, 'dxy-us2y'] } };
    serve({ biases: pairState, 'bias-checklist': shared });
    at('/book/bias/USDCHF');
    await screen.findByRole('listitem', { name: /Dollar index vs US 2Y yield/ });
    expect(screen.getAllByRole('listitem', { name: /Dollar index vs US 2Y yield/ })).toHaveLength(1);
    expect(screen.getAllByRole('listitem').filter((li) => li.classList.contains('link-row'))).toHaveLength(5);
  });

  test('Confirm without a token or local mode shows the connect prompt and does not save', async () => {
    canSave.mockReturnValue(false);
    serve({ biases: pairState });
    at('/book/bias/USDCHF');
    expect(await screen.findByRole('region', { name: 'Connect GitHub' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirm as pair bias' })).toBeDisabled();
    expect(update).not.toHaveBeenCalled();
  });
});

describe('forget token', () => {
  test('shows only while a token is set and clears it on this device', async () => {
    serve();
    at('/book/bias/USD');
    await screen.findByRole('button', { name: 'Update' });
    expect(screen.queryByRole('button', { name: 'Forget token on this device' })).toBeNull();
    cleanup();
    store.token.set('github_pat_x');
    at('/book/bias/USD');
    fireEvent.click(await screen.findByRole('button', { name: 'Forget token on this device' }));
    expect(store.token.get()).toBe('');
    expect(screen.queryByRole('button', { name: 'Forget token on this device' })).toBeNull();
  });
});
