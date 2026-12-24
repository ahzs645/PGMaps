import { useEffect, useMemo, useState } from 'react'
import { useFetchData } from '@/hooks/useFetchData'
import { dataUrl } from '@/lib/dataUrl'
import { fetchBytes } from '@/lib/fetchJson'
import {
  unpackTable,
  type Asset,
  type DataCentre,
  type Day,
  type DistributionLine,
  type Line,
  type Municipality,
  type Outline,
  type Plant,
  type Substation,
} from './data'
import { readConditions, type ConditionsFile, type Fire } from './conditions'
import { readFlow } from './model'

const FOLDER = 'brazil-infrastructure'
function useTable<T>(file: string, enabled = true) {
  const { data, error, retry } = useFetchData<unknown>(dataUrl(FOLDER, file), { enabled })
  // Unpacked once a file, not once a render.
  const records = useMemo(() => (data ? unpackTable<T>(data) : null), [data])
  return { records, error, retry }
}

/** Everything the page draws. The heavy layers and the search's names load when something first asks for them. */
export function useSnapshot(wanted: {
  substations: boolean
  distribution: boolean
  dataCentres: boolean
  towns: boolean
  fires: boolean
}) {
  const day = useFetchData<Day>(dataUrl(FOLDER, 'day.json'))
  const lines = useTable<Line>('lines.json')
  const plants = useTable<Plant>('plants.json')
  const assets = useTable<Asset>('assets.json')
  const fields = useTable<Outline & { owner: string; basin: string; km2: number }>('fields.json')
  const states = useTable<Outline>('states.json')
  const substations = useTable<Substation>('substations.json', wanted.substations)
  const distribution = useTable<DistributionLine>('distribution.json', wanted.distribution)
  const dataCentres = useTable<DataCentre>('data-centres.json', wanted.dataCentres)
  const towns = useTable<Municipality>('municipalities.json', wanted.towns)
  const conditions = useFetchData<ConditionsFile>(dataUrl(FOLDER, 'conditions.json'))
  const read = useMemo(() => (conditions.data ? readConditions(conditions.data) : null), [conditions.data])
  const fires = useTable<Fire>('fires.json', wanted.fires)
  const flow = useFlow()
  const parts = [
    conditions,
    fires,
    day,
    lines,
    plants,
    assets,
    fields,
    states,
    substations,
    distribution,
    dataCentres,
    towns,
    flow,
  ]
  return {
    day: day.data,
    flow: flow.flow,
    conditions: read,
    fires: fires.records,
    lines: lines.records,
    plants: plants.records,
    assets: assets.records,
    fields: fields.records,
    states: states.records,
    substations: substations.records,
    distribution: distribution.records,
    dataCentres: dataCentres.records,
    towns: towns.records,
    failed: parts.some((part) => part.error),
    retry: () => parts.forEach((part) => part.error && part.retry()),
  }
}

function useFlow() {
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<{ flow: Int16Array | null; error: string | null }>({ flow: null, error: null })
  useEffect(() => {
    const abort = new AbortController()
    fetchBytes(dataUrl(FOLDER, 'flow.bin'), abort.signal)
      .then(({ bytes }) => setResult({ flow: readFlow(bytes), error: null }))
      .catch((error: unknown) => {
        if (!abort.signal.aborted) setResult({ flow: null, error: String(error) })
      })
    return () => abort.abort()
  }, [attempt])
  return { ...result, retry: () => setAttempt((n) => n + 1) }
}
