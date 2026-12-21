# Reviewing possible duplicate treetops

The optional `--crown-review-out PATH` flag on run.py, process.py and dense_tree_crowns.py writes an additional, separate GeoJSON of 25 cm treetop candidates. All points survive in this file. The regular products, registration input, inventory and published manifest are unchanged. The flag is off by default. Specify a new path outside inputs and published products.

For a bounded, projected, height-normalized LAS or LAZ in metres run

    python scripts/lidar/dense_tree_crowns.py --normalized --source survey.laz \
      --output compact.geojson --crown-review-out fine-review.geojson

For the checksum-pinned BC analysis source run

    python scripts/lidar/process.py --source tile.laz --output analysis \
      --crown-review-out private/review.geojson

For the latter path, the 1 m DTM and validity, roof and ground-support masks come from the existing BC processor. Normalized mode requires heights above ground as Z. A 400 million cell size limit bounds the temporary 25 cm raster to 1.6 GB on disk. Use smaller overlapping source tiles for larger areas and audit boundary decisions. Input points must be finite. Inspect the height datum, leaf status, acquisition dates and density before transferring a setting.

The identifiers name cells relative to the input extent. Use the source digest to distinguish runs. The geographic coordinates stay in the source frame with no empirical Montana adjustment. Use the registration module separately for a survey with supported offsets. These identifiers are local candidates. Never overwrite permanent field IDs from them.

## Review workflow

- Load the GeoJSON in a map. Filter by `review = true` to inspect the lower peak of each candidate group. Its `representative` is the ID of a retained peak, with horizontal separation in `distance_m`. Display only `review = false` to preview the proposed groups. This changes no source files.
- The 25 cm raster uses a 3 × 3 maximum, 30 cm Gaussian smoothing, a 7 × 7 local maximum test at 5 m, and a 5 × 5 snap to the highest return. Marker watersheds grow on the smoothed canopy above 2 m. Prominence measures the drop to the highest connecting saddle leading to a higher peak. A root has its smoothed height as its prominence. Separate 450 m cores have an 8 m halo. Prominence is local to a buffered tile.
- Groups use 8% of the lower height as reach, capped at 3 m. Its prominence must be no more than 3% of that height. Choose the taller peak first and prohibit chains. Prominence can be determined by a different higher neighbour. The rule is a review screen, not proof of ownership.
- The transfer experiment used normalized Montana grids, an interior guard band and its own registration. Production survey outputs may differ. The separate experimental BC-assisted ranking model and its marker budget are not enabled here.

Run the checks in scripts/lidar with `python -m unittest test_crown_review test_processing test_tree_registration`.
