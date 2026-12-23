import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = (path) => readFileSync(`docs/${path}`, 'utf8');
const features = [...read('SPEC.md').matchAll(/^\| \[(F-\d+)\]\((specs\/[^)]+)\)\s*\|[^|]+\|\s*(✅|🚧)?/gmu)].filter((m) => m[3]);
if (!features.some((m) => m[3] === '✅')) throw new Error('docs/SPEC.md: no released features found');

const expected = new Set();
/** Of features still in development: may have tests, need not yet. */
const optional = new Set();
for (const [, feature, path, state] of features) {
  const criteria = [...read(path).matchAll(/^- (F-\d+-AC\d+)\b/gm)];
  if (!criteria.length) throw new Error(`${path}: no acceptance criteria found`);
  for (const [, id] of criteria) {
    if (!id.startsWith(`${feature}-`)) throw new Error(`${path}: unexpected ${id}`);
    if (expected.has(id) || optional.has(id)) throw new Error(`${path}: duplicate ${id}`);
    (state === '✅' ? expected : optional).add(id);
  }
}

function collect(cli, args) {
  const output = execFileSync(process.execPath, [fileURLToPath(cli), ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
    maxBuffer: 16 * 1024 * 1024,
  });
  return JSON.parse(output);
}

const unit = collect(new URL('vitest.mjs', import.meta.resolve('vitest/package.json')), [
  'list', '--config', 'tests/vitest.config.ts', '--no-staticParse', '--json',
]);
const e2e = collect(import.meta.resolve('@playwright/test/cli'), [
  'test', '-c', 'tests/e2e/playwright.config.ts', '--project=e2e', '--project=guest', '--list', '--reporter=json',
]);

function titles(suite) {
  return [...suite.specs.map((spec) => spec.title), ...(suite.suites ?? []).flatMap(titles)];
}

const names = [...unit.map((test) => test.name), ...e2e.suites.flatMap(titles)];
const actual = new Set(names.flatMap((name) => name.match(/\bF-\d+-AC\d+\b/g) ?? []));
const missing = [...expected].filter((id) => !actual.has(id));
const unknown = [...actual].filter((id) => !expected.has(id) && !optional.has(id));
if (missing.length) console.error('Missing tests:', missing.join(', '));
if (unknown.length) console.error('Unknown test IDs:', unknown.join(', '));
if (missing.length || unknown.length) process.exitCode = 1;
else console.log(`${expected.size} acceptance criteria matched across ${names.length} test names.`);
