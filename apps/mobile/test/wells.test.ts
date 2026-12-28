import { describe, expect, it } from 'vitest'
import { allWells, toFeature, type BcerWellRecord } from '@/maps/pgdata/bcerData'
import { featuresFor, filteredPlaces } from '@/lib/mapApps/places'
import type { BcerWellDetail } from '@/lib/bcer/types'
import { applyWellWeights, readWell, recordPage, recordTabs, wellChoices, wellPlace, wellView } from '../src/maps/wells'
import { reader } from '../src/maps/source'
import { readDataset } from '../src/maps/datasets'

const sample: BcerWellRecord = {
  waNum: 7,
  wellName: ' Well    1 ',
  operator: 'One',
  operatorAbbr: null,
  uwiList: [' W1 ', 'W2'],
  areaCode: 1,
  areaDesc: 'North ',
  formCode: null,
  formDesc: 'Rock',
  spudMon: 202405,
  rigRelMon: null,
  firstProdMon: 202409,
  orientation: 'HZ',
  surfLat: 56,
  surfLon: -121,
  gasProd3Yr: 23,
  gasProd5Yr: 99,
}
const rows = [
  sample,
  { ...sample, waNum: 8, orientation: 'V' },
  { ...sample, waNum: 9, areaDesc: null },
  { ...sample, waNum: 10, gasProd5Yr: 0 },
]
const places = rows.map((row) => wellPlace(row)!)
describe('BCER filters and records in Field', () => {
  it('keeps web names, dates, UWIs and formation on the selected well', () => {
    expect(wellPlace({ ...sample, surfLat: null })).toBeUndefined()
    expect(places[0].title).toBe(toFeature(sample).properties.name)
    expect(places[0].detail).toContain('UWI · W1, W2')
    expect(places[0].detail.some((text) => text.includes('2024'))).toBe(true)
    expect(places[0].detail.some((text) => text.includes('Unknown'))).toBe(false)
    expect(filteredPlaces(places, 'W2 Rock', [])).toHaveLength(4)
  })
  it('combines orientation, producing and area across saved rows, keeping heat weights aligned with search', () => {
    const saved = JSON.parse(JSON.stringify(places))
    const areas = wellChoices(saved)
    expect(areas?.map((item) => item.label)).toEqual(['All areas', 'North (3)', 'Unassigned area (1)'])
    const picked = wellView(saved, areas, { orientation: 'horizontal', production: 'producing', area: 'North' })
    expect(picked?.filtered).toEqual([places[0]])
    const reordered = [places[3], places[0]]
    const features = featuresFor(reordered)
    applyWellWeights(features, reordered)
    expect(features.features.map((f) => f.properties?.weight)).toEqual([0, 2])
    expect(wellView(places, areas, allWells)?.filtered).toBe(places)
    expect(wellView(saved, areas, { ...allWells, area: 'Not saved' })?.filters.area).toBe('all')
    expect(wellChoices([{ ...places[0], facts: undefined }])).toBeUndefined()
  })
  it('reads only the selected manifest batch and never falls through to another WA', async () => {
    const paths: string[] = []
    const r = {
      signal: new AbortController().signal,
      json: async <T>(path: string) => {
        paths.push(path)
        return (
          path.endsWith('manifest.json.gz')
            ? { batches: [{ minWa: 5, maxWa: 9, index: 14 }] }
            : { '7': { overview: { waNum: 7 } } }
        ) as T
      },
    }
    expect((await readWell(r, 7))?.overview.waNum).toBe(7)
    expect(paths[1]).toMatch(/batch-14\.json\.gz$/)
    expect(await readWell(r, 8)).toBeNull()
    expect(await readWell(r, 98)).toBeNull()
    expect(paths.length).toBe(5)
  })
  it('uses published volume columns and pages newest production first', () => {
    const detail = {
      productionSeries: [
        { periodLabel: 'Jan' },
        { periodLabel: 'Feb', gasVolumeKm3: 10, gasVolumeMcf: 353.15, avgDailyMcf: null },
      ],
    } as BcerWellDetail
    const page = recordPage(detail, 'productionSeries', 'mcf', 1)
    expect(page.total).toBe(2)
    expect(page.text).toHaveLength(1)
    expect(page.text[0]).toContain('Feb\nGas (MCF) · 353.15')
    expect(page.text[0]).toContain('Daily average (MCF) · —')
    expect(recordPage(detail, 'productionSeries', 'km3', 1).text[0]).toContain('Gas (000 m³) · 10')
  })
})

it.skipIf(process.env.PGMAPS_LIVE_MAPS !== '1')(
  'matches published BCER records through the Field reader',
  async () => {
    const signal = AbortSignal.timeout(45000)
    const { places } = await readDataset('bcer', signal)
    const areas = wellChoices(places)!
    const selected = wellView(places, areas, {
      orientation: 'horizontal',
      area: areas[1].value,
      production: 'producing',
    })!
    expect(selected.filtered.length).toBeGreaterThan(0)
    const wa = selected.filtered[0].facts!.well!.waNum
    const detail = await readWell(reader(signal), wa)
    expect(detail?.overview.waNum).toEqual(wa)
    for (const tab of recordTabs) expect(recordPage(detail!, tab, 'km3', 8).text.length).toBeLessThanOrEqual(8)
    console.log(
      'BCER',
      places.length,
      'mapped wells,',
      areas.length - 1,
      'areas,',
      selected.filtered.length,
      'matching wells in',
      areas[1].value,
      '·',
      recordTabs.length,
      'detail views',
    )
  },
  50000,
)
