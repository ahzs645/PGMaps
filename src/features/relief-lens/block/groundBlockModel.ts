/**
 * The block of ground under the lens as a model a person can save: a glTF with the picture draped on
 * it, an OBJ, or an STL at a print scale. The shape is the toolkit's `groundBlock`; the writers are
 * `src/lib/model3d`.
 *
 * No DOM, three.js or network access: the caller passes the drape as an encoded picture.
 */
import type { GroundWindow } from '@pgmaps/geo-toolkit/terrain/dem-grid'
import { groundBlock, type GroundBlock, type GroundBlockOptions } from '@pgmaps/geo-toolkit/terrain/ground-block'
import { hexColor, type MeshTexture, type Model3d } from '@/lib/model3d/model'
import { writeModel, type ModelExport } from '@/lib/model3d/writeModel'

/** The block's own colours where no picture covers it: pale clay on top, brown earth on the sides. */
export const BLOCK_COLORS = { ground: '#d8d2c4', sides: '#8d7b66' } as const

export interface GroundBlockModelOptions extends GroundBlockOptions {
  /** Names the model and its file. */
  name: string
  /** A north-up picture of the whole window, encoded. `unlit` for one that already has its own shading. */
  drape?: Pick<MeshTexture, 'image' | 'mime' | 'unlit'>
  /** Whose elevations these are, in plain text: printed in the file. */
  attribution?: string
  /** What `GroundWindow`'s elevations are measured from, when known. */
  verticalDatum?: string
}

const number = (value: number, digits = 1) => value.toLocaleString('en-CA', { maximumFractionDigits: digits })

/** The block as a model, or null where the window has no ground to lift out. */
export function groundBlockModel(
  window: GroundWindow,
  options: GroundBlockModelOptions,
): { model: Model3d; block: GroundBlock } | null {
  const { name, drape, attribution, verticalDatum, ...cut } = options
  const block = groundBlock(window, cut)
  if (!block) return null
  const { top, sides, exaggeration, minElevation, maxElevation, baseElevation, filledShare } = block
  const facts = {
    lowest_m: Number(minElevation.toFixed(2)),
    highest_m: Number(maxElevation.toFixed(2)),
    vertical_exaggeration: exaggeration,
    spacing_m: Number(block.stepMeters.toFixed(3)),
  }
  const model: Model3d = {
    name,
    parts: [
      {
        name: 'Ground',
        positions: top.positions,
        indices: top.indices,
        normals: top.normals,
        color: hexColor(BLOCK_COLORS.ground),
        attributes: facts,
        ...(drape ? { texture: { ...drape, uvs: top.uvs } } : {}),
      },
      {
        name: 'Sides and base',
        positions: sides.positions,
        indices: sides.indices,
        normals: sides.normals,
        color: hexColor(BLOCK_COLORS.sides),
      },
    ],
    origin: {
      kind: 'lonlat',
      longitude: window.center[0],
      latitude: window.center[1],
      elevation: Number(baseElevation.toFixed(3)),
      ...(verticalDatum ? { verticalDatum } : {}),
    },
    notes: [
      `A ${block.shape} block of ground ${number(2 * block.radiusMeters, 0)} m across, ` +
        `${number(minElevation)} to ${number(maxElevation)} m in elevation, with a point every ${number(block.stepMeters, 2)} m.`,
      exaggeration === 1
        ? 'Heights are true to the ground.'
        : `Heights are drawn ${number(exaggeration, 2)} times their own: divide z by ${number(exaggeration, 2)} before adding the origin's elevation.`,
      ...(filledShare > 0
        ? [
            `${filledShare < 0.001 ? 'Under 0.1' : number(filledShare * 100)}% had no elevation and was filled in from the ground round it.`,
          ]
        : []),
      ...(attribution ? [`Elevations: ${attribution}.`] : []),
    ],
  }
  return { model, block }
}

/** Ratios people print terrain at, 1:N. */
export const PRINT_SCALES = [
  50, 100, 200, 250, 500, 750, 1000, 1250, 1500, 2000, 2500, 4000, 5000, 7500, 10_000, 15_000, 20_000, 25_000, 50_000,
  75_000, 100_000,
] as const
/** What a common home printer holds, with room round the edge, millimetres. */
export const PRINT_BED_MM = 210
/** Narrower than this and most ground has no detail left, millimetres. */
const SMALLEST_PRINT_MM = 50
/** Ground kept under the lowest point, so the print has a floor that holds together, millimetres. */
const PRINT_FLOOR_MM = 3
/** Points closer than this on the print are lost in a nozzle's width and only make the file bigger. */
const PRINT_POINT_MM = 0.1

/** The width of a print, millimetres. */
export const printWidthMm = (widthMeters: number, printScale: number) => (widthMeters * 1000) / printScale

/** Scales that make a block this wide a print between 50 mm and a common bed's width, the largest print first. */
export function printScalesFor(widthMeters: number): number[] {
  const fits = PRINT_SCALES.filter((scale) => {
    const mm = printWidthMm(widthMeters, scale)
    return mm <= PRINT_BED_MM && mm >= SMALLEST_PRINT_MM
  })
  // Wider or narrower than every ratio on the list: a round one that fits.
  if (fits.length) return fits
  const exact = (widthMeters * 1000) / PRINT_BED_MM
  const round = 10 ** Math.floor(Math.log10(exact))
  return [Math.max(1, Math.ceil(exact / round) * round)]
}

export interface GroundBlockPrint {
  file: ModelExport
  printScale: number
  /** The printed size, millimetres: west to east, south to north, base to top. */
  sizeMm: readonly [number, number, number]
}

/**
 * An STL of the block at 1:`printScale`, in millimetres: one closed solid on a floor thick enough to
 * print, with no points finer than a printer can draw. Null where there is no ground.
 */
export function groundBlockPrint(
  window: GroundWindow,
  options: Omit<GroundBlockModelOptions, 'baseDepthMeters' | 'drape'> & { printScale: number },
): GroundBlockPrint | null {
  const { printScale, ...rest } = options
  const metres = printScale / 1000
  const made = groundBlockModel(window, {
    ...rest,
    stepMeters: Math.max(rest.stepMeters ?? 0, PRINT_POINT_MM * metres),
    baseDepthMeters: (PRINT_FLOOR_MM * metres) / (rest.exaggeration ?? 1),
  })
  if (!made) return null
  const { model, block } = made
  const width = printWidthMm(2 * block.radiusMeters, printScale)
  const height = ((block.maxElevation - block.baseElevation) * block.exaggeration) / metres
  return {
    file: writeModel(model, 'stl', `${model.name}-1-${printScale}`, { printScale }),
    printScale,
    sizeMm: [width, width, height],
  }
}
