# Reproduce the BC tree and volume comparison

Extract the evidence ZIP into a new directory. Work from its root. The report, interactive HTML and sections also work separately. The archive contains local BC airborne crops and saved research predictions. It does not contain executable model weights. Review applicable licences before any use outside research.

## Local volume check

Use Python 3.12. In the repository set lidar to the absolute scripts/lidar directory instead of the code directory in the archive. Use a disposable copy for regeneration because commands write results.

```sh
sha256sum -c SHA256SUMS
export lidar="$PWD/code"
export src="$lidar/forestry-trials"
export merch="$src/merchantable"
export ext="$src/external"
export d="$src/separation"
export PYTHONPATH="$ext:$src:$d:$lidar"
export OMP_NUM_THREADS=1 MKL_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1
python -m pip install numpy==2.5.4 scipy==1.18.1 scikit-learn==1.8.0 matplotlib==3.11.2
python "$merch/verify.py"
python "$merch/test_methods.py"
python "$merch/volume.py"
python "$merch/disagreements.py"
python "$merch/verify.py"
python "$merch/brief.py"
```

The first verify command requires only NumPy. It checks the hashes against the elevated arrays, both FIV2 passes, every selected ranker output, the reference total, changes between runs, and held-out scores. It pins this sample, including no accepted airborne splits. Do not use it to require the same split count from new plots.

## Reading the outputs

- inputs/air holds the unaltered, ordered 2 m and higher XYZ returns plus existing PGMaps inputs. clouds holds ground-inclusive normalized coordinates after excluding noise. The local origin is the BC plot centre. Height and horizontal units are metres. The archived masks require identical input order and coordinates. SHA-256 covers contiguous little-endian float64 XYZ.
- proposals and replicate store the model ID vector pred, point hashes, model name, radius, seed, thread count and seconds. Zero is unassigned and positive IDs are local to one plot and run. Legacy grid and SAM inputs can use −1 for background. Never compare ID numbers between methods.
- rank, plusFI, pair and the two suffixed variants hold the full alternatives. Index source, proposal_id and estimated_iou by the selected positive pred to locate the original untrimmed mask. estimated_iou is a regression score. It is not an observation or a probability of correctness. The first four automatic inputs are Whitebox at 5 cm and 25 cm, the three-grid result and SAM. The remaining four use the existing vertical searches.
- masks stores the combined competing predictions. result/alternatives.csv links each PGMaps + FIV2 in-plot tree to its highest-overlap ID in each alternate mask. Multiple parents can point to the same candidate. Selection for review uses return overlap only. Compare all masks for split or merged cases.
- result/separation.csv and changes.csv show one-to-one manual matches versus changes in each manual tree's best candidate. The historical key column in this trial denotes the previous PGMaps ranker rfMean. SCFI denotes SCATR FIV2. A suffix 2 uses the single-thread BorFIT training masks. The airborne proposals are kept fixed. The separate replicate directory tests airborne inference determinism.
- result/volume.csv has errors per method, conversion and holdout. predictions.csv has individual m³/ha and m³ differences. matches.csv has the stem links, rotation control, height-bin totals and proxy inputs. Bins n0 to n4 count predicted tops, v0 to v4 carry known linked m³. The predictors count, height3 and crown use counts, sum of height cubed, and sum of footprint times height per hectare. blend_count and blend_height3 use 75% canopy. raw75 uses 75% Whitebox. linked sums the estimated height-bin contributions. expanded adds compensation for missing volume.
- result/sensitivity.csv compares fixed sheet errors. Positive gain_pp favours the tested model. Baselines rank, plusFI, plusFI2 and raw5 use the same conversion as the test. whitebox_count and whitebox75 always use the count model and the 75% Whitebox blend. Resampling counts repeat the same held-out predictions and should never be reported as independent plots.
- result/timings.csv separates inference from selection. result/lower.csv covers the eligible lower crowns. comparison.csv also shows the drone score excluding the original development plot. The number of predictions includes multiple methods, conversions and repeated holdout designs on just 12 plots.

## Refit the rankers and reproduce the manual results

Extract the earlier Gaffney-trials-evidence.zip and Tree-separation-results.zip next to this working directory. The original and repeat directories in this package already contain the frozen external masks needed for this experiment. See the external trial's REPLAY.md for their generation.

```sh
export EVIDENCE="$PWD/../Gaffney-trials-evidence/evidence"
export PREVIOUS="$PWD/../Gaffney-trials-evidence/result"
export w="$PWD/../Tree-separation-results"
python "$merch/manual.py"
python "$merch/gallery.py"
python "$merch/brief.py"
python "$merch/rank.py" inputs/air/*.npz --dest rank
for variant in plusFI pair; do
    python "$merch/rank.py" inputs/air/*.npz --variant "$variant" --dest "$variant"
    python "$merch/rank.py" inputs/air/*.npz --variant "$variant" --training repeat --dest "${variant}2"
done
python "$merch/volume.py"
python "$merch/disagreements.py"
python "$merch/verify.py"
```

For the viewer smoke test, install Playwright and Chromium at /usr/bin/chromium and run check_viewer.py in a headless test environment. No remote requests are expected.

## Experimental PGMaps proposal generation

Use the CPU inference dependencies documented in external/REPLAY.md. Use a fresh working folder and the absolute variables above. If starting from raw 80 m BC LAZ instead of saved clouds, prepare.py requires laspy, lazrs and the earlier data directory with matching source JSON and EPSG 3157. It verifies all 12 return sequences before saving.

```sh
python "$ext/fetch.py" scatr_its ForestFormer3D FIsp FInet forest
python "$ext/extract.py" FIsp FInet FF
python "$merch/generate.py" clouds/*.npz
python "$merch/generate.py" --dest replicate clouds/*.npz
python "$merch/generate.py" --model FF3D clouds/*.npz
```

For a new plot use a unique filename, a buffered ground-inclusive local xyz array in NPZ, fewer than 22 m from its bounding-box centre, at most 100,000 points. The adapter handles a single crop, not a regional mosaic. Use an independent output directory with --dest. rank.py accepts an NPZ with the same stem, the elevated XYZ rows and aligned wb05_raw, wb25_raw, grid and sam arrays. Use --proposals to point at the generator output and --variant plusFI to opt in. The ranker fits on the 13 labelled source plots only. Do not pass a manual tree layer as an inference input. Use the original checkpoints under their applicable terms. Checkpoint source and content hashes are in external/fetch.py and source-pins.json.
