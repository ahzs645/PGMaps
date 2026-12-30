import { afterEach, describe, expect, it, vi } from 'vitest'
import { openOutput } from './output'
import type { Scene } from './types'

afterEach(() => {
  vi.unstubAllGlobals()
})

// Exercise the real compositor without opening a browser window or devices.
function setup() {
  const context = {
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    scale: vi.fn(),
    fillRect: vi.fn(),
    fillText: vi.fn(),
    measureText: () => ({ width: 20 }),
    drawImage: vi.fn(),
  }
  const canvas = { style: {}, isConnected: true, width: 0, height: 0, setAttribute: vi.fn(), getContext: () => context }
  const doc = { title: '', createElement: vi.fn(() => canvas), body: { style: {}, replaceChildren: vi.fn() } }
  let paint: (time: number) => void
  let watch: () => void
  const popup = Object.assign(new EventTarget(), {
    document: doc,
    opener: {},
    closed: false,
    close: vi.fn(),
    requestAnimationFrame: vi.fn((next: (time: number) => void) => {
      paint = next
      return 7
    }),
    cancelAnimationFrame: vi.fn(),
  })
  const host = Object.assign(new EventTarget(), {
    open: vi.fn(() => popup),
    setInterval: vi.fn((cb: () => void) => {
      watch = cb
      return 8
    }),
    clearInterval: vi.fn(),
  })
  vi.stubGlobal('window', host)
  const surface = {
    width: 960,
    height: 540,
    clientWidth: 960,
    clientHeight: 540,
    dataset: { volumeTime: 'scan-a' },
  }
  const scene: Scene = {
    mode: 'storm',
    stormCanvasRef: { current: surface as unknown as HTMLCanvasElement },
    map: null,
    title: 'Radar',
    timeLabel: '19 UTC',
    volumeTime: 'scan-a',
    attribution: 'NOAA',
    presenting: false,
    onPresent: vi.fn(),
    headline: 'Storm report',
    placement: 'upper',
    clock: 'off',
    preset: 'uhd',
    marked: false,
  }
  const ended = vi.fn()
  const read = vi.fn((): Scene | null => scene)
  const output = openOutput(read, () => null, ended)
  return {
    scene,
    host,
    popup,
    surface,
    canvas,
    context,
    ended,
    read,
    output,
    watch: () => watch(),
    tick: (ms: number) => paint(ms),
  }
}

describe('clean output', () => {
  it('opens one local canvas and waits for valid data between frames', () => {
    const { scene, host, popup, surface, canvas, context, tick, output } = setup()
    expect(host.open).toHaveBeenCalledWith('', '_blank', expect.stringContaining('popup'))
    expect(popup.opener).toBeNull()
    expect(popup.document.body.replaceChildren).toHaveBeenCalledWith(canvas)
    tick(0)
    tick(32)
    expect(context.drawImage).toHaveBeenCalledTimes(1)
    expect([canvas.width, canvas.height]).toEqual([1920, 1080])
    const labels = () => context.fillText.mock.calls.map(([label]) => label).join(' ')
    expect(labels()).toContain('Storm report')
    expect(labels()).toContain('NOAA')
    expect(labels()).toContain('19 UTC')
    scene.timeLabel = '20 UTC'
    scene.volumeTime = 'scan-b'
    tick(75)
    expect(labels()).not.toContain('20 UTC')
    surface.dataset.volumeTime = 'scan-b'
    scene.preset = 'portrait'
    tick(150)
    expect(labels()).toContain('20 UTC')
    expect([canvas.width, canvas.height]).toEqual([1080, 1920])
    output.dispose()
    output.dispose()
    expect(popup.close).toHaveBeenCalledOnce()
    expect(host.clearInterval).toHaveBeenCalledWith(8)
    expect(popup.cancelAnimationFrame).toHaveBeenCalledWith(7)
  })
  it('releases a pending map render when the user closes the output', () => {
    const { scene, popup, host, tick, surface, ended, watch } = setup()
    const map = { getCanvas: () => surface, once: vi.fn(), triggerRepaint: vi.fn(), off: vi.fn() }
    scene.mode = 'map'
    scene.map = map as unknown as Scene['map']
    tick(0)
    expect(map.triggerRepaint).toHaveBeenCalledOnce()
    expect(map.once.mock.calls[0][0]).toBe('render')
    popup.closed = true
    watch()
    expect(map.off).toHaveBeenCalledWith('render', map.once.mock.calls[0][1])
    expect(host.clearInterval).toHaveBeenCalledOnce()
    expect(ended).toHaveBeenCalledOnce()
  })
  it('holds the previous frame while packaging a ZIP, then requires a fresh map render', () => {
    const { scene, surface, tick, read, output } = setup()
    const map = { getCanvas: () => surface, once: vi.fn(), triggerRepaint: vi.fn(), off: vi.fn() }
    scene.mode = 'map'
    scene.map = map as unknown as Scene['map']
    tick(0)
    map.once.mock.calls[0][1]()
    read.mockReturnValueOnce(null)
    tick(80)
    expect(map.triggerRepaint).toHaveBeenCalledOnce()
    tick(160)
    expect(map.triggerRepaint).toHaveBeenCalledTimes(2)
    output.dispose()
  })
  it('detaches after cross-origin navigation and never closes the replacement page', () => {
    const { popup, host, watch, ended, output } = setup()
    Object.defineProperty(popup, 'document', {
      get() {
        throw new DOMException('Access denied', 'SecurityError')
      },
    })
    watch()
    output.dispose()
    expect(host.clearInterval).toHaveBeenCalledOnce()
    expect(ended).toHaveBeenCalledOnce()
    expect(popup.close).not.toHaveBeenCalled()
  })
  it('stops on page exit', () => {
    const { host, popup, ended } = setup()
    host.dispatchEvent(new Event('pagehide'))
    expect(host.clearInterval).toHaveBeenCalledOnce()
    expect(popup.close).toHaveBeenCalledOnce()
    expect(ended).toHaveBeenCalledOnce()
  })
  it('reports blocked pop-ups without starting a refresh loop', () => {
    const host = { open: () => null, setInterval: vi.fn() }
    vi.stubGlobal('window', host)
    expect(() =>
      openOutput(
        () => null,
        () => null,
        vi.fn(),
      ),
    ).toThrow('Allow pop-ups')
    expect(host.setInterval).not.toHaveBeenCalled()
  })
})
