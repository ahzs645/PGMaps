import { csvRows } from '@pgmaps/geo-toolkit/export/csv'
import { fromArrayBuffer, writeArrayBuffer } from 'geotiff'
import { describe, expect, it } from 'vitest'
import { windowGeoTiff, type RasterWindow } from '@/lib/rasterSources/window'
import { averageAlong, gapChance, layerDepth, stirredDepth } from './bed'
import { madeUpDays, madeUpGround, madeUpReaches } from './creek'
import { criticalShear, fallSpeed, motionIn } from './grain'
import { readEvidence } from './evidence'
import { readGround } from './ground'
import { buildNetwork, nearestOnStem, placeAlong, type Reach } from './network'
import { sectionAt, waterAcross, wettedAt } from './section'
import { renewalDays, runStorage, type Bed, type StorageOptions } from './storage'
import { coverOf, standouts, stayerBetween, staysOf } from './story'
import {
  exampleStudy,
  materialOf,
  readReaches,
  readStudy,
  readWaterTable,
  rockLevelAt,
  rockMiss,
  seasonsOf,
} from './study'
import { countsOverTime, EXITED, restingByReach, runTransport, summarize, type Release } from './transport'
import { drawTransport, rankOf, repeatStorage, zoneTrials } from './trials'
import { flowBetween, meanAlong, normalDepth, normalFlow, type Flow } from './water'
import { temperaturesFor, viscosityAt } from './temperature'
import { drain, networkRows, traceCreek, traceDefaults } from './terrain'
import { evenEdges, inventory, stayedBySize, zoneAt, zonesBetween } from './zones'

const GOLD = { density: 19320, shape: 0.8 }
const SIZES = [0.05, 0.1, 0.5, 1, 3].map((mm) => mm / 1000)
const creek = buildNetwork(madeUpReaches())
const release: Release = { kind: GOLD, sizes: SIZES, count: 1000, window: 20, sources: null }
const options = { duration: 900, frames: 31, deposition: true, remobilization: true, seed: 7 }

describe('the creek', () => {
  it('orders its reaches and places the side stream by where it joins', () => {
    expect(creek.heads).toHaveLength(2)
    expect(creek.stem).toHaveLength(54)
    expect(creek.length).toBeGreaterThan(600)
    expect(creek.station.at(-1)! + creek.reaches.at(-1)!.length).toBeCloseTo(creek.station[22], 6)
    const { x1, y1 } = creek.reaches[10]
    expect(nearestOnStem(creek, x1, y1)).toMatchObject({
      off: expect.closeTo(0, 6),
      along: expect.closeTo(creek.station[11], 6),
    })
  })

  it('names the reach that cannot be used', () => {
    const wrong = (index: number, change: Partial<Reach>) =>
      buildNetwork(madeUpReaches().map((reach, at) => (at === index ? { ...reach, ...change } : reach)))
    expect(() => wrong(3, { slope: 0 })).toThrow('Reach 3: slope must be above zero.')
    expect(() => wrong(3, { x1: 999 })).toThrow('Reach 3: it does not meet reach 4.')
    expect(() => wrong(0, { share: 0.5 })).toThrow('what flows in is not what flows on')
    expect(() => wrong(53, { downstream: 0, x1: 0, y1: creek.reaches[0].y0 })).toThrow(/circle|whole discharge|flows/)
  })
})

