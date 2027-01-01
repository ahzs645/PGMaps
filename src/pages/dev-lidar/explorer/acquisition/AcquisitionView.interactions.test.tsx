import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import { provideWindowTimers } from '@/lib/testing/windowTimers'
import { PointScene } from '@pgmaps/geo-toolkit/visualizations/react'
import { PlaybackControls } from '@pgmaps/geo-toolkit/ui'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { downloadText } from '@/lib/download'
import { Interval, ScaleBar } from '../DisplayControls'
import { AcquisitionView } from './AcquisitionView'
import { FORMAT, MAX_FILE_BYTES, parseAcquisition } from './acquisition'

provideWindowTimers()

vi.mock('@pgmaps/geo-toolkit/visualizations/react', () => ({ PointScene: () => null }))
vi.mock('@/lib/download', () => ({ downloadText: vi.fn() }))
vi.mock('@/hooks/useIsMobile', () => ({ useIsMobile: () => false }))

const data = {
  format: FORMAT,
  source: 'survey',
  title: 'Local survey A',
  frame: 'Local east north up',
  stations: [{ id: 'A', quality: 'measured', xyz: [-1, 0, 1.5], time: 0 }],
}
function renderView() {
  let view!: ReactTestRenderer
  act(() => {
    view = create(<AcquisitionView />)
  })
  return {
    scene: () => view.root.findByType(PointScene).props,
    text: () => JSON.stringify(view.toJSON()),
    click: (name: string) => act(() => view.root.findByProps({ 'aria-label': name }).props.onClick()),
    button: (name: string) =>
      act(() =>
        view.root
          .findAllByType('button')
          .find((b) => b.children.includes(name))!
          .props.onClick(),
      ),
    pick: (index: number) => act(() => view.root.findByType(PointScene).props.onPick(index)),
    playback: () => view.root.findByType(PlaybackControls).props,
    scale: () => view.root.findByType(ScaleBar).props,
    field: (name: string) => view.root.findByProps({ 'aria-label': name }).props,
    mode: (value: string) =>
      act(() =>
        view.root
          .findAllByType(SegmentedControl)
          .find((x) => x.props.label === 'Acquisition view')!
          .props.onChange(value),
      ),
    filter: (range: [number, number] | null) => act(() => view.root.findByType(Interval).props.onChange(range)),
    upload: async (text: () => Promise<string>, size = 90) => {
      await act(async () => {
        await view.root
          .findByProps({ type: 'file' })
          .props.onChange({ currentTarget: { files: [{ text, size }], value: 'file.json' } })
      })
    },
    dispose: () => act(() => view.unmount()),
  }
}
describe('scanner and occlusion viewer', () => {
  it('links visible records to the inspector, clears an outdated pick and exposes the timed positions', () => {
    const v = renderView()
    try {
      expect(v.scene().label).toContain('Synthetic example')
      const before = v.scene().positions.length
      act(() => v.scene().onPick(0))
      expect(v.text()).toContain('Hit pulses')
      v.click('Next visible item')
      expect(v.scene().selected).toBe(1)
      v.click('Show hit cells')
      expect(v.scene().selected).toBeNull()
      expect(v.scene().positions.length).toBeLessThan(before)
      v.filter([0.7, 0.8])
      expect(v.scene().positions).toHaveLength(0)
      expect(v.text()).toContain('No voxels match')
      v.filter(null)
      v.mode('scans')
      expect(v.scene().voxelSize).toBeUndefined()
      v.click('Next frame')
      expect(v.scene().selected).toBe(1)
      expect(v.text()).toContain('Mobile pass')
      v.click('Show scanner path')
      expect(v.scene().positions).toHaveLength(9)
      act(() => v.scene().onPick(2))
      expect(v.text()).toContain('Station 3')
    } finally {
      v.dispose()
    }
  })
  it('validates imports, keeps the previous session on failures and resets to a labelled example', async () => {
    const v = renderView()
    try {
      await v.upload(async () => JSON.stringify(data))
      expect(v.scene().label).toContain('Local survey')
      expect(v.scene().positions).toHaveLength(3)
      expect(v.text()).not.toContain('Trajectory playback')
      expect(v.text()).not.toContain('Early to late')
      act(() => v.scene().onPick(0))
      expect(v.text()).toContain('measured')
      await v.upload(async () => '{')
      expect(v.text()).toContain('invalid JSON')
      expect(v.scene().selected).toBe(0)
      await v.upload(async () => JSON.stringify({ ...data, stations: [] }))
      expect(v.text()).toContain('Include stations')
      const read = vi.fn(async () => JSON.stringify(data))
      await v.upload(read, MAX_FILE_BYTES + 1)
      expect(read).not.toHaveBeenCalled()
      expect(v.scene().selected).toBe(0)
      v.click('Download synthetic example JSON')
      const [file, name] = vi.mocked(downloadText).mock.calls.at(-1)!
      expect(name).toBe('synthetic-acquisition.json')
      expect(parseAcquisition(JSON.parse(file)).source).toBe('synthetic')
      v.click('Return to synthetic example')
      expect(v.scene().label).toContain('Synthetic example')
      expect(v.scene().selected).toBeNull()
      expect(v.text()).not.toContain('The current view was kept.')
    } finally {
      v.dispose()
    }
  })
  it('links multi-path sample picks and playback to the correct path without stepping onto another track or station', () => {
    const v = renderView()
    try {
      v.mode('scans')
      expect(v.scale().domain).toEqual([0, 32])
      v.click('Show trajectory Return pass')
      expect(v.scene().positions.length / 3).toBe(81 + 41 + 3)
      expect(v.scale().domain).toEqual([0, 68])
      const positions = v.scene().positions
      v.pick(81)
      expect(v.field('Active trajectory').value).toBe(1)
      expect(v.playback().frameCount).toBe(41)
      expect(v.playback().frame).toBe(0)
      expect(v.scale().picked).toBe(48)
      v.click('Next frame')
      expect(v.scene().selected).toBe(82)
      expect(v.scale().picked).toBe(48.5)
      expect(v.scene().positions).toBe(positions)
      v.pick(121)
      v.click('Next frame')
      expect(v.scene().selected).toBe(121)
      v.pick(122)
      expect(v.field('Inspect station').value).toBe(0)
      expect(v.field('Active trajectory').value).toBe(1)
      expect(v.scale().picked).toBeUndefined()
      v.pick(80)
      v.click('Next frame')
      expect(v.scene().selected).toBe(80)
      v.click('Show trajectory Mobile pass')
      expect(v.scene().selected).toBeNull()
      expect(v.field('Active trajectory').value).toBe(1)
      expect(v.scale().domain).toEqual([48, 68])
      expect(v.scene().positions.length / 3).toBe(41 + 3)
      v.click('Show trajectory Return pass')
      expect(v.scene().positions.length / 3).toBe(3)
      v.pick(0)
      expect(v.text()).toContain('Station 1')
      v.click('Show trajectory Mobile pass')
      expect(v.field('Active trajectory').value).toBe(0)
      expect(v.scene().selected).toBeNull()
      expect(v.scale().domain).toEqual([0, 32])
      v.button('All paths')
      act(() => v.field('Active trajectory').onChange({ target: { value: '1' } }))
      expect(v.scale().domain).toEqual([0, 68])
      expect(v.playback().frameCount).toBe(41)
      v.click('Next frame')
      expect(v.scene().selected).toBe(82)
      v.button('Active only')
      expect(v.scale().domain).toEqual([48, 68])
      expect(v.scene().positions.length / 3).toBe(41 + 3)
      v.click('Show scanner path')
      v.click('Show scan stations')
      expect(v.scene().positions.length).toBe(0)
      v.button('Show all')
      expect(v.scale().domain).toEqual([0, 68])
      expect(v.scene().positions.length / 3).toBe(81 + 41 + 3)
    } finally {
      v.dispose()
    }
  })
})
