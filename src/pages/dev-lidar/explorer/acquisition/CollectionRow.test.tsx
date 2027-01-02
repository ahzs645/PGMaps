import { expect, it, vi } from 'vitest'
import { PlaybackControls } from '@pgmaps/geo-toolkit/ui'
import { provideWindowTimers } from '@/lib/testing/windowTimers'
import { renderLayer } from '../structure/layerHarness'
import { FORMAT, MAX_FILE_BYTES } from './acquisition'
import { OcclusionRow } from './OcclusionRow'
import { ScannerRow } from './ScannerRow'

provideWindowTimers()
vi.mock('@pgmaps/geo-toolkit/visualizations/react', () => ({ PointScene: () => null }))

const scanner = (hash = '#with=scanner') =>
  renderLayer((c, extras) => <ScannerRow c={c} extras={extras} />, 'Acquisition JSON file', hash)
const occlusion = (hash = '#with=occlusion') =>
  renderLayer((c, extras) => <OcclusionRow c={c} extras={extras} />, 'Acquisition JSON file', hash)

const header = { format: FORMAT, source: 'survey', title: 'Plot scan', frame: 'UTM 10N in metres' }
const station = { id: 'A', quality: 'measured', xyz: [500010, 5970010, 2], time: 0 }
const grid = {
  origin: [500020, 5970020, 0],
  size: 0.5,
  cells: [
    { index: [0, 0, 0], state: 'hit', hits: 5, misses: 4, blocked: 1, fraction: 0.1 },
    { index: [1, 0, 0], state: 'occluded', hits: 0, misses: 0, blocked: 3, fraction: 1 },
    { index: [2, 0, 0], state: 'unobserved', hits: 0, misses: 0, blocked: 0 },
  ],
}

it('opens one file for two layers and shows the one that was asked for', async () => {
  const { extras, press, text, eye, act } = await occlusion('')
  await eye()
  expect(extras().shown).toHaveLength(0)
  await press('Show synthetic example')
  expect(extras().shown.map((e) => e.key)).toEqual(['occlusion'])
  expect(text().match(/Synthetic example/g)!.length).toBeGreaterThanOrEqual(2)
  expect(extras().scanner.geometry).toBeNull()
  await act(() => extras().scanner.show(true))
  expect(extras().shown.map((e) => e.key)).toEqual(['scanner', 'occlusion'])
  await act(() => extras().acquisition.close())
  expect(extras().shown).toHaveLength(0)
})

it('starts with what the scanner could not see, and filters by class and blocked fraction', async () => {
  const { extras, load, press, label, text, act } = await occlusion()
  await load({ ...header, occlusion: grid })
  expect(extras().acquisition.placement).toMatchObject({ spot: 'map', matched: true })
  expect(extras().acquisition.voxels!.cells.map((c) => c.state)).toEqual(['occluded', 'unobserved'])
  await press('Inspect first')
  expect(text()).toContain('Occluded')
  expect(label('Occlusion inspection')).toBeDefined()
  await press('Next visible item')
  expect(text()).toContain('Unavailable')
  // A filter renumbers the voxels, so the pick goes.
  await press('Show hit cells')
  expect(extras().acquisition.cell).toBeNull()
  expect(extras().acquisition.voxels!.cells).toHaveLength(3)
  await act(() => extras().acquisition.pickCell(2))
  await press('Blocked fraction')
  expect(extras().acquisition.cell).toBe(2)
  await act(() => extras().acquisition.setOcclusion({ range: [0.2, 0.3] }))
  expect(text()).toContain('No voxels match these filters.')
  expect(extras().occlusion.geometry).toBeNull()
  await press('Show all')
  expect(extras().acquisition.voxels!.cells).toHaveLength(3)
  expect(text()).not.toContain('Synthetic example')
})

it('steps, plays and stops along a path', async () => {
  const { extras, press, label, act, root, fold } = await scanner()
  await press('Show synthetic example')
  const a = () => extras().acquisition
  const playback = () => root.findByType(PlaybackControls).props
  await act(() => playback().onFrameChange(3))
  expect(a().item).toBe(3)
  expect(label('Scanner inspection')).toBeDefined()
  await act(() => playback().onPlayingChange(true))
  await act(() => playback().onFrameChange(4))
  expect([a().playing, a().item]).toEqual([true, 4])
  // Picking in the scene stops the playback where it was.
  await act(() => extras().scanner.pick!(a().items!.samples.length))
  expect(a().playing).toBe(false)
  expect(playback().frame).toBe(0)
  await act(() => playback().onPlayingChange(true))
  expect(a().item).toBe(0)
  await fold()
  expect(a().playing).toBe(false)
  await act(() => extras().pick(null))
  expect(label('Scanner inspection')).toBeUndefined()
})

it('follows the path that was picked, and never hides the last one by changing the active path', async () => {
  const { extras, press, act } = await scanner()
  await press('Show synthetic example')
  const a = () => extras().acquisition
  await press('All paths')
  expect(a().scannerOptions).toMatchObject({ paths: [0, 1], active: 0 })
  await act(() => extras().scanner.pick!(a().items!.tracks[1].offset))
  expect(a().scannerOptions!.active).toBe(1)
  await press('Active only')
  expect(a().scannerOptions).toMatchObject({ paths: [1], active: 1 })
  await press('Show trajectory ' + a().source.file!.data.paths[1].id)
  expect(a().scannerOptions).toMatchObject({ paths: [1], showPath: false })
})

it('says when the file lacks the product, shows the other, and keeps the file after a rejected one', async () => {
  const { extras, load, text } = await scanner()
  await load({ ...header, occlusion: grid })
  expect(extras().shown.map((e) => e.key)).toEqual(['occlusion'])
  expect(text()).toContain('This file has no scanner path or stations.')
  await load({ ...header, stations: [station] })
  expect(extras().acquisition.items!.count).toBe(1)
  await load('', MAX_FILE_BYTES + 1)
  expect(text()).toContain('Choose a JSON file up to 32 MiB.')
  await load('{')
  expect(text()).toContain('The selected file contains invalid JSON.')
  expect(text()).toContain('The open file was kept.')
  expect(extras().acquisition.source.file!.data.title).toBe('Plot scan')
  expect(extras().code).not.toMatch(/500010|Plot/)
})
