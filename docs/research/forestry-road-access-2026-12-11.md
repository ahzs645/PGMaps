# A first road into a BC harvest block

December 11, 2026 · [Road designer](https://pgmaps.ahmadjalil.com/dev/forestry/road-design/) · deployed revision `04625233`

A useful first question is **which junction and landing combination serves the block?** The closest mapped centreline supplies a starting option. In this exercise it produced a terrain path for 30 of 60 blocks. Trying up to three mapped sections raised that to 36. Testing other interior points on the 24 misses raised it to 45. The same 12% ground-grade setting applied throughout.

**40 blocks had at least one ranked design.** Another 5 returned only flagged alternatives, and 15 had no terrain path within the search. These are reconnaissance results. A public plan records an intention. A mapped tenure records an administrative relationship. Neither verifies construction, year-round access, condition or permission. No generated route is construction-ready.

[Browse the 60 block records and plan links](forestry-road-access-2026-12-11-blocks.csv).

## What a new user encounters

I used the live page in a fresh Chromium profile. The default example switched to the Prince George LiDAR project with a 930 m starter road. On the Road tab I chose **Peg road**, placed four points and finished the road. My first 509 m attempt reached 12.4% against a displayed 12% limit. In a fresh run I revised the line to 362.4 m and 7.1%. The screen still showed only 94.5% complete sections. I saved the project through **Save project file → Save project JSON** and parsed the downloaded file. It contained the example and my active four-point Road 2. This was a drawing and save test, independent of the 60 cases.

| Priority | What happened | Recommended action |
| --- | --- | --- |
| High · addressed locally | A design with a harvest polygon and no road hid the existing access comparison. Find best route wanted two ends on an existing line. | **Plan block access** now works before the first alignment. Choose an imported or drawn polygon, see the proposed junctions and common end, compare, then explicitly add one draft. |
| High · open | The saved live run records separate timeouts for road tenures and harvest openings. An empty map can look like no roads exist. | Give each layer a visible loaded, empty, failed or partial status with retry. Keep the area, last successful time and source visible beside Compare. The new mapped search can request active BC records if no roads are loaded. It cannot prove completeness of an existing network. |
| High · addressed locally | Forest Service Roads alone leave out permit roads. In 19 cases no FSR remained among the local candidates. Ten of those still produced a mid-block path. | Include distinct mapped sections. Exclude explicitly closed access, closed condition, inactive records, changed geometry needing review and unreviewed deactivation. Keep FSR-only selection and individual picks. Treat unknown permission and condition as unresolved. |
| High · partly addressed | The price leader can barely enter the block. On one block its line crossed just one metre of polygon. | Show per-line ground-skid reach and terrain uncertainty. Offer the best coverage among unblocked, priced alternatives, and warn about zero reach. Next add a user-defined service target and compare the incremental contribution of existing roads, landings and spurs. |
| High · open | A design can show an attractive grade and dollar value while parts of its cross-sections are unresolved. | Pair every headline quantity with its complete-section share, identify the first missing station and offer the relevant terrain or section repair. Keep provisional comparisons available. |
| Medium · partly addressed | The first point may be technically inside the block but poorly placed for extraction. | Up to three other interior points can be previewed on the loaded terrain. Pick one and compare again. Next screen an actual landing footprint, equipment access, deck length and truck turnaround. |
| Medium · open | A peg snaps geometrically. The parent can subsequently move away. A snap can also land on an unverified mapped line. | Show the parent and chainage while hovering, with a map marker and explicit release. Store the parent ID, station and original coordinates. On edits show junction drift and offer a reviewed re-snap, including profile elevations and a swept-path check. |
| Medium · open | Comparing multiple starts and all four goals can take minutes per block. | Keep the quick screen separate from profile and drainage analysis. Display rejected starts and elapsed time immediately, reuse the terrain and keep cancellation responsive. |

### Branching and starting from only a polygon

1. To branch manually, use **Peg road** or **Extend**. Move within 12 screen pixels of a loaded road. An endpoint takes precedence over the middle of a line. Check the header for “This road branches from …” before continuing. Zoom in at closely spaced junctions. The app stores the snapped coordinate. There is no persistent parent constraint or vertical tie-in. Freehand sketching and background-map pixels do not provide this same guarantee.
2. For a block investigation choose **Start design**. In the local change choose **Road → Plan block access** or **Design → Plan block access**, then choose or draw the polygon. A design that already has an alignment exposes the options in **Access from FSR**. **Inside block** shares one target across starts. **Nearest edge** can give each start a different destination.
3. Use **Mapped roads** to try three sections, or choose a specific start. The mapped search uses the current network. On georeferenced BC terrain with none loaded it requests the block envelope plus 1 km from FTEN. The separate FSR search can widen to 10 km. Verify that the line exists and leads to an authorized haul route.
4. Compare the star for each goal, flags, loaded and empty grades, and skid reach. If the point is inaccessible, try another site or pick a known landing. The alternative selector orders sample points by local ground slope. A 20% hillside can carry a much gentler contour road. Ground slope at the site and design grade along the road measure different things.
5. Add one road, review its junction, profile, curves, drainage and sections, then use **Extraction reach** for the actual harvest system. Check the ground, rights and structures in the field before adopting a line.

## Sixty-block test

Each row below counts blocks. The first three result columns count the presence of a terrain path. The last column requires a goal leader after the route comparison. Alternative sites were tried only on mid-block failures.

| Study area | Blocks | Closest only | Up to three | With other sites | Ranked |
| --- | ---: | ---: | ---: | ---: | ---: |
| Campbell River | 8 | 6 | 7 | 7 | 7 |
| Port Alberni | 13 | 0 | 0 | 4 | 2 |
| Powell River | 9 | 1 | 2 | 4 | 4 |
| Prince George | 3 | 3 | 3 | 3 | 3 |
| Quesnel | 11 | 7 | 9 | 11 | 10 |
| Kamloops | 8 | 8 | 8 | 8 | 8 |
| Vernon | 8 | 5 | 7 | 8 | 6 |
| Coast | 30 | 7 | 9 | 15 | 13 |
| Interior | 30 | 23 | 27 | 30 | 27 |
| All | 60 | 30 | 36 | 45 | 40 |

There were 222 returned design variants and 100 distinct rows leading at least one goal. In 19 of the 40 ranked cases a second or third start led on model cost. The median share of the cost leader’s in-block length within 30 m of a same-plan road was 13.6%. This is one-way spatial agreement. A short match may cover very little of the planned route, and several designs may work. The 30 m band is a comparison tolerance, unrelated to riparian rules. Low agreement makes it especially important to inspect destination choice and local controls.

### Decisions visible in individual cases

- **Prince George, block 29186** in [FOM 2382](https://fom.nrs.gov.bc.ca/public/projects?id=2382#details). The 523 m price leader reached only about 1 m inside the 24.38 ha block and captured no skid-grid cells. Option 2 from start 3 was shorter at 478 m, had 241 m inside and reached 41.1%. Its model allowance increased from CAD 83,494 to 84,073. I would inspect option 2 and the gentler option 4 before pricing either. Sampled ground limits, junction suitability and the uncovered area still need attention.
- **Campbell River, block 2905** in [FOM 1223](https://fom.nrs.gov.bc.ca/public/projects?id=1223#details). The 1,006 m price leader from start 3 reached 62.9%. A 1,209 m line from start 1 reached 86.0%. Option 8 reached 94.8% but more than doubled the first allowance. Check whether a short spur, a different landing or another harvesting system could serve the balance.
- **Port Alberni, block 27840** in [FOM 2294](https://fom.nrs.gov.bc.ca/public/projects?id=2294#details). No start passed for the first end. The first alternate site yielded a terrain path and a ranked design. Other blocks in the same area still failed. Do not silently relax a limit to colour every block green.

### How the cases were selected

- The sample contains 30 Coast and 30 Interior polygons across 24 public plans. All 60 have Proposed status. The median area is 17.6 ha. Regional labels describe the study locations, not legal appraisal boundaries. These are clustered cases from seven local search windows, with multiple polygons from some plans. They cannot estimate province-wide success rates.
- I used [FOM cutblocks](https://catalogue.data.gov.bc.ca/dataset/forest-operations-map-fom-cutblocks), [FOM road sections](https://catalogue.data.gov.bc.ca/dataset/forest-operations-map-fom-road-sections) and [FTEN road sections](https://catalogue.data.gov.bc.ca/dataset/243c94a1-f275-41dc-bc37-91d8a2b26e10). The provincial [open maps service](https://openmaps.gov.bc.ca/geo/pub/ows) supplied bounded WFS results. FOM data is voluntary and access-only. Only reference IDs, derived measurements and links are provided for those records. Refer to the public plan for source geometry. Development dates can have passed without a verified completion.
- Search centres in longitude and latitude were Campbell River (−125.55, 49.99), Port Alberni (−124.99, 49.18), Powell River (−124.32, 49.97), Prince George (−122.53, 53.74), Quesnel (−122.14, 52.84), Kamloops (−120.47, 50.84) and Vernon (−119.10, 50.36). Half-spans were 0.115° × 0.07° for FOM and 0.145° × 0.09° for active tenures. Matching was limited to records returned by these boxes. A road beyond an edge may be missing.
- In BC Albers (EPSG 3005) require a valid single polygon of at least 5 ha, at least 20 m of a same-FOM road section inside, and an active tenure line less than 1 km from the polygon. Union planned sections before measuring. Repeated plan versions may still describe similar work. Prefer cases with less than half of planned length within 15 m of a tenure line, then sort by block record ID. Skip a candidate if more than 25% of its area overlaps a selected polygon in the area. Use the locality counts above.
- To reduce leakage, withhold each tenure record running at least 20 m inside the intersection of the block with a 15 m buffer of same-plan roads. Retain at least one host. This removed 46 record occurrences across 25 blocks. The buffer is a test assumption. It can exclude a legitimate shared approach and cannot guarantee historical separation. Thirty-nine blocks had a mapped line touching or within rounding distance before withholding.
- The solver saw the polygon and remaining mapped records, without proposed road lines as guides. Use an interior point on a wide span near mid-height, rank snapped points on distinct eligible source sections, then run the app’s bounded terrain search. For 24 misses, rank a 5 × 5 interior lattice by central-difference ground slope and try up to three sites, stopping at the first site yielding a path. No goal comparison mixes ends. This retry rule was developed on these cases and needs a separate validation set.
- Use [Terrarium regional elevations](https://registry.opendata.aws/terrain-tiles/) at zoom 12, about 22.6–25.0 m cells, the default road template, a 12% grade screen, 25 m minimum design radius and default corridor settings with a 180 m initial half-width. Compare cost, length, grade and drainage for every start at the selected end. Flagged rows cannot lead. A cost leader is the lowest available screened allowance among the returned candidates. The terrain search score uses a different model. Neither gives a bid price or a global optimum.
- The ground-skid comparison uses each alternative alone, with travel inside the polygon and the existing 350 m level / 200 m at 30% uphill / 40% maximum ground slope planning assumptions. Shares use the whole gridded block including steep and unknown cells. There is no assumed access from another road. No field survey, soil or stability inventory, ownership clearance, stream classification, project-specific exclusion layer, structures, volume, destination, season or equipment specification was supplied. Model drainage features do not establish actual water crossings. Fine terrain and site-specific controls could change every ranking.

## What belongs in the solver

The [BC Ministry of Forests Engineering Manual, May 25, 2026](https://www2.gov.bc.ca/assets/gov/farming-natural-resources-and-industry/natural-resource-use/resource-roads/engineering-manual/engineering_manual.pdf) ties route reconnaissance to landing options, the harvest system, junctions, destinations, crossings, terrain hazards and land interests (§§2.1.2–2.1.4, pp. 95–96). Table 3-5 and §§3.5.2.3–3.5.2.8 distinguish suggested design controls by speed, load direction, sustained grade, short pitches, tight curves and junctions. For example the 30 km/h row gives a 35 m minimum radius and suggested 12% favourable and 8% adverse sustained grades. The app defaults used here are a reproducible test case. The manual explicitly calls for site-specific decisions.

The [Forest Planning and Practices Regulation](https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/14_2004) distinguishes stream, wetland and lake classes (§§47–49), restrictions and exceptions for roads in riparian management areas (§50), crossings and fish (§§55–57), and road and structure requirements (§§72–78). A single default setback or crossing price cannot implement these provisions. Applicability and current site requirements need a qualified review.

### Recommended next changes, in order

1. **Prove a usable exit.** Trace a continuous connected route to the selected destination. Flag unknown status, other rights, seasonal closures, bridge capacity and rehabilitation. Include an existing-access-only case when an entry road already serves the block. A physical intersection alone does not authorize a haul.
2. **Choose the harvest system and service requirement before minimizing cost.** Enter ground, forwarder, cable or mixed operation, volume by area, candidate deck footprints and the area or volume that must be served. Rank alternatives reaching that requirement by incremental construction, rehabilitation, crossings, maintenance, hauling, extraction and eventual deactivation. Report cost per additional served cubic metre where usable volume exists. Show unserved areas and alternatives if the target cannot be met.
3. **Keep hard constraints separate from prices.** Check prohibited areas, documented crossing opportunities, terrain stability and vehicle-specific geometry. Require a marked exception or site decision for unresolved constraints. An absent layer should show as unknown. Return a reason at each failed junction and the next useful data request.
4. **Search junctions and landings together.** Vary the tie-in along each eligible host and test heading, sight distance, turn radius, grades through the junction and vertical match. Then optimize profiles and connected spurs. Preserve side-by-side cost, coverage, disturbance and risk differences. Never automatically promote a planning winner to a field design.
5. **Validate against independent completed roads.** Split by whole plan and district, hold out later roads, measure junction distance, overlap in both directions, coverage and field rejection reasons. Compare first with nearest-only, then with current human layout under the same control points. The proposed FOM sample gives a useful test of workflow and geometry, with no ground truth about what was actually built.
