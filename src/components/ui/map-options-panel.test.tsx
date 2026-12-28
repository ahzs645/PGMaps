import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'

import { DEFAULT_MAP_OPTIONS, type MapOptions } from '@/lib/mapOptions/mapOptions'
import { setMapCoordinateFormat } from './map-coordinate-format'
import { MapOptionsPanel, type MapOptionsPanelProps } from './map-options-panel'

function render(props: Partial<Omit<MapOptionsPanelProps, 'options'>> & { options?: Partial<MapOptions> } = {}) {
  const onChange = vi.fn()
  let renderer!: ReactTestRenderer
  act(() => {
    renderer = create(
      <MapOptionsPanel {...props} options={{ ...DEFAULT_MAP_OPTIONS, ...props.options }} onChange={onChange} />,
    )
  })
  return { renderer, onChange, root: renderer.root }
}

const text = (node: ReactTestInstance): string =>
  node.children.map((child) => (typeof child === 'string' ? child : text(child))).join('')

const button = (root: ReactTestInstance, label: string) =>
  root.find((node) => node.type === 'button' && text(node) === label)

const rangeNamed = (root: ReactTestInstance, name: string) =>
  root.find((node) => node.type === 'input' && node.props.type === 'range' && node.props['aria-label'] === name)

const ranges = (root: ReactTestInstance) =>
  root.findAll((node) => node.type === 'input' && node.props.type === 'range').map((node) => node.props['aria-label'])

