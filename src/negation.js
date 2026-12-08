/**
 * Polarity ("does this sentence assert or deny?") and a small antonym table.
 *
 * Polarity is cue counting, not parsing: an even number of negation cues is
 * positive, an odd number is negative, so "not uncommon" comes out positive.
 */

const CUE_WORDS = [
  'not', 'no', 'never', 'cannot', 'cant', 'wont', 'dont', 'doesnt', 'didnt',
  'isnt', 'arent', 'wasnt', 'werent', 'without', 'unable', 'neither', 'nor',
  'none', 'nothing', 'non', 'ineligible', 'excluded', 'denied', 'refused',
];

/** Phrases that contain a cue word but are not negations. */
const CUE_EXCEPTIONS = [
  'no later than', 'not later than', 'no earlier than', 'not only',
  'no matter', 'no longer than', 'nonetheless', 'no less than', 'no more than',
];

/** Pairs that cannot both be true of the same thing, written as canonical stems. */
const ANTONYMS = [
  ['free', 'fee'],
  ['allow', 'prohibit'],
  ['includ', 'exclud'],
  ['requir', 'optional'],
  ['refund', 'final'],
  ['automatic', 'manual'],
];

function normalise(text) {
  return ` ${String(text).toLowerCase().replace(/[‘’]/g, "'").replace(/'/g, '').replace(/non-/g, 'non ').replace(/[^a-z0-9]+/g, ' ')} `;
}

/**
 * Returns { polarity: 1 | -1, cues: string[] } for a piece of text.
 */
export function polarity(text) {
  let working = normalise(text);
  for (const exception of CUE_EXCEPTIONS) {
    working = working.split(exception.replace(/[^a-z0-9]+/g, ' ')).join(' ');
  }
  const cues = [];
  for (const cue of CUE_WORDS) {
    const matches = working.match(new RegExp(`\\s${cue}\\s`, 'g'));
    if (matches) cues.push(...matches.map(() => cue));
  }
  return { polarity: cues.length % 2 === 0 ? 1 : -1, cues };
}

/**
 * Find antonym pairs where the claim takes one side and the evidence the other,
 * and neither side mentions both words (which would make the pair ambiguous).
 */
export function findAntonymConflicts(claimTokens, evidenceTokens) {
  const conflicts = [];
  for (const [left, right] of ANTONYMS) {
    const claimHasLeft = claimTokens.has(left);
    const claimHasRight = claimTokens.has(right);
    const evidenceHasLeft = evidenceTokens.has(left);
    const evidenceHasRight = evidenceTokens.has(right);
    if (claimHasLeft && evidenceHasRight && !claimHasRight && !evidenceHasLeft) {
      conflicts.push({ claim: left, evidence: right });
    } else if (claimHasRight && evidenceHasLeft && !claimHasLeft && !evidenceHasRight) {
      conflicts.push({ claim: right, evidence: left });
    }
  }
  return conflicts;
}
