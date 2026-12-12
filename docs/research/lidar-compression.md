# LiDAR compression trials

11 December 2026 · [101 graded comparisons](lidar-compression-grades.csv) · [BCTS planning](lidar-bcts-planning.md) · [Tree identity](lidar-tree-identity.md)

Keep each supplied LAZ and its SHA-256. The [implementation and verification results](lidar-storage.md) cover the new viewer files, regional GeoTIFFs, AI caches and optional COPC export. The following experiments used the earlier formats as baselines.

## Decisions by use

MB are decimal. Grades run from zero to ten within a use. A higher grade means a better fit for the priorities below. The score is independent of segmentation accuracy.

| Use                      | Recommended method                                        | Grade | Measured tradeoff                                                                                                                                   |
| ------------------------ | --------------------------------------------------------- | ----: | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Source points            | LAZ with parallel lazrs                                   |  8.33 | 45.005 MB LAS to 9.672 MB LAZ on the same 1.5 million points. Decode took 187 ms versus 596 ms with serial lazrs.                                   |
| Repeated 50 m views      | COPC derivative with original row IDs                     |  9.35 | 181 ms versus 357 ms for LAZ scans. The crop grew 21.8% and whole-crop reads were slower.                                                           |
| Browser inventory        | Delta-encoded columns in gzip                             |  8.99 | 11.379 MB to 4.458 MB, with local load and validation falling from 494 to 175 ms across seven cores.                                                |
| Tree ID cache            | Delta-encoded NPZ inside Zstd 1                           |  7.10 | 1.322 to 0.684 MB versus compressed NPZ. Writes fell from 340 to 23 ms.                                                                             |
| Temporary terrain panels | Byte shuffle and Zstd 1 on constrained storage            |  8.83 | A full-sheet check reduced 1,164 MB to 424 MB. Raw files win for speed on a fast local disk.                                                        |
| Tree register            | Parquet Zstd 3 for analysis                               |  8.12 | 0.418 MB versus 1.726 MB for the original register. Retain a CSV export for exchange.                                                               |
| Individual LAZ files     | Stored ZIP for local access                               |  8.43 | 64.04 MB. For transfer, ZIP wrapped in Zstd 3 takes 43.27 MB and a standard DEFLATE 6 ZIP takes 55.77 MB.                                           |
| 1 m terrain and canopy   | 256 × 256 tiles, separate bands, DEFLATE 6, predictor off |  8.42 | 21.820 to 17.600 MB across both PGMaps sheets. Full reads fell from 144 to 68 ms. Encoding took 14% longer.                                         |
| 20 m metrics             | Keep the current 60-band DEFLATE with predictor 3         |  8.54 | Smallest PGMaps result at 2.186 MB. Separate 32 × 32 tiles with predictor off scored 8.64 but grew 0.8% to save 0.58 ms on two single-band lookups. |
| Crown ID rasters         | 256 × 256 tiles, DEFLATE 6, predictor off                 |  8.75 | 2.179 to 1.426 MB. Full reads fell from 28.8 to 15.9 ms. Encoding took 22% longer.                                                                  |

## Which copies to keep