describe('water and grains', () => {
  it('finds the depth that carries the discharge', () => {
    const depth = normalDepth(5, 8, 0.01, 0.04)
    const radius = (8 * depth) / (8 + 2 * depth)
    expect((8 * depth * radius ** (2 / 3) * 0.1) / 0.04).toBeCloseTo(5, 9)
    expect(normalDepth(0, 8, 0.01, 0.04)).toBe(0)
  })

  it('gives the thresholds goldflow publishes for gold', () => {
    const published = [0.642, 0.799, 2.905, 7.472, 29.442]
    SIZES.forEach((size, index) => expect(criticalShear(size, GOLD)).toBeCloseTo(published[index], 3))
    expect(fallSpeed(0.001, GOLD)).toBeCloseTo(
      (0.8 * 18.32 * 9.81 * 1e-6) / (18e-6 + Math.sqrt(0.75 * 18.32 * 9.81e-9)),
      9,
    )
  })

  it('thickens water as it cools, to the published values', () => {
    // IAPWS at one atmosphere, from the tables goldflow checks itself against.
    for (const [celsius, viscosity] of [
      [2, 1.6736e-6],
      [9.5, 1.3253e-6],
      [11.5, 1.252e-6],
    ])
      expect(viscosityAt(celsius) / viscosity).toBeCloseTo(1, 3)
    expect(viscosityAt(20)).toBe(1e-6)
    const cold = { ...GOLD, viscosity: viscosityAt(2) }
    expect(fallSpeed(5e-5, cold)).toBeCloseTo(0.0105, 4)
    // Fine gold needs a stronger pull in cold water, coarse gold a weaker one.
    expect(criticalShear(5e-5, cold)).toBeCloseTo(0.8118, 3)
    expect(criticalShear(1e-3, cold)).toBeCloseTo(6.5456, 3)
  })

  it('has a temperature for a season only when the record has every day of it', () => {
    const record = { label: '', byDay: new Map([['04-27', 1], ['04-28', 2]]) } // prettier-ignore
    expect(temperaturesFor(record, ['1939-04-27', '1939-04-28'])).toEqual([1, 2])
    expect(temperaturesFor(record, ['1939-04-28', '1939-04-29'])).toBeNull()
  })

  it('keeps a grain still at the threshold and caps bedload at three quarters of the water', () => {
    const threshold = criticalShear(0.003, GOLD)
    expect(motionIn(0.003, GOLD, 1, 1, threshold).mobile).toBe(false)
    expect(motionIn(0.003, GOLD, 1, 0.1, threshold * 5)).toMatchObject({ mobile: true, suspended: false })
    expect(motionIn(0.003, GOLD, 1, 0.1, threshold * 5).speed).toBeCloseTo(0.075, 12)
    expect(motionIn(0.003, GOLD, 0, 1, 500).mobile).toBe(false)
  })
})

describe('steady runs', () => {
  const run = runTransport(creek, normalFlow(creek, 3), release, options)

  it('accounts for every grain in every frame and repeats itself', () => {
    const counts = countsOverTime(run)
    for (let frame = 0; frame < 31; frame++) expect(counts.reduce((sum, state) => sum + state[frame], 0)).toBe(1000)
    expect(counts[0][0]).toBe(1000)
    const { meanTravel, ...shares } = summarize(run)
    expect(Object.values(shares).reduce((sum, share) => sum + share, 0)).toBeCloseTo(1, 12)
    expect(meanTravel).toBeGreaterThan(20)
    expect(runTransport(creek, normalFlow(creek, 3), release, options).travelled).toEqual(run.travelled)
  })

  it('carries grains further in more water, and none in none', () => {
    const travel = [0, 0.5, 3, 30].map(
      (discharge) => summarize(runTransport(creek, normalFlow(creek, discharge), release, options)).meanTravel,
    )
    expect(travel[0]).toBe(0)
    expect(travel).toEqual([...travel].sort((a, b) => a - b))
  })

  it('lets nothing rest without deposition and nothing leave its rest without remobilization', () => {
    const through = runTransport(creek, normalFlow(creek, 30), release, {
      ...options,
      duration: 7200,
      deposition: false,
    })
    expect(summarize(through).exited).toBe(1)
    expect(Math.max(...through.stops)).toBe(0)
    const stuck = runTransport(creek, normalFlow(creek, 3), release, {
      ...options,
      duration: 1e6,
      remobilization: false,
    })
    expect(Math.max(...stuck.stops)).toBe(1)
    const resting = restingByReach(stuck, creek.reaches.length, null).reduce((sum, count) => sum + count, 0)
    const gone = stuck.states.subarray(-1000).filter((state) => state === EXITED).length
    expect(resting + gone).toBe(1000)
  })
})

