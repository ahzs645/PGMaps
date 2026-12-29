import { describe, expect, it } from 'vitest'
import { averageAlong, gapChance, layerDepth, stirredDepth } from './bed'
import { madeUpDays, madeUpReaches } from './creek'
import { criticalShear, fallSpeed, motionIn } from './grain'
import { buildNetwork, nearestOnStem, type Reach } from './network'
import { renewalDays, runStorage, type Bed, type StorageOptions } from './storage'
import { exampleStudy, materialOf, readStudy, readWaterTable, rockLevelAt, rockMiss, seasonsOf } from './study'
import { countsOverTime, EXITED, restingByReach, runTransport, summarize, type Release } from './transport'
import { drawTransport, repeatStorage } from './trials'
import { meanAlong, normalDepth, normalFlow } from './water'
import { inventory, stayedBySize, zonesBetween } from './zones'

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
  renew: renewalDays(discharges, 2),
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
    const zones = zonesBetween(run, creek.length, 1, run.days - 1)
    expect(zones.reduce((sum, zone) => sum + zone.stayed, 0)).toBe(left.at(-1))
    for (const { group, stayed: still, reworked, departed } of zones) expect(still + reworked + departed).toBe(group)
    expect(stayedBySize(run, 5, 1, run.days - 1).reduce((sum, size) => sum + size.stayed, 0)).toBe(left.at(-1))
  })

  it('draws the ranks again on the first rising day of each repeat', () => {
    expect(renewalDays([8, 11, 21, 9], 3)).toEqual([5, 9])
    expect(renewalDays([3, 2, 1], 3)).toEqual([])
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
    const { zones, totals } = repeatStorage({ ...storage, count: 200 }, 3, 1, 69)
    expect(totals).toHaveLength(3)
    expect(zones.reduce((sum, { stayed }) => sum + stayed, 0)).toBeCloseTo(totals.reduce((a, b) => a + b, 0) / 3, 9)
    for (const { least, stayed, most } of zones) expect(least <= stayed + 1e-9 && stayed <= most + 1e-9).toBe(true)
  })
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
