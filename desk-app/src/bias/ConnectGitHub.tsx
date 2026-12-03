import { useState } from 'react';
import { GH, token } from '../lib/store';

/** Shown above the writing form while saving is not possible: no token and not in local test mode. */
export function ConnectGitHub({ onConnected }: { onConnected(): void }) {
  const [value, setValue] = useState('');
  const connect = () => {
    const v = value.trim();
    if (!v) return;
    token.set(v);
    onConnected();
  };
  return (
    <section className="connect" aria-label="Connect GitHub">
      <h3>Connect GitHub to save</h3>
      <p className="muted">
        Read-only until connected. Create a{' '}
        <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener noreferrer">
          fine-grained token
        </a>
        : repository access <b>only {GH.repo}</b>, permission <b>Contents: Read and write</b>. Paste it here once per
        device; it stays in this browser and is only sent to api.github.com. Or add <code>?store=local</code> to the
        address to try without saving.
      </p>
      <div className="form-actions">
        <input
          type="password"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') connect();
          }}
          placeholder="github_pat_…"
          autoComplete="off"
          aria-label="GitHub token"
        />
        <button type="button" onClick={connect}>Connect</button>
      </div>
    </section>
  );
}
