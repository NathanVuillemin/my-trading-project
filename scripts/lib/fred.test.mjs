// Tests for fred.mjs: one FRED fetch for every collector. With FRED_API_KEY it uses the official API (since
// 2026-12-19 the keyless fredgraph.csv answers 403 to scripts) and returns the same "date,value" CSV text.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fredCsv, apiToCsv } from './fred.mjs';

const okJson = (body) => async () => ({ ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) });

test('apiToCsv: API observations become the fredgraph CSV shape, missing values stay "."', () => {
  const csv = apiToCsv({ observations: [{ date: '2026-12-17', value: '3.64' }, { date: '2026-12-18', value: '.' }] }, 'EFFR');
  assert.equal(csv, 'observation_date,EFFR\n2026-12-17,3.64\n2026-12-18,.');
});

test('fredCsv with a key: official API URL with series, start date and JSON', async () => {
  let url;
  const csv = await fredCsv('EFFR', '2026-11-01', { key: 'k123', fetchFn: async (u) => { url = u; return okJson({ observations: [{ date: '2026-12-18', value: '3.64' }] })(); } });
  const u = new URL(url);
  assert.equal(u.origin + u.pathname, 'https://api.stlouisfed.org/fred/series/observations');
  assert.equal(u.searchParams.get('series_id'), 'EFFR');
  assert.equal(u.searchParams.get('observation_start'), '2026-11-01');
  assert.equal(u.searchParams.get('file_type'), 'json');
  assert.equal(csv, 'observation_date,EFFR\n2026-12-18,3.64');
});

test('fredCsv with a key: no start date leaves observation_start out', async () => {
  let url;
  await fredCsv('FEDTARMD', undefined, { key: 'k', fetchFn: async (u) => { url = u; return okJson({ observations: [] })(); } });
  assert.equal(new URL(url).searchParams.has('observation_start'), false);
});

test('fredCsv errors name the series and status, never the key', async () => {
  const fail = async () => ({ ok: false, status: 400, text: async () => '' });
  await assert.rejects(fredCsv('EFFR', null, { key: 'secret-key-1', fetchFn: fail }), (e) => /FRED EFFR: HTTP 400/.test(e.message) && !e.message.includes('secret-key-1'));
});

test('fredCsv without a key: keyless fredgraph.csv, and a 403 says to set FRED_API_KEY', async () => {
  let url;
  const text = await fredCsv('DGS10', '2026-12-01', { key: '', fetchFn: async (u) => { url = u; return { ok: true, status: 200, text: async () => 'observation_date,DGS10\n2026-12-18,4.1' }; } });
  assert.equal(url, 'https://fred.stlouisfed.org/graph/fredgraph.csv?id=DGS10&cosd=2026-12-01');
  assert.equal(text, 'observation_date,DGS10\n2026-12-18,4.1');
  await assert.rejects(fredCsv('DGS10', null, { key: '', fetchFn: async () => ({ ok: false, status: 403 }) }), /HTTP 403.*FRED_API_KEY/);
});

test('fredCsv retries once on a rate limit or server error', async () => {
  let n = 0;
  const csv = await fredCsv('EFFR', null, { key: 'k', retryMs: 0, fetchFn: async () => (++n === 1 ? { ok: false, status: 429 } : okJson({ observations: [{ date: '2026-12-18', value: '3.64' }] })()) });
  assert.equal(n, 2);
  assert.match(csv, /3\.64/);
});
