import { describe, expect, it } from 'vitest'
import { miniAppFeature, type MiniAppManifest } from './miniApp'
import { miniMapHits, tapSelection, trailChooser, type MapSelection } from './miniMapSelection'
import { miniMapRowDetails, miniMapSearchRow, searchMiniMap } from './miniMapIndex'
import { miniMapRatingColour } from './miniMapStyle'
import { parseTrailDetails, tileTrailDetails, trailHit, trailSummary } from './trailDetails'
import { rateTrail } from './trailRatings'

describe('Mini map trail selection', () => {
  const at = [-122.83, 53.89]
  const trail = JSON.stringify({
    at,
    relative: true,
    profile: [5, 3, 8],
    distance: 570,
    climb: 12,
    descent: 7,
    seconds: 732,
    grade: 0.9,
  })
  const line = { properties: { name: 'Lake', trail: JSON.stringify({ at }) } }
  const recorded = { properties: { name: 'Lake', trail } }
  it('prefers a profile on a duplicate but respects a different crossing trail or point', () => {
    const other = { properties: { name: 'Creek', trail } }
    const point = { properties: { name: 'Lake' } }
    expect(trailHit([line, recorded])).toBe(recorded)
    expect(trailHit([line, other])).toBe(line)
    expect(trailHit([point, recorded])).toBe(point)
    expect(trailHit([])).toBeUndefined()
  })
  it('cycles distinct visible records even when the tile or highlight order changes', () => {
    const manifest: MiniAppManifest = {
      format: 'pgmaps-minimap-v2',
      id: 'test',
      title: 'Example',
      description: '',
      attribution: 'Example',
      bounds: [-123, 53, -122, 54],
      layers: ['overview', 'tracks', 'crossing'].map((id) => ({
        id,
        label: id,
        geometry: 'line',
        color: '#123456',
        count: 1,
        visible: true,
      })),
    }
    const overview = { id: 1, sourceLayer: 'overview', ...line }
    const track = { id: '2', properties: { ...recorded.properties, layer_id: 'tracks' } }
    const crossing = { id: 3, sourceLayer: 'crossing', properties: { name: 'Creek', trail } }
    const point = { id: 4, properties: { name: 'Start' } }
    const items = miniMapHits([overview, track, crossing, point, { ...track, id: 2 }, overview], manifest)
    expect(items.map((row) => row.id)).toEqual([2, 1, 3])
    expect(miniMapHits([point, track], manifest).map((row) => row.name)).toEqual(['Start'])
    const first = tapSelection(undefined, items)!
    const second = tapSelection({ ...first, reversed: true }, [...items].reverse())!
    expect(second.items[second.index].id).toEqual(1)
    expect(second.reversed).toBeUndefined()
    expect(tapSelection(second, items)?.index).toBe(2)
    expect(tapSelection({ ...first, index: 2 }, items)?.index).toBe(0)
    expect(tapSelection(second, items.slice(1))?.index).toBe(0)
    expect(tapSelection(second, [])).toBeUndefined()
    let chosen: MapSelection | undefined
    const choose = (value: MapSelection) => {
      chosen = value
    }
    const menu = trailChooser(first, manifest, ['crossing'], choose)!
    expect(menu.names).toEqual(['Lake · tracks · 570 m', 'Lake · overview'])
    expect(menu.position).toBe('1 of 2')
    menu.select(-1)
    expect(chosen).toEqual({ items: items.slice(0, 2), index: 1 })
    expect(trailChooser(first, manifest, ['overview', 'crossing'], choose)).toBeUndefined()
  })
  it('distinguishes a measured distance from a generalized line and omits missing facts', () => {
    const row = miniAppFeature(
      { ...recorded.properties, activities: 'Walking, Hiking, Walking', length_m: 560 },
      'Fallback',
    )
    expect(miniMapRowDetails(row)).toContain('Profile · Easiest (est. hike) · 570 m')
    const summary = trailSummary({ ...row, trail: row.trail! })
    expect(summary.facts.some(([label]) => label === 'Activities')).toBe(false)
    expect(summary.stats).toEqual([
      ['Distance', '570 m'],
      ['Climb', '12 m'],
      ['Descent', '7 m'],
      ['Avg time', '00:12:12'],
    ])
    expect(summary.facts).toContainEqual(['Avg grade', '0.9%'])
    expect(trailSummary({ ...row, trail: parseTrailDetails({ at }) }).stats).toEqual([['Mapped length', '560 m']])
  })
  it('pairs length with the legend rating while keeping activities searchable and out of the sheet', () => {
    const layer = {
      id: 'paths',
      label: 'Paths',
      color: '#556677',
      geometry: 'line' as const,
      visible: true,
      count: 1,
      palette: [{ label: 'Easy', color: '#46B414' }],
    }
    const feature = miniAppFeature(
      {
        ...line.properties,
        length_m: 350.33,
        difficulty: 'Easy',
        activities: 'Hiking, Mountain biking, Trail running',
      },
      '',
    )
    const row = {
      ...feature,
      trail: feature.trail!,
      layer: layer.id,
      id: 7,
      bounds: [-123, 53, -122, 54] as [number, number, number, number],
      ratingColor: miniMapRatingColour(layer, feature.difficulty),
    }
    expect(trailSummary(row)).toMatchObject({
      stats: [
        ['Mapped length', '350 m'],
        ['Source rating', 'Easy', '#46B414'],
      ],
      facts: [],
      canReverse: false,
    })
    expect(searchMiniMap([row], 'Lake biking')).toEqual([row])
    expect(miniMapSearchRow(row, layer.label, false)).toEqual({ detail: '', distance: '350 m' })
    expect(miniMapSearchRow({ ...row, lengthM: 4010 }, layer.label, true)).toEqual({
      detail: 'Hidden layer',
      distance: '4.01 km',
    })
    expect(miniMapRowDetails(row)).toContain(row.activities)
    expect(miniMapRatingColour(layer, 'Advanced')).toBeUndefined()
    expect(trailSummary({ ...row, difficulty: 'Unknown' }).stats).toEqual([['Mapped length', '350 m']])
    expect(trailSummary({ ...row, difficulty: 'Access', ratingColor: undefined }).stats[1]).toEqual([
      'Route type',
      'Access',
    ])
    expect(trailSummary({ ...row, lengthM: 0, difficulty: '' })).toMatchObject({ stats: [], facts: [] })
  })
  it('reverses samples, gain, loss and grade and shows just the hiking estimate without changing the source', () => {
    const feature = miniAppFeature(
      { ...recorded.properties, difficulty: 'Advanced', source: 'Provider', quality: 'Recorded track' },
      '',
    )
    const row = { ...feature, trail: { ...feature.trail!, tags: 'Lake', direction: 'Both directions' } }
    const original = trailSummary(row)
    const reversed = trailSummary(row, true)
    expect(reversed.profile).toEqual([8, 3, 5])
    expect(row.trail.profile).toEqual([5, 3, 8])
    expect(reversed.stats).toEqual([
      ['Distance', '570 m'],
      ['Climb', '7 m'],
      ['Descent', '12 m'],
      ['Avg time', '00:12:12'],
    ])
    expect(reversed.facts).toEqual([
      ['Est. hiking effort', 'Easiest', '#15834F'],
      ['Direction', 'Both directions'],
      ['Avg grade', '-0.9%'],
    ])
    expect(row.difficulty).toBe('Advanced')
    expect(trailSummary(row, false)).toEqual(original)
    const plain = { ...row, difficulty: 'Unknown', trail: parseTrailDetails({ at, grade: 1 }) }
    expect(trailSummary(plain, true)).toMatchObject({ canReverse: false, facts: [['Avg grade', '1%']] })
  })
  it('uses measured climb and distance for physical effort without guessing a grade from missing heights', () => {
    const hikingEffort = (metres: number, climb?: number) => rateTrail('effort', { metres, climb })?.label
    expect(hikingEffort(16093.44, 670.56)).toBe('Very strenuous')
    expect(hikingEffort(10000, 600)).toBe('Strenuous')
    expect(hikingEffort(8000, 400)).toBe('Moderately strenuous')
    expect(hikingEffort(5000, 150)).toBe('Moderate')
    expect(hikingEffort(0, 150)).toBeUndefined()
    expect(hikingEffort(5000, undefined)).toBeUndefined()
    expect(hikingEffort(5000, 0)).toBe('Easiest')
    expect(hikingEffort(5000, -1)).toBeUndefined()
    const row = {
      ...miniAppFeature(line.properties, ''),
      trail: parseTrailDetails({ at, profile: [10, 100, 20], climb: 600, descent: 5, distance: 10000 }),
    }
    expect(trailSummary(row).facts).toEqual([['Est. hiking effort', 'Strenuous', '#D7492B']])
    expect(trailSummary(row, true).facts).toEqual([['Est. hiking effort', 'Easiest', '#15834F']])
  })
  it('rejects invalid index entries and safely ignores untrusted tile metadata', () => {
    for (const item of [
      { at: [-181, 0] },
      { at, url: 'https://example.org' },
      { at, climb: -1 },
      { at, report: 'a\nb' },
      { at, profile: [0, null] },
      { at, profile: new Array(161).fill(1) },
    ]) {
      expect(() => parseTrailDetails(item)).toThrow()
      expect(tileTrailDetails(JSON.stringify(item))).toBeUndefined()
    }
    expect(tileTrailDetails('broken')).toBeUndefined()
  })
})