describe('the bed', () => {
  it('stirs nothing in low water and stops growing at the cap', () => {
    expect(stirredDepth(20, 0.064)).toBe(0)
    expect(stirredDepth(104, 0.064)).toBeCloseTo(0.088, 3)
    expect(stirredDepth(500, 0.064)).toBeCloseTo(stirredDepth(104, 0.064), 12)
  })

  it('lets grains between touching stones by the published limits', () => {
    expect(gapChance(1e-9, 0.064)).toBeCloseTo(0.0931, 4)
    expect(gapChance(0.064 * 0.16, 0.064)).toBe(0)
    expect(gapChance(0.003, 0.064)).toBeGreaterThan(0)
    expect(layerDepth(0.06)).toBeCloseTo(0.049, 3)
  })

  it('averages along the stem by the length shared', () => {
    const line = [0, 1, 2].map((index) => ({
      ...madeUpReaches()[0],
      x0: index * 10,
      x1: index * 10 + 10,
      y0: 0,
      y1: 0,
      length: 10,
      share: 1,
      downstream: index === 2 ? -1 : index + 1,
    }))
    expect([...averageAlong(buildNetwork(line), [0, 30, 60], 20)]).toEqual([10, 30, 50])
  })
})

const bed: Bed = {
  stone: creek.reaches.map(() => 0.064),
  open: 1,
  layers: 1,
  span: 150,
  exchange: true,
  slots: null,
}
const discharges = madeUpDays().map(({ discharge }) => discharge)
const storage: StorageOptions = {
  network: creek,
  days: [...discharges, ...discharges].map((discharge) => normalFlow(creek, discharge)),
  sizes: SIZES,
  kind: GOLD,
  count: 800,
  releaseDays: 2,
  sources: [0],
  bed,
  renew: renewalDays([...discharges, ...discharges], [0, 35]),
  seed: 3,
}

