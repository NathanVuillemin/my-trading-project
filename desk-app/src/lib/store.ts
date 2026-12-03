// Typed port of the save layer in dashboard/desk/assets/desk.js. Browser keys are shared with v1 and must
// not change: desk.gh.token (localStorage), desk.store (sessionStorage), desk.local.<name> (localStorage).

export const GH = { owner: 'NathanVuillemin', repo: 'my-trading-project', branch: 'main', dir: 'dashboard/desk/data' } as const;

const STORE_KEY = 'desk.store';
const TOKEN_KEY = 'desk.gh.token';
const localKey = (name: string) => `desk.local.${name}`;

const cache: Record<string, Promise<unknown>> = {};

// Cache a load promise, but drop it if it rejects so a later reload() refetches.
function cached<T>(key: string, make: () => Promise<T>): Promise<T> {
  if (!cache[key]) {
    const p = make();
    cache[key] = p;
    p.catch(() => {
      if (cache[key] === p) delete cache[key];
    });
  }
  return cache[key] as Promise<T>;
}

// Local test mode: `?store=local` keeps every save in this browser; `?store=github` switches back.
export function applyStoreParam(search: string): void {
  const s = new URLSearchParams(search).get('store');
  try {
    if (s === 'local') sessionStorage.setItem(STORE_KEY, 'local');
    else if (s === 'github') sessionStorage.removeItem(STORE_KEY);
  } catch {
    /* storage blocked */
  }
}

export function isLocalMode(): boolean {
  try {
    return sessionStorage.getItem(STORE_KEY) === 'local';
  } catch {
    return false;
  }
}

export const token = {
  get(): string {
    try {
      return localStorage.getItem(TOKEN_KEY) || '';
    } catch {
      return '';
    }
  },
  set(v: string): void {
    try {
      if (v) localStorage.setItem(TOKEN_KEY, v);
      else localStorage.removeItem(TOKEN_KEY);
    } catch {
      /* storage blocked */
    }
  },
  clear(): void {
    token.set('');
  },
};

/** A failed GitHub call; status lets the UI tell a bad token from other failures. */
export class HttpError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}
/** 401 or 403 from GitHub: the saved token is missing, expired or lacks Contents write. */
export const isAuthError = (e: unknown): boolean => e instanceof HttpError && (e.status === 401 || e.status === 403);

export const canSave = (): boolean => isLocalMode() || !!token.get();

const ghUrl = (name: string) => `https://api.github.com/repos/${GH.owner}/${GH.repo}/contents/${GH.dir}/${name}.json`;
export const ghHeaders = (): Record<string, string> => ({
  Accept: 'application/vnd.github+json',
  Authorization: `Bearer ${token.get()}`,
  'X-GitHub-Api-Version': '2022-11-28',
});

export const b64decode = (s: string): string =>
  new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\n/g, '')), (c) => c.charCodeAt(0)));
export const b64encode = (s: string): string => {
  let bin = '';
  new TextEncoder().encode(s).forEach((b) => {
    bin += String.fromCharCode(b);
  });
  return btoa(bin);
};

// The copy deployed with the site (v2 lives one folder below dashboard/desk/).
export function loadDeployed<T>(name: string, optional = false): Promise<T | null> {
  return cached<T | null>(name, () =>
    fetch(`../data/${name}.json`, { cache: 'no-store' }).then((r) => {
      if (!r.ok) {
        if (optional && r.status === 404) return null;
        throw new Error(`data/${name}.json: HTTP ${r.status}`);
      }
      return r.json();
    }),
  );
}

async function ghRead<T>(name: string): Promise<{ data: T | null; sha: string | null }> {
  if (isLocalMode()) {
    const it = localStorage.getItem(localKey(name));
    if (it) return { data: JSON.parse(it) as T, sha: null };
    return { data: await loadDeployed<T>(name, true), sha: null };
  }
  const r = await fetch(`${ghUrl(name)}?ref=${GH.branch}&t=${Date.now()}`, { headers: ghHeaders(), cache: 'no-store' });
  if (!r.ok) {
    if (r.status === 404) return { data: null, sha: null };
    throw new HttpError(`GitHub read ${name}: HTTP ${r.status}`, r.status);
  }
  const j = await r.json();
  return { data: JSON.parse(b64decode(j.content)) as T, sha: j.sha as string };
}

// Re-reads the latest file, applies one change and commits it, so a data snapshot the daily job committed
// in between is never overwritten. Retries once if the file moved under us.
export async function update<T>(
  name: string,
  change: (d: T | null) => T,
  message: string,
): Promise<{ data: T; commit: string }> {
  if (isLocalMode()) {
    const { data } = await ghRead<T>(name);
    const next = change(data == null ? null : structuredClone(data));
    localStorage.setItem(localKey(name), JSON.stringify(next));
    cache[`live:${name}`] = Promise.resolve(next);
    return { data: next, commit: 'local' };
  }
  for (let attempt = 0; attempt < 2; attempt++) {
    const { data, sha } = await ghRead<T>(name);
    const next = change(data == null ? null : structuredClone(data));
    const body: Record<string, string> = {
      message,
      content: b64encode(JSON.stringify(next, null, 2) + '\n'),
      branch: GH.branch,
    };
    if (sha) body.sha = sha;
    const r = await fetch(ghUrl(name), {
      method: 'PUT',
      headers: { ...ghHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (r.ok) {
      const j = await r.json();
      cache[`live:${name}`] = Promise.resolve(next);
      return { data: next, commit: j.commit?.sha?.slice(0, 7) };
    }
    if (r.status !== 409 && r.status !== 422) {
      throw new HttpError(
        `GitHub save: HTTP ${r.status}${r.status === 401 || r.status === 403 ? ' (token missing or lacks Contents write on this repo)' : ''}`,
        r.status,
      );
    }
  }
  throw new Error('GitHub save: file kept changing, try again');
}

// Freshest copy: local copy in local mode; GitHub API with a token; raw.githubusercontent (up to ~5 min CDN
// cache); else the copy deployed with the site.
export async function loadLive<T>(name: string, optional = false): Promise<T | null> {
  if (isLocalMode()) {
    const { data } = await ghRead<T>(name);
    if (data === null && !optional) throw new Error(`data/${name}.json: not found`);
    return data;
  }
  return cached<T | null>(`live:${name}`, async () => {
    try {
      if (token.get()) {
        const { data } = await ghRead<T>(name);
        if (data !== null) return data;
      }
    } catch {
      /* fall through */
    }
    try {
      const r = await fetch(
        `https://raw.githubusercontent.com/${GH.owner}/${GH.repo}/${GH.branch}/${GH.dir}/${name}.json?t=${Date.now()}`,
        { cache: 'no-store' },
      );
      if (r.ok) return (await r.json()) as T;
    } catch {
      /* fall through */
    }
    return loadDeployed<T>(name, optional);
  });
}
