/**
 * The other half of the job: facts the reference marks as required that the
 * answer never mentions. A technically-true answer can still be wrong by omission.
 */

import { contentTokens } from './normalize.js';
import { score } from './verify.js';

/** Sentences that carry one of these read as obligations or conditions. */
const REQUIREMENT_MARKERS = [
  /\bmust\b/i,
  /\brequired?\b/i,
  /\bmandatory\b/i,
  /\bonly if\b/i,
  /\bunless\b/i,
  /\bno later than\b/i,
  /\bcannot\b/i,
  /\bcan't\b/i,
  /\bnot eligible\b/i,
  /\bineligible\b/i,
  /\bfee\b/i,
  /\bcharges?\b/i,
  /\bapplies\b/i,
  /\bwithin \d+\b/i,
  /\bwithin (?:one|two|three|four|five|six|seven|ten|fourteen|thirty)\b/i,
];

/** How many content words a required sentence must share with the answer to be on topic. */
const MIN_SHARED_TOKENS = 2;
/** An explicitly listed required fact counts as mentioned above this coverage. */
const EXPLICIT_COVERAGE = 0.5;

export function isRequirement(text) {
  return REQUIREMENT_MARKERS.some((marker) => marker.test(text));
}

/**
 * @param {object} reference  built by buildReference()
 * @param {string} answer     the full answer text
 * @param {object[]} verdicts claim verdicts, used to skip facts the answer already engages with
 * @param {string[]} explicitRequiredFacts optional caller-supplied required facts
 */
export function findMissingRequiredFacts(reference, answer, verdicts, explicitRequiredFacts = []) {
  const answerTokens = new Set(contentTokens(answer));
  const cited = new Set(verdicts.flatMap((verdict) => verdict.evidence?.units ?? []));
  const missing = [];

  for (const unit of reference.units) {
    if (cited.has(unit.index)) continue; // the answer already addresses this sentence
    if (!isRequirement(unit.text)) continue;
    const shared = [...unit.tokens].filter((token) => answerTokens.has(token));
    if (shared.length < MIN_SHARED_TOKENS) continue; // off topic for this answer
    missing.push({
      text: unit.text,
      unit: unit.index,
      offsets: { start: unit.start, end: unit.end },
      sharedTerms: shared,
      reason: `The reference states a requirement on ${shared.slice(0, 4).join(', ')} that the answer never mentions.`,
    });
  }

  for (const fact of explicitRequiredFacts) {
    const tokens = new Set(contentTokens(fact));
    const { coverage } = score(tokens, answerTokens, reference.idf);
    if (coverage < EXPLICIT_COVERAGE) {
      missing.push({
        text: fact,
        unit: null,
        offsets: null,
        sharedTerms: [],
        reason: `Caller-supplied required fact is only ${Math.round(coverage * 100)}% present in the answer.`,
      });
    }
  }

  return missing;
}
