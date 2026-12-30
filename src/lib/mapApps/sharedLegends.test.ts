import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { legendSections, sectionedLegend } from './legend'
import { heatLegend, crashTypes, densityScale, winterRangeKey } from './thematicLegends'
import { heatLayers } from './heatLegend'
import { SURFACE_SCALE } from '@/maps/pgdata/surfaceTemperature'
import { ICBC_CRASH_TYPE_LEGEND, icbcDensity } from '@/maps/pgdata/icbcData'
import { WINTER_RANGE_SOURCE_COLOR } from '@/maps/pgdata/warsData'
import { skiLegend, ratingLabel, AREA_LABELS, type SkiHill } from '@/pages/dev-ski-hills/skiHill'

it('drops empty headings and uses the same ordered entries for the strip and expanded legend', () => {
  const forest = { label: 'Forest', color: 'green', group: 'Land' }
  const stream = { label: 'Stream', color: 'blue', group: 'Water' }
  const river = { ...stream, label: 'River' }
  const entries = [forest, stream, river]
  const groups = legendSections(entries)
  expect(groups.map((s) => s.title)).toEqual(['Land', 'Water'])
  const empty = { title: 'Nothing here', entries: [] }
  const key = sectionedLegend('Terrain', [empty, ...groups])
  expect(legendSections([], key.sections)).toEqual(groups)
  expect(key.bins).toEqual(entries)
  expect(legendSections([{ label: 'No value', color: 'grey' }])[0].title).toBe('')
})
it('keys only the visible temperature scale and uses the actual heat and crash colours', () => {
  expect(heatLegend(false).bins.map((e) => e.layer)).toEqual(heatLayers.map((e) => e.id))
  expect(heatLegend(true).sections[1].entries.map((e) => e.color)).toEqual(SURFACE_SCALE.map((s) => s.color))
  expect(crashTypes.entries.map((e) => e.color)).toEqual(ICBC_CRASH_TYPE_LEGEND.map((e) => e.color))
  expect(densityScale('crashes', icbcDensity.colorRamp).colors).toEqual(
    icbcDensity.colorRamp.filter(([n]) => n > 0).map(([, color]) => color),
  )
  for (const { color } of winterRangeKey.entries) expect(WINTER_RANGE_SOURCE_COLOR).toContain(color)
})
it.each(['hart', 'revelstoke'])('keys only the mapped difficulties, areas and route at %s', (id) => {
  const hill = JSON.parse(readFileSync('src/pages/dev-ski-hills/data/' + id + '.json', 'utf8')) as SkiHill
  const [runs, features] = skiLegend(hill, false)
  const labels = features.entries.map((e) => e.label)
  expect(new Set(runs.entries.map((e) => e.label))).toEqual(
    new Set(hill.runs.flatMap((r) => r.parts.map((p) => ratingLabel(p.rating)))),
  )
  for (const [kind, label] of Object.entries(AREA_LABELS))
    expect(labels.includes(label)).toBe(hill.areas.some((a) => a.kind === kind))
  expect(labels).toContain('Lift')
  expect(labels).not.toContain('Planned route')
  expect(labels).not.toContain('Lamp post')
  expect(skiLegend(hill, false, true)[1].entries.some((e) => e.label === 'Lamp post')).toBe(!!hill.floodlights)
  expect(skiLegend(hill, true)[1].entries.filter((e) => e.label === 'Planned route')).toHaveLength(1)
  expect(labels.some((label) => label.startsWith('Closed'))).toBe(false)
  expect(skiLegend(hill, false, false, '16 Dec 2026')[1].entries).toContainEqual(
    expect.objectContaining({ label: 'Closed on 16 Dec 2026', symbol: 'no-go' }),
  )
})
