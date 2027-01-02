import { useEffect, useMemo, useRef } from 'react'
import { useMap } from '@/components/ui/map'
import { registerMapLayerOrder } from '@/components/ui/map-layer-order'
import { buildImpostorAtlas, type ImpostorAtlas } from '@/lib/trees/impostor'
import { createTreeLayer, type TreeLayer } from '@/lib/trees/treeLayer'
import { treeDrawing } from '@/lib/trees/treeModel'
import { CITY_TREE_DRAWINGS, cityTreeStems } from './trees'
import { CITY_TREES_LAYER } from './style'
import type { ContextData, SiteBuilding } from './types'

let drawn: ImpostorAtlas | undefined
const atlas = () =>
  (drawn ??= buildImpostorAtlas(256, 'tree', [
    ...new Set(CITY_TREE_DRAWINGS.flatMap((species) => [species, treeDrawing(species, 'young')])),
  ]))

/** The City's trees standing in the 3D map, drawn by the shared tree layer. The 2D map keeps its dots. */
export default function CityTrees({
  trees,
  buildings,
}: {
  trees: ContextData['trees']
  buildings: readonly SiteBuilding[]
}) {
  const { map, isLoaded } = useMap()
  const stems = useMemo(() => cityTreeStems(trees, buildings), [trees, buildings])
  const layer = useRef<TreeLayer | null>(null)
  const latest = useRef(stems)
  useEffect(() => {
    latest.current = stems
    if (!map || !layer.current) return
    layer.current.setTrees(stems)
    map.triggerRepaint()
  }, [map, stems])
  useEffect(() => {
    if (!map || !isLoaded) return
    const made = createTreeLayer(CITY_TREES_LAYER, {
      style: 'billboard',
      atlas: atlas(),
      nearMeshes: true,
    })
    made.setTrees(latest.current)
    map.addLayer(made)
    layer.current = made
    // Over the buildings, under the street names.
    const release = registerMapLayerOrder(map, [CITY_TREES_LAYER], 33)
    // How many the layer holds, for the browser tests: a canvas has nothing else to read.
    const canvas = map.getCanvas()
    const report = () => {
      canvas.dataset.cityTrees = String(made.treeCount)
    }
    map.on('idle', report)
    return () => {
      map.off('idle', report)
      delete canvas.dataset.cityTrees
      release()
      layer.current = null
      if (map.getLayer(CITY_TREES_LAYER)) map.removeLayer(CITY_TREES_LAYER)
    }
  }, [map, isLoaded])
  return null
}
