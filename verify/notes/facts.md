# Independent verification: families `facts` and `models` (M10, D23)

## Method

Code: `verify/facts.js` (driver), `verify/facts-prose.js` (prose splitter, inline-code and tag
handling, number and unit grammar, exact decimals), `verify/facts-models.js` (the R1–R7 models
re-implemented in JS). Run from the repo root: `node verify/facts.js` writes
`verify/out/facts.json`; `--stats` lists each subject's classified mentions, `--relations` lists
every relation instance with its numbers and verdict, and `--mutate <name>` runs an in-memory
mutant without writing output.

Inputs used: MILESTONE.md (§0, D22, D32, D35, D36, M8 text), report/SCHEMA.md,
report/summary.json (counts only), spec/facts.json, vendor/creator-docs (all 1,039
`content/en-us/**/*.md` pages, including `includes/`, and `reference/engine/classes/PolicyService.yaml`
read with the `yaml` package). I did not open tools/, Checks/, Kernel/, Facts/, Gen/, Results/,
scripts/, research/, build/, Compute/Report/Roundtrip.lean or FINDINGS.md. I read report/faults.jsonl
only after the first pass, and only its 11 facts/models rows, for the precision sample.

My own reading of the spec:
- **Prose** (D32/D35): front matter, fenced code, `<!-- -->` and `{/* */}` comments, ESM blocks
  (`import`/`export` up to a blank line), top-level `{…}` expressions and `<style>` blocks are
  excluded. HTML/JSX tags (including tags that span several lines, with `{…}` attribute
  expressions) become one space. Link and image URLs are dropped and their `[text]` is kept.
  Entities are decoded, markdown backslash escapes are removed (`\$` becomes `$`) and lines are
  trimmed. Inline code keeps its text without the backticks, but numbers in it are mentions only
  when the code is arithmetic (`0.0038`, `500 * 0.7 = 350`).
- **Mentions:** a number (`30,000`, `0.0038`) with a unit found from its context: `plus` (`N+`),
  `percent` (also the first number of a range), `usd` (`$N`, `N USD`), `age` (`age(s) N`, ranges,
  `N years old` or `N years of age`), `robux` (also `N and M Robux` and `**N** Robux`), `rate`
  (`rate of/was/is N`, `N per 1 Earned Robux`, `N exchange rate`), `duration`. The value is the
  exact decimal, written without thousands separators.
- **Subjects:** `{n}` becomes a named number group. A rule applies to its `file` (`*` means every
  page) and runs on each prose line with global matching. `after`/`within` restricts it to lines
  1 to `within` after a line that matches `after` (a case-sensitive regex). I record a capture
  that is not one of my mentions, or a mention claimed by two subjects, as a PROBLEM. There are
  **none**, so every capture lines up with my unit grammar.
- **F2:** a subject without `model` takes its first mention (in line order) in its `source` page as
  the reference. Every other mention with a different value is a fault (`<page>:<line>`,
  `subject:<id> = <value>`). **R\*Value:** a subject with `model` is compared, at every mention,
  with the model constant.
- **Relations:** for `re`, every match on a prose line is one instance and its `{n}` groups in
  order are the numbers. For `table`, the table is the one that contains the first prose line
  matching the anchor, or the next table after it. Every `<tr>` of its `<tbody>` is an instance,
  each cell gives its first number or none, and the location is the line of `<tr>`.
- **R0:** the quote is a substring of a normalised prose line of its page.
- **R3 API:** the member `PolicyService:GetPolicyInfoForPlayerAsync` must exist, must have no
  `Deprecated` tag and no deprecation message, and each listed field must appear in its
  summary, description or return summaries.
- **R4:** for every pair of levels, less mature first, the fault is the youngest age in 0..200
  that the more mature level admits and the less mature does not. **R6:** an item's allowed
  categories satisfy every `must` and break no `mustNot`. A fault is a category that a `may` norm
  permits and that is not allowed (`none` when no category is allowed). **R7:** a gate whose age
  is not one of the boundaries {kidsMin, selectMin, standardMin, restrictedMin} is a fault.

