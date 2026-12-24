import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { createExpression, featureFilter } from '@maplibre/maplibre-gl-style-spec'
import { packLine, packPoint, packTable } from '../../../scripts/brazil-infrastructure/pack.mjs'
import { translations } from '../dev-trace/language'
import {
  lineFeatures,
  unpackLine,
  unpackTable,
  type Asset,
  type Day,
  type DistributionLine,
  type Line,
  type Outline,
  type Plant,
  type Substation,
} from './data'
import {
  assetFilter,
  currentSlot,
  DASH_FRAMES,
  flowAt,
  flowState,
  fireFilter,
  FUEL_KEYS,
  FUELS,
  loading,
  NAMED_PLANTS,
  plantFilter,
  plantLabel,
  readFlow,
  searchEntries,
  searchNames,
  SECTOR_KEYS,
  SECTORS,
  slotLabel,
  substationFilter,
  SLOTS,
  totalMw,
} from './model'
import { DAYLIGHT_SIZE, daylightPixels, slotInstant } from './daylight'
import {
  linesNearFire,
  OUT_SHARE,
  outTotal,
  plantsOut,
  stretchesOf,
  outShare,
  readConditions,
  type ConditionsFile,
  type Fire,
} from './conditions'
import { assetZooms, plantZooms, revealZooms } from './detail'
import { cardFor } from './selection'
import { dayScenes } from './story'

const folder = new URL('../../../public/data/brazil-infrastructure/', import.meta.url)
const snapshot = (file: string) => JSON.parse(readFileSync(new URL(file, folder), 'utf8')) as unknown

describe('packed snapshot', () => {
  it('gives a line back within half a grid step and drops repeated vertices', () => {
    const path: [number, number][] = [
      [-43.41091, -22.80274],
      [-43.41092, -22.80273],
      [-43.5, -22.9],
    ]
    const out = unpackLine(packLine(path))
    expect(out).toEqual([
      [-43.4109, -22.8027],
      [-43.5, -22.9],
    ])
  })

  it('keeps two ends on a line shorter than the grid', () => {
    expect(
      unpackLine(
        packLine([
          [-43, -22],
          [-43.00001, -22],
        ]),
      ),
    ).toHaveLength(2)
  })

  it('reads a table back into records', () => {
    const table = packTable(['name', 'mw', 'at'], [{ name: 'Itá', at: packPoint([-52.38, -27.28]) }])
    expect(unpackTable(JSON.parse(JSON.stringify(table)))).toEqual([{ name: 'Itá', mw: null, at: [-52.38, -27.28] }])
  })
})

describe('line flows', () => {
  const values = new Int16Array(SLOTS * 2)
  values.set([700, -700, 30, -32768], 0)
  const flow = readFlow(new Uint8Array(values.buffer))
  const line = (row: number, mva: number | null): Line => ({ name: 'LT', kv: 500, km: 10, row, mva, path: [] })

  it('reads a value by row and half-hour, and nothing where the programme has none', () => {
    expect(flowAt(flow, 0, 1)).toBe(-700)
    expect(flowAt(flow, 0, 3)).toBeNull()
    expect(flowAt(flow, -1, 0)).toBeNull()
    expect(flowAt(null, 0, 0)).toBeNull()
  })

  it('refuses a file that is not whole rows', () => {
    expect(() => readFlow(new Uint8Array(95))).toThrow('cut short')
  })

  it('reads the file where its bytes do not start the buffer', () => {
    const padded = new Uint8Array(SLOTS * 2 + 1)
    padded.set(new Uint8Array(values.buffer, 0, SLOTS * 2), 1)
    expect(readFlow(padded.subarray(1))[1]).toBe(-700)
  })

  it('turns a half-hour into size, loading and direction, leaving out lines with no flow', () => {
    const lines = [line(0, 1000), line(-1, 1000), line(0, null)]
    expect(flowState(lines, flow, 0)).toEqual({ 0: { mw: 700, load: 0.7, way: 1 }, 2: { mw: 700, load: -1, way: 1 } })
    expect(flowState(lines, flow, 1)[0]).toMatchObject({ mw: 700, way: -1 })
    // A trickle has a size but no moving dashes.
    expect(flowState(lines, flow, 2)[0]).toMatchObject({ mw: 30, way: 0 })
    expect(flowState(lines, flow, 3)).toEqual({})
    expect(loading(-700, 1000)).toBe(0.7)
    expect(loading(700, null)).toBeNull()
  })

  it('moves the dash along one whole cycle, always 7 units long', () => {
    expect(DASH_FRAMES).toHaveLength(14)
    for (const frame of DASH_FRAMES) {
      expect(frame.reduce((sum, part) => sum + part)).toBeCloseTo(7)
      expect(Math.min(...frame)).toBeGreaterThanOrEqual(0)
    }
  })

  it('knows the half-hour in São Paulo', () => {
    expect(currentSlot(new Date('2026-12-23T03:10:00Z'))).toBe(0)
    expect(currentSlot(new Date('2026-12-23T17:45:00Z'))).toBe(29)
    expect(slotLabel(29)).toBe('14:30')
  })
})

