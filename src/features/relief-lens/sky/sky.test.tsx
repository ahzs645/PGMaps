import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import { SkyControls } from './SkyControls'
import { SkyDome } from './SkyDome'
import { SkyOverlay } from './SkyOverlay'
import type { SkyScale } from './skyGeometry'
import { DEFAULT_SKY_SHOW, skyAt, type SkyMoment } from './skyState'

vi.mock('@/hooks/useElementSize', () => ({ useElementSize: () => ({ width: 340, height: 340 }) }))

// Both need a browser, and neither is these components' own behaviour.
vi.mock('@/components/ui/info-tip', () => ({ InfoTip: () => null }))
vi.mock('@/components/ui/slider', () => ({ Slider: () => null }))

const STONEHENGE = { latitude: 51.1789, longitude: -1.8262 }
const scale: SkyScale = {
  x: (bearing) => bearing * 2,
  y: (altitude) => 200 - altitude * 5,
  width: 720,
  height: 200,
  minAltitude: 0,
  maxAltitude: 40,
}
const render = (element: React.ReactElement) => {
  let tree!: ReactTestRenderer
  act(() => {
    tree = create(element)
  })
  return tree
}
const text = (tree: ReactTestRenderer) => JSON.stringify(tree.toJSON())
const show = { ...DEFAULT_SKY_SHOW, moonArcs: true }

describe('the sky drawn', () => {
  it('puts the paths that are switched on over a skyline chart', () => {
    const sky = skyAt({ year: -2499, dayOfYear: 172, minutes: 1380 }, STONEHENGE)
    const drawn = text(render(<SkyOverlay scale={scale} sky={sky} show={show} skyline={() => 2} />))
    expect(drawn).toContain('Major standstill south')
    expect(drawn).toContain('December solstice')
    expect(drawn).not.toContain('NaN')
    // A narrow chart has room for short names only.
    const narrow = { ...scale, x: (bearing: number) => bearing, width: 360 }
    expect(text(render(<SkyOverlay scale={narrow} sky={sky} show={show} />))).toContain('"Major south"')
    const bare = text(render(<SkyOverlay scale={scale} sky={sky} show={{ sunArcs: false, stars: false }} />))
    expect(bare).not.toContain('solstice')
  })

  it('draws the dome with or without a skyline and says where the Sun and Moon are', () => {
    const sky = skyAt({ year: 2026, dayOfYear: 20, minutes: 1200 }, STONEHENGE)
    const drawn = text(render(<SkyDome sky={sky} />))
    expect(drawn).toContain('below the level horizon')
    expect(drawn).toContain('Sirius')
    expect(drawn).not.toContain('NaN')
    expect(text(render(<SkyDome sky={sky} skyline={() => 60} />))).not.toContain('Sirius')
  })
})

describe('the controls', () => {
  const controls = (moment: SkyMoment, onMoment = vi.fn()) => {
    const sky = skyAt(moment, STONEHENGE)
    const props = { sky, onMoment, limb: 'gleam' as const, onLimb: vi.fn(), show, onShow: vi.fn() }
    return { tree: render(<SkyControls {...props} />), onMoment }
  }
  const words = (node: ReactTestInstance): string =>
    node.children.map((child) => (typeof child === 'string' ? child : words(child))).join('')
  const press = (tree: ReactTestRenderer, label: string) =>
    act(() =>
      tree.root
        .findAll((node) => node.type === 'button')
        .find((node) => words(node).startsWith(label))!
        .props.onClick(),
    )

  it('says ancient clock times are nominal, and does not for today', () => {
    expect(text(controls({ year: -2499, dayOfYear: 172, minutes: 200 }).tree)).toContain('nominal')
    expect(text(controls({ year: 2026, dayOfYear: 172, minutes: 200 }).tree)).not.toContain('nominal')
  })

  it('goes to a solstice sunrise and to a rising in the list', () => {
    const { tree, onMoment } = controls({ year: -2499, dayOfYear: 10, minutes: 200 })
    press(tree, 'June solstice')
    expect(onMoment.mock.calls[0][0]).toMatchObject({ year: -2499, dayOfYear: 175 })
    press(tree, 'Sunrise')
    expect(onMoment.mock.calls[1][0]).toMatchObject({ year: -2499, dayOfYear: 10 })
  })
})
