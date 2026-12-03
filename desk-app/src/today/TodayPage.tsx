import { useEffect, useState } from 'react';
import { Shell } from '../shell/Shell';
import { ymd } from '../lib/dates';
import { useData } from '../lib/useData';
import { loadPrices, type Prices } from '../lib/prices';
import { currentMonday } from '../lib/week';
import { biasRows, lastSession, overnight, pairsToLook } from '../lib/today';
import type { Bias, BiasFile, Checklist } from '../lib/bias';
import type { CountryReads, Link as CorrLink } from '../lib/links';
import { OvernightBar, type News } from './OvernightBar';
import { BiasFreshness, MyBiases } from './MyBiases';
import { PairsToLook } from './PairsToLook';
import { DailyNumbers } from './DailyNumbers';

const FILES = ['biases', 'bias-checklist', 'correlations', 'country-reads', 'scorecard-index', 'news', 'positioning', 'drivers'];
const OPTIONAL = ['news', 'positioning', 'drivers', 'country-reads'];

export function TodayPage() {
  const main = useData(FILES, OPTIONAL);
  const monday = currentMonday(main.data['scorecard-index'] as { weeks: { monday: string }[] } | null);
  const week = monday ? `scorecard-${monday}` : '';
  const sc = useData(week ? [week] : [], week ? [week] : []);
  // undefined while the first load runs; null once it failed.
  const [prices, setPrices] = useState<Prices | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    const tick = () =>
      loadPrices()
        .then((p) => live && setPrices(p))
        .catch(() => live && setPrices(null));
    tick();
    const id = setInterval(tick, 60000);
    return () => {
      live = false;
      clearInterval(id);
    };
  }, []);

  const d = main.data;
  const biases: Bias[] = (d.biases as BiasFile | null)?.biases ?? [];
  const scorecard = (week && sc.data[week]) || null;
  const correlations = d.correlations as { links?: CorrLink[]; asOf?: string } | null;
  const reads = (d['country-reads'] as CountryReads | null) ?? null;
  const checklist = (d['bias-checklist'] as Checklist | null) ?? null;
  const today = ymd();
  const since = lastSession(new Date());
  const pairs = d.biases ? pairsToLook(biases, scorecard) : [];

  return (
    <Shell>
      <main className="today">
        {main.loading ? (
          <p className="muted">Loading</p>
        ) : (
          <>
            <OvernightBar overnight={overnight(reads, biases, since)} reads={reads} news={(d.news as News) ?? null} since={since} today={today} />
            <div className="today-grid">
              <PairsToLook pairs={pairs} prices={prices} />
              <section className="today-box">
                <div className="pc-h">
                  My biases <BiasFreshness links={correlations?.asOf} prints={reads?.updated} today={today} />
                </div>
                {d.biases ? (
                  <MyBiases rows={biasRows(biases, checklist, correlations?.links ?? [], reads, today, since)} />
                ) : (
                  <div className="muted">No data yet</div>
                )}
              </section>
            </div>
            <DailyNumbers
              pairs={pairs}
              prices={prices}
              correlations={correlations}
              scorecard={scorecard}
              positioning={d.positioning as { cotDate?: string } | null}
              drivers={d.drivers}
              today={today}
            />
            <p className="small">
              <a href="../index.html">Daily note (current desk)</a>
            </p>
          </>
        )}
      </main>
    </Shell>
  );
}
