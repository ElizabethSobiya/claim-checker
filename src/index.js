/**
 * Public entry point.
 *
 *   import { checkAnswer } from './src/index.js';
 *   const report = checkAnswer({ reference, answer });
 */

import { extractClaims } from './claims.js';
import { buildReference } from './reference.js';
import { verifyClaim, config } from './verify.js';
import { findMissingRequiredFacts } from './coverage.js';

export { config };

/**
 * @param {{reference: string, answer: string, requiredFacts?: string[]}} input
 * @returns {{claims: object[], missingRequiredFacts: object[], summary: object}}
 */
export function checkAnswer({ reference, answer, requiredFacts = [] }) {
  if (typeof reference !== 'string' || reference.trim() === '') {
    throw new TypeError('checkAnswer: `reference` must be a non-empty string.');
  }
  if (typeof answer !== 'string' || answer.trim() === '') {
    throw new TypeError('checkAnswer: `answer` must be a non-empty string.');
  }

  const builtReference = buildReference(reference);
  const claims = extractClaims(answer).map((claim) => verifyClaim(claim, builtReference));
  const missingRequiredFacts = findMissingRequiredFacts(builtReference, answer, claims, requiredFacts);

  const count = (verdict) => claims.filter((claim) => claim.verdict === verdict).length;
  const summary = {
    claims: claims.length,
    supported: count('supported'),
    unsupported: count('unsupported'),
    contradicted: count('contradicted'),
    offTopic: claims.filter((claim) => claim.offTopic).length,
    missingRequiredFacts: missingRequiredFacts.length,
    referenceUnits: builtReference.units.length,
  };
  summary.verdict =
    summary.contradicted > 0 ? 'contradicts-reference'
      : summary.unsupported > 0 || summary.missingRequiredFacts > 0 ? 'needs-review'
        : 'fully-supported';

  return { claims, missingRequiredFacts, summary };
}
