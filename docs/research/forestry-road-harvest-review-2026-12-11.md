# Which roads can serve a block?

December 11, 2026 · PGMaps road design · planning review

**Test the way out before spending time on a new branch.** In the [60 proposed BC blocks](forestry-road-access-2026-12-11.md), the original screen found a priced, unblocked alignment for 40 blocks. On the same inputs, none of the 173 nearby host candidates established a usable round trip. Each lacked a specified haul outlet, explicit reuse approval, consistent current condition evidence, and confirmed season and bridge restrictions. These are overlapping gaps. A missing entry says nothing about physical passability. The [evidence counts](forestry-road-exits-2026-12-11.csv) use the post-holdout mapped network, up to three distinct sections per interior point, and the strict default policy as of December 11, 2026. There are 30 Interior blocks and 30 Coast blocks.

The next useful data are the intended haul gateway on the network, the haul vehicle and operating season, authorized road sections, junction records, current inspections, bridge ratings, and any reopening plan. If the haul destination is beyond the imported network, include the onward roads or choose a documented gateway and state where the calculation ends.

## Try the workflow in Ribbon

1. With a block and no alignment, open **Road → Plan block access**. Choose **Inside block** and **Check harvest access**. With a design already open, use **Design → Access from FSR** in the road settings.
2. Choose the system and minimum share, hectares or cubic metres. Enter usable m³/ha. Where inventory differs across the block, add the inventory polygons as harvest context and set their densities. Review the truck, landing, sight, width, flare and vertical controls.
3. Under **Network outlet and haul**, attach the destination to a road and check evidence, load and grade limits. Use the project currency for lifecycle rates. An explicit zero means included or free. Missing entries prevent a complete cost.
4. Select **Apply harvest inputs** and **Compare harvest plans**. Start with one host and the cost goal for a small trial. Select a row to inspect the junction, deck, outward and return legs, and red unserved areas. The table shows new length, road clearing, area, volume, risk and price. Existing access can still need a deck, repairs and haul expenditure.
5. Review uncertainties for each alternative. A note records a planning decision on that alternative. Hard failures and missing prices still prevent ranking. **Export access review** saves the evidence of the comparison, including the notes and failed locations, before inputs change. **Add selected plan as draft** is a separate action for an eligible new road. It does not issue a design, authorize haul, or construct the assumed flare or deck.

The [operating limits](../forestry-road-design/planning-constraints.md#harvest-access-comparison) explain how the screens and prices work. The [BC Ministry of Forests Engineering Manual](https://www2.gov.bc.ca/assets/gov/farming-natural-resources-and-industry/natural-resource-use/resource-roads/engineering-manual/engineering_manual.pdf) §§2.1.2–2.1.4 and 3.5.2 and the [Forest Planning and Practices Regulation](https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/14_2004) §§47–50, 55–57, 72–78 give the reconnaissance, geometry, riparian and road context. The numerical starting values in this tool are adjustable planning assumptions.

## Historical replay

The [reference set](../../examples/forestry/access-history/reference-pairs/README.md) links harvested openings, named FTEN sections and Sentinel-2 corridor change intervals. I used a later subset separate from the proposed FOM study. The repository previously used this historical collection in other layout research. Its mapped lines are proxies for human geometry. Imagery supports corridor disturbance but cannot verify an as-built centreline, use rights, a completed haul, or the reason a crew chose an alignment.

I selected dated records whose last pre-change image was on or after January 1, 2023. A licence and cutting permit form a plan. Every dated-file member of an included plan had to satisfy the cutoff in the same district. For a district's test fold, earlier comparison plans had to be entirely in other districts and have all first post-change images before the cutoff. No fitting used that earlier pool. The script ignores the previous study's generated lines. I required a single mapped road section, a polygon, and a reference junction within 30 m of one end. This leaves **19 distinct plans in four Interior districts**. The selection favours simpler branches. No Coast cases met this historical data requirement.

| District held out | Later plans | Earlier plans outside district | Nearest routed | Up to three routed | Fixed ends routed |
| --- | ---: | ---: | ---: | ---: | ---: |
| Cariboo-Chilcotin | 4 | 38 | 1 | 3 | 4 |
| Mackenzie | 8 | 46 | 6 | 7 | 6 |
| Prince George | 5 | 35 | 5 | 5 | 5 |
| Vanderhoof | 2 | 48 | 2 | 2 | 2 |
| Total | 19 | — | 14 | 17 | 17 |

For every method I used the far endpoint of the mapped section as a common control. The first trial uses the nearest active host. The next uses the lowest terrain search score among up to three distinct hosts. The third supplies the recorded start too, isolating corridor generation from junction choice. The recorded start is withheld from both host searches. Every method uses the same regional terrain and default grade limit. Distances are rounded to metres. Overlap is length weighted, sampling at most 5 m apart and counting a match within 30 m of the other line. Service uses the previous single-road skid screen over the whole polygon. It can be zero when an approach only touches a block or misses the interior cells.

| Method | Routes returned | Median junction error | Generated length near mapped | Mapped length near generated | Median block served |
| --- | ---: | ---: | ---: | ---: | ---: |
| Nearest only | 14/19 | 274 m | 21% | 16% | 25.5% |
| Up to three hosts | 17/19 | 299 m | 22% | 17% | 29% |
| Both controls supplied | 17/19 | Fixed | 63% | 57% | 22% |
| Mapped reference | 19/19 | — | — | — | 14% |

The rows have different denominators. **On the 14 common successes**, median junction error fell from 274 to 226.5 m. The three-host search found three additional routes. **On the 15 shared successes for the three-host and fixed-end runs**, forward overlap rose from 22% to 63% and reverse overlap from 18% to 57%. A useful field test would give the planner two or three reviewed junctions and compare the resulting alignments before changing the terrain cost weights.

### Reproduce and extend

Run `node --use-env-proxy --import tsx scripts/road-design/replay-access.ts` from the project root on Node 24. It reads the reference files and caches regional tiles under `tmp/regional`. Each JSON line is one case. The [case table](forestry-road-replay-2026-12-11.csv) leaves failed metrics blank. The `fieldRejection` column is empty because no crew review records were supplied. Model search errors have a separate column. The host snapshot can include sections absent on the historical planning date.

This replay evaluates the terrain search and junction shortlist. **Independent validation of the full lifecycle ranking remains open.** The script accepts a second source directory as a positional argument, using the same two file formats and an optional `fieldRejection` column. A defensible next set should include dated as-built tracks and the original layout under the same controls, a pre-construction network, production and cost records, and accepted and rejected alternatives with field reasons. Include Coastal and Interior operations, retain every plan as a group, and reserve a later period and unseen districts before tuning. Keep blocked, unpriced and unanswered cases in the denominators.
