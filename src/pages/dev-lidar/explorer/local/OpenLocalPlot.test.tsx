import type { ReactNode } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { provideWindowTimers } from '@/lib/testing/windowTimers'
import { StyledSelect } from '@/components/ui/form-field'
import { PanelDialog } from '@/components/ui/dialog-shell'
import { OpenLocalPlot } from './OpenLocalPlot'
import { detailSource, releaseDetail } from './detail/source'

provideWindowTimers()

const mock = vi.hoisted(() => ({
  inspect: vi.fn(),
  register: vi.fn(),
  worker: vi.fn(),
  open: vi.fn(),
  close: vi.fn(),
}))
vi.mock('@/components/ui/dialog-shell', () => ({
  PanelDialog: ({ children }: { children: ReactNode }) => <>{children}</>,
}))
vi.mock('../DisplayControls', () => ({ SELECT: '' }))
vi.mock('../viewState', () => ({ num: String }))
vi.mock('../../imports/session', () => ({ useImportSession: () => ({}) }))
vi.mock('./focus/source', () => ({ registerPotree: mock.register }))
vi.mock('./potree/potree.worker?worker&inline', () => ({ default: mock.worker }))
vi.mock('./potree/header', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./potree/header')>()),
  describePotree: mock.inspect,
}))

const details = {
  name: 'Stand',
  points: 12,
  epsg: 3005,
  encoding: 'BROTLI',
  attributes: [],
  levels: [{ points: 3, hasChildren: true }],
}
const files = () => ['metadata.json', 'hierarchy.bin', 'octree.bin'].map((name) => new File([], name))
let ui: ReactTestRenderer
beforeEach(() => {
  vi.resetAllMocks()
  mock.inspect.mockResolvedValue(details)
  act(() => {
    ui = create(<OpenLocalPlot initialFormat="potree" onOpen={mock.open} onClose={mock.close} />)
  })
})
afterEach(() => {
  act(() => ui.unmount())
})

function button(text: string) {
  const item = ui.root.findAllByType('button').find((b) => b.children.includes(text))
  if (!item) throw Error('Missing button ' + text)
  return item
}
function choose(input: File[]) {
  return act(async () => {
    ui.root.findByProps({ 'aria-label': 'Potree 2 files' }).props.onChange({ currentTarget: { files: input } })
  })
}
function start() {
  const worker = {
    postMessage: vi.fn(),
    terminate: vi.fn(),
    onmessage: vi.fn(),
    onerror: vi.fn(),
    onmessageerror: vi.fn(),
  }
  mock.worker.mockImplementationOnce(function () {
    return worker
  })
  act(() =>
    ui.root
      .findAllByType(StyledSelect)
      .find((s) => s.props.value === '')!
      .props.onChange({ target: { value: 'height' } }),
  )
  act(() => button('Open in 3D').props.onClick())
  return worker
}

it('reports metadata progress and ignores a late failure from a replaced selection', async () => {
  let reject!: (error: Error) => void
  mock.inspect.mockReturnValueOnce(
    new Promise((_, fail) => {
      reject = fail
    }),
  )
  await choose(files())
  expect(ui.root.findByProps({ role: 'status' }).children).toContain('Checking Potree metadata and available levels…')
  expect(button('Open in 3D').props.disabled).toBe(true)
  await choose(files())
  await act(async () => reject(Error('Stale metadata')))
  expect(ui.root.findAllByProps({ role: 'status' })).toHaveLength(0)
  expect(ui.root.findAllByProps({ role: 'alert' })).toHaveLength(0)
  expect(ui.root.findByType('strong').children).toEqual(['Stand'])
})

it('keeps a slow LAS inspection visible and reports an unreadable header without starting a worker', async () => {
  act(() => button('LAS / LAZ').props.onClick())
  const file = new File(['short'], 'short.laz')
  const header = file.slice()
  let finish!: (bytes: ArrayBuffer) => void
  vi.spyOn(header, 'arrayBuffer').mockReturnValue(
    new Promise((resolve) => {
      finish = resolve
    }),
  )
  vi.spyOn(file, 'slice').mockReturnValue(header)
  act(() =>
    ui.root.findByProps({ 'aria-label': 'LAS or LAZ point file' }).props.onChange({ target: { files: [file] } }),
  )
  expect(ui.root.findByProps({ role: 'status' }).children).toContain('Reading LAS or LAZ metadata…')
  await act(async () => finish(new ArrayBuffer(5)))
  expect(ui.root.findAllByProps({ role: 'status' })).toHaveLength(0)
  expect(ui.root.findByProps({ role: 'alert' }).children[0]).toMatch(/complete LAS/)
  expect(button('Open in 3D').props.disabled).toBe(true)
})

