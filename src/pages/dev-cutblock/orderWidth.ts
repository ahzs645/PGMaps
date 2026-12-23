/**
 * Widths across an opening that the wildlife order on a block's ground asks for, from the winter range
 * orders PGMaps has read. Offered as a limit to measure against, never set, and never an answer on
 * whether the order is met: it holds other conditions too.
 *
 * Only the block's outline is sent. DOM-free: `fetch` is passed in.
 */
import type { Surface } from '@pgmaps/geo-toolkit/editing'
import { ringsFilter, shapeParts, wfsPages, type Fetch } from '@/lib/forestry/wfsReads'
import { onMap } from './projection'

export interface WidthOffer {
  metres: number
  /** The order as the province numbers it. */
  order: string
  says: string
}

/** The measures that give a width, by the order's id here and its own numbering. `cover` is metres to the nearest cover. */
export const WIDTHS: { id: string; ref: string; across?: number; cover?: number }[] = [
  { id: 'u-7-002', ref: 'objective 6', across: 250 },
  { id: 'u-7-010', ref: 'GWM 6', across: 250 },
  { id: 'u-7-013', ref: 'objective 6', across: 250 },
  { id: 'omineca-moose-2022', ref: 'GWM 5', cover: 125 },
]
export const readMeasures = async () => (await import('@/lib/legal/wildlifeMeasures')).WILDLIFE_MEASURES

type Range = { number: string; unit: string }
/** The narrowest width asked for by the ranges found. */
export function widthOffer(
  ranges: readonly Range[],
  { orders }: Awaited<ReturnType<typeof readMeasures>>,
): WidthOffer | null {
  const offers = ranges.flatMap(({ number, unit }) =>
    WIDTHS.flatMap(({ id, ref, across, cover }): WidthOffer[] => {
      const order = orders.find((o) => o.id === id && o.covers.includes(number))
      const zones = order?.zones.filter((z) => z.units?.[number]?.includes(unit)).map((z) => z.id) ?? []
      const measure = order?.measures.find((m) => m.ref === ref && m.zones.some((z) => zones.includes(z)))
      if (!measure) return []
      return [
        {
          metres: across ?? cover! * 2,
          order: number.toUpperCase(),
          says:
            measure.says +
            (cover ? ` That is ${cover * 2} m across where the trees left on every side are cover.` : ''),
        },
      ]
    }),
  )
  return offers.sort((a, b) => a.metres - b.metres)[0] ?? null
}

export async function readWidthOffer(block: Surface, fetch: Fetch, signal?: AbortSignal) {
  const found = await wfsPages({
    fetch,
    signal,
    layer: 'pub:WHSE_WILDLIFE_MANAGEMENT.WCP_UNGULATE_WINTER_RANGE_SP',
    filter: ringsFilter(
      'GEOMETRY',
      shapeParts(onMap(block)).map((rings) => rings[0]),
    ),
    propertyName: 'UWR_NUMBER,UWR_UNIT_NUMBER,OBJECTID',
    sortBy: 'OBJECTID',
    cap: 200,
  })
  if (!found.length) return null
  const ranges = found.map(({ properties: p }) => ({
    number: String(p.UWR_NUMBER ?? '').toLowerCase(),
    unit: String(p.UWR_UNIT_NUMBER ?? ''),
  }))
  return widthOffer(ranges, await readMeasures())
}
