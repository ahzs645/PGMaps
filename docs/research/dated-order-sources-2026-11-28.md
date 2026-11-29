# Dated Mackenzie biodiversity, block crossing and old growth releases

28 November 2026. This records the date evidence and coverage limits of the three
historical specifications added under `packages/legal-rules/dated/`. Forest permit
history is documented separately. These releases support a review on an earlier
date; they do not establish a block's compliance, the land's historical condition,
or the historical extent of a mapped feature.

## Released windows

| Instrument               | Release        | Dates covered, inclusive | Difference from the current release                                                                         |
| ------------------------ | -------------- | ------------------------ | ----------------------------------------------------------------------------------------------------------- |
| Mackenzie biodiversity   | `1.2.20080501` | 2008-05-01–2010-10-06    | Original Map #1 and Table 2; dated evidence entered manually.                                               |
| Mackenzie biodiversity   | `1.2.20101007` | 2010-10-07–2026-11-16    | The 2008 order with its effective 2010 map and Table 2 amendment.                                           |
| Block crossing authority | `1.1.20160907` | 2016-09-07–2026-11-16    | Water Sustainability Act s. 11 read from the whole 2016 archived consolidation.                             |
| Omineca old growth       | `1.3.20140530` | 2014-05-30–2017-12-31    | Existing orders and archived Land Act s. 93.4; no COFA rule, COFA fact, letter or later protocol context.   |
| Omineca old growth       | `1.3.20180101` | 2018-01-01–2022-12-20    | Adds the December 2017 old growth protocol as context; still no COFA rule, fact or letter.                  |
| Omineca old growth       | `1.3.20221221` | 2022-12-21–2026-11-16    | Adds the COFA review rule under the Prince George TSA order, with the district managers' letter as context. |

The existing current releases begin on 17 November 2026. The dated releases end
the preceding day, so release selection has no overlap. All six generated
releases carry their base version in `historical`, including Mackenzie, whose
sources are fixed order PDFs rather than archived statute URLs.

## Mackenzie: publication brings the amendment into force

