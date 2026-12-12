# What PGMaps can verify about a forestry rule

11 December 2026 · PGMaps base `0462523389c0b532c626aa809f923a292e2cdfd7` · British Columbia

**Baseline before the rule updates.** See [Legal release verification](../legal-verification.md) for
the subsequent source refresh, updated threshold counts, new releases and current commands.

**The baseline needed a source refresh.** The evaluator correctly
withheld all 220 selected rules for 11 December. The structural checks passed on the same checkout.
Neither result determines whether an operation was lawful.

## What to take from “What compiling the law actually looks like”

Keep the typed JSON packs, dated source library, LegalKit predicates and three-valued evaluation.
The article's strongest result for PGMaps is the difference between a structural check and an
answer supported by evidence. Its 47 structurally passing sections yielded 160 matches in 237
provisional cases, including 26 matches on uncertainty. The examples were model-authored. Those
figures cannot establish a BC error rate.

| Priority | Action | Evidence |
| --- | --- | --- |
| 1 | Check the review date independently of solver success. Refresh source receipts through the existing human-run BC Laws process. | 16 releases last checked through 4 December, one through 28 November. |
| 2 | Keep the new sensitivity tests, runtime replay and shared-input comparison. | Eight previously generated examples contained an answer one release could not accept. Six comparisons had no valid replacement example. |
| 3 | Resolve threshold readings from primary texts and separate the FPPR s. 64(2) exception paths in a future version. | 67 threshold readings and two table gaps remain open. Dry Creek illustrates the limits of mapped evidence. |
| 4 | Freeze independently reviewed cases before expanding the rule library. | Public opening dates and mapped areas test selection and arithmetic. Neither gives an approved exception or a legal outcome. |

Further language or solver migrations can wait. Use a typed date or amount output when a rule needs
to prescribe one. A Boolean about observed conduct cannot supply it. Keep repeat instances separate
as the crossing review already does. Keep a claimed exception visible beside its finding.

## Stored coverage by review date

`npm run legal:date -- YYYY-MM-DD` selects the releases separately for block, crossing, landscape,
view, road and grazing, then counts each selected release once. It runs the evaluator without answers.
It exits 1 for a coverage gap and writes no receipts. Omit the date for today's date in Vancouver.

| Review date | Releases outside their window | Rules outside their window | Rules waiting for facts |
| --- | ---: | ---: | ---: |
| 28 November 2026 | 0 / 17 | 0 | 220 |
| 4 December 2026 | 1 / 17 | 26 | 194 |
| 11 December 2026 | 17 / 17 | 220 | 0 |

The 17 include 16 distinct instruments in the shared profile and the separate grazing release.
The app's default example date is 17 November. This table uses explicit dates.

