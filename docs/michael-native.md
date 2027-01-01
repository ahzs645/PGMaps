# Checking the Nevada scenery with native TreeGen

PGMaps builds its dryland models with [ProcThreeTree 2.24.0](https://github.com/SamG-Coder/ProcThreeTree/tree/ffd1b960b3c9f81afe7bac006042e3b5f5ddf658). This optional check grows the same named presets and seeds through the C API of [treegen-native](https://github.com/SamG-Coder/treegen-native/tree/6c5558c16d0b433b8cc844e9d5cb91a649b3ac57), which tracks the 2.25.0 catalogue. The native library and its Python binding stay in your local build and checkout. The two projects share the [MIT licence](../public/licenses/treegen/LICENSE-TreeGen.txt), copyright 2026 SamG-Coder and contributors.

**Match by name.** All 2,137 names agree, yet 1,326 numeric IDs differ. For example, Ponderosa Pine is 300 in PGMaps and 280 in native TreeGen. Granite Boulder is 210 and 1511 respectively. The seeds use the PGMaps ID.

## Run the check

From the PGMaps root, with its usual Node dependencies, Python 3, CMake 3.28 or newer and a C++23 compiler, run the following. These commands were tested on Linux with GCC 14. The compiler flag supplies the integer types used in the native project's `pictures.hpp`.

```sh
native=../treegen-native
git clone https://github.com/SamG-Coder/treegen-native.git "$native"
git -C "$native" checkout --detach 6c5558c16d0b433b8cc844e9d5cb91a649b3ac57
out=$(mktemp -d)
cmake -S "$native" -B "$out" -DCMAKE_BUILD_TYPE=Release -DTREEGEN_PBR=OFF -DCMAKE_CXX_FLAGS="-include cstdint"
cmake --build "$out" --parallel 2
ctest --test-dir "$out" --output-on-failure
node --import tsx scripts/michael-simulator/native-check.mjs "$native" "$out/libtreegen.so" > "$out/report.json"
```

The last command accepts an existing clean checkout and its built shared library. It decodes the game's actual pack, checks the catalogue and each variant's seed, and compares nominal heights in metres. Each packed mesh starts at zero and reaches the preset height within one quantization step. Native meshes must have finite coordinates, valid triangles and positive vertical extent. Their raw `nativeSpan` can include projecting foliage. The first Big Sagebrush, for example, spans 1.404 m in the native mesh and uses a nominal height of 1.28 m.

The check covered 32 presets, 65 variants and 37 foliage cutouts. All 37 alpha channels matched within the native test's tolerance. Spiny Saltbush, Mountain Mahogany and Mexican Feather Grass joined the pack after this check and have not been through it. A pixel counts as different if its alpha differs by more than two byte values. A sheet fails if more than one pixel in a thousand differs. The report lists triangle counts for both the native balanced model and the game's reduced detail mesh.

## Compare the original models

For a comparison before the game's mesh reductions, point `TREEGEN_DIR` at the [prepared ProcThreeTree checkout](lidar-change.md#treegen-assets). The native project's own test compares positions, indices, normals, colours, texture coordinates and images. Use a fresh reference directory for each revision because the generator reuses existing files.

```sh
node --input-type=module - "$out/report.json" > "$out/recipes.json" <<'JS'
import { readFileSync } from 'node:fs'
const { models } = JSON.parse(readFileSync(process.argv[2]))
const list = models.map(({ id, name, seed }) => [
  id + '-' + seed, 'plant', { species: name, seed, detail: 'balanced', resolution: 128 },
])
console.log(JSON.stringify(list))
JS
TREEGEN="$TREEGEN_DIR/src" GOLDEN="$out/reference" node "$native/tools/golden.mjs" "list:$out/recipes.json"
"$out/test_treegen" "$out/reference"
```

All 65 recipes passed against 2.24.0. With [ProcThreeTree 2.31.0](https://github.com/SamG-Coder/ProcThreeTree/tree/514ea2f9926d839d377fef7f5620336e8c9c1f63), both Beavertail Cactus seeds (2134 and 2471) differed in geometry and textures. The other 63 passed. The newer JavaScript catalogue also adds 140 entries beyond the native and PGMaps pins.

## Export a model outside the pack

Native TreeGen can grow models for names that PGMaps lists without shipping their meshes. For example, this command wrote a Saguaro with 20,683 vertices and 15,204 triangles. The native sample exports an OBJ with vertex colours and texture coordinates. It leaves the game's pack unchanged.

```sh
"$out/grow" Saguaro "$out/saguaro.obj" seed 2128 detail balanced resolution 128
```
