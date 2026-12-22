import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { connectFrame, separateSiteUrl, startEngineWorker, warmEngineWorker } from './engineChannel'
import { startEngineSession } from './engineSession'

// The frame's window and the page's `message` listeners, stubbed: messages are dispatched by hand.
type Listener = (event: { source: unknown; origin: string; data: unknown }) => void
let listeners: Set<Listener>
const engineWindow = { postMessage: vi.fn() }
const frame = { contentWindow: engineWindow } as unknown as HTMLIFrameElement
const send = (data: unknown, source: unknown = engineWindow, origin = 'http://127.0.0.1:8461') =>
  listeners.forEach((listener) => listener({ source, origin, data }))

beforeEach(() => {
  listeners = new Set()
  engineWindow.postMessage.mockReset()
  vi.stubGlobal('window', {
    addEventListener: (type: string, listener: Listener) => type === 'message' && listeners.add(listener),
    removeEventListener: (type: string, listener: Listener) => type === 'message' && listeners.delete(listener),
  })
})
afterEach(() => vi.unstubAllGlobals())

describe('engine channel', () => {
  it('hands an engine’s early messages to the first listener, then passes them through', () => {
    const { channel, dispose } = connectFrame(frame, 'http://127.0.0.1:8461')
    send({ type: 'pgmaps-engine-hello' })
    const seen: unknown[] = []
    const stop = channel.listen((data) => seen.push(data))
    expect(seen).toEqual([{ type: 'pgmaps-engine-hello' }])
    send({ type: 'pgmaps-engine-ready' })
    expect(seen).toHaveLength(2)
    stop()
    send({ type: 'pgmaps-engine-stats' })
    expect(seen).toHaveLength(2)
    dispose()
    expect(listeners.size).toBe(0)
  })

  it('listens only to its own frame at its own origin, and posts there', () => {
    const { channel, dispose } = connectFrame(frame, 'http://127.0.0.1:8461')
    const seen: unknown[] = []
    channel.listen((data) => seen.push(data))
    send({ type: 'pgmaps-engine-hello' }, {}, 'http://127.0.0.1:8461')
    send({ type: 'pgmaps-engine-hello' }, engineWindow, 'http://evil.example')
    expect(seen).toEqual([])
    const buffer = new ArrayBuffer(8)
    channel.post({ type: 'pgmaps-scene' }, [buffer])
    expect(engineWindow.postMessage).toHaveBeenCalledWith(
      { type: 'pgmaps-scene' },
      { targetOrigin: 'http://127.0.0.1:8461', transfer: [buffer] },
    )
    dispose()
  })
})

describe('starting a graphics worker', () => {
  function start(transfer?: () => unknown) {
    const canvas = { style: {}, setAttribute: vi.fn(), transferControlToOffscreen: transfer }
    vi.stubGlobal('document', { createElement: () => canvas })
    vi.stubGlobal('window', { location: { href: 'https://maps.example/' }, devicePixelRatio: 1 })
    const appendChild = vi.fn()
    const box = { appendChild } as unknown as HTMLElement
    const session = startEngineSession('/engine.js', box, { label: 'Test engine' })
    const fallback = vi.fn()
    session.onFailure(fallback)
    return { session, fallback, appendChild }
  }

  it('reports an unavailable offscreen canvas to the session before starting a worker', () => {
    const worker = vi.fn()
    vi.stubGlobal('Worker', worker)
    const { session, fallback, appendChild } = start()
    expect(worker).not.toHaveBeenCalled()
    expect(fallback).toHaveBeenCalledWith(expect.stringContaining('background drawing'))
    expect(appendChild).not.toHaveBeenCalled()
    session.dispose()
  })

  it('terminates a worker when the browser refuses to transfer the canvas', () => {
    const terminate = vi.fn()
    vi.stubGlobal(
      'Worker',
      class {
        terminate = terminate
        postMessage() {
          throw new Error('DataCloneError')
        }
      },
    )
    const { session, fallback, appendChild } = start(() => ({}))
    expect(fallback).toHaveBeenCalledWith(expect.stringContaining('graphics worker'))
    session.dispose()
    expect(terminate).toHaveBeenCalledOnce()
    expect(appendChild).not.toHaveBeenCalled()
  })
})

