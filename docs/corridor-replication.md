# Build a 3D transmission corridor

This page covers the tower-by-tower views. The page's front door is now the [corridor twin](corridor-twin.md).

[Prince George](/dev/corridor?view=prince-george) is the working example. Choose **Inspect 3D line** for T–002, **Side view** for sag and **Fly spans** to advance through the route. Use either arrow or drag the map to interrupt the flight. On a phone, open the sidebar to see the profile. The header also opens [McBride](/dev/corridor?view=mcbride) and the [separate historical samples](corridor-data.md).

## Fly the Prince George route

Start on [Prince George](/dev/corridor?view=prince-george). **Start tour** visits the conditions. Select **Wildfire** and move the simulation clock to track the moving front. The red area and distance are illustrative. **Inspect 3D line** selects a nearby tower, or T–002 when starting from the overview.

- **Along line** looks down the outgoing wires. **Side view** frames the sag. **Fly spans** moves the target continuously toward T–025, keeping the chosen angle. The sidebar follows the start of the current span. Starting from the end returns to T–001.
- **Orbit** circles the selected base once in 22 seconds. Stop with the active button, Escape, a map gesture or a new selection. Use the tower label to recenter. Reduced motion skips automatic transitions. Flights and orbits start only on request.
- **Map layers → LiDAR canopy · 3D** controls the trees. Zoom into the first four spans. **Show gaps on map** independently controls the vertical markers from the wire study. The two layers use different subsets of the scan.

