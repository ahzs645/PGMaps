import { afterEach, describe, expect, it, vi } from 'vitest'
import { record } from './capture'
import type { Scene } from './types'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

class Track extends EventTarget {
  readyState = 'live'
  stop() {
    this.readyState = 'ended'
  }
}

// Keep device lifetime tests independent of browser permissions and codecs.
// A real encoder is allowed to finish asynchronously after stop().
class Encoder {
  static current: Encoder
  static isTypeSupported = () => true
  ondataavailable?: (event: { data: Blob }) => void
  onstart?: () => void
  onstop?: () => void
  onerror?: () => void
  state = 'inactive'
  start() {
    this.state = 'recording'
    Encoder.current = this
  }
  stop() {
    this.state = 'inactive'
  }
}

function setup(narrated: boolean) {
  const video = new Track()
  const mic = new Track()
  const tracks = [video]
  const stream = { getTracks: () => tracks, addTrack: (track: Track) => tracks.push(track) }
  const canvas = {
    getContext: () => ({
      save: vi.fn(),
      restore: vi.fn(),
      translate: vi.fn(),
      scale: vi.fn(),
      fillRect: vi.fn(),
      drawImage: vi.fn(),
      fillText: vi.fn(),
      measureText: () => ({ width: 20 }),
    }),
    captureStream: () => stream,
  }
  vi.stubGlobal('MediaRecorder', Encoder)
  vi.stubGlobal('HTMLCanvasElement', { prototype: canvas })
  vi.stubGlobal('document', { createElement: () => canvas })
  vi.stubGlobal('requestAnimationFrame', vi.fn())
  vi.stubGlobal('cancelAnimationFrame', vi.fn())
  const surface = { width: 960, height: 540, clientWidth: 960, clientHeight: 540 } as HTMLCanvasElement
  const scene: Scene = {
    mode: 'storm',
    map: null,
    stormCanvasRef: { current: surface },
    title: 'Storm',
    timeLabel: '19 UTC',
    attribution: 'NOAA',
    presenting: false,
    onPresent: vi.fn(),
    headline: '',
    placement: 'upper',
    clock: 'off',
    preset: 'screen',
    marked: false,
  }
  const complete = vi.fn()
  const fail = vi.fn()
  const recorder = record(
    () => scene,
    () => null,
    vi.fn(),
    complete,
    fail,
    '24',
    narrated ? (mic as unknown as MediaStreamTrack) : undefined,
  )
  return { mic, video, tracks, complete, fail, recorder, encoder: Encoder.current }
}

describe('recording lifetime', () => {
  it('keeps silent videos free of audio tracks', () => {
    const { tracks, video, recorder } = setup(false)
    expect(tracks).toEqual([video])
    recorder.dispose()
    expect(video.readyState).toBe('ended')
  })

  it('releases the microphone immediately, before the encoded video is delivered', () => {
    vi.useFakeTimers()
    const { tracks, mic, video, complete, recorder, encoder } = setup(true)
    expect(tracks).toEqual([video, mic])
    encoder.onstart?.()
    vi.advanceTimersByTime(60_000)
    expect(mic.readyState).toBe('live')
    recorder.stop()
    expect(mic.readyState).toBe('ended')
    expect(complete).not.toHaveBeenCalled()
    encoder.ondataavailable?.({ data: new Blob(['video']) })
    encoder.onstop?.()
    expect(complete).toHaveBeenCalledTimes(1)
    expect(video.readyState).toBe('ended')
  })

  it('closes the input device when an encoder silently stalls before starting', () => {
    vi.useFakeTimers()
    const { mic, video, fail, complete } = setup(true)
    vi.advanceTimersByTime(30_000)
    expect(mic.readyState).toBe('ended')
    expect(video.readyState).toBe('ended')
    expect(fail).toHaveBeenCalledWith(
      expect.objectContaining({ message: expect.stringContaining('microphone is off') }),
    )
    expect(complete).not.toHaveBeenCalled()
  })

  it.each(['disconnect', 'encoder failure', 'unmount'])('releases every track on %s without downloading', (cause) => {
    const { mic, video, complete, fail, recorder, encoder } = setup(true)
    if (cause === 'disconnect') mic.dispatchEvent(new Event('ended'))
    else if (cause === 'encoder failure') encoder.onerror?.()
    else recorder.dispose()
    encoder.onstop?.()
    expect(mic.readyState).toBe('ended')
    expect(video.readyState).toBe('ended')
    expect(complete).not.toHaveBeenCalled()
    expect(fail).toHaveBeenCalledTimes(cause === 'unmount' ? 0 : 1)
  })
})
