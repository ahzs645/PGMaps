import { phoneLink, readPhoneLink } from '@/lib/mapApps/links'
import { WALKABILITY_MODEL_PRESETS } from '@/maps/pgdata/walkabilityPresets'
import { readWalkabilityLink } from '@/maps/pgdata/walkabilityLink'
import { createReportFidelityWalkabilitySurfaceTuning } from '@/maps/scorebuilder/lib/walkabilitySurface'
import { mapColours } from '@/lib/mapApps/colours'
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { activeModel, combineMasks } from '@/maps/pgdata/walkabilityMaskModel'
import {
  optionsForHeatmapVariant,
  HEATMAP_DEFAULT_FACTOR_WEIGHTS,
  WALKABILITY_SCORE_FIELDS,
} from '@/maps/pgdata/walkabilityFactors'
import { WALKABILITY_MI_BANDS } from '@/maps/pgdata/walkabilityMiBands'
import { gridFeatures, gridInputs, liveGrid } from '../src/projects/walkability'
import { lenses, regionalView } from '../src/maps/regions'
import { presetTuning, walkabilityLink, type GridPreset } from '../src/maps/useWalkability'

const fixture = (name: string) =>
  JSON.parse(
    readFileSync(
      new URL('../../../vendor/bcdatamapper/datascrapers/walkability/output/' + name, import.meta.url),
      'utf8',
    ),
  )

it('offers every published score and ranks the same 31 community polygons', () => {
  const { variants } = fixture('manifest.json')
  const { features } = fixture('community_walkability.geojson') as GeoJSON.FeatureCollection
  expect(lenses.walkability).toEqual(variants.map((v: { label: string }) => v.label))
  for (const [i, [id, key]] of Object.entries(WALKABILITY_SCORE_FIELDS).entries()) {
    const scores = regionalView(features, 'walkability', i).places
    expect(scores).toHaveLength(31)
    const paint = mapColours('walkability', scores)
    expect(paint.keys[0].color).toBe('#22c55e')
    expect(paint.keys.at(-1)?.color).toBe('#f97316')
    expect(scores.map((p) => p.facts?.community?.value)).toEqual(
      features.map((f) => f.properties![key]).sort((a, b) => b - a),
    )
    expect(scores[0].facts?.community?.label).toBe(variants[i].label)
    const query = new URL(walkabilityLink('https://example.org/misc?tab=walkability', i, false)).searchParams
    expect(query.get('walkability')).toBe(id)
    expect(query.get('walkabilityMode')).toBe('community')
  }
})

it('recalculates every published grid variant on the phone from the existing study masks', async () => {
  const inputs = gridInputs()
  // The web worker recalculates from the live masks. The static grids only
  // serve as a preview and predate some source updates.
  const { variants } = fixture('heatmap/citywide_mi_grid.json')
  const raw = fixture('heatmap/factor_masks.json')
  const unpack = ({ data }: { data: string }) => ({ bytes: Buffer.from(data, 'base64') })
  const webInputs = {
    ...raw,
    insideMask: unpack(raw.insideMask),
    masks: Object.fromEntries(
      Object.entries(raw.masks as Record<string, { data: string }>).map(([key, value]) => [key, unpack(value)]),
    ),
  }
  const presets = fixture('heatmap/manifest.json').variants as GridPreset[]
  expect(presets).toHaveLength(11)
  const signal = new AbortController().signal
  for (const item of presets) {
    const grid = await liveGrid(inputs, presetTuning(item), signal)
    const variant = variants.find((v: { key: string }) => v.key === item.key)
    const { activeFactors, areaBufferM } = activeModel({
      ...optionsForHeatmapVariant(variant),
      factorWeights: HEATMAP_DEFAULT_FACTOR_WEIGHTS,
    })
    const web = await combineMasks(item.key, activeFactors, areaBufferM, webInputs)
    expect(JSON.stringify(grid.rle) === JSON.stringify(web.rle), item.key).toBe(true)
    if (item.key === 'report_fidelity') {
      const fc = gridFeatures(grid)
      expect(new Set(fc.features.map((f) => f.properties?.color))).toEqual(
        new Set(WALKABILITY_MI_BANDS.map((b) => b.color)),
      )
    }
    const query = new URL(walkabilityLink('https://example.org/misc?tab=walkability', 0, true, item.key)).searchParams
    expect(query.get('walkabilityHeatmap')).toBe(item.key)
  }
}, 30000)

it('restores precise network weights, custom rules and scores via web and Field links', () => {
  const preset = WALKABILITY_MODEL_PRESETS.find((p) => p.key === 'network')!
  const tuning = {
    ...createReportFidelityWalkabilitySurfaceTuning(),
    options: { ...preset.options, tightBuffer: true },
    factorWeights: { ...preset.weights, A2: 0.75 } as Record<string, number>,
  }
  const page = new URL(walkabilityLink('https://example.org/misc?tab=walkability', 3, true, undefined, tuning))
  expect(readWalkabilityLink(page.searchParams).tuning).toEqual(tuning)
  const phone = phoneLink({ id: 'walkability', selection: page.search, camera: { lng: -122.75, lat: 53.91, z: 11 } })
  const destination = readPhoneLink(phone)!
  expect(destination.camera?.z).toBe(11)
  const shared = readWalkabilityLink(new URLSearchParams(destination.selection))
  expect(shared).toEqual({ choice: 3, enabled: true, variant: null, tuning })
  expect(new Set(Object.values(shared.tuning!.factorWeights))).toEqual(new Set([0.45, 1.6, 0.75]))
  expect(readWalkabilityLink(new URLSearchParams('walkabilityModel=malformed')).tuning).toBeUndefined()
  expect(readWalkabilityLink(new URLSearchParams('walkabilityModel=000000000')).tuning).toBeUndefined()
})
