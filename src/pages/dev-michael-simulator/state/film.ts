import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'
import type { Pixels } from '@/lib/photoMatching/skylineFit'
import { resizedCamera } from '@/lib/photoMatching/surfaceProjection'
import { capabilityAtom, refusing } from '@/lib/state/capability'
import { readFailure } from '@/lib/state/reads'
import { toolRuntime } from '@/lib/state/runtime'
import { noWorker, type WorkerHandle, type WorkerStarter } from '@/lib/state/worker'
import { FOLLOW_SIZE, followShot, type FollowPort } from '../matching/follow'
import type { FrameCamera } from '../matching/camera'
import { shotAt, shotOf, sortCameras, withShot, type FilmShot } from '../matching/film'
import type { Elevations } from './trip'

/** A second, silent copy of the linked film, so following a shot never moves
 * the one being watched. */
export type FilmFrames = { length: number; frame: (time: number) => Promise<Pixels>; close: () => void }
export const filmFramesAtom = capabilityAtom<{
  open: (src: string, size: { width: number; height: number }, signal: AbortSignal) => Promise<FilmFrames>
}>('michael:film-frames', { open: refusing('No film reader available.') })
export const followWorkerAtom = Atom.make<WorkerStarter>(noWorker('following the film')).pipe(
  Atom.keepAlive,
  Atom.withLabel('michael:follow-worker'),
)

/** Matched cameras opened for this visit. Like the film, they stay in this tab. */
export const filmStartsAtom = Atom.make<readonly FrameCamera[]>([]).pipe(
  Atom.keepAlive,
  Atom.withLabel('michael:film-starts'),
)

export type FollowedFilm = {
  src: string
  shots: readonly FilmShot[]
  /** Matched frames already tried, with or without a shot to show for it. */
  tried: readonly number[]
}
export const noFilm: FollowedFilm = { src: '', shots: [], tried: [] }
export const followedAtom = Atom.make<FollowedFilm>(noFilm).pipe(
  Atom.keepAlive,
  Atom.withLabel('michael:followed-shots'),
)

/** Ask the worker one thing at a time. */
function asker(worker: WorkerHandle, signal: AbortSignal) {
  let id = 0
  return <Answer>(message: object) =>
    new Promise<Answer>((resolve, reject) => {
      signal.throwIfAborted()
      const mine = ++id
      const stop = () => reject(Error('Stopped.'))
      signal.addEventListener('abort', stop, { once: true })
      worker.onerror = (event) => reject(Error(event.message || 'Could not follow the film.'))
      worker.onmessage = ({ data }) => {
        const reply = data as { id: number; answer?: unknown; error?: string }
        if (reply.id !== mine) return
        signal.removeEventListener('abort', stop)
        if (reply.error) reject(Error(reply.error))
        else resolve(reply.answer as Answer)
      }
      worker.postMessage({ ...message, id: mine })
    })
}

export type FollowRequest = {
  src: string
  /** Seconds in the linked file for each second of the film. */
  scale: number
  cameras: readonly FrameCamera[]
  grid: Elevations
}

/** Follow each matched frame through its shot, one after another. Finished
 * shots are published as they come, and stay if this is stopped. */
export const followFilmAtom = toolRuntime
  .fn(({ src, scale, cameras, grid }: FollowRequest, get) => {
    const { open } = get(filmFramesAtom)
    const { start } = get(followWorkerAtom)
    const known = () => {
      const now = get.registry.get(followedAtom)
      return now.src === src ? now : { ...noFilm, src }
    }
    const { shots } = sortCameras(cameras)
    if (shots.length) get.set(followedAtom, { ...known(), shots: shots.reduce(withShot, known().shots) })
    const run = async (signal: AbortSignal) => {
      const film = await open(src, FOLLOW_SIZE, signal)
      let worker: WorkerHandle | undefined
      try {
        worker = start()
        const ask = asker(worker, signal)
        await ask({ kind: 'grid', data: grid.data, fine: grid.fine })
        for (const { time, pose } of cameras) {
          signal.throwIfAborted()
          const now = known()
          if (now.tried.includes(time)) continue
          let found: { cameras: FrameCamera[]; seen: number } = { cameras: [], seen: 0 }
          if (!shotAt(now.shots, time) && time * scale <= film.length) {
            const pixels = (t: number) => film.frame(t * scale)
            const port: FollowPort = {
              begin: async (t) =>
                ask({ kind: 'begin', time: t, pixels: await pixels(t), pose: resizedCamera(pose, FOLLOW_SIZE) }),
              rewind: () => ask({ kind: 'rewind' }),
              step: async (t, keep) => ask({ kind: 'step', time: t, pixels: await pixels(t), keep }),
            }
            found = await followShot(port, time, 14, film.length / scale)
          }
          const next = known()
          get.set(followedAtom, {
            src,
            shots: found.cameras.length > 2 ? withShot(next.shots, shotOf(found.cameras, found.seen)) : next.shots,
            tried: [...next.tried, time],
          })
        }
      } finally {
        worker?.terminate()
        film.close()
      }
    }
    return Effect.tryPromise({ try: run, catch: readFailure })
  })
  .pipe(Atom.keepAlive, Atom.withLabel('michael:follow-film'))
