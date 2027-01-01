# BC tree measurements and planning trials in Rust

This standalone crate runs offline, with no third-party Rust dependencies. The optional GIS feature links to a local GDAL installation. It does not modify PGMaps deployments, inventory snapshots or scraper data. It accepts measurements and existing point labels. It does not extract trees from LAZ or train neural networks.

See [the December inventory trials](TRIALS.md) for the current results and simulation correction, [the Gaffney pilot](PILOT.md) for the field plan, [the follow-up](RESEARCH.md) for the tree-ID and volume trials, and [the API crosswalk](PORT.md) for the 34 original export names.

## Run

Use a stable Rust installation with Cargo. Tested with rustc and Cargo 1.85.1 on Linux x86-64. From this directory run

```sh
cargo test --offline
cargo build --release --offline
target/release/pgmaps-forest KBEC examples/stems.csv 3 10 17.5 examples/products.csv
target/release/pgmaps-forest KBEC examples/stems.csv 3 10 17.5 examples/weighted.csv examples/defects.csv
target/release/pgmaps-forest scale examples/scale.csv
```

Read the exit code before consuming output. Errors can leave partial output. CSV output goes to stdout. Timing and aggregate scale error go to stderr. Tables use exact header order, decimal points, simple unquoted values and unique identifiers. Preserve full IDs including source, run, method, plot and candidate in project data. A repeated integer on another plot or in another run does not establish identity.

### Stems and cuts

`pgmaps-forest MODEL trees.csv stump_dm top_cm min_dbh_cm [orders.csv|-] [reject.csv|-] [repeats]`

Input columns are `id,zone,code,dbh,height`. Use centimetres for diameter at breast height (DBH) and metres for height. Input intact trees only. The merchantability threshold is inclusive. `dm` is integer decimetres, so 3 means 0.30 m. Top is minimum inside-bark diameter in cm. Enter the broad zone SBS, for example, and keep SBSmk1 as separate metadata. For KFIZ3 use a forest inventory zone letter instead. Species groups and supported zone pairs are in src/keys.csv. The only field aliases are SW, SE, SB and SX to S, BL to B and EP to E. Unknown keys return errors. The stem multiplier defaults to 1.0. The library can supply a different multiplier on BEC models.

The whole stem includes stump. Gross above stump is wood meeting the top requirement before DBH eligibility. Eligible volume adds the DBH cut. Neither includes deductions for decay, waste or breakage. The intact-tree profile uses 10 cm Smalian slices. Stump must be between 0 and 13 dm. Heights must exceed 1.4 m and be at most 90 m. DBH must exceed 1 cm and be at most 1,000 cm. Extreme combinations outside the measured domain may produce implausible results even within these limits.

The optional order file uses `name,length_dm,trim_dm,top_cm,value_per_m3,cut_cost`. The top must meet the stem minimum. The optimizer maximizes the sum of value per gross cubic metre times piece volume minus cost per cut. It chooses any combination of complete lengths on a 10 cm grid. It may skip intervals, with zero value assigned to waste. A minimum top applies throughout a piece including its trim. The optional file `id,from_dm,to_dm` excludes half-open intervals above ground from cuts and trim. The pattern reports height from ground through nominal end, excluding trim. Reject intervals affect log recovery only. Weights and defects in the examples are synthetic. No sweep model, defect detector, grade estimates, net deductions or market prices are implied. Do not apply sample ratios to the whole forest without independent verification.

### Other commands

