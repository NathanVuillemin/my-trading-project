import '@testing-library/jest-dom/vitest';
import { beforeEach, vi } from 'vitest';

// Node 26's built-in localStorage global is unusable without a file and shadows jsdom's, so every test
// gets fresh in-memory ones.
const memStorage = (): Storage => {
  const m = new Map<string, string>();
  return {
    get length() { return m.size; },
    clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null,
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => void m.delete(k),
    setItem: (k, v) => void m.set(k, String(v)),
  };
};

beforeEach(() => {
  vi.stubGlobal('localStorage', memStorage());
  vi.stubGlobal('sessionStorage', memStorage());
});
