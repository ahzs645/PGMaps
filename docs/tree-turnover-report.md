# B.C. tree turnover report

Open **Reports** in `/dev`, or **Research and practice** in `/dev/forestry/tools`. Both lead to
`/dev/reports/tree-turnover`. The page loads a versioned study snapshot on demand. The development
library and the reports index load only the listing.

## Interpreting a link

The opening view compares conifer-dominated units. It includes whole intervals whose midpoints
fall in the observed boreal conifer range, 1979.5 through 1992 inclusive. The same window stays
in effect when changing forest type. Survey dates can fall outside the window. Even inside it
the regions have different observation dates and numbers of surveys.

| Parameter | Default | Other values |
| --- | --- | --- |
| `forest` | `conifer` | `mixed`, `broadleaf`, `all` |
| `period` | `shared` | `full` |
| `basis` | `interval` | `unit` |
| `x` | `balance` | `temperature`, `midpoint` |
| `y` | `turnover` | `mortality`, `recruitment` |

The primary summaries are unweighted medians of intervals. The unit sensitivity takes the
median for each unit first, separately within each group, then the median of those unit
medians. Every point in the scatter plot and row of the interval CSV remains an observed
interval under either setting. Chart zoom affects only the on-screen view. The print sheet
reports the selection alongside the regional rates and ecological-zone medians. Survey years
on each region card show the earliest and latest survey contributing to that selection.
“Regions CSV” retains empty groups with zero observations and blank rates. “Intervals CSV”
contains all selected observations, including ones outside the current zoom.

For conifers, the report also compares interior intervals with negative mean annual water
balance against all other interior intervals. A unit can contribute to both groups in
different intervals. The two groups can have different stand ages, species and locations.
This descriptive split at zero is a B.C. comparison, separate from the European model.
The regional text flags a change in the ordering of interior mortality and recruitment
when switching between the two weighting options.

## Documents

**Save report** opens the PGMaps export dialog. The selected intervals, weighting and axes
feed one [Document Kit](document-kit.md) document. Its title follows the study until edited.
The chart and ecological-zone table can be omitted. The regional table, study limits and
sources stay in every file. The chart includes every selected interval, regardless of zoom.

- `document.ts` defines the two sections, editable tables and linked sources without browser
  or network access. The article and files share the interpretation in `content.ts`.
- `state/web.ts` runs the writer in the tool registry. The document and chart writers load
  on demand. A change to the selection, title, contents or brand invalidates the preview.
- `files.ts` draws the current scatterplot with GraphKit as SVG with a fallback PNG. It uses
  `kitDocumentHtml` for the preview and downloadable web file and `kitDocumentDocx` for the
  Word file. Document Kit lays out those same Word bytes using `wordPdf`. The Word and web
  files remain available if the browser cannot prepare the PDF fonts.

The browser’s own Print command uses PGMaps’ `PrintSheet` for a quick view with regional
bars. For the portable document with the scatterplot, choose **Save report** and **PDF**.

## Study design

