import { readFileSync } from 'node:fs'
import { decode } from 'fast-png'
import { describe, expect, it } from 'vitest'
import { RELIEF_VIEWS, reliefValues, reliefViewInfo } from '@pgmaps/geo-toolkit/terrain/relief'
import {
  applyPreset,
  changeLook,
  changeSettings,
  DEFAULT_RELIEF_LENS,
  flipLight,
  presetInUse,
} from '@/features/relief-lens/reliefLensState'
import {
  fitRelief,
  groundNote,
  isSized,
  reliefChoices,
  reliefPresets,
  reliefSizes,
  startRelief,
  withSize,
} from '../src/relief/choices'
import { measureRelief, paintRelief, reliefPicture, type ReliefGrid } from '../src/relief/picture'
import { trails } from '../src/ski/trails'
import { hills } from '../src/ski/catalogue'
import { plannerHill } from '../src/ski/planner'
import { skiGrid, skiReliefGrid } from '../src/ski/terrain'

const quiet = new AbortController().signal
const corners: ReliefGrid['coordinates'] = [
  [0, 1],
  [1, 1],
  [1, 0],
  [0, 0],
]
function grid(width: number, height: number, cell: number, z: (x: number, y: number) => number): ReliefGrid {
  const elevations = new Float32Array(width * height)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) elevations[y * width + x] = z(x * cell, y * cell)
  return { width, height, cellSizeMeters: cell, elevations, coordinates: corners }
}
/** Rolling ground with a bank 1 m high and 12 m wide across the middle. */
const rolling = (width: number, height: number, cell = 2) =>
  grid(
    width,
    height,
    cell,
    (x, y) => 600 + 8 * Math.sin(x / 90) + 5 * Math.cos(y / 70) + (Math.abs(x - 200) < 6 ? 1 : 0),
  )
const view = (id: (typeof RELIEF_VIEWS)[number]['id'], metres = 20) =>
  changeSettings(DEFAULT_RELIEF_LENS, { view: id, ...withSize(metres) })

describe('what a grid can show', () => {
  it('offers every view on 1 m ground and only what 16 m ground holds', () => {
    expect(reliefChoices(1).map((c) => c.view)).toEqual(RELIEF_VIEWS.map((v) => v.id))
    const coarse = reliefChoices(16)
    expect(coarse.map((c) => c.view)).not.toContain('combined')
    expect(coarse.map((c) => c.view)).not.toContain('local-dominance')
    expect(coarse.find((c) => c.view === 'topographic-position')?.label).toBe('Standing out, 50–500 m')
    // Nothing that compares a point with its surroundings survives where no size fits.
    expect(reliefChoices(200).some((c) => isSized(c.view) || c.view === 'topographic-position')).toBe(false)
  })
  it.each([1, 1.04, 2, 4.1, 8.3, 16, 30])('keeps sizes and presets at least four cells across at %f m', (cell) => {
    const sizes = reliefSizes(cell)
    expect(sizes.length).toBeGreaterThan(1)
    for (const m of sizes) expect(m / cell).toBeGreaterThanOrEqual(4)
    const views = reliefChoices(cell).map((c) => c.view)
    for (const { settings } of reliefPresets(cell)) {
      expect(views).toContain(settings.view)
      if (isSized(settings.view)) expect(sizes).toContain(settings.radius)
    }
    const start = startRelief(cell)
    expect(views).toContain(start.settings.view)
    expect(presetInUse(start)).not.toBeNull()
    expect(fitRelief(start, cell)).toBe(start)
  })
  it('moves a state from fine ground to one the coarse grid can draw', () => {
    expect(fitRelief(view('red-relief', 10), 16).settings).toMatchObject({ view: 'red-relief', radius: 80 })
    expect(fitRelief(view('combined'), 16).settings.view).toBe('multi-hillshade')
    expect(fitRelief(view('topographic-position'), 16).settings.positionScale).toBe('broad')
    expect(fitRelief(view('topographic-position'), 2).settings.positionScale).toBe('colours')
  })
  it('says plainly what coarse ground leaves out', () => {
    expect(groundNote(1.03)).toBe('One height every 1 m. Banks, ditches, old roads and terraces can show.')
    expect(groundNote(16)).toMatch(/every 16 m\. This is coarse ground.*narrower than about 65 m.*not in it/)
  })
})

