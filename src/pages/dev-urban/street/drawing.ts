import { toDxf, type DxfEntity, type DxfPoint } from '@pgmaps/geo-toolkit/export'
import { layoutStreetBands } from '@pgmaps/geo-toolkit/planning'
import { blockEnd, crossing, networks, type StreetProfile } from './profile'

/** Use the street model's local metre axes, independent of screen zoom and paper scale. */
export function streetDxf(profile: StreetProfile, view: 'plan' | 'section', station: number): string {
  const { width, length, bands, left, right, utilities } = profile
  if (!bands.length) throw Error('Add a street zone before exporting a drawing.')
  if (!Number.isFinite(station) || station < 0 || station > length) throw Error('Choose a cut within the street.')
  const { positions, width: used } = layoutStreetBands(bands, width)
  const extent = Math.max(width, used)
  const entities: DxfEntity[] = []
  const line = (layer: string, a: DxfPoint, b: DxfPoint) => entities.push({ layer, points: [a, b] })
  function strip(layer: string, x0: number, x1: number, start: number, end: number) {
    entities.push({
      layer,
      closed: true,
      points: [
        [x0, start],
        [x1, start],
        [x1, end],
        [x0, end],
      ],
    })
  }

  const plan = view === 'plan'
  if (plan) {
    strip('RIGHT_OF_WAY', 0, width, 0, length)
    line('SECTION_CUT', [0, station], [extent, station])
    const crosswalk = crossing(profile)
    if (crosswalk) strip('CROSSWALK', 0, used, crosswalk.start, crosswalk.end)
  } else {
    // The utility depth is measured down to the centre from road level.
    for (const { kind, fraction, depth } of utilities) {
      entities.push({ layer: 'UTILITY_' + kind, center: [fraction * width, -depth], radius: networks[kind].radius })
    }
  }
  bands.forEach(({ kind, level, blocks }, i) => {
    const { start, end } = positions[i]
    if (plan) {
      strip('ZONE_' + kind, start, end, 0, length)
      for (const block of blocks) strip('BLOCK_' + block.kind, start, end, block.start, blockEnd(block))
    } else {
      const previous = bands[i - 1]?.level ?? 0
      if (level !== previous) line('LEVEL_CHANGE', [start, previous], [start, level])
      const block = blocks.find((b) => b.start <= station && station < blockEnd(b))
      line(block ? 'BLOCK_' + block.kind : 'ZONE_' + kind, [start, level], [end, level])
      if (i === bands.length - 1 && level) line('LEVEL_CHANGE', [end, level], [end, 0])
    }
  })
  // Show only the actual frontage lines. The illustrated building backs are decorative.
  function facade(x: number, floors: number) {
    if (floors) line('FACADE', [x, 0], [x, plan ? length : floors * 3])
  }
  facade(-left.setback, left.floors)
  facade(extent + right.setback, right.floors)
  return toDxf(entities, {
    comments: [
      `Street concept - ${view} - ${profile.name}`,
      `Local metres. X from left edge. Cut at ${station} m. Right-of-way ${width} m. Occupied ${used} m.`,
      plan
        ? 'Y along the street. Plan outlines and cut line.'
        : 'Y above road level. Surface lines and utility sections.',
      'Schematic facades, 3 m per floor. People, vehicles, planting symbols and furnishings omitted.',
    ],
  })
}
