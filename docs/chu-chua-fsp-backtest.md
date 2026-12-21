# Chu Chua forest stewardship plan evidence replay

Open **Block planning → Review → Forest stewardship plan**. Use a block named by Appendix A-12 and record
licence **A18686** under **Records to get → Identifiers**. Run **On this ground** on the review shape.
The evidence panel requires a measured overlap with public Kamloops development unit 22198. It then
uses the stable VLI polygon ID, not the display number or project name, from that same footprint's saved
read. Refresh a pre-change saved read if it lacks stable IDs. Failed or truncated VLI reads and unresolved
slivers do not prove absence. Nothing in this panel changes a legal finding.

| Block | FTEN permit | VLI 134423 | VLI 134610 |
|---|---|---:|---:|
| HD1023 | CP977, active; mapped issue 2026-04-14 | 43.9465% | 0% |
| HD1097 | CP979, pending; issue date not recorded | 0.6727% | 0% |
| HD1056 | CP979, pending; issue date not recorded | 0% | 0% |

These are areas of intersection divided by the respective BC Albers (EPSG:3005) block areas, not visual
alteration measured from a viewpoint. The three footprints lie inside FDU 22198. To reproduce, query
DataBC WFS layers `pub:WHSE_FOREST_TENURE.FTEN_CUT_BLOCK_POLY_SVW` (exact licence + IDs above),
`pub:WHSE_FOREST_TENURE.FSP_FDU_POLY_SPG` (FSP 684, amendment 14, FDU 22198),
`pub:WHSE_FOREST_VEGETATION.REC_VISUAL_LANDSCAPE_INVENTORY` (VLI_POLYGON_ID 134423 and 134610),
and `pub:WHSE_FOREST_TENURE.FTEN_HARVEST_AUTH_POLY_SVW` (FOREST_FILE_ID A18686 and permits 977/979).
Match on both licence and permit; the corresponding mapped permit geometries cover 100% of their listed blocks.

- [Tolko FSP 684 Amendment 14, §5.19.3.2(5) and Table (c), PDF pp. 53–54](https://tolkowoodlands.com/wp-content/uploads/2026/04/Tolko_SIW_FSP_684_Amend_14_Approved.pdf#page=53):
  the two Chu Chua areas are Partial Retention. Require the pre-work qualified professional assessment;
  the alternate branch needs an affirmative impracticability determination. The table limits scale and
  acuity; the strategy also constrains shape. Showing a mapped candidate does not establish any of those facts.
- [Appendix A-12, PDF p. 157](https://tolkowoodlands.com/wp-content/uploads/2026/04/Tolko_SIW_FSP_684_Amend_14_Approved.pdf#page=157)
  names eight blocks for a separate stocking standard, not eight full-block visual exemptions. Geometry
  for the remaining five and the treatment footprint are not verified.
- The public map has April 14 as the plan start/decision and April 20 as Amendment 14 approval. CP977's
  issue evidence precedes the latter, so the plan panel does not label Amendment 14 a candidate for that
  date. CP979 has no issue date. A mapped term and approval can only produce a candidate: the signed
  plan decision, signed permit and any amendment adding the area are still needed. No dated legal finding,
  field/VIA result, deer prescription, or stocking change is made by this implementation.
