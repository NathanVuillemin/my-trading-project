import { Link } from 'react-router-dom';
import { fmtDate } from '../lib/dates';
import type { Prices } from '../lib/prices';
import type { PairLook } from '../lib/today';

const signed = (n: number) => (n > 0 ? `+${n}` : String(n));
export const pxFmt = (pair: string, v: number) => v.toFixed(pair.endsWith('JPY') ? 3 : 5);
export const pctText = (n: number) => `${n > 0.004 ? '+' : ''}${n.toFixed(2)}%`;
export const pctTone = (n: number) => (n > 0.004 ? 'bull' : n < -0.004 ? 'bear' : 'muted');
const FROM = { gap: 'score gap', scorecard: "this week's scorecard" } as const;

/** Honest price status, after v1 priceAge. Undefined = still loading. */
export function PriceAge({ prices }: { prices: Prices | null | undefined }) {
  if (prices === undefined) return null;
  if (!prices) return <span className="pill warn">prices not reachable</span>;
  const stale = prices.refStale ? <span className="pill warn">day change approximate</span> : null;
  if (prices.closed) return <span className="pill">{`FX closed · prices at ${fmtDate(prices.lastClose)} close`}</span>;
  if (!prices.quoteTime) {
    const t = new Date(prices.refAsOf).toLocaleString(undefined, { weekday: 'short', hour: '2-digit', minute: '2-digit' });
    return (
      <>
        <span className="pill warn">{`live quotes unreachable · prices from ${t}`}</span>
        {stale}
      </>
    );
  }
  const min = Math.max(0, Math.round((Date.now() - prices.quoteTime) / 60000));
  return (
    <>
      <span className={min > 5 ? 'pill warn' : 'pill'}>{min < 1 ? 'quotes just now' : `quotes ${min} min ago`}</span>
      {stale}
    </>
  );
}

export function PairsToLook({ pairs, prices }: { pairs: PairLook[]; prices: Prices | null | undefined }) {
  return (
    <section className="today-box">
      <div className="pc-h">
        Pairs to look at <PriceAge prices={prices} />
      </div>
      {pairs.length === 0 ? (
        <div className="muted">No data yet</div>
      ) : (
        pairs.map((p) => {
          const st = prices?.pairs[p.pair];
          return (
            <Link key={p.pair} to={`/book/bias/${p.pair}`} className="item-row pair-look">
              <strong>{p.pair}</strong>
              <span className={`pill ${p.dir === 'LONG' ? 'bullish' : 'bearish'}`}>{p.dir}</span>
              <span>{`gap ${signed(p.gap)}`}</span>
              <span className="small muted">{p.from.map((f) => FROM[f]).join(' + ')}</span>
              {st ? (
                <span className="pair-px">
                  {pxFmt(p.pair, st.last)} <span className={pctTone(st.dayPct)}>{pctText(st.dayPct)}</span>
                </span>
              ) : prices === null ? (
                <span className="small muted">prices not reachable</span>
              ) : null}
            </Link>
          );
        })
      )}
    </section>
  );
}
