# From dataset record to LiDAR viewer

[Revelstoke 3792](https://3dtrees.earth/datasets/3792) opens into a height-coloured 3D scene beside the survey record. In PGMaps, attach the [optional survey file](../../src/pages/dev-lidar/explorer/DATA.md) and open `/dev/lidar/explorer/#plot=3792`. The private review build with these products starts on 3792. The standard build starts on a BC inventory core.

## What a visitor encounters on 3Dtrees

| Evidence                          | Visitor path                                                                                                                                                                                                                                        |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Public desktop page, signed out   | A resizable panel shows the ID, title, author, activity, **Save to list**, survey facts, licence, **Show more** and DOI. **Browse all datasets** leads back to the [map](https://3dtrees.earth/map).                                                |
| Public page at 390 px, signed out | **Viewer** opens first with colour, share and fullscreen actions. **Details** shows the record, download and methods. A consent notice covered the lower scene. A Controls button appeared in the accessibility tree. Its contents were unverified. |
| Map application code              | Selecting a marker, footprint or row can open a preview with summary, location and optional 3D colouring by height or tree. **View Dataset** and the viewer shortcut lead to the record. Back, loading, retry and unavailable states exist.         |

The [map capture](lidar-3dtrees-reference.md) contains one map document (65) and preview code (69, 80, 124, 240). Its recorded cloud is **Nazko 3794** (145, 426, 457). These zero-based archive entries cannot establish a visitor’s actions on 3792. The Revelstoke observations below came from separate public page checks.

The record offers author search, ORCID, country and platform filters, a footprint map with fit and credits, the [collection](https://3dtrees.earth/collections/210) and [post-thinning record 3793](https://3dtrees.earth/datasets/3793). **Data** lists one LAZ file, about 0.624 ha, EPSG 26911, height normalization and compression.

| Control                       | Observed on 3792                                                                                                                                                                                                                  |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Height, RGB, Point attributes | Height spans −0.117 to 30.15 m with scale and ramp controls. The menu lists classification, GPS time, intensity and returns. Source ID and user data are static and flagged as possibly empty.                                    |
| Segments, Species             | ForestMamba and SegmentAnyTree offer instances and classes. ForestMamba adds a score. DetailView supplies species IDs and probabilities for both segmentations.                                                                   |
| Raster, Layers                | Terrain, surface, canopy height, occupied voxels and structural metrics each have an **About** action. Layers includes visibility, optional terrain and imagery closest to acquisition. An imagery date match remains unverified. |
| Tools, Settings               | Transect (T), distance (D), square or circular points, point budget and size, six axis views (1–6), north, hull, terrain, seasonal background and fullscreen. Trajectory was disabled.                                            |
| Share current view            | A preview describes camera, mode, selected point and dataset. The dialog offers copy, sharing services and embed. Link restoration was untested.                                                                                  |

**Download** states that an account is required. Registration and sign-in were untested. The [processing guide](https://3dtrees.earth/docs/methods/processing) also appears in the footer. The segment and species menus link to [workflow 11’s credits](https://3dtrees.earth/docs/methods/workflows/default/11#stage-sat). Those links identify documentation. Run versions and local prediction accuracy remain unverified.

## Products verified after opening the viewer

- **Points.** Each Revelstoke overview uses one complete [Potree root node](lidar-potree-converter.md). The 27 numeric columns retain source indices and separate model instances from reusable display colours. The height legend reflects loaded points, so its limits can differ from the public display.
- **Surface layers.** Both flights supplied terrain, surface and canopy-height grids at native resolution. Each flight also supplied two model tables covering 16 squares of 20 m. On 3792 the structural layer displayed the 90th percentile height with a 19.2–21.0 m colour interval.
- **Occupied voxels.** The public 3792 layer displayed points per half-metre cube. The 3793 layer displayed a logarithmic scale. Both supplied numeric counts. Recorded colour intervals describe display choices. The [product checks](lidar-3dtrees-reference.md#native-grids-and-occupied-voxels) verify the underlying cells, coordinate frames and totals independently.

## Keep the acquisitions distinct

| Record                | 3Dtrees acquisition in UTC | Source returns | Overview returns | Badge on 3792 | DataCite collection date |
| --------------------- | -------------------------- | -------------: | ---------------: | ------------- | ------------------------ |
| 3792, before thinning | 6 Apr 2024                 |     24,348,492 |          162,146 | 5 Apr 2024    | 6 Apr 2024               |
| 3793, after thinning  | 10 May 2025                |     36,579,544 |           84,865 | 9 May 2025    | 8 May 2025               |

The records and map catalogue (85) agree. The later record attributes 10 May to point timestamps in UTC. Keep date-only fields stable and retain the [DataCite discrepancy](https://api.datacite.org/dois/10.5281/zenodo.16413783). Source heights were already normalized and include small negatives. No absolute vertical datum or validated cross-date alignment was supplied. A difference in counts alone cannot establish tree removal.

Liam Irwin’s [Zenodo citation](https://doi.org/10.5281/zenodo.16413783) covers both surveys under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The direct Zenodo request returned HTTP 403. No original LAZ or account download was obtained. For reuse, credit the creator and source, link the licence and explain sampling, local coordinates and 8-bit RGB. Check rights for the separate predictions and processed products before hosting.

## Direct paths into PGMaps

PGMaps opens fresh Revelstoke and Nazko overviews with its [Canopy preset](../../src/pages/dev-lidar/explorer/viewState.ts). The camera sits 17° above horizontal with a nominal 60° vertical field of view. Viridis colours show height and eye-dome lighting adds depth. Older view codes, BC cores and local files default to orthographic projection. Use **Style → Display settings** to switch projection in Points.

On a phone, **Viewer** opens first. Tap **Details** for the record. On desktop, drag the divider to change the panel width. The survey examples below require the corresponding local data.

| Desired entry                                         | Fragment after `/dev/lidar/explorer/`                                                  |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Browse plots and preview a survey                     | `#plot=3792&panel=catalog`                                                             |
| Search the measurements available on 3792             | `#plot=3792&find=1`                                                                    |
| Inspect a pre-thinning return in perspective          | `#plot=3792&preset=canopy&return=10695058`                                             |
| Inspect the canopy grid from above                    | `#plot=3792&sheet=chm&noPoints=1&az=0&el=90&noGrid=1`                                  |
| Explore full-survey voxel counts                      | `#plot=3792&panel=counts`                                                              |
| Review ForestMamba segments with low scores dimmed    | `#plot=3792&color=instance&model=fm&dimLowScores=1`                                    |
| Compare the two point clouds                          | `#plot=3792&panel=dates&product=surveys`                                               |
| Compare tile measurements, rasters or height profiles | Use `product=tiles`, `product=rasters` or `product=profiles` in the preceding fragment |
| Open the post-thinning survey                         | `#plot=3793&color=rgb`                                                                 |
| Review the Nazko point at a tile junction             | `#plot=nazko&return=14544115&color=instance&model=fm`                                  |
| Start with your own file                              | `#file=1` opens LAS/LAZ and `#file=potree` opens Potree 2                              |

[Share view](../../src/pages/dev-lidar/explorer/overview/share/SharePanel.tsx) saves a portable code for the main scene, profile, native raster stack, source voxel settings or selected date product. Recipients need the same source. The code omits local files, paths, imported rasters and date comparison selections. Public inventory cores also support links and embeds.

## From the opening view

1. **Browse plots** opens the [local catalogue](../../src/pages/dev-lidar/explorer/catalog/README.md). Select **Preview 3D** to orbit and pick from up to 40,000 sampled returns. Choose **Height** or **Trees** when model assignments exist. **Open Points** loads the plot overview.
2. [Details](../../src/pages/dev-lidar/explorer/overview/DatasetOverview.tsx) links the citation, [processing steps](../../src/pages/dev-lidar/explorer/methods/README.md), [field distributions](../../src/pages/dev-lidar/explorer/overview/fields/README.md) and [Data & export](../../src/pages/dev-lidar/explorer/overview/download/DownloadPanel.tsx). Processing follows one return through saved predictions.
3. **Raster** opens measured terrain, surface and canopy grids, **Source voxels** and **Tile metrics**. [About survey products](../../src/pages/dev-lidar/explorer/overview/toolbar/ProductGuide.tsx) explains each available measurement. Pick a sheet cell for its value, dimensions and centre. Gaps stay empty. **Show points** restores the overlay. **Raster layers** stacks multiple grids.
4. [Compare dates](../../src/pages/dev-lidar/explorer/overview/related/README.md) links the two flights by camera, structural square, voxel height band or grid cell. Matching grid coordinates cannot verify physical alignment or tree identity.
5. [Scanner & occlusion](../../src/pages/dev-lidar/explorer/acquisition/README.md) opens a separate synthetic example. **Visible paths → All paths** shows both passes. Local files can supply multiple trajectories with a shared time scale. Neither Revelstoke flight supplied the path or pulse data needed to make this a measured comparison.
