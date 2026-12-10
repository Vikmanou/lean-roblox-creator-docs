# Corrections

Numbers this repository stated that turned out to be wrong, with the cause and the fix. Each entry
names the commit whose `report/summary.json` carried the wrong number. Until the first public
release, nothing here had left this repository.

## M10 (independent verification)

Found when an independent verifier re-derived every fault list ([`VERIFICATION.md`](VERIFICATION.md)). Wrong in
`report/` up to and including commit `76e3092` (M9).

| check | was | is | cause |
|---|---:|---:|---|
| P1 `pageRefUnresolved` | 120 (119 defects) | 122 (121 defects) | references in padded code spans (`` ` Class.X ` ``) were not read |
| S1 `linkUnresolved` | 37 (33 defects) | 39 (35 defects) | links whose text spans a line break were not read; the `safety.md:47` target lacked its closing `)` |
| S2 `anchorUnresolved` | 85 (81 defects) | 87 (83 defects) | the same line-spanning links |
| S7 `sequenceCycle` | 8 | 30 | one arbitrary edge set breaking each cycle was listed, not every edge that lies on a cycle |
| F1 readings | 1,857 | 1,854 | 3 table-cell mentions that `spec/facts.json` classifies were left unclassified |
| total faults | 1,990 (1,320 defects) | 2,018 (1,348 defects) | the rows above |

No fault row was withdrawn: every row of `76e3092` is still in the report (S1's `safety.md:47` row
has its corrected target).