describe('search', () => {
  const entries = searchEntries([{ name: 'UTE São Paulo' }, { name: 'Paulo Afonso IV' }, { name: 'Itaipu' }])
  const names = (text: string, limit = 5) => searchNames(entries, text, limit).map(({ name }) => name)
  it('ignores accents and case, names starting with the text first', () => {
    expect(names('PAULO')).toEqual(['Paulo Afonso IV', 'UTE São Paulo'])
    expect(names('sao')).toEqual(['UTE São Paulo'])
    expect(names('afonso paulo')).toEqual(['Paulo Afonso IV'])
  })
  it('waits for two letters and keeps to the limit', () => {
    expect(names('i')).toEqual([])
    expect(names('paulo', 1)).toEqual(['Paulo Afonso IV'])
  })
})

describe('the committed snapshot', () => {
  const lines = unpackTable<Line>(snapshot('lines.json'))
  const plants = unpackTable<Plant>(snapshot('plants.json'))
  const assets = unpackTable<Asset>(snapshot('assets.json'))
  const day = snapshot('day.json') as Day
  const flow = readFlow(new Uint8Array(readFileSync(new URL('flow.bin', folder))))
  const inBrazil = ([lng, lat]: [number, number]) => lng > -75 && lng < -28 && lat > -35 && lat < 6

  it('has a flow row for every line that names one', () => {
    expect(Math.max(...lines.map(({ row }) => row))).toBe(flow.length / SLOTS - 1)
  })

  it('puts everything in Brazil or its waters', () => {
    const substations = unpackTable<Substation>(snapshot('substations.json'))
    for (const { at } of [...plants, ...assets, ...substations]) expect(inBrazil(at)).toBe(true)
    const paths = [...lines, ...unpackTable<DistributionLine>(snapshot('distribution.json'))].flatMap((l) => l.path)
    expect(paths.every((path) => path.length > 1 && path.every(inBrazil))).toBe(true)
    expect(unpackTable<Outline>(snapshot('states.json')).filter(({ uf }) => uf)).toHaveLength(27)
  })

  it('knows every fuel and sector, and gives each plant and asset its own link', () => {
    expect(plants.every(({ fuel }) => fuel in FUELS)).toBe(true)
    expect(assets.every(({ sector }) => sector in SECTORS)).toBe(true)
    expect(new Set(assets.map(({ id }) => id)).size).toBe(assets.length)
    expect(new Set(plants.map(({ id }) => id)).size).toBe(plants.length)
  })

  it('has 48 half-hours adding up to a day of Brazilian demand', () => {
    expect(day.marginalCost).toHaveLength(SLOTS)
    for (let slot = 0; slot < SLOTS; slot++) {
      expect(totalMw(day, slot)).toBeGreaterThan(50_000)
      expect(totalMw(day, slot)).toBeLessThan(140_000)
    }
    // No sun at midnight.
    expect(day.generation.solar[0] + day.generation.rooftop[0]).toBe(0)
  })

  it('writes a card for every kind of record in both languages', () => {
    const power = { flow, slot: 30 }
    for (const words of [translations('en'), translations('pt')]) {
      for (const [id, item] of assets.entries()) {
        const card = cardFor({ type: 'asset', id, item, at: item.at }, words, power)
        expect(card.rows.map(({ value }) => value).join()).not.toMatch(/undefined|null|NaN/)
      }
      const id = lines.findIndex(({ row, mva }) => row >= 0 && mva)
      const card = cardFor({ type: 'line', id, item: lines[id], at: [0, 0] }, words, power)
      expect(card.figure).toMatch(/ MW$/)
      expect(card.rows).toHaveLength(5)
    }
  })

  it('gives line features the id their flow state is keyed by', () => {
    const { features } = lineFeatures(lines, ({ kv }) => ({ kv }))
    expect(features[7].id).toBe(7)
    expect(features[7].properties).toEqual({ id: 7, kv: lines[7].kv })
  })
})

