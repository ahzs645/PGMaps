# Reviewing a block under the law as it stood: back-test, 28 November 2026

The block planner could review a block only under the law as it stood in November 2026: every release covered a window of a few days, so a review dated to a harvested block's permit issue date assessed nothing. This note records how the law as it stood earlier was stored, the dated releases built from it, and what the back-test of 27 November 2026 shows when its 22 harvested blocks are reviewed on their permit's issue date and on the date harvest started. The cases are numbered as in that back-test; their openings, licences and places stay out of the repository.

The rules are in [the planner contract](../forestry-patch-scenarios.md), **The law as it stood on an earlier date**.

## Where the earlier law comes from

BC Laws keeps three things for a past date. Only the first is used.

| What                                   | Address                                                                                                                                                                                                                                             | Used?                                                                                                                                         |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Archived consolidations, whole, as XML | `civix/document/id/consol<N>/consol<N>/<id>/xml` for Acts (about twice a year since 1997, consolidation 46 is 7 July 2026); `loo<N>/loo<N>/<id>/xml` for regulations (three times a year to April 2017, then each 31 December, to 31 December 2025) | Yes: every stored version                                                                                                                     |
| Point-in-time pages, `<id>_pit`        | `civix/document/id/complete/statreg/<id>_pit/xml`                                                                                                                                                                                                   | Only the dates of each change and the sections it names, to bound a window. Its "BEFORE amended" text is never stitched into a stored version |
| Whole-version PDFs                     | `civix/document/id/crbc/crbc/<id>_pit_<yyyy_mm_dd>`                                                                                                                                                                                                 | Not yet. Needed only where no consolidation holds a version (below)                                                                           |

A consolidation lists a regulation under the Act it is made under; some carry a numbered prefix there (the Private Managed Forest Land Council Regulation is `11_182_2007`), which the importer finds by walking that Act's folder. An Act's id in a consolidation carries `00_` (`00_02069_01`), and the Forest Act is read whole as `96157_00_multi`. The Water Sustainability Act is in no consolidation before it came into force.

Histories were read for the 13 statutes and regulations the in-scope packs cite: FRPA, the FPPR, the Forest Act, the WLPPR, the Private Managed Forest Land Act and its three regulations, the Mineral Tenure Act, the Mines Act, the Government Actions Regulation, and the Water Sustainability Act and Regulation (19 or 20 consolidations each, 2014 to 2026; 812 kB of fingerprints, no text). Thirty-eight whole versions were stored, the ones the back-test's dates need (9.9 MB).

Older consolidations print a space before punctuation after an inline element ("the Forest Act ;"); the importer drops it so the words compare with today's text. The FPPR §52(1) comparator difference is a publication discrepancy, not evidence of a change in law; see the [source correction](#fppr-52-retention-source-correction) below.

## How a window is bounded

A dated release covers only the dates on which every section its instrument's releases cite printed the words of the version it reads. A recorded change to one of those sections ends a window. A change the point-in-time record does not list is known only to fall between two consolidations, and the days between them stay uncovered. Three such gaps matter here:

- **The FPPR's s. 52 table, 2018.** The change from ">" to "≥" is in no point-in-time note. The FPPR pack's rules cite s. 52, so no FPPR release covers 1 January to 30 December 2018.
- **The FPPR's definitions, 25 June to 9 December 2018.** Section 1 changed on both dates, and no consolidation falls between them: the version exists only as the PDF `14_2004_pit_2018_06_25`. The land status pack (which quotes "agreement holder") and the FPPR crossing pack (which reads "fish stream") are uncovered there.
- **The Forest Act, 28 July to 17 December 2015.** Sections 22.2 and 43.55 changed on 28 July and s. 1 on 18 December; no consolidation falls between. The land status pack is uncovered there.

The Water Sustainability Act came into force on 29 February 2016 but first appears in the consolidation of 7 September 2016, and nothing earlier confirms its words, so the water crossing pack starts on 7 September 2016.

## The releases added

Each is a shipped release's rules read in the past versions named. The patch number is the date the window opens.

