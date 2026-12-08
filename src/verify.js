/**
 * The verdict logic: match one claim against the reference, then look for
 * conflicts in the best-matching evidence.
 */

import { contentTokens, isNumberToken } from './normalize.js';
import { compareQuantities } from './numbers.js';
import { findAntonymConflicts, polarity } from './negation.js';

/** Every threshold in one place so they can be seen and tuned together. */
export const config = {
  /** Minimum share of a claim's weight that must appear in the evidence to call it supported. */
  supportCoverage: 0.5,
  /** Minimum coverage before we trust the evidence enough to call a contradiction. */
  conflictCoverage: 0.45,
  /** Maximum share of a claim's weight that may be words absent from the whole document. */
  maxNovelty: 0.3,
  /** Below this coverage against the whole document, a claim is flagged off topic. */
  offTopicCoverage: 0.15,
  /** A token appearing in at most this many units counts as distinctive. */
  distinctiveDf: 2,
  /** Distinctive tokens shared with a sentence that also licence a conflict check. */
  minDistinctiveShared: 2,
};

/** How much of `claimTokens` (IDF weighted) is present in `evidenceTokens`. */
export function score(claimTokens, evidenceTokens, idf) {
  let total = 0;
  let found = 0;
  const matched = [];
  const missing = [];
  for (const token of claimTokens) {
    const weight = idf.weight(token);
    total += weight;
    if (evidenceTokens.has(token)) {
      found += weight;
      matched.push(token);
    } else {
      missing.push(token);
    }
  }
  return { coverage: total === 0 ? 0 : found / total, matched, missing, total };
}

/** Share of a claim's weight made up of words that appear nowhere in the document. */
function novelty(claimTokens, documentTokens, idf) {
  let total = 0;
  let unseen = 0;
  const words = [];
  for (const token of claimTokens) {
    if (isNumberToken(token)) continue; // numbers are judged by compareQuantities
    const weight = idf.weight(token);
    total += weight;
    if (!documentTokens.has(token)) {
      unseen += weight;
      words.push(token);
    }
  }
  return { ratio: total === 0 ? 0 : unseen / total, words };
}

function bestCandidate(claimTokens, reference) {
  let best = null;
  for (const candidate of reference.candidates) {
    const result = score(claimTokens, candidate.tokens, reference.idf);
    if (!best || result.coverage > best.coverage + 1e-9) best = { ...result, candidate };
  }
  return best;
}

/** Within the chosen evidence, the single sentence that matches the claim best. */
function bestUnit(claimTokens, evidenceUnits, reference) {
  let best = null;
  for (const index of evidenceUnits) {
    const unit = reference.units[index];
    const result = score(claimTokens, unit.tokens, reference.idf);
    if (!best || result.coverage > best.coverage) best = { unit, ...result };
  }
  return best;
}

function listTerms(tokens) {
  return tokens.slice(0, 6).join(', ');
}

/**
 * @returns a verdict object for one claim.
 */
export function verifyClaim(claim, reference) {
  const claimTokens = new Set(contentTokens(claim.text));
  const documentMatch = score(claimTokens, reference.documentTokens, reference.idf);
  const best = bestCandidate(claimTokens, reference);
  const novel = novelty(claimTokens, reference.documentTokens, reference.idf);

  const base = {
    id: claim.id,
    text: claim.text,
    offsets: { start: claim.start, end: claim.end },
    coverage: round(best?.coverage ?? 0),
    documentCoverage: round(documentMatch.coverage),
    novelty: round(novel.ratio),
    matchedTerms: best ? best.matched : [],
    missingTerms: best ? best.missing : [],
    offTopic: documentMatch.coverage < config.offTopicCoverage,
    evidence: null,
    reasoning: '',
  };

  if (!best || claimTokens.size === 0) {
    return { ...base, verdict: 'unsupported', confidence: 0.5, reasoning: 'The reference document is empty.' };
  }

  const evidence = {
    text: best.candidate.text,
    units: best.candidate.units,
    offsets: { start: best.candidate.start, end: best.candidate.end },
  };

  const focus = bestUnit(claimTokens, best.candidate.units, reference);
  const distinctive = focus.matched.filter(
    (token) => (reference.idf.df.get(token) ?? 0) <= config.distinctiveDf
  );

  // Conflicts are only trusted once the evidence clearly talks about the same thing:
  // either most of the claim is covered, or the two share several rare words
  // (which is what happens when an answer negates a specific requirement and then
  // adds unrelated detail: "you do NOT need a receipt if you paid by card").
  const sameSubject =
    best.coverage >= config.conflictCoverage || distinctive.length >= config.minDistinctiveShared;

  if (sameSubject) {
    const { mismatches } = compareQuantities(claim.text, best.candidate.text);
    if (mismatches.length > 0) {
      const [first] = mismatches;
      const expected = first.evidence.map((q) => q.raw).join(' / ');
      return {
        ...base,
        verdict: 'contradicted',
        confidence: round(best.coverage),
        evidence,
        reasoning: `Numeric mismatch: the answer says "${first.claim.raw}" but the reference says "${expected}" (matched on ${listTerms(best.matched)}).`,
      };
    }

    const claimPolarity = polarity(claim.text);
    const evidencePolarity = polarity(focus.unit.text);
    if (claimPolarity.polarity !== evidencePolarity.polarity && distinctive.length > 0) {
      const negatedSide = claimPolarity.polarity === -1 ? 'answer' : 'reference';
      const cues = (claimPolarity.polarity === -1 ? claimPolarity : evidencePolarity).cues.join(', ');
      return {
        ...base,
        verdict: 'contradicted',
        confidence: round(best.coverage),
        evidence,
        reasoning: `Negation mismatch on "${listTerms(distinctive)}": the ${negatedSide} negates it ("${cues}") while the other side asserts it.`,
      };
    }

    const antonyms = findAntonymConflicts(claimTokens, focus.unit.tokens);
    if (antonyms.length > 0) {
      const [first] = antonyms;
      return {
        ...base,
        verdict: 'contradicted',
        confidence: round(best.coverage),
        evidence,
        reasoning: `Opposite terms: the answer says "${first.claim}" where the reference says "${first.evidence}".`,
      };
    }
  }

  if (best.coverage >= config.supportCoverage && novel.ratio <= config.maxNovelty) {
    return {
      ...base,
      verdict: 'supported',
      confidence: round(best.coverage),
      evidence,
      reasoning: `Matched on ${listTerms(best.matched)}${best.missing.length ? ` (unmatched: ${listTerms(best.missing)})` : ''}.`,
    };
  }

  const reasons = [];
  if (base.offTopic) reasons.push('the claim shares almost no vocabulary with the reference');
  if (novel.ratio > config.maxNovelty) reasons.push(`it adds details the document never mentions (${listTerms(novel.words)})`);
  if (best.coverage < config.supportCoverage) reasons.push(`the closest sentence only covers ${Math.round(best.coverage * 100)}% of it`);

  return {
    ...base,
    verdict: 'unsupported',
    confidence: round(1 - best.coverage),
    evidence: best.coverage > 0 ? evidence : null,
    reasoning: `No support found: ${reasons.join('; ')}.`,
  };
}

function round(value) {
  return Math.round(value * 100) / 100;
}
