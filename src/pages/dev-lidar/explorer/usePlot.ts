import { useEffect, useState } from 'react'
import PlotWorker from './load.worker?worker&inline'
import { isRevelstoke } from './overview/related/surveys'
import { NAZKO } from './cloud'
import type { PlotRequest, PlotResponse } from './load.worker'
import type { LocalSurvey } from './surveyFile'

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

// Only an app-provided asset or an explicitly attached local file can reach the worker.
export function usePlot(id: string, survey?: LocalSurvey, tile?: number) {
  const [result, setResult] = useState<{ asset: string; tile?: number; data: PlotResponse } | null>(null)
  const [attempt, setAttempt] = useState(0)
  const core = assets.get(id)
  const fields = core && fieldUrls['../inventory/points/' + id + '.returns']
  const asset = id === NAZKO ? survey?.overview : isRevelstoke(id) ? survey?.pair?.[id] : core?.url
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
    retry: () => {
      setResult(null)
      setAttempt((n) => n + 1)
    },
  }
}