describe('map paint', () => {
  it('is accepted by MapLibre', async () => {
    const { DASH_WIDTH, dashOpacity, FUEL_COLOR, LINE_OPACITY, LINE_PAINT, PLANT_RADIUS, EXPOSED_PAINT, GAUGE_LAYOUT } =
      await import('./model')
    const all = [
      LINE_PAINT.flow.color,
      LINE_PAINT.flow.width,
      LINE_PAINT.flow.opacity,
      LINE_OPACITY.flow,
      LINE_OPACITY.voltage,
      LINE_PAINT.voltage.color,
      LINE_PAINT.voltage.width,
      DASH_WIDTH,
      dashOpacity(1),
      FUEL_COLOR,
      PLANT_RADIUS,
      EXPOSED_PAINT.width,
      EXPOSED_PAINT.blur,
      EXPOSED_PAINT.opacity,
      GAUGE_LAYOUT.image,
      GAUGE_LAYOUT.size,
    ]
    for (const expression of all)
      expect(createExpression(expression, 'layers[0].paint.line-width').result).toBe('success')
  })
})

describe('what each zoom adds', () => {
  const plants = unpackTable<Plant>(snapshot('plants.json'))
  const assets = unpackTable<Asset>(snapshot('assets.json'))
  const shown = (filter: unknown, zoom: number, properties: Record<string, unknown>) =>
    featureFilter(filter as never, 'layers[0].filter').filter({ zoom }, { type: 1, properties } as never)

  it('adds plants and assets at every zoom until all are drawn, the largest from the start', () => {
    for (const from of [plantZooms(plants), assetZooms(assets)]) {
      const counts = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((zoom) => from.filter((at) => at <= zoom).length)
      expect(counts.every((count, i) => !i || count > counts[i - 1])).toBe(true)
      expect(counts[0]).toBeGreaterThan(3)
      expect(counts[9]).toBe(from.length)
    }
    const from = plantZooms(plants)
    for (const name of ['Belo Monte', 'Tucuruí', 'Jirau'])
      expect(from[plants.findIndex((plant) => plant.name === name)]).toBe(2)
  })
  it('keeps marks apart, the more important one first', () => {
    const at: [number, number][] = [[-50, -10], [-50.01, -10], [-40, -10]] // prettier-ignore
    const records = at.map((place) => ({ at: place }))
    expect(revealZooms(records, [1, 0, 2], 20)).toEqual([11, 2, 2])
    expect(revealZooms(records, [0, 1, 2], 20, (i) => (i === 2 ? 6 : 2))).toEqual([2, 11, 6])
  })
  it('shows a fuel or a sector singled out whole at any zoom', () => {
    const plant = { fuel: 'wind', phase: 0, mw: 2, from: 8 }
    expect([3, 8].map((zoom) => shown(plantFilter(FUEL_KEYS, false), zoom, plant))).toEqual([false, true])
    expect(shown(plantFilter(['wind'], false), 3, plant)).toBe(true)
    const asset = { sector: 'oil', from: 5 }
    expect([3, 5].map((zoom) => shown(assetFilter(SECTOR_KEYS), zoom, asset))).toEqual([false, true])
    expect(shown(assetFilter(['oil']), 3, asset)).toBe(true)
  })
  it('names the giants from afar and brings substations on by voltage', () => {
    expect([3, 6].map((zoom) => shown(NAMED_PLANTS, zoom, { mw: 400 }))).toEqual([false, true])
    expect(shown(NAMED_PLANTS, 3, { mw: 7000 })).toBe(true)
    expect([7, 9, 10].map((zoom) => shown(substationFilter(false), zoom, { kv: 138 }))).toEqual([false, false, true])
    expect(shown(substationFilter(true), 3, { kv: 230 })).toBe(true)
    expect(createExpression(plantLabel('pt-BR', 'fora'), 'layers[0].layout.text-field').result).toBe('success')
  })
})