| Release                                                  | Window                                             | Text read                                 | Rules    | What the past text changes                                                                                                                                                                                                                                                                                                               |
| -------------------------------------------------------- | -------------------------------------------------- | ----------------------------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bc.fppr@1.3.20140630`                                   | 2014-06-30 to 2017-12-31                           | FPPR as at 31 Dec 2017                    | 26 of 30 | Sections 4.33, 4.44, 4.51 and 34.6 were not in the regulation: the shortened public review, amendment and map screens are out, and so is every §4.51 exemption. Original replay release used the strict symbol printed in the archived HTML. Kept for reproducibility; the active date selector uses the corrected successor below.      |
| `bc.fppr@1.3.20181231`                                   | 2018-12-31 to 2021-03-10                           | FPPR as at 31 Dec 2020                    | 26 of 30 | The same four rules and the §4.51 exemptions out                                                                                                                                                                                                                                                                                         |
| `bc.fppr@1.3.20210311`                                   | 2021-03-11 to 2024-03-31                           | FPPR as at 31 Dec 2022                    | 26 of 30 | The same                                                                                                                                                                                                                                                                                                                                 |
| `bc.fppr-crossings@1.0.2014…–1.0.2021…` (4)              | 2014-06-30 to 2018-06-24; 2018-12-10 to 2023-06-25 | FPPR                                      | 7 of 7   | §4.51's exemption out. The fish stream definition and ss. 55–57, 72, 73 print the same words                                                                                                                                                                                                                                             |
| `bc.land-status@1.1.2016…–1.1.2021…` (6)                 | 2016-02-29 to 2018-06-24; 2019-04-01 to 2023-06-25 | Forest Act, FRPA, FPPR, PMFLA, WLPPR      | 12 of 12 | Until April 2024 the Forest Act said a woodlot licence "give[s]" and a tree farm licence "grant[s]" the exclusive right, where it now says "must": the same effect, quoted as printed. Before 7 March 2017 there was no reduction for BCTS licences (ss. 45(1)(f.2), 43.3(1)(g.3)), so those two exceptions are out of the first release |
| `bc.mineral-tenure@1.0.20150401`, `1.0.20170307`         | 2015-04-01 to 2020-08-13                           | Forest Act, Mineral Tenure Act, Mines Act | 5 of 5   | Until 14 August 2020 the Mines Act gave the permit and the written exemption to the chief inspector, not the chief permitting officer: `pit-permit` says so, with its own quote                                                                                                                                                          |
| `bc.mineral-tenure@1.0.20200814`                         | 2020-08-14 to 2023-07-14                           | The same                                  | 5 of 5   | None                                                                                                                                                                                                                                                                                                                                     |
| `bc.private-managed-forest@1.0.20140701`, `1.0.20160229` | 2014-07-01 to 2019-06-30                           | The three PMFL regulations                | 13 of 14 | The Council Regulation's s. 14.1 (drinking water) came into force on 1 July 2019: `drinking-water` is out                                                                                                                                                                                                                                |
| `bc.private-managed-forest@1.0.20190701`                 | 2019-07-01 to 2025-12-31                           | The same                                  | 14 of 14 | None                                                                                                                                                                                                                                                                                                                                     |
| `bc.woodlot-practices@1.0.20150505`, `1.0.20160229`      | 2015-05-05 to 2023-06-25                           | WLPPR                                     | 20 of 20 | Section 39(1)(h) did not yet name a trail-based recreation area: the exception is worded and quoted as printed                                                                                                                                                                                                                           |
| `bc.forest-operations@1.0.20140530`                      | 2014-05-30 to 2024-03-31                           | FRPA and FPPR                             | 0 of 13  | Neither FRPA's forest operations plans (ss. 2.35–2.49) nor FPPR Part 2.1 was in any consolidation to March 2024. The release has no rules: none of its provisions was law on those dates                                                                                                                                                 |
| `bc.omineca.visual-quality@1.1.20140422`                 | 2014-04-22 to 2025-12-31                           | GAR and FPPR; the 2005 and 2006 orders    | 10 of 10 | None. The orders were made in 2005 and 2006                                                                                                                                                                                                                                                                                              |
| `bc.water-crossings@2.0.2016…–2.0.2019…` (3)             | 2016-09-07 to 2023-08-31                           | Water Sustainability Act and Regulation   | 18 of 18 | None. Section 39 of the Regulation changed in paragraphs no rule cites                                                                                                                                                                                                                                                                   |

Packs left alone, as asked, and the dated releases they would need:

- **`bc.forest-permits` 1.4.0** (changed on `claude/review-questions`). It cites FRPA ss. 3, 4, 10, 15.1, 20.22, 20.23, FPPR ss. 14, 33, 34.2, 34.5 and Forest Act ss. 52.02, 52.05, 117, 209, 215, 223. FRPA s. 15.1 and FPPR ss. 34.2 and 34.5 (forest operations maps) and Forest Act ss. 52.02, 209 and 215 need checking for when they came in; FRPA s. 3 changed in 2023 and 2024, and FPPR s. 14 on 11 March 2021.
- **`bc.mackenzie.biodiversity` 1.2.0** (same branch). Its orders date from 2008 and 2010, so a dated release needs only the window those orders set.
- **`bc.block-crossings` 1.1.0** (same branch). Water Sustainability Act s. 11 is unchanged since the Act's first consolidation, so one release from 7 September 2016 would cover the back-test.
- **`bc.omineca.old-growth`** (left alone). Its orders date from 2001 to 2010, but its COFA rules rest on the 2022 letter of expectations and so did not exist before it.

## The back-test, reviewed on its own dates

Each case's answers from the earlier back-test (pass A, the record; pass B, a careful reviewer) were given to the release the date picks; an answer moves only to a release that asks the same question the same way. Case 12's harvesting authority was not found, so it has a harvest date and no issue date. Case 22's permit was issued in 1999, under the Forest Practices Code.

How many of the 43 review dates each pack assessed (it was 0 of 43 for every pack before):

| Pack                                                                                         | Assessed                | Not assessed, and why                                                                                                                                              |
| -------------------------------------------------------------------------------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Land status                                                                                  | 39                      | Case 20's issue date (Forest Act, 2015 gap); case 2's harvest and case 18's issue date (FPPR definitions, version only as PDF); case 22's issue date (before FRPA) |
| Woodlot practices, private managed forest, mineral tenure, forest operations, visual quality | 42 each                 | Case 22's issue date                                                                                                                                               |
| FPPR                                                                                         | 36                      | The six dates in 2018 (cases 2, 7, 9 twice, 18, 19: the s. 52 table's unrecorded change); case 22's issue date                                                     |
| Cutting and road permits, old growth, Mackenzie biodiversity, stream crossings on the block  | 0                       | Left alone (above)                                                                                                                                                 |
| Water crossings, per crossing                                                                | 45 of 46 crossing-dates | Case 7's issue date (June 2016, before the Act's first consolidation)                                                                                              |
| FPPR at a crossing                                                                           | 38 of 46                | The 2018 definitions window (cases 2 and 18)                                                                                                                       |

What changes against a review on 17 November 2026, both passes:

- **No finding is raised or cleared by the older text.** In every case and on every date, the rules raised under the dated releases are the same as under the current ones: case 1 and others still raise `limit-60` (cutblock size) on their dates, and the visual quality findings stay where the order applies. The differences in the older text fall on facts the back-test does not give: a riparian basal area of exactly 20% or 10%, a claimed §4.51 exemption, a BCTS reduction claimed before March 2017, a Mines Act exemption.
- **Packs with no dated release still say so.** On the cases' own dates the old growth, permit, Mackenzie and block crossing packs read _Not assessed on this date_, as every pack did before, so case 1's `cofa` finding is not shown for its dates; it is not cleared either.
- **Exceptions a past date did not have are no longer offered.** Every FPPR rule loses its §4.51 exemption before April 2024, and the forest operations plan pack raises nothing before then, because the regime did not exist.
- **Case 22.** Its 1999 permit date is _Not assessed_ for every pack: the Forest Practices Code is not stored, as decided. Its 2016 harvest date is assessed like the others.

Nothing here says a block complied.

## Next steps

1. Read the whole-version PDFs where no consolidation holds the version (the FPPR from 25 June 2018, the Forest Act from 28 July 2015), keeping the extracted text with the PDF's address and checksum and saying it came from the PDF. That covers cases 2 and 18 on those dates, case 20's issue date, and, once the 2018 PDF shows which table s. 52 printed, part of the FPPR's 2018 gap.
2. Dated releases for the four packs left alone, once the other branch is merged.
3. Store the Water Act (in force until 29 February 2016) before covering crossings before then; until it is stored the water crossing pack starts on 7 September 2016.

## Follow-up implementation

The four held-aside packs now have dated specifications and releases; Local Government
and First Nations parcels are also handled. Source windows, the COFA cutoff, remaining
coverage gaps and new regression evidence are documented in
[the follow-up](dated-forestry-followup-2026-11-28.md). The table above records the original
run and has not been rewritten to imply a new result. The original 22-case run has
since been repeated with its externally held facts and dates through the checked replay
command, without committing case evidence; [its counts are in the follow-up](dated-forestry-followup-2026-11-28.md#the-original-22-cases-rerun).

### June–December 2018 regulation follow-up

The [whole King's Printer FPPR PDF](https://www.bclaws.gov.bc.ca/civix/document/id/crbc/crbc/14_2004_pit_2018_06_25)
(104 pages, SHA-256 `da3077a714e0eafc2e6d79fabf1084cef45416a4493cb9b7836693a1711e0132`)
prints **June 25–December 9, 2018**, inclusive. Its §1 supplies the agreement-holder
and fish-stream definitions. Its §52(1) table (printed page 60, PDF page 68)
shows at least 20% for the higher category and at least 10% for the lower one,
so the new practice release does not raise the basal-retention finding at
exactly those percentages. The signed original below explains why this is not evidence of a threshold change.

New practice, land-status and FPPR crossing releases select that whole-source
window. The land-status release also passes the citing-section checks for the
companion Acts and regulations; it does not simply reuse the regulation date
as proof of the Acts. Date selection and the threshold are tested with invented
inputs. The old replay counts above are unchanged.

A [December 10, 2018–February 4, 2021 whole PDF](https://www.bclaws.gov.bc.ca/civix/document/id/crbc/crbc/14_2004_pit_2018_12_10)
(105 pages, SHA-256 `faa416cda20528fa22a468dfb15ecfa75301320b8b325112e12bdc3b1b76a6b9`)
also prints those same §52(1) thresholds. It shares the whole-window dates of an
installed XML source, so the importer saves it under a distinct `-pit-pdf`
key; it never replaces installed XML. Date and quote validation explicitly
use the edition linked by each release. The December practice release ends
December 30 before the existing release resumes. The December land-status
release runs through March 31, 2019, after also verifying its companion
sources. The December 10 FPPR crossing release already existed and is unchanged.

The original replay did not cover FPPR practices from January 1 through June 24, 2018. See the signed-table reconciliation below for the successor coverage. The July 2015 Forest Act and pre-September 2016 water Act gaps are separate.

To locate the missing whole Acts for the April–July 2024 permit gap, the
[King's Printer](https://www.bclaws.gov.bc.ca/contact-us.html) can be asked for
publisher-issued copies of FRPA, S.B.C. 2002, c. 69 and Forest Act, R.S.B.C.
1996, c. 157 **as in force on June 15, 2024**, with version identifiers and reuse
terms. Confirm each cited section across April 1–July 14 rather than treating a
single edition date as proof of the whole window. [Prince George Courthouse Library](https://www.courthouselibrary.ca/about-us/locations-contact-information/prince-george)
also offers on-site access to [Quickscribe](https://www.courthouselibrary.ca/how-we-can-help/legislation-case-law/subscription-databases/quickscribe)
as a comparison and locator. No enquiry was sent.

### Replay follow-up: validate the cohort and reselect the old defaults

Use the original exported case evidence, not the numbered findings table. If the producing
workstream kept planner exports instead of a replay envelope, adapt them outside Git: retain
the original review dates, selected releases, fact sets and exception claims separately for the
record and reviewer passes, keeping the crossing order consistent. A findings-only report
cannot recover those inputs. Then run:

```sh
node --import tsx scripts/legal-rules/backtest-dates.ts /private/cases.json /private/results.json --original-profile --expect-original-counts
```

The strict count check requires 22 cases, 43 block-dates and 46 crossing-dates **in each
pass**, with both passes and matching crossing counts per case. Counts and ordinal positions
cannot prove case or crossing identity; establish that from the original evidence before
calling the replay exact. The output reports the selected release, baseline release and
source-window coverage per row. Reviews selecting two releases of one instrument are rejected.

The original profile retained permit 1.3.0, Omineca old-growth 1.2.0, Mackenzie biodiversity
1.1.0 and block-crossings 1.0.0. All four are still installed for the original baseline,
but the current profile no longer selects them. Without the explicit original-profile flag
the planner's normal replay behavior leaves those selections alone, which could silently
leave the old gaps in a replay with the right case totals. With the flag, **only those four
former block defaults** get reselected from the current profile for the requested date.
The original baseline still evaluates on its original release, unchanged facts and claims
use the normal transfer rules, and unsupported dates stay unassessed.

The automated verification uses invented cases for the full matrix shape, deliberate
crossing-count mismatches, and all four former release keys. It also checks the first and
last day and the neighboring days of every configured release window, including the
current permit/FOP date rollover. This is not a replay of the original harvested blocks.

A separate live source-date smoke test used five distinct public openings from
[DataBC RESULTS – Openings](https://catalogue.data.gov.bc.ca/dataset/results-openings-svw).
The WFS request filtered public opening geometry to a Prince George area box
(`-123.15,53.8,-122.55,54.15`), required a disturbance end date, and sampled up to three
features in each selected 2018 or 2024 window. The query was a bounded spot check, not a
census or a reproducible ordering of every feature. The five rows had three distinct
recorded disturbance start dates:

| Recorded start    | Openings | Replay date-coverage check                                                                                                              |
| ----------------- | -------: | --------------------------------------------------------------------------------------------------------------------------------------- |
| February 10, 2018 |        2 | FPPR practice unassessed; land status and permit packs had date coverage.                                                               |
| October 1, 2018   |        2 | June 2018 FPPR and land-status releases selected; permit pack had date coverage.                                                        |
| June 10, 2024     |        1 | Permit, FPPR practice and land-status packs all reported an uncovered date. Their other source requirements must be checked separately. |

The harness used those dates only, not disturbance dates as proof of actual harvest,
tenure, exceptions, crossings or compliance. It passed no facts; covered rules therefore
still reported missing evidence. The original-cohort guard rejected the smaller sample.
No opening identifiers, geometries, reviewer inputs or raw records are committed.

### Public cases: cutblock-size exceptions are evidence checks, not clearance

- **Dry Creek.** The [Forest Practices Board report FPB/IRC/203, printed pp. 9–10](https://www.bcfpb.ca/wp-content/uploads/2016/12/IRC203-Dry-Creek.pdf#page=11) supports the stand-level design but found the landscape spatial and temporal pattern inadequately considered. The Board could not determine whether the intended landscape result was achieved. The report's 454 ha cutblock figure and its 61 ha of mapped reserves are not verified net area to be reforested (NAR).
- A [public RESULTS opening](https://catalogue.data.gov.bc.ca/dataset/results-openings-svw) matched Dry Creek by block, TFL and district (04Q-09, TFL 8, Selkirk). Its disturbance start is June 24, 2013 and end September 17, 2014. The full day on the end record is consistent with the Board's month, not a replacement for the start. The corresponding [RESULTS standards units](https://openmaps.gov.bc.ca/geo/pub/wfs) return mapped net-area fields of 335.1 and 27.8 ha (362.9 ha combined). That is a public candidate, not verification of the operative site plan or statutory NAR. DataBC's opening gross area is 445.4 ha and must not be used in the statutory threshold either.
- The planner's first stored FPPR practice window opens June 30, 2014. The actual recorded start is unassessed. A **sensitivity-only** run on the reported end date with 362.9 ha entered as the candidate NAR raises the 40 ha finding. This does not establish the rules at the actual start, which authority set the operative dates, or whether the block satisfied an exception.
- **Lhtako Dene.** The [Board's closure letter, printed p. 3](https://www.bcfpb.ca/wp-content/uploads/2017/07/IRC207-Lhtako-Dene-Closing-Letter.pdf#page=3) describes a separate path through an approved landscape-biodiversity strategy and confirms the required connectivity assessments were completed. The test demonstrates pending versus recorded approval using invented dates and NAR. The letter alone does not give the exact FSP approval date or operative NAR and is not a whole-block replay.

The existing combined FPPR exception is conditionless in the installed releases, so the planner no longer lets a salvage or catastrophic signal create or switch to that claim. A reviewer can attach the signal as evidence after explicitly selecting the claim. The planner and printable summary distinguish that manual claim from a checked condition. No saved pack or engine standing changes. For a future pack revision, separate [FPPR §64(2)(a)(i) and (ii)](https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/14_2004#section64), require the shared §64(2)(b) evidence, and keep the approved FSP route separate. Do not carry the old combined assertion automatically into either new route. These two public cases are separate from the original 22-case rerun documented above.

## FPPR §52 retention source correction

The [signed Order in Council 17/2004](https://www.bclaws.gov.bc.ca/civix/document/id/oic/arc_oic/0017_2004#page=35) prints the original §52(1) table on schedule page 34 (PDF page 35). Visual inspection at 150 dpi shows an underline on each applicable “greater than” sign: **at least 20%** for S1-A, S1-B, S2 and S3; **at least 10%** for S4, S5 and all wetland and lake classes. S6 has no §52(1) numerical minimum. The PDF SHA-256 was `d5229a462407f8c54b7507aa85d5dc06f39f28d84ba69c5a1cd6f6ee8a5698eb`. The OCR layer loses or misreads several underlines and is not the authority for this table.

The archived BC Laws HTML and the Gazette's HTML print strict signs. The signed table agrees with the [June 2018 point-in-time PDF](https://www.bclaws.gov.bc.ca/civix/document/id/crbc/crbc/14_2004_pit_2018_06_25#page=68); the [June 2018 amendment](https://www.bclaws.gov.bc.ca/civix/document/id/lc/bcgaz2/v61n13_124-2018) changed a district definition, not the table. The apparent switch in the editions does not establish a June change in the legal thresholds.

The successor practice release `bc.fppr@1.3.2014063001` keeps the June 30, 2014–December 31, 2017 window. Its numerical screen raises a finding only below the applicable minimum. An exact minimum does **not** establish compliance: §52(1)(b) representativeness and applicable §52(2) bank stability remain separate. The archived HTML is still stored and identified as printed; the successor's quote does not repeat the disputed symbols. The old release and prior replay snapshots remain reproducible. An existing saved case pinned to the old release is not silently migrated; reselect the date using the current profile for a fresh assessment.

### Early 2018: using the complete edition already in the archive

[BC Laws' whole December 2017 consolidation](https://www.bclaws.gov.bc.ca/civix/document/id/loo103/loo103/14_2004#section52) is already stored for the period ending June 24, 2018. Compared with the [whole December 2018 consolidation](https://www.bclaws.gov.bc.ca/civix/document/id/loo104/loo104/14_2004#section52), only §52 differs among the practice pack's cited provisions. The stored §52 blocks match after substituting the six comparator glyphs in its table. The signed order confirms the inclusive signs, and the [2018 amendments bulletin](https://www.bclaws.gov.bc.ca/civix/document/id/regulationbulletin/regulationbulletin/2018cumulati) records no intervening §52 amendment.

The new practice release `bc.fppr@1.3.20180101` is limited to January 1–June 24, 2018. Its installation check accepts only this release's exact §52 fingerprint pair (`9c5a3fefd46c27d7` / `8883c3baccc7cf67`) and rejects a recorded change or any other cited section difference between the comparison editions. It preserves the official texts, their checksums, prior releases, and old replay snapshots. This does not extend the Water Act, permit, land-status or crossing packs. The four early-2018 practice dates identified in the original replay now fall in the supported window; the private case bundle was not rerun for this follow-up.
