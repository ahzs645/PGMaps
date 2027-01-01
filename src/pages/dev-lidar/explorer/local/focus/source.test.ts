import { expect, it, vi } from 'vitest'
import { NAZKO, type Cloud } from '../../cloud'
import { NO_FILTERS } from '../../sceneData'
import { HOME, readView } from '../../viewState'
import { detailView, focusRequest, focusSource, registerPotree } from './source'

function sample(): Cloud {
  return {
    id: 'local',
    label: 'Example',
    source: 'fixture',
    crs: 3005,
    size: 100,
    origin: [1122154.332, 404878.923],
    sourceCount: 120,
    heightRange: [0, 2],
    positions: Float32Array.of(30, 40, 0, 60, 60, 2),
    xy: Float64Array.of(29.99999981, 40.00000013, 60, 60),
    ids: Uint32Array.of(0, 130),
    rgb: Uint8Array.of(10, 20, 30, 40, 50, 60),
    models: ['fm', 'sat'].map((id) => ({ id, label: id, instance: Int32Array.of(0, 22) })),
    local: {
      normalized: false,
      originZ: 134.57,
      segments: true,
      withheld: 0,
      format: 3,
      potree: true,
      rgbBits: 16,
      potreeRgbDivisor: 256,
    },
  }
}
function files() {
  const file = (name: string) => new File(['example'], name)
  return { hierarchy: file('hierarchy.bin'), metadata: file('metadata.json'), octree: file('octree.bin') }
}
const options = { normalized: false, depth: 1, epsg: 3005, groundId: -1 as const }

it('binds a Potree session to the exact overview and retains source precision and RGB scaling', () => {
  const cloud = sample(),
    raw = files()
  expect(focusSource(cloud)).toBeNull()
  registerPotree(cloud, raw, options)
  const source = focusSource(cloud)!
  expect(source.kind).toBe('potree')
  expect(focusSource({ ...cloud })).toBeNull()
  const request = focusRequest(source, cloud, 0, 5)
  if (!request.options) throw Error('Expected a local Potree request.')
  expect(request.files).toBe(raw)
  expect(request.options).toEqual({
    ...options,
    focus: {
      x: cloud.origin[0] + 29.99999981,
      y: cloud.origin[1] + 40.00000013,
      width: 5,
      id: 0,
      originZ: 134.57,
      rgbBits: 16,
      rgbDivisor: 256,
    },
  })
  expect(JSON.stringify(cloud)).not.toContain('hierarchy')
  expect(() => focusRequest(source, { ...cloud }, 0, 10)).toThrow(/matching Potree/)
  for (const row of [-1, 0.5, 2, NaN])
    expect(() => focusRequest(source, cloud, row, 10)).toThrow(/return in the overview/)
  const focused = sample()
  registerPotree(focused, raw, request.options)
  expect(focusSource(focused)).toBeNull()
  registerPotree(cloud, files(), options)
  expect(() => focusRequest(source, cloud, 0, 10)).toThrow(/matching Potree/)
})

it('uses the original file binding when a lazy dialog loads a later module instance', async () => {
  const cloud = sample()
  registerPotree(cloud, files(), options)
  const source = focusSource(cloud)!
  vi.resetModules()
  const dialog = await import('./source')
  expect(dialog.focusSource(cloud)).toBeNull()
  expect(dialog.focusRequest(source, cloud, 0, 10)).toMatchObject({ options: { focus: { id: 0, width: 10 } } })
  registerPotree(cloud, files(), options)
  expect(() => dialog.focusRequest(source, cloud, 0, 10)).toThrow(/matching Potree/)
})

it('offers Nazko only for the full overview with every tile attached, never a second detail crop', () => {
  const cloud = { ...sample(), local: undefined, id: NAZKO }
  const survey = { overview: 'blob:test', tiles: Array.from({ length: 25 }, () => new Blob()) }
  expect(focusSource(cloud)).toBeNull()
  expect(focusSource(cloud, { ...survey, tiles: survey.tiles.slice(1) })).toBeNull()
  const source = focusSource(cloud, survey)!
  expect(focusRequest(source, cloud, 1, 10)).toEqual({
    width: 10,
    x: cloud.origin[0] + 60,
    y: cloud.origin[1] + 60,
    id: 130,
    origin: cloud.origin,
    tiles: survey.tiles,
  })
  for (const plot of [
    { ...cloud, detailTile: 4 },
    { ...cloud, size: 5 },
    { ...cloud, id: '3792' },
  ]) {
    expect(focusSource(plot, survey)).toBeNull()
    expect(() => focusRequest(source, plot, 1, 10)).toThrow(/Nazko overview/)
  }
})

it('keeps the chosen return, model, colours and orientation but starts detail free of plot filters', () => {
  const cloud = sample()
  const overview = readView(
    cloud,
    '#view=voxels&model=sat&color=rgb&fit=1&ghost=1&h=0,1&segment=0&axis=x&center=44&limit=25000&zoom=8&dx=22&dy=-20&az=-59&el=7&edl=1&min=3',
  )
  const parent = { s: overview.state, camera: overview.camera }
  const detail = { ...cloud, size: 5, ids: Uint32Array.of(130, 0) }
  const hash = detailView(parent, detail, 0)
  const result = readView(detail, hash)
  expect(result.picked).toBe(1)
  expect(result.state).toMatchObject({
    mode: 'points',
    model: 'sat',
    attribute: 'rgb',
    edl: true,
    filters: NO_FILTERS,
    ghost: false,
    fit: false,
    budget: 750000,
    minimum: 1,
  })
  expect(result.camera).toEqual({ ...HOME, azimuth: -59, elevation: 7 })
  expect(parent.s.filters.section?.center).toBe(44)
  expect(parent.camera.zoom).toBe(8)
  expect(readView(detail, detailView(parent, detail, 999)).picked).toBeNull()
})
