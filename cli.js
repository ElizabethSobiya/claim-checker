#!/usr/bin/env node
/**
 * CLI wrapper around checkAnswer().
 *
 *   node cli.js --example all
 *   node cli.js --example 03-mixed --json
 *   node cli.js --ref policy.txt --answer answer.txt
 *   node cli.js --ref policy.txt            (answer on stdin)
 *   node cli.js --ref-text "..." --answer-text "..."
 */

import { readFileSync } from 'node:fs';
import { checkAnswer } from './src/index.js';
import { listExamples, loadExample } from './examples/index.js';

const USAGE = `claim-checker — check an AI answer against a reference document

  node cli.js --ref <file> --answer <file> [--json] [--strict]
  node cli.js --ref <file>                       answer read from stdin
  node cli.js --ref-text "<text>" --answer-text "<text>"
  node cli.js --example <name|all>               bundled cases: ${listExamples().join(', ')}

Options
  --json     print the raw report as JSON
  --strict   exit 1 unless every claim is supported
`;

function parseArgs(argv) {
  const options = { json: false, strict: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--json') options.json = true;
    else if (arg === '--strict') options.strict = true;
    else if (arg === '--help' || arg === '-h') options.help = true;
    else if (arg.startsWith('--')) options[arg.slice(2)] = argv[++i];
    else throw new Error(`Unexpected argument: ${arg}`);
  }
  return options;
}

function readStdin() {
  try {
    return readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

const SYMBOLS = { supported: '✓', unsupported: '?', contradicted: '✗' };

function printReport(report, title) {
  const { summary } = report;
  if (title) console.log(`\n${'─'.repeat(72)}\n${title}`);
  console.log(
    `${summary.claims} claim(s) checked against ${summary.referenceUnits} reference sentence(s): ` +
    `${summary.supported} supported, ${summary.contradicted} contradicted, ${summary.unsupported} unsupported.`
  );

  for (const claim of report.claims) {
    const flag = claim.offTopic ? ', off-topic' : '';
    console.log(`\n  ${SYMBOLS[claim.verdict]} [${claim.verdict.toUpperCase()}${flag}] ${claim.text}`);
    console.log(`     why      ${claim.reasoning}`);
    if (claim.evidence) {
      const label = claim.verdict === 'unsupported' ? 'closest ' : 'evidence';
      console.log(`     ${label} "${claim.evidence.text}"`);
    }
    console.log(`     score    coverage ${claim.coverage}, unseen wording ${claim.novelty}, confidence ${claim.confidence}`);
  }

  if (report.missingRequiredFacts.length > 0) {
    console.log('\n  Required facts the answer leaves out:');
    for (const fact of report.missingRequiredFacts) {
      console.log(`     - "${fact.text}"`);
      console.log(`       ${fact.reason}`);
    }
  }

  console.log(`\n  Overall: ${summary.verdict}`);
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help || process.argv.length === 2) {
    console.log(USAGE);
    return 0;
  }

  const cases = [];
  if (options.example) {
    const names = options.example === 'all' ? listExamples() : [options.example];
    for (const name of names) {
      const example = loadExample(name);
      cases.push({ title: `${name} — ${example.description}`, input: example });
    }
  } else {
    const reference = options['ref-text'] ?? (options.ref ? readFileSync(options.ref, 'utf8') : '');
    const answer = options['answer-text']
      ?? (options.answer ? readFileSync(options.answer, 'utf8') : readStdin());
    if (!reference.trim() || !answer.trim()) {
      console.error('Need a reference and an answer. See --help.');
      return 2;
    }
    cases.push({ title: null, input: { reference, answer } });
  }

  const reports = cases.map(({ title, input }) => ({ title, report: checkAnswer(input) }));

  if (options.json) {
    const payload = reports.length === 1 ? reports[0].report : reports;
    console.log(JSON.stringify(payload, null, 2));
  } else {
    for (const { title, report } of reports) printReport(report, title);
  }

  const clean = reports.every(({ report }) => report.summary.verdict === 'fully-supported');
  return options.strict && !clean ? 1 : 0;
}

try {
  process.exit(main());
} catch (error) {
  console.error(`Error: ${error.message}`);
  process.exit(2);
}
