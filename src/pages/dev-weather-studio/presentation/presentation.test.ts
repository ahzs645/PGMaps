import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Map as MapLibreMap } from 'maplibre-gl'
import { legend } from '../fields/scales'
import type { StormCamera } from '../storm/types'
import { combineCredits, drawCaptions } from './captions'
import { between, bookmark, tour, type Bookmark } from './cameras'
import { captureError, frameAvailable, frameSize, mapFrameClock, recordingType } from './capture'
import { anchor, frontMarks, projectStroke } from './ink'
import { microphoneAvailable, requestMicrophone } from './microphone'
import { decodeTour, encodeTour } from './tourFile'
import type { PresentationOptions } from './types'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('presenter annotations', () => {
  it('scales screen annotations with the storm viewport', () => {
    const point = anchor([200, 100], null, 400, 400)
    expect(projectStroke([point], null, 900, 600)).toEqual([[450, 150]])
  })

  it('keeps a geographic front continuous across the date line and different camera world copies', () => {
    const map = {
      getCenter: () => ({ lng: -179 }),
      project: ([x, y]: number[]) => ({ x, y }),
    } as unknown as MapLibreMap
    expect(
      projectStroke(
        [
          [179, 40],
          [-179, 39],
          [-178, 39],
        ],
        map,
        600,
        500,
      ),
    ).toEqual([
      [-181, 40],
      [-179, 39],
      [-178, 39],
    ])
  })

  it('spaces front symbols across vertices, including zero-length segments', () => {
    const marks = [
      ...frontMarks(
        [
          [0, 0],
          [15, 0],
          [15, 0],
          [30, 0],
          [30, 60],
        ],
        700,
        500,
      ),
    ]
    expect(marks).toEqual([
      { x: 15, y: 0, angle: 0, even: true },
      { x: 30, y: 15, angle: Math.PI / 2, even: false },
      { x: 30, y: 45, angle: Math.PI / 2, even: true },
    ])
  })

  it('bounds symbol work by the viewport, even after a deep zoom', () => {
    const marks = [
      ...frontMarks(
        [
          [-10_000_000, 50],
          [10_000_000, 50],
        ],
        600,
        400,
      ),
    ]
    expect(marks.length).toBeLessThan(30)
    expect(marks.some((mark) => mark.x >= 0 && mark.x < 600)).toBe(true)
  })
})

