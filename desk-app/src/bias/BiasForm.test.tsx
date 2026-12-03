import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { vi } from 'vitest';
import * as store from '../lib/store';
import { ymd } from '../lib/dates';
import type { BiasFile, Checklist } from '../lib/bias';
import { BiasForm } from './BiasForm';
import biases from '../../test/fixtures/biases.json';
import checklistRaw from '../../test/fixtures/bias-checklist.json';

vi.mock('../lib/store', async (orig) => ({ ...(await orig<typeof store>()), update: vi.fn(), canSave: vi.fn() }));
const update = vi.mocked(store.update);
const canSave = vi.mocked(store.canSave);
const checklist = checklistRaw as unknown as Checklist;
const file = biases as unknown as BiasFile;

const usdCurrent = file.biases.find((b) => b.instrument === 'USD')!.history[0];

function mount(over: Partial<React.ComponentProps<typeof BiasForm>> = {}) {
  const props = { instrument: 'EUR', group: 'currency' as const, current: null, checklist, onSaved: vi.fn(), onCancel: vi.fn(), ...over };
  render(<BiasForm {...props} />);
  return props;
}

beforeEach(() => {
  update.mockReset();
  canSave.mockReset();
  canSave.mockReturnValue(true);
  localStorage.clear();
});

test('saving writes the v1 entry shape and commits with the desk v2 message', async () => {
  const p = mount({ instrument: 'USD', current: null });
  fireEvent.change(screen.getByLabelText('Growth'), { target: { value: 'a' } });
  fireEvent.change(screen.getByLabelText('Other'), { target: { value: 'b' } });
  fireEvent.change(screen.getByLabelText('Central bank'), { target: { value: 'hawkish' } });
  fireEvent.change(screen.getByLabelText('Conviction'), { target: { value: '4' } });
  fireEvent.change(screen.getByLabelText('Direction'), { target: { value: 'bullish' } });
  fireEvent.change(screen.getByLabelText('Watch'), { target: { value: 'NFP' } });
  update.mockResolvedValue({ data: { biases: [] }, commit: 'abc1234' });
  fireEvent.click(screen.getByRole('button', { name: /save/i }));
  await waitFor(() => expect(p.onSaved).toHaveBeenCalledWith({ biases: [] }, 'abc1234'));
  expect(update).toHaveBeenCalledWith('biases', expect.any(Function), 'Bias: USD (desk v2)');
  const fn = update.mock.calls[0][1] as (d: BiasFile | null) => BiasFile;
  const h = fn(file).biases.find((b) => b.instrument === 'USD')!.history[0];
  expect(h.date).toBe(ymd());
  expect(h.sections?.economy).toBe('Growth: a\nOther: b');
  expect(h.sections?.bank).toBe('hawkish');
  expect(h.econ).toEqual({ growth: 'a', other: 'b' });
  expect(h.conviction).toBe(4);
  expect(h.direction).toBe('bullish');
  expect(h.watch).toBe('NFP');
  expect(h.timeframe).toBe('weeks');
  expect(h.notes).toBeUndefined();
  // v1 keeps text as the whole reasoning in one string; its history and pair views read it.
  expect(h.text).toBe('Economy: Growth: a\nOther: b\n\nCentral bank: hawkish');
});

test('a failed save shows the message and keeps what was typed', async () => {
  const p = mount({ instrument: 'USD' });
  fireEvent.change(screen.getByLabelText('Growth'), { target: { value: 'a' } });
  update.mockRejectedValue(new Error('GitHub save: HTTP 409'));
  fireEvent.click(screen.getByRole('button', { name: /save/i }));
  expect(await screen.findByText('GitHub save: HTTP 409')).toBeInTheDocument();
  expect(screen.getByLabelText('Growth')).toHaveValue('a');
  expect(p.onSaved).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: /save/i })).toBeEnabled();
});

test('with no token and not local mode the connect panel shows and Save is disabled', () => {
  canSave.mockReturnValue(false);
  mount({ instrument: 'USD' });
  expect(screen.getByText('Connect GitHub to save')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /save/i })).toBeDisabled();
  expect(screen.getByText(/\?store=local/)).toBeInTheDocument();
});