- **BCTS inputs.** The earlier transfer estimate of 17.1 TB across BCTS and 2.1 TB for the Prince George business area already counts compressed LAZ. Do not deduct the LAS-to-LAZ savings again. Gzip 6 on the entire 550,572,701-byte study LAZ saved only 42,961 bytes. Zstd 3 added 12,609 bytes. Both wrappers restored the original hash. Cache once by hash and reuse decoded work across models.
- **Spatial access.** PDAL conversion took a median 4.50 s on 2,834,751 points. About 26 comparable local lookups cover that cost if each otherwise requires a new LAZ scan. The test compared uncached application reads from local files. Existing in-memory indexes, remote range requests and full-sheet costs can change the result. COPC moved 2,834,750 point positions in the sequence. Retain the source hash plus the original zero-based row in the derivative. All fields and the CRS matched after reordering. A repeat conversion reordered every position and produced 174 ms COPC versus 386 ms LAZ lookups. Whole-crop reads took 419 and 361 ms respectively. The first run determines the grades. A derived row number alone cannot identify a source point.
- **Browser.** The current files wrap gzip in base64 JSON. Gzip JSON without that envelope took 8.534 MB and 353 ms. Applying HTTP gzip to the existing envelope took 8.570 MB and 454 ms. The column format saves 48.0% even relative to that HTTP case. Brotli columns were 12 KB smaller than gzip columns, but needed Brotli delivery support and took 179 ms. Version the format, validate lengths and decode limits, retain fallback reads and verify run, chunk, source hash and original row before migration. The test restored the exact existing JSON numbers, including coordinates already rounded in the viewer. Keep source LAZ for scientific work.
- **Inference.** Delta coding stores consecutive differences within each column and reverses them with a cumulative sum. Level 9 shrank the label cache to 0.576 MB but took 100 ms to write. The cache test covers original rows and six model fields in the seven saved cores. It excludes buffered halo points and vote counts. Before changing the full inference cache, test resume, versioning and equality on a complete buffered inference run. Compression timings do not measure GPU speed or prediction quality.
- **Temporary storage.** Shuffling groups the same byte position across all 14-byte XYZ, classification and first-return records. On 83,174,927 records in 72 panels, Zstd 1 took 1.77 s to encode and 1.11 s to decode. LZ4 after shuffling used 477 MB and took 1.52 and 1.19 s. Zstd 3 used 396 MB and took 3.13 and 1.30 s. Assuming one write and one read with no overlap, Zstd 1 saves 1,481 MB of transfers for 2.88 s of CPU work. The modeled crossover is about 514 MB/s. Keep append and random access paths raw on fast local scratch. Only compress finished panels if capacity or transfers justify it.
- **Tree files.** The ZIP test includes 3,924 isolated LAZ clouds, an assessment CSV and a README. Entire archives can exploit redundancy across small files. A Zstd-wrapped ZIP needs unpacking before normal member access. Separate single-method archives saved 32.9% for SegmentAnyTree, 27.0% for ForAINet and 12.6% for the FAIB-style watershed with Zstd 3. A point can belong to candidates from several methods. These counts cannot be added to obtain a count of distinct trees.

## Fidelity and limits

I compared three 500,000-record middle slices of point-format 6 data from 093G086444, 093B096444 and Gaffney 093N040223. Checks covered record bytes in order, scales, offsets and non-codec VLRs. The spatial test used a 250 m square beginning at E 511700, N 5972150 in EPSG 3157 and included the 113,727-return inventory core 7-25. The three 50 m windows were read three times each. Each COPC query was checked against the source selection by original row.

The viewer benchmark used all 607,489 returns in seven saved cores and compared every one of the eleven fields and the source, run and core identifiers in Chromium. The ID cache test included zero and negative labels. All 3,924 register rows and 52 fields were compared as text, preserving exact decimal strings and blanks. The CSV timing baseline is a 2.131 MB Arrow rewrite with quoting. The original CSV size is the appropriate comparison for replacing the actual file.

Raster grades use both full buffered PGMaps sheets. The separate Gaffney reference is a provincial product. Re-encoding its 60-band stack with tiled DEFLATE and predictor off reduced the strip baseline by 26.2%, while the same option increased the PGMaps pair by 3.3%. The baseline is a new strip TIFF for the same samples. The provincial COG, its overviews and remote range performance were outside this comparison. Candidate DEFLATE layouts passed the existing PGMaps alignment check on the two terrain and two metrics products. That check requires float32 DEFLATE for those comparisons. A successful check does not certify FAIB compliance.

All ranked raster variants preserved valid cells, missing data masks, CRS, transform, data types, descriptions and tested tags. LERC with Zstd at zero error was lossless. Allowing approximately 1 cm changed canopy classification as follows. Each column counts threshold decisions independently.

| Sheet              | Changed at ≥2 m | Changed at ≥4 m | Changed at ≥5 m |
| ------------------ | --------------: | --------------: | --------------: |
| 093G086444         |             269 |             285 |              84 |
| 093B096444         |             967 |             790 |             305 |
| Gaffney 093N040223 |           1,474 |             728 |             277 |
| Total              |           2,710 |           1,803 |             666 |

