import { describe, expect, it } from 'vitest'
import { copies, createItem, drawnItem, replaceItem, resize, withTurbine } from './items'
import { applyPreset, newProject, parseProject, sectionKeys, styleBook } from './model'
import { inkKeys, presets } from './palettes'
import { applying, applyStyle, styleEntry } from './settings'
import { edit, inUse, relocate, start, step, updateItems } from './state/project'
import { boardGrid, defaults, dimensions, schedule, seasonFrames, studyFrame } from './export/options'
import { examples, requestedExample } from './examples'

const p = newProject(true)
const box = createItem(p, 'box', 'default', 'box')
const other = { ...newProject(false), units: 'ft' as const }

describe('editable examples', () => {
  it('prepares fresh, portable projects with a camera and layers for every object', () => {
    for (const { id, label, build } of examples) {
      const sample = requestedExample(new URLSearchParams('example=' + id))!.build()
      expect(sample.site.name).toBe(label)
      expect(sample.site.source).toBe(id === 'riverfront' ? 'city' : 'blank')
      expect(sample.camera).toEqual(sample.views[0].pose)
      expect(sample.items.length).toBeGreaterThan(0)
      expect(parseProject(JSON.parse(JSON.stringify(sample)))).toEqual(sample)
      sample.items[0].name = 'Edited'
      expect(build().items[0].name).not.toBe('Edited')
    }
  })
  it('gives explicit sites and the blank mode precedence over examples', () => {
    for (const query of [
      'example=missing',
      'example=riverfront&blank=1',
      'example=symbols&point=1,2',
      'example=courtyard&centre=0,0',
    ])
      expect(requestedExample(new URLSearchParams(query))).toBeUndefined()
  })
})

it('keeps reported turbine dimensions and ignores incomplete or impossible sizes', () => {
  const turbine = parseProject(withTurbine(p, '135,127')).items[0]
  expect(turbine).toMatchObject({ kind: 'turbine', h: 198.5, w: 127, x: 0, z: 0 })
  for (const invalid of [null, '135', '90,190', '50,0', 'Infinity,2', '6000,100'])
    expect(withTurbine(p, invalid)).toBe(p)
})

