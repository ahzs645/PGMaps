import { act, create } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import { withWindowTimers } from '@/lib/testing/windowTimers'
import { StyledSelect } from '@/components/ui/form-field'
import type { Cloud } from '../../cloud'
import { LocationInset } from './LocationInset'

const importRenderer = vi.hoisted(() => vi.fn())
vi.mock('../../../LidarMap', () => {
  importRenderer()
  return {
    LidarMap: () => <div data-context-map="enabled" />,
  }
})

vi.mock('@/components/ui/map', () => ({ useMap: () => ({ map: null, isLoaded: false }) }))
vi.mock('@/components/ui/map-layers', () => ({ MapFillLayer: () => null }))

const cloud: Cloud = {
  id: '3792',
  label: 'Pre-thinning',
  size: 80,
  crs: 26911,
  sourceCount: 24348492,
  origin: [402050, 5693542],
  positions: new Float32Array([0.1, 0.7, 1, 79, 79, 14]),
  ids: new Uint32Array([0, 1]),
  source: 'fixture',
  heightRange: [1, 14],
  models: [],
}

it('loads the map module only on opt-in, resets per dataset and omits the control on private files', async () => {
  vi.stubGlobal('window', withWindowTimers({ setTimeout, clearTimeout }))
  let view: ReturnType<typeof create>
  act(() => {
    view = create(<LocationInset cloud={cloud} />)
  })
  const maps = () => view.root.findAllByProps({ 'data-context-map': 'enabled' })
  const chooser = () =>
    view.root.findAllByType(StyledSelect).find((node) => node.props['aria-label'] === 'Location basemap')
  try {
    expect(maps()).toHaveLength(0)
    expect(chooser()?.props.value).toBe('none')
    expect(importRenderer).not.toHaveBeenCalled()
    const core = { ...cloud, id: '1-19', crs: 3157, elevation: Float64Array.of(612, 623) }
    act(() => view.update(<LocationInset cloud={core} />))
    act(() => chooser()!.props.onChange({ target: { value: 'terrain' } }))
    expect(view!.root.findAllByProps({ 'data-location-grid': '' })).toHaveLength(1)
    expect(importRenderer).not.toHaveBeenCalled()
    act(() => view.update(<LocationInset cloud={cloud} />))
    act(() => chooser()!.props.onChange({ target: { value: 'satellite' } }))
    expect(view!.root.findAllByProps({ 'data-location-grid': '' })).toHaveLength(1)
    expect(view!.root.findByProps({ role: 'status' }).children.join('')).toContain('Loading basemap')
    await act(async () => vi.dynamicImportSettled())
    expect(importRenderer).toHaveBeenCalledOnce()
    expect(maps()).toHaveLength(1)
    act(() => view.update(<LocationInset cloud={{ ...cloud, id: '3793' }} />))
    expect(chooser()?.props.value).toBe('none')
    expect(maps()).toHaveLength(0)
    act(() => chooser()!.props.onChange({ target: { value: 'map' } }))
    expect(maps()).toHaveLength(1)
    expect(importRenderer).toHaveBeenCalledOnce()
    const potree: Cloud = {
      ...cloud,
      id: 'local',
      crs: 0,
      local: { normalized: false, format: -1, originZ: 45, segments: false, withheld: 0, potree: true },
    }
    act(() => view.update(<LocationInset cloud={potree} />))
    expect(chooser()).toBeUndefined()
    expect(maps()).toHaveLength(0)
    const labels = view!.root.findAllByType('text').map((label) => label.children.join(''))
    expect(labels).toContain('Local XY')
    expect(labels).toContain('+Y')
    expect(labels).not.toContain('Grid N')
    expect(labels).not.toContain('EPSG:0')
    expect(view!.root.findAllByType('span').some((el) => el.children.includes('Relative Z'))).toBe(true)
    act(() =>
      view.update(
        <LocationInset
          cloud={{ ...cloud, local: { normalized: true, format: 3, originZ: 0, segments: false, withheld: 0 } }}
        />,
      ),
    )
    expect(chooser()).toBeUndefined()
    expect(maps()).toHaveLength(0)
  } finally {
    act(() => view.unmount())
    vi.unstubAllGlobals()
  }
})
