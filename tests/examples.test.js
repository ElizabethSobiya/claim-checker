import test from 'node:test';
import assert from 'node:assert/strict';

import { checkAnswer } from '../src/index.js';
import { loadExamples } from '../examples/index.js';

for (const example of loadExamples()) {
  test(`example ${example.name}: ${example.description}`, () => {
    const report = checkAnswer(example);

    for (const [key, value] of Object.entries(example.expect.summary)) {
      assert.equal(report.summary[key], value, `summary.${key}`);
    }

    for (const expected of example.expect.claims) {
      const claim = report.claims.find((candidate) => candidate.text.includes(expected.match));
      assert.ok(claim, `no claim extracted containing "${expected.match}"`);
      assert.equal(claim.verdict, expected.verdict, `verdict for "${expected.match}"`);
      if (expected.offTopic !== undefined) {
        assert.equal(claim.offTopic, expected.offTopic, `offTopic for "${expected.match}"`);
      }
      // Every verdict must come with something a human can check.
      assert.ok(claim.reasoning.length > 0, `reasoning for "${expected.match}"`);
      if (claim.verdict !== 'unsupported') {
        assert.ok(claim.evidence?.text, `evidence for "${expected.match}"`);
      }
    }

    for (const fragment of example.expect.missingRequiredFacts) {
      assert.ok(
        report.missingRequiredFacts.some((fact) => fact.text.includes(fragment)),
        `expected a missing required fact containing "${fragment}"`
      );
    }
    if (example.expect.missingRequiredFacts.length === 0) {
      assert.deepEqual(report.missingRequiredFacts, [], 'expected no missing required facts');
    }
  });
}

test('the mixed example explains both kinds of contradiction', () => {
  const example = loadExamples().find((candidate) => candidate.name === '03-mixed');
  const report = checkAnswer(example);
  const reasons = report.claims.map((claim) => claim.reasoning).join(' ');
  assert.match(reasons, /Numeric mismatch/);
  assert.match(reasons, /Negation mismatch/);
});
