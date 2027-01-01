import { useEffect, useState } from 'react'
import { act, create } from 'react-test-renderer'
import { expect, it, vi } from 'vitest'
import { DatasetFrame, type DatasetMode } from './DatasetFrame'

vi.mock('@/hooks/useMediaQuery', () => ({ useMediaQuery: () => true }))

it('uses a single pane on narrow landscape phones and keeps the toolbar and scene through panel changes', () => {
  const mounted = vi.fn()
  function Scene() {
    useEffect(mounted, [])
    return <canvas />
  }
  function Example({ narrow = true }: { narrow?: boolean }) {
    const [mode, setMode] = useState<DatasetMode>(null)
    return (
      <DatasetFrame
        mobile={false}
        narrowLandscape={narrow}
        mode={mode}
        onMode={setMode}
        details="Overview"
        stylePanel="Controls"
        toolbar={<button aria-label="Raster" />}
      >
        <Scene />
        <button aria-label="Show controls" onClick={() => setMode('style')} />
      </DatasetFrame>
    )
  }
  vi.stubGlobal('requestAnimationFrame', vi.fn())
  let view: ReturnType<typeof create>
  const panes = () =>
    view.root
      .findAll((node) => !!node.props['data-pane'] && !node.props.hidden)
      .map((node) => node.props['data-pane'].split('-').at(-1))
  const command = (name: string) => act(() => view.root.findByProps({ 'aria-label': name }).props.onClick())
  try {
    act(() => {
      view = create(<Example />)
    })
    const toolbar = view!.root.findByProps({ 'aria-label': 'Raster' }).parent!.parent!
    expect(toolbar.findByProps({ 'aria-label': 'Show dataset panel' })).toBeDefined()
    expect(panes()).toEqual(['viewer'])
    command('Show dataset panel')
    expect(panes()).toEqual(['sidebar'])
    expect(view!.root.findAllByProps({ role: 'separator' })).toHaveLength(0)
    expect(view!.root.findByProps({ 'data-tab-value': 'details' }).props['aria-selected']).toBe(true)
    command('Hide dataset panel')
    expect(panes()).toEqual(['viewer'])
    command('Show controls')
    expect(panes()).toEqual(['sidebar'])
    expect(view!.root.findByProps({ 'data-tab-value': 'style' }).props['aria-selected']).toBe(true)
    act(() => view.update(<Example narrow={false} />))
    expect(panes()).toEqual(['sidebar', 'viewer'])
    expect(view!.root.findByProps({ role: 'separator' }).props['aria-orientation']).toBe('vertical')
    expect(mounted).toHaveBeenCalledTimes(1)
  } finally {
    act(() => view.unmount())
    vi.unstubAllGlobals()
  }
})

it('defers each hidden phone panel until it is opened and retains edits when switching views', () => {
  const initialized = vi.fn()
  function Draft({ name }: { name: string }) {
    const [value, setValue] = useState(() => {
      initialized(name)
      return ''
    })
    return <input aria-label={name} value={value} onChange={(event) => setValue(event.target.value)} />
  }
  const frame = (mode: DatasetMode, mobile = true) => (
    <DatasetFrame
      mobile={mobile}
      mode={mode}
      onMode={vi.fn()}
      details={<Draft name="details" />}
      stylePanel={<Draft name="style" />}
    >
      <Draft name="scene" />
    </DatasetFrame>
  )
  let view: ReturnType<typeof create>
  act(() => {
    view = create(frame(null))
  })
  const field = (name: string) => view.root.findByProps({ 'aria-label': name })
  try {
    expect(initialized.mock.calls).toEqual([['scene']])
    const detailsTab = view!.root.findByProps({ 'data-tab-value': 'details' })
    expect(view!.root.findByProps({ id: detailsTab.props['aria-controls'] }).props.hidden).toBe(true)
    act(() => view.update(frame('style')))
    expect(initialized.mock.calls).toEqual([['scene'], ['style']])
    act(() => field('style').props.onChange({ target: { value: 'custom' } }))
    act(() => view.update(frame('details')))
    act(() => field('details').props.onChange({ target: { value: 'range' } }))
    act(() => view.update(frame(null)))
    act(() => view.update(frame('details', false)))
    expect(field('details').props.value).toBe('range')
    act(() => view.update(frame('style', false)))
    expect(field('style').props.value).toBe('custom')
    expect(initialized.mock.calls).toEqual([['scene'], ['style'], ['details']])
  } finally {
    act(() => view.unmount())
  }
})

