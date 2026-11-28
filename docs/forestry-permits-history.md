# Forest permit releases by date

Reviewed against the stored whole BC Laws texts on 28 November 2026. The dated specification is `packages/legal-rules/dated/bc-forest-permits.json`; the existing current `1.4.0` release is preserved.

## Installed coverage

| Release        | Inclusive review dates | Reading of the law                                                                                                                                                                     |
| -------------- | ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `1.4.20140530` | 2014-05-30–2021-03-10  | Former FRPA §§3, 4, 10 and 21; FPPR §§14 and 33 before the 2021 amendment.                                                                                                             |
| `1.4.20210311` | 2021-03-11–2023-06-25  | The same earlier FSP duties, with the amended FPPR §14 text.                                                                                                                           |
| `1.4.20230626` | 2023-06-26–2023-07-14  | The whole official point-in-time FPPR PDF supplies the short interval missing from the annual XML archives. The community salvage licence site-plan exception remains.                 |
| `1.4.20230715` | 2023-07-15–2024-03-31  | Forest Act Part 15 special purpose area rules begin. The community salvage licence provisions have been repealed. FSP compliance still rests on former FRPA §21.                       |
| `1.4.20240715` | 2024-07-15–2025-12-31  | FOM, new cutting permit and forest landscape/FOP rules are now present. FRPA §20.22 replaces the former §21 duty, and §20.23 protects the applicable plan at the relevant permit date. |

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
| FRPA §3(2), timber sales manager activities; 2026-14-14                                                               | 2026-05-21     | Do not extend an older release across this change without a new whole-text reading.   |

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

## Explicit remaining gaps

**1 April–14 July 2024:** the complete FPPR PDF is available, but the stored XML archive has no matching whole FRPA or Forest Act consolidation. The official Acts' point-in-time pages provide amendment notes and earlier fragments; those are enough to date a change but are not a whole law copy. This interval remains unassessed. It must not be covered by stretching the March release across commencement or the July release backwards across a different regime.

**1 January–16 November 2026:** the final dated release stops before the FPPR §14 amendment. Further whole-text readings and, where necessary, separate releases are needed to cover the January and May 2026 changes. The existing current release starts on 17 November 2026. Its mutable current URL is not repackaged as an archival source.

Dates before 30 May 2014 likewise remain outside this pack's stored coverage. These gaps report “Not assessed on this date”; they are not cleared findings.

## Verification

The focused permit tests cover both sides of each installed boundary and the explicit gaps; the older §21 duty; the absence of later FOM, cutting-permit and FOP rules and questions; the former §3 activities; community salvage and special purpose area cutoffs; and retention of the independent FPPR 60 ha finding on an older review date. They also verify that changed FSP questions do not inherit answers from a current review while unchanged design answers remain available.

The shared law-window and rule-quotation suites check every dated rule and exception against its selected whole source. The six offline PDF-reader tests cover conflicting or absent date windows, wrong source or URL, contents completeness, paragraph references, section boundaries and the separation of operative sections from schedules and amendments not in force.
