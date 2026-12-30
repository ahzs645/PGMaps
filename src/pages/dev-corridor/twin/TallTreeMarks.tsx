import { useMemo } from 'react'
import { circleRing } from '@pgmaps/geo-toolkit/calculations/corridor-geometry'
import { cssPictureColour } from '@/lib/theme/picture'
import { MapMarker, MarkerContent } from '@/components/ui/map'
import { MapCircleLayer, MapLineLayer } from '@/components/ui/map-layers'
import { reachColors, reachWords, type TallTree } from './tallTrees'

/** On the ground: a dot at each tree's foot, and how far out its tip would come down where it could reach a wire. */
export function TallTreeMarks({
  trees,
  picked,
  hovered,
  taken,
  standing,
  onPick,
}: {
  trees: readonly TallTree[]
  picked: TallTree | null
  hovered: TallTree | null
  /** When the scan was flown. */
  taken: string
  /** The trees themselves are drawn, and take the click: a dot behind one would answer for another tree. */
  standing: boolean
  onPick: (tree: TallTree) => void
}) {
  const feet = useMemo(
    (): GeoJSON.FeatureCollection => ({
      type: 'FeatureCollection',
      features: trees.map((tree) => ({
        type: 'Feature',
        properties: { id: tree.id, color: reachColors[tree.reach] },
        geometry: { type: 'Point', coordinates: tree.point },
      })),
    }),
    [trees],
  )
  const rings = useMemo(
    (): GeoJSON.FeatureCollection => ({
      type: 'FeatureCollection',
      features: trees
        .filter((tree) => tree.reach === 'touch' || tree === picked)
        .map((tree) => ({
          type: 'Feature',
          properties: { color: tree === picked ? '#8ce4ff' : reachColors[tree.reach], on: tree === picked },
          geometry: { type: 'LineString', coordinates: circleRing(tree.point, tree.height) },
        })),
    }),
    [trees, picked],
  )
  const shown = hovered ?? picked
  return (
    <>
      <MapLineLayer
        data={rings}
        sourceKey="tall-tree-rings"
        color={['get', 'color'] as never}
        width={['case', ['get', 'on'], 2.2, 1.1] as never}
        opacity={['case', ['get', 'on'], 0.95, 0.5] as never}
        interactive={false}
      />
      <MapCircleLayer
        data={feet}
        sourceKey="tall-tree-feet"
        color={['get', 'color'] as never}
        radius={3}
        strokeColor="#111111"
        strokeWidth={0.8}
        onFeatureClick={
          standing
            ? undefined
            : (id) => {
                const tree = trees.find((item) => item.id === String(id))
                if (tree) onPick(tree)
              }
        }
      />
      {shown && (
        <MapMarker
          longitude={shown.point[0]}
          latitude={shown.point[1]}
          anchor="bottom"
          // Clear of the tree itself, and on a phone clear of the sheet under it.
          offset={[0, -72]}
          opacityWhenCovered="1"
        >
          <MarkerContent className="tw-measure tw-treecard">
            <b>{shown.height.toFixed(1)} m tree</b>, {shown.nearest.distance.toFixed(1)} m from its foot to the nearest
            wire
            <span style={{ color: cssPictureColour(reachColors[shown.reach]) }}>{reachWords(shown)}</span>
            <small>
              {shown.side[0].toUpperCase() + shown.side.slice(1)} side
              {shown.outside !== null && `, ${shown.outside ? 'outside' : 'inside'} the cleared strip`}. Scanned {taken}
            </small>
          </MarkerContent>
        </MapMarker>
      )}
    </>
  )
}
