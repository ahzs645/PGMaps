# Selective tree separation on LiDAR plots

Study date 13 December 2026. This is a plot-scale research command. It leaves the published inventory, viewer defaults and snapshot inputs unchanged.

## Decision

Use the three-of-four grid result as the first inventory. Review additional peaks with narrow vertical support and keep SAM 2.1 as a second opinion. Preserve the previous point IDs until review. On the 11 new plots the column rule gained three labelled trees and lost one. F1 increased by 0.32 percentage points. A paired bootstrap of 10,000 whole-plot resamples gave a middle 95% range from −0.94 to +1.71 points. Eight plots had unchanged F1. This is insufficient to establish a general improvement.

| Policy on 11 additional 3D plots | Matched / 307 | Unmatched predictions | F1 | Pairs resolved / 858 |
| --- | ---: | ---: | ---: | ---: |
| Three-of-four grids | 156 | 157 | 50.32% | 167 |
| Additional peaks require a column | 158 | 159 | 50.64% | 177 |
| CPU accepts all flagged regions | 158 | 198 | 47.66% | 177 |
| Selective SAM with column cues | 157 | 186 | 48.31% | 173 |
| Selective SAM with CPU fallback | 158 | 197 | 47.73% | 177 |

On the ten previously reviewed Norwegian follow-up plots the grid scored 44.39%, the column rule 44.25% and selective SAM with column cues 42.63%. On those plots, 43 of 57 flagged original IDs had a reference merge flag. The detector found 43 of 141 such merges. The additional plots had 17 of 37 flagged IDs with a reference merge and coverage of 17 of 97 merges. Do not clear the rest of the inventory on the strength of these flags.

## Running a buffered plot

Use Python 3.12 and the NumPy, SciPy, Pillow and scikit-image versions in scripts/lidar/requirements.txt. The optional SAM path uses onnxruntime 1.32.0 on CPU. Run from the repository root.

~~~sh
python scripts/lidar/selective_inventory.py plot.npz candidate-ids.npz
python scripts/lidar/selective_inventory.py plot.npz with-sam.npz --sam /path/to/onnx
python -m unittest discover -s scripts/lidar -p test_selective_inventory.py
~~~

The input has a scalar L in metres and a finite N by 3 xyz array of local east, north and height above ground. Both horizontal coordinates must be in [0,L). L is at most 256 m. Pre-normalize heights, filter noise and supply enough surrounding points for the crowns. Use a new output path. The --radius option restricts which fine regions can trigger review around the plot centre. A region touching the radius may extend beyond it. Scoring circles and boundary reconciliation are separate operations.

Use the unquantized vision_encoder.onnx and prompt_encoder_mask_decoder.onnx plus their matching .onnx_data files from [SAM 2.1 Hiera Tiny](https://huggingface.co/onnx-community/sam2.1-hiera-tiny-ONNX/tree/main/onnx). The modules load local files only.

The output NPZ preserves point order. Arrays contain plot-local IDs with −1 for unassigned points. The JSON strings review and metrics contain candidate decisions, peak coordinates, counts and timings.

| Array | Meaning |
| --- | --- |
| stable | CPU watershed seeded by repeatable peaks |
| cpu_geometry | Adds eligible overlapping or substantially lower peaks |
| cpu_columns | Also allows a vertical concentration to trigger a split |
| supported | Allows a new region only with vertical support |
| sam_geometry | Mask competition restricted to geometric candidates |
| sam_columns | Mask competition over all flagged candidates |
| fallback | Retains CPU proposals on rejection, subject to accepted mask priority |

The final three arrays require the optional model. The column-only and fallback policies are exploratory comparisons added after inspecting pilot examples. No reference tree labels are used in the decisions.

## Rules tested

1. Detect maxima at or above 5 m on four 0.5 m grids with 0 or 25 cm offsets. A peak needs a neighbour within 45 cm on at least three grids. Thin by height to 1.1 m spacing. Grow crowns on the smoothed surface above 2 m.
2. Test competing fine-grid regions with at least four cells, 30 assigned points and a peak at least 1.25 m from stable seeds. Protect original seeds. Flag a region when two existing IDs each claim at least 20% of its returns, its peak is at least 2.5 m lower than the owner's seed, or a vertical column is present.
3. Search within 75 cm of the competing peak for a 35 cm radius column. Require returns in at least 85% of five to ten 1 m bands beginning at 2 m and a density at least three times the surrounding ring out to 1 m. Branches and understorey can also create this signal.
4. Render a shaded 25 cm canopy height surface. Encode once per flagged plot. Prompt only the flagged regions. Retain positive masks with at least 30 points, their own peak and at least 50% point-set intersection over union with the candidate. Protect stable seeds and resolve competing accepted masks by logit. A mask passing these checks can still be wrong.

The 34 plots had 2,965 possible fine-region prompts. The detector sent 215 and 144 masks passed. All plots required an encoder call. The median grid step took 0.123 s, grid plus candidate checks 0.247 s, image encoding 6.228 s and the whole selective pass 7.610 s on a shared CPU. Timings are nested, exclude file I/O and model loading, and precede the two extra policy comparisons. Fewer decoder calls do not imply a proportional runtime gain.

## Validation limits

The 26 annotated clouds contain 1,041 qualifying trees. They include 15 NIBIO2 plots from the earlier study and 11 additional FOR-instanceV2 test crops. The new crops use the central 30 m window, supplied ground class only for terrain, and the same returns across methods. Point overlap is measured at heights of at least 2 m. Eligible IDs have at least 30 returns and a peak of at least 5 m. One-to-one matching maximizes matches at 50% overlap, then total overlap. Close pairs have upper-crown centres within 5 m and both members must match distinct IDs. A split flag means at least two predictions each received at least 20% of a reference. A merge flag means one prediction received at least 20% of each of two or more references. Examples were selected to show disagreements. Training overlap with public data cannot be ruled out.

Eight BC surveys provide 841 eligible mapped stems, including four new 2024 plots with 500 stems. Positions come from published coordinates, azimuth and distance. Both stem and peak must lie inside the circle. Match one-to-one within 3 m and a height difference within 3 m or 25% of field height, whichever is larger. Selective SAM matched 205 of 500 in the new group. Fifty-five rotations preserving distances from the centre averaged 196.5. A 1 m limit gave 72 observed versus 77.7 rotated. The survey is weak evidence for point ownership. Four coastal candidates were excluded because the available tile had no points at their centres.

Before regional use, independently label tree returns in BC, have a second reviewer resolve ambiguous crowns, reserve complete unseen stands and test tile-edge continuity. These results establish neither FAIB compliance nor provincial accuracy.

## Sources

* [FOR-instance](https://doi.org/10.5281/zenodo.8287792), Puliti et al., CC BY 4.0. [FOR-instanceV2](https://huggingface.co/datasets/zhan994/FOR-instanceV2), Xiang et al., ForestFormer3D. Data are cropped, terrain-normalized where needed and colour-coded for review.
* [BC permanent sample plots](https://www.for.gov.bc.ca/ftp/HTS/external/!publish/ground_plot_compilations/psp/) and LiDARBC. Contains information licensed under the [Open Government Licence – British Columbia](https://www2.gov.bc.ca/gov/content/data/open-data/open-government-licence-bc), © Province of British Columbia.
