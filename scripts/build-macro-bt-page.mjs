// Builds artifacts/macro-backtest/index.html: page.html with the engine (scripts/lib/macro-bt.mjs) inlined.
// Usage: node scripts/build-macro-bt-page.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const engine = readFileSync(join(root, 'scripts', 'lib', 'macro-bt.mjs'), 'utf8').replace(/^export /gm, '');
const page = readFileSync(join(root, 'artifacts', 'macro-backtest', 'page.html'), 'utf8');
if (!page.includes('/*ENGINE*/')) throw new Error('page.html has no /*ENGINE*/ marker');
if (engine.includes('</script')) throw new Error('engine contains </script');
writeFileSync(join(root, 'artifacts', 'macro-backtest', 'index.html'), page.replace('/*ENGINE*/', () => engine));
console.log('wrote artifacts/macro-backtest/index.html');
