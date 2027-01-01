# Processing steps

In the LiDAR explorer choose **More views → Processing steps**. Both scenes use the current plot or detail tile before explorer filters. Drag either scene to orbit, choose **Top** or **Side**, or use **Inspect peak** to follow the highest loaded return through the steps. **Inspect points** and **Cut a section** carry the selected return into the main explorer. Rotation starts only on request and respects reduced motion. Changing surveys clears the comparison and pick.

| Step      | What to look for                                                                                                                                                                                                                                                                                          |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Height    | The BC inventory retains CGVD2013 elevation and terrain-normalized height. The left scene subtracts a constant for drawing precision and labels the original elevations. [Nazko](../DATA.md) and Revelstoke already supply normalized heights. These scenes compare RGB and height on identical geometry. |
| Classes   | Select models on either side. Each legend reflects the chosen model's class definitions.                                                                                                                                                                                                                  |
| Segments  | Pick a return to highlight its group in gold in both scenes. Shared returns are the intersection of the two groups in this sample. **Show all groups** restores the colour overview. **ForestMamba score** compares assignments with saved scores when available.                                         |
| Species   | Choose the segmentation behind each predicted ID and probability. Field observations would be needed to verify local species and accuracy.                                                                                                                                                                |
| Structure | Each 1 m square shows the maximum return height. Voxels count returns per 1 m cube above ground. Colour uses a log scale for counts. Negative heights contribute only to the surface. Empty cells have no eligible returns. Pick a cell to select its highest return, breaking ties by source order.      |

## Revelstoke evidence and limits

With the [optional paired previews](../surveyFile.ts) attached, open `#plot=3792&panel=methods` or `#plot=3793&panel=methods` on the explorer route. **Source and limits** identifies the flight, licence and processing credits. Each comparison uses only that flight’s coarsest point level.

| [Liam Irwin, Zenodo](https://doi.org/10.5281/zenodo.16413783) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | Acquisition in UTC | Preview returns | Source returns |
| ------------------------------------------------------------------------------------------------------------------------- | ------------------ | --------------: | -------------: |
| [3792 · before thinning](https://3dtrees.earth/datasets/3792)                                                             | 6 April 2024       |         162,146 |     24,348,492 |
| [3793 · after thinning](https://3dtrees.earth/datasets/3793)                                                              | 10 May 2025        |          84,865 |     36,579,544 |

3Dtrees uses the point timestamps for 10 May. [DataCite](https://api.datacite.org/dois/10.5281/zenodo.16413783) gives 8 May 2025. Sampling density and canopy occlusion affect comparisons. Cross-date alignment remains unverified. IDs are local to each survey and model. A change in group counts alone cannot establish tree loss.

Both records label their saved classes and groups as [ForestMamba](https://3dtrees.earth/docs/methods/workflows/default/11#stage-forestmamba) and [SegmentAnyTree](https://3dtrees.earth/docs/methods/workflows/default/11#stage-sat). They identify DetailView species outputs for [ForestMamba](https://3dtrees.earth/docs/methods/workflows/default/11#stage-species_forestmamba) and [SegmentAnyTree](https://3dtrees.earth/docs/methods/workflows/default/11#stage-species_sat). These links come from the 3792 viewer. The documentation describes workflow 11. The point files do not verify the run or model versions.

PGMaps reads these predictions and computes grids from the loaded returns. In the Revelstoke previews, instance 0 is unassigned, species ID 255 is missing and negative ForestMamba scores are unavailable. The 3793 preview includes 14 scores over 1, reaching 1.0011003. Preserve the recorded score range independently of species probability. The optional **Tiles** view uses separately published metrics. See the [source audit](../../../../../docs/research/lidar-dataset-entry.md) for acquisition details.

Run `npm exec -- vitest run src/pages/dev-lidar/explorer/methods` from PGMaps. Synthetic fixtures check attribution, linked picks and cameras, model selection, missing values, score ranges, grid assignments, detail bounds and navigation.
