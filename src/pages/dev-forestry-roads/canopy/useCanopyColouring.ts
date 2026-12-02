/**
 * The canopy layer's colours, remembered in this browser (a display preference, like the legend's
 * place): never in the project file, so a project opens in the sheet's colours for everyone else.
 */
import { useCallback, useMemo, useState } from 'react'
import { colorRamp } from '@pgmaps/geo-toolkit/scales/colorRamps'
import {
  canopyClassColors,
  canopyClassesWith,
  CANOPY_SHEET_RAMP,
  DEFAULT_CANOPY_COLOURING,
  parseCanopyColouring,
  type CanopyColouring,
} from '@/lib/forestry/canopy/canopyColouring'

const STORAGE_KEY = 'pgmaps-road-canopy-colours'

function readStored(): CanopyColouring {
  try {
    const text = localStorage.getItem(STORAGE_KEY)
    return text ? parseCanopyColouring(JSON.parse(text)) : DEFAULT_CANOPY_COLOURING
  } catch {
    return DEFAULT_CANOPY_COLOURING
  }
}

/** A ramp's anchor colours by id, from the toolkit's ramps. */
export const canopyRampAnchors = (id: string) => colorRamp(id)?.colors

export function useCanopyColouring() {
  const [colouring, setStored] = useState<CanopyColouring>(readStored)
  const setColouring = useCallback((next: CanopyColouring) => {
    setStored(next)
    try {
      if (next.ramp === CANOPY_SHEET_RAMP && !next.reverse) localStorage.removeItem(STORAGE_KEY)
      else localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
    } catch {
      // A browser that keeps nothing keeps the choice for this visit.
    }
  }, [])
  const colors = useMemo(() => canopyClassColors(colouring, canopyRampAnchors), [colouring])
  const classes = useMemo(() => canopyClassesWith(colors), [colors])
  return { colouring, setColouring, colors, classes }
}

export type CanopyColours = ReturnType<typeof useCanopyColouring>