The [original order](https://www2.gov.bc.ca/assets/gov/farming-natural-resources-and-industry/natural-resource-use/land-water-use/crown-land/land-use-plans-and-objectives/omineca-region/mackenzie-lrmp/mackenzie-srmp/non-spatial_landscape_biodiversity_obj_mackenzie_forest_district.pdf)
was signed on 9 April 2008. Section 4.1 makes its commencement the Gazette notice
date. The [notice appeared on 1 May 2008](https://www.bclaws.gov.bc.ca/civix/document/id/bcgaz1/bcgaz1/702516302).

The [2010 amendment](https://www2.gov.bc.ca/assets/gov/farming-natural-resources-and-industry/natural-resource-use/land-water-use/crown-land/land-use-plans-and-objectives/omineca-region/mackenzie-lrmp/mackenzie-srmp/order_min_argirculture_lands_amended.pdf)
replaces the map and Table 2. It was signed on 23 September 2010, but section 1(c)
makes it effective on publication of the notice. The
[7 October 2010 Gazette notice](https://www.bclaws.gov.bc.ca/civix/document/id/bcgaz1/bcgaz1/1654446825)
announces both the spatial old growth objectives and the amendment to the
non-spatial biodiversity objectives, and states that both take effect on that
notice's publication date. The spatial order's own section 6 gives the same
commencement rule.

The catalogue therefore keeps `signedOn` and separately records `effectiveOn`
with the Gazette URL and commencement provision. The dated biodiversity pack
starts on **7 October 2010**, not on either signature date. It preserves the
existing quotes against the 2008 order and 2010 amendment.

### Original Table 2, 1 May 2008 to 6 October 2010

The new release reads the unamended signed PDF (16 pages; SHA-256
`490a79c7b6128855003e570eddf2bdfca0fca3eb3478a067d3d1b1a33e8cd80f`).
The original Map #1 is on PDF page 3 and Table 2 begins on page 5.
For example, its Parsnip rows list 19%, 9%, 9% and 11% for groups 3, 2, 5 and 4
respectively. The amended table omits that standalone unit. The original rule
cites Objective 2 of the signed 2008 order, not the amendment. Objective 3 still
uses Table 3, but its old-forest requirement comes from the original Table 2.
The scope question explicitly asks about the original geography, excluded
tenures and the section 4.2 protection of qualifying Category A cutblocks.

The dated release does not reuse the current mapped **Use** options, the 2010
calculator or its saved margin hints. The reviewer checks the signed map and
table, the tenures and cutblock records for the assessment date, and historical
forest evidence. Dates before publication remain unassessed. Date changes do not
copy answers between the original and amended questions. A versioned
digitization of the original Table 2 and a validated, dated geometry and forest
inventory would be needed before offering a historical calculation; the signed
map image alone does not supply those inputs.

## Block crossings: unchanged section, immutable archived citation

The [whole Water Sustainability Act consolidation of 7 September 2016](https://www.bclaws.gov.bc.ca/civix/document/id/consol30/consol30/14015)
is already stored as
`bc.water-sustainability-act.2016-09-07_2016-09-07.sections.json`. Its section 11
fingerprint matches every later indexed archived consolidation through 7 July 2026. The whole current XML, read on 28 November 2026, also matches section 11;
the [official HTML page](https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/14015)
prints a currency date of **24 November 2026**.

The confirmation is a history row, with the XML hash, all section fingerprints,
retrieval time, printed currency statement and HTML hash. It is not a stored
historical version and its mutable current URL is never a dated release's
citation. The release continues to quote the immutable 2016 archive. The
unchanged cited section has a verified text window through 24 November; the
release is capped at 16 November to meet the existing current release.

**Coverage limit:** 7 September 2016 is the earliest whole consolidation indexed
for this Act. It is not a claim that the Act commenced on that date. Earlier
dates remain outside coverage.

## Old growth: orders, later context and the COFA cutoff

The legal order text already stored covers instruments made between 2001 and 2010. Their original citations and quotes are retained. The fallback review of
an OGMA under another order also cites Land Act s. 93.4, so historical coverage
must be bounded by stored statute evidence as well as the order dates.

The [whole Land Act consolidation of 30 May 2014](https://www.bclaws.gov.bc.ca/civix/document/id/consol26/consol26/00_96245_01)
is stored as `bc.land-act.2014-05-30_2014-12-10.sections.json`. Section 93.4 is
unchanged in the indexed archived consolidations through 7 July 2026 and in the
whole current XML confirmed by the [official page](https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/96245_01)
as current to 24 November 2026. The same history-only confirmation procedure is
used as for the Water Sustainability Act.

**Coverage limit:** older Land Act archives are available, but their legacy XML
uses elements such as `sectionnumber` and `sectiontext`, which the current whole
text indexer does not accept. This change does not adapt that parser or infer a
whole earlier text. The old growth release starts on **30 May 2014**. Dates
before then remain unassessed by this pack; this is an indexing boundary, not a
new commencement date for the orders or s. 93.4.

### Old growth protocol

The [Interim Assessment Protocol, version 1.1](https://www2.gov.bc.ca/assets/gov/environment/natural-resource-stewardship/cumulative-effects/interim_old_growth_protocol_v11_jan2018_final.pdf)
prints **December 2017** on its title page. Because it supplies no exact issue
day, the dated release first includes it on 1 January 2018. That is a
conservative coverage choice, not an asserted publication day. Before then its
context citations and source are omitted. The protocol supplies context only;
no rule uses it as a legal source.

### COFA

The [district managers' letter](https://www2.gov.bc.ca/assets/gov/farming-natural-resources-and-industry/natural-resource-use/land-water-use/crown-land/land-use-plans-and-objectives/omineca-region/princegeorge-biodiversity-order/district_managers_loe_for_impementation_of_the_pg_tsa_order.pdf)
is dated **21 December 2022** on page 1. The same Ministry letter is
[available from the Forest Practices Board](https://www.bcfpb.ca/wp-content/uploads/2020/12/DMs-LOE-Impementation-of-PG-TSA-Order.pdf).
Page 2 explains that COFAs are not legally designated and do not amend the
order. Pages 4–5 give the implementation expectations.

Before that letter, the dated pack omits `cofa-old-forest`, its `cofa` question
and the letter source. Other old growth rules continue to run. From
21 December 2022 the rule cites the **2004 Prince George TSA order** as its legal
source and retains the letter beside it as context. Absence of a COFA finding
on an earlier date is not a clearance of the area or of the order's other
biodiversity objectives.

## Reproduction and checks

`scripts/legal-rules/confirm_bclaws_history.py` appends a whole-current-text
confirmation using the HTML page's printed currency date, never the retrieval
date. It uses the archive importer's XML index and fingerprints, preserves the
whole-window identity of every already stored version, and does not write the
version index. The cache directory must be outside the repository.

```sh
python scripts/legal-rules/import_bclaws_versions.py --source bc.land-act --history --since 2014-01-01 --cache /path/to/law-cache
python scripts/legal-rules/confirm_bclaws_history.py --source bc.land-act --cache /path/to/law-cache
python scripts/legal-rules/import_bclaws_versions.py --source bc.land-act --store 2014-05-30 --cache /path/to/law-cache
python scripts/legal-rules/confirm_bclaws_history.py --source bc.water-sustainability-act --cache /path/to/law-cache
node scripts/legal-rules/build-packs.mjs
npx vitest run src/pages/block-planning/review/datedOrders.test.ts src/lib/legal/lawVersions.test.ts src/lib/legal/ruleQuotes.test.ts
```

The captured history rows preserve what was read on this date. A future live
fetch may have a later currency date or changed text and must be reviewed as a
new confirmation, not substituted silently for this capture.

The focused tests check Gazette commencement, the first archived crossing
date, current-release handover, the Land Act lower boundary, both sides of the
COFA and protocol cutoffs, and continued legal OGMA findings before the COFA
letter. The general law-version and quote tests check the dated statutes,
source windows and release-specific quotes.
