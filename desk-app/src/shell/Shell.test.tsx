import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { App } from '../App';
import { vi } from 'vitest';
import { Shell } from './Shell';

vi.mock('../lib/store', async (orig) => ({ ...(await orig<typeof import('../lib/store')>()), loadLive: vi.fn(async () => null) }));

const future = { v7_startTransition: true, v7_relativeSplatPath: true } as const;
const at = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]} future={future}>
      <App />
    </MemoryRouter>,
  );

test('trades page is a placeholder linking to the current desk', () => {
  at('/book/trades');
  expect(screen.getByText('This page is not in v2 yet.')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Open it in the current desk' })).toHaveAttribute('href', '../trades.html');
});

test('stress is new: no v1 link', () => {
  at('/markets/stress');
  expect(screen.getByText('New page, coming in a later stage')).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Open it in the current desk' })).toBeNull();
});

test('clicking Markets opens regime', () => {
  at('/book/trades');
  fireEvent.click(within(screen.getByRole('banner')).getByRole('link', { name: 'Markets' }));
  expect(screen.getByRole('link', { name: 'Regime' })).toHaveAttribute('aria-current', 'page');
  expect(within(screen.getByRole('banner')).getByRole('link', { name: 'Markets' })).toHaveAttribute('aria-current', 'page');
});

test('root redirects to the USD bias', async () => {
  at('/');
  expect(screen.getByRole('link', { name: 'Bias' })).toHaveAttribute('aria-current', 'page');
  expect(await screen.findByText('Could not load biases')).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'USD' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'USD' })).toHaveAttribute('aria-current', 'page');
});

test('book left nav lists seven pages in order', async () => {
  at('/book/bias/USD');
  await screen.findByText('Could not load biases');
  const nav = screen.getByRole('navigation', { name: 'Pages' });
  expect(Array.from(nav.querySelectorAll('a.page-link')).map((a) => a.textContent)).toEqual([
    'Bias', 'Trades', 'Kill Switches', 'Key Levels', 'Ideas', 'Review', 'Scorecard',
  ]);
});

test('top bar order and active section', () => {
  at('/knowledge/technical');
  const links = within(screen.getByRole('banner')).getAllByRole('link');
  expect(links.map((a) => a.textContent)).toEqual(['Today', 'My Book', 'Markets', 'Knowledge']);
  expect(links[3]).toHaveAttribute('aria-current', 'page');
});

test('navItems render under the active page and children fill the panes', () => {
  render(
    <MemoryRouter initialEntries={['/book/bias/USD']} future={future}>
      <Shell navItems={<a href="#x">USD item</a>}>
        <section>pane body</section>
      </Shell>
    </MemoryRouter>,
  );
  const nav = screen.getByRole('navigation', { name: 'Pages' });
  const links = within(nav).getAllByRole('link').map((a) => a.textContent);
  expect(links.slice(0, 2)).toEqual(['Bias', 'USD item']);
  expect(screen.getByText('pane body')).toBeInTheDocument();
});

test("today lives at /today: active in top bar and left nav, links to index.html", () => {
  at("/today");
  expect(within(screen.getByRole("banner")).getByRole("link", { name: "Today" })).toHaveAttribute("aria-current", "page");
  expect(within(screen.getByRole("navigation", { name: "Pages" })).getByRole("link", { name: "Today" })).toHaveAttribute("aria-current", "page");
  expect(screen.getByRole("link", { name: "Open it in the current desk" })).toHaveAttribute("href", "../index.html");
});
