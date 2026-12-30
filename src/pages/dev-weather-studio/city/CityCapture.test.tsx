import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import { downloadBlob } from '@/lib/download'
import { CityCapture } from './CityCapture'

vi.mock('@/lib/download', () => ({ downloadBlob: vi.fn() }))

let view: ReactTestRenderer
afterEach(() => {
  act(() => view?.unmount())
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

function setup(video = true) {
  const track = { readyState: 'live', stop: vi.fn() }
  const ctx = {
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    scale: vi.fn(),
    fillRect: vi.fn(),
    drawImage: vi.fn(),
    fillText: vi.fn(),
    measureText: (s: string) => ({ width: s.length * 6 }),
  }
  let encode: (b: Blob) => void
  const buffer = {
    getContext: () => ctx,
    captureStream: vi.fn(() => ({ getTracks: () => [track] })),
    toBlob: (cb: typeof encode) => {
      encode = cb
    },
  }
  class Encoder {
    static current: Encoder
    static isTypeSupported = () => true
    state = 'inactive'
    onstart?: () => void
    onstop?: () => void
    ondataavailable?: (event: { data: Blob }) => void
    start() {
      this.state = 'recording'
      Encoder.current = this
    }
    stop() {
      this.state = 'inactive'
    }
  }
  let draw: FrameRequestCallback
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    draw = cb
    return 1
  })
  vi.stubGlobal('cancelAnimationFrame', vi.fn())
  vi.stubGlobal('MediaRecorder', video ? Encoder : undefined)
  vi.stubGlobal('HTMLCanvasElement', { prototype: buffer })
  vi.stubGlobal('document', { createElement: () => buffer })
  const props = {
    canvas: { width: 960, height: 540, clientWidth: 960, clientHeight: 540 } as HTMLCanvasElement,
    title: 'Prince George · Wind',
    stamp: 'Elapsed 00:01',
    credit: 'City of Prince George · © OpenStreetMap contributors · DEM',
    ready: true,
    onBusyChange: vi.fn(),
  }
  act(() => {
    view = create(<CityCapture {...props} />)
  })
  return {
    props,
    ctx,
    track,
    buffer,
    buttons: () => view.root.findAllByType('button'),
    update: () => view.update(<CityCapture {...props} />),
    paint: () => draw(100),
    chunk: () => {
      Encoder.current.ondataavailable?.({ data: new Blob(['video']) })
      Encoder.current.onstop?.()
    },
    encoder: () => Encoder.current,
    png: () => encode(new Blob(['png'], { type: 'image/png' })),
  }
}

it.each(['complete', 'scene change', 'unmount'])(
  'renders a credited simulation PNG without a video encoder on %s',
  async (outcome) => {
    const { buttons, props, ctx, update, paint, png } = setup(false)
    expect(buttons()[1].props.disabled).toBe(true)
    let task: Promise<void>
    act(() => {
      task = buttons()[0].props.onClick()
    })
    expect(props.onBusyChange).toHaveBeenCalledWith(true)
    await act(async () => {
      paint()
    })
    expect(ctx.drawImage).toHaveBeenCalledWith(props.canvas, 0, 0, 960, 540)
    const labels = ctx.fillText.mock.calls.map(([label]) => label).join(' ')
    for (const text of [
      props.title,
      props.stamp,
      'Illustrative simulation only',
      'Contains information licensed under the Open Government License – City of Prince George.',
      '© OpenStreetMap contributors · DEM',
      'https://www.openstreetmap.org/copyright',
    ])
      expect(labels).toContain(text)
    if (outcome === 'scene change') {
      props.ready = false
      act(update)
    } else if (outcome === 'unmount') act(() => view.unmount())
    await act(async () => {
      png()
      await task
    })
    expect(props.onBusyChange).toHaveBeenLastCalledWith(false)
    if (outcome === 'complete')
      expect(downloadBlob).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'image/png' }),
        expect.stringMatching(/^pgmaps-city-.*\.png$/),
      )
    else expect(downloadBlob).not.toHaveBeenCalled()
  },
)

it.each(['stop', 'scene change', 'cancel start', 'unmount'])(
  'handles silent city recording and track cleanup on %s',
  (outcome) => {
    const { buttons, props, ctx, update, paint, buffer, encoder, chunk, track } = setup()
    act(() => {
      void buttons()[1].props.onClick()
    })
    expect(buffer.captureStream).toHaveBeenCalledWith(24)
    expect(buttons()[0].props.disabled).toBe(true)
    if (outcome === 'cancel start') act(() => buttons()[1].props.onClick())
    else {
      act(() => encoder().onstart?.())
      props.stamp = 'Elapsed 00:02'
      act(update)
      act(paint)
      expect(ctx.fillText.mock.calls.some(([text]) => text.includes(props.stamp))).toBe(true)
      if (outcome === 'unmount') act(() => view.unmount())
      else if (outcome === 'scene change') {
        props.title = 'Vancouver · Rain'
        act(update)
      } else act(() => buttons()[1].props.onClick())
    }
    expect(encoder().state).toBe('inactive')
    act(chunk)
    expect(track.stop).toHaveBeenCalledOnce()
    expect(props.onBusyChange.mock.calls).toEqual([[true], [false]])
    if (outcome === 'cancel start' || outcome === 'unmount') expect(downloadBlob).not.toHaveBeenCalled()
    else
      expect(downloadBlob).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'video/webm' }),
        expect.stringMatching(/^pgmaps-city-.*\.webm$/),
      )
  },
)
