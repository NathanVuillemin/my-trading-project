import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Store = typeof import('./store');
let store: Store;
const fetchMock = vi.fn();

const res = (status: number, body: unknown = {}) =>
  ({ ok: status >= 200 && status < 300, status, json: async () => body }) as Response;
const b64 = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s)));
const ghFile = (data: unknown, sha = 'sha1') => res(200, { content: b64(JSON.stringify(data)), sha });

beforeEach(async () => {
  vi.resetModules();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  store = await import('./store');
});
afterEach(() => vi.unstubAllGlobals());

describe('applyStoreParam', () => {
  it("sets sessionStorage desk.store = 'local' for ?store=local and removes it for ?store=github", () => {
    store.applyStoreParam('?store=local');
    expect(sessionStorage.getItem('desk.store')).toBe('local');
    expect(store.isLocalMode()).toBe(true);
    store.applyStoreParam('?store=github');
    expect(sessionStorage.getItem('desk.store')).toBeNull();
    expect(store.isLocalMode()).toBe(false);
  });
});

describe('local mode', () => {
  it("save writes desk.local.biases and returns commit 'local'", async () => {
    store.applyStoreParam('?store=local');
    fetchMock.mockResolvedValue(res(404));
    const out = await store.update<string[]>('biases', (d) => [...(d ?? []), 'x'], 'msg');
    expect(out).toEqual({ data: ['x'], commit: 'local' });
    expect(JSON.parse(localStorage.getItem('desk.local.biases')!)).toEqual(['x']);
    expect(store.canSave()).toBe(true);
  });
});

describe('token / canSave', () => {
  it('stores the token under desk.gh.token and enables saving', () => {
    expect(store.canSave()).toBe(false);
    store.token.set('abc');
    expect(localStorage.getItem('desk.gh.token')).toBe('abc');
    expect(store.token.get()).toBe('abc');
    expect(store.canSave()).toBe(true);
    store.token.set('');
    expect(localStorage.getItem('desk.gh.token')).toBeNull();
  });

  it('clear() forgets the token on this device', () => {
    store.token.set('abc');
    store.token.clear();
    expect(localStorage.getItem('desk.gh.token')).toBeNull();
    expect(store.canSave()).toBe(false);
  });
});

describe('isAuthError', () => {
  it('is true for a 401 or 403 from the save, false for anything else', async () => {
    store.token.set('tok');
    fetchMock.mockResolvedValueOnce(ghFile({})).mockResolvedValueOnce(res(401));
    const e401 = await store.update('biases', (d) => d, 'm').catch((e) => e);
    expect(store.isAuthError(e401)).toBe(true);
    fetchMock.mockResolvedValueOnce(ghFile({})).mockResolvedValueOnce(res(403));
    expect(store.isAuthError(await store.update('biases', (d) => d, 'm').catch((e) => e))).toBe(true);
    fetchMock.mockResolvedValueOnce(ghFile({})).mockResolvedValueOnce(res(500));
    expect(store.isAuthError(await store.update('biases', (d) => d, 'm').catch((e) => e))).toBe(false);
    expect(store.isAuthError(new Error('HTTP 401'))).toBe(false);
  });
});

