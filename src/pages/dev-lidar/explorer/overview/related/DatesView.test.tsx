import type { ReactNode } from 'react'
import { act, create } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import { provideWindowTimers } from '@/lib/testing/windowTimers'
import { optionsFromChildren } from '@/components/ui/styled-select'
import { PointScene } from '@pgmaps/geo-toolkit/visualizations/react'
import type { Cloud } from '../../cloud'
import { HOME, VIEWS } from '../../viewState'
import { DatesView } from './DatesView'
import { RelatedSurveys } from './RelatedSurveys'
import { COLLECTION, REVELSTOKE } from './surveys'

provideWindowTimers()

vi.mock('@pgmaps/geo-toolkit/visualizations/react', () => ({
  PointScene: () => null,
  SizedChart: ({ children }: { children: (width: number) => ReactNode }) => children(650),
}))

const pre: Cloud = {
  id: '3792',
  label: 'Pre',
  source: 'fixture',
  sourceCount: REVELSTOKE['3792'].count,
  origin: [402050, 5693542],
  crs: 26911,
  size: 80,
  heightRange: [0, 3],
  models: [],
  positions: Float32Array.of(0, 0, 0, 3, 3, 3),
  ids: Uint32Array.of(17, 27),
  rgb: Uint8Array.of(1, 2, 3, 4, 5, 6),
}
const post: Cloud = {
  ...pre,
  id: '3793',
  label: 'Post',
  heightRange: [-0.3, 3],
  sourceCount: REVELSTOKE['3793'].count,
  positions: Float32Array.of(0, 0, -0.3, 3, 3, 3),
  rgb: Uint8Array.of(127, 30, 55, 81, 44, 68),
}

describe('Comparison of survey dates', () => {
  it('links the two cameras and colour controls with independent inspection and synchronized filtering', async () => {
    let renderer: ReturnType<typeof create>
    await act(async () => {
      renderer = create(<DatesView cloud={post} other={pre} />)
    })
    const root = renderer!.root
    const scenes = () => root.findAllByType(PointScene).map((n) => n.props)
    const labelled = (s: string) => root.findByProps({ 'aria-label': s })
    const change = (s: string, value: string) => act(async () => labelled(s).props.onChange({ target: { value } }))
    expect(scenes().map((s) => s.label)).toEqual([
      'Pre-thinning · 6 Apr 2024 point cloud',
      'Post-thinning · 10 May 2025 point cloud',
    ])
    expect(scenes()[0].bounds).toBe(scenes()[1].bounds)
    const camera = { ...HOME, azimuth: 1.234 }
    await act(async () => scenes()[1].onCameraChange(camera))
    expect(scenes().map((s) => s.camera)).toEqual([camera, camera])
    await change('Linked camera orientation', 'Top')
    expect(scenes().map((s) => s.camera)).toEqual([VIEWS.Top, VIEWS.Top])
    await act(async () => labelled('Fit both views').props.onClick())
    expect(scenes().map((s) => s.camera)).toEqual([HOME, HOME])
    await act(async () => scenes()[0].onPick(1))
    expect(scenes().map((s) => s.selected)).toEqual([1, null])
    expect(optionsFromChildren(labelled('Shared point colours').props.children)).toContainEqual(
      expect.objectContaining({ value: 'RGB', label: 'True colour (RGB)' }),
    )
    await change('Shared point colours', 'RGB')
    expect(scenes().map((s) => s.colors)).toEqual([pre.rgb, post.rgb])
    expect(scenes()[0].colors).toBe(pre.rgb)
    expect(scenes()[1].colors).toBe(post.rgb)
    expect(scenes()[0].selected).toBe(1)
    await change('Show a height band in both scenes', '0')
    expect(scenes().map((s) => s.positions.length)).toEqual([0, 3])
    expect(scenes().map((s) => s.selected)).toEqual([null, null])
    expect(
      root.findAllByProps({ role: 'status' }).some((s) => s.children.join('').includes('No sampled returns')),
    ).toBe(true)
    await change('Height band width', '1')
    expect(scenes().map((s) => s.positions.length)).toEqual([6, 6])
    const highest = root.findAllByType('button').find((s) => String(s.props['aria-label']).startsWith('2 to 3 m'))!
    await act(async () => highest.props.onClick())
    expect(scenes().map((s) => s.positions.length)).toEqual([3, 3])
    await act(async () => scenes()[1].onPick(0))
    expect(root.findAllByProps({ role: 'status' }).some((s) => s.children.join('').includes('Return 27'))).toBe(true)
    await act(async () => highest.props.onKeyDown({ key: 'Escape' }))
    expect(scenes().map((s) => s.positions.length)).toEqual([6, 6])
    await act(async () => renderer!.unmount())
  })
  it('does not offer true colour when one of the flights lacks RGB values', async () => {
    let renderer!: ReturnType<typeof create>
    await act(async () => {
      renderer = create(<DatesView cloud={pre} other={{ ...post, rgb: undefined }} />)
    })
    const selector = renderer.root.findByProps({ 'aria-label': 'Shared point colours' })
    expect(optionsFromChildren(selector.props.children).some((o) => o.value === 'RGB')).toBe(false)
    expect(selector.props.value).toBe('Forest')
    await act(async () => renderer.unmount())
  })
  it('explains an incompatible pair and provides a link to the collection', async () => {
    let renderer: ReturnType<typeof create>
    await act(async () => {
      renderer = create(<DatesView cloud={pre} other={pre} />)
    })
    const root = renderer!.root
    expect(root.findAllByType(PointScene)).toHaveLength(0)
    expect(root.findByType('a').props.href).toBe(COLLECTION)
    await act(async () => renderer!.unmount())
  })
})

