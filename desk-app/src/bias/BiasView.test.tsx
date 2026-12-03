import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { vi } from 'vitest';
import { BiasView } from './BiasView';
import { fmtDate } from '../lib/dates';
import { econOf, summaryLine, type Bias } from '../lib/bias';
import biasesRaw from '../../test/fixtures/biases.json';
import checklist from '../../test/fixtures/bias-checklist.json';

const usd = biasesRaw.biases.find((b) => b.instrument === 'USD') as unknown as Bias;
const week = { monday: '2026-11-30', line: 'Hawkish. Growth normal, falling.', ifThens: [{ date: '2026-12-02', text: 'JOLTS: Above 7.5M means hawkish.' }] };

const setup = (over: Partial<React.ComponentProps<typeof BiasView>> = {}) => {
  const onUpdate = vi.fn();
  const onChecklist = vi.fn();
  render(
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <BiasView bias={usd} ccy="USD" checklist={checklist as never} week={week} onUpdate={onUpdate} onChecklist={onChecklist} {...over} />
    </MemoryRouter>,
  );
  return { onUpdate, onChecklist };
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 3, 12));
});
afterEach(() => vi.useRealTimers());

test('header shows direction and conviction line', () => {
  setup();
  expect(screen.getByText('Bullish')).toBeInTheDocument();
  expect(screen.getByText('conviction 4/5 · weeks')).toBeInTheDocument();
  expect(screen.getByText(`written ${fmtDate('2026-12-03')} · today`)).not.toHaveClass('warn');
});

test('Economy Other row shows its summary line; click reveals full text', () => {
  setup();
  const other = econOf(usd.history[0]).other!;
  const row = screen.getByRole('button', { name: new RegExp(summaryLine(other).slice(0, 30)) });
  expect(row).toHaveAttribute('aria-expanded', 'false');
  expect(row).toHaveTextContent(summaryLine(other));
  const box = row.parentElement!;
  expect(box.querySelector('.bias-text')).toBeNull();
  fireEvent.click(row);
  expect(row).toHaveAttribute('aria-expanded', 'true');
  expect(box.querySelector('.bias-text')).toHaveTextContent(other.trim().slice(-60));
});

test('legacy text-only entry renders its text', () => {
  const old: Bias = { id: 'x', instrument: 'USD', group: 'currency', history: [{ date: '2026-12-01', direction: 'bullish', conviction: 3, timeframe: 'weeks', text: 'Old view.', watch: '' }] };
  setup({ bias: old });
  expect(screen.getByText('Old view.')).toBeInTheDocument();
});

test('a view older than 7 days is amber', () => {
  const old = { ...usd, history: [{ ...usd.history[0], date: '2026-11-23' }] } as Bias;
  setup({ bias: old });
  expect(screen.getByText(`written ${fmtDate('2026-11-23')} · 10 days old`)).toHaveClass('warn');
});

test('History button counts earlier entries and lists them', () => {
  setup();
  const n = usd.history.length - 1;
  fireEvent.click(screen.getByRole('button', { name: `History (${n})` }));
  expect(screen.getAllByTestId('history-entry')).toHaveLength(n);
});

test('watch line shows', () => {
  setup();
  expect(screen.getByText(/Wednesday is the services PMI/)).toBeInTheDocument();
});

test('Update and Checklist call back', () => {
  const { onUpdate, onChecklist } = setup();
  fireEvent.click(screen.getByRole('button', { name: 'Update' }));
  fireEvent.click(screen.getByRole('button', { name: 'Checklist' }));
  expect(onUpdate).toHaveBeenCalledOnce();
  expect(onChecklist).toHaveBeenCalledOnce();
});

test('no bias: says so and offers write and checklist', () => {
  const { onUpdate, onChecklist } = setup({ bias: null });
  expect(screen.getByText('No bias yet')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Write a bias' }));
  fireEvent.click(screen.getByRole('button', { name: 'Checklist' }));
  expect(onUpdate).toHaveBeenCalledOnce();
  expect(onChecklist).toHaveBeenCalledOnce();
});

test('This week strip links to the scorecard and lists if-thens', () => {
  setup();
  const link = screen.getByRole('link', { name: /This week/ });
  expect(link).toHaveAttribute('href', '/book/scorecard');
  expect(link).toHaveTextContent('Hawkish. Growth normal, falling.');
  expect(link).toHaveTextContent('JOLTS: Above 7.5M means hawkish.');
});

test('no scorecard: muted note, no link', () => {
  setup({ week: null });
  expect(screen.getByText('No scorecard this week')).toBeInTheDocument();
  expect(screen.queryByRole('link')).toBeNull();
});

test('sections present but empty: falls back to the entry text', () => {
  const e = { ...usd.history[0], sections: {}, econ: {}, text: 'Fallback body.' };
  setup({ bias: { ...usd, history: [e] } as Bias });
  expect(screen.getByText('Fallback body.')).toBeInTheDocument();
});
