import { COLOR_SCALES, NULL_COLOR, getChoroplethColor } from '@pgmaps/geo-toolkit/map/map-styles'
import { censusExtent } from '../../maps/census/variables'

export const censusMissing = { label: 'Suppressed or unavailable', color: NULL_COLOR, noData: true }

/** Variable extents cover the published vector, even when the local map is
 * clipped. Only show a missing-data key when a displayed unit needs it. */
export function censusLegend(values: Array<number | null | undefined>, vector?: Iterable<number | null | undefined>) {
  const { min, max } = censusExtent(vector ?? values)
  const extent = { min, max }
  const valid = values.filter((n): n is number => n != null && Number.isFinite(n))
  const color = (n: number | null | undefined) => getChoroplethColor(n ?? null, min, max)
  const format = (n: number) => n.toLocaleString('en-CA', { maximumFractionDigits: max - min < 0.1 ? 6 : 2 })
  const ends: [string, string] | undefined = !valid.length || min === max ? undefined : [format(min), format(max)]
  const colors = COLOR_SCALES.amber
  const boundary = (i: number) => format(min + ((max - min) * i) / colors.length)
  const bands = !valid.length
    ? []
    : min === max
      ? [{ color: color(min), label: format(min) }]
      : colors.map((color, i) => ({
          color,
          label: (i === 0 ? format(min) : boundary(i)) + (i === colors.length - 1 ? ' – ' : ' – <') + boundary(i + 1),
        }))
  const byColor = new Map(bands.map(({ color }, i) => [color, i]))
  return {
    bands,
    ends,
    extent,
    color,
    hasMissing: valid.length < values.length,
    index: (n: number | null | undefined) => byColor.get(color(n)) ?? -1,
  }
}
