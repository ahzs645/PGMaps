/** Reads a solved COLMAP model (`cameras.bin`, `images.bin`) into what the splat's page starts from. */
import { TextDecoder } from 'node:util'

/** How many numbers each COLMAP camera model has, by its number, and whether the first two are its focal lengths. */
const MODELS = [
  { numbers: 3 }, // SIMPLE_PINHOLE
  { numbers: 4, two: true }, // PINHOLE
  { numbers: 4 }, // SIMPLE_RADIAL
  { numbers: 5 }, // RADIAL
  { numbers: 8, two: true }, // OPENCV
  { numbers: 8, two: true }, // OPENCV_FISHEYE
  { numbers: 12, two: true }, // FULL_OPENCV
  { numbers: 5, two: true }, // FOV
  { numbers: 4 }, // SIMPLE_RADIAL_FISHEYE
  { numbers: 5 }, // RADIAL_FISHEYE
  { numbers: 12, two: true }, // THIN_PRISM_FISHEYE
]
const reader = (bytes) => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let at = 0
  const step = (size) => (at += size) - size
  return {
    int: () => view.getInt32(step(4), true),
    long: () => Number(view.getBigUint64(step(8), true)),
    number: () => view.getFloat64(step(8), true),
    skip: step,
    text() {
      const end = bytes.indexOf(0, at)
      const said = new TextDecoder().decode(bytes.subarray(at, end))
      at = end + 1
      return said
    },
  }
}
// Plus 0, so that none is minus 0.
const round = (value, digits) => Number(value.toFixed(digits)) + 0

/** Where each photo was taken from, and which way is ahead and down there, in the order of their names. */
export function shotsOf(cameraBytes, imageBytes) {
  const lenses = new Map()
  const cameras = reader(cameraBytes)
  for (let left = cameras.long(); left > 0; left--) {
    const [id, kind, width, height] = [cameras.int(), cameras.int(), cameras.long(), cameras.long()]
    const model = MODELS[kind]
    if (!model) throw Error(`The camera model ${kind} is not known.`)
    const numbers = Array.from({ length: model.numbers }, cameras.number)
    lenses.set(id, { focal: numbers[model.two ? 1 : 0] / height, wide: width / height })
  }
  const shots = []
  const images = reader(imageBytes)
  for (let left = images.long(); left > 0; left--) {
    images.int()
    const [w, x, y, z, ...shift] = Array.from({ length: 7 }, images.number)
    const lens = lenses.get(images.int())
    const name = images.text()
    images.skip(24 * images.long())
    // The rows of the turn from the world to the camera are the camera's right, down and ahead.
    const rows = [
      [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)],
      [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)],
      [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)],
    ]
    const at = [0, 1, 2].map((k) => round(-rows.reduce((sum, row, r) => sum + row[k] * shift[r], 0), 4))
    const [, down, ahead] = rows.map((row) => row.map((value) => round(value, 5)))
    shots.push({ name, at, ahead, down, ...lens })
  }
  return shots.sort((a, b) => (a.name < b.name ? -1 : 1))
}
