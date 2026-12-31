import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { useState, type ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'

import { galleryLayerSwitches, type GalleryLayersEntry } from '@/components/layer-gallery/GalleryLayerGroup'
import { galleryLayer } from '@/lib/layerGallery/catalogue'
import {
  BaseMapGroup,
  LayerListProvider,
  LayerSwitchGroup,
  baseMapSwitch,
  setLayersShown,
  showOnlyLayers,
  type BasemapChoice,
  type MapLayerSwitch,
} from './LayerTree'
import { MapLayersPane } from './MapLayersPane'

// The task pane is a portal into the workspace's slot; here it draws its title-bar actions and its content in place.
vi.mock('@/components/interfaces/RibbonTaskPane', () => ({
  RibbonTaskPane: ({ actions, children }: { actions?: ReactNode; children: ReactNode }) => (
    <div>
      <header>{actions}</header>
      {children}
    </div>
  ),
}))
// The basemap's *Change* opens a popover the tests never open.
vi.mock('@/components/ui/popover', () => ({
  Popover: ({ children }: { children: ReactNode }) => <>{children}</>,
  PopoverTrigger: ({ children }: { children: ReactNode }) => <>{children}</>,
  PopoverContent: () => null,
}))

// A row's options open a popover, which needs a window; the tests pick from its list by name.
vi.mock('@/components/ui/action-menu', () => ({
  ActionMenu: ({ label, items }: { label: string; items: readonly unknown[] }) => (
    <button aria-label={label} data-items={items.filter(Boolean)} />
  ),
}))

/** Switches whose state lives in one record, as a page keeps them in its own state. */
function switches(initial: Record<string, boolean>, extra: Record<string, Partial<MapLayerSwitch>> = {}) {
  const state = { ...initial }
  const calls: string[] = []
  const list = (): MapLayerSwitch[] =>
    Object.keys(state).map((key) => ({
      key,
      name: key,
      description: key,
      visible: state[key],
      onVisibleChange: (visible: boolean) => {
        calls.push(`${key}:${visible}`)
        state[key] = visible
      },
      ...extra[key],
    }))
  return { state, calls, list }
}

const button = (view: ReactTestRenderer, label: string) =>
  view.root.find((node: ReactTestInstance) => node.type === 'button' && node.props['aria-label'] === label)
const hasButton = (view: ReactTestRenderer, label: string) =>
  view.root.findAll((node: ReactTestInstance) => node.type === 'button' && node.props['aria-label'] === label).length >
  0

describe('a row and its options', () => {
  // The menu's panel is a portal; its trigger is enough to read what a row offers.
  it('shows and hides a layer by its name, and offers its options where there are other layers', () => {
    const { calls, list } = switches({ roads: true, parks: false }, { parks: { unavailable: 'Not here' } })
    let view!: ReactTestRenderer
    act(() => {
      view = create(<LayerSwitchGroup name="Surface" icon={null} layers={list()} />)
    })
    const name = (title: string) =>
      view.root.find((node: ReactTestInstance) => node.type === 'div' && node.props.title === title)
    act(() => name('roads').props.onClick())
    expect(calls).toEqual(['roads:false'])
    expect(name('Not here').props.onClick).toBeUndefined()
    // The only other layer cannot be shown, so there is nothing to choose between.
    expect(hasButton(view, 'Options for roads')).toBe(false)
    const more = switches({ roads: true, parks: false })
    act(() => view.update(<LayerSwitchGroup name="Surface" icon={null} layers={more.list()} />))
    expect(hasButton(view, 'Options for roads')).toBe(true)
    const pick = (options: string, id: string) =>
      act(() =>
        button(view, options)
          .props['data-items'].find((item: { id: string }) => item.id === id)
          .onSelect(),
      )
    pick('Options for parks', 'only')
    expect(more.state).toEqual({ roads: false, parks: true })
    // A group has options of its own only beside other groups.
    expect(hasButton(view, 'Options for Surface')).toBe(false)
    const all = [...more.list(), ...switches({ water: true }).list()]
    act(() =>
      view.update(
        <LayerListProvider value={all}>
          <LayerSwitchGroup name="Surface" icon={null} layers={more.list()} />
        </LayerListProvider>,
      ),
    )
    expect(hasButton(view, 'Options for Surface')).toBe(true)
  })

  it('opens the options with a right-click, once', () => {
    const { list } = switches({ roads: true, parks: false })
    let view!: ReactTestRenderer
    act(() => {
      view = create(<LayerSwitchGroup name="Surface" icon={null} layers={list()} />)
    })
    const row = view.root.findAll(
      (node: ReactTestInstance) => node.type === 'div' && typeof node.props.onContextMenu === 'function',
    )[1]
    for (const [expanded, clicks] of [
      ['false', 1],
      ['true', 0],
    ] as const) {
      const click = vi.fn()
      const preventDefault = vi.fn()
      row.props.onContextMenu({
        currentTarget: { querySelector: () => ({ getAttribute: () => expanded, click }) },
        preventDefault,
      })
      expect(click).toHaveBeenCalledTimes(clicks)
      expect(preventDefault).toHaveBeenCalledOnce()
    }
  })
})

describe('showOnlyLayers', () => {
  it('shows one layer, even one that waits for its own eye, and hides the rest', () => {
    const { state, list } = switches({ a: true, b: false, imagery: false }, { imagery: { alone: true } })
    showOnlyLayers(list(), [list()[2]])
    expect(state).toEqual({ a: false, b: false, imagery: true })
  })

  it('shows a group without the layers that wait for their own eye', () => {
    const { state, list } = switches({ a: true, b: false, imagery: false }, { imagery: { alone: true } })
    showOnlyLayers(list(), list().slice(1))
    expect(state).toEqual({ a: false, b: true, imagery: false })
  })
})

describe('setLayersShown', () => {
  it('hides every layer, the ones shown only by their own eye included', () => {
    const { state, list } = switches({ a: true, imagery: true }, { imagery: { alone: true } })
    setLayersShown(list(), false)
    expect(state).toEqual({ a: false, imagery: false })
  })

  it('shows again everything but a layer shown only by its own eye, and passes over one that cannot be shown', () => {
    const { state, calls, list } = switches(
      { a: false, imagery: false, offline: false },
      { imagery: { alone: true }, offline: { unavailable: 'No network' } },
    )
    setLayersShown(list(), true)
    expect(state).toEqual({ a: true, imagery: false, offline: false })
    expect(calls).toEqual(['a:true'])
  })

  it('asks nothing of a layer already as asked', () => {
    const { calls, list } = switches({ a: false, b: true })
    setLayersShown(list(), true)
    expect(calls).toEqual(['a:true'])
  })
})

describe('baseMapSwitch', () => {
  const basemap = (shown?: boolean, onShownChange?: (shown: boolean) => void): BasemapChoice => ({
    value: 'map',
    options: [{ value: 'map', label: 'Map' }],
    onChange: () => undefined,
    shown,
    onShownChange,
  })

  it('counts a basemap the map can hide, and hides it with its layers', () => {
    const hidden: boolean[] = []
    const { state, list } = switches({ hillshade: true })
    const base = baseMapSwitch(
      basemap(true, (shown) => hidden.push(shown)),
      list(),
    )
    expect(base).toMatchObject({ shown: true, count: 2, switchable: true })
    base.set(false)
    expect(state.hillshade).toBe(false)
    expect(hidden).toEqual([false])
  })

  it('leaves out a basemap that is always drawn: it reads as shown only through its layers', () => {
    const { list } = switches({ hillshade: false })
    const base = baseMapSwitch(basemap(), list())
    expect(base).toMatchObject({ shown: false, count: 1, switchable: true })
  })

  it('has nothing to switch with no layers and a basemap that is always drawn', () => {
    expect(baseMapSwitch(basemap(), [])).toMatchObject({ shown: false, count: 0, switchable: false })
  })
})

describe('galleryLayerSwitches', () => {
  const layer = galleryLayer('vri')!
  const entry = (unavailable?: string): GalleryLayersEntry => ({
    state: {
      entries: [{ layer, choice: { id: layer.id, visible: true, opacity: 0.6, style: '' } }],
      has: () => true,
      full: false,
      add: () => undefined,
      remove: () => undefined,
      update: () => undefined,
      move: () => undefined,
    },
    identify: {} as GalleryLayersEntry['identify'],
    onBrowse: () => undefined,
    unavailable,
  })

  it('makes each gallery layer a switch shown again only by its own eye', () => {
    expect(galleryLayerSwitches(entry())).toEqual([
      expect.objectContaining({ key: 'gallery:vri', name: layer.label, visible: true, alone: true }),
    ])
  })

  it('lists nothing while the gallery cannot draw, or on a map without one', () => {
    expect(galleryLayerSwitches(entry('The flat plane has no basemap'))).toEqual([])
    expect(galleryLayerSwitches(undefined)).toEqual([])
  })
})

/** A group or pane over switches kept in React state, so a click re-renders as on a page. */
function Harness({
  initial,
  alone = [],
  render,
}: {
  initial: Record<string, boolean>
  alone?: string[]
  render: (layers: MapLayerSwitch[]) => ReactNode
}) {
  const [state, setState] = useState(initial)
  const layers = Object.keys(state).map((key) => ({
    key,
    name: key,
    description: key,
    visible: state[key],
    alone: alone.includes(key),
    onVisibleChange: (visible: boolean) => setState((current) => ({ ...current, [key]: visible })),
  }))
  return (
    <>
      {render(layers)}
      <output data-state={JSON.stringify(state)} />
    </>
  )
}
const stateOf = (view: ReactTestRenderer) =>
  JSON.parse(view.root.findByType('output').props['data-state']) as Record<string, boolean>

describe('LayerSwitchGroup', () => {
  it('hides the whole group with its eye, and shows again all but the layers shown only by their own', () => {
    let view: ReactTestRenderer
    act(() => {
      view = create(
        <Harness
          initial={{ vqo: true, wms: true }}
          alone={['wms']}
          render={(layers) => <LayerSwitchGroup name="Reference" icon={null} layers={layers} />}
        />,
      )
    })
    act(() => button(view!, 'Hide every layer in Reference').props.onClick())
    expect(stateOf(view!)).toEqual({ vqo: false, wms: false })
    act(() => button(view!, 'Show every layer in Reference').props.onClick())
    expect(stateOf(view!)).toEqual({ vqo: true, wms: false })
    // A row's own eye is the one way back for it.
    act(() => button(view!, 'Show wms').props.onClick())
    expect(stateOf(view!)).toEqual({ vqo: true, wms: true })
  })

  it('draws nothing with no layers', () => {
    let view: ReactTestRenderer
    act(() => {
      view = create(<LayerSwitchGroup name="Reference" icon={null} layers={[]} />)
    })
    expect(view!.toJSON()).toBeNull()
  })
})

describe('BaseMapGroup', () => {
  it('gives a basemap that is always drawn no eye of its own', () => {
    let view: ReactTestRenderer
    act(() => {
      view = create(
        <BaseMapGroup
          basemap={{ value: 'map', options: [{ value: 'map', label: 'Map' }], onChange: () => undefined }}
          layers={[]}
        />,
      )
    })
    expect(hasButton(view!, 'Hide the basemap')).toBe(false)
    expect(hasButton(view!, 'Show the basemap')).toBe(false)
    expect(hasButton(view!, 'Change the basemap')).toBe(true)
  })
})

describe('MapLayersPane', () => {
  it('puts Hide all in the title bar, hides everything, and shows again all but the gallery layers', () => {
    let view: ReactTestRenderer
    act(() => {
      view = create(
        <Harness
          initial={{ vqo: true, gallery: true, hillshade: true }}
          alone={['gallery']}
          render={(layers) => (
            <MapLayersPane
              onClose={() => undefined}
              overlays={layers.filter(({ key }) => key !== 'hillshade')}
              baseLayers={layers.filter(({ key }) => key === 'hillshade')}
            >
              <li />
            </MapLayersPane>
          )}
        />,
      )
    })
    const header = view!.root.findByType('header')
    expect(header.findAll((node) => node.props['aria-label'] === 'Hide all layers').length).toBeGreaterThan(0)
    act(() => button(view!, 'Hide all layers').props.onClick())
    expect(stateOf(view!)).toEqual({ vqo: false, gallery: false, hillshade: false })
    act(() => button(view!, 'Show all layers').props.onClick())
    expect(stateOf(view!)).toEqual({ vqo: true, gallery: false, hillshade: true })
  })

  it('reads as shown while only a layer shown by its own eye is on, so the next click hides it', () => {
    let view: ReactTestRenderer
    act(() => {
      view = create(
        <Harness
          initial={{ vqo: false, gallery: true }}
          alone={['gallery']}
          render={(layers) => (
            <MapLayersPane onClose={() => undefined} overlays={layers}>
              <li />
            </MapLayersPane>
          )}
        />,
      )
    })
    act(() => button(view!, 'Hide all layers').props.onClick())
    expect(stateOf(view!)).toEqual({ vqo: false, gallery: false })
  })

  it('has no Hide all with nothing to switch', () => {
    let view: ReactTestRenderer
    act(() => {
      view = create(
        <MapLayersPane onClose={() => undefined}>
          <li />
        </MapLayersPane>,
      )
    })
    expect(hasButton(view!, 'Hide all layers')).toBe(false)
    expect(hasButton(view!, 'Show all layers')).toBe(false)
  })
})
