import { render, screen } from '@testing-library/react';
import { HashRouter } from 'react-router-dom';
import { App } from './App';

test('top bar shows the four sections', () => {
  render(
    <HashRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <App />
    </HashRouter>,
  );
  for (const label of ['Today', 'My Book', 'Markets', 'Knowledge']) {
    expect(screen.getByText(label)).toBeInTheDocument();
  }
});