- `pgmaps-forest canopy training.csv units.csv` fits net m³/ha through the origin with hectare weights. Headers are `ha,predictor,net_m3ha` and `id,ha,predictor`. Predictor is supplied externally. In the example it is P95 of the canopy surface times fraction ≥2 m. Build matched spatial supports and exclude overlapping units first.
- `pgmaps-forest diameters psp-bins.csv heights.csv` estimates a DBH mean and shares at 17.5 and 30 cm. Supply the study bin file with `id,zone,height` on the second input. The 1.5 m Gaussian kernel weights 2 m height classes. Effective support below 30 weighted trees triggers the pooled fallback. The command fails if that pool is also sparse. This support rule is unrelated to the BC calibration plot minimum. The training trees are a historical sample with differing plot designs. These unweighted distributions do not directly estimate population stocking.
- `crosswalk [repeats] < labels.bin` compares interleaved little-endian signed i32 pairs for the same original points, typically at least 2 m above ground. A missing point ID is encoded as zero or negative. Pre-align on original return keys and filter both streams identically. The program cannot infer correspondence from array length. It reports the primary ID, best peer ID, shared returns and point intersection over union. It breaks ties by smaller secondary ID. It makes no one-to-one claim. The scored reference comparison in the research pack uses separate one-to-one assignment.
- `pgmaps-forest hegyi candidates.csv radius_m` takes one neighbourhood with header `id,x,y,size,code`. Planar coordinates in metres, a positive common size measure and a species code are required. Results are the sum of neighbour size divided by focal size and by distance plus 0.01, split into same and different species groups. Distance weight is 1 and size weight 0. For a species-blind index use the same code for all trees. The pilot supplies top height instead of DBH as a proxy. Include buffer trees where available and discard their output. The trial plots lack edge correction.
- `pgmaps-forest scale blocks.csv` compares forecasts and scale volumes. See examples/scale.csv for the header and a synthetic cancellation test. Provide one record per disjoint harvested block. Aggregate multiple tickets before supplying a block. Each block and footprint ID must occur only once. The two footprint IDs in each record must match, and the same volume definition must apply throughout the run. The scale command checks the entire input before writing CSV. Check net area, dates, products, minimum top, live/dead, culls, units, transport, source loads and residual inventory first. The command checks keys, not geometry or tickets. It reports signed bias and summed absolute m³ error divided by total scale. No harvested Gaffney observations were supplied.

## Scope relative to FAIBBase 2.0.0

The library implements the computational tasks of all 34 named exports. The [crosswalk](PORT.md) identifies the native entry points, test coverage and differences from R. The CLI exposes common tasks. The library handles the other functions and batched use. Rust never shells out to R. Use a locally installed GDAL 3.7 or newer with GEOS, PROJ and headers for GIS tests. Set FAIB_GDAL_LIB_DIR to the directory containing libgdal.so when it is outside the linker search path.

```sh
cargo test --offline --release
cargo test --offline --release --features gdal
cargo build --offline --release --features gdal
target/release/faib biomass 2008 "white spruce" 27.6 21.3
target/release/faib site bl SBS ds sw 24.5
target/release/faib broken KBEC SBS S 34 15 22
target/release/faib account KBEC SBS S 30 21 0.3 10 14 4.9 4.9 4.9 4.9 4.9
target/release/faib field 10 90 6 walk 1 0 2 2 0 5 3 20 8 > field.svg
target/release/faib attributes reference/test.geojson 0 4326 -123 54 bec
target/release/faib raster reference 3005 1123910 1148890 sw pl
```

The examples use synthetic spatial fixtures. Use trusted local raster and vector files. The field drawing accepts triples of numeric tree ID, bearing clockwise from north and horizontal distance in metres. The account command reports the potential whole stem, with volumes above and below a break separately. Use Stem::tree_volumes for a truncated profile. The command uses a 1.3 m breast height and 3 m minimum length. Blank PSP output means the upstream sum is missing. Pass wood lengths after the stump argument. Lengths must cover the tree.

Reference tables came from the linked R source. Its old QCI generator checks the spelling KBEVQCI_OLD while its evaluator checks KBECQCI_OLD. The export script uses each spelling in the appropriate place. KFIZ3 comparisons call the lower-level evaluator directly. The higher-level R wrapper uses a BEC column in a FIZ path. These checks establish agreement with the R evaluator on the sampled values, not all possible inputs or package-wide parity.

To regenerate the checked-in tables and test vectors, use R with data.table and fpCompare and an upstream checkout at the revision in NOTICE. Run `Rscript reference/export.R /path/to/FAIBBase` from this directory. Adding the absolute path to the trial intact.csv runs the reference volume comparison and writes r-outputs.csv beside that input. Tests cover all keys at four stem heights using a 29.3 cm DBH and 23.8 m height. The study also separately checks 243 intact KBEC cases. Benchmark times cover the indicated computations, excluding raw LiDAR processing, and depend on processor and I/O.


To regenerate the additional tables, run the following from the same directory against the pinned R checkout. The harness uses scalar equivalents for string splitting and the literal case expressions in the site-index code. R is required only for regenerating reference values. Setting FPCOMPARE_SRC to the source file is also supported when fpCompare is unavailable as an installed package.

```sh
python3 reference/tables.py /path/to/FAIBBase
Rscript reference/extended.R /path/to/FAIBBase
Rscript reference/survey.R /path/to/FAIBBase
```
