import { applyStoreParam } from './lib/store';

/** Startup work that must finish before any data loads. */
export function boot(): void {
  // ?store=local / ?store=github switch save mode, same as the current desk.
  applyStoreParam(window.location.search);
}
