import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import { App } from './App';
import { applyStoreParam } from './lib/store';
import './theme.css';

// ?store=local / ?store=github switch save mode, same as the current desk. Must run before any load.
applyStoreParam(window.location.search);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <HashRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <App />
    </HashRouter>
  </StrictMode>,
);