This is a descriptive adaptation of [Idoate-Lacasia et al. (2026)](https://doi.org/10.1111/1365-2745.70525).
Their [archived European data and analysis](https://doi.org/10.16904/envidat.827) begin with
processed intervals. They studied unmanaged forest reserves. B.C. growth plots have different
selection histories and incomplete management records. No European data or model coefficients
are included in this report.

Use a consistent fixed area, live stems at least 10 cm in diameter at breast height and matched
tags across consecutive surveys. Count an eligible initial stem as a survivor or a confirmed
death. Include newly eligible tags and previously smaller stems growing across the threshold.
The source screen requires at least two consecutive qualifying intervals, 5–20 years each,
at least 0.2 ha, at least 150 eligible initial stems and at least 10 m²/ha of starting live basal
area. Exclude known mapped harvest through the end of each interval and recorded harvest
stops from the flagged visit forwards. Exclude sites with extreme losses of 10% a year or more.
The aerial pest overlap flag marks survey coverage and cannot establish the cause of death.

Eight sites qualified individually. Remaining units pool sites with matching project, sampling
schedule, ownership, BEC subzone and variant, and climate cell, with a maximum pairwise distance
of 1 km. Group membership stays fixed. The first retained interval sets the forest class using
a 70% basal-area threshold for conifer or broadleaf dominance. Coastal is CWH and boreal is
BWBS in this sample. The interior combines ESSF, ICH, IDF, MS, SBPS and SBS. The two sub-boreal
zones remain separate in the zone table. These are study groupings of sampled BEC zones.

For elapsed growing seasons `t`, initial and final eligible counts `n0` and `n1`, and surviving
initial stems `ns`, the browser derives percentages per year from counts before aggregating.

```text
M = 100 × ln(n0 / ns) / t
R = 100 × ln(n1 / ns) / t
T = (M + R) / 2
```

For CRU TS v4.05 at 0.5°, each interval uses the calendar years following the start through
the end year. Temperature is day-weighted. Water balance averages annual sums of monthly
precipitation minus daily potential evapotranspiration multiplied by days in the month.
The European modified-sine degree-day routine has yet to be verified. These data do not
support province-wide trends or attribution of changes to climate.

## Rebuilding the snapshot

The [source collection](https://catalogue.data.gov.bc.ca/dataset/824e684b-4114-4a05-a490-aa56332b57f4)
is the Forest Analysis and Inventory Branch [April 2026 permanent sample plot release](https://www.for.gov.bc.ca/ftp/hts/external/!publish/ground_plot_compilations/psp/).
The separate feasibility study archive `BC-tree-turnover-data.zip` contains the full extraction
scripts, `METHODS.md`, raw-input links and checksums in `source_manifest.csv`, and the derived
table used here. The study snapshot is dated 31 December 2026. The SHA-256 of
`BC-tree-turnover/derived/unit_intervals.csv` is
`ced5a5076a673ba693b88060f679b805b780820f37cc8b34c23a91d111fa2e0a`.

From the PGMaps root, after extracting the study archive, run

```sh
python3 scripts/reports/tree-turnover.py /path/to/BC-tree-turnover/derived/unit_intervals.csv
npx vitest run src/pages/dev-reports
npx playwright test tests/e2e/tree-turnover.spec.ts
```

The converter checks membership, tree accounting and all three rate columns, assigns
release-local anonymous unit numbers in sorted source-unit order and writes only the fields
the report uses. It preserves the numeric CRU cell index. No plot coordinates, member
identifiers or individual tree records are included. A new release requires review of the
cohort, fixed midpoint window, method text and tests.

## Attribution

Contains information licensed under the [Open Government Licence – British Columbia](https://www2.gov.bc.ca/gov/content/data/open-data/open-government-licence-bc)
from the Province of British Columbia, including
[protected areas](https://catalogue.data.gov.bc.ca/dataset/1130248f-f1a3-4956-8b2e-38d29d3e4af7)
and [aerial pest surveys](https://catalogue.data.gov.bc.ca/dataset/450b67bb-02d5-4526-8bc0-ac7924125a1e).
The data were filtered, combined and summarised for this assessment.
The separate [consolidated cutblocks](https://catalogue.data.gov.bc.ca/dataset/b1b647a6-f271-42e0-9cd0-89ec24bce9f7)
layer is Access Only. The screen checked for harvest. This report contains no cutblock
records or geometries.

Climatic Research Unit (University of East Anglia) and Met Office. Harris, I.C., Jones, P.D.
and Osborn, T. (2021), [CRU TS v4.05, CEDA](https://catalogue.ceda.ac.uk/uuid/c26a65020a5e4b80b20018f148556681/),
1901–2020, from the [UEA archive](https://crudata.uea.ac.uk/cru/data/hrg/cru_ts_4.05/).
Contains public sector information licensed under the [Open Government Licence v3.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/).