test('pasting a token stores it and enables Save', () => {
  canSave.mockImplementation(() => !!store.token.get());
  mount({ instrument: 'USD' });
  fireEvent.change(screen.getByPlaceholderText('github_pat_…'), { target: { value: ' github_pat_x ' } });
  fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
  expect(store.token.get()).toBe('github_pat_x');
  expect(screen.queryByText('Connect GitHub to save')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: /save/i })).toBeEnabled();
});

test('an empty form is not saved', () => {
  mount({ instrument: 'USD' });
  fireEvent.click(screen.getByRole('button', { name: /save/i }));
  expect(update).not.toHaveBeenCalled();
  expect(screen.getByText(/write something/i)).toBeInTheDocument();
});

test('fields start from the current entry and each section shows its question and data points', () => {
  mount({ instrument: 'USD', current: usdCurrent });
  expect(screen.getByLabelText('Direction')).toHaveValue(usdCurrent.direction);
  expect(screen.getByLabelText('Other')).toHaveValue(usdCurrent.econ!.other);
  expect(screen.getAllByText('What to put in').length).toBeGreaterThanOrEqual(5);
  expect(screen.getByText(checklist.steps[1].ask)).toBeInTheDocument();
  expect(screen.getByText(checklist.currencies.USD.bank[0])).toBeInTheDocument();
});

test('equity form is one text box plus Watch and saves text with no sections', async () => {
  mount({ instrument: 'NVDA', group: 'equity' });
  expect(screen.queryByLabelText('Growth')).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('My reasoning'), { target: { value: 'AI capex' } });
  fireEvent.change(screen.getByLabelText('Watch'), { target: { value: 'earnings' } });
  update.mockResolvedValue({ data: { biases: [] }, commit: 'local' });
  fireEvent.click(screen.getByRole('button', { name: /save/i }));
  await waitFor(() => expect(update).toHaveBeenCalled());
  expect(update.mock.calls[0][2]).toBe('Bias: NVDA (desk v2)');
  const fn = update.mock.calls[0][1] as (d: BiasFile | null) => BiasFile;
  const b = fn(null).biases[0];
  expect(b).toMatchObject({ instrument: 'NVDA', group: 'equity' });
  expect(b.history[0]).toMatchObject({ text: 'AI capex', watch: 'earnings' });
  expect(b.history[0].sections).toBeUndefined();
});

test('cancel with edits asks first and stays when declined', () => {
  const p = mount({ instrument: 'USD' });
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  fireEvent.change(screen.getByLabelText('Growth'), { target: { value: 'a' } });
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(confirm).toHaveBeenCalled();
  expect(p.onCancel).not.toHaveBeenCalled();
  confirm.mockReturnValue(true);
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(p.onCancel).toHaveBeenCalled();
  confirm.mockRestore();
});

test('cancel with no edits does not ask', () => {
  const p = mount({ instrument: 'USD', current: usdCurrent });
  const confirm = vi.spyOn(window, 'confirm');
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(confirm).not.toHaveBeenCalled();
  expect(p.onCancel).toHaveBeenCalled();
  confirm.mockRestore();
});

test('beforeunload is blocked only while there are edits', () => {
  mount({ instrument: 'USD' });
  const ev1 = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(ev1);
  expect(ev1.defaultPrevented).toBe(false);
  fireEvent.change(screen.getByLabelText('Growth'), { target: { value: 'a' } });
  const ev2 = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(ev2);
  expect(ev2.defaultPrevented).toBe(true);
});

const DRAFT = 'desk.v2.draft.USD';

test('typing autosaves a draft under a v2-only key, and clearing the edits removes it', () => {
  mount({ instrument: 'USD' });
  fireEvent.change(screen.getByLabelText('Growth'), { target: { value: 'a' } });
  expect(JSON.parse(localStorage.getItem(DRAFT)!).econ.growth).toBe('a');
  fireEvent.change(screen.getByLabelText('Growth'), { target: { value: '' } });
  expect(localStorage.getItem(DRAFT)).toBeNull();
});

