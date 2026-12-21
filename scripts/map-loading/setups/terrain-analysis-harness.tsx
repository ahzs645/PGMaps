// Mounts `MapTerrainAnalysis` on a page's map for `terrain-analysis.mjs`: no page renders the layer
// yet, so the setup imports this module through the page's own Vite server (the same React, toolkit
// and MapLibre modules) and renders the layer into the map's context from a root of its own.
import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { Map as MaplibreMap } from 'maplibre-gl'
import { MapContext } from '@/components/ui/map'
import { MapTerrainAnalysis, type TerrainAnalysisLayerProps } from '@/components/ui/map-terrain-analysis'

type Props = Omit<TerrainAnalysisLayerProps, 'dem'>
let update: ((props: Props) => void) | null = null

function Harness({ map, initial }: { map: MaplibreMap; initial: Props }) {
  const [props, setProps] = useState(initial)
  useEffect(() => {
    update = setProps
  }, [])
  return (
    <MapContext.Provider value={{ map, isLoaded: true }}>
      <MapTerrainAnalysis {...props} />
    </MapContext.Provider>
  )
}

/** Renders the layer on `map` with `props`; later calls change its props in place. */
export function mountTerrainAnalysis(map: MaplibreMap, props: Props) {
  if (update) {
    update(props)
    return
  }
  const host = document.createElement('div')
  map.getContainer().appendChild(host)
  createRoot(host).render(<Harness map={map} initial={props} />)
}
