import { useEffect, useLayoutEffect, useRef } from 'react'

import { useMap } from '@/components/ui/map'
import { carryWithMap, type Carrier } from '@/lib/mapHtml/carried'

/**
 * Hands the data behind this map's drawings to a saved copy (`docs/map-html.md`, **Grids and point clouds**): render it
 * inside the map, with what the page shows now. `give` runs only when someone opens the save dialog. A map whose
 * instance the page holds itself calls `carryWithMap` instead.
 */
export function CarriedWithMap({ give }: { give: Carrier }) {
  const { map } = useMap()
  const latest = useRef(give)
  useLayoutEffect(() => {
    latest.current = give
  })
  useEffect(() => (map ? carryWithMap(map, () => latest.current()) : undefined), [map])
  return null
}