describe('flood storage', () => {
  const run = runStorage(storage)

  it('accounts for every grain every day, and the group only shrinks', () => {
    const { rests, stayed } = inventory(run, 1)
    for (let day = 0; day < run.days; day++) expect(rests.reduce((sum, rest) => sum + rest[day], 0)).toBe(800)
    const left = stayed.slice(1) as number[]
    expect(left[0]).toBeGreaterThan(0)
    expect(left).toEqual([...left].sort((a, b) => b - a))
    const zones = zonesBetween(run, evenEdges(creek.length), 1, run.days - 1)
    expect(zones.reduce((sum, zone) => sum + zone.stayed, 0)).toBe(left.at(-1))
    for (const { group, stayed: still, reworked, departed } of zones) expect(still + reworked + departed).toBe(group)
    expect(stayedBySize(run, 5, 1, run.days - 1).reduce((sum, size) => sum + size.stayed, 0)).toBe(left.at(-1))
  })

  it('draws the ranks again on the first rising day of each new stretch', () => {
    const days = [8, 11, 21, 9]
    expect(renewalDays([...days, ...days, ...days], [0, 4, 8])).toEqual([5, 9])
    // A stretch that opens higher than the last one closed has risen on its first day.
    expect(renewalDays([4, 6, 5, 7, 6, 3, 2, 4], [0, 3, 5])).toEqual([3, 7])
    expect(renewalDays([3, 2, 1, 1, 1], [0, 3])).toEqual([])
  })

  it('loses and invents no grain when a zone edge moves', () => {
    const totals = (edges: number[]) =>
      zonesBetween(run, edges, 1, run.days - 1).reduce(
        ({ group, stayed, rest }, zone) => ({
          group: group + zone.group,
          stayed: stayed + zone.stayed,
          rest: rest + zone.stayed + zone.reworked + zone.arrived,
        }),
        { group: 0, stayed: 0, rest: 0 },
      )
    const even = totals(evenEdges(creek.length))
    expect(totals([0, 40, 41, 300, creek.length])).toEqual(even)
    expect(totals(evenEdges(creek.length, 7, 25))).toEqual(even)
    const { rests, neverMoved } = inventory(run, 1)
    expect(even.rest).toBe(rests[2].at(-1)! + rests[3].at(-1)! - neverMoved.at(-1)!)
  })

  it('cuts zones evenly, or moved with a short one at each end', () => {
    expect(evenEdges(100, 4)).toEqual([0, 25, 50, 75, 100])
    expect(evenEdges(100, 4, 10)).toEqual([0, 10, 35, 60, 85, 100])
    const edges = [0, 10, 35, 100]
    expect([0, 9.9, 10, 35, 99, 100].map((along) => zoneAt(edges, along))).toEqual([0, 0, 1, 2, 2, 2])
  })

  it('starts grains in the reaches it is given', () => {
    const spread = runStorage({ ...storage, sources: creek.stem, count: 2000 })
    const zones = (each: typeof run) => zonesBetween(each, evenEdges(creek.length, 2), 1, 2)
    // Let go at the top, few have reached the lower half by the third day; let go everywhere, about half rest there.
    const lower = (each: typeof run) => {
      const [up, down] = zones(each)
      return down.group / (up.group + down.group)
    }
    expect(lower(spread)).toBeGreaterThan(lower(run))
  })

  it('runs days of one temperature as that temperature, and colder ones differently', () => {
    const few = { ...storage, count: 300 }
    const cold = viscosityAt(2)
    const at = (viscosities: number[] | null, viscosity?: number) =>
      runStorage({ ...few, kind: { ...GOLD, viscosity }, viscosities })
    const each = at(few.days.map(() => cold))
    expect(each.along).toEqual(at(null, cold).along)
    expect(each.along).not.toEqual(at(null).along)
  })

  it('never moves a grain under gravel', () => {
    for (let at = run.count; at < run.rest.length; at++)
      if (run.cover[at] > 0) expect(['buried', 'slot']).toContain(['', '', 'surface', 'buried', 'slot'][run.rest[at]])
    // With the gravel still, a covered grain never sees daylight.
    const still = runStorage({ ...storage, bed: { ...bed, exchange: false } })
    const [first, last] = [run.count, (run.days - 1) * run.count]
    for (let grain = 0; grain < run.count; grain++)
      if (still.cover[first + grain] > 0) expect(still.restarts[last + grain]).toBe(still.restarts[first + grain])
  })

  it('holds grains in sheltered cracks when there are any', () => {
    const cracked = (shear: number) =>
      runStorage({
        ...storage,
        bed: { ...bed, open: 0, slots: { open: 0.5, aperture: 0.02, depth: 0.1, mantle: 0, shear } },
      })
    const slots = (shear: number) => inventory(cracked(shear), 1).rests[4].at(-1)!
    expect(slots(0)).toBeGreaterThan(slots(1))
    expect(inventory(run, 1).rests[4].at(-1)).toBe(0)
  })

  it('counts repeats over seeds', () => {
    const closed = { ...bed, open: 0 }
    const [open, shut] = repeatStorage(
      { ...storage, count: 200 },
      [bed, closed].map((each, index) => ({ id: String(index), label: '', change: { bed: each } })),
      3,
      1,
      69,
    )
    expect(open).toHaveLength(3)
    const zones = zoneTrials(open, evenEdges(creek.length))
    const total = open.reduce((sum, { stayed }) => sum + stayed.reduce((a, b) => a + b, 0), 0)
    expect(zones.reduce((sum, { stayed }) => sum + stayed, 0)).toBeCloseTo(total / 3, 9)
    const left = zoneTrials(shut, [0, creek.length])[0].stayed
    expect(left).toBeLessThan(total / 3)
    for (const { least, stayed, most } of zones) expect(least <= stayed + 1e-9 && stayed <= most + 1e-9).toBe(true)
  })
})

it('ranks zones by what was left, ties sharing a place', () => {
  const zones = [5, 9, 0, 5].map((stayed) => ({ stayed }))
  expect(zones.map((_, zone) => rankOf(zones, zone))).toEqual([2, 1, null, 2])
})

it('places a distance on the main creek', () => {
  const { x0, y0 } = creek.reaches[11]
  const [x, y] = placeAlong(creek, creek.station[11])
  expect([x, y]).toEqual([expect.closeTo(x0, 6), expect.closeTo(y0, 6)])
})