The [Ancient Forest order](https://www2.gov.bc.ca/assets/gov/farming-natural-resources-and-industry/natural-resource-use/land-water-use/crown-land/land-use-plans-and-objectives/omineca-region/princegeorge-lrmp/princegeorge_lrmp_luor_12mar2009.pdf)
still matches the December receipt's SHA-256
`732773ca51256503082f384cff73a152b03dfbefc3f214d513f61d9d4c1a9e44`. The six excerpts are visible
on the scan of page 1. Its text extraction is empty. The map on page 2 contributes text to the PDF.
An unchanged file alone cannot validate the transcription. The [owner decision](../legal-review.md#needs-a-person)
on a human-approved baseline remains open. No fresh BC Laws crawl, sign-off or date extension was made.

## Rule checks

The earlier `--changes` run returned 52 examples from the union of answer lists and the looser numeric
bounds. Eight contained a tenure the other release did not accept. Four used a retired community
salvage licence, two used a pulpwood agreement and two used a contract logging authorization missing
from the earlier release. Restricting shared facts to values accepted by both releases found new
examples for the two pulpwood comparisons. **46 of 52** comparisons now have an example that changes
the finding in the production evaluator. Six have no difference on shared valid inputs. An added or
removed option can still be important. This comparison covers changed triggers with matching rule IDs.
It does not assert identical legal meaning, authorize answer transfer, or compare added or deleted rules.

| Check across 96 shipped releases, including archived releases | Result |
| --- | --- |
| Rule triggers, counted per release | All 1,327 can fire and stay off |
| Trigger inputs | 4,582 of 4,596 can change the trigger on their own |
| Conditional exception inputs | 224 of 227 can change support while the rule fires in both cases |
| Exception checks | 147 supportable, 94 by-law exceptions tested for swallowing their rule |
| Total solver queries including comparisons | 7,770 with no undecided queries |
| Runtime replay | 12,599 fully answered examples and 4,806 with one answer withheld, zero disagreements |

The 17 one-sided results have concrete witnesses for the other output. In 14 permit releases, plan
standing affects the replacement exception, while FRPA s. 20.22 continues the underlying obligation.
In three grazing releases, a Range Act agreement is already required to raise the livestock finding.
Changing it turns off the finding before the exclusive-use exception can be tested. The check reports
both groups. A fact with no demonstrated effect on either output fails. The tests also reject
unconditional triggers, contradictory predicates, ignored inputs and corrupted witnesses.

Each sensitivity query changes one answer, holding all others fixed. When two valid completions
lead to opposite results, withholding that answer must leave the finding or claim open. This checks
the actual TypeScript evaluator against Z3 examples. It does not prove all missing-data outcomes.
Identical formulas with identical symbol mappings share a solve within a run. Each release is replayed
separately. Counts include repeated formulas. The 46 comparison pairs contribute 92 complete runs.
No new rule pack, legal interpretation or automatic map answer was installed.

## Historical data

### Public RESULTS openings

The [DataBC RESULTS openings](https://catalogue.data.gov.bc.ca/dataset/results-openings-svw) and
standards units were read from [DataBC WFS](https://openmaps.gov.bc.ca/geo/pub/wfs) on 11 December.
The sample uses the [earlier study's](point-in-time-backtest-2026-11-28.md) Prince George box,
disturbance starts in 2014–2025 and a recorded end. All 85 matching openings were returned with
35 distinct start dates and 102 distinct standards units. IDs were used in memory for the join.
No names, geometries or opening identifiers are in the snapshot. Contains information licensed
under the [Open Government Licence – British Columbia](https://www2.gov.bc.ca/gov/content/data/open-data/open-government-licence-bc).

| FPPR s. 64(1)(b) run | Outside stored dates | Missing evidence | Review required | Threshold not exceeded |
| --- | ---: | ---: | ---: | ---: |
| Recorded start only | 3 | 82 | 0 | 0 |
| Hypothetical non-minor agreement holder in Omineca with candidate net area | 3 | 0 | 3 | 79 |

Two starts precede the first practice window. One falls in the April–July 2024 gap. In the second
run, the probe assumes applicability and sums positive mapped `NET_AREA` values only if every joined
unit records a regeneration obligation. One opening has no usable sum and already falls in the date
gap. The three sums above 60 ha were 60.2, 66.9 and 78.4 ha. All covered results matched a direct
comparison with the 60 ha limit. The 60.2 ha case especially warrants checking the site plan.

An opening need not correspond to one statutory cutblock. Its recorded disturbance start may differ
from the controlling legal date. Current mapped units may reflect later changes. This retrospective
probe cannot establish the operative net area to be reforested, actual tenure, an exception, or a
violation. The separate fixed-date adapter test gave ZEN and json-rules-engine all 85 rows against
the 17 November 2026 fixture. Both matched the trigger. Absence of a json-rules-engine event does
not distinguish missing evidence from an area below the limit.

### Forest Practices Board

I checked the repository's transcriptions against [FPB/IRC/235](https://www.bcfpb.ca/wp-content/uploads/2021/05/IRC235-PG-TSA-Biodiversity.pdf)
with SHA-256 `0d6883cab1d4179973888a32c54c85276188984c5b45b5a73ad4cd06208c493f`.

* **Appendix 1, printed p. 18.** The eight numeric columns matched in all 49 units. The order's old
  forest and interior minima reproduced the published thresholds within one hectare. The 98 deficit
  classifications agreed with the printed unit rows. Old forest fell short in A4 by 4,465 ha and A24 by
  887 ha after rounding. No interior deficit appeared. Table 1 lists 1,845,386 ha for Vanderhoof, the
  same as Fort St. James. The seven Vanderhoof rows total 1,000,780 ha. Use the individual rows for
  this exercise and reconcile the 844,606 ha discrepancy before using that district total.
* **Appendix 4, printed p. 21.** All 14 transcribed rows matched. One has no target, one lacks
  observations, and the 2015 Fort St. James Moist Interior – Plateau row totals 99.1%, beyond the
  0.2-point rounding tolerance. Those three comparisons stayed open. On the other 11, assuming
  applicability, version 1.2.0 raised nine reviews for any class moving away. Version 1.3.0 raised
  seven for the whole distribution moving away. McGregor Plateau and Wet Trench – Mountain changed
  because the combined distance fell despite one class moving away. The 2018 method and inventory
  changed. These are comparisons of rule definitions. They cannot establish ecological progress or D.5.

### The remaining evidence gap

Dry Creek's recorded start is uncovered. Its 362.9 ha end-date example uses a candidate area.
Lhtako Dene illustrates a distinct approval route with invented dates and area. Both are regression
cases. The original 22 private block files were unavailable and were not reconstructed from findings.

For the next release, separate salvage or sanitation from natural-disturbance design in FPPR
s. 64(2)(a), retain the shared post-harvest evidence in (b), and keep the approved-plan route
separate. The current combined claim has no executable conditions. Do not automatically move an
old claim to either new route. Prioritize the 50 ha OGMA notice boundary and the two patch-class
gaps for a documented reading. Of 116 threshold checks, 49 matched comparator words directly and
67 still need a reading, including 60 with no comparator beside the number. The open entries are
review work, not a count of legal errors.

For a legal accuracy study, freeze the operative dates, plan versions, verified areas, evidence and
independent professional determinations before testing. Reserve unseen cases, keep each crossing
separate, and count definite disagreements, correct outcomes, missing evidence, date gaps and
questions no rule represents separately. Retain the original source and reviewer rationale for disputes.

## Reproduce

After the normal PGMaps setup, run from the repository root. Keep snapshots outside Git. The WFS
sample can change. The 11 December sample file had SHA-256
`f357ca41893bf60ebd8bc24571c58280e02b5d3abe3bf8c842118e965ad0c2e6`.

```sh
npm run legal:date -- 2026-11-28
npm run legal:date -- 2026-12-11   # expected exit 1 on this checkout
npm run legal:thresholds
npm run legal:coverage-book:check
npm run legal:solver -- --changes --json /tmp/solver.json
npx vitest run src/lib/legal packages/legal-rules/tests
python3 scripts/legal-rules/sample_results.py > /tmp/results-sample.json
npm run legal:backtest-results -- /tmp/results-sample.json
```

For the optional engine test follow the [isolated installation](../../packages/legal-rules/README.md),
then run from the repository root.

```sh
PGMAPS_RESULTS_SAMPLE=/tmp/results-sample.json npm --prefix packages/legal-rules run test:engines
```
