# Dated forestry rules and parcel status: implementation follow-up

28 November 2026. This records the follow-up to the four packs held aside in the
[original dated back-test](point-in-time-backtest-2026-11-28.md), together with the
Local Government and First Nations parcel fix. It records implementation and
synthetic regression evidence, and the rerun of the original 22 cases
([below](#the-original-22-cases-rerun)).

## What changed

Every newly dated pack names its kept base release in `historical.baseVersion`.
This also marks packs that cite only fixed order PDFs, so they do not inflate the
current law coverage book or map. Existing published pack files are unchanged.
The profile selects the dated release holding a review's date. Unsupported dates
remain _Not assessed on this date_.

| Instrument             | New dated coverage                                                                  | Treatment of later law or context                                                                                                       |
| ---------------------- | ----------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Forest permits         | Seven dated releases, from 2014-05-30 through 2026-11-16, with an explicit 2024 gap | Former FRPA s. 21 keeps the earlier FSP duty; newer FOM, permit and special purpose provisions are omitted before their commencement.   |
| Mackenzie biodiversity | 2008-05-01 through 2026-11-16, split at 2010-10-07                                  | The original release requires manual evidence from the original Map #1 and Table 2. The 2010 replacement starts on Gazette publication. |
| Block crossings        | 2016-09-07 through 2026-11-16                                                       | WSA s. 11 is read from the unchanged whole archived text.                                                                               |
| Old growth             | Three releases from 2014-05-30 through 2026-11-16                                   | COFA rule and question omitted before 2022-12-21; the December 2017 protocol appears as context only from 2018-01-01.                   |

The forest permit chronology, provisions and quote decisions are in
[Forest permit history](../forestry-permits-history.md). The order, Gazette and
letter evidence is in [Dated order sources](dated-order-sources-2026-11-28.md).
Those documents link the primary texts and explain each coverage limit.

### Important limits

- Forest permit coverage leaves 2024-04-01 through 2024-07-14 uncovered because a
  whole FRPA and Forest Act text for that interval has not been stored. A complete
  FPPR PDF for the interval is captured, but it cannot establish the other Acts.
- The two added 2026 permit releases distinguish January's FPPR §14(4)
  repeal from the May 21 contract logging authorization changes. The checked
  archive windows are for cited sections; not all sections of the Acts or
  regulation were the same throughout those windows.
- The original Mackenzie release supports evidence entered manually. It does
  not produce a 2008 calculation from modern geometry, inventory or Table 2.
- Old growth's lower boundary is the first usable whole Land Act archive in the
  current indexer. Earlier orders did exist; that does not establish an earlier
  complete statutory source for this pack.
- WSA's 2016-09-07 lower boundary is an archive boundary, not the Act's commencement
  date. Earlier water law requires its own stored texts and releases.
- A COFA finding absent before the letter is not a clearance of the area. The Prince
  George order's other biodiversity objectives remain independent. The letter is
  context and does not itself legally designate a COFA.
- Historical law does not reconstruct historical parcel boundaries, title, land
  condition, order geometry or plan amendments. The facts supplied for that date
  still require evidence.

## Parcel status

Ground catalogue 1.8.0 includes Local Government in private parcels and First Nations
in parcels whose legal status is unsettled. Local Government evidence states the
owner type, never the owner. First Nations ownership alone offers no land and names
the title as the deciding record. Full reserve/federal or treaty coverage retains
its own answer; conflicting jurisdiction evidence or partial coverage gives no
whole-block answer.

A missing, failed, truncated or older-catalogue relevant land read cannot produce a
Crown-land fallback. Saved reads, source evidence and the separate licence/mineral
candidates are preserved. Sliver handling stays at 100 square metres. Only **Use**
records a candidate as the reviewer's answer. See [Land status](../forestry-patch-scenarios.md)
and [On this ground](../forestry-ground-instruments.md) for the full contract and
Forest Act/LTSA references.

## Evidence survives a date change

An answer is copied only if both releases ask the same question: wording, linked
identity, type, unit, bounds and choices must agree. An exception claim is copied
only if its rule, exception, questions and thresholds retain the same terms. A
previous answer or claim at the destination is preserved, and the source set is
never changed. Earlier permit releases include pulpwood agreements and, before
July 2023, community salvage licences. Their changed tenure choice list requires
a fresh answer; the back-test must report missing evidence until that answer is
provided, even for a licence category whose wording otherwise remains familiar. A future decision remains pending on an earlier assessment date;
engine 1.1.1 recalculates older readable assessments from their kept evidence.

## Back-test status and reproduction

The original record-only and reviewer passes covered 22 cases, 43 block dates and
46 crossing dates. The original note deliberately kept their identifiers and input
facts outside Git, and they were not in this pull request's workspace. They were
later found in the working folder of the session that ran the original back-test,
and the replay below was run there. Case identifiers, dates and answers stay outside
the repository; only counts are given here.

### The original 22 cases, rerun

The 27 November back-test's two passes (the record-only answers and the reviewer's)
were put in the replay's input with each case's permit and harvest dates. Each block's
answers were first carried from the releases it was answered under to the profile the
point-in-time replay ran on (commit c8860b6), by the planner's own answer transfer:
all 294 block answers carried. Crown grazing's 26 answers belong to the grazing
review, not a block release, and were left out. The run used the documented command
with `--original-profile --expect-original-counts`, and the count check passed: 22
cases, 43 block dates and 46 crossing dates in each pass, 178 rows. Both passes chose
the same release on every row, and no exception standing changed.

Block dates assessed, out of 43 (record pass; the reviewer pass is the same):

| Instrument | Before this change (`main`) | With this change |
| --- | ---: | ---: |
| Forest permits | 0 | 42 |
| Omineca old growth | 0 | 42 |
| Mackenzie biodiversity | 0 | 42 |
| Block crossings | 0 | 36 |
| FPPR practices | 36 | 38 |
| Land status | 39 | 41 |
| FPPR at a crossing (of 46 crossing dates) | 38 | 46 |

Forest operations, woodlot practices, private managed forest, mineral tenure and
visual quality were already assessed on 42 dates and are unchanged; water crossings
stays at 45 of 46. Every newly assessed case is one of the 22: all 22 for permits, old
growth and Mackenzie, 20 for block crossings and 2 each for the 2018 FPPR, land status
and FPPR crossing releases.

What the newly assessed dates show:

- **Findings raised.** Water Sustainability Act s. 11(2) (`crossing-authority`) on 7
  block dates, where the record answered that the block changes a stream, and the FPPR's
  60 ha limit (`limit-60`) on the 2 dates the June and December 2018 releases now cover.
- **Questions, not findings, for permits, old growth and Mackenzie.** Nothing is raised
  on their newly assessed dates; their rules wait on answers. Counted question by question,
  most of those answers were never given: the 27 November back-test answered what its
  releases asked, and the dated releases ask more (old growth's district and TSA gates and
  the non-spatial order, permits' FSP results, Mackenzie's margins). Four questions were
  answered under other words: the permit agreement (41 dates), FPPR s. 14(3)'s areas (10),
  which order set an OGMA (40) and whether the Mackenzie order applies (22).
- **Answers that keep their meaning across a rewording** (`catalogue/equivalent-answers.json`,
  in the planner contract's **The law as it stood on an earlier date**). With that list,
  the rerun's old growth rule dates waiting on an answer fall from 1,051 to 257 (794 now
  outside scope, because *No legal OGMA* carries). Permits' stay at 168: the agreement is
  not listed, because a changed list of agreements needs a fresh answer (above), and the
  FSP questions were never answered. Mackenzie's stay at 168 too: every case answered that the order
  does not apply to the block, and a no does not say whether a part of a split block lies
  on the order's ground, so it is asked again. FPPR s. 14(3)'s areas were one question in
  1.3.0 and two in 1.4.0; a no to the one would answer both, but an answer is never
  derived from another question's, so they are asked again too.
- **Case 1's COFA finding.** On both of its dates (2019 and 2021) the old growth release
  is 1.3.20180101, which has no COFA rule, so the finding is *absent in the release*:
  not raised and not cleared.
- **Still not assessed.** 11 block dates leave at least one instrument uncovered: the
  1999 permit date (every instrument; it predates FRPA), six more 2015–2016 dates for
  block crossings (before the first archived Water Sustainability Act, 7 September
  2016), four February–May 2018 dates for FPPR practices (the early-2018 gap), and one
  2015 date for land status.

The 60 ha cutblock limit is `bc.fppr` rule `limit-60`. It already had a historical
release; it is not a rule newly introduced by the forest permit pack. The new
synthetic replay regression confirms that a 75 ha invented block still raises
that finding on a supported 2016 date while a 1999 permit date stays unassessed.

The repeatable command is:

```sh
node --import tsx scripts/legal-rules/backtest-dates.ts /private/cases.json /private/results.json
```

The [framework guide](../../packages/legal-rules/FRAMEWORK.md) defines the input.
The command uses the same release selection, answer transfer and evaluator as the
planner; preserves record/reviewer passes and block/crossing assessments; reports
missing dates and uncovered releases; and excludes identifiers and free-text
evidence from the output. Its paths must be outside the repository.

## Verification

The integrated targeted run passed **644 tests across 67 test files**; two existing
optional tests remain skipped. All **14 Python importer tests** passed. The changed
TypeScript entry points and their dependencies passed a focused strict typecheck;
changed JavaScript/TypeScript passed ESLint and Prettier. Generated pack and current
coverage-book checks passed, and no previously published pack file changed.

The repository-wide TypeScript attempt exceeded this environment's memory limit.
It is not reported as passing; the normal pull-request Checks workflow remains the
repository-wide gate. The focused typecheck does not substitute for that gate.

The regression suites cover legal commencement and coverage boundaries, fixed-order
historical provenance, every dated quote and source window, COFA omission versus a
cleared finding, former FRPA s. 21, the 60 ha FPPR finding, owner-type mapping and
privacy, jurisdiction precedence/conflicts, incomplete reads, answer/claim retention
and future decisions. The whole-PDF parser has offline tests for printed windows,
section indexing, future-amendment separation and rejection of another enactment.

Browser scenarios for Local Government adoption and unresolved First Nations
ownership are included. They could not run in this environment: no Chromium binary
was installed and the official Playwright download endpoint returned HTTP 403.
This is an unexecuted browser check, not a passing result.
