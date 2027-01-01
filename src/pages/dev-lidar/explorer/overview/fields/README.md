# Point attributes

The dataset overview describes the current `Cloud`. Its rows use the loaded return arrays before filtering and any drawing limit. The preview and the original survey can have different extents, ranges and distributions.

- Choose a field to colour the points. A model-specific row selects its model at the same time. Field masks and manual colour limits reset. A segment selection follows the picked return across models when possible.
- Choose a row’s chart for the distribution. Hover, tap or use the arrow keys to inspect a bar. Home and End select the first and last bars. Percentages use **all loaded returns** as the denominator. Unknown or unassigned returns are counted separately.
- Continuous values use up to 24 intervals. Each includes its lower edge and the final interval includes the maximum. PGMaps combines duplicate edges when neighbouring timestamps are too close for 24 distinct intervals. Integer channel labels show the inclusive range. Constant fields retain their actual value. Missing values never become zeros.
- Grouped values show the 16 most frequent codes, sorted by decreasing count with ties in ascending code order. Any remaining values have a combined count and an exact lookup by code.
- Local X and Y are relative to the scene origin. The chart gives the corresponding source coordinate range. `Z above minimum` uses the lowest non-withheld Z in the Potree overview or the local LAS/LAZ file. A finer Potree crop keeps the overview reference, so lower returns can have negative offsets. Normalized heights preserve negative residuals.
- RGB ranges describe the three displayed 8-bit channels. GPS seconds stay in the supplied time system. Raw scan angles have no assumed angular conversion. Segment scores above one remain visible.

## Model identifiers

Segment IDs are local to the selected model. The cloud adapter maps unassigned instances to a negative code. Zero remains valid when the underlying dataset allows it. Species code 255 denotes an unknown prediction. Display colour group zero marks background. Display colour groups can be reused by many segments. Assignment status compares whether the first two models assigned a segment to each return.

## Checks

Run `npm test -- src/pages/dev-lidar/explorer/overview/fields` from PGMaps. The fixtures exercise sparse IDs, confidence values, integer and continuous bins, source and local coordinates, missing channels, filtering and model changes. They require no survey files.

With local preview assets available, open the pre- and post-thinning surveys separately. Check the loaded count against each preview, expand GPS time, inspect all three RGB channels, then switch from one model’s segments to the other model’s species. Confirm a field activation changes the point view while chart navigation leaves its colours and selection unchanged.
