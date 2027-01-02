# Using PotreeConverter output in PGMaps

**Use the three data files as the interchange format.** [3dtrees_potree at 01b30bd](https://github.com/3dTrees-earth/3dtrees_potree/blob/01b30bd1a42afa5250a44075257b6ed0e33d8ae3/README.md) wraps a LAS/LAZ converter. It builds a multiresolution octree for a viewer and can add display colours to existing tree labels. It does not infer trees, species, terrain or scanner paths. The [dataset page](lidar-dataset-entry.md) and those processing steps are separate products.

The [Dockerfile](https://github.com/3dTrees-earth/3dtrees_potree/blob/01b30bd1a42afa5250a44075257b6ed0e33d8ae3/Dockerfile#L22-L118) builds PotreeConverter 2.1.1 from source, despite the README mentioning a prebuilt binary. Its [patches](https://github.com/3dTrees-earth/3dtrees_potree/blob/01b30bd1a42afa5250a44075257b6ed0e33d8ae3/patches/README.md) address duplicate fields, chunking and thread limits, large LAZ seeks, dense Poisson sampling, parallel indexing and optional colour fields. The resulting metadata uses format version **2.0**.

## Example conversion

For a POSIX shell with Git and Docker, start in a fresh directory containing an authorized `input/plot.laz`. Keep the source read-only and give the converter a writable work directory for chunks and temporary files.

```sh
git clone https://github.com/3dTrees-earth/3dtrees_potree.git converter
git -C converter checkout --detach 01b30bd1a42afa5250a44075257b6ed0e33d8ae3
docker build --tag lidar-converter:01b30bd ./converter
mkdir output
docker run --rm --network none --user "$(id -u):$(id -g)" \
  --mount "type=bind,src=$PWD/input,dst=/input,readonly" \
  --mount "type=bind,src=$PWD/output,dst=/work" --workdir /work \
  lidar-converter:01b30bd python /src/run.py \
  --source /input/plot.laz --outdir /work/plot \
  --encoding UNCOMPRESSED --method poisson --numthreads 4
```

Expect `metadata.json`, `hierarchy.bin` and `octree.bin` together in `output/plot/`. Record the input checksum, CRS, height reference, command and resulting image ID. The wrapper revision is pinned, but the base image and package installation can change. This is a static review of the [argument definitions](https://github.com/3dTrees-earth/3dtrees_potree/blob/01b30bd1a42afa5250a44075257b6ed0e33d8ae3/src/parameters.py) and [command builder](https://github.com/3dTrees-earth/3dtrees_potree/blob/01b30bd1a42afa5250a44075257b6ed0e33d8ae3/src/run.py#L58-L148). Flag names and shell syntax were checked. Docker was not run.

- The wrapper defaults to `BROTLI`. The example requests interleaved records for simpler local decoding. `DEFAULT` defers to the native binary. `--numthreads` and `--grid-size` take effect only if its help advertises them. Grid size controls conversion chunks, independent of any later voxel analysis.
- For a file with a scalar `PredInstance_FM` extra dimension, append `--special-coloring --special-coloring-instance-attribute PredInstance_FM --special-coloring-sidecar-json`. Use `--special-coloring-ground-id=-1` in the converter when zero is a valid instance. In PGMaps, set **Unassigned segment IDs** to **Only negative IDs** for this convention. The default reserves zero and negative values for background, as in the reviewed FM and SAT products. The manifest records the choice as `potreeGroundId`. A valid segment zero survives the CSV export.
- The [colouring path](https://github.com/3dTrees-earth/3dtrees_potree/blob/01b30bd1a42afa5250a44075257b6ed0e33d8ae3/src/special_coloring.py#L312-L434) ignores `--attributes` to retain the full input layout. By default it expects both `PredInstance_SAT` and `PredInstance_FoMa`, accepting `_FM` as an alias. Process independent surveys separately. Equal instance numbers across files are pooled for each field.

## What PGMaps reads

Open the plot selector at `/dev/lidar/explorer/`. Use XYZ in metres on a plot up to 100 km across. [Supported projections](../../src/lib/geo/projectedCrs.ts) include BC Albers and selected NAD83, NAD83(CSRS) and WGS84 UTM zones. Files stay in the tab.

1. **Open LAS or LAZ…** requires a projected EPSG code in GeoKeys or WKT. The [reader](../../src/pages/dev-lidar/explorer/local/localCloud.ts) rejects conflicting codes, including extended WKT records. Ordinary files are read whole, up to 10 million returns and 512 MiB once decompressed. COPC files (`.copc.laz`) have an index and open at any size up to about 4 billion returns. Above 250,000 eligible returns, analyses use an overview: a repeatable reservoir sample, or for COPC the coarsest complete levels.
2. **Open Potree 2…** takes `metadata.json`, `hierarchy.bin` and `octree.bin` together. PGMaps recognizes supported EPSG codes, projected WKT authorities and matching PROJ definitions. Conflicting or unsupported tags stop import. The wrapper omits the [native projection option](https://github.com/potree/PotreeConverter/blob/2.1.1/Converter/src/main.cpp#L24-L36). For untagged files select the survey CRS or confirm **Local X and Y in metres · no map**.
3. Check **Vertical reference**, then **Open in 3D**. LAS defaults to source elevation. Potree requires a choice. Normalized heights above ground pass through unchanged, including negatives. For elevation, PGMaps keeps source Z and displays the difference from the lowest eligible return in the LAS file or selected Potree levels. Neither mode subtracts terrain.

### Detail that loads as you zoom

An opened file with more returns than its overview is drawn in more detail where you look. A worker keeps the file (ordinary LAS and LAZ) or reads slices of it (COPC and Potree). The explorer asks for the pieces that are large enough on the screen, nearest first, until 1.5 million returns are drawn, or 600,000 on a touch screen. The draw limit in **Settings** lowers that. Pieces out of view stay in memory for a while, up to twice that number.

The extra returns follow the overview's filters, clip box, boundaries and colours, and can be picked and measured. The status line counts them separately. Statistics, grids, sections and exports describe the overview only, so they do not change as you move. Everything stays in the tab. The code is in [local/detail](../../src/pages/dev-lidar/explorer/local/detail/source.ts) (files) and [detail](../../src/pages/dev-lidar/explorer/detail/useDetail.ts) (the view).

### Check a return against the original

Compare point CSV coordinates and fields by LAS row number, starting at zero, if Potree `OriginalPointIndex` preserves that numbering. Without that field, IDs follow breadth-first order before filtering and can change on reconversion. Record preview depth, CRS, Z interpretation, ID convention and filters.

- Both readers exclude withheld returns using mask `0x80` on legacy LAS classification or `0x04` on modern LAS and Potree classification flags when present. Optional fields include intensity, class, flags, return number and count, GPS time, source ID, user data and near-infrared. LAS angles use degrees. Potree keeps raw angles.
- Map scalar LAS [Extra Bytes](../../src/pages/dev-lidar/explorer/local/dimensions.ts) to a tree ID or colour field. Set **Unassigned ID** for background zero or −1. NoData is matched before scale and offset, including double-precision descriptors for float32 returns.
- Display RGB preserves 8-bit values. Wider channels are rounded after division by 256 if every low byte is zero, otherwise by 257. LAS checks all eligible returns. Potree includes valid metadata maxima to account for brighter descendants.

### Inspect around a selected return

From **Root only** or a deeper complete overview, pick a return and choose **Inspect finer detail**. The [reader](../../src/pages/dev-lidar/explorer/local/potree/levels.ts) adds complete intersecting levels in a 5 m or 10 m square at full height. Detail retains point identity, RGB scaling and overview Z offset, so lower returns may appear below zero. **Overview** restores the parent masks and filters.

[Limits](../../src/pages/dev-lidar/explorer/local/potree/header.ts) include 1 MiB of metadata, 128 fields, 1 KiB per point and 250,000 returns per node. Both stored and expanded bytes are capped at 32 MiB per node and 64 MiB total. Reads stay within the first hierarchy chunk, eight child levels, 256 node records and 750,000 scanned returns. A smaller column may fit when a full level exceeds budget. Missing detail leaves the overview intact.

### File checks and field layout

- [Version 2.0 metadata](https://github.com/potree/PotreeConverter/blob/2.1.1/Converter/src/indexer.cpp#L503-L517) determines field widths and order. Position uses global per-axis scale and offset. Scalars use their own transforms.
- [Hierarchy records](https://github.com/potree/PotreeConverter/blob/2.1.1/Converter/include/HierarchyBuilder.h#L240-L278) contain child masks, counts and 64-bit ranges in 22 bytes. Types 0 and 1 carry data. Proxies, overlaps and invalid descriptors block that level.
- [Octree data](https://github.com/potree/PotreeConverter/blob/2.1.1/Converter/src/indexer.cpp#L1126-L1389) uses interleaved rows for `DEFAULT` and `UNCOMPRESSED`. [Brotli](../../src/pages/dev-lidar/explorer/local/potree/brotli.ts) expands to length-checked columns with 16 bytes of Morton-coded position and 8 bytes of optional RGB. All-zero raw multi-point nodes fail, but sparse holes can resemble genuine zero records.
- [Colour mappings](https://github.com/3dTrees-earth/3dtrees_potree/blob/01b30bd1a42afa5250a44075257b6ed0e33d8ae3/src/special_coloring.py#L1029-L1060) use embedded display IDs. JSON sidecars are ignored. SAT, FM and FoMa suffixes are recognized. Duplicate normalized names fail. Bare `PredInstance` maps to SAT only with `coloring_id_sat` and no explicit SAT instance field.

Run the [LAS/LAZ](../../src/pages/dev-lidar/explorer/local/localCloud.test.ts) and [Potree](../../src/pages/dev-lidar/explorer/local/potree/potree.test.ts) checks from PGMaps with `npm exec -- vitest run src/pages/dev-lidar/explorer/local --maxWorkers=1`.

## What the previews retain

The [Revelstoke roots](lidar-dataset-entry.md) and [Nazko metadata](lidar-3dtrees-reference.md) (entry 457) share 23 named attributes and Brotli encoding. Position and RGB each contain three components, giving **27 scalar columns per point**. Their projection fields supplied no usable CRS. The survey records identify it separately.

Each Revelstoke root expanded to 82 bytes per point, compared with 76 logical bytes in the schema. Root counts matched 162,146 and 84,865. Every original index was unique within its root and within the source count. Nazko includes the root and four first-level nodes, giving 199,717 returns. Its [review package](../../src/pages/dev-lidar/explorer/DATA.md) uses a separate [tile reader](../../src/pages/dev-lidar/explorer/local/focus/nazko.ts) through depth 3. The Revelstoke previews stop at the root.

The [prepared preview adapter](../../src/pages/dev-lidar/explorer/cloud.ts) uses this zero-based column order. It differs from the octree’s field order. The older Nazko preview stopped at column 19. The [updated preparation script](../../scripts/lidar/prepare_nazko_preview.py) retains all 27.

| Columns | Contents                                                                                  |
| ------- | ----------------------------------------------------------------------------------------- |
| 0–3     | Local X and Y, source-normalized Z and original point index                               |
| 4–10    | Display RGB scaled to 8 bits, intensity, source class, return number and returns in pulse |
| 11–14   | Instance IDs for SAT and FM, then semantic classes for SAT and FM                         |
| 15–19   | Species IDs for SAT and FM, species probabilities in that order, then FM segment score    |
| 20–24   | GPS time, point source ID, user data, raw scan angle and classification flags             |
| 25–26   | SAT and FM display colour groups                                                          |

These fields are independent of the [27 structural measurements per tile](lidar-3dtrees-reference.md#the-27-structural-metrics). Those tables, the native surface grids and the half-metre occupancy grid are separate processing products. Opening the three Potree files alone cannot supply them.

## Model and colour conventions

- **Instances.** Zero denotes an unassigned return in these FM and SAT products. Separate BC inventory cores can have a valid segment zero. Use a survey, model and instance ID together. Compare predictions for a shared return through its original point index within that survey.
- Species ID 255 marks an unavailable prediction. The local Potree reader treats −1 as missing for probabilities and scores. The FM segment score is independent of species probability. The 3793 root includes 14 scores above one, reaching 1.0011003. Treat numeric species labels as experimental.
- **Display groups.** In each Revelstoke root both models use 11 display IDs including background for hundreds of instances. The unsigned 16-bit fields `coloring_id_sat` and `coloring_id_fm` reuse colours. Never join trees by display ID. The wrapper defaults to ten nearby 3D centroids and ten foreground colours. The Nazko colour mapping request returned HTTP 404 (467). Exact palette reproduction remains unverified.

## Integration and reuse

[PGMaps](../../src/pages/dev-lidar/explorer/attributes.ts) uses GeoToolkit’s independent `spatialCategorySlots` to separate neighbouring groups visually using their XY centres. This changes the palette only. PGMaps owns the file adapter, source field meanings, provenance and preview limits. Follow the [toolkit ownership guide](../toolkit-extraction.md).

The local reader uses [brotli-dec-wasm](https://github.com/ustclug-dev/brotli-dec-wasm) under MIT or Apache 2.0. Its browser decoder and the converter’s compression library have separate licences.

The upstream [converter](https://github.com/potree/PotreeConverter/blob/2.1.1/LICENSE) and [bundled viewer](https://github.com/3dTrees-earth/3dtrees_potree/blob/01b30bd1a42afa5250a44075257b6ed0e33d8ae3/src/libs/potree/LICENSE) carry BSD two-clause terms. Retain notices and disclaimers on redistribution. The bundled [LASzip](https://github.com/potree/PotreeConverter/blob/2.1.1/Converter/libs/laszip/COPYING) carries LGPL 2.1 and [Brotli](https://github.com/potree/PotreeConverter/blob/2.1.1/Converter/libs/brotli/LICENSE) carries MIT terms. Review modified library source and redistribution obligations before shipping a binary or image. The wrapper README says “as-is” and the pinned tree has no repository-wide licence grant. Obtain permission before incorporating the wrapper or its patches. Survey data and model products retain their own terms.
