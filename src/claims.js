/**
 * Turn an AI answer into a list of checkable claims.
 *
 * The rules are intentionally shallow: sentences, then clause splits where both
 * halves stand alone, then drop the sentences that assert nothing.
 */

import { contentTokens } from './normalize.js';
import { splitSentences, splitClauses, MIN_CLAIM_CONTENT_TOKENS } from './segment.js';

const DISCOURSE_PREFIX = /^(?:yes|no|sure|certainly|absolutely|of course|great question|happy to help|thanks|thank you|hi|hello|hey|unfortunately|however)\b[,:!.\s]+/i;

const NON_CLAIM = [
  /^(?:let me know|i hope|hope (?:this|that)|feel free|please let|please reach|if you have any|anything else|is there anything)/i,
  /^(?:thanks|thank you|best|regards|sincerely|cheers)\b/i,
];

function stripPrefix(text) {
  let result = text;
  for (let i = 0; i < 2; i += 1) {
    const stripped = result.replace(DISCOURSE_PREFIX, '');
    if (stripped === result) break;
    result = stripped;
  }
  return result.trim();
}

function isAssertion(text) {
  if (text.endsWith('?')) return false;
  if (NON_CLAIM.some((pattern) => pattern.test(text))) return false;
  return contentTokens(text).length >= MIN_CLAIM_CONTENT_TOKENS;
}

/**
 * @param {string} answer
 * @returns {{id: number, text: string, start: number, end: number}[]}
 */
export function extractClaims(answer) {
  const source = String(answer);
  const claims = [];
  let cursor = 0;

  for (const sentence of splitSentences(source)) {
    for (const clause of splitClauses(sentence.text)) {
      const text = stripPrefix(clause);
      if (!text) continue;
      const start = source.indexOf(text, Math.max(cursor, sentence.start - 1));
      if (start >= 0) cursor = start + text.length;
      if (!isAssertion(text)) continue;
      claims.push({
        id: claims.length + 1,
        text,
        start: start >= 0 ? start : sentence.start,
        end: start >= 0 ? start + text.length : sentence.end,
      });
    }
  }
  return claims;
}