The maximum observed absolute error was 0.01001 m. Exclude lossy rasters from thresholding, tree assignment, training and official comparisons. A labelled display copy can be evaluated separately.

## Grading

The [scoring script](../../scripts/lidar/score_compression.py) excludes failed and lossy cases. The size factor is the smallest byte count divided by the method's bytes. Each time factor is the square root of the fastest time divided by the method's time, limiting the influence of extreme timing ratios. Multiply each factor by its weight below, sum and divide by ten. The grade is relative to this candidate set. Small differences may be timing noise.

| Use                   | Size | Full read | Write | Window | Workflow fit |
| --------------------- | ---: | --------: | ----: | -----: | -----------: |
| Source                |   55 |        15 |    10 |      0 |           20 |
| Spatial access        |   20 |        10 |     0 |     60 |           10 |
| Viewer                |   45 |        35 |     0 |      0 |           20 |
| ID cache              |   40 |        20 |    25 |      0 |           15 |
| Scratch               |   30 |        25 |    30 |      0 |           15 |
| Register and tree ZIP |   45 |        25 |    10 |      0 |           20 |
| Rasters               |   40 |        15 |    10 |     15 |           20 |

Workflow fit is my judgment. Direct support scores 1, a standard adapter 0.75, custom handling 0.5, an inconvenient wrapper or extra deployment dependency 0.25 and a conflict with the current float validator 0. Times are the sum of per-input medians over three trials, five for the browser. Spatial window time is the median of nine lookups. Raster windows cover 100 m in one band per sheet. Only scratch grades add one modeled transfer per direction at 250 MB/s to measured codec times. The scratch ranking uses three panels selected at file-size quartiles. The 72-panel validation covers the shortlist independently.

Tests ran with a four-vCPU quota on an AMD EPYC 9V74, Python 3.12.14, GDAL 3.12.2, PDAL 2.10.2 and Chromium 154. Reads and writes use in-memory buffers except for local spatial file access and localhost browser fetches. These are planning measurements. Disk throughput, production networks, other browsers and GPU kernels were outside the timing tests.

## Reproduction

Use a separate Python environment with the optional [benchmark packages](../../scripts/lidar/requirements-compression.txt), the project's Node dependencies, Chromium and PDAL with writers.copc. Set the three LAS paths, Gaffney product ZIP, regional outputs, original tree register and archive to the local copies. The scripts use independent outputs. The regional sheet folders each contain bem_chm.tif, csm.tif and faib-watershed.tif. The stage folder contains the finished 14-byte record panels for 093G086444.

```sh
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 RAYON_NUM_THREADS=4
out="$PWD/scratch/compression"
tools=scripts/lidar
python -m pip install -r "$tools/requirements-compression.txt"
python "$tools/benchmark_compression.py" --sources "$STUDY" "$GAFFNEY" "$SOUTH" --wrap "$STUDY" --output "$out"
python "$tools/benchmark_compression_spatial.py" --source "$STUDY" --work "$out/crop" --output "$out"
python "$tools/benchmark_compression_rasters.py" --sheet "$BUFFERED/093G086444" \
  --sheet "$BUFFERED/093B096444" --faib "$GAFFNEY_ZIP" --output "$out"
python "$tools/benchmark_compression_cache.py" --stage "$STAGE" --full-stage "$STAGE" \
  --points src/pages/dev-lidar/inventory/points --register "$REGISTER" --output "$out"
python "$tools/benchmark_compression_clouds.py" --source "$TREE_ZIP" --output "$out"
CHROMIUM_PATH=/usr/bin/chromium node "$tools/benchmark_compression_viewer.mjs" "$out"
python "$tools/score_compression.py" "$out"
python -m unittest discover -s "$tools" -p test_compression.py
```

Here STUDY is 093G086444, SOUTH is 093B096444 and GAFFNEY is 093N040223. Inspect the per-input JSON before comparing scores on a different machine. The scripts do not update production data, generated snapshots or deployment settings.
