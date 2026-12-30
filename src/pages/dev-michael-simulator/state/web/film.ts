import type { WorkerStarter } from '@/lib/state/worker'
import { filmFramesAtom, followWorkerAtom, type FilmFrames } from '../film'

/** Read one frame after another from a hidden copy of the linked file. */
async function open(src: string, size: { width: number; height: number }, signal: AbortSignal): Promise<FilmFrames> {
  signal.throwIfAborted()
  if (!src.startsWith('blob:')) throw Error('Link the film to follow its camera.')
  const video = document.createElement('video')
  video.preload = 'auto'
  video.muted = true
  video.playsInline = true
  const canvas = document.createElement('canvas')
  canvas.width = size.width
  canvas.height = size.height
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw Error('Frame capture unavailable.')
  const close = () => {
    video.removeAttribute('src')
    video.load()
  }
  const settled = (event: 'loadeddata' | 'seeked', begin: () => void) =>
    new Promise<void>((resolve, reject) => {
      const end = (error?: Error) => {
        clearTimeout(timer)
        video.removeEventListener(event, ready)
        video.removeEventListener('error', failed)
        signal.removeEventListener('abort', stopped)
        if (error) reject(error)
        else resolve()
      }
      const ready = () => end()
      const failed = () => end(Error('Could not read this video. Try a local H.264 MP4.'))
      const stopped = () => end(Error('Stopped.'))
      const timer = setTimeout(() => end(Error('A frame took too long to load.')), 20000)
      video.addEventListener(event, ready)
      video.addEventListener('error', failed)
      signal.addEventListener('abort', stopped)
      begin()
    })
  try {
    await settled('loadeddata', () => {
      video.src = src
    })
  } catch (error) {
    close()
    throw error
  }
  return {
    length: video.duration,
    close,
    frame: async (time) => {
      signal.throwIfAborted()
      // A time on the boundary may show the frame before it.
      const target = Math.min(time + 0.004, video.duration - 0.01)
      if (Math.abs(video.currentTime - target) > 0.001)
        await settled('seeked', () => {
          video.currentTime = target
        })
      context.drawImage(video, 0, 0, size.width, size.height)
      return context.getImageData(0, 0, size.width, size.height)
    },
  }
}

const worker: WorkerStarter = {
  start: () => new Worker(new URL('../../matching/follow.worker.ts', import.meta.url), { type: 'module' }),
}
export const filmBindings = [
  [filmFramesAtom, { open }],
  [followWorkerAtom, worker],
] as const
