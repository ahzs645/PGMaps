import { useEffect, useState } from 'react'
import wasmUrl from 'laz-perf/lib/web/laz-perf.wasm?url'
import PlotWorker from './load.worker?worker&inline'
import SquareWorker from './squares/square.worker?worker&inline'
import type { SquareReply, SquareRequest } from './squares/square.worker'
import { isRevelstoke } from './overview/related/surveys'
import { NAZKO, type Cloud } from './cloud'
import type { PlotRequest, PlotResponse } from './load.worker'
import type { LocalSurvey } from './surveyFile'
import { inGrid } from './squares/squares'

const urls = import.meta.glob<string>('../inventory/points/*.{grid,json}', {
  query: '?url',
  import: 'default',
  eager: true,
})
const fieldUrls = import.meta.glob<string>('../inventory/points/*.returns', {
  query: '?url',
  import: 'default',
  eager: true,
})
// Use the source filename for the encoding. Portable builds replace the URL with inline data.
const assets = new Map<string, { url: string; legacy: boolean }>()
for (const [path, url] of Object.entries(urls)) {
  const match = /\/(\d+-\d+)\.(grid|json)$/.exec(path)
  if (!match) continue
  const [, id, extension] = match
  if (extension === 'grid' || !assets.has(id)) assets.set(id, { url, legacy: extension === 'json' })
}
export const PLOTS = [...assets.keys()].sort((a, b) => parseInt(a) - parseInt(b))
export const DEFAULT_PLOT = '1-19'
/** A square of the survey tile that has no file here and no tree models. */
export const isSquare = (id: string) => inGrid(id) && !assets.has(id)

// The same published cloud as the LiDAR map (`pages/DevLidar.tsx`).
const TILE_CLOUD: string =
  import.meta.env.VITE_LIDAR_CLOUD_BASE ?? 'https://projects.ahmadjalil.com/pgmaps-lidar-data/bc-093g086/'

// Only an app-provided asset or an explicitly attached local file can reach the worker.
export function usePlot(
  id: string,
  survey?: LocalSurvey,
  tile?: number,
): { cloud: Cloud | null; error: string | null; progress?: number; retry: () => void } {
  const [result, setResult] = useState<{ asset: string; tile?: number; data: PlotResponse } | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [progress, setProgress] = useState<{ asset: string; share: number } | null>(null)
  const core = assets.get(id)
  const fields = core && fieldUrls['../inventory/points/' + id + '.returns']
  const asset =
    id === NAZKO
      ? survey?.overview
      : isRevelstoke(id)
        ? survey?.pair?.[id]
        : isSquare(id)
          ? TILE_CLOUD + '#' + id
          : core?.url
  const blob = tile && id === NAZKO ? survey?.tiles?.[tile - 1] : undefined
  useEffect(() => {
    if (!asset) return
    let worker: Worker | undefined
    let disposed = false
    const finish = (data: PlotResponse) => {
      if (!disposed) setResult({ asset, tile, data })
      worker?.terminate()
    }
    try {
      if (isSquare(id)) {
        worker = new SquareWorker()
        worker.onerror = () => finish({ error: 'This square could not be read. Try again.' })
        worker.onmessage = ({ data }: MessageEvent<SquareReply>) => {
          if (!('read' in data)) finish(data)
          else if (!disposed) setProgress({ asset, share: data.read / data.of })
        }
        worker.postMessage({
          id,
          base: new URL(TILE_CLOUD, document.baseURI).href,
          wasmUrl: new URL(wasmUrl, document.baseURI).href,
        } satisfies SquareRequest)
        return () => {
          disposed = true
          worker?.terminate()
        }
      }
      worker = new PlotWorker()
      worker.onerror = () => finish({ error: 'The plot worker failed. Try refreshing the page.' })
      worker.onmessage = ({ data }: MessageEvent<PlotResponse>) => finish(data)
      // The worker uses a blob origin. Resolve relative development and subpath asset URLs against the app.
      worker.postMessage({
        id,
        asset: new URL(asset, document.baseURI).href,
        fields: fields && new URL(fields, document.baseURI).href,
        legacy: core?.legacy,
        detail: tile && blob ? { tile, blob } : undefined,
      } satisfies PlotRequest)
    } catch {
      queueMicrotask(() => finish({ error: 'This browser could not start the plot worker.' }))
    }
    return () => {
      disposed = true
      worker?.terminate()
    }
  }, [id, asset, core, fields, tile, blob, attempt])
  const data = result?.asset === asset && result?.tile === tile ? result?.data : null
  return {
    cloud: data && 'cloud' in data ? data.cloud : null,
    error: data && 'error' in data ? data.error : null,
    /** Share of the files that are in, for a square that is read from the published cloud. */
    ...(!data && progress?.asset === asset && { progress: progress?.share }),
    retry: () => {
      setResult(null)
      setProgress(null)
      setAttempt((n) => n + 1)
    },
  }
}