describe('water between the flows of a table', () => {
  const table = new Map<number, Flow>([2, 8].map((discharge) => [discharge, normalFlow(creek, discharge)]))

  it('keeps a flow it has, and lies between two it does not', () => {
    expect(flowBetween(table, creek, 8)).toBe(table.get(8))
    const between = flowBetween(table, creek, 4)
    expect(between.filled).toBe(true)
    // Halfway in proportion, so the middle of a power law.
    expect(between.depth[5]).toBeCloseTo(Math.sqrt(table.get(2)!.depth[5] * table.get(8)!.depth[5]), 12)
    expect(Math.abs(between.shear[5] / normalFlow(creek, 4).shear[5] - 1)).toBeLessThan(0.02)
  })

  it('changes as normal flow does past either end', () => {
    for (const discharge of [0.7, 20])
      expect(flowBetween(table, creek, discharge).shear[5]).toBeCloseTo(normalFlow(creek, discharge).shear[5], 9)
    expect(Math.max(...flowBetween(table, creek, 0).depth)).toBe(0)
  })
})

describe('what was seen at the creek', () => {
  const observed =
    'sample_id,date_time,site_type,bedrock_exposed,boulders_present,cobble_pct,pebble_pct,sand_pct,x,y\n' +
    'S1,2001-07-20 18:33:00,Longitudinal_Bar,No,Many,50,30,20,570010,5878990\nS2,2001-07-20,,,,,,,,\n'
  const card =
    'site,date,wet_width_m,fines_below2_pct,gravel_2_64_pct,large_64_256_pct,temperature_c\n7,1991-09-08,6,30,20,50,11\n'
  const places =
    'site,placement,e_3157,n_3157,external_endpoint\n7,card,570100,5879000,False\n7,fiss,570400,5879000,False\n7,card_nad27,570200,5879000,False\n'
  const field =
    'date,site,watercourse,position,q_m3_s,temperature_c\n1981-06-16,2,Made-up Creek,left,,9\n1981-06-16,2,Made-up Creek,center,3.1,9\n1981-06-16,4,Made-up Creek,left,,9\n'
  const positions =
    'registration,site,map_east_3157_m,map_north_3157_m\nA,2,570300,5878900\nA,4,570900,5878900\nB,2,570350,5878900\n'

  it('is read with its place, and says when the place is a guess', () => {
    const found = readEvidence([observed, card, places, field, positions])
    expect(found.map(({ id, sure }) => [id, sure])).toEqual([
      ['sample-S1', true],
      ['card-7-card', false],
      ['card-7-fiss', false],
      ['reading-2', false],
    ])
    expect(found[0]).toMatchObject({
      date: '2001-07-20',
      rows: [
        ['Where', 'longitudinal bar'],
        ['Seen', '50% cobbles, 30% pebbles, 20% sand'],
        ['Boulders', 'many'],
        ['Bare rock', 'no'],
      ],
    })
    expect(found[3].rows).toContainEqual(['Flow', '3.1 m³/s'])
  })

  it('does without any of its files', () => {
    expect(readEvidence([null, null, null, null, null])).toEqual([])
    expect(readEvidence([null, card, null, field, null])).toEqual([])
  })
})

it('puts a study’s seasons in order', () => {
  const years = exampleStudy().seasons.at(-1)!
  expect(years.starts).toEqual([0, 35, 70])
  expect(years.days).toHaveLength(105)
  const dates = years.days.map(({ date }) => date)
  expect(dates).toEqual([...dates].sort())
})

it('draws flow and roughness within the spread asked for', () => {
  const draws = drawTransport(creek, 3, 1, { ...release, count: 200 }, options, { draws: 12, spread: 0.2 })
  for (const { discharge, roughness } of draws) {
    expect(Math.abs(discharge / 3 - 1)).toBeLessThanOrEqual(0.2)
    expect(Math.abs(roughness - 1)).toBeLessThanOrEqual(0.2)
  }
})