describe('diagram styles', () => {
  it('validates all 27 distinct palettes and round-trips their settings', () => {
    expect(presets).toHaveLength(27)
    expect(new Set(presets.map((v) => v.name)).size).toBe(27)
    expect(new Set(presets.map((v) => JSON.stringify(v.ink))).size).toBe(27)
    const library = presets.map((look, index) => {
      expect(look.id).toBe(index + 1)
      expect(Object.keys(look.ink).sort()).toEqual([...inkKeys].sort())
      const style = applyPreset(p.style, look)
      return styleEntry({ ...p, style }, look.name)
    })
    expect(styleBook.parse(JSON.parse(JSON.stringify(library)))).toEqual(library)
  })
  it('limits a style to the overlap of saved and requested settings', () => {
    const saved = styleEntry(other, 'Sun only', ['sun'])
    expect(applying(saved, sectionKeys)).toEqual(['sun'])
    expect(applyStyle(p, saved, ['context'])).toBe(p)
    const next = applyStyle(p, saved)
    expect(next.style.ink.sun).toBe(other.style.ink.sun)
    expect(next.style.ink.building).toBe(p.style.ink.building)
    expect(next.style.ink.paper).toBe(p.style.ink.paper)
    expect(next.units).toBe('m')
    expect(next.site).toBe(p.site)
    expect(next.clock).toBe(p.clock)
    expect(applyStyle(p, styleEntry(other, 'All')).units).toBe('ft')
  })
})
describe('project edits', () => {
  it('replaces drawings without stale points or a degenerate width and keeps their location and label', () => {
    const line = drawnItem(p, 'line', 'default', 'guide', [
      [13, 0],
      [13, 32],
    ])
    const replacement = replaceItem({ ...line, name: 'Gate' }, createItem(p, 'pin', 'another', 'new'))
    const saved = parseProject({ ...p, items: [replacement] })
    expect(saved.items[0]).toMatchObject({
      id: 'guide',
      group: 'default',
      kind: 'pin',
      x: 13,
      z: 16,
      name: 'Gate',
      caption: true,
    })
    expect(saved.items[0].w).toBeGreaterThan(1)
    expect(saved.items[0].points).toBeUndefined()
    expect(line.points).toHaveLength(2)
  })
  it('treats consecutive slider events as one edit and clears redo on a new branch', () => {
    const first = edit(start(p), { ...p, radius: 220 }, 'radius', 100)
    const second = edit(first, { ...p, radius: 300 }, 'radius', 120)
    const third = edit(second, { ...p, radius: 355 }, 'radius', 1300)
    expect(second.past).toEqual([p])
    expect(third.past).toHaveLength(2)
    const undo = step(third, 'undo')
    expect(undo.present.radius).toBe(300)
    expect(step(undo, 'redo').present.radius).toBe(355)
    expect(edit(undo, p).future).toEqual([])
  })
  it('protects locked layers and honours locked proportions and clone IDs', () => {
    const source = { ...p, items: [box] }
    const [copy] = copies(source, ['box'], 5, () => 'copy')
    expect(copy).toMatchObject({ id: 'copy', x: 5, z: 5 })
    expect(resize(box, 'w', box.w * 2).h).toBe(box.h * 2)
    expect(resize({ ...box, locked: false }, 'w', box.w * 2).h).toBe(box.h)
    const locked = { ...source, groups: [{ ...source.groups[0], locked: true }] }
    expect(updateItems(locked, ['box'], () => null).items).toEqual([box])
    expect(copies(locked, ['box'], 5)).toHaveLength(0)
  })
  it('saves centred drawings and rejects duplicate IDs, missing groups, invalid geometry and external media', () => {
    const area = drawnItem(p, 'area', 'default', 'area', [
      [3, 2],
      [7, 3],
      [3, 10],
    ])
    expect(area).toMatchObject({ x: 5, z: 6, w: 4, d: 8 })
    const project = { ...p, items: [box, area] }
    expect(parseProject(JSON.parse(JSON.stringify(project)))).toEqual(project)
    expect(() => parseProject({ ...project, items: [box, box] })).toThrow()
    expect(() => parseProject({ ...project, items: [{ ...box, group: 'missing' }] })).toThrow()
    expect(() => parseProject({ ...project, items: [{ ...area, points: [] }] })).toThrow()
    expect(() => parseProject({ ...project, assets: { asset: 'https://example.org/a.png' } })).toThrow()
    expect(() => parseProject({ ...project, background: 'absent' })).toThrow()
  })
  it('drops stale site edits on relocation and only packs media still used', () => {
    const project = {
      ...p,
      items: [{ ...box, texture: 'texture' }],
      changes: { one: { height: 52 } },
      hideTrees: ['t'],
      background: 'sky',
      assets: { texture: 'a', sky: 'b', unused: 'c' },
    }
    const blank = relocate(project, { ...p.site, source: 'blank' })
    expect(blank.changes).toEqual({})
    expect(blank.hideTrees).toEqual([])
    expect(blank.style.basemap).toBe('none')
    expect(relocate(blank, p.site).style.basemap).toBe('diagram')
    expect(inUse(blank).assets).toEqual({ sky: 'b', texture: 'a' })
    expect(project.assets.unused).toBe('c')
  })
})
describe('sheets and drawings', () => {
  it('orders calendar batches, clamps each month and avoids redundant physical models', () => {
    const batch = { ...defaults(p), batch: true, day: 31, months: [5, 1, 11] }
    const shots = schedule(p, batch)
    expect(shots).toHaveLength(9)
    expect(shots[0]).toEqual({ date: '2026-02-28', minute: 540 })
    expect(shots.at(-1)).toEqual({ date: '2026-12-31', minute: 900 })
    expect(schedule(p, { ...batch, layout: 'sequence' })).toHaveLength(3)
    expect(schedule(p, { ...batch, format: 'video' })).toHaveLength(3)
    expect(schedule(p, { ...batch, format: 'glb' })).toHaveLength(1)
    const seasons = { ...batch, layout: 'seasons' as const }
    expect(schedule(p, seasons)).toHaveLength(1)
    const frames = seasonFrames(p, seasons)
    expect(frames).toHaveLength(9)
    expect(frames[0]).toEqual({ date: '2026-06-30', minute: 540 })
    expect(frames[4]).toEqual({ date: '2026-09-30', minute: 720 })
    expect(frames[8]).toEqual({ date: '2026-12-31', minute: 900 })
  })
  it('matches paper orientation and switches layers independently for the analysis sheet', () => {
    const options = defaults(p)
    const size = dimensions({ ...options, aspect: 'vertical' }, { width: 1280, height: 720 })
    expect(size).toMatchObject({ width: 1152, height: 2048 })
    expect(size.pdfHeight).toBeGreaterThan(size.pdfWidth)
    expect(boardGrid(9, false)).toEqual({ columns: 3, rows: 3 })
    const sheets = [0, 1, 2, 3].map((i) => studyFrame(p, options, i).style.show)
    expect(sheets.map((v) => v.landUse)).toEqual([true, false, false, false])
    expect(sheets.map((v) => v.rings)).toEqual([false, true, false, false])
    expect(sheets.map((v) => v.sun)).toEqual([false, false, true, false])
    expect(sheets.map((v) => v.trees)).toEqual([false, false, false, true])
    const wash = { map: 0.12, road: 0.14, water: 0.26, park: 0.32 }
    expect(studyFrame(p, { ...options, wash }, 1).style).toMatchObject({
      mapOpacity: 0.12,
      roadOpacity: 1,
      waterOpacity: 0.26,
      parkOpacity: 0.32,
    })
    expect(studyFrame(p, { ...options, wash }, 3).style).toMatchObject({
      mapOpacity: 0.12,
      roadOpacity: 0.14,
      waterOpacity: 1,
      parkOpacity: 1,
    })
  })
})