describe('camera tour', () => {
  const first = { yaw: 170, pitch: 30, zoom: 1, panX: 0, panY: 0 }
  const second = { yaw: -170, pitch: 90, zoom: 3, panX: 1, panY: -1 }
  const flight: StormCamera = { ...first, pitch: -10, flight: [0.1, 0.6, 0.3] }

  it('interpolates yaw along the short route while preserving tilt and pan', () => {
    expect(between(first, second, 0.5)).toEqual({ yaw: -180, pitch: 60, zoom: 2, panX: 0.5, panY: -0.5 })
    expect(between(second, first, 0.75).yaw).toBe(175)
  })

  it('moves between orbit and flight views without jumping into the storm', () => {
    const half = between(first, { ...second, flight: [0.5, 0.25, 0.75] }, 0.5)
    expect(half.flightMix).toBe(0.5)
    expect(half.flight).toEqual([0.5, 0.25, 0.75])
  })

  it.each([
    { from: first, to: flight, elapsed: 0, action: 'keydown', expected: first },
    { from: first, to: flight, elapsed: 400, action: 'wheel', expected: flight },
    { from: flight, to: first, elapsed: 200, action: 'stop', expected: flight },
    { from: flight, to: first, elapsed: 500, action: 'pointerdown', expected: first },
    { from: first, to: second, elapsed: 300, action: 'stop', expected: between(first, second, 0.5) },
  ])('leaves a navigable camera after $action at $elapsed ms', ({ from, to, elapsed, action, expected }) => {
    vi.useFakeTimers()
    vi.stubGlobal('window', { setTimeout, clearTimeout, matchMedia: () => ({ matches: false }) })
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(performance.now()), 100))
    vi.stubGlobal('cancelAnimationFrame', clearTimeout)
    let camera: StormCamera = from
    const surface = new EventTarget()
    const scene: PresentationOptions = {
      mode: 'storm',
      map: null,
      stormCanvasRef: { current: surface as HTMLCanvasElement },
      stormCameraRef: { current: { getCamera: () => camera, setCamera: (next) => (camera = next) } },
      title: 'Storm',
      timeLabel: 'April',
      attribution: 'Source',
      presenting: true,
      onPresent: vi.fn(),
    }
    const finished = vi.fn()
    const cancel = tour(scene, [{ mode: 'storm', camera: to }], 4, finished)
    vi.advanceTimersByTime(elapsed)
    if (action === 'stop') cancel()
    else surface.dispatchEvent(new Event(action))
    expect(camera).toEqual(expected)
    vi.runAllTimers()
    expect(camera).toEqual(expected)
    expect(finished).toHaveBeenCalledTimes(action === 'stop' ? 0 : 1)
  })

  it('waits for the actual MapLibre arrival when the GPU is slower than the nominal tour duration', () => {
    vi.useFakeTimers()
    vi.stubGlobal('window', { setTimeout, clearTimeout, matchMedia: () => ({ matches: false }) })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    const surface = new EventTarget()
    const once = vi.fn()
    const easeTo = vi.fn()
    const stop = vi.fn()
    const scene: PresentationOptions = {
      mode: 'map',
      map: {
        getCanvas: () => surface,
        once,
        off: vi.fn(),
        stop,
        easeTo,
        getCenter: () => ({ toArray: () => [-122, 54] }),
        getRoll: () => 0,
        getPitch: () => 42,
        getBearing: () => 20,
        getZoom: () => 6,
      } as unknown as MapLibreMap,
      stormCanvasRef: { current: null },
      title: 'Map',
      timeLabel: 'July',
      attribution: 'Source',
      presenting: true,
      onPresent: vi.fn(),
    }
    const view = bookmark(scene)!
    const finished = vi.fn()
    tour(scene, [view], 2, finished)
    expect(easeTo).toHaveBeenCalledWith({ center: [-122, 54], roll: 0, pitch: 42, bearing: 20, zoom: 6, duration: 600 })
    vi.advanceTimersByTime(3_000)
    expect(finished).not.toHaveBeenCalled()
    expect(once.mock.calls[0][0]).toBe('moveend')
    once.mock.calls[0][1]()
    vi.runOnlyPendingTimers()
    expect(finished).toHaveBeenCalledTimes(1)
    expect(stop).toHaveBeenCalledTimes(1)
  })

  it('copies mutable camera snapshots and lets a new gesture interrupt the tour', () => {
    vi.useFakeTimers()
    vi.stubGlobal('window', { setTimeout, clearTimeout, matchMedia: () => ({ matches: true }) })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    const current = { ...first }
    const setCamera = vi.fn()
    const surface = new EventTarget()
    const scene: PresentationOptions = {
      mode: 'storm',
      map: null,
      stormCanvasRef: { current: surface as HTMLCanvasElement },
      stormCameraRef: { current: { getCamera: () => current, setCamera } },
      title: 'Storm',
      timeLabel: 'April',
      attribution: 'Source',
      presenting: true,
      onPresent: vi.fn(),
    }
    const start = bookmark(scene)!
    current.yaw = 85
    const finished = vi.fn()
    tour(scene, [start, { mode: 'storm', camera: second }], 4, finished)
    expect(setCamera).toHaveBeenCalledWith(first)
    surface.dispatchEvent(new Event('pointerdown'))
    vi.advanceTimersByTime(10_000)
    expect(setCamera).toHaveBeenCalledTimes(1)
    expect(finished).toHaveBeenCalledTimes(1)
  })

  it('announces each camera stop in order so a saved caption follows its view', () => {
    vi.useFakeTimers()
    vi.stubGlobal('window', { setTimeout, clearTimeout, matchMedia: () => ({ matches: true }) })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    const scene: PresentationOptions = {
      mode: 'storm',
      map: null,
      stormCanvasRef: { current: new EventTarget() as HTMLCanvasElement },
      stormCameraRef: { current: { getCamera: () => first, setCamera: vi.fn() } },
      title: 'Storm',
      timeLabel: 'April',
      attribution: 'Source',
      presenting: true,
      onPresent: vi.fn(),
    }
    const captions: string[] = []
    const views = [
      { mode: 'storm' as const, camera: first, caption: 'Hook echo' },
      { mode: 'storm' as const, camera: second, caption: 'Core' },
    ]
    const finished = vi.fn()
    tour(scene, views, 2, finished, (index) => captions.push(views[index].caption))
    expect(captions).toEqual(['Hook echo'])
    vi.runAllTimers()
    expect(captions).toEqual(['Hook echo', 'Core'])
    expect(finished).toHaveBeenCalledTimes(1)
  })
})

