# Crown detection and registration

These tools process tree products privately. The default PGMaps tile build keeps its published files unchanged. A survey with no controls retains its native coordinates. A validated translation belongs to one survey and detector. Never transfer it to terrain, buildings, roads, another acquisition or another height measurement protocol.

## Use a PGMaps inventory or a point layer

From the repository root, run the following command to inspect the source fingerprint and counts per method.

```sh
python scripts/lidar/tree_registration.py \
  src/pages/dev-lidar/inventory/inventory.generated.json \
  --epsg 3157 --output /tmp/inventory-audit.json
```

For an independent GeoJSON FeatureCollection, supply WGS84 Point geometry, a unique properties.id per method and properties.height_m in metres above ground. Polygon records require properties.lon and properties.lat for the detected apex. An optional properties.method separates different detectors. Use the survey's projected metre EPSG code. A collection without source_sha256 uses the input file digest.

Supply --controls private/controls.json on the standalone registration command. The same step runs from run.py, process.py, build_tree_inventory.py and dense_tree_crowns.py with --tree-controls private/controls.json --registration-out private/audit.json. Keep the audit outside all public, generated and input directories. Run separately by acquisition, survey area and vertical reference. For a normalized point cloud, use the fingerprint of that normalized file.

Example of the input shape, deliberately too small to activate a correction

```json
{
  "source_sha256": "replace with the digest recorded in the first audit",
  "epsg": 3157,
  "fit": [{"id": "a", "e": 500020.3, "n": 5900123.1, "height_m": 21.7}],
  "check": [{"id": "b", "e": 500042.1, "n": 5900195.3, "height_m": 15.2}],
  "stems": [{"id": "c", "e": 500052.5, "n": 5900186.6, "height_m": 18.4}]
}
```

Keep fit, check and target stems disjoint. Prefer independent surveyed control areas spread across the acquisition. For unbiased estimates, reserve additional sites for scoring. Tree locations are only used after crown detection. If the only available data are a point cloud and imagery, omit the controls. Absolute translation into a surveyed stem frame is unidentifiable from those inputs alone.

## Detect dense drone crowns

```sh
python scripts/lidar/dense_tree_crowns.py --source private/normalized.laz \
  --normalized --output private/trees.geojson --registration-out private/audit.json
```

The example requires projected metres and Z already normalized to local ground. Use a ground model suitable for the acquisition, check missing coverage and exclude buildings before running. The source cloud must fit in memory. The command partitions a crop into 20 m reporting cores with 4 m context. For the scored isolated-plot version, call detect_tile with local coordinates in [0, 28) m and use apices on the same point order. The CLI reports peaks in the owning core. Independent processing near seams can still split or duplicate trees. Test seam behaviour and density before using on an operating area. The 15 cm cell size, 24 cm smoothing, 60 cm suppression and 30-return minimum were developed on high-density drone plots. They require new testing for conventional airborne scans.

## Interpretation

* A height-filtered vote over nearby candidate-minus-control displacements seeds three one-to-one median refinements. A correction requires 12 fitting and 8 check stems, 8 supporting links and at least 30% fitting support, horizontal displacement at most 3 m, and absolute height bias at most 2 m. Validation requires at least five links covering at least 35% of controls, no loss in link count and at least 0.05 improvement in average bounded residual score. These are experimental guards.
* Subtract offset_m from detected easting, northing and above-ground height. The aligned output is a separate point list. Original polygons, raw point positions, site attributes and display IDs are unchanged. The controls digest and audit decision are retained. With no accepted change the original layer remains authoritative.
* Sparse one-to-one assignment prioritizes match count, then minimizes squared normalized horizontal and height residuals. Default gates are 2 m and the larger of 3 m or 25% of stem height. Unmatched stems have no link. A distinct link costs at most 0.5 and beats alternatives for either endpoint by at least 0.2. Review even distinct links before attributing volume to individual stems. A null margin means there was no competitor.
* tree_height_calibration.sample_windows and calibrate_windows are for known-location height sampling. Construct trial [east, north, radius] rows and a zero-offset baseline, compute window maxima and split fit/check indices. Apply the chosen row and subtract the median bias, flooring height at zero. Empty calibration windows are excluded across all controls unless an explicit fallback has already been supplied.
* tree_image_alignment.image_offset compares texture on co-gridded north-up canopy and image bands, validates on the opposite half, and returns where to sample imagery relative to canopy. The result is for image features only. It cannot supply an absolute field control or Z calibration.

Run python -m unittest test_tree_registration from scripts/lidar. No network key is required for local files.
