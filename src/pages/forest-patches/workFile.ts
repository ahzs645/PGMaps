/**
 * A reporting unit's past openings and fires, and the patches they make, worked out ahead of time and
 * kept on a data server (`docs/forestry-patch-scenarios.md`, **Ready-made units**). Reading a unit from
 * DataBC takes minutes, and so does joining thousands of openings; the files hold both answers.
 *
 * Nothing is taken on trust: an answer is used only for the very outlines it was worked out from, by
 * their marks (`outlinePrint`). An opening the plan adds, moves or drops is joined afresh.
 *
 * Shapes are whole numbers, each the step from the one before: 1e-7 of a degree for openings, and
 * centimetres of BC Albers for patches (finer where that would fold a shape over itself). DOM- and network-free.
 */
import GeometryFactory from 'jsts/org/locationtech/jts/geom/GeometryFactory.js'
import GeoJSONReader from 'jsts/org/locationtech/jts/io/GeoJSONReader.js'
import GeoJSONWriter from 'jsts/org/locationtech/jts/io/GeoJSONWriter.js'
import IsValidOp from 'jsts/org/locationtech/jts/operation/valid/IsValidOp.js'
import type { MultiPolygon, Polygon, Position } from 'geojson'
import { PatchWork } from './patchWork'

const factory = new GeometryFactory()

/** Polygons of rings of steps: x, y, x, y… */
export type Packed = number[][][]
export const DEGREES = 1e7
/** Numbers in the smallest ring: three corners and the first again. */
const CLOSED = 8
/** Centimetres first. Rounding can cross a thin shape's own edges; that shape is written finer. */
const SCALES = [100, 10_000, 1_000_000]

/** A ring too thin to keep three corners at this scale is left out, and a polygon with its outline. */
export function pack({ type, coordinates }: Polygon | MultiPolygon, scale: number): Packed {
  return (type === 'Polygon' ? [coordinates] : coordinates).flatMap((polygon) => {
    const [outline, ...holes] = polygon.map((ring) => {
      const steps: number[] = []
      let [px, py] = [0, 0]
      for (const [x, y] of ring) {
        const [i, j] = [Math.round(x * scale), Math.round(y * scale)]
        // A corner that falls on the one before it says nothing.
        if (steps.length && i === px && j === py) continue
        steps.push(i - px, j - py)
        ;[px, py] = [i, j]
      }
      return steps
    })
    return outline.length < CLOSED ? [] : [[outline, ...holes.filter((hole) => hole.length >= CLOSED)]]
  })
}
export function unpack(packed: Packed, scale: number): Polygon | MultiPolygon {
  const coordinates = packed.map((polygon) =>
    polygon.map((steps) => {
      const ring: Position[] = []
      let [x, y] = [0, 0]
      for (let i = 0; i < steps.length; i += 2) ring.push([(x += steps[i]) / scale, (y += steps[i + 1]) / scale])
      return ring
    }),
  )
  return coordinates.length === 1
    ? { type: 'Polygon', coordinates: coordinates[0] }
    : { type: 'MultiPolygon', coordinates }
}

export const WORK_FORMAT = 'pgmaps-unit-patches/v1'
export interface WorkFile {
  format: typeof WORK_FORMAT
  /** The shapes each step made, by the step's own mark (`PatchWork.step`). */
  made: Record<string, [scale: number, shape: Packed][]>
}

/** Writes down every join a calculation makes, for `workFrom` to give back. */
export function recordWork(work: PatchWork): WorkFile {
  const file: WorkFile = { format: WORK_FORMAT, made: {} }
  const writer = new GeoJSONWriter()
  const reader = new GeoJSONReader(factory)
  work.onMade = (key, shapes, from) => {
    // One outline alone takes no working out.
    if (from.length < 2) return
    const written = shapes.map((g) => {
      const shape = writer.write(g) as Polygon | MultiPolygon
      const scale = SCALES.find((scale) => {
        const packed = pack(shape, scale)
        return packed.length > 0 && IsValidOp.isValid(reader.read(unpack(packed, scale)))
      })
      return scale === undefined ? null : ([scale, pack(shape, scale)] as [number, Packed])
    })
    // A step with a shape that cannot be written down is left to be worked out again.
    if (written.every((g) => g !== null)) file.made[key] = written
  }
  return file
}

/** Work that starts from a file's answers. A shape is only read when its step comes up. */
export function workFrom(file: WorkFile): PatchWork {
  if (file?.format !== WORK_FORMAT || !file.made) throw Error('That is not a unit’s patch file.')
  const reader = new GeoJSONReader(factory)
  const made = new Map(Object.entries(file.made))
  return new PatchWork((key) => made.get(key)?.map(([scale, g]) => reader.read(unpack(g, scale))))
}