describe('portable camera tours', () => {
  const map: Bookmark = {
    mode: 'map',
    camera: { center: [-123, 54], zoom: 6, pitch: 32, bearing: 86, roll: 0 },
  }
  const flight: Bookmark = {
    mode: 'storm',
    caption: 'Under the anvil',
    camera: { yaw: -45, pitch: -20, zoom: 2, panX: 0, panY: 0, flight: [0.25, 0.6, 0.2], flightMix: 0.5 },
  }

  it('round trips map poses and 3D flight positions, captions and timing', () => {
    for (const stop of [map, flight]) {
      const stops = [stop, { ...stop, caption: 'Second camera' }]
      expect(decodeTour(encodeTour(stops, 7), stop.mode)).toEqual({ stops, seconds: 7 })
    }
  })

  it('rejects incompatible or malformed tours before appending any of their views', () => {
    expect(() => decodeTour(encodeTour([map, flight], 6), 'map')).toThrow('Switch to 3D storm')
    expect(() => decodeTour(encodeTour([map], 0), 'map')).toThrow('Weather Studio')
    expect(() => decodeTour(encodeTour([flight], 4).replace('0.25', '90'), 'storm')).toThrow('Weather Studio')
    expect(() => decodeTour('{', 'map')).toThrow('Weather Studio')
  })

  it('keeps arbitrary properties from reaching the map camera', () => {
    const file = JSON.parse(encodeTour([map], 5))
    file.stops[0].camera.padding = -80
    file.stops[0].camera.center[0] += 360
    expect(decodeTour(JSON.stringify(file), 'map').stops).toEqual([map])
  })
})

describe('presentation export', () => {
  it('holds the previous video frame until the map redraws after a timeline change', () => {
    const once = vi.fn()
    const off = vi.fn()
    const triggerRepaint = vi.fn()
    const clock = mapFrameClock({ once, off, triggerRepaint } as unknown as MapLibreMap, '09 UTC')
    expect(clock.ready('09 UTC')).toBe(true)
    expect(clock.ready('12 UTC')).toBe(false)
    expect(clock.ready('15 UTC')).toBe(false)
    expect(triggerRepaint).toHaveBeenCalledTimes(1)
    expect(once.mock.calls[0][0]).toBe('render')
    once.mock.calls[0][1]()
    // 15 UTC was requested after the 12 UTC render was queued. A distinct
    // render is required to guarantee the newest pixels are on the canvas.
    expect(clock.ready('15 UTC')).toBe(false)
    once.mock.calls[1][1]()
    expect(clock.ready('15 UTC')).toBe(true)
    clock.invalidate()
    expect(clock.ready('15 UTC')).toBe(false)
    clock.dispose()
    expect(off).toHaveBeenCalledWith('render', once.mock.calls[2][1])
  })

  it('cannot label a previously drawn storm as the next scan while it loads', () => {
    const scene = {
      mode: 'storm' as const,
      volumeTime: '2026-01-01T10:05:00Z',
      stormCanvasRef: { current: { dataset: { volumeTime: '2026-01-01T10:00:00Z' } } as unknown as HTMLCanvasElement },
    }
    expect(frameAvailable(scene)).toBe(false)
    expect(frameAvailable({ ...scene, volumeTime: null })).toBe(false)
    expect(frameAvailable({ ...scene, volumeTime: '2026-01-01T10:00:00Z' })).toBe(true)
    expect(frameAvailable({ ...scene, mode: 'map' })).toBe(true)
  })

  it('retains native PNG resolution and keeps video dimensions even and encoder-friendly', () => {
    expect(frameSize(1901, 973, false, 'screen')).toEqual({ width: 1901, height: 973 })
    expect(frameSize(1901, 973, true, 'screen')).toEqual({ width: 1900, height: 972 })
    expect(frameSize(2160, 3840, true, 'screen')).toEqual({ width: 1080, height: 1920 })
    expect(frameSize(720, 880, true, 'portrait')).toEqual({ width: 1080, height: 1920 })
    expect(frameSize(812, 512, true, 'uhd')).toEqual({ width: 3840, height: 2160 })
  })

  it('requires a canvas stream and an available browser codec', () => {
    vi.stubGlobal('MediaRecorder', { isTypeSupported: (mime: string) => mime === 'video/mp4' })
    vi.stubGlobal('HTMLCanvasElement', { prototype: {} })
    expect(recordingType()).toBeNull()
    vi.stubGlobal('HTMLCanvasElement', { prototype: { captureStream: vi.fn() } })
    expect(recordingType()).toBe('video/mp4')
    vi.stubGlobal('MediaRecorder', { isTypeSupported: () => false })
    expect(recordingType()).toBeNull()
  })

  it('gives actionable guidance for cross-origin capture failures', () => {
    expect(captureError(new DOMException('Tainted canvas', 'SecurityError'))).toContain('Turn off external layers')
  })
})

