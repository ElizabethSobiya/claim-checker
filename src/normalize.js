/**
 * Tokenisation, a light stemmer, a small synonym table and IDF weighting.
 * Everything here is deterministic and dependency free.
 */

export const STOPWORDS = new Set(
  `a an the and or but if then than that this these those
   of in on at to from by for with without into onto over under about as
   is are was were be been being am do does did done have has had having
   will would shall should can could may might must ought
   i you he she it we they me him her us them
   my your his its our their mine yours theirs
   there here what which who whom whose when where why how
   all any both each few more most other others some such only own same
   so too very just also however therefore
   not no nor none cannot nothing never
   please thanks thank hi hello hey regards sincerely
   yes yeah sure certainly absolutely course unfortunately
   once again still even ever per up out off down back
   go goes going went get gets got getting put puts
   s t re ve ll d m n
   youll youve youre youd ill ive im id well weve were wed theyll theyve theyre theyd
   itll thats theres heres whats dont doesnt didnt cant cannot wont wouldnt
   shouldnt couldnt isnt arent wasnt werent hasnt havent hadnt`.split(/\s+/)
);

/** Words that mean the same thing for our purposes, keyed by stem. */
const SYNONYMS = new Map(Object.entries({
  need: 'requir', requir: 'requir', mandatory: 'requir', obligatory: 'requir', oblig: 'requir',
  fee: 'fee', charg: 'fee', cost: 'fee', surcharg: 'fee',
  refund: 'refund', refundabl: 'refund', reimburs: 'refund',
  free: 'free', complimentary: 'free', gratis: 'free',
  allow: 'allow', permit: 'allow', eligibl: 'allow',
  prohibit: 'prohibit', forbid: 'prohibit', ban: 'prohibit', disallow: 'prohibit',
  purchas: 'purchas', buy: 'purchas', bought: 'purchas',
  delivery: 'deliver', deliveri: 'deliver',
  ship: 'ship', postag: 'ship', freight: 'ship',
  exchang: 'exchang', swap: 'exchang',
  receipt: 'receipt', invoic: 'receipt',
  customer: 'customer', custom: 'customer', client: 'customer', buyer: 'customer',
}));

/**
 * Split text into lowercase word and number tokens.
 * Hyphenated words are split into parts ("non-refundable" -> "non", "refundable").
 */
export function tokenize(text) {
  return String(text)
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/'/g, '')
    .match(/[a-z]+|\d+(?:\.\d+)?/g) ?? [];
}

/** A deliberately small suffix stripper. Approximate, but consistent on both sides. */
export function stem(word) {
  if (/^\d/.test(word)) return word;
  let s = word;
  let stripped = false;
  if (s.length > 4 && s.endsWith('ies')) { s = s.slice(0, -3) + 'y'; stripped = true; }
  else if (s.length > 4 && /(sses|xes|ches|shes|ses)$/.test(s)) { s = s.slice(0, -2); stripped = true; }
  else if (s.length > 3 && /[^su]s$/.test(s)) { s = s.slice(0, -1); stripped = true; }
  if (s.length > 5 && s.endsWith('ing')) { s = s.slice(0, -3); stripped = true; }
  else if (s.length > 4 && s.endsWith('ed')) { s = s.slice(0, -2); stripped = true; }
  if (s.length > 4 && s.endsWith('e')) { s = s.slice(0, -1); stripped = true; }
  // "shipping"/"shipped" -> "ship", but leave untouched words like "app" alone.
  if (stripped && /([bcdfgkmnprtz])\1$/.test(s)) s = s.slice(0, -1);
  return s;
}

export function canonical(word) {
  const s = stem(word);
  return SYNONYMS.get(s) ?? s;
}

export function isNumberToken(token) {
  return /^\d/.test(token);
}

/** Content tokens: stopwords removed, stemmed, synonyms folded. Order preserved. */
export function contentTokens(text) {
  const out = [];
  for (const raw of tokenize(text)) {
    if (STOPWORDS.has(raw)) continue;
    const token = canonical(raw);
    if (!token || STOPWORDS.has(token)) continue;
    out.push(token);
  }
  return out;
}

export function tokenSet(text) {
  return new Set(contentTokens(text));
}

/**
 * Build an IDF table over reference units. Tokens absent from the document get
 * the weight they would have at df = 0, i.e. the highest weight in the table,
 * so unseen words count heavily against a claim.
 */
export function buildIdf(unitTokenSets) {
  const n = Math.max(unitTokenSets.length, 1);
  const df = new Map();
  for (const set of unitTokenSets) {
    for (const token of set) df.set(token, (df.get(token) ?? 0) + 1);
  }
  const weight = (token) => Math.log(1 + n / (1 + (df.get(token) ?? 0)));
  return { n, df, weight, unseenWeight: Math.log(1 + n) };
}
