// Builds artifacts/backtest-lab/index.html (the Backtesting Lab artifact): page.html with both engines inlined,
// scripts/lib/macro-bt.mjs (macro tests) and scripts/lib/backtest-math.mjs (technical setups).
// Usage: node scripts/build-macro-bt-page.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const lib = (n) => readFileSync(join(root, 'scripts', 'lib', n), 'utf8').replace(/^export /gm, '');
const engine = lib('macro-bt.mjs') + '\n' + lib('backtest-math.mjs');
const page = readFileSync(join(root, 'artifacts', 'backtest-lab', 'page.html'), 'utf8');
if (!page.includes('/*ENGINE*/')) throw new Error('page.html has no /*ENGINE*/ marker');
if (engine.includes('</script')) throw new Error('engine contains </script');
writeFileSync(join(root, 'artifacts', 'backtest-lab', 'index.html'), page.replace('/*ENGINE*/', () => engine));
console.log('wrote artifacts/backtest-lab/index.html');
