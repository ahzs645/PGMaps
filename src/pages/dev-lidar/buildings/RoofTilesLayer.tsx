import { useMemo } from 'react'
import { useAtomSet } from '@effect/atom-react'
import { MapModelTiles } from '@pgmaps/geo-toolkit/map/map-model-tiles'
import { roofTileStatusAtom, type RoofTiles } from '../state/web/roofs'

export function RoofTilesLayer({ product }: { product: RoofTiles }) {
  const status = useAtomSet(roofTileStatusAtom)
  const tiles = useMemo(
    () => ({
      tileset: product.tileset,
      files: new Map(Object.entries(product.content).map(([name, bytes]) => [name, () => bytes])),
    }),
    [product],
  )
  return (
    <MapModelTiles
      id="lidar-roof-tiles"
      tiles={tiles}
      onProgress={(loaded) => status((old) => ({ ...old, loaded }))}
      onError={(error) => status((old) => ({ ...old, error }))}
    />
  )
}