describe('water along the main creek', () => {
  it('means by length, and runs faster and deeper in a bigger flow', () => {
    expect(meanAlong(creek, new Float64Array(creek.reaches.length).fill(2))).toBeCloseTo(2, 9)
    const [low, high] = [1, 10].map((discharge) => normalFlow(creek, discharge))
    expect(meanAlong(creek, high.speed)).toBeGreaterThan(meanAlong(creek, low.speed))
    expect(meanAlong(creek, high.depth)).toBeGreaterThan(meanAlong(creek, low.depth))
  })
})

describe('studies', () => {
  const network =
    'reach,x0,y0,x1,y1,length_m,downstream,slope,width_m,manning_n,discharge_fraction,trap\n' +
    '0,570000,5879000,570000,5878950,50,1,0.01,8,0.04,1,0.1\n1,570000,5878950,570000,5878900,50,-1,0.01,8,0.04,1,0\n'
  const reading = (files: Record<string, string>) => (name: string) => Promise.resolve(files[name] ?? null)

  it('opens the example with nothing to fetch', () => {
    const study = exampleStudy()
    expect(study.located).toBe(false)
    expect(study.holes).toHaveLength(8)
    expect(study.holes.filter(({ rock }) => rock === null)).toHaveLength(2)
    expect(rockLevelAt(study.holes, study.holes[0].x, study.holes[0].y)).toBeCloseTo(
      study.holes[0].elevation - study.holes[0].rock!,
      9,
    )
    // The depth to rock is what carries between holes: it comes off the ground given.
    expect(rockLevelAt(study.holes, study.holes[0].x, study.holes[0].y, 100)).toBeCloseTo(100 - study.holes[0].rock!, 9)
    expect(rockLevelAt([], 0, 0, 100)).toBeNull()
    expect(rockMiss(study.holes)!.holes).toBe(6)
    expect(rockMiss(study.holes.slice(0, 1))).toBeNull()
  })

  it('needs only the reaches, and places them where the study says', async () => {
    const plain = await readStudy('own', reading({ 'derived/network.csv': network }))
    expect(plain).toMatchObject({ located: false, seasons: [], holes: [], surveys: [], reports: [], waters: [] })
    expect(plain.scenarios).toHaveLength(4)
    const placed = await readStudy(
      'own',
      reading({ 'derived/network.csv': network, 'study.json': '{"name":"Test Creek","crs":"EPSG:3157"}' }),
    )
    const [lon, lat] = placed.toLonLat(570000, 5879000)
    expect(placed.name).toBe('Test Creek')
    expect(lon).toBeCloseTo(-121.93, 1)
    expect(lat).toBeCloseTo(53.05, 1)
    await expect(readStudy('own', reading({}))).rejects.toThrow('no network.csv')
    await expect(
      readStudy('own', reading({ 'derived/network.csv': network, 'study.json': '{"crs":"EPSG:1"}' })),
    ).rejects.toThrow('EPSG:1')
  })

  it('reads logs, and takes rock from the report where there is one', async () => {
    const logs =
      'id,x,y,elevation_m,depth_m,dip_deg,azimuth_deg,top_m,bottom_m,lithology\n' +
      'T1,570010,5878990,960,20,-90,0,0,12,pebble gravel\nT1,570010,5878990,960,20,-90,0,12,20,phyllite\n'
    const open = (files: Record<string, string>) =>
      readStudy('own', reading({ 'derived/network.csv': network, 'derived/logs.csv': logs, ...files }))
    expect((await open({})).holes[0]).toMatchObject({ rock: 12, level: false, log: [{ group: 0 }, { group: 5 }] })
    const collars = 'id,reported_contact_m,source\nT1,14.5,99999\n'
    expect((await open({ 'derived/collars.csv': collars })).holes[0]).toMatchObject({
      rock: 14.5,
      site: { report: '99999' },
    })
  })

  it('sorts log words into materials', () => {
    expect(
      ['clay', 'sand/gravel', 'boulders', 'quartz vein', 'transition', 'bedrock', 'sandstone'].map(materialOf),
    ).toEqual(['fines', 'gravel', 'gravel', 'rock', 'unclear', 'rock', 'rock'])
  })

  it('splits a record at its gaps', () => {
    const days = madeUpDays()
    const later = days.map((day) => ({ ...day, date: day.date.replace('2001', '2003'), discharge: day.discharge * 2 }))
    expect(seasonsOf([...days, ...later]).map(({ id }) => id)).toEqual(['2003-04-27', '2001-04-27'])
  })

  it('refuses a water table with a reach missing', () => {
    const head = 'discharge_m3_s,reach,depth_m,velocity_m_s,shear_pa\n'
    expect(readWaterTable(head + '2,0,1,1,10\n2,1,1,1,12\n', 2).get(2)!.shear[1]).toBe(12)
    expect(() => readWaterTable(head + '2,0,1,1,10\n', 2)).toThrow('1 of 2 reaches')
  })
})

