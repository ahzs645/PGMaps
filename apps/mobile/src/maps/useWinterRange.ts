import type { Place } from '@/lib/mapApps/places'
import { rangeSummary, reportCoordinates } from './rangeSummary'
import { useState, useEffect, useMemo } from 'react'
import { File, FileMode, Paths } from 'expo-file-system'
import { randomUUID } from 'expo-crypto'
import { WARS_WINTER_RANGE_PATH } from '@/maps/pgdata/warsData'
import { decodeChunks, reader } from './source'

/** Keep the province-wide polygons out of the JS object graph and the React
 * bridge. Decode short chunks into a temporary file that MapLibre reads by URL. */
export async function winterRangeFile(file: File, signal: AbortSignal, base?: Place[]) {
  const summary = base ? rangeSummary(base) : undefined
  const result = await reader(signal).get(WARS_WINTER_RANGE_PATH)
  const bytes = new Uint8Array(await result.arrayBuffer())
  if (signal.aborted) throw Error('Cancelled')
  file.create()
  const handle = file.open(FileMode.WriteOnly)
  try {
    await decodeChunks(bytes, signal, (chunk) => {
      handle.writeBytesSync(chunk)
      summary?.push(chunk)
    })
    return summary?.finish()
  } finally {
    handle.close()
  }
}

export function useWinterRange(active: boolean, visible: boolean, base: Place[], filtered: Place[]) {
  const [show, toggle] = useState(false)
  const [result, setFile] = useState<{
    file: File
    query: Awaited<ReturnType<typeof winterRangeFile>>
    base: Place[]
  }>()
  const file = result?.file
  const [failed, fail] = useState(false)
  if ((!active && (show || file || failed)) || (result && result.base !== base)) {
    toggle(false)
    setFile(undefined)
    fail(false)
  }
  useEffect(() => {
    if (!active || !visible || !show || file || failed) return
    const controller = new AbortController()
    const next = new File(Paths.cache, 'wars-' + randomUUID() + '.geojson')
    void winterRangeFile(next, controller.signal, base).then(
      (query) => {
        if (controller.signal.aborted) {
          if (next.exists) next.delete()
        } else setFile({ file: next, query, base })
      },
      () => {
        if (next.exists) next.delete()
        if (!controller.signal.aborted) fail(true)
      },
    )
    return () => controller.abort()
  }, [active, visible, show, file, failed, base])
  useEffect(
    () => () => {
      if (file?.exists) file.delete()
    },
    [file],
  )
  const overlay = useMemo(() => (file ? { uri: file.uri, show } : undefined), [file, show])
  const overlap = useMemo(
    () => (show ? result?.query?.(reportCoordinates(filtered)) : undefined),
    [show, result, filtered],
  )
  return { overlay, overlap, show, toggle, failed, retry: () => fail(false) }
}