it('releases the old selection and ignores queued replies after a replacement decoder starts', async () => {
  await choose(files())
  const old = start()
  const late = old.onmessage
  const error = old.onerror
  act(() => button('LAS / LAZ').props.onClick())
  expect(old.terminate).toHaveBeenCalledOnce()
  act(() => button('Potree 2').props.onClick())
  expect(ui.root.findAllByType('strong')).toHaveLength(0)
  const replacement = files()
  await choose(replacement)
  const current = start()
  act(() => {
    late({ data: { cloud: {} } })
    error()
  })
  expect(current.terminate).not.toHaveBeenCalled()
  expect(mock.open).not.toHaveBeenCalled()
  expect(mock.register).not.toHaveBeenCalled()
  const cloud = { id: 'local' }
  act(() => current.onmessage({ data: { cloud } }))
  expect(mock.open).toHaveBeenCalledExactlyOnceWith(cloud)
  expect(mock.register).toHaveBeenCalledOnce()
  expect(mock.register.mock.calls[0][1].octree).toBe(replacement[2])
  expect(current.terminate).toHaveBeenCalledOnce()
})

it.each(['Cancel', 'dismissal', 'unmount'])(
  'stops a decode immediately on %s, before a queued success',
  async (method) => {
    await choose(files())
    const worker = start()
    const late = worker.onmessage
    act(() => {
      if (method === 'Cancel') button('Cancel').props.onClick()
      else if (method === 'dismissal') ui.root.findByType(PanelDialog).props.onOpenEffect(false)
      else ui.unmount()
    })
    act(() => late({ data: { cloud: {} } }))
    expect(worker.terminate).toHaveBeenCalledOnce()
    expect(mock.open).not.toHaveBeenCalled()
    expect(mock.register).not.toHaveBeenCalled()
  },
)

it('recovers from a failed transfer and keeps no file handles for a leaf root', async () => {
  mock.inspect.mockResolvedValueOnce({ ...details, levels: [{ points: 12, hasChildren: false }] })
  await choose(files())
  const worker = start()
  act(() => worker.onmessageerror())
  expect(worker.terminate).toHaveBeenCalledOnce()
  expect(ui.root.findByProps({ role: 'alert' }).children[0]).toMatch(/could not be received/)
  expect(button('Open in 3D').props.disabled).toBe(false)
  const retry = { ...worker, terminate: vi.fn() }
  mock.worker.mockImplementationOnce(function () {
    return retry
  })
  act(() => button('Open in 3D').props.onClick())
  act(() => retry.onmessage({ data: { cloud: {} } }))
  expect(mock.open).toHaveBeenCalledOnce()
  expect(mock.register).not.toHaveBeenCalled()
})

it('hands a worker that holds more returns to the plot, from the finest light levels', async () => {
  mock.inspect.mockResolvedValueOnce({
    ...details,
    levels: [3, 200000, 700000].map((points, depth) => ({ points, depth, hasChildren: true })),
  })
  await choose(files())
  const worker = start()
  expect(worker.postMessage.mock.calls[0][0].options.depth).toBe(1)
  const cloud = { id: 'local' } as never
  const nodes = [{ box: [0, 0, 0, 1, 1, 1], count: 9, depth: 0, parent: -1 }]
  mock.open.mockImplementation((opened) => expect(detailSource(opened)).toMatchObject({ nodes, count: 9 }))
  act(() => worker.onmessage({ data: { cloud, detail: { nodes, count: 9 } } }))
  expect(mock.open).toHaveBeenCalledExactlyOnceWith(cloud)
  act(() => ui.unmount())
  expect(worker.terminate).not.toHaveBeenCalled()
  releaseDetail(cloud)
  expect(worker.terminate).toHaveBeenCalledOnce()
})
