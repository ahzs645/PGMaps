import { drawSheet, tileCorners, sheetStyle } from './sheetTiles'
import { describe, expect, it } from 'vitest'
import { strToU8, unzipSync, zipSync } from 'fflate'
import { newAssets, openSession, writeProject } from './project'
import { checkDeparture } from './departure'
import { archivePrefix, tileId } from './streetTiles'
import { fontRanges } from './streetTransfer'
import { ONLINE_STYLE_CREDIT } from './streetStyle'
import {
  addProjectMap,
  bundleProject,
  projectReader,
  projectParts,
  bundleLimit,
  mapBounds,
  openProjectFile,
  streetIndex,
  withoutMap,
  type PaperMap,
  type StreetMap,
} from './projectMaps'

const id = tileId(6, 32, 31)
const meta = strToU8(JSON.stringify({ vector_layers: [], attribution: ONLINE_STYLE_CREDIT }))
const prefix = archivePrefix([{ id, length: 2 }], [-2, 1, 2, 3], 12, meta.length)
const street: StreetMap = {
  kind: 'streets',
  name: 'Test area',
  tiles: new Uint8Array([...prefix, ...meta, 26, 0]),
  fonts: fontRanges.map(() => new Uint8Array([10, 0])),
}
const paper: PaperMap = {
  kind: 'pdf',
  name: 'Grid',
  registration: {
    page: 1,
    crs: 'EPSG:3857',
    corners: [
      [1, 2],
      [2, 2],
      [2, 1],
      [1, 1],
    ],
    errorM: 0.2,
  },
  // A minimal frame header for the dimension and byte-preservation checks.
  image: new Uint8Array([255, 216, 255, 192, 0, 11, 8, 0, 128, 0, 128, 1, 1, 17, 0, 255, 217]),
  source: strToU8('%PDF-1.7\n%%EOF'),
}
const project = { ...addProjectMap(addProjectMap(newAssets(), street), paper), notes: [], forms: [] }
describe('Field project map bundles', () => {
  it('reports a sparse street index even when the archive itself opens', () => {
    expect(checkDeparture(project).problems.join()).toMatch(/Test area.*missing tiles/)
  })
  it('reopens a maps-only project, retains the active page, registration, document and local tile bytes', () => {
    const packed = bundleProject(project)
    const restored = openProjectFile(packed)
    expect(restored).toEqual(project)
    expect(mapBounds(restored.maps![1])).toEqual([1, 1, 2, 2])
    const area = restored.maps![0] as StreetMap
    expect(streetIndex(area).get(id)).toEqual(new Uint8Array([26, 0]))
    const remaining = withoutMap(openSession(restored, [], []), 0)
    expect(remaining.activeMap).toBe(0)
    expect(remaining.maps).toEqual([paper])
    expect(withoutMap(remaining, 0).activeMap).toBe(-1)
    expect(() => writeProject(restored)).toThrow(/ZIP/)
  })
  it('keeps a registered image from an older device without inventing a PDF', () => {
    const imageOnly = { ...paper, source: undefined }
    const file = bundleProject({ ...project, maps: [imageOnly], activeMap: -1 })
    expect(openProjectFile(file)).toMatchObject({ activeMap: -1, maps: [imageOnly] })
    expect(unzipSync(file)['0.pdf']).toBeUndefined()
  })
  it('renders the registered crop in order and joins adjacent tiles in Web Mercator', async () => {
    const box = [0.1, 0.2, 0.6, 0.5] as [number, number, number, number]
    const crops: number[][] = []
    const frames = await drawSheet({ width: 2400, height: 2400, box }, true, async (crop, i) => {
      expect(crops.length).toBe(i)
      crops.push(crop.box)
      expect(crop.width).toBe(i === 0 ? 600 : 2400)
      return paper.image
    })
    expect(crops).toEqual([
      box,
      [0.1, 0.2, 0.3, 0.25],
      [0.4, 0.2, 0.3, 0.25],
      [0.1, 0.45, 0.3, 0.25],
      [0.4, 0.45, 0.3, 0.25],
    ])
    const corners = tileCorners(paper.registration.corners)
    expect(corners.map((c, i) => c[[0, 1, 3, 2][i]])).toEqual([
      [1, 2],
      [2, 2],
      [1, 1],
      [2, 1],
    ])
    expect(corners[0][2]).toEqual(corners[3][0])
    expect(corners[0][1]).toEqual(corners[1][0])
    expect(corners[0][2][1]).toBeGreaterThan(1.5)
    const style = sheetStyle('overview', paper.registration.corners, ['a', 'b', 'c', 'd'])
    expect(style.layers.map((l) => l.id)).toEqual([
      'paper',
      'field-sheet',
      'field-sheet-0',
      'field-sheet-1',
      'field-sheet-2',
      'field-sheet-3',
    ])
    const packed = bundleProject({ ...project, maps: [street, { ...paper, ...frames }] })
    expect(openProjectFile(packed).maps![1]).toEqual({ ...paper, ...frames })
    const entries = unzipSync(packed)
    delete entries['1-q2.jpg']
    expect(() => openProjectFile(zipSync(entries, { level: 0 }))).toThrow()
  })
  it('uses bounded range reads and reuses attachments on export, including projects beyond eight maps', () => {
    const maps = Array(16).fill(street)
    const p = { ...project, maps, activeMap: 15 }
    expect(projectParts(p)).toContain(street.tiles)
    const bytes = bundleProject(p)
    const job = projectReader(bytes.length)
    let step = job.next()
    while (!step.done) {
      const { start, end } = step.value
      expect(end - start).toBeLessThan(bytes.length)
      step = job.next(bytes.slice(start, end))
    }
    expect(step.value.maps).toHaveLength(16)
    expect(step.value.activeMap).toBe(15)
    expect(() => projectReader(bundleLimit + 1).next()).toThrow(/256/)
    expect(() => bundleProject({ ...project, maps: [paper, { ...paper, quadrants: [paper.image] }] })).toThrow()
  })
  it('rejects truncation, changed bytes, missing fonts, unknown members and compressed archives', () => {
    const file = bundleProject(project)
    const entries = unzipSync(file)
    expect(() => openProjectFile(file.subarray(0, file.length - 1))).toThrow()
    file[50] ^= 1
    expect(() => openProjectFile(file)).toThrow()
    expect(() => openProjectFile(zipSync(entries, { level: 6 }))).toThrow()
    expect(() => openProjectFile(zipSync({ ...entries, '../other': paper.image }, { level: 0 }))).toThrow()
    delete entries['0-0-255.pbf']
    expect(() => openProjectFile(zipSync(entries, { level: 0 }))).toThrow()
  })
  it('rejects invalid map selections, unsafe registration, truncated frames and corrupt tile directories', () => {
    expect(() => bundleProject({ ...project, activeMap: 2 })).toThrow()
    const bad = { ...paper, registration: { ...paper.registration, errorM: 7 } }
    expect(() => bundleProject({ ...project, maps: [street, bad] })).toThrow()
    expect(() => bundleProject({ ...project, maps: [street, { ...paper, image: paper.image.slice(0, -1) }] })).toThrow()
    const tiles = street.tiles.slice()
    tiles[127] = 2
    expect(() => streetIndex({ ...street, tiles })).toThrow()
    expect(() => addProjectMap({ ...project, maps: Array(16).fill(paper) }, paper)).toThrow(/16/)
  })
})
