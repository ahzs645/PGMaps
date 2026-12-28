# Comparing BC field stems, LiDAR crowns and imagery

## What can be linked

The northern BC campaign has three public CC BY 4.0 products from the same expedition. Join them at the **site** level. Keep the two ID systems separate.

| Source | What is measured | Reference limits |
| --- | --- | --- |
| [Haupt et al., PANGAEA 982332](https://doi.org/10.1594/PANGAEA.982332) | Sample label, handheld Garmin GPS position, field species, height and available diameters | A sample of trees and shrubs within and around 15 m radius plots. The paper and table provide no per-tree RTK accuracy here. |
| [Kruse et al., BorFIT 980505](https://doi.org/10.1594/PANGAEA.980505) and [product guide](https://download.pangaea.de/reference/133868/attachments/Product%20Guide.pdf) | Annotated point clouds with a Tree code for each manual segment. Use the plot filename plus Tree as the key. | Species and Probability are model-assisted fields. Both are excluded from ground truth. The field sample label is absent from the crown table. |
| [Kruse et al., PANGAEA 995738](https://doi.org/10.1594/PANGAEA.995738) | August 2022 MicaSense Altum products. Blue, green, red, red edge, NIR, longwave infrared and validity mask. | Projected in UTM 8N. Each LAZ has its own CRS. The native grid is approximately 3 cm. Orthomosaic position and GPS errors can exceed a pixel. |

Sites EN22063, EN22065, EN22069 and EN22071 contain 104 field records, including shrubs. The expedition is separate from the 130 provincial plots in the expanded inventory. It is also separate from the 110 matched crowns at Malcolm Knapp.

## Reproduce the public comparison

Set HY to the absolute path of scripts/lidar/hybrid. Use a private working folder outside the checkout with Python 3.12. The downloader supports resumable completed site crops. Use a fresh folder after a source update. A 503 from the archive can mean it is restoring a file from tape. Rerun the same command later to complete missing sites. The script requests only the intersecting compressed TIFF blocks using a temporary sparse file. For a subset use the optional argument `--sites EN22063 EN22065 EN22069`. This only controls the imagery. All four sites are used for field and LiDAR records.

    python -m pip install -r "$HY/requirements.txt"
    python "$HY/fetch_borfit.py" public
    python "$HY/borfit.py" public results
    python "$HY/compare_bc.py" results --gps results/gps_pixels.csv
    python "$HY/normalize_bc.py" public results
    python "$HY/review_bc.py" public results BC-identity.html
    (cd "$HY" && python -m unittest test_bc test_field)

The supplied research package can provide the public folder directly. Open BC-identity.html locally. The viewer shows the field centres, which can differ from the other LiDAR reference plots. It runs offline and embeds the public field positions. Keep private surveys out of the public viewer.

### Geometry and identity

- Convert LAZ points to height above ground using the ground flag, 0.5 m minimum cells, nearest fill, smoothing and bilinear sampling. Keep manual Tree IDs 3 and up with at least 30 returns above or at 2 m and a maximum height of at least 5 m. The complete 13-plot benchmark contains 504 eligible manual crowns. This step assumes a delineation is available.
- On plot 00, attempt associations to surveyed samples at least 5 m tall. EN22069 has only plot 10, which lies elsewhere. The field sample can extend beyond the square. Keep all qualifying field records in the site comparison. Report misses separately from confirmed detector errors.
- Compare the highest return with the median XY of retained crown points. Use the standard PGMaps one-to-one assignment and its height limit, the larger of 3 m or 25% of field height. Test 1, 2, 3 and 5 m. No field species or crown species enters the matching. Rotate the field layout 15° through 345° around its mean as a diagnostic for incidental matches.
- Inspect association.csv and tentative.csv. A distinct pair has a cost margin over alternatives. It remains unconfirmed. Do not use these inferred pairs to calibrate a survey correction or to report tree-identification accuracy. A complete independently adjudicated crosswalk belongs in the [field intake](validation.md).

### Imagery

- Use the highest return per 15 cm cell to sample visible canopy. Inspect coverage.csv and crown_pixels.csv. A usable crown requires five samples and at least 80% valid coverage. This measures pixel availability. A crown can still be partly hidden. A grid transformation alone cannot establish fine registration.
- Score field species independently at GPS locations. Require positive field DBH and at least 80% valid data at all radii. Use 0.5, 1 and 2 m circles. Compare RGB quartiles, those quartiles plus red edge, NIR, NDVI and NDRE, then add thermal quartiles. The thermal channel is used as a signal, without inferring absolute temperatures.
- Train 240 extremely randomized trees, minimum leaf size two, on other sites only. Compare to the training-mode prior. Every held-out class remains in the denominator even when it never appears in training. Report the number seen during training, exact accuracy and macro F1 in drone_scores.csv. Genus has a separate score.
- At 1 m radius, move only the held-out sample centre 2 m in each cardinal direction. position_stress.csv records this sensitivity. The shifts are hypothetical and do not correct the source imagery. Four sites are too few for a confident estimate of regional transfer.

### Choosing settings for a new site

For an estimate of transfer, use nested_scores.csv first. The normalization script runs nested validation with at least three sites. Each outer fold holds back one entire site. Among the remaining sites, take turns holding one out and count correct inner predictions at every radius. Select the highest count separately for visible light (raw, ranked or ratios) and multispectral (raw or ranked with and without thermal, or optical ratios). Break ties by smaller radius then alphabetically by model name. Use the selected settings on the unseen outer site. Each prediction uses all the other sites for training. Image ranks use only unlabelled pixel values within each field crop.

On the four sites, this gave 15/74 for RGB and 18/74 for multispectral, a gain of 4.05 percentage points. Always choosing the most frequent training species gave 17/74. The multispectral change by site was 0, +4, +1 and −2 correct predictions respectively. With only four sites, there is little evidence of consistent improvement. The candidate methods were developed while exploring these data. A completely new survey is still needed.

Inspect nested_predictions.csv for selected radii, settings, inner scores and per-tree predictions. Selecting a field marker in the viewer shows the two held-out predictions when available. These are sampled at the handheld GPS point and do not rely on a proposed crown ID. The fixed-setting predictions appear in normalized_predictions.csv.

### Relative brightness and temperature

The optional normalization run holds the field records, split and classifier fixed. It checks the unmodified RGB and multispectral (MS) baselines before writing normalization.csv. Rank features express quartiles as percentiles of valid pixels in the same field image. Ties use the midpoint of the value's population. This uses the target site's unlabelled image. Ratio features divide each optical band median by the sum of the medians, and measure each band's relative contrast as (Q75 − Q25) / (Q75 + Q25), with a denominator floor of one digital count. The MS ratio variant also includes NDVI and NDRE.

In the four-site run, 413 of 504 eligible manual crowns passed the visibility check. The GPS comparison was separate, with 74 field records and eight species. Only 59 records had their species represented in training when their site was withheld. At 2 m, the MS ratios scored 29/74, compared with 11/74 for RGB and 10/74 for the unnormalized MS variant. The strongest RGB radius gave 19/74. Fourteen of the 18 additional correct predictions over 2 m RGB came from EN22063. Macro F1 for MS ratios was 0.167. This is a selected result after testing several settings. Recheck in independent stands before applying it operationally.

## Expanded plot comparison

Use the de-identified BC replay archive and the separate satellite sample table. REPLAY must contain out/candidate_folds.csv, out/vri_context.csv, out/plot_folds.csv and map/list.csv. Run the report generator after both experiments to add satellite scores.

    python "$HY/compare_bc.py" results --replay "$REPLAY" --satellite summer/imagery.csv
    python "$HY/review_bc.py" public results BC-identity.html

To sample new locations supply a CSV with unique numeric plot keys, lon and lat in WGS84, and flightYear. Only query authorized sites. The [Earth Search STAC catalogue](https://earth-search.aws.element84.com/v1/collections/sentinel-2-l2a) receives a tenth-degree query box. Requests to the [Sentinel COG archive](https://registry.opendata.aws/sentinel-2-l2a-cogs/) retrieve specific blocks. Store the input and output privately. Use of the public imagery requires no API key.

    python "$HY/satellite.py" plots.csv summer --workers 3

The search checks up to 14 covering scenes among the first 100 summer results per box, ordered by scene cloud fraction. The window is June 20 to August 31 of the LiDAR year. Require a vegetated centre and only vegetation or bare soil in the surrounding 3 × 3 classification window. Take the median over 3 × 3 native pixels per band, spanning 30 m for visible and broad NIR, 60 m for the red-edge and SWIR bands. Reject zero values. Respect the source offset flag. A failed retrieval, a missing year and an invalid pixel can all lead to an absent row. Retry unavailable plots using the same input and directory. The sample CSV preserves scene ID and date.

- **Individual records.** Compare the same tentative candidate links on structure and ecological zone, RGB, RGB plus NIR, full multispectral, VRI shares and VRI with multispectral. The satellite descriptors are shared across the plot. A score measures agreement with assigned field labels. There is no evidence for unique tree identity in a 10 m or 20 m satellite pixel.
- **Species mix.** Use every eligible field tree from each represented nonempty plot. A multi-output forest predicts species proportions. Error is half the sum of absolute differences between predicted and observed proportions, averaged equally across plots. Zero means identical mixtures. This requires no stem matching.
- **Validation.** Keep the original geographic folds for candidate predictions. Group composition by geographic component. Repeat both in scene_holdout using six folds over connected components of shared geographic group or identical scene ID. Prefer the scene holdout for transfer. The two designs also change training composition. Paired intervals use 10,000 group bootstrap draws on fixed held-out predictions. They omit model-selection uncertainty and are suppressed for fewer than ten groups.

The code leaves all published PGMaps estimates unchanged. Credit the cited researchers under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), the Province of British Columbia and modified Copernicus Sentinel data when sharing derived results. The expedition data are cropped, normalized, matched and displayed with local contrast stretches.
