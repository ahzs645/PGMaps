# BCTS LiDAR exception review, 18–19 December 2026

**All seven remaining areas finished on 19 December 2026.** At 12:25 UTC
the primary queue recorded zero pending areas and 416 IDs with usable
canopy (368 new and 48 previous). Including the separate recoveries for
Academus (617) and Muldoe (568) brings the total to **418 of 433 IDs
with listed point clouds**. Muldoe excludes one damaged chunk. Fourteen
IDs had no valid cells inside their boundaries. Landslide (47) was
deferred because FAIB already covers it.

The [main queue](lidar-pavics-chm-2026-12-15.md#check-progress-or-resume)
reports the original attempts. The separate PAVICS recovery workspace is
`writable-workspace/bcts-chm-recovery-2026-12-17/`. Its
`review-20261218/review.csv`
records 44 area IDs at review time. Match by ID. Names can repeat.
Keep the original issues visible and count a verified recovery once.

## Final seven areas

At 02:21 UTC the count including recoveries was 411. The following
areas were still active or queued. Times are from each area's
`run.json` on 19 December. Tile counts include work before 02:21.

| ID | Area | Tiles | Completed (UTC) |
| ---: | --- | ---: | --- |
| 55 | Batnuni | 444 | 03:09:51 |
| 504 | Kiwigana | 459 | 04:12:07 |
| 498 | Groundbirch | 467 | 05:31:57 |
| 13 | Valley | 513 | 06:31:02 |
| 567 | TFL 41 OFFSHORE | 529 | 07:01:46 |
| 506 | Liard | 734 | 08:48:08 |
| 513 | Redwillow | 1,161 | 12:23:29 |

The 19:30 UTC check found all seven `chm.tif` mosaics at their recorded
byte sizes. Each run reported valid canopy cells inside the area. Counts
of tile receipts and retained `*_bem_chm.tif` files matched the plan for
each area, totalling 4,307 tiles. One tile per area was opened to confirm
both BEM and CHM bands. The primary queue still displays `REVIEW FAILURES`
for the original Academus and Muldoe attempts. Use the recovery records
below when reporting coverage.

## Stuart–Nechako

**All 28 IDs with listed point clouds have verified canopy mosaics.**
The 29th ID, Sawtooth (629), had no listed point cloud. The 28 products
cover 610,778.08 of 656,497.1 ha (93.04%) summed by ID. These figures
describe valid 1 m canopy cells. Individual areas have gaps, including
Hwy 27 East (12.16% covered) and Airline (57.81%).

- For 27 primary products, the audit checked the file size and SHA-256 against
  each completed run, the planned tile count, positive inside coverage,
  EPSG:3153, 1 m cells and NaN NoData.
- Academus (617) failed with conflicting UTM metadata on a 2021 sheet.
  The separate run checked the specific source and grid, decoded in zone 10
  and added 5,742.08 ha from 2020 while preserving all valid primary heights.
  The result covers 92,117.17 ha (98.80%). Use `OA-0617/chm.tif` in the
  recovery workspace. Its hash and those of `source_year.tif` and `origin.tif`
  matched `OA-0617/verified.json`. The original failure in `summary.json`
  does not invalidate this separate result.

The per-ID checks are in `review-20261218/verify_tsn.py` and `tsn.json`.
They cover canopy mosaics. They do not establish a separate, complete
bare-earth mosaic for every area.

## Fourteen empty areas

No additional point cloud was found for any of these IDs. On 18 December,
the [provincial point-cloud index](https://services6.arcgis.com/ubm4tcTYICKBpist/arcgis/rest/services/LiDAR_BC_S3_Public/FeatureServer/4)
was queried across all years by footprint within 125 m of each original
boundary and independently by map sheet. The 37 files already in the plans
were the only matches. After verifying the two-band tile signatures and
hashes, a second raster check found zero valid BEM and zero valid CHM
cells inside every unbuffered polygon.

| ID | Area | Listed years | Sheets |
| --- | --- | --- | ---: |
| 6 | Broman_Lake | 2019 | 1 |
| 132 | Collison River | 2017 | 3 |
| 144 | Blackwater/Gates | 2016, 2017 | 2 |
| 151 | Lost Valley | 2017 | 2 |
| 181 | Tommy | 2017 | 5 |
| 204 | Avola | 2020 | 2 |
| 344 | Chum | 2021 | 2 |
| 356 | Chase Harper | 2021 | 1 |
| 380 | Whitehead | 2019 | 2 |
| 607 | NATLAN | 2020 | 1 |
| 647 | Gilford Island | 2020 | 3 |
| 683 | Minstrel Island | 2020 | 3 |
| 684 | East Cracroft | 2020 | 5 |
| 687 | West Cracroft | 2020 | 5 |

Ten areas lay entirely outside the point extents reported by their LAZ
headers. The bounding rectangles for Collison River, Tommy, East Cracroft
and West Cracroft touched the areas, but the actual rasters had no inside
values. A flight record alone cannot supply returns. The inventory shows
2019 flights at Tommy, NATLAN and West Cracroft with no matching listed
2019 file. Blackwater/Gates already used both listed years on different sheets.

As an independent check, none of the 123 regional projects returned by the
[CanElevation project index](https://maps-cartes.services.geo.ca/server_serveur/rest/services/NRCan/lidar_point_cloud_canelevation_en/MapServer/0)
intersected the 14 polygons, Muldoe (568) or Sawtooth. This check covered
public listings. Unpublished acquisitions could change the result.
Keep these 14 as `no_data` and reconsider them when new or corrected files
appear. See `check_index.py`, `headers.py`, `verify_empty.py` and
`empty.json` under `review-20261218/` on PAVICS.

## Muldoe (568)

**The 55-sheet recovery passed at 01:28:56 UTC on 19 December.**
Use the canopy mosaic `OA-0568/recovered-2018/OP19BMC016/chm.tif` in the
private recovery workspace with the verification record `recovered.json` in the same folder.
Keep the qualification that one damaged chunk is missing. ID 558 is a
separate Muldoe with a completed primary product.

| Product | Valid canopy (ha) | Share of area |
| --- | ---: | ---: |
| 54 sheets, damaged grid and 25 m margin excluded | 7,121.7489 | 96.46307% |
| 55 sheets, one damaged chunk excluded | 7,202.2730 | 97.55376% |

The corrected mosaic gained 805,241 valid 1 m cells (80.5241 ha), all
inside the previous exclusion. That difference includes the restored
margin. No previously valid inside cell was lost. Heights and validity
were unchanged outside the nine affected grids and the exclusion.
A separate read verified both mosaic SHA-256 digests and all 55 two-band
tile hashes against their receipts.

### Source failure and repair

Only the 2018 survey OP19BMC016 was listed for 568. Of 55 LAZ headers,
one failed the footprint check. Sheet `093m061_2_2_2` had a reported
maximum elevation of 716,609.73 m. The last compressed chunk had 72
malformed return sequences. A projection override cannot fix that damage.

The [recovery helper](../../scripts/lidar/speed/pavics/recovery/muldoe.py)
accepts only the reviewed source hash and leaves the original intact.
It drops the **entire final chunk of 18,742 records**. It copies the first
91 compressed chunks unchanged, then rebuilds the bounds, return counts
and chunk table. LASzip and lazrs each decoded the same 4,550,000 retained
records byte for byte before and after reconstruction. All retained points
fell inside the planned grid and the original area. This cannot recover
missing returns or prove the supplier's source was otherwise error-free.

The PAVICS Rust pilot on the reconstructed file retained 4,549,292 returns
after filtering. Two independent runs produced the same two-band TIFF
with 51.3888 ha of valid canopy (0–48.11 m) and bare earth at 732.84–923.82 m.
This is a single tile without neighbour inputs. Its area cannot be added
directly to mosaic coverage.

The first pilot checked for finite BEM at every CHM cell. This failed
for 1,360 cells. The [engine](../../scripts/lidar/speed/rs_tile/src/main.rs)
samples terrain at each cell centre for BEM and at each return for canopy.
Seven of ten unchanged comparison tiles also had differences at the edge.
All affected cells across the pilot and controls had a finite BEM in the
surrounding 3 × 3 window. The replay checked that condition and compared
the TIFF hashes. No terrain values were filled in.

### Reproduce the source check

Run from the repo root with Python 3.11 or newer, using fresh paths in a
private scratch folder. The input is the
[public 2018 LAZ](https://nrs.objectstore.gov.bc.ca/gdwuts/093/093m/2018/pointcloud/bc_093m061_2_2_2_xyes_12_utm09_2018.laz).
The helper rejects a changed input so a replacement can be reviewed first.

```sh
uv run --no-project --with laspy==2.7.0 --with lazrs==0.9.0 --with laszip --with pyproj --with numpy \
  python scripts/lidar/speed/pavics/recovery/muldoe.py \
  "$SCRATCH/source.laz" "$SCRATCH/retained.laz" --manifest "$SCRATCH/retained.json"
```

### Check the area recovery

The jobs use idle scheduling on the production pool's ten logical CPUs.
They write under `OA-0568/` in the recovery workspace and leave production
plans and receipts unchanged. Inspect the following in order.

1. `review-20261218/partial.log` tracks the 54-sheet fallback, which
   excludes the rejected grid plus 25 m. Ten existing products passed
   signature and hash checks for reuse. The fallback needs
   `partial-2018/OP19BMC016/partial.json` with `verified_partial`
   and a matching `chm-partial.tif` SHA-256.
2. `review-20261218/recover_muldoe.log` tracks the next pass. It waits for
   the fallback, reuses 46 unaffected products, rebuilds the repaired tile
   and eight neighbours and checks the mosaic against the fallback.
   Acceptance requires at least 50 ha gained inside the exclusion, no lost
   inside cells and no changed validity outside the affected grids or
   exclusion. Elsewhere, heights may differ by at most 0.0101 m to allow
   for two independent 0.005 m LERC error bounds.
3. Use `recovered-2018/OP19BMC016/chm.tif` only with a matching SHA-256 and
   `recovered.json` showing `verified_recovery_with_excluded_chunk`.
   A lone TIFF or `needs-review.json` leaves the case open. Report the
   discarded chunk even if the area passes. Prefer a corrected original
   if one becomes available and passes the normal checks.

The private review README describes resuming each step. A primary queue
retry alone will still encounter the original source error.