describe('what went on round the grid', () => {
  const lines = unpackTable<Line>(snapshot('lines.json'))
  const plants = unpackTable<Plant>(snapshot('plants.json'))
  const fires = unpackTable<Fire>(snapshot('fires.json'))
  const conditions = readConditions(snapshot('conditions.json') as ConditionsFile)
  const plant = (name: string) => plants.findIndex((one) => one.name.startsWith(name))

  it('belongs to the snapshot: its day, its plants and its lines', () => {
    expect(conditions.date).toBe((snapshot('day.json') as Day).date)
    expect(conditions.plantDate < conditions.date).toBe(true)
    const known = new Set(plants.map(({ id }) => id))
    for (const day of conditions.plants.values()) {
      expect(known.has(day.id)).toBe(true)
      if (day.output) expect(day.output).toHaveLength(24)
      expect(outShare(day)).toBeGreaterThanOrEqual(0)
      expect(outShare(day)).toBeLessThanOrEqual(1)
    }
    for (const line of conditions.lines.keys()) expect(lines[line]).toBeDefined()
    expect(fires).toHaveLength(conditions.fires.places)
    expect(fires.reduce((sum, { count }) => sum + count, 0)).toBe(conditions.fires.detections)
  })
  it('puts a fire by a line within 2 km of it', () => {
    const near = fires.filter(({ line }) => line !== null)
    expect(near.length).toBeGreaterThan(50)
    // The nearest vertex is no nearer than the line itself, so check the box round its path instead.
    for (const { at, line, km } of near) {
      expect(km).toBeLessThanOrEqual(2)
      const path = lines[line!].path.flat()
      for (const axis of [0, 1]) {
        const values = path.map((point) => point[axis])
        expect(at[axis]).toBeGreaterThan(Math.min(...values) - 0.05)
        expect(at[axis]).toBeLessThan(Math.max(...values) + 0.05)
      }
    }
  })
  it('lists the plants with most out and each route once', () => {
    const out = plantsOut(conditions, plants)
    expect(out[0]).toMatchObject({ id: plant('Jupiá'), out: 1362 })
    expect(out.every(({ share }) => share >= OUT_SHARE)).toBe(true)
    const total = outTotal(conditions)
    expect(total.out).toBeGreaterThan(out.reduce((sum, one) => sum + one.out, 0))
    expect(total.installed).toBeGreaterThan(100_000)
    const near = linesNearFire(conditions, lines)
    expect(near.filter(({ name }) => /Tianguá II/.test(name) && /Teresina II/.test(name))).toHaveLength(1)
  })
  it('lights only the stretches of a line with fire by them, in order from one end', () => {
    for (const [id, fire] of conditions.lines) {
      const { km, stretches } = stretchesOf(lines[id], fire)
      if (lines[id].km) expect(Math.abs(km - lines[id].km!)).toBeLessThan(2 + km * 0.02)
      expect(stretches.reduce((sum, { count }) => sum + count, 0)).toBe(fire.count)
      let before = -1
      for (const { fromKm, toKm, from, to, path } of stretches) {
        expect(fromKm).toBeGreaterThan(before)
        expect(toKm).toBeGreaterThan(fromKm)
        expect(from >= 0 && to <= 1.000001).toBe(true)
        expect(path.length).toBeGreaterThan(0)
        before = toKm
      }
    }
    // The kilometres run north to south on this one, whichever way its path is stored.
    const id = lines.findIndex(({ name }) => name === 'LT 230 kV Encruzo Novo - Miranda II, C1')
    const fire = conditions.lines.get(id)!
    const { start, stretches } = stretchesOf(lines[id], fire)
    expect(start).toBe('north')
    expect(stretches[0].at[1]).toBeGreaterThan(stretches.at(-1)!.at[1])
  })
  it('says it on the cards in both languages, and why a reader should be careful', () => {
    const power = { flow: null, slot: 30, conditions, lines }
    const card = (name: string, language: 'en' | 'pt') => {
      const id = plant(name)
      return cardFor({ type: 'plant', id, item: plants[id], at: plants[id].at }, translations(language), power)
    }
    expect(card('Jupiá', 'en').rows).toContainEqual({ label: 'Out of service', value: '1,362 of 1,551 MW, 88%' })
    expect(card('Jupiá', 'pt').note).toContain('manutenção')
    expect(card('Itaipu', 'en').note).toContain('Paraguay')
    expect(card('Furnas', 'en').rows.map(({ label }) => label)).toContain('Reservoir')
    for (const [id, item] of fires.entries()) {
      const { title, rows } = cardFor({ type: 'fire', id, item, at: item.at }, translations('pt'), power)
      expect(title + rows.map(({ value }) => value).join()).not.toMatch(/undefined|null|NaN/)
    }
  })
  it('brings fires by a line on first, and the rest closer in', () => {
    const shown = (asked: boolean, zoom: number, near: number) =>
      featureFilter(fireFilter(asked) as never, 'layers[0].filter').filter({ zoom }, {
        type: 1,
        properties: { near, from: 3 },
      } as never)
    expect([shown(false, 5, 1), shown(false, 6, 1), shown(false, 7, 0), shown(false, 8, 0)]).toEqual([
      false,
      true,
      false,
      true,
    ])
    expect([shown(true, 3, 0), shown(true, 2, 1)]).toEqual([true, false])
  })
})

