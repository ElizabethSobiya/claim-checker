/** Loader for the bundled example cases, shared by the CLI and the tests. */

import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

export function listExamples() {
  return readdirSync(here)
    .filter((file) => file.endsWith('.json'))
    .sort()
    .map((file) => file.replace(/\.json$/, ''));
}

export function loadExample(name) {
  return JSON.parse(readFileSync(join(here, `${name}.json`), 'utf8'));
}

export function loadExamples() {
  return listExamples().map(loadExample);
}
