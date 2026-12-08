# claim-checker

Checks an AI-generated answer against the reference document it was supposed to come from,
one claim at a time, and says which parts the document **supports**, which it does **not
support**, and which it **contradicts** — with the sentence it used as evidence and a
reason a human can audit.

Deterministic, no API keys, no model downloads, **zero dependencies**. Node 18+.

## Run it

```bash
npm test                      # the three example cases + unit tests (the one command)
npm start                     # pretty report for all three bundled examples
node cli.js --example 03-mixed
node cli.js --ref policy.txt --answer answer.txt
node cli.js --ref policy.txt --answer answer.txt --json
cat answer.txt | node cli.js --ref policy.txt --strict   # exit 1 unless fully supported
```

As a library:

```js
import { checkAnswer } from './src/index.js';

const report = checkAnswer({ reference, answer, requiredFacts: [] });
// report.claims[]            -> { text, verdict, confidence, evidence, reasoning, offTopic, ... }
// report.missingRequiredFacts -> required facts the answer never mentions
// report.summary              -> counts + overall verdict
```

Sample output (`node cli.js --example 03-mixed`, trimmed):

```
  ✓ [SUPPORTED] you can return the item for a full refund
     why      Matched on return, full, refund (unmatched: item).
     evidence "Customers may return any physical product within 30 days of delivery for a full refund."

  ✗ [CONTRADICTED] you must do it within 14 days of delivery.
     why      Numeric mismatch: the answer says "14 days" but the reference says "30 days".

  ✗ [CONTRADICTED] You do not need a receipt if you paid by card.
     why      Negation mismatch on "requir, receipt": the answer negates it ("not") while the other side asserts it.

  ? [UNSUPPORTED, off-topic] Our mobile app also lets you track your order on a live map.
     why      No support found: the claim shares almost no vocabulary with the reference ...
```

## Approach

```
reference ──► sentences ──► token sets + IDF ──┐
                                               ├──► score each claim vs. every candidate
answer ─────► claims ──────────────────────────┘        │
                                                        ├─► conflict checks ─► verdict + evidence
                                                        └─► required facts the answer skipped
```

**1. Claim extraction** (`src/claims.js`, `src/segment.js`) — split the answer into sentences
(abbreviation- and decimal-aware), then split a sentence further at `;` / `, and` / `, but` /
`, so` only when the part after the boundary can stand as its own sentence. Drop questions,
greetings and sign-offs; strip leading "Yes," / "Unfortunately," so they do not pollute the
vocabulary. `"Cats and dogs are covered"` stays one claim; `"Returns are free, and we will send
a courier"` becomes two.

**2. Reference index** (`src/reference.js`) — one unit per sentence, plus every pair of
neighbouring sentences as a candidate, because policies routinely split one fact across two
sentences. Each unit becomes a set of canonical tokens, and the document gives an IDF table so
rare words ("restocking", "receipt") weigh more than common ones ("return", "item"). Words that
appear nowhere in the document get the highest weight, so invented detail counts heavily
against a claim.

**3. Matching** (`src/verify.js`) — for each claim, pick the candidate with the highest
**coverage**: the IDF-weighted share of the claim's own words that the candidate accounts for.
Two more numbers come out of the same pass:

- **novelty** — the share of the claim's weight made of words absent from the entire document
  (numbers excluded; they are judged separately).
- **document coverage** — coverage against the union of all reference words, used for the
  off-topic flag.

**4. Verdicts** — in this order, against the best evidence:

| Check | Condition | Verdict |
|---|---|---|
| Numeric | same dimension in claim and evidence, and no evidence value agrees | `contradicted` |
| Negation | claim and evidence disagree in polarity on a shared rare word | `contradicted` |
| Antonym | claim says `free` where evidence says `fee` (small hand-written table) | `contradicted` |
| Support | coverage ≥ 0.50 **and** novelty ≤ 0.30 | `supported` |
| Otherwise | — | `unsupported` (+ `offTopic` when document coverage < 0.15) |

Conflict checks only run once the evidence is plausibly about the same thing: coverage ≥ 0.45,
**or** the claim and the sentence share at least 2 rare words. That second door is what catches
*"You do not need a receipt **if you paid by card**"* — mostly novel wording wrapped around a
flipped requirement. The rule in the other direction matters more: a conflicting number with
*low* overlap stays `unsupported`, never `contradicted`. Over-calling contradiction is the worse
failure for someone reviewing answers, so the checker stays quiet when it is not sure.

Numbers (`src/numbers.js`) are compared only inside a dimension — `duration_days`,
`duration_months`, `percent`, `currency` — so "10 percent" is never measured against "30 days",
and "two weeks" normalises to 14 days. A claim's number is a mismatch only when the evidence
mentions that dimension and *no* value there agrees, so "refunds take 5 business days" is fine
next to a sentence that also mentions 30 days.

Negation (`src/negation.js`) is cue counting, not parsing: an odd number of cues flips polarity,
and phrases like "no later than" are excluded from the cue list.

