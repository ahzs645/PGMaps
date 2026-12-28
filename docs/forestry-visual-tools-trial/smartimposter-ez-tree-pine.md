# An ez-tree pine in SmartImposter (10 December 2026)

A trial, not a feature: one lodgepole pine made with ez-tree's generator, baked
by SmartImposter in place of PGMaps' own pine, and compared in the road view.
Nothing from it is in the app or the engine; the generator and its settings are
kept in `bench/smartimposter-ez-tree/` so it can be run again. The first look at
ez-tree, on 12 November, is section 1 of
[`forestry-visual-tools-trial-2026-11-12.md`](../forestry-visual-tools-trial-2026-11-12.md).

## The question

Could ez-tree (<https://github.com/dgreenheck/ez-tree>, MIT) supply SmartImposter's
trees, with the impostors generated from them at build time and the full meshes
drawn only near the camera? And would it make distant hillsides look fuller?

## What was built

- **Geometry from ez-tree, nothing else.** Its *Pine Medium* preset, reshaped
  toward a lodgepole by the settings below. Its bark is untextured and its
  needles are drawn with PGMaps' own pine spray (`sprayCellUv('pine')` in
  `treeSprays.ts`). ez-tree's bundled bark and leaf pictures are never read:
  the bark came from texture sites and the leaves state no source, so they must
  never ship (`AGENTS.md`). ez-tree loads them as it is imported, which is why
  `stub.mjs` gives Node a stand-in `document`.
- **Held to PGMaps' pine.** The tree is scaled into the box PGMaps' drawing
  fills (crown reach 0.52 of the model width, full height), and its leaves and
  branches were adjusted until its projected area over SmartImposter's 144
  baked views matched ours. Shape is screening evidence: the November trial
  measured shape alone moving a stand's screening by 10–12 points, so a tree
  that covers more or less than ours would change what the road view shows.
- **Fed through the existing override.** `PGMAPS_SMARTIMPOSTER_MODELS_DIR`
  (`docs/smartimposter-integration.md`) replaces a model by id at engine build;
  the trial wrote `pine.json` and `pine_v1.json` (the same tree for both).

### Settings (`bench/smartimposter-ez-tree/lodgepole.json`)

On top of *Pine Medium*, seed 13977. A key that is a number is a branch level.

| Setting | Value | Why |
|---|---|---|
| `bark.textured` | false | no ez-tree bark picture |
| `branch.start[1]` | 0.46 | live crown over the top half, as PGMaps' pine |
| `branch.children` | 62, 3, 5 | fewer limbs and twigs, for the coverage match |
| `branch.angle[1]` | 82° | limbs near level |
| `branch.length[1]` | 9.5 | crown reach |
| `branch.radius` | 0.34, 0.28, 0.7, 0.7 | the preset's trunk was 0.099 of the model width against our 0.0375; now 0.0437 |
| `branch.gnarliness[1]` | 0.12 | straighter limbs |
| `branch.force.strength` | 0.012 | upper limbs lifted a little |
| `leaves.count`, `size`, `start` | 15, 1.12, 0.25 | brought down until the projected area matched |

## What it showed

| | PGMaps pine | ez-tree pine |
|---|---|---|
| Projected area, mean of 144 views | 1 | 0.991 |
| Triangles (after the card split) | 2,084 | 22,512 |
| Road view at Cranbrook, about 375,000 stems, M4 Pro | 20–31 ms a frame | the same |

![PGMaps pine and ez-tree pine at Cranbrook](evidence/smartimposter-ez-tree-pine-roadside.jpg)

*Cranbrook, the same view: PGMaps' pine on the left, ez-tree's on the right.*
From the road the two are hard to tell apart: once the coverage is held, the
baked views carry almost the same picture.

![PGMaps pine and ez-tree pine close up](evidence/smartimposter-ez-tree-pine-close.jpg)

*Near meshes, PGMaps' pine on the left, ez-tree's on the right.* Close up the
ez-tree crown is denser and clumped toward its top third; that is where it
would add anything.

## What made the far hills fuller instead

The sparse far hillside that prompted the question was not the tree drawing.
SmartImposter's own coarse forest ignored the inventory's crown closure and
placed a fixed number of trees a cell, so short stands drew under 1% cover and
tall ones up to 41%. It now holds each cell's closure (`coarseForest`,
`docs/smartimposter-integration.md`), tested within 0.08 at 4, 18 and 32 m.

![Cameron Lake before and after the closure fix](evidence/smartimposter-far-forest-closure.jpg)

*Cameron Lake: the engine before the fix on the left, after on the right.*

## Decision (10 December 2026)

Not adopted. It changes nothing seen from the road, costs ten times the
triangles, and would be a second tree source to keep matched to PGMaps'
coverage for every species. Revisit it only if close-up trees still look wrong,
and then for the near meshes only, on two or three species first.

An option built from it would need:

- ez-tree as a pinned build-time dependency of the engine's model build, its
  generator only, with its MIT notice; never its textures or GLB models;
- B.C. settings per species and per variant (`_v1` its own seed, not a copy);
- each tree's projected area held to PGMaps' drawing of the same species, with
  a test, as `screenCoverage.test.ts` does for PGMaps' own;
- PGMaps' own trees staying the default.

## Run it again

```bash
# 1. PGMaps' own models, as the engine build makes them (no override set)
node --import tsx scripts/forestry/smartimposter-models.ts > /tmp/pgmaps-models.json

# 2. The ez-tree models, with the coverage figure printed
cd docs/forestry-visual-tools-trial/bench/smartimposter-ez-tree
npm install
node make-model.mjs /tmp/pgmaps-models.json ~/si-ez-tree-models   # [settings.json] [ids]

# 3. An engine build that uses them (add --allow-dirty while the submodule has local changes)
cd ../../../..
PGMAPS_SMARTIMPOSTER_MODELS_DIR=~/si-ez-tree-models node scripts/build-engines.mjs --engine=smartimposter --force
```

Open the road view with *View options → Trees → Renderer* set to SmartImposter.
Build again without the variable to go back to PGMaps' trees: the build writes
`vendor/smartimposter-webgpu/target/pgmaps-models.json` with whatever override
it was given. To try another species, copy `lodgepole.json`, change the preset
and settings, pass its ids (for example `spruce,spruce_v1`), and change
`PINE_CELL` in `make-model.mjs` to that species' spray cell. Keep the models
outside the repository.
