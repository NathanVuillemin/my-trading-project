// Runs inside a TradingView chart page (browser pane or Chrome, signed in). Reads every Long Position and Short
// Position drawing on the open layout's charts and returns them as JSON for scripts/backtest-import.mjs.
// Drawings belong to the ticker, so every layout with that ticker shows the same ones; the import keeps only
// those inside the session's dates. Entry = the tool's entry, stop = its stop line (stopLevel ticks from entry).
// Paste the whole expression into the page and copy the result.
(() => {
  const api = window.TradingViewApi, out = [];
  for (let i = 0; i < api.chartsCount(); i++) {
    const c = api.chart(i), ext = c.symbolExt?.() || {};
    const tick = ext.minmov && ext.pricescale ? ext.minmov / ext.pricescale : null;
    for (const s of c.getAllShapes()) {
      if (!/^(long|short)_position$/.test(s.name)) continue;
      const sh = c.getShapeById(s.id), pts = sh.getPoints(), pr = sh.getProperties();
      const entry = pts[0]?.price, dir = s.name.startsWith('long') ? 'long' : 'short', sgn = dir === 'long' ? -1 : 1;
      out.push({
        shapeId: s.id, symbol: c.symbol(), resolution: c.resolution(), direction: dir, time: pts[0]?.time, entry,
        stop: tick && pr.stopLevel != null ? +(entry + sgn * pr.stopLevel * tick).toFixed(8) : null,
        target: tick && pr.profitLevel != null ? +(entry - sgn * pr.profitLevel * tick).toFixed(8) : null,
        raw: { points: pts, stopLevel: pr.stopLevel, profitLevel: pr.profitLevel, tick },
      });
    }
  }
  return JSON.stringify(out);
})();