describe('one grain', () => {
  // Three grains over five days. The first is covered, bared and moved; the second stays; the third leaves.
  const run = (() => {
    const [R, M, S, B, X] = [0, 1, 2, 3, 5]
    const rest = [
      [S, S, R],
      [B, B, S],
      [S, B, M],
      [M, B, X],
      [S, B, X],
    ].flat()
    const restarts = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 0, 1, 1, 0, 1]
    const along = [10, 20, 0, 10, 20, 5, 10, 20, 8, 12, 20, 50, 30, 20, 50]
    const cover = [0, 0, 0, 0.02, 0.03, 0, 0, 0.04, 0, 0, 0.01, 0, 0, 0.02, 0]
    return {
      days: 5,
      count: 3,
      size: Uint8Array.of(0, 1, 2),
      rest: Uint8Array.from(rest),
      travelled: new Uint8Array(15).fill(1),
      restarts: Uint16Array.from(restarts),
      along: Float32Array.from(along),
      cover: Float32Array.from(cover),
    }
  })()

  it('lists each place it lay, and what it did next', () => {
    expect(staysOf(run, 0)).toMatchObject([
      { from: 0, to: 2, along: 10, first: 0, least: 0, bare: 2, then: 'moved' },
      { from: 4, to: 4, along: 30, bare: 1, then: 'stayed' },
    ])
    expect(staysOf(run, 1)).toMatchObject([{ from: 0, to: 4, bare: 1, then: 'stayed' }])
    expect(staysOf(run, 2)).toMatchObject([{ from: 1, to: 1, then: 'moved' }])
    expect(coverOf(run, 0).map((cover) => cover === null)).toEqual([false, false, false, true, false])
  })

  it('finds the ones worth a look', () => {
    expect(standouts(run)).toEqual({ buried: 1, freed: 0, covers: 0, moves: 0, far: 0 })
    expect(stayerBetween(run, 0, 15, 25)).toBe(1)
    expect(stayerBetween(run, 0, 0, 15)).toBeNull()
  })
})

