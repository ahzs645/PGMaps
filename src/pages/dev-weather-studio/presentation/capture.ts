import { drawCaptions } from './captions'
import { displayedImage, mapCaptureIssue, mapMatches, waitForDraw } from './replayPlan'
import type { Scene } from './types'

export const frameRates = ['24', '30', '60'] as const
export type FrameRate = (typeof frameRates)[number]
export const frames = {
  screen: { label: 'Fit current view', width: 0, height: 0 },
  landscape: { label: 'Landscape · 1920 × 1080', width: 1920, height: 1080 },
  portrait: { label: 'Vertical · 1080 × 1920', width: 1080, height: 1920 },
  uhd: { label: '4K · 3840 × 2160', width: 3840, height: 2160 },
}
export type FramePreset = keyof typeof frames

export function recordingType(narration = false) {
  if (
    typeof MediaRecorder === 'undefined' ||
    typeof MediaRecorder.isTypeSupported !== 'function' ||
    typeof HTMLCanvasElement === 'undefined' ||
    !HTMLCanvasElement.prototype.captureStream
  )
    return null
  const webm = narration ? 'video/webm;codecs=vp8,opus' : 'video/webm;codecs=vp8'
  return [webm, 'video/webm', 'video/mp4'].find((type) => MediaRecorder.isTypeSupported(type)) ?? null
}

export function captureError(reason: unknown) {
  if (reason instanceof Error && reason.name === 'SecurityError') {
    return 'This browser blocked an image from another site. Turn off external layers and try again.'
  }
  return reason instanceof Error ? reason.message : 'The browser could not export this view.'
}

// A new scan can be selected before its volume is decoded and drawn. Keep
// the last correctly labelled video frame until the renderer catches up.
export function frameAvailable(
  scene: Pick<Scene, 'mode' | 'volumeTime' | 'stormCanvasRef' | 'replay'> & Partial<Pick<Scene, 'map'>>,
) {
  if (scene.mode === 'map') return !scene.replay || (!!scene.map && mapMatches(scene.map, scene.replay))
  if (scene.volumeTime === undefined) return true
  return scene.volumeTime !== null && scene.stormCanvasRef.current?.dataset.volumeTime === scene.volumeTime
}

// Labels can be identical across providers or sub-minute scans. Use the
// actual source clocks to invalidate a pending frame when scrubbing.
export function captureKey(scene: Scene) {
  const layers = scene.replay?.layers
  const state = scene.replay?.state
  const key = [
    scene.timeLabel,
    scene.title,
    scene.attribution,
    scene.legend?.label,
    scene.secondaryLegend?.label,
    layers?.clock,
    layers?.time,
    layers?.shownTime,
    layers?.frame?.time,
    layers?.frame?.level,
    state?.cams ? layers?.cams.time : null,
    state?.cams ? layers?.cams.field : null,
    state?.air ? layers?.air.status.asOf : null,
    state?.air ? layers?.air.status.count : null,
    state?.airArchive,
    state?.modelledSmoke ? state.smokeSource : null,
    scene.volumeTime,
  ]
  if (scene.mode === 'map' && state && layers) {
    for (const { id } of layers.images) {
      if (!state.imagery[id]) continue
      const status = layers.imagery[id]
      const frame = displayedImage(status)
      key.push(id, status?.state, frame?.time, frame?.run)
    }
  }
  return key.join('|')
}

export function prepareCapture(read: () => Scene, signal: AbortSignal, still = false) {
  const { map, mode, replay } = read()
  // GeoJSON labels fade between placements after a source update. Give a
  // paused still time to finish that fade without blocking real-time video.
  const settleLabels = still && mode === 'map' && replay && !replay.playing && replay.state.hazards.length
  let requested = ''
  return waitForDraw(
    read,
    (scene, rendered) => {
      if (scene.map !== map || scene.mode !== mode) throw new Error('The scene changed. Try again.')
      if (mode === 'map' && scene.replay) {
        const issue = mapCaptureIssue(scene.replay)
        if (issue) throw new Error(issue)
        const { state, layers } = scene.replay
        if (still && layers.images.some(({ id }) => state.imagery[id] && layers.imagery[id]?.shown)) return false
      }
      if (!frameAvailable(scene)) return false
      const key = captureKey(scene)
      if (!rendered) requested = key
      return key === requested
    },
    signal,
    settleLabels ? 'idle' : 'render',
    'The selected layers did not finish drawing. Check coverage and try again.',
  )
}

