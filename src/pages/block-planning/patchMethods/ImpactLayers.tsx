import { useEffect, useRef } from 'react'
import type { FeatureCollection, Geometry } from 'geojson'
import { MapMarker, MarkerContent, useMap } from '@/components/ui/map'
import { MapFillLayer, MapLineLayer, MapCircleLayer } from '@/components/ui/map-layers'
import { fitMapToPoints } from '@pgmaps/geo-toolkit/map/map-fit'
import type { MethodMap } from './usePatchMethods'

function collection(...geometries: Geometry[]): FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: geometries.map((geometry, id) => ({ type: 'Feature', geometry, properties: { id } })),
  }
}

export function ImpactLayers({
  graphic: g,
  without,
}: {
  graphic: NonNullable<MethodMap['graphic']>
  without: boolean
}) {
  const { map, isLoaded } = useMap()
  const last = useRef(g.focus)
  useEffect(() => {
    if (!isLoaded || !map || !g.shape || last.current === g.focus) return
    last.current = g.focus
    const geom = g.shape.geometry
    const coords = geom.type === 'Polygon' ? [geom.coordinates] : geom.coordinates
    fitMapToPoints(
      map,
      coords.flatMap((p) => p[0].map(([x, y]): [number, number] => [x, y])),
      { padding: 70, maxZoom: 15, duration: 0, minSpan: 0.012 },
    )
  }, [g.focus, g.shape, isLoaded, map])
  const { link, detail, illustration, ground } = g
  if (illustration === 'ground' && ground) {
    const drawing = without ? ground.before : ground.after
    return (
      <>
        {ground.study && (
          <MapLineLayer
            interactive={false}
            sourceKey="impact-habitat"
            data={collection(ground.study)}
            color="#7544a1"
            width={2}
            dashArray={[4, 2]}
          />
        )}
        {drawing.fringe && drawing.edgeHa > 0 && (
          <MapFillLayer
            interactive={false}
            data={collection(drawing.fringe)}
            sourceKey="impact-fringe"
            fillColor="#df8926"
            lineColor="#ad6217"
            fillOpacity={0.36}
            lineWidth={0.6}
          />
        )}
        <MapFillLayer
          interactive={false}
          data={drawing.ha ? collection(drawing.geometry) : collection()}
          sourceKey="impact-interior"
          fillColor="#15835e"
          lineColor="#176148"
          fillOpacity={0.38}
          lineWidth={1.5}
        />
        <MapLineLayer
          interactive={false}
          data={collection(ground.window)}
          sourceKey="impact-window"
          color="#164c39"
          width={2}
          dashArray={[3, 2]}
        />
      </>
    )
  }
  if (without || g.side === 'changes') return null
  const edges = link?.edges ?? (detail?.nearest ? [detail.nearest] : [])
  return (
    <>
      {illustration === 'buffers' && link && (
        <MapFillLayer
          interactive={false}
          sourceKey="impact-buffer"
          data={collection(link.buffered)}
          fillColor="#2486C1"
          lineColor="#15558e"
          fillOpacity={0.25}
          lineWidth={2}
        />
      )}
      {/* The result is one patch with the outline its class gives it. Its openings are drawn only while
          they are what is being explained, never as shapes inside a patch. */}
      {illustration !== 'final' && (
        <MapFillLayer
          interactive={false}
          sourceKey="impact-original"
          data={collection(...(detail?.originals ?? []))}
          fillColor="#31827d"
          lineColor="#1d6667"
          fillOpacity={0.16}
          lineWidth={1.2}
        />
      )}
      {g.canopy && (
        <>
          <MapLineLayer
            interactive={false}
            sourceKey="canopy-core"
            data={collection(g.canopy.core)}
            color="#7041a7"
            width={2}
            dashArray={[2, 2]}
          />
          {g.canopy.groups && (
            <MapFillLayer
              interactive={false}
              sourceKey="canopy-buffers"
              data={collection(g.canopy.groups)}
              fillColor="#14bb89"
              fillOpacity={0.5}
              lineColor="#07533c"
              lineWidth={1}
            />
          )}
          <MapCircleLayer
            sourceKey="canopy-centres"
            data={{
              type: 'FeatureCollection',
              features: g.canopy.points.map((coordinates) => ({
                type: 'Feature',
                geometry: { type: 'Point', coordinates },
                properties: {},
              })),
            }}
            color="#19394c"
            radius={2}
            strokeColor="#fff"
            strokeWidth={0.5}
          />
        </>
      )}
      {edges.length > 0 && (
        <>
          {illustration !== 'final' &&
            edges.length <= 5 &&
            edges.map(({ line, gap }, i) => {
              const [a, b] = line.coordinates
              return (
                <MapMarker
                  key={i}
                  longitude={(a[0] + b[0]) / 2}
                  latitude={(a[1] + b[1]) / 2}
                  className="pointer-events-none"
                >
                  <MarkerContent>
                    <span className="block -translate-y-5 whitespace-nowrap rounded bg-background/95 px-1.5 py-0.5 text-2xs font-semibold tabular-nums shadow">
                      {gap.toFixed(1)} m
                    </span>
                  </MarkerContent>
                </MapMarker>
              )
            })}
          <MapLineLayer
            interactive={false}
            sourceKey="impact-gaps"
            data={collection(...edges.map((e) => e.line))}
            color="#9c370c"
            width={3}
          />
          <MapCircleLayer
            sourceKey="impact-endpoints"
            data={collection(
              ...edges.flatMap((e) =>
                e.line.coordinates.map((coordinates) => ({ type: 'Point' as const, coordinates })),
              ),
            )}
            color="#9c370c"
            radius={3.5}
            strokeColor="#fff"
            strokeWidth={1.5}
          />
        </>
      )}
    </>
  )
}