test('a stored draft is restored on mount and counts as an unsaved change', () => {
  localStorage.setItem(DRAFT, JSON.stringify({ direction: 'bearish', conviction: '2', timeframe: 'days', econ: { growth: 'kept' }, sections: {}, notes: '', watch: '' }));
  mount({ instrument: 'USD', current: usdCurrent });
  expect(screen.getByLabelText('Growth')).toHaveValue('kept');
  expect(screen.getByLabelText('Direction')).toHaveValue('bearish');
  const ev = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(ev);
  expect(ev.defaultPrevented).toBe(true);
});

test('a broken stored draft is ignored', () => {
  localStorage.setItem(DRAFT, '{nope');
  mount({ instrument: 'USD' });
  expect(screen.getByLabelText('Growth')).toHaveValue('');
});

test('the draft is removed after a successful save and after a confirmed cancel, kept on a declined cancel', async () => {
  const p = mount({ instrument: 'USD' });
  fireEvent.change(screen.getByLabelText('Growth'), { target: { value: 'a' } });
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(localStorage.getItem(DRAFT)).not.toBeNull();
  confirm.mockReturnValue(true);
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(localStorage.getItem(DRAFT)).toBeNull();
  confirm.mockRestore();
  fireEvent.change(screen.getByLabelText('Growth'), { target: { value: 'b' } });
  update.mockResolvedValue({ data: { biases: [] }, commit: 'abc1234' });
  fireEvent.click(screen.getByRole('button', { name: /save/i }));
  await waitFor(() => expect(p.onSaved).toHaveBeenCalled());
  expect(localStorage.getItem(DRAFT)).toBeNull();
});

test('a failed save keeps the draft', async () => {
  mount({ instrument: 'USD' });
  fireEvent.change(screen.getByLabelText('Growth'), { target: { value: 'a' } });
  update.mockRejectedValue(new Error('GitHub save: HTTP 409'));
  fireEvent.click(screen.getByRole('button', { name: /save/i }));
  await screen.findByText('GitHub save: HTTP 409');
  expect(localStorage.getItem(DRAFT)).not.toBeNull();
});

test('only the Also box filled: no sections, no econ, notes is the text (as v1)', async () => {
  mount({ instrument: 'USD' });
  fireEvent.change(screen.getByLabelText('Also'), { target: { value: 'just a note' } });
  update.mockResolvedValue({ data: { biases: [] }, commit: 'abc1234' });
  fireEvent.click(screen.getByRole('button', { name: /save/i }));
  await waitFor(() => expect(update).toHaveBeenCalled());
  const fn = update.mock.calls[0][1] as (d: BiasFile | null) => BiasFile;
  const h = fn(null).biases[0].history[0];
  expect(h.text).toBe('just a note');
  expect(h).not.toHaveProperty('sections');
  expect(h).not.toHaveProperty('econ');
  expect(h).not.toHaveProperty('notes');
});

test('beforeunload also sets an empty returnValue so Safari asks', () => {
  mount({ instrument: 'USD' });
  fireEvent.change(screen.getByLabelText('Growth'), { target: { value: 'a' } });
  const ev = new Event('beforeunload', { cancelable: true }) as Event & { returnValue: unknown };
  const set = vi.fn();
  Object.defineProperty(ev, 'returnValue', { set, get: () => true });
  window.dispatchEvent(ev);
  expect(set).toHaveBeenCalledWith('');
});