describe('a relief picture', () => {
  it.each(RELIEF_VIEWS.map((v) => v.id))('measures %s in strips exactly as in one piece', async (id) => {
    const g = rolling(230, 260)
    // Missing ground stays clear.
    for (let i = 0; i < 40; i++) g.elevations[230 * 130 + i] = NaN
    const { settings } = view(id)
    const strips = await measureRelief(g, settings, quiet)
    const whole = reliefValues(g, settings, { quality: 'light' })
    for (const name of ['value', 'slope', 'shade', 'facing', 'channels'] as const) {
      expect(strips[name]?.length, name).toBe(whole[name]?.length)
      let worst = 0
      whole[name]?.forEach((v, i) => {
        const other = strips[name]![i]
        if (Number.isNaN(v)) expect(other).toBeNaN()
        else worst = Math.max(worst, Math.abs(v - other))
      })
      expect(worst, name).toBeLessThan(1e-3)
    }
    const picture = paintRelief(g, view(id), strips)
    const image = decode(picture.png)
    expect(image).toMatchObject({ width: 230, height: 260 })
    expect(picture.legend.length).toBeGreaterThanOrEqual(2)
    for (const { color, label } of picture.legend) {
      expect(color).toMatch(/^#[0-9a-f]{6}$/)
      expect(label).not.toMatch(/NaN|undefined|Infinity/)
    }
  })
  it('draws a 1 m bank as raised and stretches the colours to the ground', async () => {
    const g = rolling(230, 120)
    const { png, legend, range } = await reliefPicture(g, view('local-relief'), quiet)
    expect(range[0]).toBeCloseTo(-range[1], 6)
    expect(range[1]).toBeGreaterThan(0.2)
    expect(range[1]).toBeLessThan(1.2)
    expect(legend.map((e) => e.label.split(' · ')[0])).toEqual(['Sunk', 'Level with its surroundings', 'Raised'])
    const image = decode(png)
    const pixel = (i: number) =>
      image.palette ? image.palette[image.data[i]] : [...image.data.slice(i * 4, i * 4 + 3)]
    const bank = pixel(60 * 230 + 100),
      foot = pixel(60 * 230 + 108)
    expect(bank[0]).toBeGreaterThan(bank[2] + 40)
    expect(foot[2]).toBeGreaterThan(foot[0])
  })
  it('takes the light from true north on a grid that leans', async () => {
    // A plane falling to the west, on a grid whose top edge faces 90° (east): west is the bottom.
    const g = { ...grid(20, 20, 1, (_, y) => 100 - y * 0.3), north: 90 }
    const lit = async (azimuth: number) =>
      (await measureRelief(g, { ...view('hillshade').settings, sunAzimuth: azimuth, exaggeration: 1 }, quiet))
        .value[210]
    expect(await lit(270)).toBeGreaterThan((await lit(0)) + 0.1)
    expect(await lit(270)).toBeGreaterThan((await lit(90)) + 0.2)
    const facing = await measureRelief(g, view('aspect').settings, quiet)
    expect(facing.facing![210]).toBeCloseTo(270, 0)
  })
  it('gives slope in real degrees however the heights are exaggerated', async () => {
    const g = grid(40, 40, 2, (x) => Math.max(0, x - 40) * Math.tan((30 * Math.PI) / 180))
    for (const exaggeration of [1, 3]) {
      const state = changeSettings(view('slope'), { exaggeration })
      const values = await measureRelief(g, state.settings, quiet)
      const { legend } = paintRelief(g, changeLook(state, { contrast: 1 / reliefViewInfo('slope').contrast }), values)
      expect(legend.at(-1)?.label).toMatch(/^Steep · (29|30|31)°$/)
    }
  })
  it('colours the ground below a water level and says it is not a forecast', async () => {
    const g = rolling(120, 100)
    const values = await measureRelief(g, view('hillshade').settings, quiet)
    const dry = paintRelief(g, view('hillshade'), values)
    const wet = paintRelief(g, { ...view('hillshade'), waterLevel: 700 }, values)
    expect(wet.legend.length).toBe(dry.legend.length + 1)
    expect(wet.legend.at(-1)?.label).toBe('Below 700.0 m · a level surface, not a flood forecast')
    const [r, , b] = [1, 3, 5].map((i) => parseInt(wet.legend.at(-1)!.color.slice(i, i + 2), 16))
    expect(b).toBeGreaterThan(r + 40)
  })
  it('stops between strips', async () => {
    const stop = new AbortController()
    const run = measureRelief(rolling(400, 400), view('sky-view').settings, stop.signal)
    stop.abort()
    await expect(run).rejects.toThrow('Cancelled')
  })
  it('turns the light half way round and back', () => {
    const start = applyPreset(DEFAULT_RELIEF_LENS, reliefPresets(2).find((p) => p.id === 'low-sun')!)
    expect(flipLight(start).settings.sunAzimuth).toBe(135)
    expect(flipLight(flipLight(start)).settings).toEqual(start.settings)
  })
})

describe('relief over the bundled hills', () => {
  for (const { id, ride } of hills)
    it('draws every view the ' + id + ' grid can carry', async () => {
      const { items } = trails(id)
      const { hill } = await plannerHill(
        items,
        async (name) =>
          new Uint8Array(
            readFileSync(
              new URL('../../../vendor/hart-ski-hill/public/hills/' + ride.package + '/' + name, import.meta.url),
            ),
          ),
      )
      const g = skiReliefGrid(skiGrid(hill))
      expect(g.cellSizeMeters).toBe({ hart: 2, revelstoke: 16, troll: 12 }[id])
      const choices = reliefChoices(g.cellSizeMeters)
      expect(choices.some((c) => c.view === 'combined')).toBe(id === 'hart')
      for (const { view } of choices) {
        const state = fitRelief(changeSettings(startRelief(g.cellSizeMeters), { view }), g.cellSizeMeters)
        const { png } = await reliefPicture(g, state, quiet)
        const image = decode(png)
        expect(image, view).toMatchObject({ width: g.width, height: g.height })
        expect(new Set(image.data).size, view).toBeGreaterThan(20)
      }
    })
})
