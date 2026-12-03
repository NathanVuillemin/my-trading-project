import { render, screen } from '@testing-library/react';
import { HashRouter } from 'react-router-dom';
import { vi } from 'vitest';
import { App } from './App';

vi.mock('./lib/store', async (orig) => ({ ...(await orig<typeof import('./lib/store')>()), loadLive: vi.fn(async () => null) }));

test('top bar shows the four sections', async () => {
  render(
    <HashRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <App />
    </HashRouter>,
  );
  for (const label of ['Today', 'My Book', 'Markets', 'Knowledge']) {
    expect(screen.getByText(label)).toBeInTheDocument();
  }
  await screen.findByText('Could not load biases');
});
