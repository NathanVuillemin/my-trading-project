import { Link } from 'react-router-dom';
import type { BiasRow } from '../lib/today';

const signed = (n: number) => (n > 0 ? `+${n}` : String(n));
const ageText = (n: number) => (n <= 0 ? 'today' : n === 1 ? '1 day old' : `${n} days old`);

export function MyBiases({ rows }: { rows: BiasRow[] }) {
  return (
    <div className="my-biases">
      {rows.map((r) => {
        const cls = r.score == null || r.score === 0 ? 'muted' : r.score > 0 ? 'bull' : 'bear';
        return (
          <Link key={r.ccy} to={`/book/bias/${r.ccy}`} className="item-row my-bias-row">
            <strong>{r.ccy}</strong>
            {r.score === null ? null : <span className={`score ${cls}`}>{signed(r.score)}</span>}
            {r.age === null ? null : <span className={`pill${r.age > 7 ? ' warn' : ''}`}>{ageText(r.age)}</span>}
            {r.flag === 'no bias' ? (
              <span className="muted">no bias yet</span>
            ) : (
              <>
                <span className={`flag ${r.flag === 'not holding' ? 'warn' : r.flag === 'new data' ? 'accent' : 'muted'}`}>{r.flag}</span>
                {r.detail ? <span className="muted">{r.detail}</span> : null}
              </>
            )}
          </Link>
        );
      })}
    </div>
  );
}