describe('optional microphone narration', () => {
  it('detects support without requesting access and opens only an audio input on demand', async () => {
    const track = { readyState: 'live', stop: vi.fn() }
    const extra = { readyState: 'live', stop: vi.fn() }
    const getUserMedia = vi.fn().mockResolvedValue({ getAudioTracks: () => [track], getTracks: () => [track, extra] })
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } })
    expect(microphoneAvailable()).toBe(true)
    expect(getUserMedia).not.toHaveBeenCalled()
    await expect(requestMicrophone()).resolves.toBe(track)
    expect(getUserMedia).toHaveBeenCalledWith({ audio: true, video: false })
    expect(extra.stop).toHaveBeenCalledTimes(1)
    expect(track.stop).not.toHaveBeenCalled()
  })

  it('reports unavailable or denied access and never retries the request automatically', async () => {
    vi.stubGlobal('navigator', {})
    expect(microphoneAvailable()).toBe(false)
    await expect(requestMicrophone()).rejects.toThrow('secure connection')
    const getUserMedia = vi.fn().mockRejectedValue(new DOMException('Denied', 'NotAllowedError'))
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } })
    await expect(requestMicrophone()).rejects.toThrow('Microphone access was denied')
    expect(getUserMedia).toHaveBeenCalledTimes(1)
  })

  it('requests an audio-capable encoder only for narrated recordings', () => {
    vi.stubGlobal('HTMLCanvasElement', { prototype: { captureStream: vi.fn() } })
    vi.stubGlobal('MediaRecorder', { isTypeSupported: () => true })
    expect(recordingType()).toBe('video/webm;codecs=vp8')
    expect(recordingType(true)).toBe('video/webm;codecs=vp8,opus')
  })
})

