import test from 'node:test';
import assert from 'node:assert/strict';

import { checkAnswer } from '../src/index.js';
import { extractClaims } from '../src/claims.js';
import { compareQuantities, extractQuantities } from '../src/numbers.js';
import { polarity } from '../src/negation.js';
import { canonical } from '../src/normalize.js';

const POLICY = [
  'Customers may return any physical product within 30 days of delivery for a full refund.',
  'A receipt is required for all returns.',
  'A restocking fee of 10 percent applies to opened electronics.',
].join('\n');

const verdictFor = (answer) => checkAnswer({ reference: POLICY, answer }).claims[0];

test('quantities carry a dimension and normalise weeks to days', () => {
  assert.deepEqual(extractQuantities('two weeks'), [{ value: 14, dimension: 'duration_days', raw: 'two weeks' }]);
  assert.deepEqual(extractQuantities('$50'), [{ value: 50, dimension: 'currency', raw: '$50' }]);
  assert.equal(extractQuantities('24/7').every((quantity) => quantity.dimension === 'count'), true);
});

test('a number only conflicts within its own dimension', () => {
  const sameDimension = compareQuantities('within 14 days', 'within 30 days of delivery');
  assert.equal(sameDimension.mismatches.length, 1);

  const differentDimension = compareQuantities('a 10 percent fee', 'returns within 30 days');
  assert.equal(differentDimension.mismatches.length, 0, 'percent must not be compared against days');

  const oneOfSeveral = compareQuantities('within 30 days', 'Refunds take 5 business days. Returns within 30 days.');
  assert.equal(oneOfSeveral.mismatches.length, 0, 'agreeing with any same-dimension value is enough');
});

test('polarity counts cues and ignores deadline phrases', () => {
  assert.equal(polarity('A receipt is required').polarity, 1);
  assert.equal(polarity('You do not need a receipt').polarity, -1);
  assert.equal(polarity("Items can't be returned").polarity, -1);
  assert.equal(polarity('Refunds are issued no later than Friday').polarity, 1, '"no later than" is not a negation');
  assert.equal(polarity('Final sale items are non-refundable').polarity, -1);
});

test('the stemmer and synonyms fold obvious variants together', () => {
  assert.equal(canonical('required'), canonical('needs'));
  assert.equal(canonical('shipping'), canonical('shipped'));
  assert.equal(canonical('deliveries'), canonical('delivered'));
  assert.notEqual(canonical('refund'), canonical('receipt'));
});

test('claims split on standalone clauses but not on plain conjunctions', () => {
  assert.equal(extractClaims('Cats and dogs are both covered by the policy.').length, 1);
  assert.equal(
    extractClaims('Returns are free, and we will send a courier to collect the item.').length,
    2
  );
  assert.equal(extractClaims('Thanks for reaching out! Let me know if you have questions.').length, 0,
    'courtesy sentences assert nothing');
});

test('a faithful restatement is supported with evidence', () => {
  const claim = verdictFor('You can return a physical product within 30 days of delivery for a full refund.');
  assert.equal(claim.verdict, 'supported');
  assert.match(claim.evidence.text, /within 30 days/);
});

test('an invented detail is unsupported, not contradicted', () => {
  const claim = verdictFor('We will also send a prepaid courier to collect the item from your home.');
  assert.equal(claim.verdict, 'unsupported');
  assert.equal(claim.offTopic, true);
});

test('a wrong number is contradicted and names both values', () => {
  const claim = verdictFor('You can return a physical product within 14 days of delivery.');
  assert.equal(claim.verdict, 'contradicted');
  assert.match(claim.reasoning, /14 days/);
  assert.match(claim.reasoning, /30 days/);
});

test('a flipped requirement is contradicted', () => {
  const claim = verdictFor('You do not need a receipt for returns.');
  assert.equal(claim.verdict, 'contradicted');
  assert.match(claim.reasoning, /Negation mismatch/);
});

test('a missing required fact is reported even when every claim is supported', () => {
  const report = checkAnswer({
    reference: POLICY,
    answer: 'You can return any physical product within 30 days of delivery for a full refund.',
    requiredFacts: ['A restocking fee of 10 percent applies to opened electronics.'],
  });
  assert.equal(report.summary.unsupported, 0);
  assert.ok(report.missingRequiredFacts.some((fact) => /restocking fee/.test(fact.text)));
});

test('empty input is rejected clearly', () => {
  assert.throws(() => checkAnswer({ reference: '', answer: 'anything' }), /reference/);
  assert.throws(() => checkAnswer({ reference: POLICY, answer: '   ' }), /answer/);
});
