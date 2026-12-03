import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { vi } from 'vitest';
import { PairView } from './PairView';
import type { Bias, BiasEntry, Checklist } from '../lib/bias';
import checklist from '../../test/fixtures/bias-checklist.json';

const e = (o: Partial<BiasEntry> = {}): BiasEntry => ({
  date: '2026-12-02', direction: 'bullish', conviction: 3, timeframe: 'weeks', text: 'Plain view. More.', watch: '', ...o,
});
const ccy = (instrument: string, o: Partial<BiasEntry>): Bias => ({ id: 'x' + instrument, instrument, group: 'currency', history: [e(o)] });
const usd = ccy('USD', { econ: { growth: 'Growth is slowing. Second.' }, sections: { bank: 'Hawkish hold. More.' } });
const chf = ccy('CHF', { direction: 'bearish', conviction: 2, text: 'Franc weak, SNB at zero.' });

const setup = (biases: Bias[], pairBias: Bias | null = null, onConfirm = vi.fn().mockResolvedValue(undefined), canSave = true) => {
  render(
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <PairView pair="USDCHF" biases={biases} pairBias={pairBias} checklist={checklist as unknown as Checklist} onConfirm={onConfirm} canSave={canSave} onConnected={() => {}} onUpdate={() => {}} />
    </MemoryRouter>,
  );
  return onConfirm;
};

test('shows both currencies side by side with section summaries and the gap', () => {
  setup([usd, chf]);
  const u = screen.getByRole('region', { name: 'USD view' });
  expect(within(u).getByText('Bullish')).toBeInTheDocument();
  expect(within(u).getByText('conviction 3/5 · weeks')).toBeInTheDocument();
  expect(within(u).getByText('Growth is slowing.')).toBeInTheDocument();
  expect(within(u).getByText('Hawkish hold.')).toBeInTheDocument();
  const c = screen.getByRole('region', { name: 'CHF view' });
  expect(within(c).getByText('Bearish')).toBeInTheDocument();
  expect(within(c).getByText('Franc weak, SNB at zero.')).toBeInTheDocument(); // text-only entry still reads
  expect(screen.getByText('gap +5')).toBeInTheDocument();
});

test('a suggestion offers Confirm as pair bias and calls onConfirm with the pair', async () => {
  const onConfirm = setup([usd, chf]);
  fireEvent.click(screen.getByRole('button', { name: 'Confirm as pair bias' }));
  expect(onConfirm).toHaveBeenCalledWith('USDCHF');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Confirm as pair bias' })).toBeEnabled());
});

test('without a way to save, Confirm is off and the connect prompt shows instead', () => {
  const onConfirm = setup([usd, chf], null, undefined, false);
  expect(screen.getByRole('button', { name: 'Confirm as pair bias' })).toBeDisabled();
  expect(screen.getByRole('region', { name: 'Connect GitHub' })).toBeInTheDocument();
  expect(onConfirm).not.toHaveBeenCalled();
});

test('a confirm failure shows the message and the button comes back', async () => {
  setup([usd, chf], null, vi.fn().mockRejectedValue(new Error('HTTP 409')));
  fireEvent.click(screen.getByRole('button', { name: 'Confirm as pair bias' }));
  expect(await screen.findByText('HTTP 409')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Confirm as pair bias' })).toBeEnabled();
});

test('a gap of exactly 4 still suggests', () => {
  setup([usd, ccy('CHF', { direction: 'bearish', conviction: 1 })]);
  expect(screen.getByText('gap +4')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Confirm as pair bias' })).toBeInTheDocument();
});

test('a small gap offers no confirm', () => {
  setup([usd, ccy('CHF', { direction: 'bullish', conviction: 1 })]);
  expect(screen.getByText('gap +2')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Confirm as pair bias' })).toBeNull();
});

test('a currency with no bias says so and gives no suggestion', () => {
  setup([usd]);
  expect(within(screen.getByRole('region', { name: 'CHF view' })).getByText('No bias yet')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Confirm as pair bias' })).toBeNull();
});

const confirmed = (o: Partial<BiasEntry> = {}): Bias => ({
  id: 'p', instrument: 'USDCHF', group: 'pair',
  history: [e({
    conviction: 3, text: 'USD bullish 3/5 vs CHF bearish 2/5.',
    legs: {
      base: { ccy: 'USD', direction: 'bullish', conviction: 3, date: '2026-12-02', timeframe: 'weeks' },
      quote: { ccy: 'CHF', direction: 'bearish', conviction: 2, date: '2026-12-02', timeframe: 'weeks' },
    },
    ...o,
  })],
});

test('a confirmed pair shows its bias, no confirm button, no checklist button', () => {
  setup([usd, chf], confirmed());
  expect(screen.getByText('USD bullish 3/5 vs CHF bearish 2/5.')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Confirm as pair bias' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Checklist' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Update' })).toBeInTheDocument();
});

test('a confirmed pair whose leg moved shows the drift text', () => {
  const moved = ccy('CHF', { direction: 'bearish', conviction: 2, date: '2026-12-03' });
  setup([usd, moved], confirmed());
  expect(screen.getByText('CHF view changed since')).toBeInTheDocument();
});

test('a confirmed pair whose currencies now point the other way says so', () => {
  const flipped = ccy('CHF', { direction: 'bullish', conviction: 4, date: '2026-12-02' });
  setup([usd, flipped], confirmed());
  expect(screen.getByText('currencies now say bearish')).toBeInTheDocument();
});

test('a negative gap shows a real minus so "base minus quote" is true', () => {
  setup([ccy('USD', { direction: 'bearish', conviction: 3 }), ccy('CHF', { direction: 'bullish', conviction: 1 })]);
  expect(screen.getByText('gap −4')).toBeInTheDocument();
});
