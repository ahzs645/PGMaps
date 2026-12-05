# Forest permit releases by date

Reviewed against the stored whole BC Laws texts on 28 November 2026. The dated specification is `packages/legal-rules/dated/bc-forest-permits.json`; the existing current `1.4.0` release is preserved.

## December 3, 2026 update

Release `1.5.0` separates BC Timber Sales map rules under FRPA §15.2 and FPPR §§34.7 and 34.9 from the FSP holder’s permit rules. The corrected dated releases `1.5.20240715`, `1.5.20260101` and `1.5.20260521` use the existing historical intervals. The February 2026 whole FPPR PDF was checked against the November XML for §§34.7 and 34.9 with the same section comparison used for the earlier permit rules. The `1.4` releases below remain available for saved reviews. The April 1 to July 14, 2024 gap still requires whole texts of the FRPA and Forest Act for that period.

## Installed coverage

| Release        | Inclusive review dates | Reading of the law                                                                                                                                                                     |
| -------------- | ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `1.4.20140530` | 2014-05-30–2021-03-10  | Former FRPA §§3, 4, 10 and 21; FPPR §§14 and 33 before the 2021 amendment.                                                                                                             |
| `1.4.20210311` | 2021-03-11–2023-06-25  | The same earlier FSP duties, with the amended FPPR §14 text.                                                                                                                           |
| `1.4.20230626` | 2023-06-26–2023-07-14  | The whole official point-in-time FPPR PDF supplies the short interval missing from the annual XML archives. The community salvage licence site-plan exception remains.                 |
| `1.4.20230715` | 2023-07-15–2024-03-31  | Forest Act Part 15 special purpose area rules begin. The community salvage licence provisions have been repealed. FSP compliance still rests on former FRPA §21.                       |
| `1.4.20240715` | 2024-07-15–2025-12-31  | FOM, new cutting permit and forest landscape/FOP rules are now present. FRPA §20.22 replaces the former §21 duty, and §20.23 protects the applicable plan at the relevant permit date. |
| `1.4.20260101` | 2026-01-01–2026-05-20  | FPPR §14(4) repealed. The FDU screen still reads §§14(1)–(3); no previous finding relied on former §14(4).                                                                             |
| `1.4.20260521` | 2026-05-21–2026-11-16  | Separate BC Timber Sales contract logging authorization checks for operational plan, preserved plan date and the operating-period map.                                                 |

These are **cited-section windows**, which may extend beyond the whole instrument's most recent amendment date. The history reader verifies the union of sections cited by all releases of this instrument against section fingerprints and the official point-in-time amendment dates. A change elsewhere in an Act does not, by itself, end the window for an unchanged cited section. A differently extracted PDF is not compared against XML hashes as if formatting differences were a legal amendment.

The beginning of coverage is the earliest stored whole consolidation that proves these sections, not a claim that the underlying duties began in 2014.

## Material changes

### Before July 2024, the FSP compliance duty is section 21

