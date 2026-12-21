# SmartImposter worker integration

PGMaps consumes SmartImposter as a separately built, same-origin worker at `public/engines/smartimposter/pgmaps-engine.js`. The integration source lives on the **`pgmaps-integration` branch of `ahzs645/SmartImposter-WebGPU`**, checked out as `vendor/smartimposter-webgpu`.

The PGMaps Git submodule entry pins an exact integration commit. The branch name in `.gitmodules` identifies where maintained work belongs; it does not make a normal checkout or build follow the latest branch tip. The integration's `upstream.lock.json` separately pins the original renderer revision and desktop gitlink. Upstream updates are reviewed input changes, rather than repeated merges or rebases of the whole PGMaps integration onto upstream `main`.

See the [integration README](https://github.com/ahzs645/SmartImposter-WebGPU/blob/pgmaps-integration/README.md) for its maintained overlay, patch series, source-composition commands, toolchain, and standalone build. Renderer changes belong there. Keep engine code out of PGMaps' `src/` bundle, then update the submodule pointer after the integration change has been committed and tested.

## Build the PGMaps worker

Requirements are Git, Python 3.11 or newer, Node 22 or newer, and rustup. The integration's `.nvmrc` and `toolchain.json` record the exact tested versions: currently Node **22.23.5**, Rust **1.100.1**, wasm-bindgen **0.2.130**, and target **`wasm32-unknown-unknown`**. Use the pinned Node version for reproducible release/CI builds; ordinary local builds support Node 22 or newer and record the actual version.

From the PGMaps root:

```sh
git submodule update --init --recursive
npm ci --ignore-scripts
npm run toolkit:build
rustup toolchain install 1.100.1 --profile minimal --target wasm32-unknown-unknown
npm run engines:build -- --engine=smartimposter --require=smartimposter
```

The toolkit build supplies the exports used by `scripts/forestry/smartimposter-models.ts`. That script generates PGMaps' own tree meshes and foliage sheet, which the consumer passes as an explicit model file to the integration. A PGMaps build never silently falls back to the integration's standalone example forest.

The integration wrapper selects its configured Rust toolchain without changing the default for other projects. Its WASM build uses Cargo's locked dependency graph and the `pgmaps` feature. The matching wasm-bindgen CLI is installed into the disposable build tree when a compatible executable is not already available.

The result contains the worker, scene adapter, generated JavaScript/WASM bindings, compressed assets, and license notices. It is staged under the git-ignored `public/engines/smartimposter/`; do not commit generated copies into PGMaps.

## PGMaps' models

`scripts/forestry/smartimposter-models.ts` hands the baker 61 models, every one generated: the 29 tree drawings (`TREE_DRAWING_IDS`, variant 0 of `bakedTreeMesh`), a second silhouette (`<id>_v1`, variant 1) of nine common mature species, 20 ground and disturbance models from `src/pages/dev-forestry/bcLandscapeModels.ts` (slash, stump, log, felled stem, snag, burnt snag, beetle-killed red and grey pine, windthrow, salal, huckleberry, devil's club, sword and bracken fern, fireweed, sedge, planted seedling, boulder, and a dry and a meadow grass patch), and a third mature silhouette (`<id>_v2`) of pine, spruce and Douglas-fir. Appending the third drawings keeps earlier indices stable. The same position selects the same mature drawing on a streamed tile and in a fixed scene. New models go on the end. The baker takes 1 to 64 models: the packed look word holds a 6-bit variant. Each model states its SIPL `kind` (0 tree, 1 shrub, 2 plant, 3 grass, 4 rock or dead wood), its size, its draw distance (`cull`, 0 none) and its atlas resolution. The compressed assets come to about 23 MB, against 4.8 MB for the first 16 trees.

The baker (`overlay/pgmaps/bake.mjs`) writes each texel's normal and bark share interpolated across its triangle, ambient occlusion and sky visibility from a voxel crown occlusion field, the normal spread, and the leaf share (`1 - bark`) in Image 3's alpha, following desktop SmartImposter 69ceae4. In the PGMaps pack this measured fraction controls foliage tint, so pale bark can stay neutral. Legacy packs retain the colour heuristic from 4033e56. Impostors use the same matte response as generated leaf cards and a gradual highlight roll-off in the distance. It uses no random source and no clock, so a model's bytes are the same on every machine. Up close, a tree's or shrub's bough card is drawn as four smaller cards, each turned 12–26° off the card about an axis in its plane and lifted a little off it (`splitCards`, seeded from the model's id), and each limb inside a crown is pulled to 0.4 of its width about its own axis (`thinLimbs`): the whole cards drew as flat sheets and the limbs as brown planks. The split changes no PGMaps drawing; its projected area over the 144 views is within 4% of the card's, and `screenCoverage.test.ts` still pins PGMaps' own figures.

The scene compiler (`overlay/pgmaps/scene.mjs`) draws `scene.debris` and `scene.treated` (stumps and snags upright, logs and felled stems as SISC v2 tilted records along their heading), turns stems on burnt ground (cover 7) into burnt snags thinning with the fire's age, and scatters ground plants by cover: shrubs on shrub ground, sedge and bracken on herb ground, boulders on rock, fireweed, seedlings and regrowth on openings and burns by their age, ferns and shrubs under open canopy. Which plants grow is the region's (`regionOf`): its dryness is the stand's species, cell by cell, weighed by how dry each grows (`SPECIES_DRYNESS`), capped on the coast side of the crest (`coastCrestLongitude`), so the dry Interior grows huckleberry and grass where the coast grows salal and sword fern. Open, herb, cut and burnt ground along the drive carries a carpet of grass patches (`grassCarpet`: dry grass at dryness 0.5 and over, meadow grass under it; a dense band within 60 m, a sparser one to 170 m, none within 5 m of the road, at most 110,000), and the ground's own colour carries on past it. Away from detailed tiles the worker fills the terrain with its own coarse forest (`coarseForest`), which holds each cell's inventory crown closure the way PGMaps' road view does (`crownWidthForClosure`): trees at their own crown width as far as the cell's share allows (at most six a cell, 280,000 in all), then wider crowns, one tree standing for a clump, and a cell whose one tree would be more than its share holding one only so often. `scene.test.mjs` draws the crowns on a 0.5 m raster and holds them within 0.08 of the closure asked for at 4, 18 and 32 m; before, the same stands drew 0.4–41%. At Cameron Lake the fill went from 54,000 to 200,000 stems and the frame from about 26 to 31 ms on an M4 Pro. All of it is display only; the worker stays a preview (below). Trees come first in the SISC record (`0..trees`), so the far forest and canopy shade read trees only.

The worker adds smaller understory groups on shrub or open-canopy ground within 90 m of the route or the still camera, tapering over the last 30 m. Route placement stays clear of the road by 5 m. The regular and fine passes share a 45,000-plant cap. Fine plants and grass yield to streamed trees within the 500,000-record budget. The quadtree bounds an upright SISC v2 plant by its horizontal corner radius and its vertical interval independently. Tilted plants retain the enclosing sphere. The WebGPU march already suppresses boxes when the mesh fade reaches one.

The SmartImposter road preview reads an extra grid at 64 m spacing where the loaded road DEM extends past the inner grid, up to 8 km from its origin. `smartImposterHorizon` probes eight directions in 1 km steps. There is no extra terrain download. Missing posts stay null. The fixed 1024² land-cover mask and coarse forest cover this wider extent, so their sample spacing can increase. The detailed tree tiles and original terrain grid keep their resolution. The separate PGMaps background inventory, exports, assessment and report eligibility are unchanged.

The light is the site's: the sun stands where the clock puts it. Exposure is 1.6 at a clear 38° sun and rises, as an eye adapts, as the light on the ground falls (a low sun, cloud), to at most 2.2 times that by day, and goes to 1.35 at night (`lightFor`); the exposure setting's stops multiply it. In PGMaps mode the patched shaders colour the ground by its cover and the region's dryness (the mask's alpha), shade the ground between grass tufts within the carpet's reach, and give bark and leaves a generated bump (bark from noise, leaves from the atlas's own alpha), with light through leaves and no gloss: on a generated spray a highlight lands on whole cards as white flecks.

