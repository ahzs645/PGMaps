# Legal release verification

A finding asks a reviewer to check a case. Keep date coverage, tests of the engine and independent evidence about actual files separate. [The baseline study](research/forestry-rule-checks.md) describes the public samples and assumptions. [Legal review](legal-review.md) describes the tools and the required human check of scanned documents.

## Before releasing rules

From the repository root with submodules initialized, use the Node version in `.nvmrc`, `npm ci --ignore-scripts` and `npm run ci:prepare`. The normal checks can run offline after setup.

| Command | What a successful run establishes |
| --- | --- |
| `npm run legal:verify` | Generated packs and coverage book agree with their inputs. Threshold issues are recorded. The solver, evaluator replay, date selection, source, rule, exception and benchmark tests pass. Open readings are allowed here. |
| `npm run legal:date -- 2026-11-28` | Every selected rule has a source window covering this date. Without a date it checks today in Vancouver. A gap exits 1. A release only [assumed unchanged](forestry-patch-scenarios.md) since its last check counts as a gap here, reported apart. |
| `npm run legal:thresholds -- --require-reviewed` | All outstanding readings, including class gaps, have a named and dated disposition. |
| `npm run legal:ready` | All three checks passed for today, in order. If the date check fails, run the readings check separately to see both reasons. |

The Checks workflow runs the offline verification and Python reader tests on pull requests and pushes to main. Ordinary runs use `legal:date -- --report` to warn on stale coverage. For a legal release, run Checks manually with **legal_release** selected. Both date and reading checks must pass. This is a release verification step. It does not change the site's deployment policy, retrieve live laws or send private inputs to GitHub. Recheck the date on the day of use.

## Refresh the source record

Run `npm run --silent legal:date -- --plan` for a local source list. It joins each uncovered release to its binding sections and orders, excludes guidance and counts a release once only if the first five sources cover all dependencies. On December 12, 15 uncovered releases depended on 16 legislative sources and 15 orders. Eight releases comprising 103 rules used only the Forest Planning and Practices Regulation, Forest and Range Practices Act, Forest Act, Woodlot Licence Planning and Practices Regulation and Private Managed Forest Land Act. The projection cannot change coverage.

### Ancient Forest order

The owner confirms this signed order is in place, so checks accept its scan while the PDF is the same file (`acceptedOrders` in `catalogue/assumed-current.json`). A person's transcription review is optional. To record one, prepare a blank review with `npm run legal:refresh -- --scan-packet /outside/scan.json`. An authorized person must compare the signed PDF and its digest with all six quotations on page 1. Retain the original file and the dated evidence privately. Record reviewedBy, reviewedOn and evidenceReference, and set confirmedAllSix only if all six are accurate. The tool cannot authenticate the signer. A discrepancy requires a new source review.

For an accepted record, append `--scan-review /outside/scan.json` to the full dry run and full refresh below. The check requires a fresh URL and PDF match, the exact provision IDs, pages and quotations, a matching previous PDF receipt and all other binding sources. The receipt contains the review and transcription digests and date. It retains the actual text match count. No human approval ships with this change.

### Full comparison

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

### Findings on 22 December 2026

The full check, run with the owner's approval, confirmed 16 of 17 releases, so 194 of 223 rules cover this date. No cited section or order had changed. BC Laws printed every Act and regulation as current to 15 December 2026. Old growth 1.4.0 (29 rules) was held for the scanned Ancient Forest order. The owner then confirmed that order is in place, so the tools count all 223 rules as covering this date. Every current release after its last check is [assumed unchanged](forestry-patch-scenarios.md), and reviews say so.

Three AI-assisted readings compared stored quotations with the signed pages. They are evidence for a reviewer, not a sign-off:

- **Ancient Forest, 2009:** all six quotations match page 1. The review record is still blank; the order is accepted on the owner's word.
- **Omineca agriculture and settlement areas, 2006:** all 32 quotations match. The PDF's text layer prints 27, because it misreads "settlement", "will" and "A, B, C" in the other five. Provision C.1 now also quotes its allowance for incidental live trees, which the text layer prints, so the check counts 28 of 33.
- **Mackenzie amendment, 2010:** all nine quotations and all 72 rows of Table 2 match. The rules data gave the 2008 table's repeal as the signing date, 23 September 2010. It now gives the Gazette date, 7 October 2010, when section 1(c) took effect. No rule read that field.

## Boundary decisions

