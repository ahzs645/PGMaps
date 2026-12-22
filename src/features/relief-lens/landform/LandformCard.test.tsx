import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import type { GroundWindow } from '@pgmaps/geo-toolkit/terrain/dem-grid'
import { measureLandform } from '@pgmaps/geo-toolkit/terrain/landform'
import { LandformCard, type LandformCardProps, type LandformCardState } from './LandformCard'
import { LandformRecords } from './LandformRecords'
import { LANDFORM_RECORD_SOURCES } from './records'

// Node has no screen width: this is the desktop's panel.
vi.mock('@/hooks/useIsMobile', () => ({ useIsMobile: () => false }))
// The (i) bubbles measure the window, which Node has none of.
vi.mock('@/components/ui/info-tip', () => ({ InfoTip: () => null }))

/** A cone 6 m high and 50 m across at the base, on level ground. */
const cone: GroundWindow = {
  width: 201,
  height: 201,
  elevations: Float32Array.from(
    { length: 201 * 201 },
    (_, k) => 600 + 6 * Math.max(0, 1 - Math.hypot((k % 201) - 100, Math.floor(k / 201) - 100) / 25),
  ),
  cellSizeMeters: 1,
  center: [-122.75, 53.9],
  bounds: [-122.7515, 53.8991, -122.7485, 53.9009],
  centerCell: [100, 100],
  demZoom: 15,
}

function render(state: LandformCardState, props: Partial<LandformCardProps> = {}) {
  let tree!: ReactTestRenderer
  act(() => {
    tree = create(<LandformCard state={state} source="Test heights" onClose={() => {}} {...props} />)
  })
  return tree
}
const words = (tree: ReactTestRenderer) => {
  const read = (node: unknown): string =>
    typeof node === 'string'
      ? node
      : Array.isArray(node)
        ? node.map(read).join('')
        : node
          ? read((node as { children: unknown }).children)
          : ''
  return read(tree.toJSON()).replace(/\u00a0/g, ' ')
}
const button = (tree: ReactTestRenderer, name: string) =>
  tree.root.findAll(
    (node) => node.type === 'button' && node.findAll(() => true).some((part) => part.children.includes(name)),
  )[0]

describe('LandformCard', () => {
  it('shows the measurement, its source and precision, the records, and turns the light', () => {
    const flip = vi.fn()
    const tree = render(
      { status: 'ready', result: measureLandform(cone) },
      { onFlipLight: flip, records: <p>the records</p> },
    )
    const text = words(tree)
    expect(text).toContain('Raised ground')
    expect(text).toMatch(/Stands (5\.9|6\.0) m above/)
    expect(text).toContain('Test heights, 1.0 m cells')
    expect(text).toContain('the records')
    expect(tree.root.findAllByType('canvas')).toHaveLength(1)
    act(() => button(tree, 'Light from the other side').props.onClick())
    expect(flip).toHaveBeenCalledOnce()
  })

  it('has a face for waiting, failing, a gap and nothing found, and no light button without ground', () => {
    const retry = vi.fn()
    expect(words(render({ status: 'loading' }))).toContain('Reading and measuring')
    const failed = render({ status: 'error', message: 'No connection.' }, { onRetry: retry, onFlipLight: () => {} })
    expect(words(failed)).toContain('No connection.')
    act(() => button(failed, 'Try again').props.onClick())
    expect(retry).toHaveBeenCalledOnce()
    const gap = render({ status: 'ready', result: { status: 'no-data' } }, { onFlipLight: () => {} })
    expect(words(gap)).toContain('No heights here')
    for (const tree of [failed, gap]) expect(button(tree, 'Light from the other side')).toBeUndefined()
    const flat = measureLandform({ ...cone, elevations: new Float32Array(201 * 201).fill(600) })
    expect(words(render({ status: 'ready', result: flat }))).toContain('Nothing stands out')
  })
})

describe('LandformRecords', () => {
  it('lists each source as it stands: found, none, failed or still being read', () => {
    const [roads, permits, minfile] = LANDFORM_RECORD_SOURCES
    let tree!: ReactTestRenderer
    act(() => {
      tree = create(
        <LandformRecords
          reads={[
            { status: 'ready', source: roads, records: [], more: 0 },
            { status: 'failed', source: permits, reason: 'timeout' },
            {
              status: 'ready',
              source: minfile,
              more: 2,
              records: [
                { title: 'HILL PIT', detail: 'Showing', dated: null, distanceMeters: 1283, side: 'west', url: null },
              ],
            },
          ]}
        />,
      )
    })
    const text = words(tree)
    expect(text).toContain('none within 100 m')
    expect(text).toContain('No answer in time')
    expect(text).toContain('HILL PIT1,283 m west')
    expect(text).toContain('and 2 more')
    expect(text).toContain('Looking…')
  })
})
