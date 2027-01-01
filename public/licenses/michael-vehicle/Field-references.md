# Riding mower references

## Reused geometry

[Plastic Jerrycan](https://polyhaven.com/a/plastic_jerrycan) by Ulan Cabanilla,
published by [Poly Haven](https://polyhaven.com/license) under
[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).

The simulator uses its body and cap for Ed’s two red cans and Michael’s spare.
The conversion welds split vertices, reduces the model from 7,348 triangles
to 488, centres it at the base and quantises the coordinates. Each mounting
uses its own dimensions and vertex colours. The source textures are omitted.

To reproduce the part with the project’s Node dependencies installed, save the
[geometry buffer](https://dl.polyhaven.org/file/ph-assets/Models/gltf/8k/plastic_jerrycan/plastic_jerrycan.bin)
listed in the [glTF manifest](https://api.polyhaven.com/files/plastic_jerrycan)
outside the repository. Run
`node scripts/michael-simulator/vehicle/can.mjs /path/to/plastic_jerrycan.bin`
from the PGMaps root. The converter verifies the source digest, both openings
in the handle and the closed, outward-facing surfaces before writing
`src/pages/dev-michael-simulator/scene/vehicle/can.generated.ts`.

## Visual and dimensional references

The mower bodies, controls, wheels and racks are original meshes. The
following references informed their proportions. No film frames, manual
illustrations or manufacturer models are included.

- The red tractor resembles a [Honda Harmony H2013](https://www.tractordata.com/lawn-tractors/000/6/7/676-honda-h2013-photos.html).
  The [owner’s manual](https://cdn.powerequipment.honda.com/pe/pdf/manuals/31771700.pdf)
  gives a 1.135 m wheelbase and 13-inch front tyres. The visible controls
  suggest the geared variant. The exact trim is uncertain.
- The [GB1000 grass catcher](https://cdn.powerequipment.honda.com/pe/pdf/manuals/31GB1010.pdf)
  informed the paired fabric bags, ribbed cover, side chute and bracket.
- The green tractor carries a 160 marking. The
  [John Deere 160 dimensions](https://www.tractordata.com/lawn-tractors/000/0/1/14-john-deere-160-dimensions.html)
  give a 1.13 m wheelbase and 15-inch front tyres.

The riders’ modifications include enlarged rear tyres, winches, removed
cutting decks and extra luggage. Their dimensions and the broken supports
are estimates from the supplied footage.
