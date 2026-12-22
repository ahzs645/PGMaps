/**
 * Adapted from LiDAR Lens (MIT, © 2026 Tim Daw), see NOTICE-LIDAR-LENS.md
 *
 * A landform measurement in plain words: a title, a sentence or two and the figures for tiles. It
 * says what was measured and never what the feature might be: a height model shows a shape, and the
 * same shape can be a spoil heap, a stump mound or a gravel bar.
 *
 * Figures are rounded to what the heights can carry: vertical ones to the source's own step (and no
 * finer than 0.1 m), horizontal ones to about a cell. Free of the DOM so the phone app can use it.
 */
import type { LandformMeasurement, LandformResult } from '@pgmaps/geo-toolkit/terrain/landform'

export interface LandformFigure {
  key: 'height' | 'size' | 'across' | 'area' | 'direction' | 'edge' | 'elevation' | 'slope'
  /** Short, for a narrow card. */
  label: string
  value: string
  /** The label in full, where the short one is not enough. */
  meaning?: string
  note?: string
}

export interface LandformDescription {
  /** What the ground does here, in a few words: "Raised ground". */
  title: string
  /** The measurements as sentences. */
  summary: string
  /** What to know before relying on them; empty for a clean measurement. */
  cautions: string[]
  figures: LandformFigure[]
}

const WINDS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW']
const SIDES = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest']

const numeral = (value: number, digits = 0) =>
  value.toLocaleString('en-CA', { minimumFractionDigits: digits, maximumFractionDigits: digits })

/** A bearing as one of eight sides: 100 is "east". */
export const sideOf = (bearing: number) => SIDES[((Math.round(bearing / 45) % 8) + 8) % 8]

/** A line's two ends as winds, the northern end first: 63 is "ENE–WSW". */
export function axisOf(bearing: number): string {
  const wind = Math.round((((bearing % 180) + 180) % 180) / 22.5) % 8
  // Past east the northern end is the opposite one: 135 is NW–SE, not SE–NW.
  return wind > 4 ? `${WINDS[wind + 8]}–${WINDS[wind]}` : `${WINDS[wind]}–${WINDS[wind + 8]}`
}

/** Metres up or down: tenths under 10 m where the source's step allows, otherwise whole metres. */
export function verticalText(meters: number, stepMeters: number): string {
  if (Math.abs(meters) >= 9.95 || stepMeters > 0.5) return `${numeral(Math.round(meters))} m`
  // A step over 0.2 m cannot back a tenth: say halves.
  return `${numeral(stepMeters > 0.2 ? Math.round(meters * 2) / 2 : meters, 1)} m`
}

/** The next of 1, 2, 5, 10, 20 … at or above a size. */
function roundUnit(meters: number): number {
  let unit = 1
  for (let next = 0; unit < meters; next++) unit *= next % 3 === 1 ? 2.5 : 2
  return unit
}

/** Metres along the ground, to about a cell, and no finer than one part in a hundred. */
function along(meters: number, cellMeters: number): number {
  // The outline runs between cell centres, so it is good to rather less than a whole cell.
  const unit = roundUnit(Math.max(cellMeters / 1.5, meters / 100))
  return Math.max(unit, Math.round(meters / unit) * unit)
}
export const horizontalText = (meters: number, cellMeters: number) => `${numeral(along(meters, cellMeters))} m`

/** Two figures of area: square metres, or hectares from one up. */
export function areaText(squareMeters: number): string {
  const [amount, unit] = squareMeters >= 9950 ? [squareMeters / 10_000, 'ha'] : [squareMeters, 'm²']
  const size = 10 ** (Math.floor(Math.log10(Math.max(amount, 1))) - 1)
  return `${numeral(Math.round(amount / size) * size, size < 1 && unit === 'ha' ? 1 : 0)} ${unit}`
}

function shapeWords(feature: LandformMeasurement): string {
  const times = feature.lengthMeters / Math.max(feature.widthMeters, 1e-6)
  if (times >= 4) return 'long and narrow'
  if (times >= 1.8) return 'elongated'
  // An oval fills its length and width; one with arms or bays leaves much of them empty.
  const oval = (Math.PI / 4) * feature.lengthMeters * feature.widthMeters
  if (feature.areaSquareMeters < 0.8 * oval) return 'uneven in outline'
  return times >= 1.25 ? 'oval' : 'roughly circular'
}

const edgeWords = (degrees: number) =>
  degrees >= 20 ? 'steep' : degrees >= 9 ? 'moderately steep' : degrees >= 4 ? 'gentle' : 'very gentle'

function groundWords(slopeDegrees: number, aspectDegrees: number | null): string {
  if (aspectDegrees === null || slopeDegrees < 1) return 'nearly level ground'
  return `ground sloping ${numeral(slopeDegrees)}° down to the ${sideOf(aspectDegrees)}`
}