describe('update (GitHub)', () => {
  beforeEach(() => store.token.set('tok'));

  it('retries once on 409 then succeeds', async () => {
    fetchMock
      .mockResolvedValueOnce(ghFile({ n: 1 }, 's1'))
      .mockResolvedValueOnce(res(409))
      .mockResolvedValueOnce(ghFile({ n: 2 }, 's2'))
      .mockResolvedValueOnce(res(200, { commit: { sha: 'abcdef123' } }));
    const out = await store.update<{ n: number }>('biases', (d) => ({ n: d!.n + 10 }), 'm');
    expect(out).toEqual({ data: { n: 12 }, commit: 'abcdef1' });
    const put = fetchMock.mock.calls[3];
    expect(put[1].method).toBe('PUT');
    const body = JSON.parse(put[1].body);
    expect(body.sha).toBe('s2');
    expect(body.branch).toBe('main');
    expect(body.message).toBe('m');
    expect(store.b64decode(body.content)).toBe(JSON.stringify({ n: 12 }, null, 2) + '\n');
    expect(put[0]).toBe('https://api.github.com/repos/NathanVuillemin/my-trading-project/contents/dashboard/desk/data/biases.json');
  });

  it('throws the 403 message', async () => {
    fetchMock.mockResolvedValueOnce(ghFile({})).mockResolvedValueOnce(res(403));
    await expect(store.update('biases', (d) => d, 'm')).rejects.toThrow(
      'GitHub save: HTTP 403 (token missing or lacks Contents write on this repo)',
    );
  });

  it("throws 'file kept changing' after two 409s", async () => {
    fetchMock
      .mockResolvedValueOnce(ghFile({}))
      .mockResolvedValueOnce(res(409))
      .mockResolvedValueOnce(ghFile({}))
      .mockResolvedValueOnce(res(409));
    await expect(store.update('biases', (d) => d, 'm')).rejects.toThrow('GitHub save: file kept changing, try again');
  });

  it('omits sha for a new file (404 on read)', async () => {
    fetchMock.mockResolvedValueOnce(res(404)).mockResolvedValueOnce(res(201, { commit: { sha: '1234567890' } }));
    const out = await store.update<number[]>('new', (d) => (d ?? []).concat(1), 'm');
    expect(out.commit).toBe('1234567');
    expect('sha' in JSON.parse(fetchMock.mock.calls[1][1].body)).toBe(false);
  });

  it('treats 422 as a conflict and retries', async () => {
    fetchMock
      .mockResolvedValueOnce(ghFile({ n: 1 }))
      .mockResolvedValueOnce(res(422))
      .mockResolvedValueOnce(ghFile({ n: 1 }))
      .mockResolvedValueOnce(res(200, { commit: { sha: 'abcdef123' } }));
    const out = await store.update('biases', (d) => d, 'm');
    expect(out.commit).toBe('abcdef1');
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('gives 401 the token hint', async () => {
    fetchMock.mockResolvedValueOnce(ghFile({})).mockResolvedValueOnce(res(401));
    await expect(store.update('biases', (d) => d, 'm')).rejects.toThrow(
      'GitHub save: HTTP 401 (token missing or lacks Contents write on this repo)',
    );
  });

  it('rejects when fetch rejects (offline)', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(store.update('biases', (d) => d, 'm')).rejects.toThrow('Failed to fetch');
  });

  it('updates the live cache after a save', async () => {
    fetchMock.mockResolvedValueOnce(ghFile({ n: 1 })).mockResolvedValueOnce(res(200, { commit: { sha: 'abcdef123' } }));
    await store.update('biases', () => ({ n: 2 }), 'm');
    fetchMock.mockClear();
    expect(await store.loadLive('biases')).toEqual({ n: 2 });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('loadLive', () => {
  it('without token falls back to raw then deployed', async () => {
    fetchMock.mockResolvedValueOnce(res(500)).mockResolvedValueOnce(res(200, { from: 'deployed' }));
    expect(await store.loadLive('biases')).toEqual({ from: 'deployed' });
    expect(fetchMock.mock.calls[0][0]).toMatch(
      /^https:\/\/raw\.githubusercontent\.com\/NathanVuillemin\/my-trading-project\/main\/dashboard\/desk\/data\/biases\.json\?t=\d+$/,
    );
    expect(fetchMock.mock.calls[1][0]).toBe('../data/biases.json');
  });

  it('returns the raw copy when it is ok', async () => {
    fetchMock.mockResolvedValueOnce(res(200, { from: 'raw' }));
    expect(await store.loadLive('biases')).toEqual({ from: 'raw' });
  });

  it('with a token reads the GitHub API first', async () => {
    store.token.set('tok');
    fetchMock.mockResolvedValueOnce(ghFile({ from: 'api' }));
    expect(await store.loadLive('biases')).toEqual({ from: 'api' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toMatch(/^https:\/\/api\.github\.com\/repos\/NathanVuillemin\/my-trading-project\/contents\/dashboard\/desk\/data\/biases\.json\?ref=main&t=\d+$/);
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer tok');
  });

  it('refetches after a failed load instead of caching the rejection', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('raw down')).mockResolvedValueOnce(res(500));
    await expect(store.loadLive('biases')).rejects.toThrow('data/biases.json: HTTP 500');
    fetchMock.mockResolvedValueOnce(res(200, { n: 1 }));
    expect(await store.loadLive('biases')).toEqual({ n: 1 });
  });
});

describe('loadDeployed', () => {
  it('returns null on 404 when optional, throws otherwise', async () => {
    fetchMock.mockResolvedValue(res(404));
    expect(await store.loadDeployed('a', true)).toBeNull();
    await expect(store.loadDeployed('b')).rejects.toThrow('data/b.json: HTTP 404');
  });

  it('refetches after a failed load instead of caching the rejection', async () => {
    fetchMock.mockResolvedValueOnce(res(500));
    await expect(store.loadDeployed('c')).rejects.toThrow('HTTP 500');
    fetchMock.mockResolvedValueOnce(res(200, { ok: 1 }));
    expect(await store.loadDeployed('c')).toEqual({ ok: 1 });
  });
});

describe('UTF-8 round trip', () => {
  it('text with "é" and "–" survives encode/decode', () => {
    const s = 'café – résumé';
    expect(store.b64decode(store.b64encode(s))).toBe(s);
    expect(store.b64encode('é')).toBe('w6k=');
  });
});