// A React timeline tick updates the caption before MapLibre has necessarily
// drawn the changed source. Hold the previous video frame through that gap.
export function mapFrameClock(map: Scene['map'], initial: string) {
  let drawn = initial
  let requested = initial
  let pending = false
  function rendered() {
    pending = false
    drawn = requested
  }
  return {
    ready(time: string) {
      if (!map) return true
      if (pending) return false
      if (drawn === time) return true
      requested = time
      pending = true
      map.once('render', rendered)
      map.triggerRepaint()
      return false
    },
    invalidate() {
      // Rapid A → B → A scrubbing can leave B visible despite an unchanged
      // label. Require a fresh render when any source marker was pending.
      requested = drawn = ''
    },
    dispose() {
      if (pending) map?.off('render', rendered)
    },
  }
}

function visibleCanvas(scene: Scene) {
  const surface = scene.mode === 'map' ? scene.map?.getCanvas() : scene.stormCanvasRef.current
  if (!surface?.width || !surface.height || !surface.clientWidth || !surface.clientHeight) {
    throw new Error('Wait for the scene to finish loading and try again.')
  }
  return surface
}

// Keep the encoder's dimensions fixed, even if a sidebar opens or presentation
// mode changes the aspect ratio of the view during recording.
export function frameSize(width: number, height: number, video: boolean, preset: FramePreset) {
  if (preset !== 'screen') return { width: frames[preset].width, height: frames[preset].height }
  if (!video) return { width, height }
  const scale = Math.min(1, 1920 / Math.max(width, height), 1080 / Math.min(width, height))
  const even = (value: number) => Math.max(2, 2 * Math.floor((value * scale) / 2))
  return { width: even(width), height: even(height) }
}

export function makeFrame(
  scene: Scene,
  video: boolean,
  size?: { width: number; height: number },
  target?: HTMLCanvasElement,
) {
  if (!frameAvailable(scene)) throw new Error('Wait for the selected layers to finish drawing and try again.')
  const source = visibleCanvas(scene)
  const preset = scene.preset
  const frame = target ?? document.createElement('canvas')
  Object.assign(frame, size ?? frameSize(source.width, source.height, video, preset))
  const ctx = frame.getContext('2d', { alpha: false })
  if (!ctx) throw new Error('This browser could not create a capture canvas.')

  const draw = (next: Scene, ink: HTMLCanvasElement | null, stillWind?: HTMLCanvasElement, phaseMs?: number) => {
    const surface = visibleCanvas(next)
    const width = surface.clientWidth
    const height = surface.clientHeight
    const scale = Math.min(frame.width / width, frame.height / height)
    ctx.save()
    ctx.fillStyle = next.light ? '#ffffff' : '#0a111b'
    ctx.fillRect(0, 0, frame.width, frame.height)
    ctx.translate((frame.width - width * scale) / 2, (frame.height - height * scale) / 2)
    ctx.scale(scale, scale)
    // The page shows the storm's scale in a legend over the canvas, so an
    // export draws the picture again with the scale in it. Archive exports
    // use a repeatable phase for the storm's wind, even when a software
    // renderer spends seconds on a single volume.
    const storm = next.mode === 'storm' ? next.stormCameraRef?.current : null
    const projected = (phaseMs !== undefined && storm?.drawForExport?.(ctx, phaseMs)) || storm?.drawForExport?.(ctx)
    if (!projected) ctx.drawImage(surface, 0, 0, width, height)
    if (next.mode === 'map' && next.map) {
      const overlays = next.map.getCanvasContainer().querySelectorAll<HTMLCanvasElement>('canvas[data-weather-capture]')
      for (const overlay of overlays) {
        if (!overlay.width || !overlay.height || !overlay.clientWidth || !overlay.clientHeight) continue
        const style = getComputedStyle(overlay)
        if (style.visibility === 'hidden') continue
        ctx.globalAlpha = Number(style.opacity)
        const image = stillWind && overlay.dataset.weatherOverlay === 'wind' ? stillWind : overlay
        ctx.drawImage(image, 0, 0, width, height)
      }
      ctx.globalAlpha = 1
    }
    if (ink?.width && ink.height) ctx.drawImage(ink, 0, 0, width, height)
    ctx.restore()

    // Size labels in output pixels. A 4K display reduced to a 960 px sequence
    // should still have legible timestamps and credits.
    const unit =
      preset === 'screen'
        ? Math.min(Math.max(1, scale), frame.width / 300, frame.height / 300)
        : frame.width / (preset === 'portrait' ? 432 : 1280)
    ctx.save()
    ctx.scale(unit, unit)
    drawCaptions(ctx, next, frame.width / unit, frame.height / unit, true)
    ctx.restore()
  }
  return { frame, draw }
}