The Rain setting darkens exposed soil and rock under cloud. The change is disabled over a snow-covered surface. Water polygons on high, dry terrain show a sediment colour, and at the minimum depth of a fully submerged post (0.4 m) the reflection covers the bed. Neither treatment changes the DEM. The exposure, leaf and ground responses are visual approximations. The worker does not simulate moving rain or swaying trees.

The worker's hello lists `bc-species-v1`, so it receives the eight species added after the first nine as themselves (`sceneComponents.ts`); an engine that does not list it gets them as their codes drew before.

`PGMAPS_SMARTIMPOSTER_MODELS_DIR` names a local folder of `<id>.json` models that replace the generated one of the same id, for trying a licensed or CC0 model in a local build. `scripts/forestry/smartimposter-gltf.py` converts a glTF or GLB to that format and `scripts/forestry/smartimposter-usd.py` a USD. Keep such files and their sources outside the repository, and check each asset's licence before any build that is published. The ez-tree pine trial of 10 December 2026 used this override; its generator, settings, figures and decision are in `docs/forestry-visual-tools-trial/smartimposter-ez-tree-pine.md`.

## Required builds and local previews

`--engine=smartimposter` selects this engine without also building Nanite or worldgen. `--require=smartimposter` makes its absence or failure an error. The equivalent environment setting is:

```sh
PGMAPS_REQUIRED_ENGINES=smartimposter npm run engines:build -- --if-ready
```

Deployment uses the required-engine setting so that the normal optional `--if-ready` path cannot silently omit SmartImposter. A selected engine cannot exclude an engine declared required.

For an intentional local preview of uncommitted integration edits:

```sh
npm run engines:build -- --engine=smartimposter --allow-dirty
```

