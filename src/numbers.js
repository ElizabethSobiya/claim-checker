/**
 * Quantity extraction and comparison.
 *
 * A quantity is a value plus a dimension ("30 days" -> 30 duration_days,
 * "$50" -> 50 currency). Two quantities are only ever compared inside the same
 * dimension, so "5 business days" never gets measured against "10 percent".
 */

const WORD_VALUES = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7,
  eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13,
  fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18,
  nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60,
  seventy: 70, eighty: 80, ninety: 90, hundred: 100,
};

/** unit phrase -> [dimension, multiplier applied to the value] */
const UNITS = [
  ['business days', ['duration_days', 1]],
  ['business day', ['duration_days', 1]],
  ['working days', ['duration_days', 1]],
  ['working day', ['duration_days', 1]],
  ['calendar days', ['duration_days', 1]],
  ['calendar day', ['duration_days', 1]],
  ['days', ['duration_days', 1]],
  ['day', ['duration_days', 1]],
  ['weeks', ['duration_days', 7]],
  ['week', ['duration_days', 7]],
  ['months', ['duration_months', 1]],
  ['month', ['duration_months', 1]],
  ['years', ['duration_years', 1]],
  ['year', ['duration_years', 1]],
  ['hours', ['duration_hours', 1]],
  ['hour', ['duration_hours', 1]],
  ['minutes', ['duration_minutes', 1]],
  ['minute', ['duration_minutes', 1]],
  ['percent', ['percent', 1]],
  ['%', ['percent', 1]],
  ['dollars', ['currency', 1]],
  ['dollar', ['currency', 1]],
  ['usd', ['currency', 1]],
];

const NUMBER_PATTERN = `(?:\\d+(?:\\.\\d+)?|${Object.keys(WORD_VALUES).join('|')})`;
const UNIT_PATTERN = UNITS.map(([phrase]) => phrase.replace(/ /g, '\\s+').replace('%', '%')).join('|');
const QUANTITY_RE = new RegExp(
  `(\\$)?\\s*(${NUMBER_PATTERN})\\s*(${UNIT_PATTERN})?`,
  'gi'
);

function unitOf(phrase) {
  const normalised = phrase.toLowerCase().replace(/\s+/g, ' ').trim();
  const hit = UNITS.find(([candidate]) => candidate === normalised);
  return hit ? hit[1] : null;
}

function valueOf(token) {
  const lower = token.toLowerCase();
  return lower in WORD_VALUES ? WORD_VALUES[lower] : Number(lower);
}

/**
 * Pull every quantity out of a piece of text.
 * Bare numbers with no unit get the "count" dimension; callers may ignore those.
 */
export function extractQuantities(text) {
  const found = [];
  for (const match of String(text).matchAll(QUANTITY_RE)) {
    const [raw, dollar, numberToken, unitPhrase] = match;
    const value = valueOf(numberToken);
    if (!Number.isFinite(value)) continue;

    let dimension = 'count';
    let multiplier = 1;
    if (dollar) {
      dimension = 'currency';
    } else if (unitPhrase) {
      const unit = unitOf(unitPhrase);
      if (unit) [dimension, multiplier] = unit;
    }
    found.push({ value: value * multiplier, dimension, raw: raw.trim() });
  }
  return found;
}

/**
 * Compare the quantities in a claim against the quantities in its evidence.
 *
 * A claim quantity is a mismatch only when the evidence mentions the same
 * dimension and none of those values agree. If the evidence says nothing about
 * that dimension we stay silent: a missing number is not a wrong number.
 * Bare counts are skipped because they are too easy to confuse ("24/7", "2 of 3").
 */
export function compareQuantities(claimText, evidenceText) {
  const claimQuantities = extractQuantities(claimText).filter((q) => q.dimension !== 'count');
  const evidenceQuantities = extractQuantities(evidenceText).filter((q) => q.dimension !== 'count');
  const mismatches = [];
  const agreements = [];

  for (const claimQuantity of claimQuantities) {
    const comparable = evidenceQuantities.filter((q) => q.dimension === claimQuantity.dimension);
    if (comparable.length === 0) continue;
    if (comparable.some((q) => q.value === claimQuantity.value)) {
      agreements.push({ claim: claimQuantity, evidence: claimQuantity });
    } else {
      mismatches.push({ claim: claimQuantity, evidence: comparable });
    }
  }
  return { mismatches, agreements };
}
