# Checking the scenery on the Nevada drive

Run the survey from the PGMaps root with Node 22.12 or newer and PGMaps' usual dependencies installed. Give it a clean local checkout of [ForestRules](https://github.com/SamG-Coder/ForestRules/tree/b19de935cdd2b0e3091117e7548c97945d046957). The script checks the revision and tracked files before importing its measurement functions. The game ships no ForestRules code. The checkout retains its [MIT licence](https://github.com/SamG-Coder/ForestRules/blob/b19de935cdd2b0e3091117e7548c97945d046957/LICENSE) and [EnglandRPG attribution](https://github.com/SamG-Coder/ForestRules/blob/b19de935cdd2b0e3091117e7548c97945d046957/licenses/EnglandRPG.txt).

```sh
git clone https://github.com/SamG-Coder/ForestRules.git ../ForestRules
git -C ../ForestRules checkout --detach b19de935cdd2b0e3091117e7548c97945d046957
export FOREST_RULES_DIR=../ForestRules
node --test scripts/michael-simulator/survey.test.mjs
node --import tsx scripts/michael-simulator/survey.mjs > /tmp/michael-survey.json
```

The survey builds each drivable stage at the default **Natural** setting using the game's terrain, scenery and packed TreeGen meshes. It runs without a browser or network connection. The workshop has no driving distance. For each stage, `s` is metres along the simulated track and `x` is the local horizontal coordinate in metres. These are drawing coordinates.

## Results for the Natural setting

The survey matched 236,473 scenery placements across both renderers including the stage margins. Of those, 2,628 travel through the live tree record. It checked 192,671 bases on the drivable corridor. All four counts for floating, fully buried, paved and in-lane objects were zero under the thresholds below.

Across 2,552 views, the seeded variants produced 112,954 matching pairs. The same positions with one model per species produced 497,017. The film shows brush shoulder to shoulder across whole hillsides. Matching that density took about three times as many plants, so more of them repeat in one view. Saltbush and sagebrush account for most of the pairs. A pair can appear in several views. These counts describe repeated geometry before occlusion.

## Checking the camps

The first stage (`basin`) includes the wooded approach to [Canyon camp at 04:19](/dev/michael-simulator?t=259). It sends 152 distant trees through the shared record. The next stage (`canyon`) carries the woodland past the loose wheel. [Juniper camp at 06:48](/dev/michael-simulator?t=408) is on the `mud` stage. The species mix and patch boundaries are illustrative estimates based on the visible cover. See the [camp evidence](michael-simulator.md#how-to-read-the-camps) for location uncertainty.

Run `npx vitest run src/pages/dev-michael-simulator/habitat.test.ts` to check clearance at all ten camps at the highest density. The tests also check the wooded approaches, grass beyond the hot spring, bare salt crust and open desert camps. The tests use a flat surface to isolate placement rules. The survey above checks terrain contact separately.

## Reading the report

Start with `totals`, then use `bySpecies` to see which plants account for the most repeated pairs. The stage `reports` identify where to look.

- **Contact with the road and banks.** Each of the `bases` between the start and end of the stage gets a vertical ray cast against the indexed corridor. The test is independent of the placement sampler. A model counts as `high` if the bottom of its bounding box is more than 5 cm above the surface at its origin, and `buried` if even its top is below that surface. On slopes, the footprint can touch higher or lower ground away from the origin. The report gives the largest positive gap and its location.
- **Clearance.** `paved` counts bases on the forecourt mask above 90% pavement. `inLane` counts bases inside the mower's normal driving band, which ends 45 cm inside the road edge. Loose gravel in the tracks gets a contact check and is excluded from `inLane`. Deliberate course obstacles and pickups are separate from this scenery.
- **Terrain.** ForestRules' `measure` reports the steepest triangle and the sharpest angle between neighbouring faces on the road. The coordinates mark a face centre or shared edge midpoint. Review peaks against their context, including the winch trench and the graded shoulders at stops.
- **Repetition.** ForestRules' `scoreViews` checks trees and shrubs every 10 m from the stage start. The four directions follow the road and face right, back and left. For example, `70-east` looks right 70 m along the stage. The probes use a 48° vertical field of view at 16:9 and 1–13 m of forward depth. The report compares `projectedPairs` with `singleModelPairs` at exactly the same positions, scales and turns. The first groups matching species and detail geometry, the second groups by species alone. A pair may occur in several views. These are candidates for visual inspection before occlusion. The peak identifies a view and a pair to inspect there.
- **Renderer inputs.** `matched` includes the margins beyond each stage. Each full-detail base must correspond to one live mesh placement or one of the `liveTrees` from the shared tree record. The check compares positions in the same frame at the precision of the instance transforms. It stops on duplicate, missing or moved bases. It does not compare lighting or rendered pixels.