/** The words and figures for a measurement. */
export function describeLandform(result: LandformResult): LandformDescription {
  if (result.status === 'no-data')
    return {
      title: 'No heights here',
      summary: 'The elevation data has a gap at this point, or does not reach it.',
      cautions: [],
      figures: [],
    }
  const { ground } = result
  const step = ground.verticalStepMeters
  const around: LandformFigure[] = [
    {
      key: 'elevation',
      label: 'Elevation',
      meaning: 'Elevation at the point',
      value: verticalText(ground.elevationMeters, step),
    },
    {
      key: 'slope',
      label: 'Ground slope',
      meaning: 'Slope of the ground round about',
      value: `${numeral(ground.slopeDegrees)}°`,
      note: ground.aspectDegrees === null || ground.slopeDegrees < 1 ? 'level' : `to ${sideOf(ground.aspectDegrees)}`,
    },
  ]
  const setting = groundWords(ground.slopeDegrees, ground.aspectDegrees)
  // Rounded up: the promise is that nothing larger was passed over for want of precision.
  const floor = verticalText(Math.ceil(ground.minimumReliefMeters * 10 - 1e-6) / 10, step)

  if (result.status === 'none')
    return {
      title: 'Nothing stands out',
      summary: `No raised or sunken feature shows at this point, on ${setting}. Relief under about ${floor} is too slight for this data to show.`,
      cautions: [],
      figures: around,
    }

  const { feature } = result
  const cell = ground.cellSizeMeters
  const raised = feature.form === 'raised'
  const height = verticalText(feature.heightMeters, step)
  const length = along(feature.lengthMeters, cell),
    width = along(feature.widthMeters, cell)
  const least = feature.cutBy ? 'at least ' : ''
  const shape = shapeWords(feature)
  const round = shape === 'roughly circular'
  const size = round
    ? `${horizontalText(feature.equivalentDiameterMeters, cell)} across`
    : `${numeral(length)} m long and ${numeral(width)} m wide`
  const axis = feature.orientationDegrees === null || round ? null : axisOf(feature.orientationDegrees)

  const sentences = [
    `${raised ? 'Stands' : 'Lies'} ${least}${height} ${raised ? 'above' : 'below'} the ground just outside it. ` +
      `${capital(shape)}, ${least}${size}${axis ? `, lying ${axis}` : ''}.`,
    `Its edges are ${edgeWords(feature.edgeSlopeDegrees)} (${numeral(feature.edgeSlopeDegrees)}°), on ${setting}.`,
  ]
  if (feature.surround) {
    const { kind, heightMeters, shareOfSides } = feature.surround
    sentences.push(
      `${kind === 'bank' ? 'Higher' : 'Lower'} ground runs round ${shareOfSides > 0.95 ? 'all' : 'most'} of it, ` +
        `about ${verticalText(heightMeters, step)} ${kind === 'bank' ? 'up' : 'down'}.`,
    )
  }
  if (feature.openShare >= 0.2)
    sentences.push(
      `About ${numeral(Math.round(feature.openShare * 10) * 10)}% of the area inside the outline is back at ground level.`,
    )

  const cautions: string[] = []
  if (feature.step)
    cautions.push(
      `The ground is about ${verticalText(feature.step.heightMeters, step)} higher to the ` +
        `${sideOf(feature.step.higherSideDegrees)}, so this may be the edge of a step rather than ` +
        `${raised ? 'a mound' : 'a hollow'} on its own.`,
    )
  if (feature.cutBy)
    cautions.push(
      feature.cutBy === 'window'
        ? 'It runs past the ground that was read, so its size is the least it can be.'
        : 'It runs into a gap in the data, so its size is the least it can be.',
    )
  if (feature.heightMeters < 2 * ground.minimumReliefMeters)
    cautions.push(`It is close to the least this data can show (about ${floor}).`)
  if (feature.widthMeters < 6 * cell)
    cautions.push(`It is only about ${Math.max(1, Math.round(feature.widthMeters / cell))} cells wide.`)

  const atLeast = feature.cutBy ? '≥ ' : ''
  return {
    title: feature.step ? 'A step in the ground' : raised ? 'Raised ground' : 'Sunken ground',
    summary: sentences.join(' '),
    cautions,
    figures: [
      { key: 'height', label: raised ? 'Height' : 'Depth', value: atLeast + height },
      {
        key: 'size',
        label: 'Size',
        meaning: 'Length × width',
        value: `${atLeast}${numeral(length)} × ${numeral(width)} m`,
      },
      {
        key: 'across',
        label: 'As a circle',
        meaning: 'Diameter of a circle of the same area',
        value: atLeast + horizontalText(feature.equivalentDiameterMeters, cell),
      },
      { key: 'area', label: 'Area', value: atLeast + areaText(feature.areaSquareMeters) },
      // A round or shapeless feature has no direction worth giving.
      ...(axis
        ? [
            {
              key: 'direction' as const,
              label: 'Lies',
              meaning: 'Direction of its longest axis',
              value: axis,
              note: `${numeral(Math.round(feature.orientationDegrees! / 5) * 5)}°`,
            },
          ]
        : []),
      {
        key: 'edge',
        label: 'Edge',
        meaning: 'Slope of its steepest tenth',
        value: `${numeral(feature.edgeSlopeDegrees)}°`,
      },
      ...around,
    ],
  }
}

const capital = (text: string) => text[0].toUpperCase() + text.slice(1)
