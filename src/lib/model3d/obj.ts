/**
 * Wavefront OBJ from a `Model3d`, with its colours in a material library (`.mtl`). One object
 * (`o`) per part, Y up as OBJ readers assume, metres, positions to the millimetre. The `.obj` names
 * its `.mtl` (`mtllib`), and readers look for it beside the `.obj`: the two files travel together
 * (`writeModel` returns both). Without the `.mtl` the shapes and names still open, uncoloured.
 *
 * A part's attributes and the model's notes go in as comments, which OBJ readers skip: the file has
 * nowhere else to keep them. A part's picture is left out, with a comment saying so. A part without normals is written `s off`, so it opens flat-shaded.
 *
 * Adapted from GeoLibre's `encodeObj` (`apps/geolibre-desktop/src/lib/extrusion-model.ts`, MIT):
 * Y-up rotation and safe object names. The material library stands in for vertex colours (SketchUp and
 * most CAD readers ignore those). The text itself is the toolkit's (`toWavefrontObj`), as is every OBJ here.
 *
 * No DOM or network access.
 */
import { toObjMaterials, toWavefrontObj, type ObjMaterial, type ObjObject } from '@pgmaps/geo-toolkit/export/obj'
import {
  checkPart,
  drawableParts,
  originDescription,
  pictureNotes,
  orient,
  type MeshPart,
  type Model3d,
  type UpAxis,
} from './model'

/** x, y, z triples turned to the file's up axis. */
function oriented(values: MeshPart['positions'], upAxis: UpAxis) {
  const out = new Float64Array(values.length)
  for (let i = 0; i < values.length; i += 3) out.set(orient(upAxis, values[i], values[i + 1], values[i + 2]), i)
  return out
}

/**
 * The `.obj` and `.mtl` texts of a model. `mtlFileName` is what the `.obj` names in `mtllib`, so it
 * must be the name the `.mtl` is saved under. Throws when no part has a triangle.
 */
export function writeObj(model: Model3d, mtlFileName: string, upAxis: UpAxis = 'Y'): { obj: string; mtl: string } {
  const { parts, empty } = drawableParts(model)
  if (!parts.length) throw Error(`${model.name} has no triangles to write.`)
  for (const part of parts) checkPart(part)

  const materials = new Map<string, ObjMaterial>()
  function* objects(): Generator<ObjObject> {
    for (const { name, color, opacity = 1, positions, indices, normals, attributes = {} } of parts) {
      const key = [...color, opacity].map((value) => value.toFixed(4)).join(' ')
      const material = materials.get(key) ?? { name: `colour_${materials.size + 1}`, color, opacity }
      materials.set(key, material)
      yield {
        name,
        comments: Object.entries(attributes).map(([field, value]) => `${field}: ${String(value)}`),
        material: material.name,
        mesh: {
          positions: oriented(positions, upAxis),
          indices,
          normals: normals && oriented(normals, upAxis),
        },
      }
    }
  }
  const obj = toWavefrontObj(objects(), {
    precision: 3,
    materialLibrary: mtlFileName,
    comments: [
      model.name,
      upAxis === 'Z'
        ? 'Exported by PGMaps. Units: metres, Z up (x east, y north, z up).'
        : 'Exported by PGMaps. Units: metres, Y up (x east, y up, z south).',
      originDescription(model.origin),
      ...model.notes,
      ...(empty.length ? [`Left out with no triangles: ${empty.join(', ')}.`] : []),
      ...pictureNotes(parts),
    ],
  })
  const mtl = toObjMaterials(materials.values(), { comments: [`Materials for ${model.name}. Colours are sRGB.`] })
  return { obj, mtl }
}
