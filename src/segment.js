/**
 * Sentence and clause segmentation. Shared by the reference reader and the
 * claim extractor so both sides are split the same way.
 */

import { contentTokens } from './normalize.js';

const ABBREVIATIONS = /(?:^|\s)(?:e\.g|i\.e|etc|mr|mrs|ms|dr|prof|vs|no|fig|approx|dept|inc|ltd|u\.s|a\.m|p\.m)\.$/i;

/**
 * Split text into sentences, keeping each sentence's offsets in the original string.
 * Newlines are hard boundaries so bullet lists and headings split cleanly.
 */
export function splitSentences(text) {
  const source = String(text);
  const sentences = [];
  let start = 0;

  const push = (end) => {
    const raw = source.slice(start, end);
    const leading = raw.length - raw.trimStart().length;
    const trimmed = raw.trim();
    if (trimmed) {
      sentences.push({ text: trimmed, start: start + leading, end: start + leading + trimmed.length });
    }
    start = end;
  };

  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    if (char === '\n') {
      push(i);
      start = i + 1;
      continue;
    }
    if (char !== '.' && char !== '!' && char !== '?') continue;

    const before = source.slice(start, i + 1);
    const next = source.slice(i + 1, i + 3);
    const isDecimal = char === '.' && /\d$/.test(source[i - 1] ?? '') && /^\d/.test(source[i + 1] ?? '');
    const endsSentence = next === '' || /^\s/.test(next) || /^["')\]]/.test(next);
    if (isDecimal || !endsSentence || ABBREVIATIONS.test(before)) continue;

    push(i + 1);
  }
  push(source.length);

  return sentences.map(stripListMarker).filter((sentence) => sentence.text.length > 0);
}

function stripListMarker(sentence) {
  const match = sentence.text.match(/^(?:[-*••]|\d+[.)])\s+/);
  if (!match) return sentence;
  return {
    text: sentence.text.slice(match[0].length),
    start: sentence.start + match[0].length,
    end: sentence.end,
  };
}

/** A fragment needs at least this many content words to be worth checking. */
export const MIN_CLAIM_CONTENT_TOKENS = 2;

const CLAUSE_BOUNDARY = /;\s+|,\s+(?:and|but|so|or|while|whereas)\s+/g;
const VERB_HINTS = new Set(
  `is are was were be been being am do does did done have has had
   will would shall should can cannot could may might must need needs
   applies apply pays pay charge charges send sends get gets receive receives`.split(/\s+/)
);

function looksLikeClause(text) {
  const words = text.toLowerCase().match(/[a-z]+/g) ?? [];
  const hasVerb = words.some((word) => VERB_HINTS.has(word) || /(?:s|ed|ing)$/.test(word));
  return hasVerb && contentTokens(text).length > MIN_CLAIM_CONTENT_TOKENS;
}

/**
 * Split one sentence into independent clauses, but only where the part after the
 * boundary can stand on its own. "Cats and dogs are covered" stays a single
 * claim; "Returns are free, and we will send a courier" becomes two.
 *
 * The test is asymmetric on purpose: the left side is the main clause and only
 * has to say something ("Returns are free"), while the right side has to look
 * like a sentence in its own right before we treat it as a separate claim.
 */
export function splitClauses(sentence) {
  const parts = [];
  let cursor = 0;
  for (const match of sentence.matchAll(CLAUSE_BOUNDARY)) {
    const left = sentence.slice(cursor, match.index);
    const right = sentence.slice(match.index + match[0].length);
    if (contentTokens(left).length >= MIN_CLAIM_CONTENT_TOKENS && looksLikeClause(right)) {
      parts.push(left);
      cursor = match.index + match[0].length;
    }
  }
  parts.push(sentence.slice(cursor));
  return parts.map((part) => part.trim()).filter(Boolean);
}