describe('Collection navigation', () => {
  it('opens the nearest footprint or the full catalogue without exposing unrelated surveys', async () => {
    const select = vi.fn(),
      open = vi.fn()
    const core = { ...pre, crs: 3157, id: '1-19' }
    const plots = ['3792', '1-19', '14-6', '0-28', '11-11', '4-12', 'local']
    let renderer: ReturnType<typeof create>
    await act(async () => {
      renderer = create(<RelatedSurveys cloud={core} plots={plots} select={select} open={open} />)
    })
    const root = renderer!.root
    expect(root.findAllByType('a')).toHaveLength(0)
    const [catalogue, nearest, ...more] = root.findAllByType('button')
    expect(more).toHaveLength(2)
    await act(async () => nearest.props.onClick())
    expect(select).toHaveBeenCalledWith('4-12')
    await act(async () => catalogue.props.onClick())
    expect(open).toHaveBeenCalledWith('catalog')
    await act(async () => renderer!.unmount())
  })
  it('links to a missing record and only offers comparison once both records are available', async () => {
    const select = vi.fn(),
      open = vi.fn()
    const show = (plots: string[]) => <RelatedSurveys cloud={pre} plots={plots} select={select} open={open} />
    let renderer: ReturnType<typeof create>
    await act(async () => {
      renderer = create(show(['3792']))
    })
    const root = renderer!.root
    const compare = () => root.findAllByType('button').find((b) => b.children.includes('Compare dates'))
    expect(compare()).toBeUndefined()
    expect(root.findAllByType('a').map((a) => a.props.href)).toContain(REVELSTOKE['3793'].url)
    await act(async () => renderer!.update(show(['3792', '3793'])))
    const button = (name: string) => root.findAllByType('button').find((b) => b.props['aria-label'] === name)!
    expect(button('Current survey · Pre-thinning · 6 Apr 2024').props.disabled).toBe(true)
    await act(async () => button('Open Post-thinning · 10 May 2025').props.onClick())
    expect(select).toHaveBeenCalledWith('3793')
    await act(async () => compare()!.props.onClick())
    expect(open).toHaveBeenCalledWith('dates')
    await act(async () => renderer!.unmount())
  })
})
