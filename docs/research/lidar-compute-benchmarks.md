# CPU and GPU measurements for PGMaps LiDAR

11 December 2026 · BC 093G086444 · [Measurements and job IDs](lidar-compute-benchmarks.json) · [Processing and FAIB review](lidar-processing-and-faib.md)

See the [follow-up using complete LAZ sheets, 72-window pilots and GPU training](lidar-faib-regional.md) for the expanded tests.

**Keep the optimized CPU path for the current map.** Four decoder threads saved 27 seconds on a complete run of `process.py` compared with one. A Tesla T4 saved about 80 milliseconds on a separate canopy cover layer. The GPU case improves when many layers share a device or an already loaded model. No deployment, CI snapshot or inventory classification changed in these trials.

## CPU and parallel LAZ processing

The local machine had four CPU equivalents on AMD EPYC 9V74 and 16 GiB of RAM. BLAS and OpenMP were limited to one thread. The source contained 84,608,005 returns.

| Decoder threads | Elapsed, one full analysis | Peak process memory |
| ---: | ---: | ---: |
| 1 | 58.64 s | 754 MiB |
| 2 | 39.99 s | 763 MiB |
| 4 | 31.55 s | 765 MiB |

This sweep used one fresh process per setting and warm file caches. Each run covered checksum, decoding, terrain, canopy, candidates, return profiles and intermediate writes. Nine output files matched byte for byte. Only elapsed time varied in the summary. The [separate three-pair comparison](lidar-processing-and-faib.md#what-changed-on-the-cpu) measures the code change with thread count held fixed. Its median fell from 54.63 to 31.75 s. The two improvements overlap.

[Worker test](../../scripts/lidar/benchmark_tiles.py) on four non-overlapping LAZ quarters from this one tile, including decode, surface maxima, worker communication and reassembly. The first run includes process startup. Warm values are medians of three further runs.

| Workers × decoder threads each | First | Warm |
| --- | ---: | ---: |
| 1 × 1 | 21.48 s | 20.49 s |
| 1 × 4 | 8.11 s | 7.51 s |
| 2 × 2 | 7.60 s | 6.46 s |
| 4 × 1 | 6.94 s | 6.23 s |

Four workers reduced warm time by 17% against one four-thread decoder. Two workers were within 4% of the fastest. All schedules counted every source return, reproduced the reference values on 2,279,880 supported cells and produced the same whole-grid digest. Creating the four files cost **20.90 s** and 551 MB. Prefer existing tiles. For a single input, splitting just for this operation costs more than it saves. This test covers cell-local surface maxima only. Terrain, crown delineation and neighbourhood metrics need buffered inputs, a unique owner per output cell and seam checks across real adjacent sheets. Measure total worker memory before scaling.

## NVIDIA T4 on Hugging Face Jobs

The [first run](https://huggingface.co/jobs/ahzs645/6b1c6907cc12545d6562eedd) checked one layer and stand predictions. The [second run](https://huggingface.co/jobs/ahzs645/6b1c6badcc12545d6562f6b1) added an eight-layer load test and a CPU comparison using the same packed forests as CUDA. Both used a T4 with 15,360 MiB, PyTorch 2.8.0, CUDA 12.8 and two Torch CPU threads. CPU and GPU columns within each row use the same host. Each value is the median of nine warm runs after two warmups with CUDA synchronization. Transfer times include host input and result readback. They exclude container startup, downloads, reading TIFFs, forming eligibility masks and loading models.

| Workload | CPU reference | GPU data resident | GPU with transfers |
| --- | ---: | ---: | ---: |
| Cover >2 m, first run | 80.45 ms | 3.88 ms | 8.03 ms |
| Cover >2 m, second run | 89.29 ms | 3.90 ms | 8.17 ms |
| Eight cover layers, second run | 763.16 ms | 30.97 ms | 91.96 ms |
| Species prediction, second run | 206.09 ms scikit-learn / 17.82 ms packed | 1.75 ms | 1.81 ms |

**Raster cover.** The [compute script](../../scripts/lidar/benchmark_compute.py) compares SciPy uniform filters with two separable convolutions. Both use a 21 × 21 window on the 1 m grid, an eligible centre and at least 353 valid samples. All 2,174,482 supported output cells matched and maximum error was below 0.000004 percentage points. The eight planes repeat the same 1,648 × 1,396 tile four times at the two [map thresholds](../../scripts/lidar/heatmaps.py), 2 and 5 m. This exercises 18.4 million cell calculations without adding geographic coverage. Including transfers the batch ran 8.3× faster than sequential SciPy, but **11.49 ms per plane** exceeded the single-layer 8.17 ms. Avoid uploading duplicate height grids. For a larger build, reuse the device grid across thresholds and downstream calculations. This operation is a map heatmap. It does not replace return-based forestry metrics or accelerate LAZ decoding.

**Species.** The existing [experiment](../../scripts/lidar/species.py) uses 443 plots, 20 features and 21 held-out stands. Each fold uses a 128-tree random forest with equal total weight per training stand. Packing the fitted trees lets Torch evaluate the folds together. On the same host this alone cut CPU prediction from 206.09 to 17.82 ms. CUDA reduced that to 1.81 ms including feature transfer and results. Training stayed on CPU at 10.56 s. Packing and uploading cost 76.78 ms. Adding those costs gives an estimated 10.64 s vs 10.76 s for one fit and prediction cycle, about **1.2% saved**. The stand averages reproduced the saved snapshot exactly. Per-plot predictions differed from scikit-learn by at most 5.69 × 10⁻¹⁴ percentage points. These are agreement checks against VRI-derived targets. Field accuracy and GPU training were outside this test.

## Tree segmentation

The [paired tree job](https://huggingface.co/jobs/ahzs645/6b1c6d3c83f78225c49ea266) ran both official networks on the same T4 worker, first on CUDA and then on two CPU threads. Three 8 m radius cylinders contained 19,585 original returns. Each model used the same 16,751 sampled points across the three crops. The source row hashes matched across both devices and networks. Checkpoints loaded strictly. The script checked the coordinate order of the network output before associating labels with source rows.

| Plot | Sampled points | SegmentAnyTree CPU → T4 | Groups | ForAINet CPU → T4 | Groups |
| --- | ---: | ---: | ---: | ---: | ---: |
| crown-85 | 6,809 | 811 → 583 ms | 8 | 1,248 → 974 ms | 5 |
| crown-1 | 5,326 | 673 → 545 ms | 4 | 770 → 630 ms | 0 |
| crown-3146-north | 4,616 | 401 → 282 ms | 5 | 537 → 417 ms | 3 |
| Sum of warm medians | 16,751 | **1.885 → 1.410 s** | | **2.555 → 2.021 s** | |

SegmentAnyTree used **25.2% less time** and ForAINet **20.9% less**. Each measurement uses three repetitions after one warmup. It includes input transfer, forward pass, CPU grouping, scoring, proposal filtering and label readback, with CUDA synchronized. It excludes image and weight downloads, model loading, crop preparation and stitching. The first CUDA runs on crown-85 took 1.38 and 1.72 s respectively. Peak Torch allocations topped out at 69.57 MiB, excluding the CUDA context, cached memory and allocations by other libraries.

For each network the last measured CPU and GPU outputs agreed on every sampled point class, assignment mask and group partition. The adjusted Rand index on jointly assigned points was 1 for all five nonempty pairs. Both ForAINet runs assigned no crown-1 points. Keep that crop in visual review since SegmentAnyTree retained four groups there. The two methods can disagree even when their CPU and CUDA outputs agree. No field labels were available to establish accuracy.

The [72-window follow-up](lidar-faib-regional.md#what-was-timed) uses the same core on both devices. The later SegmentAnyTree run completed full-sheet inference and cross-core merging in 38,095.558 s on one T4. A full-sheet CPU comparison and a full ForAINet run remain open.

## Browser WebGPU

The [browser job](https://huggingface.co/jobs/ahzs645/6b1c6a9f83f78225c49e9927) ran Chromium 141 on a T4 worker. Default headless Chromium exposed no adapter. Requesting Vulkan returned Google SwiftShader, a CPU fallback. The local Chromium 154 check also returned only software when explicitly enabled.

| Browser and software adapter | JavaScript rolling sums | Software WebGPU |
| --- | ---: | ---: |
| Hugging Face Chromium 141 | 70.0 ms | 691.2 ms |
| Local Chromium 154 | 32.3 ms | 234.7 ms |

Both software runs exactly matched every float32 output and missing cell on the 2 m layer. The browser starts with eligibility and threshold codes already prepared. It times warm calculations, upload and readback, excluding browser launch, compilation, LAZ and rendering. These runs establish shader correctness only. **Hardware WebGPU performance remains unknown.** Keep the worker CPU implementation available. The [standalone test](../../scripts/lidar/benchmark_webgpu.py) can run on representative desktop and mobile hardware. Confirm adapter identity, accuracy and transfer-inclusive time before enabling a browser path.

## Reproduction

Use an isolated environment. The optional experiments add no dependencies to the deployed app. Local CPU tests use [the existing requirements](../../scripts/lidar/requirements.txt) and the [verified source](../lidar-viewer.md#source-and-audit). Point `LAZ` at that file.

```bash
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1
work=$(mktemp -d)
for threads in 1 2 4; do
  time RAYON_NUM_THREADS="$threads" python scripts/lidar/process.py --source "$LAZ" --output "$work/$threads"
done
RAYON_NUM_THREADS=4 python scripts/lidar/benchmark_tiles.py --source "$LAZ" --dsm "$work/4/dsm-1m.tif"
```

For CUDA use the PyTorch image and flavor in the [recorded jobs](lidar-compute-benchmarks.json). The scripts fetch only [hash-pinned public inputs](../../scripts/lidar/benchmark_inputs.py). An alternative is to pass `--inputs` pointing to a directory containing the four files listed in `HASHES`. Supply matching archived files if the published GeoTIFF changes. Use `--cpu-check` for local numerical checks with Torch installed. GPU timing mode requires CUDA.

```bash
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1
python -m pip install numpy==2.2.6 scipy==1.15.3 scikit-learn==1.8.0 rasterio==1.4.3
python scripts/lidar/benchmark_compute.py --batch-size 8
python scripts/lidar/benchmark_webgpu.py --output "$HOME/PGMaps-WebGPU-test.html"
# Optional automated browser check
python -m pip install playwright==1.56.0
python -m playwright install --with-deps chromium
python scripts/lidar/benchmark_webgpu.py --run default
python scripts/lidar/benchmark_webgpu.py --run vulkan
```

For [tree inference](../../scripts/lidar/benchmark_tree_cuda.py), use the recorded SegmentAnyTree image by digest with a Bash entry point, GPU access and the script available inside the container. It downloads public, checksum-pinned repositories, checkpoints and archives. It changes only temporary upstream files to put intermediate tensors on the input device. One serial grouping worker avoids forking an initialized CUDA process. Run the two repositories in separate interpreters because they provide the same Python package.

```bash
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=2
deps=$(mktemp -d)
python3 -m pip install --no-deps --target "$deps" scikit-learn==1.2.2 pandas==1.5.3 scipy==1.10.1 joblib==1.3.2 threadpoolctl==3.5.0
export PYTHONPATH="$deps:${PYTHONPATH:-}"
python3 -u scripts/lidar/benchmark_tree_cuda.py sat
python3 -u scripts/lidar/benchmark_tree_cuda.py forainet
```

Two setup attempts encountered incompatible scikit-learn and pandas files in the image. The isolated dependency directory fixes both. A third attempt caught a mismatch before timing when reapplying the checkpoint transforms to archived representatives. The first cylinder retained 6,720 of 6,806 rows. The paired test starts with the raw returns inside each archived cylinder and applies the sampling and test transforms once. This can change edge selections compared with sampling the buffered plot before cutting out the cylinder. Compare only the paired runs here. The [older CPU counts](lidar-pointgroup-cpu-results.md) describe a different sample.

Local numerical tests run with `python -m unittest discover -s scripts/lidar -p 'test_compute_benchmarks.py'`. The tensor checks require Torch and scikit-learn. No job has a recurring schedule. The recorded creation-to-finish times include provisioning and installation. They are separate from warm operation timings and actual invoiced usage.

The seven jobs, including three unsuccessful attempts, total 19 minutes when each creation-to-finish interval is rounded up to a minute. At the [listed T4-small rate](https://huggingface.co/docs/hub/jobs-pricing) of US$0.40/hour this gives a conservative estimate of about US$0.13 before credits. Actual charges were not verified.
