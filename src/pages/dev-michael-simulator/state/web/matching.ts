import type { Pixels } from '@/lib/photoMatching/skylineFit'
import type { WorkerStarter } from '@/lib/state/worker'
import { frameReaderAtom, frameWorkerAtom, type FrameRead } from '../frames'

/**
 * Each request seeks independently. Loading or cancelling a frame never moves
 * the film behind the dialog. Only a blob the user linked in this tab is read.
 */
export function readVideoFrame({ src, time, width }: FrameRead, signal: AbortSignal): Promise<Pixels> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted()
    if (!src.startsWith('blob:')) throw Error('Link a local video to compare its frames.')
    const video = document.createElement('video')
    video.preload = 'auto'
    video.muted = true
    video.playsInline = true
    const close = () => {
      clearTimeout(timeout)
      signal.removeEventListener('abort', cancel)
      video.onloadedmetadata = video.onseeked = video.onloadeddata = video.onerror = null
      video.removeAttribute('src')
      video.load()
    }
    const fail = (message: string) => {
      close()
      reject(Error(message))
    }
    const cancel = () => fail('Frame read cancelled.')
    const timeout = setTimeout(() => fail('The frame took too long to load. Try another time.'), 20000)
    const draw = () => {
      if (video.seeking || video.readyState < 2 || !video.videoWidth) return
      try {
        const canvas = document.createElement('canvas')
        const scale = Math.min(1, width / Math.max(video.videoWidth, video.videoHeight))
        canvas.width = Math.max(1, Math.round(video.videoWidth * scale))
        canvas.height = Math.max(1, Math.round(video.videoHeight * scale))
        const context = canvas.getContext('2d')
        if (!context) throw Error('Frame capture unavailable.')
        context.drawImage(video, 0, 0, canvas.width, canvas.height)
        const frame = context.getImageData(0, 0, canvas.width, canvas.height)
        close()
        resolve(frame)
      } catch {
        fail('Could not read this frame. Try a local H.264 MP4.')
      }
    }
    signal.addEventListener('abort', cancel, { once: true })
    video.onerror = () => fail('Could not open this video. Link it again to retry.')
    video.onloadedmetadata = () => {
      if (!(time >= 0 && time <= video.duration + 0.02))
        return fail('This time is outside the linked video. Use “Fit video length to the route” in video settings.')
      const target = Math.min(time, Math.max(0, video.duration - 0.01))
      if (target === 0) {
        video.onloadeddata = draw
        draw()
      } else {
        video.onseeked = draw
        video.onloadeddata = draw
        video.currentTime = target
      }
    }
    video.src = src
  })
}

const terrainWorker: WorkerStarter = {
  start: () => new Worker(new URL('../../matching/terrain.worker.ts', import.meta.url), { type: 'module' }),
}

export const frameBindings = [
  [frameReaderAtom, { read: readVideoFrame, decode: (buffer: ArrayBuffer) => new TextDecoder().decode(buffer) }],
  [frameWorkerAtom, terrainWorker],
] as const
