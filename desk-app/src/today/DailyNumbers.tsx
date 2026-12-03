import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { fmtDate } from '../lib/dates';
import type { Latest, Link as CorrLink } from '../lib/links';
import type { Prices } from '../lib/prices';
import { cotLine, pricedRows, stressRead, type PairLook } from '../lib/today';
import { pctText, pctTone, pxFmt } from './PairsToLook';

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const NO_DATA = <span className="muted">No data yet</span>;
const date = (iso?: string | null) => (iso ? fmtDate(iso.slice(0, 10)) : '');

type Corr = { links?: CorrLink[]; rates?: { nominal?: { y2?: Rate; y10?: Rate } }; vol?: { gauges?: { key: string; value?: number; asOf?: string }[]; term?: { vixOverVix3m?: { value?: number; asOf?: string } } } };
type Rate = { value?: number; chg21bp?: number; asOf?: string };

function Cell({ label, to, href, asOf, dateText, children }: { label: string; to?: string; href?: string; asOf?: string | null; dateText?: string; children: ReactNode }) {
  const body = (
    <>
      <div className="small muted">{label}</div>
      <div>{children}</div>
      <div className="small muted">{dateText ?? (asOf ? date(asOf) : '')}</div>
    </>
  );
  if (to)
    return (
      <Link to={to} className="dn-cell">
        {body}
      </Link>
    );
  if (href)
    return (
      <a href={href} className="dn-cell">
        {body}
      </a>
    );
  return <div className="dn-cell">{body}</div>;
}

const latestCell = (label: string, l: Latest | null | undefined, digits: number) => (
  <Cell key={label} label={label} asOf={l?.asOf}>
    {l ? (
      <>
        {l.value.toFixed(digits)}{' '}
        {l.chg1d == null ? null : (
          <span className={pctTone(l.chg1d)}>{pctText(l.chg1d)}</span>
        )}
      </>
    ) : (
      NO_DATA
    )}
  </Cell>
);

export function DailyNumbers({
  pairs,
  prices,
  correlations,
  scorecard,
  positioning,
  drivers,
  today,
}: {
  pairs: PairLook[];
  prices: Prices | null | undefined;
  correlations: unknown;
  scorecard: unknown;
  positioning: { cotDate?: string } | null;
  drivers: unknown;
  today: string;
}) {
  const c = (isObj(correlations) ? correlations : {}) as Corr;
  const link = (id: string) => c.links?.find((l) => l.id === id);
  const y2 = c.rates?.nominal?.y2;
  const y10 = c.rates?.nominal?.y10;
  const vix = c.vol?.gauges?.find((g) => g.key === 'vix');
  const ratio = c.vol?.term?.vixOverVix3m;
  const priced = pricedRows(scorecard).filter((r) => r.priced12m !== null);
  const cot = cotLine(positioning, today);
  const stress = stressRead(correlations, drivers);
  const rate = (label: string, r?: Rate) => (
    <Cell label={label} asOf={r?.asOf}>
      {r?.value == null ? (
        NO_DATA
      ) : (
        <>
          {`${r.value.toFixed(2)}%`} {r.chg21bp == null ? null : <span className={pctTone(r.chg21bp)}>{`${r.chg21bp > 0 ? '+' : ''}${r.chg21bp}bp 21d`}</span>}
        </>
      )}
    </Cell>
  );
  // Scorecard cell date: when the file was last written, else its Monday.
  const scDate = isObj(scorecard) ? (typeof scorecard.updated === 'string' && scorecard.updated ? scorecard.updated.slice(0, 10) : typeof scorecard.monday === 'string' ? scorecard.monday : null) : null;
  const bp = (n: number) => `${n > 0 ? '+' : ''}${n}bp`;
  const stressDates = (() => {
    const r = stress.ratio?.asOf;
    const h = stress.hy?.asOf;
    if (r && h && r.slice(0, 10) !== h.slice(0, 10)) return `ratio ${date(r)} · HY ${date(h)}`;
    return undefined;
  })();

  return (
    <section className="today-box">
      <div className="pc-h">Daily numbers</div>
      <div className="dn-grid">
        {pairs.map((p) => {
          const st = prices?.pairs[p.pair];
          return (
            <Cell key={p.pair} label={p.pair} asOf={prices ? (prices.closed ? prices.lastClose : prices.quoteTime ? new Date(prices.quoteTime).toISOString() : prices.refAsOf) : null}>
              {st ? (
                <>
                  {pxFmt(p.pair, st.last)} <span className={pctTone(st.dayPct)}>{pctText(st.dayPct)}</span>
                </>
              ) : prices === null ? (
                <span className="muted">prices not reachable</span>
              ) : null}
            </Cell>
          );
        })}
        {latestCell('DXY', link('dxy-us2y')?.lastT, 2)}
        {rate('US 2Y', y2)}
        {rate('US 10Y', y10)}
        <Cell label="VIX" asOf={vix?.asOf}>
          {vix?.value == null ? NO_DATA : vix.value.toFixed(2)}
        </Cell>
        <Cell label="VIX/VIX3M" asOf={ratio?.asOf}>
          {ratio?.value == null ? NO_DATA : ratio.value.toFixed(2)}
        </Cell>
        {latestCell('Gold', link('gold-dxy')?.lastT, 1)}
        {latestCell('Oil', link('usdcad-wti')?.lastD, 2)}
        <Cell label="Priced per bank" href={scorecard && !priced.length ? '../scorecard.html' : undefined} asOf={scorecard && priced.length ? scDate : null}>
          {!scorecard
            ? NO_DATA
            : priced.length
              ? priced.map((r) => `${r.ccy} ${bp(r.priced12m as number)}${r.weekChange === null ? '' : `, wk ${bp(r.weekChange)}`}`).join(' · ')
              : 'not filled'}
        </Cell>
        {cot.fresh ? (
          <Cell label="COT" href="../positioning.html" asOf={cot.date}>
            {`COT ${fmtDate(cot.date)}`}
          </Cell>
        ) : (
          <Cell label="COT" asOf={positioning?.cotDate}>
            {positioning ? cot.text : NO_DATA}
          </Cell>
        )}
        <Cell label="Stress" to="/markets/stress" asOf={stress.ratio?.asOf || stress.hy?.asOf} dateText={stressDates}>
          {stress.word === 'no data yet' ? (
            NO_DATA
          ) : (
            <>
              {stress.word}
              {stress.ratio ? ` · ratio ${stress.ratio.value.toFixed(2)}` : ''}
              {stress.hy ? ` · HY ${stress.hy.value.toFixed(2)}% (${stress.hy.chg4w > 0 ? '+' : stress.hy.chg4w < 0 ? '−' : ''}${Math.abs(stress.hy.chg4w).toFixed(2)}pp 4w)` : ''}
            </>
          )}
        </Cell>
      </div>
    </section>
  );
}
