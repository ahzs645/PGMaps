import { useMemo } from 'react'
import { MapMarker, MarkerContent } from '@/components/ui/map'
import { MapFillLayer } from '@/components/ui/map-layers'
import { nearestOnLine, pointOnBearing } from '@pgmaps/geo-toolkit/calculations/corridor-geometry'
import { drawnRoute, linesOf } from './exposure'
import type { Point } from './model'
import { buildingWords, countBetween, groundWithin, roughMetres } from './people'
import { routeLength } from './lines'
import { useTwin } from './store'
import { usePeople } from './usePeople'

/** The part of a gas line whose surroundings are being asked about: a place, a stretch, or where it broke. */
function useReach() {
  const { site, condition, pipe, stretch, page } = useTwin()
  const asked = useMemo(() => {
    if (page !== 'control') return null
    if (stretch) return stretch.line.kind === 'pipe' ? stretch : null
    if (pipe) return { line: pipe.line, from: pipe.along, to: pipe.along }
    if (condition?.kind !== 'rupture') return null
    const line = linesOf(site, condition.asset)[0]
    const { along } = nearestOnLine(condition.point, drawnRoute(line))
    return { line, from: along, to: along }
  }, [site, condition, pipe, stretch, page])
  const people = usePeople(asked !== null)
  const data = (asked && people && people.lines[asked.line.id]) || null
  return { asked: data && asked, data, broke: !pipe && !stretch }
}

/** The ground a break in a gas pipe would put at risk, shaded, and how many mapped buildings stand on it. */
export function PeopleRings() {
  const { condition } = useTwin()
  const { asked, data, broke } = useReach()
  const shaded = useMemo((): GeoJSON.FeatureCollection | null => {
    if (!asked || !data) return null
    const coordinates = groundWithin(drawnRoute(asked.line), asked.from, asked.to, data.radiusM)
    return {
      type: 'FeatureCollection',
      features: [{ type: 'Feature', properties: {}, geometry: { type: 'MultiPolygon', coordinates } }],
    }
  }, [asked, data])
  if (!asked || !data || !shaded) return null
  const { buildings } = countBetween(data, routeLength(asked.line), asked.from, asked.to)
  const top = shaded.features[0].geometry as GeoJSON.MultiPolygon
  // On the side away from the condition's own card, or the place's, which both stand above or at the pipe.
  const edge = top.coordinates.flat(2).reduce((a, b) => (b[1] < a[1] === broke ? b : a))
  const far = broke && condition ? (pointOnBearing(condition.point, 0, 2000) as Point) : null
  return (
    <>
      <MapFillLayer
        data={shaded}
        sourceKey="people-reach"
        fillColor="#8ce4ff"
        fillOpacity={0.14}
        lineColor="#8ce4ff"
        lineWidth={1.6}
        lineOpacity={0.9}
        interactive={false}
      />
      <MapMarker longitude={edge[0]} latitude={edge[1]} anchor={broke ? 'top' : 'bottom'} opacityWhenCovered="1">
        <MarkerContent className="tw-measure">
          About <b>{roughMetres(data.radiusM)} m</b> {asked.to > asked.from ? 'either side' : 'around'}
          <br />
          {buildingWords(buildings)}
        </MarkerContent>
      </MapMarker>
      {far && (
        <MapMarker longitude={far[0]} latitude={far[1]} anchor="bottom" offset={[0, -10]} opacityWhenCovered="1">
          <MarkerContent className="tw-measure">
            <b>2 km</b>, about 125 people
            <br />
            moved out that day
          </MarkerContent>
        </MapMarker>
      )}
    </>
  )
}
