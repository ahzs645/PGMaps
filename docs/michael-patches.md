# Vegetation patches on the Nevada drive

The shared [placement helper](../src/lib/trees/patches.ts) adapts two parts of
[DemoForest1 at d696024e](https://github.com/SamG-Coder/DemoForest1/tree/d696024ecf8f7afdeece94eab2344f978f11f950)
under its [MIT licence](../public/licenses/treegen/DemoForest1-LICENSE.txt).
The drawing rules describe illustrative scenery. The placement helper has no
knowledge of a route, inventory, camera, renderer or vehicle.

## Where patches form

`patchValue(x, z, seed, period)` uses the lattice hash and smooth interpolation from
[src/math.js](https://github.com/SamG-Coder/DemoForest1/blob/d696024ecf8f7afdeece94eab2344f978f11f950/src/math.js).
Nearby positions share a value between zero and one. The 13 m default follows
the gap field in [cohorts](https://github.com/SamG-Coder/DemoForest1/blob/d696024ecf8f7afdeece94eab2344f978f11f950/scenes/refined/ecology.js).
Smaller periods work for groups of ground cover. Sampling by position lets the
caller vary the chance of a plant without consuming a random number or moving
the next candidate. The caller owns the species mix, exclusions and ground
height at each accepted site.

## Which shape appears

The dryland [model builder](../scripts/michael-simulator/dryland.mjs) grows several
TreeGen seeds for a single recipe. `patchVariants(plants, count, seed)` assigns a
seed index to each placement in that group using the penalty from
[separate](https://github.com/SamG-Coder/DemoForest1/blob/d696024ecf8f7afdeece94eab2344f978f11f950/scenes/refined/crowns.js).
A close neighbour of roughly the same size and turn carries the highest cost for
reusing its shape. Only neighbours within 35 m contribute. A spatial index
limits the search to nine cells, and a site-specific random stream breaks ties.

DemoForest1 gives some shapes a preference by age. The dryland bank has no age
classes, so every seed starts with the same chance. An optional `rank` is the
density threshold for a placement. Assigning lower ranks first keeps their
choices when more plants appear. The returned array follows the original input
order. Each supplied mesh uses the same index across detail levels and rendering
paths. Distant stems sent as [shared tree records](engine-live-scenes.md) use
the receiving engine's drawings.

## Checking repetition

Run `npx vitest run src/lib/trees/patches.test.ts`. The tests pin samples from
the source noise field and check neighbours across grid edges, size, turn and
density changes. On a synthetic strip of 140 plants, 61 side views give 738
distinguishable pairs with one shape. With four seeds the helper gives 115
matching pairs. Independent uniform selection would average 184.5.

For the actual trip, run the [scenery survey](michael-forest-survey.md).
It groups the geometry the renderer receives and checks the same sites with
one model per species. Both checks count projected pairs before occlusion.
They cannot tell whether a person notices a repeated plant in the final frame.
