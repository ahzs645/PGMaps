import { strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { deepHoles, degreesOf, groundOver, readDeepWells } from './deepWells'
import type { PlacedHole } from './geometry'
import { layerModel } from './layers'

const csv = (title: string, rows: (string | number)[][]) =>
  strToU8([`"${title}"`, ...rows.map((row) => row.map((value) => `"${value}"`).join(','))].join('\n'))
/** Made-up wells about 1 km apart, over two formations that dip east. */
const wells = Array.from({ length: 9 }, (_, index) => ({
  id: `${index}`.padStart(5, '0'),
  east: index % 3,
  north: Math.floor(index / 3),
}))
const files = {
  'wells.csv': csv('WELLS FILE', [
    ['WA Num', 'Surf Nad83 Lat', 'Surf Nad83 Long', 'Ground Elevtn', 'Directional Flag'],
    ...wells.map(({ id, east, north }) => [id, 56000000 + north * 3200, 1205900 * 100 - east * 5600, 700, 'N']),
    ['00090', 56000000, 120590000, 700, 'Y'],
  ]),
  'drill_ev.csv': csv('DRILL_EV FILE', [
    ['WA NUM', 'Drilling Event', 'Kb Elev (m)', 'Td Depth (m)'],
    ...[...wells.map(({ id }) => id), '00090'].map((id) => [id, '00', 705, 2000]),
  ]),
  'form_top.csv': csv('FORM_TOP FILE', [
    ['Wa_num', 'Drillng_event_seq', 'Formtn_code', 'Meas_formtn_top_depth', 'Tvd_formtn_top_depth '],
    ...wells.flatMap(({ id, east }) => [
      [id, '00', '1', 1000 + east * 10, ''],
      [id, '00', '2', 1500 + east * 10, ''],
      [id, '01', '2', 9, ''],
      [id, '00', '9', 2000, ''],
    ]),
    ['00090', '00', '1', 500, 400],
  ]),
  'codes.csv': csv('CODES FILE', [
    ['Table ID', 'Code', 'Description'],
    ['FORT', '1', 'UPPER SAND'],
    ['FORT', '2', 'LOWER SHALE'],
    ['FORT', '9', 'T.D.'],
  ]),
}
const frame = { longitude: -120.98, latitude: 56.01, level: 700, shift: 0 }

describe('formation tops from deep wells', () => {
  const deep = readDeepWells(zipSync(files))
  it('reads run-together degrees', () => {
    expect(degreesOf('49084860')).toBeCloseTo(49 + 8 / 60 + 48.6 / 3600)
    expect(degreesOf('')).toBeNaN()
  })
  it('keeps upright wells, first holes and named formations', () => {
    expect(deep.wells).toHaveLength(9)
    expect(deep.names).toEqual(['Upper sand', 'Lower shale'])
    expect(deep.wells[0]).toMatchObject({ ground: 700, end: -1295 })
    expect(deep.wells[0].tops).toEqual([
      [0, -295],
      [1, -795],
    ])
  })
  it('turns a wrong file away', () => {
    expect(() => readDeepWells(strToU8('no'))).toThrow('Choose drill_csv.zip')
    expect(() => readDeepWells(zipSync({ 'other.csv': strToU8('a') }))).toThrow('Choose drill_csv.zip')
    expect(() => readDeepWells(zipSync({ ...files, 'wells.csv': csv('WELLS', [['A']]) }))).toThrow('drill_csv.zip')
  })
  it('draws the formations under the report only', () => {
    const { holes, reach } = deepHoles(deep, frame)
    expect(holes).toHaveLength(9)
    expect(reach).toBe(5000)
    const over = groundOver([{ top: [0, 0, 0] } as unknown as PlacedHole])
    const model = layerModel(holes, reach, [], null, over)
    expect(model.columns * model.step).toBeLessThan(700)
    expect(model.layers.map(({ name }) => name)).toEqual(['Upper sand', 'Lower shale'])
    const middle = (model.rows >> 1) * model.columns + (model.columns >> 1)
    expect(model.layers[0].top[middle]).toBeCloseTo(-1005, -1)
    expect(model.layers[1].base[middle]).toBeCloseTo(-1995, -1)
    expect(deepHoles(deep, { ...frame, latitude: 53 }).holes).toEqual([])
  })
  it('does not take a formation a well leaves out as missing there', () => {
    const { holes } = deepHoles(deep, frame)
    const short = holes.map((hole, index) => (index % 2 ? { ...hole, beds: hole.beds.slice(1) } : hole))
    const model = layerModel(short, 5000)
    const count = model.layers[0].top.filter((up) => !Number.isNaN(up)).length
    expect(count).toBe(model.layers[1].top.filter((up) => !Number.isNaN(up)).length)
  })
})