## First pass (`verify/notes/facts.first.json`)

`compare: 14/15 kinds agree; 4 rows missing, 4 extra`

| kind | report | missing | extra |
|---|---|---|---|
| F2 factDisagree, R0 quoteMissing, R1 ×2, R2 ×2, R3 ×3, R5 accessValue, R7 ageValue | 0 | 0 | 0 |
| R5 accessExample | 1 | 0 | 0 |
| R6 policyConflict | 2 | 0 | 0 |
| R7 ageGateOffBracket | 4 | 0 | 0 |
| **R4 maturityAudience** | 4 | 4 | 4 |

## Mismatch causes

| # | rows | class | cause | fix |
|---|---|---|---|---|
| 1 | R4, all 4 | V (format) | SCHEMA.md says the target is "the more mature rating and the youngest age only it admits" but does not give the separator. I wrote `moderate 16` and the report writes `moderate, 16`. The pairs and ages were identical. | I adopted `<rating>, <age>`. |

Before the first pass I also fixed two of my own bugs, both caught by my own checks and not by
the compare: (a) I was dropping non-arithmetic inline code entirely, which made R0 report
`paidRandom.restricted` and `paidRandom.api` as missing, because their sentences contain
`` `ArePaidRandomItemsRestricted` ``. Code now keeps its text, and only its numbers are excluded
from mentions. (b) Multi-line JSX tags were leaking `width="100%"` and similar into the prose.
Neither fix changed a compared row.

No P or S items remain. Final: **`compare: 15/15 kinds agree; 0 rows missing, 0 extra`**.

### Observations with no effect on any compared row (stated for honesty)
- **Counts differ from summary.json.** I classify 241 mentions on 35 pages (the report says 238
  on 35). I count 71 relation instances (the report says 70) and 2,209 mentions (the report says
  2,095), and F1 readings are not compared. None of my classified mentions disagrees with its
  reference or model, so the classification difference cannot hide a fault. The extra relation
  instance is probably the advance table's last body row "Continues with each unit sold | … |
  …", which has no number: `[none,…]` holds by the model's first clause, so counting it or not
  changes no row. I have not identified the 3 extra classified mentions, because the readings
  are off limits.
- **S (no effect): the `after` match is case-sensitive.** The `ip-licensing/creators.md` rule for
  `marketplace.share.creator` has `after: "avatar item"`. Read case-sensitively, the rule never
  fires. Read case-insensitively, it classifies line 320 (`**30%** … goes to the item owner.`,
  value 30, which agrees with the model). Lines 282 (60%) and 303 (70%) are outside both
  readings. The spec does not say which reading is meant, and neither one produces a fault.

## Teeth (in-memory mutants, `node verify/facts.js --mutate <name>`)

| mutant | effect |
|---|---|
| F2: one mention of a model-less subject set to 31 | +1 factDisagree |
| R0: quote text tampered | +1 quoteMissing |
| R1const: uploadFeeStandard 81 | +5 marketplaceValue |
| R1pred: robloxPct 31 | +6 marketplaceValue, +10 marketplaceExample (advance table) |
| R2const: minimumRobux 30001 | +5 devexValue |
| R2pred: Wallet price 0.0039 | +1 devexExample |
| R3const: oddsTotalPct 99 | +2 paidRandomValue |
| R3pred: directPrice predicate negated | +1 paidRandomExample |
| R3api: extra required field | +1 paidRandomApi (`undocumented field:IsNotAField`) |
| R4: selectMax 16 | maturityAudience targets change (`moderate, 17`) |
| R5const: transferMax 501 | +2 accessValue |
| R6: `partialHair mustNot face` added | +1 policyConflict |
| R7const: kidsMax 9 | +4 ageValue |
| R7gate: voiceChat 16 | ageGateOffBracket 4 → 3 |