test('Enter in the token box connects and does not submit the bias form', () => {
  canSave.mockImplementation(() => !!store.token.get());
  mount({ instrument: 'USD' });
  const input = screen.getByPlaceholderText('github_pat_…');
  expect(input.closest('form')).toBeNull();
  fireEvent.change(input, { target: { value: 'github_pat_x' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(store.token.get()).toBe('github_pat_x');
  expect(update).not.toHaveBeenCalled();
});

test('copy says saving replaces today\'s entry', () => {
  mount({ instrument: 'USD' });
  expect(screen.getByText('Saving replaces today\'s entry if there is one; earlier days are kept.')).toBeInTheDocument();
});

test('a legacy text-only entry loads into a box labelled as v1 did', () => {
  const legacy = { date: '2026-11-01', direction: 'bearish' as const, conviction: 'medium', timeframe: 'weeks' as const, text: 'Old view.', watch: '' };
  mount({ instrument: 'CHF', current: legacy });
  expect(screen.getByLabelText('My reasoning (written before the sections; move it into them, or keep it here)')).toHaveValue('Old view.');
});

describe('delete', () => {
  const usd = file.biases.find((b) => b.instrument === 'USD')!;
  const withExtra = { ...file, note: 'keep me' } as BiasFile;
  const mountExisting = () => {
    const onDeleted = vi.fn();
    mount({ instrument: 'USD', current: usdCurrent, biasId: usd.id, onDeleted });
    return { onDeleted };
  };

  test('no Delete for a currency with no bias', () => {
    mount({ instrument: 'EUR', current: null });
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
  });

  test('confirming removes only that item, keeps other file fields, clears the draft and reports the file', async () => {
    const p = mountExisting();
    fireEvent.change(screen.getByLabelText('Growth'), { target: { value: 'typed' } });
    expect(localStorage.getItem('desk.v2.draft.USD')).not.toBeNull();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    update.mockResolvedValue({ data: { biases: [] }, commit: 'abc1234' });
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(confirm).toHaveBeenCalledWith("Delete the USD bias and its history? This can't be undone from the desk.");
    await waitFor(() => expect(p.onDeleted).toHaveBeenCalledWith({ biases: [] }, 'abc1234'));
    expect(update).toHaveBeenCalledWith('biases', expect.any(Function), 'Bias: delete USD (desk v2)');
    const fn = update.mock.calls[0][1] as (d: BiasFile | null) => BiasFile;
    const out = fn(withExtra) as BiasFile & { note?: string };
    expect(out.biases.map((b) => b.id)).toEqual(file.biases.filter((b) => b.id !== usd.id).map((b) => b.id));
    expect(out.note).toBe('keep me');
    expect(fn(null).biases).toEqual([]);
    expect(localStorage.getItem('desk.v2.draft.USD')).toBeNull();
    confirm.mockRestore();
  });

  test('cancelling the confirm does nothing', () => {
    const p = mountExisting();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(update).not.toHaveBeenCalled();
    expect(p.onDeleted).not.toHaveBeenCalled();
    confirm.mockRestore();
  });

  test('a failed delete shows the message and stays', async () => {
    const p = mountExisting();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    update.mockRejectedValue(new Error('GitHub save: HTTP 409'));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('GitHub save: HTTP 409')).toBeInTheDocument();
    expect(p.onDeleted).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Delete' })).toBeEnabled();
    confirm.mockRestore();
  });
});

describe('bad token recovery', () => {
  test('a 401 on save shows the connect panel under the error so a new token can be pasted', async () => {
    mount({ instrument: 'USD' });
    fireEvent.change(screen.getByLabelText('Growth'), { target: { value: 'a' } });
    update.mockRejectedValue(new store.HttpError('GitHub save: HTTP 401 (token missing or lacks Contents write on this repo)', 401));
    expect(screen.queryByRole('region', { name: 'Connect GitHub' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /save/i }));
    expect(await screen.findByText(/HTTP 401/)).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Connect GitHub' })).toBeInTheDocument();
    store.token.set('old');
    fireEvent.change(screen.getByPlaceholderText('github_pat_…'), { target: { value: 'github_pat_new' } });
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
    expect(store.token.get()).toBe('github_pat_new');
    expect(screen.queryByRole('region', { name: 'Connect GitHub' })).toBeNull();
  });

  test('a non-auth failure does not show the connect panel', async () => {
    mount({ instrument: 'USD' });
    fireEvent.change(screen.getByLabelText('Growth'), { target: { value: 'a' } });
    update.mockRejectedValue(new store.HttpError('GitHub save: HTTP 500', 500));
    fireEvent.click(screen.getByRole('button', { name: /save/i }));
    await screen.findByText(/HTTP 500/);
    expect(screen.queryByRole('region', { name: 'Connect GitHub' })).toBeNull();
  });

  test('a 403 on delete shows the connect panel', async () => {
    mount({ instrument: 'USD', current: usdCurrent, biasId: 'x' });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    update.mockRejectedValue(new store.HttpError('GitHub save: HTTP 403', 403));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(await screen.findByRole('region', { name: 'Connect GitHub' })).toBeInTheDocument();
    confirm.mockRestore();
  });
});
