/**
 * Which canopy height source the plan draws, remembered in this browser like its colours, and the
 * canopy height models the person loaded for this session (`ownChm.ts`), never kept in the project.
 */
import { useCallback, useState } from 'react'
import type { DrawnCanopySourceId } from '@/lib/forestry/canopy/canopySources'
import { OWN_CHM_MAX_FILES, ownChmCorners, readOwnChm, type OwnCanopyRaster } from './ownChm'

const STORAGE_KEY = 'pgmaps-road-canopy-source'
const STORED: readonly DrawnCanopySourceId[] = ['meta-chm-v2', 'eth-2020']

function readStored(): DrawnCanopySourceId {
  try {
    const value = localStorage.getItem(STORAGE_KEY)
    return STORED.includes(value as DrawnCanopySourceId) ? (value as DrawnCanopySourceId) : 'meta-chm-v2'
  } catch {
    return 'meta-chm-v2'
  }
}

export function useCanopySource() {
  const [source, setStored] = useState<DrawnCanopySourceId>(readStored)
  const setSource = useCallback((next: DrawnCanopySourceId) => {
    setStored(next)
    try {
      // Your own files are not kept, so a reload opens on a source that can be drawn.
      if (next === 'meta-chm-v2' || next === 'own-chm') localStorage.removeItem(STORAGE_KEY)
      else localStorage.setItem(STORAGE_KEY, next)
    } catch {
      // A browser that keeps nothing keeps the choice for this visit.
    }
  }, [])
  return { source, setSource }
}

export function useOwnCanopy() {
  const [rasters, setRasters] = useState<OwnCanopyRaster[]>([])
  const [loading, setLoading] = useState(false)
  const [errors, setErrors] = useState<string[]>([])
  const load = useCallback(
    async (files: File[]) => {
      setLoading(true)
      setErrors([])
      const room = OWN_CHM_MAX_FILES - rasters.length
      const failed: string[] = []
      if (files.length > room) failed.push(`Only ${OWN_CHM_MAX_FILES} files at once; ${files.length - room} left out.`)
      const read: OwnCanopyRaster[] = []
      for (const file of files.slice(0, Math.max(0, room))) {
        if (!/\.tiff?$/i.test(file.name)) {
          failed.push(`${file.name}: choose a GeoTIFF (.tif).`)
          continue
        }
        try {
          read.push(await readOwnChm(file))
        } catch (error) {
          failed.push(error instanceof Error ? error.message : `${file.name} could not be read.`)
        }
      }
      setRasters((previous) => [...previous, ...read])
      setErrors(failed)
      setLoading(false)
      return read
    },
    [rasters.length],
  )
  const remove = useCallback((id: string) => setRasters((previous) => previous.filter((r) => r.id !== id)), [])
  const clear = useCallback(() => {
    setRasters([])
    setErrors([])
  }, [])
  return { rasters, loading, errors, load, remove, clear }
}

export type OwnCanopy = ReturnType<typeof useOwnCanopy>

/** The lon/lat box of rasters, for fitting the plan to them. */
export function ownChmBounds(rasters: readonly OwnCanopyRaster[]): [number, number, number, number] | null {
  const corners = rasters.flatMap(ownChmCorners)
  if (!corners.length) return null
  return [
    Math.min(...corners.map((c) => c[0])),
    Math.min(...corners.map((c) => c[1])),
    Math.max(...corners.map((c) => c[0])),
    Math.max(...corners.map((c) => c[1])),
  ]
}
