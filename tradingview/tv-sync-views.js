// Browser snippet: run in a TradingView chart tab (built-in browser pane, signed in) with the pair's
// layout open. Writes the view text into every "Analyst Views" instance of the layout.
// Get the text with: node scripts/chart-views.mjs EURUSD
// Usage in the page: syncViews(text) -> {charts: [{chart, resolution, instances, table}], saved}
// The table shows on the weekly chart only (input in_2); the other charts draw the lines without it.
// Changing an input needs no script version bump, so charts never have to re-add the indicator.
async function syncViews(text, tableResolution = '1W') {
  const api = window.TradingViewApi;
  const charts = [];
  for (let i = 0; i < api.chartsCount(); i++) {
    const c = api.chart(i);
    const table = c.resolution() === tableResolution;
    let n = 0;
    for (const s of c.getAllStudies().filter((x) => x.name === 'Analyst Views')) {
      c.getStudyById(s.id).setInputValues([
        { id: 'in_0', value: text },
        { id: 'in_2', value: table },
      ]);
      n += 1;
    }
    charts.push({ chart: i, resolution: c.resolution(), instances: n, table });
  }
  await new Promise((r) => setTimeout(r, 2500));
  const label = (b) => b.getAttribute('aria-label') || '';
  const save = [...document.querySelectorAll('button')].find((b) => /Save all charts/.test(label(b)));
  if (save) save.click();
  await new Promise((r) => setTimeout(r, 3000));
  const saved = [...document.querySelectorAll('button')].some((b) => label(b) === 'All changes saved');
  return { charts, saved };
}
