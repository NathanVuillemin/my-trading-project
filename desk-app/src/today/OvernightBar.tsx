import { useState } from 'react';
import { fmtDate } from '../lib/dates';
import type { CountryReads } from '../lib/links';
import type { overnight } from '../lib/today';

type Brief = { date: string; summary?: string[]; watch?: string[]; sources?: { title: string; url: string }[] };
type Week = { weekOf: string; happened?: string[]; ahead?: string[]; sources?: { title: string; url: string }[] };
export type News = { brief?: Brief; week?: Week } | null;

const NO_DATA = <div className="muted">No data yet</div>;
const weekday = (iso: string) => new Date(iso + 'T12:00:00Z').toLocaleDateString(undefined, { weekday: 'long', timeZone: 'UTC' });
const dayBefore = (iso: string) => new Date(Date.parse(iso + 'T12:00:00Z') - 864e5).toISOString().slice(0, 10);

function List({ title, items }: { title: string; items?: string[] }) {
  return (
    <div>
      <div className="small muted">{title}</div>
      <ul className="list">
        {(items ?? []).map((x, i) => (
          <li key={i}>{x}</li>
        ))}
      </ul>
    </div>
  );
}

function Sources({ items }: { items?: { title: string; url: string }[] }) {
  if (!items?.length) return null;
  return (
    <div className="small muted">
      Read in full:{' '}
      {items.map((s, i) => (
        <span key={s.url}>
          {i ? ' · ' : ''}
          <a href={s.url} target="_blank" rel="noopener noreferrer">
            {s.title}
          </a>
        </span>
      ))}
    </div>
  );
}

export function OvernightBar({
  overnight: ov,
  reads,
  news,
  since,
  today,
}: {
  overnight: ReturnType<typeof overnight>;
  reads: CountryReads | null;
  news: News;
  since: string;
  today: string;
}) {
  const [open, setOpen] = useState(false);
  const n = ov.rows.length;
  const b = news?.brief;
  const w = news?.week;
  const readsDay = reads?.updated?.slice(0, 10);
  return (
    <section className="overnight">
      <button type="button" className="overnight-line" aria-expanded={open} onClick={() => setOpen(!open)}>
        {reads ? `${n} ${n === 1 ? 'release' : 'releases'} since ${weekday(since)}, ${ov.touching} touch my biases` : 'No data yet on releases'}
        {readsDay ? (
          <>
            {' · '}
            <span className={readsDay < today ? 'pill warn' : 'small muted'}>{`reads ${fmtDate(readsDay)}`}</span>
          </>
        ) : null}
        {' · News brief'}
      </button>
      {open ? (
        <div className="overnight-detail">
          <div className="pc-h">
            Releases {reads?.updated ? <span className="small muted">{`· Country reads updated ${fmtDate(reads.updated)}`}</span> : null}
          </div>
          {!reads ? (
            NO_DATA
          ) : n === 0 ? (
            <div className="muted">Nothing new since {weekday(since)}.</div>
          ) : (
            <ul className="list">
              {ov.rows.map((r) => (
                <li key={`${r.ccy}-${r.kind}`} className="release-row">
                  <strong>{r.ccy}</strong> <span>{r.print.series}</span>{' '}
                  <span className="muted">{r.print.period}</span>{' '}
                  <span>{`${r.print.actual}`}</span>
                  <span className="muted">{r.print.consensus === null ? ' (no consensus)' : ` vs ${r.print.consensus}`}</span>
                  <span className="muted">{` · previous ${r.print.previous}`}</span>
                  {r.touchesBias ? <span className="pill accent">my bias</span> : null}
                </li>
              ))}
            </ul>
          )}
          {!b?.date && !w?.weekOf ? (
            NO_DATA
          ) : (
            <>
              {b?.date ? (
                <div className="news-brief">
                  <div className="pc-h">
                    Today <span className="small muted">{`· Brief written ${fmtDate(b.date)}`}</span>
                    {b.date < dayBefore(today) ? <span className="pill warn">old</span> : null}
                  </div>
                  <div className="nb-cols">
                    <List title="What happened" items={b.summary} />
                    <List title="What to look for" items={b.watch} />
                  </div>
                  <Sources items={b.sources} />
                </div>
              ) : null}
              {w?.weekOf ? (
                <div className="news-brief">
                  <div className="pc-h">{`Week of ${fmtDate(w.weekOf)}`}</div>
                  <div className="nb-cols">
                    <List title="What has happened" items={w.happened} />
                    <List title="What is ahead" items={w.ahead} />
                  </div>
                  <Sources items={w.sources} />
                </div>
              ) : null}
            </>
          )}
        </div>
      ) : null}
    </section>
  );
}
