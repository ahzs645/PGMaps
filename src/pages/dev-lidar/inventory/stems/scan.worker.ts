import { createLazPerf } from 'laz-perf'
import wasmUrl from 'laz-perf/lib/web/laz-perf.wasm?url'
import { readCore } from '../pointCodec'
import { scanCore, scanCsv, type Fits, type ScanScope } from './scan'
import { scanLas } from './las'

export type ScanJob = { scope: ScanScope } | { file: File; ids?: string[]; selected: string }
export type ScanReply = { fits: Fits } | { error: string }
const assets = import.meta.glob('../points/*.grid', { query: '?url', import: 'default', eager: true }) as Record<
  string,
  string
>

async function calculate(job: ScanJob): Promise<Fits> {
  if ('file' in job) {
    const { file, selected, ids } = job
    if (/\.la[sz]$/i.test(file.name)) {
      if (!selected || (ids && !ids.includes(selected))) throw Error('Select the matching tree first.')
      return { [selected]: await scanLas(file, () => createLazPerf({ locateFile: () => wasmUrl })) }
    }
    if (file.size > 24_000_000) throw Error('Use a stem CSV under 24 MB.')
    return scanCsv(await file.text(), ids ? new Set(ids) : undefined, selected)
  }
  const fits: Fits = {}
  for (const chunk of new Set(job.scope.trees.map((t) => t.properties.chunk))) {
    const url = assets['../points/' + chunk + '.grid']
    if (!url) throw Error('Original points unavailable for core ' + chunk)
    const core = await readCore(await fetch(url, { signal: AbortSignal.timeout(45000) }), false)
    if (core.chunk !== chunk) throw Error('Original point core mismatch')
    Object.assign(fits, scanCore(core, job.scope))
  }
  return fits
}
self.onmessage = async ({ data }: MessageEvent<ScanJob>) => {
  try {
    self.postMessage({ fits: await calculate(data) } satisfies ScanReply)
  } catch (e) {
    self.postMessage({ error: e instanceof Error ? e.message : 'Stem check failed.' } satisfies ScanReply)
  }
}