Dirty artifacts are marked as such, are not reused as a clean cache, and are rejected by normal clean-source validation. `--allow-dirty` cannot be combined with a required engine. To rebuild both the consumer and underlying worker despite an otherwise valid cache, add `--force`.

Adapter edits still need an intentional source-lock refresh in the integration checkout before building. `--allow-dirty` does not bypass input hashes, patch validation, or the expected composed tree.

## Source and artifact verification

Before considering the output cache, PGMaps runs the integration's local `verify-inputs` command. It fails on stale patch/overlay/license hashes. The wrapper assembles a sparse source checkout under `target/composed/<inputsSha256>`, checks its pinned upstream and desktop identities, verifies all selected source bytes, and gives the result a deterministic composition commit. Unrelated upstream benchmark/media files are omitted from materialization while their Git tree identities remain pinned.

`engine-manifest.json` records:

- Integration commit, tree, and dirty state.
- Upstream revision, composition commit/tree, input fingerprint, and submodule pins.
- Model profile and SHA-256 of the exact exported model bytes.
- Actual Node, Rust, Cargo, wasm-bindgen, platform, and target information.
- Worker/scene protocol versions and the worker's actual capability declaration.
- Asset version/cache key and each delivered file's size and SHA-256.

The consumer checks its expected integration commit, model hash, composition inputs/tree, upstream revision, and clean-source policy. Validation also checks the complete file inventory, WASM validity, generated asset declarations, and compressed asset sizes/types. `engine.json` is the consumer's stamp, and `LICENSE-PGMAPS` is its additional notice; neither substitutes for the integrity manifest.

A valid, unchanged cache can be reused. Changed model bytes, changed integration pins, stale source inputs, or tampered output cannot quietly reuse it. New output is validated and copied to a temporary staging directory before replacing the previous worker. Rejected new output leaves the previously staged worker intact. The targeted consumer tests check that retention byte for byte.

These checks establish consistency with the checked-out source. A manifest stored beside an artifact is not an independent publisher signature. A separately distributed prebuilt release also needs a trusted archive or manifest checksum.

## Tests and manual CI

The consumer tests use the actual integration artifact validator with isolated fixtures and no Rust/GPU dependency:

```sh
node --test scripts/build-engines.test.mjs
```

The ordinary `checks.yml` workflow also exercises `src/pages/dev-forestry/externalRenderers.test.ts` in the repository's prepared unit suite. The manual worker job focuses on source composition, consumer staging, artifact integrity, and the compiled interface; it does not need the unrelated report-engine test bootstrap.

After the real PGMaps worker build, exercise the compiled JavaScript/WASM interface and every asset through the Rust decoder:

```sh
node vendor/smartimposter-webgpu/scripts/verify-wasm.mjs vendor/smartimposter-webgpu/dist-pgmaps-worker
```

This command validates the bundle before importing its generated bindings, instantiates the compiled module, and compares its Brotli-decoded assets against Node's decoder. It explicitly reports `gpuRenderingVerified: false`; it does not create a GPU or prove that browser frames render correctly.

The **SmartImposter worker** workflow (`.github/workflows/smartimposter-worker.yml`) is manual-only (`workflow_dispatch`), following `AGENTS.md`. It checks out the selected PGMaps revision and its exact submodule pins, selects Node from the integration's `.nvmrc`, installs its configured Rust toolchain, runs targeted source/consumer tests, builds the required PGMaps worker, verifies the real WASM, and retains the staged worker artifact for **14 days**. It does not build the full PGMaps app or copy scraper datasets into `public/data`.

## Update the integration pin

Make and test changes on the integration branch first. For an owned adapter edit, run its `refresh --write`, review the resulting lock/provenance changes, run its tests and worker build, and commit it there. For an upstream update, review the new upstream revision and adapt the justified patch series before refreshing the lock.

Then fetch that branch in PGMaps and check out the exact reviewed commit, replacing `FULL_REVIEWED_COMMIT_SHA` below:

```sh
git -C vendor/smartimposter-webgpu fetch origin pgmaps-integration
git -C vendor/smartimposter-webgpu checkout --detach FULL_REVIEWED_COMMIT_SHA
npm run engines:build -- --engine=smartimposter --require=smartimposter
git add vendor/smartimposter-webgpu
```

Include the pointer update and relevant consumer changes in the PGMaps review. Do not use `git submodule update --remote` in the ordinary build path, and do not rebase the integration source tree onto renderer `main`.

## Rendering and evidence boundary

SmartImposter remains a live road-view preview. A successful build or WASM decoder check does not grant analysis-sheet capture, class/ground/depth evidence, or report eligibility. Keep those capabilities absent until the worker actually implements the complete capture contract and passes its camera/scene checks. PGMaps' existing evidence-renderer rules remain authoritative.

Browser acceptance still needs supported WebGPU hardware, BC texture compression, an OffscreenCanvas worker, completed nonblank frames, and the relevant camera, terrain, water, and vegetation checks. GPU performance claims require measurements on the intended hardware.