export async function snapshot(read: () => Scene, ink: () => HTMLCanvasElement | null, signal: AbortSignal) {
  const scene = await prepareCapture(read, signal, true)
  signal.throwIfAborted()
  const { frame, draw } = makeFrame(scene, false)
  draw(scene, ink())
  return encodePng(frame)
}

export function encodePng(frame: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) => {
    frame.toBlob((blob) => {
      if (blob?.size) resolve(blob)
      else reject(new Error('PNG encoding failed. Try a smaller view.'))
    }, 'image/png')
  })
}

export interface Recording {
  stop: () => void
  dispose: () => void
}

export function record(
  readScene: () => Scene,
  readInk: () => HTMLCanvasElement | null,
  started: () => void,
  complete: (blob: Blob) => void,
  fail: (reason: unknown) => void,
  fps: FrameRate,
  narration?: MediaStreamTrack,
): Recording {
  const mimeType = recordingType(!!narration)
  if (!mimeType) throw new Error('Video recording is unavailable in this browser.')
  const initial = readScene()
  const { frame, draw } = makeFrame(initial, true)
  draw(initial, readInk())
  const interval = 1000 / Number(fps)
  const stream = frame.captureStream(Number(fps))
  const clock = mapFrameClock(initial.mode === 'map' ? initial.map : null, captureKey(initial))
  let startup: ReturnType<typeof setTimeout> | undefined
  const release = () => {
    clearTimeout(startup)
    narration?.removeEventListener('ended', disconnected)
    for (const track of stream.getTracks()) if (track.readyState !== 'ended') track.stop()
    clock.dispose()
  }
  const chunks: Blob[] = []
  let raf = 0
  let recorder: MediaRecorder
  try {
    if (narration) {
      stream.addTrack(narration)
      narration.addEventListener('ended', disconnected)
    }
    recorder = new MediaRecorder(stream, {
      mimeType,
      videoBitsPerSecond: initial.preset === 'uhd' ? 20_000_000 : 6_000_000,
    })
    // The browser can take several seconds to initialize a 4K encoder.
    // Until the first frame actually starts, stopping means cancel, not save.
    recorder.onstart = () => {
      clearTimeout(startup)
      started()
    }
    recorder.ondataavailable = (event) => {
      if (event.data.size) chunks.push(event.data)
    }
    recorder.onerror = () => {
      dispose()
      fail(new Error('The browser stopped encoding the video. Try a smaller view.'))
    }
    recorder.onstop = () => {
      cancelAnimationFrame(raf)
      release()
      if (!chunks.length) {
        fail(new Error('No video frames were captured. Keep the tab visible and try again.'))
        return
      }
      try {
        complete(new Blob(chunks, { type: mimeType.split(';')[0] }))
      } catch (reason) {
        fail(reason)
      }
    }
    // A live audio track can fail to deliver samples without raising an
    // encoder error. Never leave a microphone open indefinitely on startup.
    if (narration) {
      startup = setTimeout(() => {
        dispose()
        fail(new Error('Recording did not start. The microphone is off. Check the input device or record silently.'))
      }, 30_000)
    }
    recorder.start(1000)
  } catch (error) {
    release()
    throw error
  }

  function stop() {
    cancelAnimationFrame(raf)
    clearTimeout(startup)
    try {
      if (recorder.state !== 'inactive') recorder.stop()
    } catch (reason) {
      const notify = !!recorder.onstop
      detach()
      release()
      if (notify) fail(reason)
    } finally {
      // The input device can be released while the browser finishes the video.
      narration?.removeEventListener('ended', disconnected)
      if (narration?.readyState === 'live') narration.stop()
    }
  }

  function disconnected() {
    dispose()
    fail(new Error('The microphone disconnected. Recording was cancelled. Reconnect the device or record silently.'))
  }

  function detach() {
    recorder.onstart = recorder.ondataavailable = recorder.onstop = recorder.onerror = null
  }

  function dispose() {
    detach()
    stop()
    release()
  }

  let lastFrame = 0
  function paint(now: number) {
    try {
      const scene = readScene()
      if (scene.mode !== initial.mode || (scene.mode === 'map' && scene.map !== initial.map)) {
        stop()
        return
      }
      if (now - lastFrame >= interval) {
        if (!frameAvailable(scene)) clock.invalidate()
        else if (clock.ready(captureKey(scene))) {
          draw(scene, readInk())
          lastFrame = now - ((now - lastFrame) % interval)
        }
      }
      raf = requestAnimationFrame(paint)
    } catch (error) {
      dispose()
      fail(error)
    }
  }
  raf = requestAnimationFrame(paint)
  return { stop, dispose }
}