describe('the day in scenes', () => {
  const day = snapshot('day.json') as Day
  const lines = unpackTable<Line>(snapshot('lines.json'))
  const flow = readFlow(readFileSync(new URL('flow.bin', folder)))
  const scenes = dayScenes(day, lines, flow)

  it('tells every scene the snapshot bears out, with its lines found and no hole in its figures', () => {
    expect(scenes.map(({ id }) => id)).toEqual(['north', 'sun', 'sunset', 'amazon', 'rio', 'south'])
    expect(scenes.map(({ lines: lit }) => lit.length)).toEqual([3, 0, 0, 6, 9, 3])
    for (const scene of scenes) {
      expect(scene.to).toBeGreaterThan(scene.from)
      for (let slot = scene.from; slot <= scene.to; slot++)
        for (const { mw } of scene.meters) expect(mw(slot)).toBeGreaterThanOrEqual(0)
      for (const language of ['en', 'pt'] as const) {
        const { title, text } = scene.say(translations(language))
        expect(title + text).not.toMatch(/NaN|undefined/)
      }
    }
  })
  it('works its figures out from the day', () => {
    const [north, sun, , amazon, rio, south] = scenes.map((scene) => scene.say(translations('en')).text)
    expect(north).toContain('1.3 GW')
    expect(sun).toContain('11:30 solar is 54%')
    expect(amazon).toContain('carry 6 GW by 19:30')
    expect(rio).toContain('from 2.8 GW')
    expect(south).toContain('2.3 GW south')
  })
  it('drops a scene once its claim is no longer true', () => {
    const still = dayScenes({ ...day, marginalCost: day.marginalCost.map(() => 50) }, lines, flow)
    expect(still.map(({ id }) => id)).not.toContain('sunset')
    expect(dayScenes(day, lines.filter(({ name }) => !name.includes('Peixe 2')), flow).map(({ id }) => id)).toEqual([
      'sun', 'sunset', 'amazon', 'rio',
    ]) // prettier-ignore
  })
  it('has night at midnight, day at noon, and dawn in the east first', () => {
    const [width, height] = DAYLIGHT_SIZE
    const middle = Math.floor(height * 0.55) * width * 4
    const red = (slot: number, column: number) => daylightPixels(slotInstant(day.date, slot))[middle + column * 4]
    expect(red(0, 35)).toBeLessThan(20)
    expect(red(24, 35)).toBeGreaterThan(150)
    expect(red(10, 50)).toBeGreaterThan(red(10, 25))
  })
})