## Precision sample

All 11 report rows of these families, re-read in the raw files:

| row | verdict | evidence |
|---|---|---|
| R5 accessExample `subscriptions.md:422` relation:subscriptions.localExamplePrice | true defect | line 422: "priced at USD \$5:". Line 59 lists the only local prices, "\$2.99, \$4.99, \$7.99, \$9.99, or \$14.99" |
| R4 minimal / moderate, 16 | correct counterexample | content-ratings.md:149: Minimal/Mild reach Kids (5–8) and Select (9–15). :150: Moderate reaches standard Roblox (16+) |
| R4 mild / moderate, 16 | correct | same lines |
| R4 minimal / restricted, 18 | correct | :152: Restricted is "age-verified Roblox users ages 18+", which Minimal never reaches |
| R4 mild / restricted, 18 | correct | same |
| R6 beanieWithHair / hair | correct (byDesign) | marketplace-policy.md:81: hats "must be in the Hat category". :82: combined designs "can be in the Hat or Hair category". :76: above-neck items must be Hat or Face |
| R6 mohawkWithHeadphones / hair | correct (byDesign) | :82 and :76 (the Hair permission conflicts with the Hat-or-Face rule) |
| R7 unplayableGambling / 13 | correct | content-ratings.md:695: "at least 13 years old". 13 is not one of 5/9/16/18 |
| R7 crossExperience / 13 | correct | content-ratings.md:1047: "at least 13 years old" |
| R7 voiceChat / 13 | correct | chat/voice-chat.md:7: "all 13+ age-verified users" |
| R7 notifications / 13 | correct | includes/experience-notifications/intro.md:5 and experience-notifications.md:68: "users age 13+" |

Classified mentions that agree with their models (checked for a missed disagreement): 

| mention | page text | model |
|---|---|---|
| robux-transfers.md:13 | "between 10 and 500 Robux per transaction" | transferMin 10, transferMax 500 ✓ |
| private-servers.md:9 | "earn up to 100 Robux per subscriber" | privateServerCap 100 ✓ |
| creator-rewards.md:41 | "at least $9.99 USD … within the past 60 days" | activeSpenderUsd 9.99 ✓ (60 days: F2 reference) |
| paid-access-robux.md:29 | "anywhere from 25 to 1000 Robux" | 25 / 1000 ✓ |
| developer-exchange.md:54 | "minimum of 30,000 Earned Robux" | minimumRobux 30000 ✓ |
| classic-clothing.md:206 | "upload fee of **80 Robux**" | uploadFeeStandard 80 ✓ |

I also scanned every `0.00NN` rate and every upload-fee phrase across the pages. Each one used
for DevEx or Wallet is 0.0035, 0.0038 or 0.0054, and the upload fees are 80, 200 and 500. No
disagreement was missed.

**Verdict: 11/11 report rows are correct, and the 6 agreeing mentions agree.**

## The Models exception

I read CreatorDocs/Models/{Arith,Marketplace,DevEx,PaidRandom,Access,Maturity,Policy,Age}.lean
only for:
- the constants (and the derived ones: uploadFeeMax = max, ownGameCreatorPct = 30 + 40,
  regionalFloorPct = 100 − 70, signupTotalRobux = 3 × 250);
- the constructor names (levels, gates, items, features, categories);
- the R6 catalog and item features;
- the progressive, local-share and local-price lists;
- the meaning of each predicate (`admits`, `allowed`, `rebate`, `roundHalfEven`, the relation
  predicates).

I re-implemented every predicate and conjecture in `verify/facts-models.js` and evaluated them
myself. I copied no listed result. Every model value I checked agrees with its cited page (all
241 classified mentions agree). The item features in R6 are the model's reading of the page,
recorded as a reading per D35, and I took them as given.