The [September 2016 whole FRPA consolidation](https://www.bclaws.gov.bc.ca/civix/document/id/consol30/consol30/00_02069_01) and [September 2023 consolidation](https://www.bclaws.gov.bc.ca/civix/document/id/consol41/consol41/00_02069_01) contain the former §21. It requires the intended results in the plan to be achieved and the strategies to be carried out. Its subsections (2), (2.1) and (2.2) keep the obligation in place after expiry or removal of the holder or timber sales manager unless an applicable plan for the same area identifies a replacement provision.

The earlier releases cite that section, use its replacement exception and ask a question that does not refer to the later §20.23 regime. They do not substitute today's §20.22 citation into an older review. Their §3 finding concerns the activities the older text actually restricted: the holder's harvesting and road construction, and the timber sales manager's listed licence, road-permit and access-road activities. It does not assert the later general ban on applying for a cutting permit.

The former §3 definition also included pulpwood agreements and, until 15 July 2023, community salvage licences. The earlier tenure question offers these expressly and the FSP scopes include them. The community salvage site-plan exception is therefore reachable when that historical tenure is selected. Because the historical choice list differs, changing to an earlier date requires a fresh tenure answer, even where an unchanged modern choice might appear applicable. No historical tenure is inferred from today's “Another licence or permit” answer. A back-test using only the saved modern answers may consequently show missing evidence until the reviewer answers the dated question.

The [FRPA point-in-time record](https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/02069_pit) dates the relevant changes:

| Change                                                                                                                | Effective date | Consequence in a dated release                                                        |
| --------------------------------------------------------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------- |
| FRPA §3(0.1), definition of licence, paragraph (c), community salvage licence repeal; 2021-38-70 / B.C. Reg. 158/2023 | 2023-07-15     | New earlier-law release uses the post-repeal whole text.                              |
| FRPA §3(2)(b), road-permit wording; 2023-43-121 / B.C. Reg. 62/2024                                                   | 2024-04-01     | The preceding release stops on 31 March.                                              |
| FRPA forest operations map provisions, including §15.1; B.C. Reg. 163/2023                                            | 2024-04-01     | No FOM rule or question appears before commencement.                                  |
| FRPA §3 and the forest landscape plan regime; 2021-37-35 / B.C. Reg. 219/2024                                         | 2024-07-15     | The forest landscape area condition enters the rule scopes only in the later release. |
| Former FRPA §21 repealed; 2021-37-44 / B.C. Reg. 219/2024                                                             | 2024-07-15     | Earlier releases use §21; the later release uses §§20.22–20.23.                       |
| FRPA §3(2), timber sales manager activities; 2026-14-14                                                               | 2026-05-21     | New contract logging authorization release uses the July whole Acts.                  |

The pre-July-2024 releases retain the `landscape-area` fact as unused linkage metadata because another instrument links to it across installed releases. None of their rule scopes or conditions reads it. It cannot suppress an earlier FSP duty. The historical wording of `fsp-standing` and `fsp-replacement` differs from the current questions, so their answers require a fresh historical assessment instead of being silently copied when the date changes.

The new July-2024 release also makes the interaction between §§20.22(4) and 20.23 explicit. Its replacement question and exception require evidence that the earlier provision is not kept applicable by the plan at permit issue, an amendment adding the area, or the timber sale licence advertisement date. A later plan amendment or replacement alone cannot satisfy that question. Its action no longer suggests amending the plan immediately before harvest as sufficient. The existing current release is immutable: its less qualified replacement question and action should be corrected in a separately versioned follow-up, rather than rewriting earlier saved reviews.

### FPPR section 14 and the site-plan exception

The [FPPR point-in-time record](https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/14_2004_pit) identifies the 11 March 2021 change to §14(3)(k), the 1 April 2024 change to that paragraph, the 15 July 2023 repeal of §33(1)(c), the 1 April 2024 commencement of Part 3.1 (§§34.1–34.11), and the 1 January 2026 repeal of §14(4).

The [2022 annual consolidation](https://www.bclaws.gov.bc.ca/civix/document/id/loo108/loo108/14_2004) supplies the March-2021 wording. The [2023 annual consolidation](https://www.bclaws.gov.bc.ca/civix/document/id/loo109/loo109/14_2004) supplies the post-July-2023 wording. The [2024 annual consolidation](https://www.bclaws.gov.bc.ca/civix/document/id/loo110/loo110/14_2004) supplies §§14, 33, 34.2 and 34.5 for the 2024–2025 release.

Before 15 July 2023, the cutblock site-plan exception expressly includes a community salvage licence holder. It disappears from the later release along with the repeal. The question whether a specified area is identified in the FDU continues to use §14(2)–(3), including the four-month reference date, with an exact quote from each stored text.

### Forest Act provisions are not applied before their commencement

The [Forest Act point-in-time record](https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/96157_pit) dates Part 15, §§180–225, to **15 July 2023** (2021-38-62; B.C. Reg. 153/2023). That includes the special purpose area provisions §§209, 215 and 223. The [September 2023 whole Act](https://www.bclaws.gov.bc.ca/civix/document/id/consol41/consol41/96157_00_multi) supplies their original operative wording. Those rules and their questions are absent from earlier releases.

Part 3.1, §§52.01–52.13, including the current cutting-permit requirement §52.02, commenced **1 April 2024** (2023-43-38; B.C. Reg. 62/2024). The 1 April amendments also changed wording in §§209 and 215 relating to cutting permits. On **15 July 2024**, §52.05 was renumbered and amended to distinguish forest landscape areas, and the corresponding road-permit grounds in §117 changed. The [October 2024 whole Act](https://www.bclaws.gov.bc.ca/civix/document/id/consol43/consol43/96157_00_multi) supplies the later release.

Omitting the current §52.02 rule before its enactment is not a finding that earlier harvest needed no authorization. It means this pack does not invent a replacement rule from a different provision or retroactively apply the 2024 one.

## Whole point-in-time PDF sources

Two complete official FPPR PDFs were captured:

- [26 June–14 July 2023](https://www.bclaws.gov.bc.ca/civix/document/id/crbc/crbc/14_2004_pit_2023_06_26), used by the short dated release.
- [1 April–14 July 2024](https://www.bclaws.gov.bc.ca/civix/document/id/crbc/crbc/14_2004_pit_2024_04_01), stored for a later complete release once matching whole Acts are available.

`scripts/legal-rules/import_bclaws_pdf_versions.py` supports only the FPPR document for which its layout checks were written. It verifies the exact official document URL, PDF signature, regulation number and title, and a consistent printed start/end window. It keeps the complete extracted text, records the PDF SHA-256, and indexes the main regulation's paragraphs against its contents. Schedules and the separately labelled amendments not in force remain in `wholeText`; their numbers are not allowed to masquerade as operative main sections. The PDF remains the authority for tables and layout.

The history rows carry `method: "point-in-time-pdf"`, the PDF fingerprint, the official URL and its printed inclusive `inForce` range. The source reader rejects an unrelated source or mismatched date instead of inferring a window. No “BEFORE amended” fragments are stitched into a law copy.

Reproduction, with a caller-supplied cache directory:

```sh
python scripts/legal-rules/import_bclaws_pdf_versions.py --source bc.fppr --from 2023-06-26 --cache /path/to/cache
python scripts/legal-rules/import_bclaws_pdf_versions.py --source bc.fppr --from 2024-04-01 --cache /path/to/cache
python -m unittest discover -s scripts/legal-rules -p 'test_import_bclaws_pdf_versions.py' -v
```

## 2026: whole text, cross-format comparison and the May change

The King's Printer's [February FPPR PDF](https://free.bcpublications.ca/civix/document/id/crbc/crbc/14_2004)
has 135 pages. It is an unofficial whole consolidation current to February 10,
2026, and prints January 1, 2026 as its last amendment. The checked PDF has
SHA-256 `c980191a8d4616198e8cd0603d7de9c55451b73953a68624aa6deba3b7d1b9a6`.
The alternate host matters: this address is unversioned and can serve a later
edition. The importer rejects a changed edition rather than relabelling it.
The full extraction, source URL and fingerprint are stored; the PDF bytes are
not in the repository.

This is not a printed point-in-time span. Its whole index is bounded by the
January amendment and February currency dates. For §§14, 33, 34.2 and 34.5 only,
the importer compares operative clause labels and text with the
[November whole XML and HTML](https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/14_2004),
confirmed current to November 17, 2026. It normalizes typography and whitespace,
not wording, and checks the [point-in-time record](https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/14_2004_pit)
for later changes to those sections. It records the confirmation hashes and
falls back to the narrower whole-text window for any set of provisions outside
the verified set. No other regulation sections receive later coverage from this
comparison. Section 14(4) is repealed in the February edition; §§14(1)–(3),
33, 34.2 and 34.5 retain the permit screen's quoted terms.

The January release keeps the earlier whole statutory citations for unchanged
cited provisions. The [January 2 FRPA](https://www.bclaws.gov.bc.ca/civix/document/id/consol45/consol45/00_02069_01)
fingerprints corroborate those provisions; the repeal of FRPA §7 is separate and
not a rule in this pack. The May release uses the whole July 7
[FRPA](https://www.bclaws.gov.bc.ca/civix/document/id/consol46/consol46/00_02069_01)
and [Forest Act](https://www.bclaws.gov.bc.ca/civix/document/id/consol46/consol46/96157_00_multi).
Whole current XML confirmations dated November 24 and the Acts'
[FRPA](https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/02069_pit)
and [Forest Act](https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/96157_pit)
point-in-time records bound just the cited provisions across the installed
range. The Forest Act's later May 28 **whole-text** boundary is not assigned
retroactively to unrelated sections; its cited contract logging provisions
were in force on May 21.

The May release gives contract logging authorizations their own tenure choice.
It checks the timber sales manager's required operational plan (Forest Act
§§51.1–51.2; FRPA §§3(2), 2.35(3)), the applicable plan preserved on the
authorization's issue or relevant area-addition date (FRPA §20.23(3)), and the
operating-period map duty (FRPA §§15.2–15.3). The map finding is not a permit
refusal, and a claimed exemption does not clear it automatically. It does not
transfer a saved generic tenure answer to the new set of choices. Neither the
original approved plan nor the authorization is inferred from map data.

Reproduce the source indexing with a cache containing the pinned FPPR edition
and confirmation, or the exact same publisher responses:

```sh
python scripts/legal-rules/import_fppr_2026_consolidation.py --cache /path/to/cache
python scripts/legal-rules/confirm_bclaws_history.py --source bc.frpa --cache /path/to/cache
python scripts/legal-rules/confirm_bclaws_history.py --source bc.forest-act --cache /path/to/cache
python scripts/legal-rules/import_bclaws_versions.py --source bc.frpa --store 2026-07-07 --cache /path/to/cache
python scripts/legal-rules/import_bclaws_versions.py --source bc.forest-act --store 2026-07-07 --cache /path/to/cache
node scripts/legal-rules/build-packs.mjs --check
```

The existing current `1.4.0` release still starts November 17 and remains
immutable. Carrying the new authorization checks and the preserved-plan
wording into a new current release, including detailed FOP content and contract
terms if desired, is a separate follow-up.

## Explicit remaining gaps

**1 April–14 July 2024:** the complete FPPR PDF is available, but the stored XML archive has no matching whole FRPA or Forest Act consolidation. The official Acts' point-in-time pages provide amendment notes and earlier fragments; those are enough to date a change but are not a whole law copy. This interval remains unassessed. It must not be covered by stretching the March release across commencement or the July release backwards across a different regime.

The original URLs for the two missing whole Acts were checked in the archived
consolidations (March 11 and October 15, 2024 fall on opposite sides of the gap).
The BC Publications date-suffixed whole-PDF routes tried for both Acts did not
resolve. The [commencement Gazette](https://www.bclaws.gov.bc.ca/civix/document/id/lc/bcgaz2/v67n05_62-2024)
is good date evidence, not a substitute for a consolidation. Find a whole
publisher-issued copy for **each** Act, index it, review the early-FOM regime
with former FRPA §21, and test all three boundaries. Do not close this gap by
affixing amendment fragments to another edition.

Dates before 30 May 2014 likewise remain outside this pack's stored coverage. These gaps report “Not assessed on this date”; they are not cleared findings.

## Verification

The focused permit tests cover both sides of each installed boundary and the explicit gaps; the older §21 duty; the absence of later FOM, cutting-permit and FOP rules and questions; the former §3 activities; community salvage and special purpose area cutoffs; and retention of the independent FPPR 60 ha finding on an older review date. They also verify that changed FSP questions do not inherit answers from a current review while unchanged design answers remain available.

The shared law-window and rule-quotation suites check every dated rule and exception against its selected whole source. The six offline PDF-reader tests cover conflicting or absent date windows, wrong source or URL, contents completeness, paragraph references, section boundaries and the separation of operative sections from schedules and amendments not in force.
