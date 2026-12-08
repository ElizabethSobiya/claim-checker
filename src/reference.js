/**
 * Reads the reference document into indexed units.
 *
 * A unit is one sentence. Candidates for matching are the units plus every pair
 * of neighbouring units, because policies routinely spread one fact across two
 * sentences ("Returns are accepted within 30 days. A receipt is required.").
 */

import { buildIdf, contentTokens } from './normalize.js';
import { splitSentences } from './segment.js';

export function buildReference(text) {
  const sentences = splitSentences(text);
  const units = sentences
    .map((sentence, index) => ({
      index,
      text: sentence.text,
      start: sentence.start,
      end: sentence.end,
      tokens: new Set(contentTokens(sentence.text)),
    }))
    .filter((unit) => unit.tokens.size > 0)
    .map((unit, index) => ({ ...unit, index }));

  const idf = buildIdf(units.map((unit) => unit.tokens));

  const candidates = units.map((unit) => ({
    units: [unit.index],
    text: unit.text,
    tokens: unit.tokens,
    start: unit.start,
    end: unit.end,
  }));
  for (let i = 0; i + 1 < units.length; i += 1) {
    const [left, right] = [units[i], units[i + 1]];
    candidates.push({
      units: [left.index, right.index],
      text: `${left.text} ${right.text}`,
      tokens: new Set([...left.tokens, ...right.tokens]),
      start: left.start,
      end: right.end,
    });
  }

  const documentTokens = new Set(units.flatMap((unit) => [...unit.tokens]));

  return { text: String(text), units, candidates, idf, documentTokens };
}
