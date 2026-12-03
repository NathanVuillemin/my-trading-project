import { boot } from './boot';
import { isLocalMode } from './lib/store';

afterEach(() => {
  sessionStorage.clear();
  window.history.replaceState(null, '', '/');
});

test('boot applies ?store=local from the address before anything loads', () => {
  window.history.replaceState(null, '', '/?store=local');
  expect(isLocalMode()).toBe(false);
  boot();
  expect(isLocalMode()).toBe(true);
});

test('boot with ?store=github switches local mode back off', () => {
  sessionStorage.setItem('desk.store', 'local');
  window.history.replaceState(null, '', '/?store=github');
  boot();
  expect(isLocalMode()).toBe(false);
});