Run `npm run legal:thresholds -- --findings /outside/thresholds.json` to export the queue. Check the cited edition, provision, column and unit in each case. The update reduced 67 flagged comparisons to 27. Matching class-specific table cells, historical wording, explicit cross-references and the complete Mackenzie disturbance limits resolved 40 flags. Two previously distinct results now coincide. Of 115 distinct checks, 88 agree with the stored text. The 27 open entries comprise 22 without explicit comparator words, three exact 50 ha omissions and two historic basal-area symbols. Two class gaps remain separately.

The threshold report separates proposed readings from signed readings. The current 24 provisional proposals include the two inclusive FPPR § 52 minima pending confirmation. Three notice gaps and two patch table gaps remain unresolved. Proposals do not change the operator, the release window or the review gate.

The [readings catalogue](../packages/legal-rules/catalogue/threshold-readings.json) contains proposed interpretations for review. Only a reviewer records `status` as `read` with `reading`, `readBy` and ISO `readOn`. Explain the controlling source, treatment of equality and rationale. A reading by itself does not change a rule. When implementation must change, add a version, preserve saved claims and archived releases, and test below, at and above each boundary. Use `npm run legal:thresholds:seed` to record new findings as open.

- Old growth 1.4.0 and its three dated editions flag exactly 50 ha for separate review in the three Robson Valley orders. The notice tier remains unresolved. The archived 1.3 releases preserve earlier behaviour.
- Prince George Table 7 leaves 50 up to but excluding 51 ha and more than 100 up to but excluding 101 ha unclassified. Keep the distribution assessment open if a patch falls in either interval. Do not round areas into a class.
- For historical FPPR s. 52, check the signed table against the lost underline in the plain text before resolving equality at 10% and 20%.

## Cutblock size

FPPR 1.5.0 checks the 40 and 60 ha limits separately. For s. 64(2), recovery of damaged timber, sanitation and natural disturbance design have distinct evidence. Design needs structure plus spatial and temporal distribution. Each path also requires post-harvest resemblance to the extent practicable. A tenure flag can support a selected salvage claim only.

The s. 12.4 stewardship plan and s. 4.51 operations plan paths have separate eligibility and decision evidence. Switching paths requires a new decision. Retention and tree-length exceptions remain distinct. A claim leaves the finding visible. An archived combined claim stays on its original release.

## Independent benchmark

Keep all case files, labels and outputs outside Git. Freeze the unmodified evidence, case order, operative dates, plan versions and crossing order before testing. Reserve unseen cases. An independent professional should record the expected review findings and their reasons without seeing the engine output. Comparing a file to answers derived from the same implementation cannot measure legal accuracy.

Start with five authorized calibration files. Keep related sites, dates and crossings in the same group and reserve the original 22 cases for separate testing if available. To create a blank private template, run `npm run legal:benchmark -- prepare /outside/cases.json /outside/labels.json`. The template lists targets by case, date, pass and crossing ordinal. Supply the underlying records separately. Repeat a target row for each relevant instrument and rule. Complete the cohort as `calibration` or `held-out`, with recordedBeforeComparison true only after the independent determinations are fixed. Legacy packets without either field report an unassigned cohort. The original study mode rejects calibration packets. Missed and additional review counts describe disagreement with the supplied labels. Missing evidence and unsupported dates are counted separately.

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

Use `permit` or `harvest`, `record` or `reviewer`, and ordinal 0 for a block or 1 onwards for a crossing. Outcomes are `review_required`, `condition_not_triggered`, `outside_scope`, `missing_evidence` or `indeterminate`. Only supply an exception for a raised rule with a claim. Its standing can be `proposed`, `supported`, `unanswered`, `not_supported`, `pending`, `decided` or `relied_on`.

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

## Dated block instruments

The forestry profile includes additional dated releases for land status, woodlot practices, mineral tenures and forest operations plans. The relevant interval is the intersection of the windows for the provisions cited by each release. A gap stays unassessed even if a map identifies an overlap. The pre-April 2024 operations plan release contains no rules for the later regime.

The December 2024 woodlot regulation uses a section reconciliation. Run `python3 -B scripts/legal-rules/reconcile_wlppr_2024.py` to reproduce it from the stored transcriptions. The BC Laws archive was unavailable for a fresh XML download. Sections 10, 39 and 60 come from the December 2022 text and the other sections from the November 2026 text. Each of the 109 printed section bodies matches the fingerprint previously recorded for collection loo110. The original XML digest and retrieval timestamp refer to that history record. The comparison covers printed bodies only. Check headings and formatting against the official text when material. The release uses the earlier recreation exception and the amended wildlife exemption.

Run `node scripts/legal-rules/build-packs.mjs --check` and the law versions, rule quotes and release history tests to verify the files, cited sections, quotations, boundaries and non-overlap.
