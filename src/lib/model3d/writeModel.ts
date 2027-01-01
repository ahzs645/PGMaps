/**
 * One call from a `Model3d` to the files a person saves: `.glb` (one file), `.obj` with its `.mtl`
 * (two files, which must sit side by side), or `.stl` (one file), with notes saying what the model
 * is and what the chosen format cannot carry.
 *
 * No DOM or network access.
 */
import { writeGlb } from './glb'
import { fileBaseName, drawableParts, originDescription, pictureNotes, type Model3d, type ModelFormat } from './model'
import { writeObj } from './obj'
import { writeStl, type StlOptions } from './stl'

export interface ModelFile {
  name: string
  bytes: Uint8Array
  mime: string
}

export interface ModelExport {
  format: ModelFormat
  /**
   * The files to save. One for `glb` and `stl`; for `obj` the `.obj` first and its `.mtl` second,
   * which the `.obj` names and readers look for in the same folder (save both, or zip them).
   */
  files: ModelFile[]
  /** The main file's extension, with its dot. */
  extension: string
  /** The main file's media type. */
  mime: string
  /** The model's own notes, then what this format leaves out. */
  notes: string[]
}

export const MODEL_FORMATS: Record<ModelFormat, { extension: string; mime: string; label: string }> = {
  glb: { extension: '.glb', mime: 'model/gltf-binary', label: 'glTF binary (.glb)' },
  obj: { extension: '.obj', mime: 'model/obj', label: 'Wavefront OBJ (.obj + .mtl)' },
  stl: { extension: '.stl', mime: 'model/stl', label: 'STL (.stl)' },
}

function formatNote(format: ModelFormat, { printScale, upAxis }: StlOptions) {
  if (format === 'glb')
    return 'The glTF model uses Y up and metres. Each part is a named node with attributes in extras. The root extras include the origin and these notes.'
  if (format === 'obj')
    return `The OBJ uses ${upAxis ?? 'Y'} up and metres. Each part is a named object. Keep the .mtl beside the .obj for colours. Attributes and notes appear as comments.`
  const units = printScale ? `millimetres of a print at 1:${printScale.toLocaleString('en-CA')}` : 'metres'
  return `The STL uses ${upAxis ?? 'Z'} up and ${units}. It contains one mesh with no colours, names or attributes. The origin may be shortened to fit the 80-byte header.`
}

/**
 * Writes a model in one format. `fileBase` names the files (default: the model's name, made safe).
 * `printScale` (N of 1:N) writes an STL in millimetres of the print; the other formats stay in metres.
 */
export function writeModel(
  model: Model3d,
  format: ModelFormat,
  fileBase = fileBaseName(model.name),
  options: StlOptions = {},
): ModelExport {
  const { extension, mime } = MODEL_FORMATS[format]
  const base = fileBaseName(fileBase)
  const { parts, empty } = drawableParts(model)
  const notes = [
    ...model.notes,
    originDescription(model.origin),
    formatNote(format, options),
    ...(format === 'glb' ? [] : pictureNotes(parts)),
    ...(empty.length ? [`Left out with no triangles: ${empty.join(', ')}.`] : []),
  ]
  const encoder = new TextEncoder()
  const files: ModelFile[] =
    format === 'glb'
      ? [{ name: `${base}.glb`, bytes: writeGlb(model), mime }]
      : format === 'stl'
        ? [{ name: `${base}.stl`, bytes: writeStl(model, options), mime }]
        : (() => {
            const { obj, mtl } = writeObj(model, `${base}.mtl`, options.upAxis)
            return [
              { name: `${base}.obj`, bytes: encoder.encode(obj), mime },
              { name: `${base}.mtl`, bytes: encoder.encode(mtl), mime: 'model/mtl' },
            ]
          })()
  return { format, files, extension, mime, notes }
}
