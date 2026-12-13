# Legal release verification

A finding asks a reviewer to check a case. Keep date coverage, tests of the engine and independent evidence about actual files separate. [The baseline study](research/forestry-rule-checks.md) describes the public samples and assumptions. [Legal review](legal-review.md) describes the tools and the open decision on scanned documents.

## Before releasing rules

From the repository root with submodules initialized, use the Node version in `.nvmrc`, `npm ci --ignore-scripts` and `npm run ci:prepare`. The normal checks can run offline after setup.

| Command | What a successful run establishes |
| --- | --- |
| `npm run legal:verify` | Generated packs and coverage book agree with their inputs. Threshold issues are recorded. The solver, evaluator replay, date selection, source, rule, exception and benchmark tests pass. Open readings are allowed here. |
| `npm run legal:date -- 2026-11-28` | Every selected rule has a source window covering this date. Without a date it checks today in Vancouver. A gap exits 1. |
| `npm run legal:thresholds -- --require-reviewed` | All outstanding readings, including class gaps, have a named and dated disposition. |
| `npm run legal:ready` | All three checks passed for today, in order. If the date check fails, run the readings check separately to see both reasons. |

The Checks workflow runs the offline verification and Python reader tests on pull requests and pushes to main. Ordinary runs use `legal:date -- --report` to warn on stale coverage. For a legal release, run Checks manually with **legal_release** selected. Both date and reading checks must pass. This is a release verification step. It does not change the site's deployment policy, retrieve live laws or send private inputs to GitHub. Recheck the date on the day of use.

## Refresh the source record

A person runs the full check under [the source access policy](bc-law-lean-pipeline.md). Use Python 3 and Poppler's `pdftotext`. Choose an external directory with room for a fresh copy on every run.

```sh
npm run legal:refresh -- --cache /outside/pgmaps-sources --dry-run
npm run legal:refresh -- --cache /outside/pgmaps-sources
npm run legal:ready
```

`--orders-only` restricts the refresh to releases based entirely on provincial PDFs. It cannot refresh mixed instruments. The command only records fresh checks for today's BC date. A same-day partial check cannot replace a broader one. Inspect unconfirmed sources even when the script completes. It also records failed reads. Investigate changed sections, missing dates and changed PDFs, issue successors where necessary, and regenerate the coverage book. Never edit the receipts to extend a date. Do not assign an earlier date to a case to obtain a result.

### Findings on 12 December 2026

| Date checked | Releases covered | Rules within their window |
| --- | ---: | ---: |
| 28 November 2026 | 17 of 17 | 223 of 223 |
| 4 December 2026 | 16 of 17 | 194 of 223 |
| 11 December 2026 | 2 of 17 | 14 of 223 |
| 12 December 2026 | 2 of 17 | 14 of 223 |

The order check confirmed Mackenzie and Prince George TSA. The 2008 Mackenzie transcription now separates two passages and records the younger-stand ceiling. All 70 excerpts matched the PDF text, as did all 47 from the Prince George order. The unchanged 2010 amendment is a scan. Its nine excerpts were checked visually against pages 1 and 4, with no automated text matches or professional sign-off. The binding Prince George order and a guidance entry shared a URL. The checker now selects the order, and excludes four older incomplete confirmations while retaining the original receipts.

