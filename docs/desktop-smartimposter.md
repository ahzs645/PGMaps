# Native rendering and self-generated SmartImposter assets

This desktop foundation supports the existing PGMaps CPU tree atlas exporter as a
local job. It does not import a third-party demo or claim SmartImposter compatibility.

## Reference reviewed

SmartImposter-WebGPU at a7097fd7947a1d15a3873a9575be92decb92c033:
- [MIT license](https://github.com/SamG-Coder/SmartImposter-WebGPU/blob/a7097fd7947a1d15a3873a9575be92decb92c033/LICENSE)
- [Harness, pack format](https://github.com/SamG-Coder/SmartImposter-WebGPU/blob/a7097fd7947a1d15a3873a9575be92decb92c033/HARNESS.md#the-pack-format)
- [Renderer bands and benchmarks](https://github.com/SamG-Coder/SmartImposter-WebGPU/blob/a7097fd7947a1d15a3873a9575be92decb92c033/README.md)
- [Fab Standard License](https://www.fab.com/eula)

The renderer's MIT code and its third-party demonstration models are separate.
Pin the fork's source and retain its license. Never copy its Megascans model,
texture, derived atlas or packed demo assets into PGMaps just because the code is MIT.
Review redistribution rights for any other imported assets individually.

## Why PGMaps' PNGs are useful but not the finished pack

| Component | PGMaps today | SmartImposter target |
|---|---|---|
| View grid | 8 azimuths, 2 deterministic variants per drawing | 12 x 12 upper-hemisphere directions per variant |
| Colour | Straight RGBA, alpha is coverage | BC3 sqrt-albedo and ambient occlusion |
| Surface | RG normal across/up, B foliage, A depth | BC5 oct-encoded plant-space normal; separate BC5 depth and coverage |
| Visibility | Existing PGMaps lighting, no equivalent packed visibility | BC3 directional visibility / normal spread / sky visibility |
| Near trees | PGMaps procedural geometry and foliage cards | .mtree meshes plus near LODs and compatible materials |
| Scene | PGMaps vegetation and terrain | pack.json, SIPL plant records, SIAT atlases, scenes, terrain and cameras |

The new native exporter retains the depth channel (unlike the inspection PNGs
from scripts/forestry/tree-atlas/export.ts) and records the existing generator,
layout and SHA-256 checksums. It is a reproducible stepping stone, not an SIAT
encoder. Repacking eight side views into 144 cells would be incorrect:
the missing elevations, normals, visibility and depth cannot be invented.

## Recommended implementation order

1. **Code-only integration.** Establish a pinned, reviewed SmartImposter-WebGPU
   code fork outside the web bundle; build Rust/WASM and the minimal harness from
   source with an empty asset directory. Keep all generated packs outside git.
2. **Procedural mesh input.** Use PGMaps detailedTreeMesh/treeSprays and fixed
   seeds, dimensions, species and variants; include metres, y-up convention,
   bounding box, sphere, material IDs and deterministic normals/UVs.
3. **Hemisphere baker.** Implement or reuse the upstream camera basis and
   hemi-oct direction mapping, bake actual geometry for all directions,
   use linear colour and the exact normal/depth/coverage encodings. Compute
   visibility, not a placeholder labelled as measured. Test a single spruce
   first; then lodgepole pine, subalpine fir, hemlock, aspen and other existing drawings.
4. **Pack writer.** Emit validated little-endian SIPL/SIAT and .mtree
   (or a deliberately changed loader with a versioned PGMaps format). Generate
   mip levels with preserved coverage/depth and test BC3/BC5 support; do not
   assume all GPUs, especially Apple GPUs, expose the same optional formats.
5. **Renderer adapter.** Reuse PGMaps' engine runner and scene/capture channel.
   Keep MapLibre as the UI and camera reference. Separate origin/CRS, terrain
   heights, vegetation inventory and renderer-specific buffers. Do not replace
   the current renderer until visual and performance comparisons pass.
6. **Native jobs.** The Electron utility process is useful for CPU work.
   For native Rust/Vulkan baking, ship a separately versioned helper per supported
   platform, launched only with typed, allowlisted parameters and private staging
   folders. For local WebGPU baking use the Chromium renderer/worker and inspect
   the actual adapter. RunPod is an optional remote job adapter, not a requirement.
   macOS needs its own GPU capability and fallback tests; Windows RTX results
   are not portable performance guarantees.

## Validation before default use

Use the upstream's fixed views and 600-frame path, plus PGMaps Purden Lake and
cutblock/road views from scripts/forestry/tree-views. Compare same stems,
camera, terrain, light, resolution and render settings. Record hardware,
adapter, drivers, CPU/GPU frame times (median and p95), VRAM, memory, startup,
atlas size, depth/normal errors, silhouettes, cut-ground visibility and
near/far transitions. Test malformed/truncated files and unsupported compression.
Do not treat the upstream RTX 5080 benchmark as a measured PGMaps result.
