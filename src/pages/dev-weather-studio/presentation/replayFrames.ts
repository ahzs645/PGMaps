import { flushSync } from 'react-dom'
import { windTrails } from '../fields/particles'
import { MARINE_SETTINGS } from '../fields/scales'
import { readFieldView } from '../fields/view'
import { dateLabel } from '../time'
import { bookmark } from './cameras'
import { makeFrame } from './capture'
import { replayIssue, waitForFrame, webmAvailable, type ReplayOutput, type ReplayPlan } from './replayPlan'
import { zipWriter } from './replayZip'
import type { Scene } from './types'

export type ReplayProgress = { done: number; total: number; time: number }
export interface ReplayWriter {
  add: (canvas: HTMLCanvasElement, ordinal: number, scene: Scene) => Promise<void>
  finish: () => Promise<Blob>
  cancel?: () => void
}

// A module load or canvas encoder may finish after the user has cancelled.
// Release the timeline immediately and ignore any late result.
async function interruptible<T>(result: Promise<T>, signal: AbortSignal) {
  let cancel: () => void
  let timer: ReturnType<typeof setTimeout>
  const stop = new Promise<never>((_, reject) => {
    cancel = () => reject(signal.reason)
    timer = setTimeout(() => reject(new Error('Export timed out. Keep this tab visible and try again.')), 30000)
    if (signal.aborted) cancel()
    else signal.addEventListener('abort', cancel, { once: true })
  })
  try {
    return await Promise.race([result, stop])
  } finally {
    clearTimeout(timer!)
    signal.removeEventListener('abort', cancel!)
  }
}

// Sample the same seeded warm start at each valid time, independent of the
// number of animation frames the device rendered while waiting.
function stillWind(scene: Scene, canvas: HTMLCanvasElement) {
  const { map, replay } = scene
  if (!map || !replay) return
  const marine = replay.layers.clock === 'milton' && replay.state.convergence
  const frame = marine ? replay.layers.marine.frame : replay.layers.frame
  const settings = marine ? MARINE_SETTINGS : (replay.layers.visibleFields ?? replay.state.fields)
  if (!frame || settings.wind !== 'particles') return
  const view = readFieldView(map, frame.grid)
  const { density, speed, scalar, opacity } = settings
  const ctx = canvas.getContext('2d')!
  ctx.setTransform(canvas.width / view.width, 0, 0, canvas.height / view.height, 0, 0)
  windTrails(view, frame, density, speed)(ctx, 0, scalar === 'cloud' ? opacity : 0)
  return canvas
}

export function replaySurface(scene: Scene) {
  return scene.mode === 'map' ? scene.map?.getCanvas() : scene.stormCanvasRef.current
}

export async function renderReplay(
  read: () => Scene,
  ink: () => HTMLCanvasElement | null,
  plan: ReplayPlan,
  signal: AbortSignal,
  progress: (value: ReplayProgress) => void,
  output: ReplayOutput = { format: 'zip' },
) {
  const initial = read()
  const source = initial.replay
  const surface = replaySurface(initial)
  if (!source || !surface?.isConnected) throw new Error('Wait for the replay to load.')
  signal.throwIfAborted()
  const issue = replayIssue(source, plan.indexes)
  if (issue) throw new Error(issue)
  if (output.format === 'webm' && !webmAvailable())
    throw new Error('WebM needs WebCodecs on HTTPS or localhost. Choose PNG ZIP.')
  const { indexes, width, height } = plan
  const {
    layers: { index, times, clock },
    playing,
    seek,
    setPlaying,
  } = source
  const camera = bookmark(initial)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  let writer: ReplayWriter | undefined
  let compositor: ReturnType<typeof makeFrame> | undefined
  const total = indexes.length
  const viewport = [surface.clientWidth, surface.clientHeight]
  setPlaying(false)
  try {
    if (output.format === 'webm') {
      const { webmWriter } = await interruptible(import('./replayWebm'), signal)
      writer = await interruptible(webmWriter(plan, output.rate, signal), signal)
    } else writer = await interruptible(zipWriter(source, plan, signal), signal)
    for (const [ordinal, i] of indexes.entries()) {
      signal.throwIfAborted()
      const time = times[i]
      progress({ done: ordinal, total, time })
      signal.throwIfAborted()
      seek(i)
      const frame = await waitForFrame(read, i, time, signal)
      if (
        replaySurface(frame) !== surface ||
        surface.clientWidth !== viewport[0] ||
        surface.clientHeight !== viewport[1]
      )
        throw new Error('The view changed size. Keep the same window size during export.')
      const shown = frame.replay?.layers.shownTime ?? time
      const timeLabel =
        clock === 'volume'
          ? new Date(shown).toISOString().slice(0, 19).replace('T', ' ') + ' UTC'
          : dateLabel(shown, 'utc')
      const scene: Scene = { ...frame, clock: 'off', preset: 'screen', timeLabel }
      compositor ??= makeFrame(scene, false, { width, height })
      const phaseMs = output.format === 'webm' ? (ordinal * 1000) / output.rate : i * 500
      compositor.draw(scene, ink(), stillWind(scene, canvas), phaseMs)
      await interruptible(writer.add(compositor.frame, ordinal, scene), signal)
    }
    signal.throwIfAborted()
    progress({ done: total, total, time: times[indexes[total - 1]] })
    const blob = await interruptible(writer.finish(), signal)
    signal.throwIfAborted()
    writer = undefined
    return blob
  } finally {
    writer?.cancel?.()
    canvas.width = canvas.height = 0
    if (compositor) compositor.frame.width = compositor.frame.height = 0
    // Milton can follow the forecast centre during each seek. Restore the
    // camera after the original timeline tick and its follow effect commit.
    if (surface.isConnected && read().replay?.scene === source.scene && replaySurface(read()) === surface) {
      flushSync(() => {
        seek(index)
        setPlaying(playing)
      })
      if (clock === 'milton' && camera?.mode === 'map') initial.map?.stop().jumpTo(camera.camera)
    }
  }
}
