import type { Ground } from '@/lib/goldflow/ground'
import type { TracedCreek, TraceOptions } from '@/lib/goldflow/terrain'
import type { TerrainPicture, TerrainReply, TerrainRequest } from '@/lib/goldflow/terrain.worker'

/** A study's bare ground, read when a pane needs it. */
export interface GroundSource {
  /** Where it comes from, in a few words. */
  label: string
  /** What fetching it costs, where that is worth asking about first. */
  ask: string | null
  load: () => Promise<Ground>
}

const newWorker = () => new Worker(new URL('../../lib/goldflow/terrain.worker.ts', import.meta.url), { type: 'module' })

function answer<K extends TerrainReply['kind']>(worker: Worker, kind: K, request: TerrainRequest) {
  return new Promise<Extract<TerrainReply, { kind: K }>>((resolve, reject) => {
    const id = request.kind === 'trace' ? request.id : null
    const settle = ({ data }: MessageEvent<TerrainReply>) => {
      if (data.kind === 'error' && data.id === id) reject(Error(data.reason))
      else if (data.kind === kind && (!('id' in data) || data.id === id))
        resolve(data as Extract<TerrainReply, { kind: K }>)
      else return
      worker.removeEventListener('message', settle)
    }
    worker.addEventListener('message', settle)
    worker.addEventListener('error', () => reject(Error('The terrain could not be read.')), { once: true })
    worker.postMessage(request)
  })
}

/** The ground alone. Null is the made-up creek's. */
export async function loadGround(file: Blob | null): Promise<Ground> {
  const worker = newWorker()
  try {
    return (await answer(worker, 'open', { kind: 'open', file, drain: false })).ground
  } finally {
    worker.terminate()
  }
}

/** Ground whose water has been followed, ready to draw creeks from. Close it when done. */
export interface TerrainSession {
  label: string
  ground: Ground
  picture: TerrainPicture
  trace: (options: TraceOptions) => Promise<TracedCreek>
  close: () => void
}

export async function openTerrain(file: Blob | null, label: string): Promise<TerrainSession> {
  const worker = newWorker()
  try {
    const { ground, picture } = await answer(worker, 'open', { kind: 'open', file, drain: true })
    let turn = 0
    return {
      label,
      ground,
      picture: picture!,
      trace: async (options) => (await answer(worker, 'trace', { kind: 'trace', id: ++turn, options })).creek,
      close: () => worker.terminate(),
    }
  } catch (error) {
    worker.terminate()
    throw error
  }
}
