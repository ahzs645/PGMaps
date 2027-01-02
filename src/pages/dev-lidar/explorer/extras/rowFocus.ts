import { createContext, useContext, useState } from 'react'

/** Rows of the Layers panel that other controls can open: a menu that shows a layer also opens its settings. */
export type LayerFocus =
  | 'points'
  | 'voxels'
  | 'surface'
  | 'filters'
  | 'rasters'
  | 'tiles'
  | 'source'
  | 'branches'
  | 'scanner'
  | 'occlusion'
  | 'basemap'

/** `request` counts up, so asking for the same row twice opens it again. */
export const RowFocus = createContext<{ row: LayerFocus | null; request: number }>({ row: null, request: 0 })

/** Open state of one row. It opens when a control asks for it or for a row inside it, and folds only by hand. */
export function useRowOpen(row: LayerFocus | readonly LayerFocus[], startOpen = false) {
  const focus = useContext(RowFocus)
  const asked = focus.row && [row].flat().includes(focus.row) ? focus.request : 0
  const [open, setOpen] = useState(startOpen || asked > 0)
  const [seen, setSeen] = useState(asked)
  if (asked && asked !== seen) {
    setSeen(asked)
    setOpen(true)
  }
  return [open, setOpen] as const
}