describe('ground', () => {
  const grid = madeUpGround()

  it('wets a trough as Manning’s formula has it', () => {
    // A box 10 m wide with walls steep enough to stand for upright ones.
    const offsets = Array.from({ length: 401 }, (_, index) => (index - 200) * 0.1)
    const section = {
      along: 0,
      reach: 0,
      x: 0,
      y: 0,
      right: [1, 0] as [number, number],
      offsets,
      levels: offsets.map((off) => (Math.abs(off) <= 5 ? 100 : 105)),
      lowest: 200,
    }
    const wet = waterAcross(section, { discharge: 12, slope: 0.01, manning: 0.035 })!
    const depth = normalDepth(12, 10, 0.01, 0.035)
    expect(Math.abs(wet.depth / depth - 1)).toBeLessThan(0.02)
    expect(wet.spills).toBe(false)
    expect(wet.speed * wet.area).toBeCloseTo(12, 6)
    expect(wettedAt(section, 99)).toBeNull()
    expect(wettedAt(section, 106)).toMatchObject({ spills: true, width: 40 })
  })

  it('stops at a gap in the ground, and says the water runs on', () => {
    const levels = [2, 0, 0, null, 2]
    const section = { along: 0, reach: 0, x: 0, y: 0, right: [1, 0] as [number, number], offsets: [-2, -1, 0, 1, 2] }
    expect(wettedAt({ ...section, levels, lowest: 2 }, 1)).toMatchObject({ from: -1.5, to: 0, spills: true })
  })

  it('cuts square across the creek with its left bank first', () => {
    const { right, x, y, along, lowest, offsets } = sectionAt(creek, grid, 200)
    const [ax, ay] = placeAlong(creek, along - 5)
    // Right of the way it runs: a quarter turn clockwise.
    const [dx, dy] = [x - ax, y - ay]
    expect(right[0] * dy - right[1] * dx).toBeGreaterThan(0)
    expect(Math.abs(right[0] * dx + right[1] * dy)).toBeLessThan(1)
    expect(Math.abs(offsets[lowest])).toBeLessThan(2)
  })

  it('draws the creek that was cut into it', () => {
    const drainage = drain(grid)
    const options = { ...traceDefaults(), startHa: 1 }
    const { reaches, topHa, mouthHa } = traceCreek(drainage, options)
    const drawn = buildNetwork(reaches)
    const off = drawn.stem.map((reach) => nearestOnStem(creek, reaches[reach].x0, reaches[reach].y0).off)
    expect(Math.max(...off)).toBeLessThan(2)
    expect(Math.abs(drawn.length / creek.length - 1)).toBeLessThan(0.1)
    expect(mouthHa).toBeGreaterThan(topHa)
    expect(reaches.every(({ slope }) => slope > 0)).toBe(true)
    const read = traceCreek(drainage, { ...options, rise: 0.35 }).reaches
    expect(read.every(({ width }) => width > 5 && width < 16)).toBe(true)
    // From a chosen top down to a chosen mouth.
    const [head, mouth] = [placeAlong(creek, 100), placeAlong(creek, 400)]
    const part = traceCreek(drainage, { ...options, head, mouth }).reaches
    expect(Math.hypot(part[0].x0 - head[0], part[0].y0 - head[1])).toBeLessThan(31)
    expect(Math.hypot(part.at(-1)!.x1 - mouth[0], part.at(-1)!.y1 - mouth[1])).toBeLessThan(3)
    expect(() => traceCreek(drainage, { ...options, startHa: 1000 })).toThrow('hectares')
  })

  it('writes a drawn creek as a file it can read back', () => {
    const { reaches } = traceCreek(drain(grid), { ...traceDefaults(), startHa: 1 })
    const back = readReaches(csvRows(networkRows(reaches), { quote: 'needed' }))
    expect(back).toHaveLength(reaches.length)
    expect(back[3].x0).toBeCloseTo(reaches[3].x0, 2)
    expect(back[3].slope).toBeCloseTo(reaches[3].slope, 5)
    expect(back[3].z0).toBeCloseTo(reaches[3].z0!, 2)
  })
})

describe('a terrain file', () => {
  const file = (more: Partial<RasterWindow> = {}) =>
    windowGeoTiff(
      {
        epsg: 3157,
        corner: [500000, 5900000],
        cell: [2, -2],
        width: 4,
        height: 3,
        nodata: -9999,
        overview: 0,
        sources: [],
        data: Float32Array.of(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, -9999),
        ...more,
      },
      'float32',
      -9999,
      { write: writeArrayBuffer as never, read: fromArrayBuffer },
    )

  it('is read with each level at the middle of its cell', async () => {
    const { grid, epsg } = await readGround(await file())
    expect(epsg).toBe(3157)
    expect(grid).toMatchObject({ origin: [500001, 5899999], cellM: 2, width: 4, height: 3 })
    expect([...grid.values]).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, NaN])
  })

  it('is refused with a reason where distances or levels would be wrong', async () => {
    await expect(readGround(new ArrayBuffer(8))).rejects.toThrow('GeoTIFF')
    await expect(readGround(await file({ cell: [2, -3] }))).rejects.toThrow('not square')
    await expect(readGround(await file({ epsg: 4326, corner: [-122, 53] }))).rejects.toThrow('map projection')
  })
})