it('waits for desktop dimensions before restoring the split after a phone layout', () => {
  let measure: (width: number) => void
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(report: (entries: { contentRect: { width: number } }[]) => void) {
        measure = (width) => report([{ contentRect: { width } }])
      }
      observe() {}
      disconnect() {}
    },
  )
  const frame = (mobile: boolean) => (
    <DatasetFrame mobile={mobile} mode="details" onMode={vi.fn()} details="About" stylePanel="Style">
      Scene
    </DatasetFrame>
  )
  let view: ReturnType<typeof create>
  try {
    act(() => {
      view = create(frame(true), { createNodeMock: () => ({ querySelector: () => null }) })
    })
    act(() => measure(304))
    act(() => view.update(frame(false)))
    const percent = () => view.root.findByProps({ role: 'separator' }).props['aria-valuenow']
    expect(percent()).toBeLessThan(50)
    act(() => measure(1092))
    expect(percent()).toBe(Math.round((330 / (1092 - 12)) * 100))
  } finally {
    act(() => view.unmount())
    vi.unstubAllGlobals()
  }
})

it('keeps the viewer and both panels mounted through layout changes and restores the selected tab', () => {
  const mounted = vi.fn()
  function Slot({ name }: { name: string }) {
    useEffect(() => {
      mounted(name)
    }, [name])
    return <span>{name}</span>
  }
  function Example({ mobile }: { mobile: boolean }) {
    const [mode, setMode] = useState<DatasetMode>('details')
    return (
      <DatasetFrame
        mobile={mobile}
        mode={mode}
        onMode={setMode}
        details={<Slot name="details" />}
        stylePanel={<Slot name="controls" />}
      >
        <Slot name="scene" />
        <button aria-label="Scene style" onClick={() => setMode('style')} />
      </DatasetFrame>
    )
  }
  vi.stubGlobal('requestAnimationFrame', vi.fn())
  const stylePanel = { scrollTop: 0, querySelector: () => null }
  let view: ReturnType<typeof create>
  act(() => {
    view = create(<Example mobile={false} />, {
      createNodeMock: (node) => {
        const props = node.props as { id?: string; 'data-split'?: string }
        if (props.id?.endsWith('-panel-style')) return stylePanel
        return props['data-split'] ? { getBoundingClientRect: () => ({ width: 1280, height: 800 }) } : null
      },
    })
  })
  const tab = (value: string) => view.root.findByProps({ 'data-tab-value': value })
  const command = (name: string) => act(() => view.root.findByProps({ 'aria-label': name }).props.onClick())
  const separator = () => view.root.findByProps({ role: 'separator' })
  try {
    expect(tab('details').props['aria-selected']).toBe(true)
    expect(separator().props['aria-orientation']).toBe('vertical')
    const initial = separator().props['aria-valuenow']
    act(() => separator().props.onKeyDown({ key: 'ArrowRight', preventDefault: vi.fn() }))
    expect(separator().props['aria-valuenow']).toBeGreaterThan(initial)
    act(() => tab('style').props.onClick())
    command('Hide dataset panel')
    expect(view!.root.findAllByProps({ role: 'separator' })).toHaveLength(0)
    command('Show dataset panel')
    expect(tab('style').props['aria-selected']).toBe(true)
    stylePanel.scrollTop = 207
    view!.root.findByProps({ id: tab('style').props['aria-controls'] }).props.onScrollCapture({ target: stylePanel })
    stylePanel.scrollTop = 0 // Browsers may reset the offset when moving the node.
    act(() => view.update(<Example mobile />))
    expect(stylePanel.scrollTop).toBe(207)
    expect(tab('viewer').props['aria-selected']).toBe(true)
    expect(separator().props['aria-orientation']).toBe('horizontal')
    command('Close style')
    expect(view!.root.findAllByProps({ role: 'separator' })).toHaveLength(0)
    act(() => tab('details').props.onClick())
    expect(view!.root.findByProps({ id: tab('details').props['aria-controls'] }).props.hidden).toBe(false)
    act(() => tab('viewer').props.onClick())
    command('Scene style')
    expect(separator().props['aria-orientation']).toBe('horizontal')
    act(() => view.update(<Example mobile={false} />))
    expect(tab('style').props['aria-selected']).toBe(true)
    expect(mounted).toHaveBeenCalledTimes(3)
  } finally {
    act(() => view.unmount())
    vi.unstubAllGlobals()
  }
})