describe('an engine started before there is anywhere to draw', () => {
  class FakeWorker {
    static made: FakeWorker[] = []
    listeners = new Map<string, (event: object) => void>()
    terminate = vi.fn()
    postMessage = vi.fn()
    constructor(readonly url: string) {
      FakeWorker.made.push(this)
    }
    addEventListener(type: string, listener: (event: object) => void) {
      this.listeners.set(type, listener)
    }
    posted = () => this.postMessage.mock.calls.map(([data]) => (data as { type: string }).type)
  }
  const appendChild = vi.fn()
  const box = { appendChild, clientWidth: 10, clientHeight: 20 } as unknown as HTMLElement
  const warm = () => warmEngineWorker('/engine.js', 'Test', { live: true, species: ['pine'] })
  const start = (url = '/engine.js') => startEngineWorker(url, box, 'Test')

  beforeEach(() => {
    FakeWorker.made = []
    appendChild.mockReset()
    vi.useFakeTimers()
    vi.stubGlobal('Worker', FakeWorker)
    vi.stubGlobal('window', {
      location: { href: 'https://maps.example/ride' },
      devicePixelRatio: 1,
      innerWidth: 800,
      innerHeight: 600,
    })
    vi.stubGlobal('document', {
      createElement: () => ({
        style: {},
        setAttribute: vi.fn(),
        transferControlToOffscreen: () => ({}),
        remove: vi.fn(),
      }),
    })
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe = vi.fn()
        disconnect = vi.fn()
      },
    )
  })
  afterEach(() => {
    vi.runAllTimers()
    vi.useRealTimers()
  })

  it('is the one the real start uses, with what it already said and the box’s size', () => {
    const release = warm()
    warm()
    expect(FakeWorker.made).toHaveLength(1)
    const [worker] = FakeWorker.made
    expect(worker.posted()).toEqual(['pgmaps-worker-init', 'pgmaps-warm'])
    expect(worker.postMessage).toHaveBeenLastCalledWith({ type: 'pgmaps-warm', live: true, species: ['pine'] })
    expect(appendChild).not.toHaveBeenCalled()
    worker.listeners.get('message')!({ data: { type: 'pgmaps-engine-hello' } })

    const connection = start('https://maps.example/engine.js')
    expect(FakeWorker.made).toHaveLength(1)
    expect(appendChild).toHaveBeenCalledWith(connection.canvas)
    expect(worker.postMessage).toHaveBeenLastCalledWith({
      type: 'pgmaps-worker-viewport',
      viewport: { width: 10, height: 20, pixelRatio: 1 },
    })
    const seen: unknown[] = []
    connection.channel.listen((data) => seen.push(data))
    expect(seen).toEqual([{ type: 'pgmaps-engine-hello' }])

    // It is the page's now: neither its warmer nor the clock stops it.
    release()
    vi.runAllTimers()
    expect(worker.terminate).not.toHaveBeenCalled()
    connection.dispose()
    expect(worker.terminate).toHaveBeenCalledOnce()
    start()
    expect(FakeWorker.made).toHaveLength(2)
    expect(FakeWorker.made[1].posted()).toEqual(['pgmaps-worker-init'])
  })

  it('is stopped by its warmer, or after a minute, when no page takes it', () => {
    warm()()
    expect(FakeWorker.made[0].terminate).toHaveBeenCalledOnce()
    warm()
    vi.runAllTimers()
    expect(FakeWorker.made[1].terminate).toHaveBeenCalledOnce()
    start()
    expect(FakeWorker.made).toHaveLength(3)
  })

  it('serves only its own address', () => {
    warm()
    start('/other.js')
    expect(FakeWorker.made.map(({ url }) => url)).toEqual(['https://maps.example/engine.js', '/other.js'])
  })

  it('passes on a failure that came before the page took it', () => {
    warm()
    FakeWorker.made[0].listeners.get('error')!({ message: 'no such file' })
    const seen: unknown[] = []
    start().channel.listen((data) => seen.push(data))
    expect(seen).toEqual([{ type: 'pgmaps-engine-error', message: 'no such file' }])
  })
})

describe('an engine on a site of its own', () => {
  it('moves a loopback engine to the other loopback name, so it runs in its own process', () => {
    expect(
      separateSiteUrl('http://127.0.0.1:8460/pgmaps-scene.html?embed', 'http://127.0.0.1:5173/dev/forestry'),
    ).toEqual({
      url: 'http://localhost:8460/pgmaps-scene.html?embed',
      shared: false,
    })
    expect(separateSiteUrl('http://localhost:8461/x.html', 'http://localhost:5173/').url).toBe(
      'http://127.0.0.1:8461/x.html',
    )
    // Already apart: left as it is.
    expect(separateSiteUrl('http://127.0.0.1:8460/x.html', 'http://localhost:5173/')).toEqual({
      url: 'http://127.0.0.1:8460/x.html',
      shared: false,
    })
    expect(separateSiteUrl('https://engines.example.net/w.html', 'https://maps.example.org/')).toMatchObject({
      shared: false,
    })
    // A same-site engine elsewhere cannot be moved, and says so.
    expect(separateSiteUrl('https://engine.example.org/w.html', 'https://maps.example.org/')).toMatchObject({
      shared: true,
    })
  })
})