The other 15 releases still need a full source check. Old growth still requires the [Ancient Forest decision](legal-review.md#needs-a-person). A publication date, a prior failed receipt and a successful test run cannot resolve that issue.

## Boundary decisions

Run `npm run legal:thresholds -- --findings /outside/thresholds.json` to export the queue. Check the cited edition, provision, column and unit in each case. The update reduced 67 flagged comparisons to 27. Matching class-specific table cells, historical wording, explicit cross-references and the complete Mackenzie disturbance limits resolved 40 flags. Two previously distinct results now coincide. Of 115 distinct checks, 88 agree with the stored text. The 27 open entries comprise 22 without explicit comparator words, three exact 50 ha omissions and two historic basal-area symbols. Two class gaps remain separately.

The [readings catalogue](../packages/legal-rules/catalogue/threshold-readings.json) contains proposed interpretations for review. Only a reviewer records `status` as `read` with `reading`, `readBy` and ISO `readOn`. Explain the controlling source, treatment of equality and rationale. A reading by itself does not change a rule. When implementation must change, add a version, preserve saved claims and archived releases, and test below, at and above each boundary. Use `npm run legal:thresholds:seed` to record new findings as open.

- Old growth 1.4.0 and its three dated editions flag exactly 50 ha for separate review in the three Robson Valley orders. The notice tier remains unresolved. The archived 1.3 releases preserve earlier behaviour.
- Prince George Table 7 leaves 50 up to but excluding 51 ha and more than 100 up to but excluding 101 ha unclassified. Keep the distribution assessment open if a patch falls in either interval. Do not round areas into a class.
- For historical FPPR s. 52, check the signed table against the lost underline in the plain text before resolving equality at 10% and 20%.

## Cutblock size

FPPR 1.5.0 checks the 40 and 60 ha limits separately. For s. 64(2), recovery of damaged timber, sanitation and natural disturbance design have distinct evidence. Design needs structure plus spatial and temporal distribution. Each path also requires post-harvest resemblance to the extent practicable. A tenure flag can support a selected salvage claim only.

The s. 12.4 stewardship plan and s. 4.51 operations plan paths have separate eligibility and decision evidence. Switching paths requires a new decision. Retention and tree-length exceptions remain distinct. A claim leaves the finding visible. An archived combined claim stays on its original release.

## Independent benchmark

Keep all case files, labels and outputs outside Git. Freeze the unmodified evidence, case order, operative dates, plan versions and crossing order before testing. Reserve unseen cases. An independent professional should record the expected review findings and their reasons without seeing the engine output. Comparing a file to answers derived from the same implementation cannot measure legal accuracy.

Use `pgmaps-dated-backtest/v1` as defined in [backtest-dates.ts](../scripts/legal-rules/backtest-dates.ts). Pair it with a UTF-8 JSON file in the following shape. This example is invented. Replace the digest with the lowercase SHA-256 of the exact case file bytes. Use one entry per reviewed rule and supply a label for every row being assessed.

```json
{
  "format": "pgmaps-independent-review/v1",
  "casesSha256": "<64 hex digits from sha256sum cases.json>",
  "reviewedBy": "<reviewer>",
  "professionalRole": "<qualification>",
  "reviewedOn": "2026-12-01",
  "independentOfImplementation": true,
  "labels": [
    {
      "caseNumber": 1,
      "dateKind": "permit",
      "date": "2026-11-17",
      "pass": "record",
      "ordinal": 0,
      "instrument": "bc.fppr",
      "rule": "limit-60",
      "outcome": "review_required",
      "exception": { "id": "salvage", "standing": "unanswered" },
      "rationale": "The area is over the limit and post-harvest evidence is missing.",
      "evidenceReference": "<document, version and page>"
    }
  ]
}
```

Use `permit` or `harvest`, `record` or `reviewer`, and ordinal 0 for a block or 1 onwards for a crossing. Outcomes are `review_required`, `condition_not_triggered`, `outside_scope`, `missing_evidence` or `indeterminate`. Only supply an exception for a raised rule with a claim. Its standing can be `unanswered`, `not_supported`, `pending`, `decided` or `relied_on`.

```sh
npm run --silent legal:benchmark -- cases /outside/cases.json /outside/labels.json
npm run --silent legal:benchmark -- original /outside/cases.json /outside/labels.json
npm run --silent legal:benchmark -- views /outside/references/*/case.json
```

`original` also requires the documented 22 cases, 43 block dates and 46 crossing dates in each of two passes, and handles the original profile defaults. Matching counts alone cannot authenticate the evidence. The case modes exit 2 on invalid inputs and 1 for disagreement, missing support, date gaps, indeterminate or unrepresented targets, or unlabelled rows. A match applies only to labelled rules. An attestation cannot verify a person's independence or credentials.

`views` separately compares report measurements with visual guide ranges. It requires a reported percentage, an underlying area pair, a known objective, inclusion of existing alteration and a covered report date. A month must be covered throughout. It reports differences over 0.05 percentage points from the area ratio and whether recalculation changes the trigger. A professional visual judgement can depend on factors beyond the numerical range. Repeated views may share the same judgement. Keep these aggregate counts separate from legal determinations.

## Public regression data

See [reproduction commands](research/forestry-rule-checks.md#reproduce) for DataBC RESULTS and the optional engine adapters. The public probe uses disturbance start dates and conditional area assumptions. A separate fixed-date run supplies hypothetical claims without supporting facts. Neither run establishes the legal event date, net area or authority to harvest.

The [Forest Practices Board report](https://www.bcfpb.ca/wp-content/uploads/2021/05/IRC235-PG-TSA-Biodiversity.pdf) provides an independent check of old forest calculations. The tests compare unit results and district shortfalls with published values. The disagreement between the Vanderhoof land base in Table 1 and the Appendix 1 sum is documented in the baseline study.

After the update, `npm run legal:solver -- --changes` ran 8,573 queries across 101 releases. It reproduced 46 changes on shared valid inputs in 52 comparisons. The evaluator agreed on 13,871 complete examples and 5,275 with an answer withheld. This checks the implementation against its formulas. Professional review of the formulas and the cases remains essential.
