import { useEffect, useState } from 'react'
import { readSourceWindows, sourceLonLatBounds } from '@/lib/rasterSources/read'
import { fieldOf, type Field } from '@/lib/rasterSources/stretch'
import type { RasterSource } from '@/lib/rasterSources/types'
import { rasterDeps } from './rasterDeps'

/** Cells a field is read at: past it a file needs overviews, and the coarsest that fits is not needed. */
const FIELD_MAX_CELLS = 6_000_000

export interface FieldRead {
  /** The last field read, kept until the next is ready. */
  loaded: { source: RasterSource; field: Field } | null
  loading: boolean
  error: string | null
}

/** A source's whole grid, read once: the map moves over it with nothing more to load. */
export function useField(source: RasterSource | null, files?: readonly (Blob & { name: string })[]): FieldRead {
  const [loaded, setLoaded] = useState<FieldRead['loaded']>(null)
  const [failed, setFailed] = useState<{ id: string; message: string } | null>(null)
  useEffect(() => {
    if (!source) return
    const stop = new AbortController()
    const deps = rasterDeps(stop.signal)
    const read = async () => {
      const bounds = await sourceLonLatBounds(source, deps, files)
      const windows = bounds ? await readSourceWindows(source, bounds, { maxCells: FIELD_MAX_CELLS, files }, deps) : []
      if (!windows.length) throw Error(`${source.label} holds no grid to draw.`)
      if (windows.length > 1) throw Error('These files are on different grids. Add them one at a time.')
      return fieldOf(windows[0], source.values)
    }
    read().then(
      (field) => {
        if (stop.signal.aborted) return
        setLoaded({ source, field })
        setFailed(null)
      },
      (error) => {
        if (!stop.signal.aborted)
          setFailed({ id: source.id, message: error instanceof Error ? error.message : 'The grid could not be read.' })
      },
    )
    return () => stop.abort()
  }, [source, files])
  const error = failed && failed.id === source?.id ? failed.message : null
  return { loaded, loading: !!source && !error && loaded?.source !== source, error }
}
