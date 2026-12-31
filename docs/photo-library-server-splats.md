# Making Gaussian splats on the photo server: a proposal

Two engines are built, both started by a command: [Spirula Studio on your own Mac](photo-library-server.md#making-splats-on-your-own-mac),
which is the one to use, and gsplat on a rented Colab machine ([how](photo-library-server.md#making-splats-on-colab)). The rest below,
choosing photos and an engine on the map, is not built. Researched on 27 December 2026 from the projects' own pages, so times marked
*estimate* are guesses.

## What was tried

On 28 December 2026, on an M2 with 16 GB, with the courtyard's 46 photos at 875 × 1167, 10,000 steps and 600,000 splats. Six photos
were held back and drawn from the finished splat:

| | Spirula 2026.12.15 | Brush 0.3.0 |
| --- | --- | --- |
| Likeness to the six photos, colours fitted | 24.6 dB, SSIM 0.856 | 24.7 dB, SSIM 0.857 |
| Faults | a few dark blots close to the camera | grey streaks across the sky |
| Time, with other work beside it | about 50 minutes | 33 minutes |
| Works out cameras, reads panoramas, packs to SOG | yes | no |

So the pictures are as good as each other, and what decides it is the last row. gsplat on Colab was never seen to finish: one hour went
by while its CUDA code was built.

**Spirula's cameras**, tried on the 73 photos of Building 7 and the first 130 of the walk of 22 December, with every fifth known camera held back:

- Its usual matcher took 7 minutes and placed 53 of the 73. All but two were within a metre, and the photos held back were 2 and 12 cm off (middle
  values of its two pieces). 60 of the walk's 130 came out as one piece, joined to nothing whose place is known.
- Its learned matcher (`aliked`, `lightglue`) took far longer and placed 66 and 76. But **22 of the 65 that could be checked were 1.5 to 23 m off**,
  some facing backwards, as one end of a corridor was taken for the other. It did not say so. Check a solved piece against the phones' compasses
  before using it: the walk's 77 photos agree with theirs, all but one to within 15 degrees after one common turn.

## The idea

The person picks photos on the map and an engine, and gets a 3D view back. **The server only keeps the list of jobs. Each engine is
a separate worker** that asks the server for work, so it can be on the server, on a Mac, or on a rented machine, and be added or
taken away without touching the photos. The page lists the engines that have a worker, and for the others the command that
installs one.

The photos' matched cameras are the input. A photo with only the phone's own place is not good enough to train from.

## Engines to offer

| Engine | Licence | Runs on | For |
| --- | --- | --- | --- |
| [Brush](https://github.com/ArthurBrussee/brush) | Apache-2.0 | AMD through Vulkan, Apple Silicon | Known cameras. It has a Dockerfile |
| [PERF-GS](https://github.com/electronicarts/perf-gs) | BSD-3, with an [open question](https://github.com/electronicarts/perf-gs/issues/20) | Vulkan, tried on a Radeon and an M2 | Much the fastest in its own figures |
| [Spirula Studio](https://github.com/harry7557558/spirula-studio) | GPL-3, so only as a program of its own | Vulkan, Mac | **Built.** Also photos without good cameras: it solves them itself |
| [SplatAnything](https://huggingface.co/spaces/ritianyu/SplatAnything) | Weights labelled Apache-2.0, but the Space carries [Tencent's licence](https://huggingface.co/spaces/ritianyu/SplatAnything/blob/main/License.txt), which bars use and display in the EU, the UK and South Korea | **NVIDIA.** 16 GB of weights | An optional worker on a rented machine |

Left out: LichtFeld Studio and Postshot (NVIDIA only), OpenSplat (AGPL, with open faults on AMD), SHARP and the splat models of
Depth Anything 3 (research or non-commercial use only).

On an integrated GPU, *estimate*: 5 to 15 minutes with PERF-GS and 1 to 3 hours with Brush at full quality, for about 50 photos.
Such a GPU uses the machine's own memory, so a first run should stay under about 500,000 splats.

## How a worker talks to the server

It calls the server, so its machine needs no open port. Modelled on NodeODM (what an engine can do, and its options), SplatMe (one engine a
node) and vid2scene (workers that fetch their jobs).

| Request | What for |
| --- | --- |
| `GET engines` | the engines, their licences, needs, options and install command |
| `POST workers` | a worker joins with a one-time code: its engine, version, GPU and free memory |
| `POST jobs` | engine, photos and options |
| `POST workers/<id>/claim` | the next job, held while the worker reports on it |
| `GET jobs/<id>/input` | the photos, with cameras in COLMAP's form, in metres about a stated origin |
| `POST jobs/<id>/progress` | the step it is at. Silence for too long puts the job back |
| `PUT jobs/<id>/result` | the splats |

A job is waiting, running, done, failed or stopped. The server never installs anything itself: the owner runs the command shown. Workers
run without administrator rights, one job at a time.

## Showing it

[Spark](https://github.com/sparkjsdev/spark) (MIT, on Three.js, which the campus walk already uses) can draw splats in the campus model,
in their true place. The PLY is kept, and a SOG copy, 15 to 20 times smaller, is what the page loads.

## To decide

- Where the first worker runs. A Mac needs no change to the server. The server's own GPU has to be shared with a container on the
  host, beside the cluster, with about 8 GB of memory free while a job runs.
- Whether splats will ever be public. That rules out SplatAnything's results, and anything made from Street View.