describe('presentation caption layout', () => {
  it('merges the visible attribution control with the weather credits for portable frames', () => {
    expect(combineCredits('NOAA · NASA', 'NASA | © OpenStreetMap contributors | © CARTO')).toBe(
      'NOAA · NASA · © OpenStreetMap contributors · © CARTO · openstreetmap.org/copyright',
    )
  })

  it('retains provider and valid-time pairs even if a provider appears more than once', () => {
    const weather = 'NOAA · 12 UTC · NOAA · 15 UTC · NASA · 15 UTC'
    expect(combineCredits(weather, 'NASA | Natural Earth')).toBe(weather + ' · Natural Earth')
    const radar = 'Gridded from NOAA NEXRAD Level II'
    expect(combineCredits(radar + ' via Unidata', radar + ' | Natural Earth')).toBe(
      radar + ' via Unidata · Natural Earth',
    )
  })

  function paint(
    placement: 'upper' | 'lower',
    attribution = 'Observations',
    width = 390,
    height = 800,
    paired = false,
  ) {
    const fillText = vi.fn()
    const fillRect = vi.fn()
    const drawImage = vi.fn()
    const scale = vi.fn()
    const translate = vi.fn()
    const addColorStop = vi.fn()
    const context = {
      save: vi.fn(),
      restore: vi.fn(),
      scale,
      translate,
      fillRect,
      fillText,
      drawImage,
      createLinearGradient: () => ({ addColorStop }),
      measureText: (word: string) => ({ width: word.length * 6 }),
    } as unknown as CanvasRenderingContext2D
    drawCaptions(
      context,
      {
        mode: 'map',
        map: {
          getContainer: () => ({ querySelector: () => ({ textContent: 'Map credits' }) }),
        } as unknown as MapLibreMap,
        title: 'Cloud tops',
        headline: 'Pacific storm',
        clock: 'off',
        marked: true,
        placement,
        preset: 'portrait',
        stormCanvasRef: { current: null },
        presenting: true,
        onPresent: vi.fn(),
        timeLabel: '22:00 UTC',
        attribution,
        legend: paired ? legend('PM2.5', 'µg/m³', [0, 10, 35], ['#e2f4ff', '#c8ff60', '#f65e28']) : undefined,
        secondaryLegend: paired ? legend('Wind at 700 hPa', 'km/h', [0, 20], ['#f2feff', '#15cde8']) : undefined,
        providerLegend: { naturalWidth: 420, naturalHeight: 95 } as HTMLImageElement,
      },
      width,
      height,
      true,
    )
    return {
      rows: fillText.mock.calls.map(([value]) => value),
      ramps: fillText.mock.calls.filter(([value]) => /^(PM2.5|Wind)/.test(value)),
      stops: addColorStop.mock.calls,
      titleY: fillText.mock.calls[0][2],
      titleWidth: fillRect.mock.calls[0][2],
      lastY: (translate.mock.calls[0]?.[1] ?? 0) + (scale.mock.calls[0]?.[1] ?? 1) * fillText.mock.calls.at(-1)![2],
      keyY: drawImage.mock.calls[0]?.[2],
      keyWidth: drawImage.mock.calls[0]?.[3],
      keyHeight: drawImage.mock.calls[0]?.[4],
    }
  }

  it.each(['upper', 'lower'] as const)('keeps both air and forecast scales clear of a %s title', (placement) => {
    const { ramps, stops, titleY } = paint(placement, 'CAMS · ECCC', 390, 270, true)
    expect(ramps[0][0]).toBe('PM2.5 · µg/m³')
    expect(ramps[1][0]).toBe('Wind at 700 hPa · km/h')
    expect(ramps[0][1]).toBe(ramps[1][1])
    expect(ramps[1][2] - ramps[0][2]).toBeGreaterThanOrEqual(60)
    if (placement === 'lower') expect(ramps[1][2] + 40).toBeLessThan(titleY)
    else expect(ramps[0][2]).toBeGreaterThan(titleY + 60)
    expect(stops).toEqual([
      [0, '#e2f4ff'],
      [0.5, '#c8ff60'],
      [1, '#f65e28'],
      [0, '#f2feff'],
      [1, '#15cde8'],
    ])
    const short = paint(placement, 'CAMS · ECCC', 640, 230, true)
    expect(short.ramps[0][2]).toEqual(short.ramps[1][2])
    expect(short.ramps[1][1] - short.ramps[0][1]).toBeGreaterThan(220)
  })

  it.each(['upper', 'lower'] as const)('fits every provider and source time in a crowded %s caption', (placement) => {
    const credits = Array.from({ length: 20 }, (_, i) => 'Source ' + i + ' · 29 Dec 2026, 19:00 UTC').join(' · ')
    const { rows, lastY, keyY } = paint(placement, credits, 320, 300)
    expect(rows.join(' ')).toContain(credits + ' · Map credits')
    expect(lastY).toBeLessThan(290)
    expect(keyY).toBeUndefined()
  })

  it('keeps time, product, annotations and credits when a custom headline is set', () => {
    const { rows, titleY, keyY } = paint('upper')
    expect(rows).toEqual([
      'Pacific storm',
      'Cloud tops · 22:00 UTC',
      'Manual annotations',
      'Observations · Map credits',
    ])
    expect(titleY).toBeLessThan(keyY)
  })

  it('keeps the provider legend clear of the lower third, preserving its ratio on a phone', () => {
    const { titleY, titleWidth, keyY, keyWidth, keyHeight } = paint('lower')
    expect(titleY).toBeGreaterThan(640)
    expect(titleWidth).toBeLessThan(310)
    expect(keyY + keyHeight).toBeLessThan(titleY)
    expect(keyWidth).toBeLessThan(390)
    expect(keyWidth / keyHeight).toBeCloseTo(420 / 95)
  })
})
