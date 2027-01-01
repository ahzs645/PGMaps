import { createRef } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { siteRectangle } from '@pgmaps/geo-toolkit/planning'
import type { MapRef } from '@/components/ui/map'
import { readGeoFile, type ImportedCollection } from '@/lib/geoFileImport'
import { keepStoragePersistent } from '@/lib/offline/persistentStorage'
import { withWindowTimers } from '@/lib/testing/windowTimers'
import { ProjectFiles } from './Files'
import { presetProfile } from './street/profile'
import { createStudy } from './study'
import type { StudioProject } from './project'

vi.mock('@/lib/geoFileImport', () => ({ readGeoFile: vi.fn() }))
vi.mock('@/lib/offline/persistentStorage', () => ({ keepStoragePersistent: vi.fn() }))
const site = siteRectangle([12, 49], 80, 50)
const project: StudioProject = {
  name: 'Before',
  colorMode: 'height',
  format: 'urban-studio-v1',
  street: presetProfile(),
  scenario: { site, baseline: [], proposed: [], floorHeightM: 3, corridor: null },
}

let renderer: ReactTestRenderer
afterEach(() => {
  act(() => renderer.unmount())
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

function options() {
  return {
    project,
    mapRef: createRef<MapRef>(),
    study: createStudy(project.scenario),
    baseline: false,
    suspended: false,
    view: 'plan' as const,
    onName: vi.fn(),
    onLoad: vi.fn(),
    onInventory: vi.fn(),
  }
}

function choose(index: number, file: unknown) {
  const input = renderer.root.findAllByType('input').filter((input) => input.props.type === 'file')[index]
  const target = { files: [file], value: 'chosen-file' }
  act(() => input.props.onChange({ target }))
  expect(target.value).toBe('')
}

const button = (label: string) => renderer.root.findAllByType('button').find((node) => node.children.includes(label))!

describe('Studio file operations', () => {
  it('asks for persistent storage only after the project is saved successfully', () => {
    const setItem = vi.fn().mockImplementationOnce(() => {
      throw new DOMException('Full', 'QuotaExceededError')
    })
    vi.stubGlobal('window', withWindowTimers({ localStorage: { getItem: () => null, setItem } }))
    act(() => {
      renderer = create(<ProjectFiles {...options()} />)
    })
    act(() => renderer.root.findAllByType('button')[0].props.onClick())
    expect(keepStoragePersistent).not.toHaveBeenCalled()
    act(() => button('Save project').props.onClick())
    expect(JSON.stringify(renderer.toJSON())).toContain('Browser storage is full')
    expect(keepStoragePersistent).not.toHaveBeenCalled()
    act(() => button('Save project').props.onClick())
    expect(JSON.stringify(renderer.toJSON())).toContain('Saved on this browser.')
    expect(keepStoragePersistent).toHaveBeenCalledTimes(1)
  })
  it('reopens valid siblings in a damaged collection without writing to the original browser saves', () => {
    const data = JSON.stringify([{ broken: true }, project])
    const setItem = vi.fn()
    vi.stubGlobal('window', withWindowTimers({ localStorage: { getItem: () => data, setItem } }))
    const props = options()
    act(() => {
      renderer = create(<ProjectFiles {...props} />)
    })
    act(() => renderer.root.findAllByType('button')[0].props.onClick())
    expect(JSON.stringify(renderer.toJSON())).toContain('Some browser saves are unreadable')
    expect(button('Save project').props.disabled).toBe(true)
    expect(button('Remove save').props.disabled).toBe(true)
    expect(button('Export project JSON').props.disabled).toBe(false)
    act(() => button('Load project').props.onClick())
    expect(props.onLoad).toHaveBeenCalledExactlyOnceWith(project)
    expect(setItem).not.toHaveBeenCalled()
  })
  it('rejects a delayed project load after intervening edits, then accepts a fresh request', async () => {
    let done!: (value: string) => void
    const next = JSON.stringify({ ...project, name: 'Saved copy' })
    const read = new Promise<string>((resolve) => {
      done = resolve
    })
    const props = options()
    act(() => {
      renderer = create(<ProjectFiles {...props} />)
    })
    choose(0, { size: next.length, text: () => read })
    act(() => renderer.update(<ProjectFiles {...props} project={{ ...project, name: 'New edit' }} />))
    await act(async () => done(next))
    expect(props.onLoad).not.toHaveBeenCalled()
    expect(JSON.stringify(renderer.toJSON())).toContain('Your edits were kept')
    await act(async () => choose(0, { size: next.length, text: async () => next }))
    expect(props.onLoad).toHaveBeenCalledExactlyOnceWith({ ...project, name: 'Saved copy' })
  })
  it('keeps a drawing started during a footprint read and leaves the inventories intact', async () => {
    let finish!: (value: ImportedCollection) => void
    vi.mocked(readGeoFile).mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve
      }),
    )
    const props = options()
    act(() => {
      renderer = create(<ProjectFiles {...props} />)
    })
    choose(1, { size: 120 })
    act(() => renderer.update(<ProjectFiles {...props} suspended />))
    await act(async () =>
      finish({
        name: 'Late',
        skipped: 0,
        collection: { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: site, properties: {} }] },
      }),
    )
    expect(props.onInventory).not.toHaveBeenCalled()
    expect(JSON.stringify(renderer.toJSON())).toContain('The study changed')
  })
  it('refuses oversized files before asking the parser to allocate the content', () => {
    const props = options()
    const text = vi.fn()
    act(() => {
      renderer = create(<ProjectFiles {...props} />)
    })
    choose(0, { size: 25000001, text })
    expect(JSON.stringify(renderer.toJSON())).toContain('25 MB')
    expect(text).not.toHaveBeenCalled()
    choose(1, { size: 10000001, text })
    expect(JSON.stringify(renderer.toJSON())).toContain('10 MB')
    expect(readGeoFile).not.toHaveBeenCalled()
  })
})