describe('MapOptionsPanel', () => {
  it('shows every section by default, with terrain off and no filter inputs', () => {
    const { root, renderer } = render()
    const groups = root.findAll((node) => node.type === 'div' && node.props.role === 'group')
    const names = groups.map((node) => node.props['aria-label']).filter(Boolean)
    expect(names).toEqual(['Unit system', 'Coordinate format', 'Bearing reference', 'Terrain analysis'])
    expect(button(root, 'Metric').props['aria-pressed']).toBe(true)
    expect(button(root, 'DD').props.title).toBe('Decimal degrees')
    expect(button(root, 'Off').props['aria-pressed']).toBe(true)
    expect(root.find((node) => node.type === 'input' && node.props.type === 'checkbox').props.checked).toBe(true)
    expect(ranges(root)).toEqual([])
    act(() => renderer.unmount())
  })

  it('shows only the sections and kinds asked for, under a page’s own names', () => {
    const { root, renderer } = render({
      sections: ['terrain'],
      terrainKinds: ['slope', 'aspect'],
      labels: { slope: 'Avalanche slope angle' },
    })
    expect(root.findAll((node) => node.type === 'button' && text(node) === 'Metric')).toHaveLength(0)
    const chips = root
      .find((node) => node.props.role === 'group' && node.props['aria-label'] === 'Terrain analysis')
      .findAllByType('button')
      .map(text)
    expect(chips).toEqual(['Off', 'Avalanche slope angle', 'Slope aspect'])
    act(() => renderer.unmount())
  })

  it('offers the temperature choice only to a page that asks for the weather group', () => {
    const { root, onChange, renderer } = render({ sections: ['units', 'weather'] })
    expect(button(root, 'Air').props['aria-pressed']).toBe(true)
    act(() => button(root, 'Feels like').props.onClick())
    expect(onChange.mock.calls).toEqual([[{ temperatureDisplay: 'feels-like' }]])
    act(() => renderer.unmount())
    const plain = render()
    expect(plain.root.findAll((node) => node.type === 'button' && text(node) === 'Feels like')).toHaveLength(0)
    act(() => plain.renderer.unmount())
  })

  it('reports each choice as a patch', () => {
    const { root, onChange, renderer } = render()
    act(() => button(root, 'Imperial').props.onClick())
    act(() => button(root, 'Magnetic').props.onClick())
    act(() =>
      root
        .find((node) => node.type === 'input' && node.props.type === 'checkbox')
        .props.onChange({ target: { checked: false } }),
    )
    act(() => button(root, 'Elevation band').props.onClick())
    expect(onChange.mock.calls).toEqual([
      [{ units: 'imperial' }],
      [{ bearingReference: 'magnetic' }],
      [{ contours: false }],
      [{ terrainAnalysis: 'elevation' }],
    ])
    act(() => renderer.unmount())
  })

  it('shows only the inputs the chosen kind reads, and switches a kind off when pressed again', () => {
    const slope = render({ sections: ['terrain'], options: { terrainAnalysis: 'slope' } })
    expect(ranges(slope.root)).toEqual(['Terrain opacity'])
    act(() => button(slope.root, 'Slope angle').props.onClick())
    expect(slope.onChange).toHaveBeenLastCalledWith({ terrainAnalysis: null })
    act(() => slope.renderer.unmount())

    const custom = render({ sections: ['terrain'], options: { terrainAnalysis: 'custom', units: 'imperial' } })
    expect(ranges(custom.root)).toEqual([
      'Terrain opacity',
      'Lowest elevation',
      'Highest elevation',
      'Gentlest slope',
      'Steepest slope',
    ])
    expect(text(custom.root.findByProps({ 'data-map-options-panel': '' }))).toContain('1,640 ft')
    expect(button(custom.root, 'N').props['aria-pressed']).toBe(true)
    expect(button(custom.root, 'S').props['aria-pressed']).toBe(false)
    act(() => custom.renderer.unmount())

    const shade = render({ sections: ['terrain'], options: { terrainAnalysis: 'shade' } })
    expect(ranges(shade.root)).toEqual(['Terrain opacity', 'Time of day'])
    act(() => shade.renderer.unmount())
  })

  it('keeps a range’s thumbs from crossing, and edits aspects, opacity and the shade time', () => {
    const custom = render({ sections: ['terrain'], options: { terrainAnalysis: 'custom' } })
    act(() => rangeNamed(custom.root, 'Lowest elevation').props.onChange({ target: { value: '2500' } }))
    act(() => rangeNamed(custom.root, 'Steepest slope').props.onChange({ target: { value: '20' } }))
    act(() => rangeNamed(custom.root, 'Terrain opacity').props.onChange({ target: { value: '35' } }))
    act(() => button(custom.root, 'NE').props.onClick())
    act(() => button(custom.root, 'S').props.onClick())
    expect(custom.onChange.mock.calls).toEqual([
      [{ minElevation: 2000 }],
      [{ maxSlope: 35 }],
      [{ terrainOpacity: 0.35 }],
      [{ aspects: ['N', 'E'] }],
      [{ aspects: ['N', 'NE', 'E', 'S'] }],
    ])
    act(() => custom.renderer.unmount())

    const shade = render({ sections: ['terrain'], options: { terrainAnalysis: 'shade', shadeMinutes: 9 * 60 + 30 } })
    const time = rangeNamed(shade.root, 'Time of day')
    expect(time.props.value).toBe(9 * 60 + 30)
    expect(time.props['aria-valuetext']).toBe('09:30')
    const checkbox = () => shade.root.find((node) => node.type === 'input' && node.props.type === 'checkbox')
    expect(checkbox().props.checked).toBe(false)
    act(() => time.props.onChange({ target: { value: String(14 * 60 + 15) } }))
    expect(shade.onChange).toHaveBeenLastCalledWith({ shadeMinutes: 14 * 60 + 15 })
    act(() => checkbox().props.onChange({ target: { checked: true } }))
    expect(shade.onChange).toHaveBeenLastCalledWith({ shadeMinutes: null })
    act(() => shade.renderer.unmount())

    // Leaving "Now" fixes the present time of day, to the slider's step.
    vi.useFakeTimers({ now: new Date(2026, 11, 18, 16, 53) })
    try {
      const following = render({ sections: ['terrain'], options: { terrainAnalysis: 'shade' } })
      expect(rangeNamed(following.root, 'Time of day').props['aria-valuetext']).toBe('Now')
      act(() =>
        following.root
          .find((node) => node.type === 'input' && node.props.type === 'checkbox')
          .props.onChange({ target: { checked: false } }),
      )
      expect(following.onChange).toHaveBeenLastCalledWith({ shadeMinutes: 17 * 60 })
      act(() => following.renderer.unmount())
    } finally {
      vi.useRealTimers()
    }
  })

  it('reads and sets the app-wide coordinate format rather than a copy of its own', () => {
    const { root, onChange, renderer } = render({ sections: ['units'] })
    try {
      expect(button(root, 'DD').props['aria-pressed']).toBe(true)
      act(() => button(root, 'UTM').props.onClick())
      expect(button(root, 'UTM').props['aria-pressed']).toBe(true)
      expect(onChange).not.toHaveBeenCalled()
      act(() => setMapCoordinateFormat('dms'))
      expect(button(root, 'DMS').props['aria-pressed']).toBe(true)
    } finally {
      act(() => setMapCoordinateFormat('dd'))
      act(() => renderer.unmount())
    }
  })
})
