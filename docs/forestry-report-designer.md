# Planning reports

## Where to start

- In [Block Planning](/dev/forestry/block-planning), open **Save & export → Report designer**. The report follows the assessment title and the current plan. Set the reporting boundary and verify the source dates before comparing hectares.
- In [Road Design](/dev/forestry/road-design/), open **Save & export → Report → Designer**. The title and issue details follow the engineering report. **Contents** controls which engineering sections supply data. **Transport plan** adds annual costs, network development, deliveries and capacity when its inputs are complete. See [Road reports and transport](forestry-road-design/exports-and-project-files.md#report-designer-and-transport-plan).

The designer creates a separate analysis using one table at a time. The standard assessment, road report and package keep their existing contents. Each workspace has its own saved report library in this browser.

## Compare the first three periods

1. Open the Block Planning sample. Choose **Periods and schedules**. The 33 records are eleven dates for three schedules.
2. Under **Filter**, enter `Year <= 2036`. The chart and table now use nine records. Try `Schedule = "Proposed" AND Year <= 2036` to isolate three records. Ctrl+Space opens suggestions. Use the arrows and Enter or Tab to insert a name. Check missing measurements with `IS NULL`.
3. Under **Pivot**, place Year on rows and Schedule on columns. Use the field buttons or drag the fields into place. **Single observation** expects one value per cell. Remove a grouping only if the new statistic makes sense for the combined records. Adding hectares across dates or alternative plans counts the same land repeatedly.
4. Choose a chart, decimal places and print order under **Layout**. Select a chart mark or table value to see the source records. **Show on map** returns to the selected schedule and year for period, size class and growth records. The station table returns to the road station.
5. Under **Presets**, save the filter, pivot, layout and note together. Reopening the preset runs the definition on the current records. Keep the project file and exported report to reproduce an issued result.

A report uses one measure and up to four levels on each pivot axis. Tables support up to 100,000 input records, 2,000 row groups, 128 column groups and 20,000 cells. For more than 60 plotted groups, 10 series or 360 marks, narrow the filter or choose **Table only**. Box plots show the observed range, linearly interpolated quartiles and median of the underlying measurements. A box may describe many observations even when the table shows one statistic.

## Read the forestry tables

- **Patch size and targets** uses the planning analysis. Share is the percentage of distinct young forest. Gap is the difference from the target in percentage points. Unclassified area stays visible. An empty denominator gives a missing share.
- **Historical comparisons** compares archived harvest-only reconstructions with published 2015 and 2018 shares for 12 sub-units. Each sub-unit has equal weight. These data are independent of edits to the current plan.
- Under **Compare**, open the method or block impact you want to examine. Wait for its calculation before opening the designer. **Block impact → Patch evolution** supplies annual changes and disturbance sources. **Edges** supplies habitat and edge results. See [patch scenarios](forestry-patch-scenarios.md#annual-patch-evolution) for inclusion rules, overlap accounting and limits.
- Under **Compare methods → Save or share rules → District, order and plan**, optionally record a historic district, source provision, plan version and inclusive years. The editor flags district and year mismatches. These fields travel with copied rules. The reviewer still checks boundaries, applicable orders, tenure, amendments and stand initiation after fire. A site window cannot establish results for a complete reporting unit.
- **Schedules → Stand dynamics** uses supplied inventory and curves. Moving the first year shifts linked treatments together. Only the final cut starts a new patch age. Deferred activities remain listed for review.

## Save or download

**Excel** includes the issued summary, details and filtered source records. Supported groupings also get a native PivotTable on the Pivot sheet. Refresh that sheet after editing Records. Single observations use maximum for the one value in each group in Excel. The original summary stays fixed. Median, custom subtotals and layouts the native writer cannot represent are issued as fixed summaries, identified on Details. Percentages are stored as fractions with percent formatting. Where available, Excel charts reference the summary cells. Matrix and box plots use images.

**Word with Excel workbook** embeds a copy of the workbook inside the DOCX. The Word chart and table are snapshots. Opening the object requires desktop support and may be restricted by Office security settings. **Word document**, **PDF** and **HTML** follow the selected chart and table order. **Summary CSV** exports the pivot values with percentages in percentage units. Review the record fields and notes before sharing a workbook or a document containing one.

## Reuse in a new page

Create typed datasets with stable field keys, units, safe aggregation choices and a default pivot. Give ordered classes a `categories` list. For a stack of non-additive observations declare `stackBy` only for a disjoint partition. Pass the datasets, document title and a page-specific storage key to `PlanningReportDesigner` inside the existing file dialog. Use `canInspect` and `onInspect` for record navigation. Rebuild datasets from current results when inputs change. Keep domain defaults, project storage, branding and file actions in the host.

GeoToolkit exposes the calculation and recipe functions in `@pgmaps/geo-toolkit/visualizations` and the reusable editors, charts, tables and designer in `@pgmaps/geo-toolkit/visualizations/react`. Document Kit provides workbook, PivotTable and Word embedding support. The project adapters and document writers are exercised by the report unit tests and the Playwright suites for both forestry pages.