**5. Required facts left out** (`src/coverage.js`) — a reference sentence containing an
obligation marker (`must`, `required`, `cannot`, `fee`, `within 30`, …) that shares at least two
content words with the answer but was never cited as evidence for any claim is reported as an
omission. Callers can also pass `requiredFacts: ["…"]` to pin specific facts. This is how
`01-supported` would catch an answer that is wholly accurate yet quietly drops the final-sale
exclusion.

## Examples

All three use the same seven-sentence returns policy (`examples/*.json`, each with the expected
verdicts the tests assert):

- **01-supported** — a careful answer; 4/4 supported, nothing missing.
- **02-unsupported** — a confident answer inventing a 24/7 phone line, free expedited
  replacement and a prepaid courier; 4/4 unsupported, 3 off-topic, plus a flagged omission.
- **03-mixed** — one good claim, a wrong deadline (14 vs 30 days → numeric contradiction), a
  flipped requirement ("you do not need a receipt" → negation contradiction) and an off-topic
  aside about a mobile app.

## Where it gets it wrong

These are real, reproducible limits, not hypotheticals:

1. **Paraphrase looks unsupported.** "You'll get your money back" against "a refund is issued"
   shares no words, so it is reported `unsupported`. A hand-written synonym table
   (`src/normalize.js`) covers maybe a dozen common pairs; it is nowhere near a semantic match.
   This is the dominant error, and it is deliberately the *safe* direction.
2. **It under-calls contradiction.** In `02-unsupported`, "we offer a 24/7 phone support line"
   against "email support is available from 9am to 6pm on weekdays" comes out as
   `unsupported / off-topic`. A human would call that contradicted; the checker has no idea that
   phone and email are alternatives.
3. **The off-topic flag is vocabulary-based**, so a claim about phone support in a returns
   policy gets flagged off-topic even though the word "support" does appear.
4. **No coreference.** "It must be returned within 30 days" loses its subject, and is scored on
   whatever words remain.
5. **Entity-blind — the worst failure I found.** Against a policy that says *"Standard shipping is
   free for all orders over fifty dollars. Express shipping costs nine dollars."*, the claim
   *"Express shipping is free for all orders over fifty dollars"* is reported **supported with
   coverage 1.0**: the neighbouring-sentence candidate contains every word of the claim, including
   "express", so nothing looks missing. Coverage cannot tell which subject the predicate attaches
   to. This is the one false *positive* I know of, and it is the reason for the change below.
6. **Bare numbers are not compared.** "3 free replacements" vs "two free replacements" is missed,
   because comparing unitless numbers produced too many false alarms ("24/7", "2 of 3 items").
7. **Only `non-` morphological negation is detected.** "not uncommon" reads as negative.
8. **Sentence pairing can over-support.** A claim true only by stitching two neighbouring
   sentences together scores as supported — which is exactly what makes #5 fire. Pairing earns its
   place on split facts; it costs precision here.
9. **Thresholds were tuned by hand** on a handful of cases and live in `config` in
   `src/verify.js`. They would need recalibration on a real corpus.
10. **The omission check is the loosest part.** `within \d+` matches company promises as well as
    customer obligations, so `03-mixed` reports the 5-business-day refund timing as a missing
    "requirement" — defensible, but it is an omission, not an obligation.
11. **Compound predicates get one verdict.** "Refunds are free and instant" is not split, so a
    half-wrong sentence gets a single verdict.

## The one thing I would change

Replace the single coverage score with a two-stage match: keep IDF retrieval to find candidate
sentences, then **align the claim's subject–predicate–object against the candidate's** before
scoring. Almost every remaining error above (#2, #4, #5, #11) is the same mistake — the checker
finds the right *topic* and then fails to notice it is about a different *subject*, or that the
answer and the document are asserting different things about the same one. Coverage cannot see
structure; a crude triple alignment, still deterministic and dependency-free, would.

After that, in order: a real synonym resource instead of my twelve hand-written pairs, calibrating
the thresholds against a labelled set rather than my own three examples, and splitting compound
predicates.

## Layout

```
cli.js                 CLI wrapper
src/index.js           checkAnswer() — the public entry point
src/claims.js          answer -> claims
src/segment.js         sentence + clause splitting (shared by both sides)
src/reference.js       reference -> indexed units + IDF
src/verify.js          scoring, conflict checks, verdicts, all thresholds
src/coverage.js        required facts the answer left out
src/normalize.js       tokeniser, light stemmer, synonyms, IDF
src/numbers.js         quantity extraction and dimension-aware comparison
src/negation.js        polarity + antonyms
examples/              the three cases, each with expected verdicts
tests/                 node:test — example cases + unit tests
```

## Scope

Built in about an hour, to the brief: core checker, three examples, tests, the contradiction and
off-topic stretches, and the missing-required-facts stretch. No frontend, no model, no network.
What I did not do: calibrate thresholds on anything larger than my own examples, handle
multi-document references, or score confidence in any principled (probabilistic) way — the
`confidence` field is the coverage number, which is a rough score and not a probability.