[GeoToolkit's route camera](../packages/geo-toolkit/src/calculations/route-camera.ts) takes cumulative distance and outgoing headings. [PGMaps camera settings](../src/pages/dev-corridor/camera.ts) use a 115 m turn radius capped to half either adjoining span. The target advances at 96 m/s of animation time. Very long frame gaps are limited to half a second. This review speed has no operational meaning. Foreground elevation 120 m behind the target can reduce tilt by up to ten degrees. Terrain queries help framing and cannot check safe flight paths.

For another route, compile a new sampler from the ordered stations. Split at gaps and supply the local site centre, headings, display pitch and camera speed. Use the target distance to select the matching span, including on rewind. Keep the camera independent of the hazard clock.

## Rebuild the canopy

Use the July 2024 scan, Python environment and shell variables from step 2 below. From the repository root, build the toolkit, then crop a separate 240 m wide strip. Keep the narrower wire input unchanged.

```sh
npm run toolkit:build
"$work/venv/bin/python" scripts/corridor/crop.py \
  "$clouds/bc_093g076_4_4_3_xyes_8_utm10_20240713_20240713.laz" "$work/wide.json" \
  --origin 511520 5960457 --bearing 270 --length 1620 --width 240
node scripts/corridor/canopy.mjs "$work/wide.json" "$work/canopy.json"
cmp "$work/canopy.json" src/pages/dev-corridor/canopy.json
```

The crop contained 4,095,759 elevated returns. [The preparation script](../scripts/corridor/canopy.mjs) keeps first echoes from multiple-return pulses in class 1, with local class 2 ground within 3 m. It masks 18 m on either side of the baseline to exclude likely wires and supports. [GeoToolkit canopy sampling](../packages/geo-toolkit/src/calculations/canopy.ts) requires at least 15 qualifying returns at least 4 m above ground per 6 m square. It chooses the point at the lower 95th percentile of relative height. The compact file contains 4,746 cells with longitude, latitude, height in metres and qualifying count.

[The map renderer](../src/pages/dev-corridor/vegetation.ts) instances conifer meshes at the displayed terrain height. It reduces detail and density in motion and at lower zoom, and hides the layer below approximately zoom 14.5. Shapes, radii, colours and species are illustrative. A cell may contain parts of several trees or a non-vegetation object. Missing coverage is unknown. Never treat these cells as a stem inventory, a continuous clearance surface or engineering evidence.

For a different site, confirm coordinate systems, use straight sections, check ground and return classifications, tune the mask for the actual structure width, and inspect the resulting canopy against independent imagery. Use classified foliage when available. Keep site data in PGMaps and pass only local metric samples to the toolkit. Replace the hard-coded sample import and attribution for the new site.

## Inspect and export the 3D parts

1. Choose **Inspect 3D line** and then **3D parts** on either simulation. The camera flight stops. The simulation clock pauses while you inspect the structure.
2. Start with **Tower**. Drag to orbit, use a wheel or pinch to zoom, and reset the camera with the circular arrow. Select a part in the scene or its row to highlight the whole group. Use the eye to hide a group.
3. Choose **Full span** to include the next support and its wires. This option requires an outgoing span. At Prince George T–002 the horizontal distance is about 492.5 m. The second base is 27.14 m lower and the centre wire drops about 21.3 m below its endpoint chord at midspan.
4. Play the assembly or scrub backwards and forwards. Moving the slider restores the groups through the chosen stage. **Show all** restores the complete model. The stages explain geometry and do not prescribe a construction sequence.
5. Choose **Export visible parts · GLB**. Hiding a group or stopping at an earlier stage removes it from the download. Highlighting only changes the preview. The grid and camera stay in the viewer. The file opens in a glTF 2.0 viewer or Blender. Use the node names and `extras` to identify supports, wire groups and sources.

Member counts describe the generated geometry. For example, the crossarm count includes its individual truss members. Each insulator string counts once. Each wire group counts once regardless of the number of curve subdivisions. The pad sizes, steel sections, colours, fittings and cable thicknesses are illustrative. This model is unsuitable for quantities, fabrication or safety checks.

### Geometry and placement

The design draws on [KonstruktJS](https://github.com/maxliebscher/KonstruktJS/tree/4dbdd4c780a67703bc217534f85c12cd436f4552), especially its [assembly order](https://github.com/maxliebscher/KonstruktJS/blob/4dbdd4c780a67703bc217534f85c12cd436f4552/src/assemblyOrder.js) and [placement conventions](https://github.com/maxliebscher/KonstruktJS/blob/4dbdd4c780a67703bc217534f85c12cd436f4552/docs/placement.md). The transmission geometry is independently implemented in GeoToolkit. PGMaps uses Three.js for the viewer and export. No KonstruktJS code, models or runtime are bundled.

GeoToolkit's [powerAssembly](../packages/geo-toolkit/src/calculations/power-assembly.ts) uses the same member and wire axes as [powerGeometry](../packages/geo-toolkit/src/calculations/power-lines.ts). Coordinates are in local metres from the first base. Positive X points right, positive Y points up and negative Z follows the outgoing span. At a bend, each tower retains its original orientation. Attachment points are called sockets. Each wire joins matching socket indices on adjacent towers.

The GLB root records longitude, latitude, origin elevation, bearing in degrees from north, socket positions and source notes. The geometry uses relative heights and has no vertical exaggeration. For a fitted Prince George span both bases come from the July 2024 scan in CGVD2013. Other spans use the map's sampled terrain at both ends with display exaggeration removed. If terrain is missing, the viewer labels both bases as level. Keep these estimates separate from survey elevations.

### Add a design or component

- For another location with the same hardware, change the ordered supports, attachment offsets, heights and sag in the route input. Reuse the same inspector and exporter. Supply the new site's elevation source and attribution in [AssemblyDialog](../src/pages/dev-corridor/AssemblyDialog.tsx).
- For a new tower shape, extend `Support.design` and the support builder in `power-lines.ts`. Build members in metres using the supplied projection. Use the attachment coordinates for both hardware and wire ends. Keep the old design covered by regression tests.
- For a new component, add its geometry and role to `power-assembly.ts` and place its stage in the reveal order. Add the material, solid shape and readable label in [powerMesh.ts](../src/pages/dev-corridor/powerMesh.ts). Update the count if several pieces form one item. The scene and GLB share this builder. [mapTower.ts](../src/pages/dev-corridor/mapTower.ts) rotates the selected tower into east, north and up axes for the close-up map. It thickens narrow frame members for visibility. The overview keeps lightweight lines.
- Test a straight span, a bend, a change in base elevation, a missing outgoing connection and the last tower. Verify the two ends of every wire against its sockets and check that an exported hidden group is absent. For a new GeoToolkit revision, run its checks and confirm CI before updating the PGMaps submodule.

## Decide what the evidence supports

| Input                  | What to draw                                                                       | What to verify                                                         |
| ---------------------- | ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Centreline only        | Label synthetic spacing and towers, as in McBride                                  | Never assign invented utility IDs to the model                         |
| Ordered tower points   | Place one frame per mapped support and join consecutive pairs                      | Check way order, gaps, junctions, crossings and parallel lines         |
| Tower and wire returns | Use fitted heights, offsets and sag only where a reviewed scan covers the span     | Compare the raw point cloud, mapping, another flight or a survey       |
| Vegetation evidence    | Display sampled vertical gaps with missing bins left blank                         | Review point classes, scan date and coverage before interpreting       |
| Operator records       | Use verified asset IDs, structure drawings, conductor and load cases when licensed | Check datum, redistribution terms, engineering limits and survey dates |

The public-data path works without a utility agreement. Circuit identity, voltage, loading, engineering clearances and present conditions remain unknown in this example. The wildfire is simulated. It cannot predict an incident or guide dispatch.

## Rebuild the Prince George sample

Start at the PGMaps repository root with its submodules and npm dependencies installed. The page ships a small [derived JSON file](../src/pages/dev-corridor/prince-george.json). The following offline steps are for refreshing the data. Browsers do not fetch LAZ files.

### 1. Keep the original way order

The [checked-in extract](../scripts/corridor/towers.geojson) contains 25 consecutive nodes in [way 104404323](https://www.openstreetmap.org/way/104404323), approximately 9.5 km. T–001 through T–025 are local labels. The source IDs live in the GeoJSON. © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Retain attribution and observe database redistribution obligations.

For a refresh, save a small OSM XML export containing the way and its nodes. One source is the [OSM API full way](https://api.openstreetmap.org/api/0.6/way/104404323/full). Use a regional extract for bulk work. Pass the way ID and two endpoint node IDs in way order. Compare against the saved sample since live mapping can change.

```sh
work=$(mktemp -d)
python3 scripts/corridor/osm.py /path/to/way.osm 104404323 1942181985 1942182051 "$work/towers.geojson"
diff -u scripts/corridor/towers.geojson "$work/towers.geojson"
```

[osm.py](../scripts/corridor/osm.py) expects one power=line way and a continuous run of power=tower nodes. It stops at missing, repeated or differently tagged supports. Inspect those locations and split the input. Joining nearest neighbours can silently cross to the wrong circuit. Review long gaps even when the tags pass.

### 2. Select a straight section and crop the scans

Download [2019](https://nrs.objectstore.gov.bc.ca/gdwuts/093/093g/2019/pointcloud/bc_093g076_4_4_3_xyes_8_utm10_2019.laz) and [July 13, 2024](https://nrs.objectstore.gov.bc.ca/gdwuts/093/093g/2024/pointcloud/bc_093g076_4_4_3_xyes_8_utm10_20240713_20240713.laz) from [LidarBC](https://lidar.gov.bc.ca/pages/download-discovery), retaining the filenames. Together they are approximately 614 MB. The horizontal CRS is NAD83(CSRS) / UTM zone 10N (EPSG:3157). The elevations are CGVD2013. Contains information licensed under the [Open Government Licence – British Columbia](https://www2.gov.bc.ca/gov/content?id=A519A56BC2BF44E4A008B33FCF527F61).

```sh
work=$(mktemp -d)
clouds=/path/to/downloads
python3.12 -m venv "$work/venv"
"$work/venv/bin/python" -m pip install -r scripts/corridor/requirements.txt
for stamp in 2019 20240713_20240713
do
  "$work/venv/bin/python" scripts/corridor/crop.py \
    "$clouds/bc_093g076_4_4_3_xyes_8_utm10_${stamp}.laz" "$work/$stamp.json" \
    --origin 511520 5960457 --bearing 270 --length 1620 --width 36
done
```

[crop.py](../scripts/corridor/crop.py) reads chunks in projected metres. The origin is the strip start, bearing is clockwise from grid north, x increases along the line and y to its right. Width is total width. The script keeps class 1 returns more than 2 m above class 2 ground within 3 m, plus a ground reference grid. Review the actual returns inside the strip. A tile footprint can overlap an empty area.

### 3. Fit both dates and check the result

```sh
npm run toolkit:build
node scripts/corridor/detect.mjs "$work/2019.json" "$work/20240713_20240713.json" \
  "$work/result.json" scripts/corridor/towers.geojson
node -e "require('node:assert/strict').deepEqual(require(process.argv[1]), require('./src/pages/dev-corridor/prince-george.json'))" "$work/result.json"
```

[detect.mjs](../scripts/corridor/detect.mjs) runs GeoToolkit on each strip separately. It finds elevated return concentrations in 4 m windows within 16 m of the axis, using at least 240 returns at least 13 m above ground and 50 m between candidates. A body below the peak is required. Each span has three expected bands at −12, 0 and +12 m with 1 m lateral tolerance, 9 m minimum height and a 6 m end buffer. A robust quadratic fit uses 30 longitudinal bins and rejects sparse or poorly distributed data.

The paired example expects the same number of supports in both scans, in order from the **first node** of the input route. A missing fit, more than 5 m from a mapped point or more than 1 m between flight estimates stops the export. These are sample review thresholds. They provide no guarantee of survey accuracy.

| Check                                    | Result for the saved inputs                     |
| ---------------------------------------- | ----------------------------------------------- |
| LiDAR coverage processed                 | First five towers and four spans, about 1.57 km |
| Centre differences, 2019 to 2024         | 0.13–0.28 m                                     |
| OSM to estimated 2024 centre             | 0.77–2.19 m, median 1.42 m                      |
| Estimated heights                        | 27.26–33.28 m                                   |
| 2024 fitted sag below the endpoint chord | 8.2–21.3 m across 12 wire groups                |
| 2024 bins with possible vegetation       | 45, 48, 16 and 4 out of 48 respectively         |

The detector uses the same settings across both flights. Centre estimates can differ slightly from the earlier standalone study, which manually selected the frame and wire returns. Mapped coordinates remain unchanged. Shared attachment elevations average adjoining fits.

The profile uses first returns with multiple echoes as **possible vegetation**. The script excludes the tower ends and points near fitted wires. Within 2 m laterally of each wire band, it records the smallest signed vertical gap per bin. The line in the chart is the centre band. Markers can refer to any of the three bands. Missing observations stay empty. The T–002 sample minimum of 8.7 m is a historical estimate. Reflections, missing foliage, ground errors, conductor swing and temperature can change the interpretation. No safety threshold is applied.

## Try another mapped line without LiDAR

This second test uses a [different OSM way](https://www.openstreetmap.org/way/104561189) near Prince George. Use a small XML extract containing its nodes or download the [full way](https://api.openstreetmap.org/api/0.6/way/104561189/full). Run from the PGMaps root after building GeoToolkit. Replace the three IDs and the input file for another site.

```sh
work=$(mktemp -d)
python3 scripts/corridor/osm.py /path/to/second.osm 104561189 1204930695 9263696642 "$work/second.geojson"
node --input-type=module - "$work/second.geojson" <<'JS'
import { readFileSync } from 'node:fs'
import { powerRoute, powerGeometry, spanView } from '@pgmaps/geo-toolkit/calculations/power-lines'
import { powerAssembly } from '@pgmaps/geo-toolkit/calculations/power-assembly'

const { features } = JSON.parse(readFileSync(process.argv[2], 'utf8'))
const route = powerRoute(features.map(({ geometry }, index) => ({
  point: geometry.coordinates,
  design: 'lattice',
  height: 30,
  attachments: [[-6, 22], [0, 25], [6, 22]],
  sag: index + 1 < features.length ? [6, 6, 6] : undefined,
})))
const segments = powerGeometry(route, route.map(() => 0))
const wires = segments.filter(segment => segment.part === 'wire')
const cameras = route.slice(1).map((_, i) => spanView(route, i))
const assembly = powerAssembly(route, 0, { start: 0, end: 0 })
console.log(assembly.stages, assembly.sockets.length, 'wire attachment points')
console.log(route.length, 'supports,', cameras.length, 'spans,', wires.length, 'wire segments')
console.table(cameras)
JS
```

The second sample produces five supports, four camera targets and 288 individual wire segments (4 spans × 3 wires × 24 subdivisions). The first solid span has six attachment points. Omit `end` for one tower. Flat ground and all dimensions here are illustrative. Use sampled terrain at the supports when rendering, and review the design and sag before adapting the example. The segment endpoints are ready to supply to a deck.gl LineLayer as in [PowerLine.tsx](../src/pages/dev-corridor/PowerLine.tsx). This example does not register another PGMaps page.

## Adapt to another place

1. **Start with the map.** Extract a connected run as above. Keep each branch separate. For an inventory of poles or a different schema, adapt the tag filter and design explicitly. Verify the first, last and turning structures against imagery. With only mapped points, skip Python scan processing and provide representative geometry with a visible model label.
2. **Set up the geometry.** Follow [mappedSupports](../src/pages/dev-corridor/transmission.ts). Import `powerRoute`, `powerGeometry` and `spanView` from `@pgmaps/geo-toolkit/calculations/power-lines`. Supply each support's longitude and latitude, design (`delta`, `lattice` or `pole`), height, and attachment pairs in metres right of centre and above the base. Match wire identities in order across the span. Omit outgoing sag at a break or the last support. Pass null for missing ground so spans are skipped. Use separate paths for disconnected runs.
3. **Calibrate each scan.** Choose straight strips with a common projected metre CRS and vertical datum, split bends and mosaic adjoining tiles if needed. Inspect a cross section for attachment count and offsets. Adjust crop dimensions, return classes and detector thresholds for local density. The sample exporter assumes paired flights covering a route prefix. For interior strips, join results to original node IDs and adjacent span endpoints before building the display arrays. With one flight use the individual functions in `@pgmaps/geo-toolkit/calculations/power-scan` and omit repeat metrics. For classified vegetation, supply reviewed class flags to `vegetationProfile`.
4. **Keep assumptions local.** The Prince George V-frame silhouette is inferred. The other 20 towers use 31 m frames. Beyond the four fitted spans the drop is estimated as `0.000087 × length²` in metres. Recalibrate for a different line. The wire model is `z(t) = (1−t) z0 + t z1 − 4 s t (1−t)`. The overview enlarges the structures. Close inspection anchors them to display terrain, while profile values stay in the survey datum.
5. **Register the view.** Add a corridor definition and route metadata in [transmission.ts](../src/pages/dev-corridor/transmission.ts), a selector option and context in [DevCorridor.tsx](../src/pages/DevCorridor.tsx), and labelled conditions in [scenario.ts](../src/pages/dev-corridor/scenario.ts). Parameterize the PG-specific scan, attribution, camera framing and profile limits in PowerLine, CorridorMap, LineInfo and GapProfile for the new site. Supply its own dates, labels and coverage. The example fire moves north toward T–008 and uses assigned spans 6–10. Other orientations require a new path, distances and risk assignments. Do not transfer this fire or wind record to another area.
6. **Verify before replacing the fixture.** Review failed matches, inspect representative cross sections, check fits against withheld points or another survey, and label all unresolved spans. Review the generated JSON before copying to the app. Keep LAZ files and intermediate strips outside the application.

## Test the result

```sh
npm run toolkit:build
npx vitest run src/pages/dev-corridor packages/geo-toolkit/src/calculations/power-lines.test.ts packages/geo-toolkit/src/calculations/power-assembly.test.ts
npx playwright test tests/e2e/corridor.spec.ts --workers=1
```

The browser suite uses deterministic image and elevation tiles with real MapLibre and deck.gl layers. Also compare desktop and mobile with normal motion and live imagery. Check the overview, the end of the route, a bend, a fitted span and a modelled span. Change camera angle, interrupt a flight, toggle the green markers, switch corridors and rewind. Inspect the timeline against the [timeline notes](corridor-data.md#reading-the-timeline). The LiDAR profile must stay unchanged as the simulated day advances.
