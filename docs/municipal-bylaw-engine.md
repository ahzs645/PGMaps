# Prince George municipal project screening

Select a property in [BC Assessment](/bc-assessment). Open **Bylaws and overlays** and expand **Project and bylaw review**. This is an advisory screen for a defined proposal. The City decides permits, variances, legal interpretations and applications. A green light cannot be inferred from any combination of findings.

[Urban studio's zoning check](urban-studio.md#zoning-check) measures a drawn proposal against the same catalogue (`municipal/catalogue.ts`) and writes the same kind of findings report.

1. The form opens on the latest observed snapshot. The register and tracked documents matched on **December 11, 12 and 13, 2026**. If today differs, the screen labels the snapshot and offers **Check today**. Unsupported dates provide amendment leads and a read-only findings report. They cannot export a replayable review. The City labels its [7850 consolidation](https://www.princegeorge.ca/sites/default/files/2026-12/BL7850_CONSOLIDATED_2026-11-30.pdf) November 30. A download date does not prove that every later amendment is included.
2. Select activities and a defined use. Screen one building or proposed lot at a time. Save each scenario before switching structures. A principal building and a detached secondary dwelling can have different setback and floor-area rules.
3. Enter verified facts and measurements. Leave missing facts blank. A GIS area, mapped utility line, historical heritage match or prior permit by itself cannot confirm a legal site dimension, connection, designation or exemption.
4. Start with discrepancies, then values outside the printed baseline and missing facts. Each finding links to its bylaw, section and PDF page. Read the entire clause, definitions, exceptions and schedules. Treat split-zone and boundary results as separate scenarios requiring a surveyed footprint. The narrowest side and the side required for vehicle access may differ.
5. Save the JSON locally. It contains PID, address, user notes, evidence summaries, public source digests and findings. Reopening on the same PID recalculates from the inputs and the loaded parcel. Keep project files outside Git. Use the separate **City register** search for other bylaw numbers, titles and source gaps.

**Export LegalKit findings** produces a read-only report. Open it in **View findings report** on the contract review page. **Save review** retains site inputs for recalculation in PGMaps or the [pg-law offline evaluator](https://github.com/ahzs645/pg-law). A reader should check the cited documents and the original observations. Both exports can contain site information.

## Comparing conflicting zones

The screen retains the assessment footprint, City footprint, and cadastral zoning attribute separately. A conflicting, dated exhibit adds its destination as another possibility. An address match alone cannot add a zone. Suffixes remain significant. The screen evaluates the same proposal against each candidate, including zone-sensitive servicing, parking and tree referrals. A code without a rule section requires more evidence.

**Verified** in the browser describes a successful SHA-256 comparison with the pinned catalogue only. **Provisional** describes an advisory comparison. **Unresolved** identifies a missing fact, conflict, review or unavailable edition. When the applicable zone is uncertain, a conditional comparison stays under review even if every alternative agrees. Saved reviews retain the source data. LegalKit exports keep the conditional result separate from the review status. Exact offline replay needs the matching engine digest.

Under § 5.18.1(b) and (d), test both the parcel and the minimum subdivision size. Each must be strictly below the printed threshold. The text pairs 4,050 m² with 0.4 ha (4,000 m²). Show both paths where the reading matters, even on a smaller AR3 parcel whose zone minimum is 4,000 m². A separate failed condition can exclude both paths. Small positive Schedule K overlaps need attention under “wholly or partly”. Edge contact alone cannot establish coverage.

For RT1, measure site width and lot width separately under §§ 2.3 and 10.6.4(1). Only flag an inherent conflict when one measurement must satisfy incompatible limits. Under §§ 2.2.4 and 4.6.6, apply a boundary as a property line on a confirmed split. Combine applicable area limits only for the same surveyed lot or portion with agreement across sources, confirmation, supporting evidence and available unconditional bounds. These comparisons remain conditional. An alternative designation from a conflicting source cannot create a split.

Section 4.6 can remove specific subdivision tests. A possible strata plan prompts verification of lot type and whole-plan compliance for RT3, RM, C, M, P and Z. Air space, dedication, utility, park, conservation and consolidation claims route affected comparisons to document review. The engine never treats an identifier as proof of exemption. Check any separately worded site requirements and the remaining maxima.

## What is covered

The dated [catalogue](../src/maps/bcassessment/bylaws/municipal/catalogue.json) contains 697 register entries, 68 base zoning sections, 1,253 principal or secondary use entries and 772 extracted numeric baselines. It recognizes all 80 codes observed in this run, preserving suffix restrictions. The register is a discovery tool. Only the following 15 PDFs are monitored as rule sources. None has been certified through this process.

| City source | Automated screen and remaining checks |
| --- | --- |
| 7850 | Zone lists, qualified uses, lot dimensions, height, storeys, yards, density, coverage, accessory structures, secondary dwellings, Z9 and Z19 table columns, small-scale housing, selected parking and conditional limits. Verify special use provisions, alternative designs, legal non-conformity, actual abutting areas, off-street parking exemptions, landscaping, loading and remaining site-specific clauses. |
| 9525, 8618 | Future land use, flood, wildfire, slope, groundwater and riparian development permit referrals, selected exceptions, service classifications and Urban overrides. Confirm adopted boundaries, project extent, exemptions, access, professional reports and actual engineering works. |
| 9030, 6343, 8285 | Annual net soil change, short-term volume, area and duration, long-term map, AG and riparian tree controls, flood setback comparisons. Confirm exemptions, the superseded OCP reference, bank measurements and professional evidence. |
| 8390, 9482, 7202, 8065 | Heritage, building, occupancy, plumbing, demolition, retaining structures, signage and highway work. Confirm designations, exact permit scope, signs and municipal authorizations. |
| 7825, 9423, 7557, 9507, 7661 | Development cost charge triggers, selected exemptions and reduction candidates, applications, fees, downtown levy and waste referrals. Obtain current schedules, individual calculations, classes and exemptions from the City. |

The engine uses the [existing map services and exhibit checks](parcel-bylaw-review.md). The indexed chronology covers 453 amendment entries. For a different date the panel shows date-filtered amendment leads only, including the basis of each parcel link. Present-day geometry can differ from the historical parcel. A published adoption date may differ from commencement. No complete historical base map, project-specific variance history or continuous lawful-use record is assumed.

## How the comparison handles uncertainty

A defined housing use selects the matching development type when blank. If these inputs disagree, resolve the conflict before comparing dimensions. A mixed building needs explicit confirmation. Split zoning, unresolved Schedule A boundaries and disputed exhibits retain the zone-specific comparisons for manual review. A legal parcel, placement survey and applicable instruments are needed before relying on them.

- Hill Avenue Z9 uses gross floor area for the 80 and 120 m² principal minima and the 90 m² combined accessory maximum. Saved ground-floor and footprint figures remain separate. RM8 checks the 1,680 m² cap in addition to the commercial percentage band.
- RM9 distinguishes the manufactured home space and the park. Z14 checks the 90 m² accessory figure and asks about the Appendix A lot exception before applying the general 845 m² maximum. Z8 keeps the combined 500 m² service limit conditional until the two site-specific exceptions are checked.
- Version 2 saves identify the engine and source data by SHA-256. The legal snapshot, latest register check and optional timestamp when maps were loaded are distinct. Calendar gaps remain unsupported. The recorded date of a map fetch cannot prove its effective date. Browser reload recalculates on the selected PID with the loaded parcel and explains version differences. Exact offline replay of version 2 requires the matching engine. Legacy reviews from a matching observation can be recalculated with the new code.

## December 13, 2026 public replay

[Machine-readable results, source URLs and SHA-256 fingerprints](research/prince-george-bylaws/municipal-backtest.json)

- All 70 pages of the [City register](https://www.princegeorge.ca/city-services/bylaw-enforcement/bylaws) matched the inventory by record ID, title, number and adoption date. The 15 tracked PDFs matched their stored hashes. Two missing attachments persisted. The inventory also identifies 23 records with low-text pages after extraction.
- Intersected 33,074 City cadastral features with 5,037 zoning features in BC Albers. Compared the City's semicolon-separated zoning attribute with zones covering more than the greater of 5 m² and 1% of each feature. **32,646 of 32,794 comparable features agreed**, with 148 differences. A total of 280 lacked one or both comparison inputs. 761 had multiple material zones. The two City datasets can share upstream information. This measures agreement only.
- Replayed 50 adopted destination footprints from 49 bylaws in both Shapely and the application's JSTS geometry code. All 50 agreed on the material discrepancy codes using the relevant edge margin after superseded areas were removed. Checked exclusion before the adoption date and inclusion on that date. Nine footprints link to adoption minutes. Eight had material gaps in GIS coverage, including 9446. The other seven were 9642, 9592, 9570, 9501, 9480, 9474 and 9459.
- Screened 15,254 application rows across building, subdivision and planning feeds. 7,684 matched one current cadastral feature by exact civic address after normalizing case and whitespace. 5,741 of those had completed status and a completion date. The 5,123 building, plumbing, demolition, sign and subdivision rows all produced their expected class referral. This checks routing from a known work category. No approval or denial prediction was tested.
- Of 227 matched, completed development permits, **132** intersected at least one of today's five OCP protection or hazard layers. The other **95** warrant historical plan and permit-reason research. Current parcel boundaries, historical designations, exemptions and other permit purposes can all affect this comparison. They are not established misses.
- Of 5,123 routed applications, 5,108 predate the November 30 consolidation. Of 95 development permits without one of the five mapped overlays, 83 predate 2025. Historical maps and the applicable decision record matter. The 217 matched, completed variance applications on 203 features are candidates for independent review.
- [Council variance benchmark](research/prince-george-bylaws/council-variances.json) records 11 public motions, 10 carried and one defeated. The 16 requested departures include 15 outside comparisons and one conditional RM3 side yard. The tests compare the clause, original printed limit and requested figure with the observed edition. They also test the exact boundary. Neither the motion result nor an inferred approval enters the engine. The cases were transcribed from the minutes separately from the address-linked candidates. The sample cannot establish historical entitlement or population accuracy.
- Checked 2,004 direct numeric comparisons against extracted parameters and tested hypothetical proposals on 11,513 mapped features across RS2, Z9, Z19, Z14 and RM9. These are regressions for input consistency and calculations. They do not validate the original interpretation.
- No independently labelled municipal project determinations were available for this run. A professional accuracy percentage would be unsupported.

### Zoning sensitivity and real file selection

With the December 13 replay, 24 of 148 differences had no common material zone. In 63 cases at least one listed code had no stored overlap. In another 14 an omitted code covered at least as much as a listed one. An area cutoff cannot reproduce those 77 records. Reducing the share from 1% to 0.5% kept the 5 m² floor and gained 20 matches while losing six. Keep small areas for site review.

The backtest compares both single-zone readings for a hypothetical 1,000 m² lot of width 25 m. At least one minimum reversed in 12 of 23 direct conflicts. First request the eight RS1 and AR3 records in District Lot 2101, then the three AF and RS2 records in District Lot 2425. The last case, Lot 21 on EPS3221, needs a plan check. Once the plan reference is supplied, the screen withholds individual minimums in that scenario. Eleven minimum reversals remain in the ordinary-lot exercise. This measures sensitivity, without establishing an actual right to subdivide. The two exhibit conflicts are separate from this comparison.

### Checks before contacting the City

- The December 11, 12 and 13 snapshots returned the same 148 flagged indices. Recomputing all 148 on the City shapes with the app's JSTS implementation returned the same material codes as the GEOS sampler on each date. Trimming two padded PID strings raised usable December 13 identifiers to 32,879 and changed no parcel comparison.
- The [footprint check](research/prince-george-bylaws/zoning-footprints.json) held zoning geometry fixed. Of 112 one-to-one assessment matches, 97 reproduced the City footprint reading, five reproduced the cadastral field and ten produced another result. No unique comparison was possible for 36. Eight of eight DL 2101 cases still read AR3 on the assessment shape. An assessment polygon can represent multiple legal lots.
- All 80 mapped codes appear in the [City's 87-value ZoningCodes7850 domain](https://gishub.princegeorge.ca/server/rest/services/GroupMapServices/Land_Use_Planning/FeatureServer/1?f=pjson). Domain membership alone cannot establish current law. For example § 15.18 was deleted. C1lc now links to the C1 baseline while qualified uses stay under review. Four of the 148 would align if suffixes were discarded. Keep them distinct because §§ 9.5.2, 10.1.2 and 10.2.2 limit manufactured housing to the m designations.
- AF0-1 and AF0-2 appear only in the cadastral field. [Table 1.1](https://www.princegeorge.ca/sites/default/files/2026-12/BL7850_CONSOLIDATED_2026-11-30.pdf#page=38) associates former AFO-1 and AFO-2 with AF in a specific transition under § 1.11.3. A zero in the data and a letter O in the table require confirmation. Leave both readings open.
- Ask Planning and GIS first for the controlling schedule and effective date for one example from each of DL 2101, DL 2425 and EPS3221. Request exact group coverage, field semantics, archived publication dates, plan keys and the correction channel. A response can close only the features it identifies. Keep the remaining rows available for follow-up.

The variance queue includes 217 completed and 13 denied records across 213 present-day features. Three features appear under both statuses. Ask an independent planner to pilot ten authorized files, including decisions on both sides, ordinary work, exemptions and incomplete evidence. Add non-variance cases. Keep all related submissions together. A feed status is a retrieval lead. The actual requirements, discretionary relief and eventual decision need separate records.

## Records to obtain

Ask City Legislative Services for the signed instruments, schedules, amendments, repeals, adoption and in-force dates for the 15 source numbers above through the intended decision date. Ask Planning and GIS for written reconciliation of the following items. Preserve a reference to the written response for each.

| Review key | Question |
| --- | --- |
| 9435 | [Council adoption](https://pub-princegeorge.escribemeetings.com/filestream.ashx?DocumentId=28859#page=10) and [Weisbrod Appendix A](https://pub-princegeorge.escribemeetings.com/filestream.ashx?DocumentId=24287#page=3) show RM2. Which instrument explains 1,927.60 m² of RT1 beyond the map margin? |
| 9446 | [Council adoption](https://pub-princegeorge.escribemeetings.com/filestream.ashx?DocumentId=33558#page=6) and [Vista Ridge Appendix A](https://pub-princegeorge.escribemeetings.com/filestream.ashx?DocumentId=33461#page=3) show RM5. Which instrument explains 2,792.24 m² of RS2 beyond the margin? |
| 9436, 9591 | [9436 § 1(a)](https://pub-princegeorge.escribemeetings.com/filestream.ashx?DocumentId=28441#page=1) says DL 243 while Appendix A says 2433. [9591 § 1(a)](https://pub-princegeorge.escribemeetings.com/filestream.ashx?DocumentId=37367#page=1) excludes Plan 30943 while Appendix A depicts that plan. Confirm executed boundaries. The animal-use exception in § 1(b) is a separate question of scope. |
| 9227 | [Packet](https://pub-princegeorge.escribemeetings.com/filestream.ashx?DocumentId=16422) and [adoption](https://pub-princegeorge.escribemeetings.com/filestream.ashx?DocumentId=16742#page=13) identify the discharge. Confirm 51-77 versus 51477 and registration N17871. Verify current title independently. |
| 8943 | [Packet](https://pub-princegeorge.escribemeetings.com/filestream.ashx?DocumentId=1472) and [adoption](https://pub-princegeorge.escribemeetings.com/filestream.ashx?DocumentId=1931#page=14) refer to three instruments. Confirm the executed title and year (2018 or 2019). Check the three discharge registrations separately through land title records. |
| 7850-5.18, 7850-RT1 | Confirm the area test where 0.4 ha and 4,050 m² differ, and how § 10.6.4 applies a 12 m maximum alongside 17 m and 15 m minimum widths. |

For an independent benchmark, ask a qualified planner or appropriate specialist to review the actual dated drawings, surveys, title, permits, servicing confirmations, exemptions and decision record without the engine's findings. Include approved, refused, exempt, incomplete and borderline proposals across the covered bylaws. Record the factual basis, decision date, governing provision and written determination. Have a separate person map those conclusions to finding IDs after the determinations are fixed. Do not use generated findings as labels.

## Reproduce and refresh

Use repository Node dependencies, Python 3.12, lxml, PyMuPDF 1.26.6, NumPy, Shapely 2.1 and pyproj. Keep bulk public files and all private materials outside the checkout. Run from the repository root. Replace the example external folder with a new empty folder for a fresh observation.

~~~sh
npm run municipal:verify
mkdir -p ../pg-municipal
python3 scripts/prince-george-bylaws/monitor.py ../pg-municipal/register.json
python3 scripts/prince-george-bylaws/build_municipal.py ../pg-municipal/7850.pdf --check
python3 scripts/prince-george-bylaws/sample_municipal.py ../pg-municipal
MUNICIPAL_QUEUE_FILE=../pg-municipal/queue.json npm run municipal:backtest -- ../pg-municipal/replay.json ../pg-municipal/results.json --compare --geometry
npm run municipal:ready
~~~

For the compiler check, save the PDF linked above as 7850.pdf. Its hash must match the inventory. The sampler stores the underlying public snapshots, including lots.json and zones.json beside replay.json. The geometry option checks each discrepancy against those shapes. To assess the impact of changing footprints, run `python3 scripts/prince-george-bylaws/audit_zoning_footprints.py ../pg-municipal/assessment.geojson ../pg-municipal/replay.json ../pg-municipal/queue.json` with the [enriched assessment export](parcel-bylaw-review.md#replay-the-checks). Use --reuse only to repeat an explicitly saved snapshot. The release command exits unsuccessfully until the dated authority and independent evidence requirements are met.

**Source changes.** The **Checks** workflow, started by hand with **Replay the Prince George public-data audits only**, runs a read-only municipal monitor and public replay. Added, changed or missing records and changed attachments require investigation. A title containing amendment or repeal is a lead. The normal monitor rechecks all register metadata, the 15 monitored PDFs, both missing register attachments and 14 Council archive PDFs. Only exact legal lot, district lot and plan matches display the contract leads automatically. The parcel archive, updated by the same run, remains separate. Use --all-pdfs for a broader attachment comparison. Never infer repeal from a missing row. Rebuild the corpus, reconcile affected clauses, page numbers, schedules and exceptions, and rerun the compiler without --check for an accepted edition. Only use the monitor's --record option after checking the catalogue. It records a matching public observation, which cannot certify the law. Run `npm run municipal:stamp` after changing code, the catalogue or spatial inputs. Repeat the replay and review its differences before updating the stored municipal-backtest.json. Refresh the pinned pg-law snapshot from the resulting commit. Monitoring cannot promote a new legal edition.

To create a private work queue, set `MUNICIPAL_QUEUE_FILE` to a new file outside the checkout when running the public backtest. Look up each zero-based feature index in the exact replay identified by its digest. Prioritize the 23 single-code discrepancies among the 148 differences. Review split parcels separately. The queue includes PIDs, so keep it out of Git.

**Evidence intake.** Run the packet command below with one or more saved, scoped JSON reviews. Omit the input arguments to create a blank template. It refuses to overwrite files or place the packet inside the checkout. Its site data can contain notes, so give the reviewer original documents separately.

~~~sh
MUNICIPAL_QUEUE_FILE=../pg-municipal/queue.json npm run municipal:backtest -- ../pg-municipal/replay.json ../pg-municipal/check.json --compare
MUNICIPAL_QUEUE_FILE=../pg-municipal/queue.json npm run municipal:packet -- ../pg-municipal/packet.json ../pg-municipal/project.json
MUNICIPAL_REVIEW_FILE=../pg-municipal/packet.json npm run municipal:ready
~~~

Use a new external filename for each queue and packet. The replay must match the published digest to prepare reconciliation. Keep the queue with the coordinator. The packet imports only the zero-based discrepancy indexes and leaves each authority and conclusion blank. Obtain dated written support for every one. The gate checks the replay hash and the complete set of indexes against the aggregate report, including duplicate and omitted records. A blank packet without a queue cannot satisfy a pending zoning reconciliation.

Assign each case a stable projectGroup and a cohort of `calibration` or `held-out`. Use a common group across related parcels. Neither a PID nor a project group can cross cohorts. Only held-out cases count toward the independent comparison. Exclude the eleven published regression motions. A historical file outside the edition requires a matching dated engine and evidence before scoring.

The packet carries the source and evaluator digest and observation date. Record the reviewer, qualification, independence, review date, source confirmation and review evidence references. Enter the written dispositions under the supplied keys. For each case, complete evidenceReference, determination and expected. For example, {"id":"wall","status":"inactive","clause":"9.3–9.4"} requires a supported measurement and interpretation. A referral-only source must include a case-specific manualDecision with its matching review finding. Missing facts, generic referrals alone, unavailable values, conflicts and directory references cannot satisfy coverage. Supply independent within and outside determinations for principal, accessory, secondary and subdivision comparisons, plus density and parking outcomes. Status values are conflict, outside, missing, review, within, info, inactive and unavailable. Within and outside refer to the cited numeric or use baseline only.

The strict gate requires the Vancouver observation date, a matching replay, the reviewed source and issue references, and matching independent findings across all 15 source numbers. These are conservative project release controls. A matching packet cannot authenticate the reviewer or certify a document. Confirm authenticity outside the tool. CI can use an explicitly approved public, de-identified packet at docs/research/prince-george-bylaws/municipal-public-review.json. Never commit a private packet. Routine CI runs the offline suite. The manual municipal release option additionally enforces the strict gate and live comparison.
