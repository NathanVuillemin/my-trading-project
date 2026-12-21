// One FRED fetch for every collector, returning fredgraph-style CSV text ("observation_date,<ID>" then
// "date,value" lines; a missing value is "." or empty), so each caller keeps its own parser.
//
// Since 2026-12-19 the keyless https://fred.stlouisfed.org/graph/fredgraph.csv answers HTTP 403 to scripts
// (GitHub Actions and the laptop alike). With FRED_API_KEY set (free key from fredaccount.stlouisfed.org; a GitHub
// secret in CI, a user environment variable on the laptop) this uses the official API instead. Without a key it
// still tries the old CSV, so nothing breaks the day FRED lets it through again.

const API = 'https://api.stlouisfed.org/fred/series/observations';
const GRAPH = 'https://fred.stlouisfed.org/graph/fredgraph.csv';

export const apiToCsv = (json, id) => [`observation_date,${id}`, ...(json?.observations || []).map((o) => `${o.date},${o.value}`)].join('\n');

export async function fredCsv(id, from, { key = process.env.FRED_API_KEY, fetchFn = fetch, retryMs = 3000 } = {}) {
  let url;
  if (key) {
    const q = new URLSearchParams({ series_id: id, api_key: key, file_type: 'json' });
    if (from) q.set('observation_start', from);
    url = `${API}?${q}`;
  } else url = `${GRAPH}?id=${id}${from ? `&cosd=${from}` : ''}`;
  for (let attempt = 0; ; attempt++) {
    const r = await fetchFn(url, { signal: AbortSignal.timeout(30000) });
    if (r.ok) return key ? apiToCsv(await r.json(), id) : r.text();
    if (attempt === 0 && (r.status === 429 || r.status >= 500)) { await new Promise((res) => setTimeout(res, retryMs)); continue; }
    // The URL holds the key: never put it in the message.
    throw new Error(`FRED ${id}: HTTP ${r.status}${!key && r.status === 403 ? ' (keyless CSV refused; set FRED_API_KEY)' : ''}`);
  }
}
