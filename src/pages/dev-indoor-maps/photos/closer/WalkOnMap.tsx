/** A walk on the map: a whole line between places that are sure, a dashed one to those that are not, and those marked. */
import { useMemo } from 'react'
import { MapCircleLayer, MapLineLayer } from '@/components/ui/map-layers'
import { pointColours } from './pointColours'
import { isLoose, type Step, type WalkPath } from './walkPath'

const { agrees: FITS, off: LOOSE } = pointColours
const WIDTH = 2.5

type Line = GeoJSON.Feature<GeoJSON.LineString>
const lineOf = (places: readonly Step['at'][]): Line => ({
  type: 'Feature',
  properties: {},
  geometry: { type: 'LineString', coordinates: places.map(({ lng, lat }) => [lng, lat]) },
})
const together = <G extends GeoJSON.Geometry>(features: GeoJSON.Feature<G>[]): GeoJSON.FeatureCollection<G> => ({
  type: 'FeatureCollection',
  features,
})

/** The way in runs that are sure and legs that are not. Places that do not fit are left out of it. */
export function legsOf(steps: readonly Step[]) {
  const through = steps.filter(({ misfit }) => !misfit)
  const sure: Step['at'][][] = []
  const unsure: Step['at'][][] = []
  through.forEach((step, i) => {
    const before = through[i - 1]
    if (!before) return
    if (isLoose(before) || isLoose(step)) return unsure.push([before.at, step.at])
    const run = sure[sure.length - 1]
    if (run && run[run.length - 1] === before.at) run.push(step.at)
    else sure.push([before.at, step.at])
  })
  return { sure, unsure }
}

export function WalkOnMap({ path: { steps } }: { path: WalkPath }) {
  const { sure, unsure, marks } = useMemo(() => {
    const legs = legsOf(steps)
    return {
      sure: together(legs.sure.map(lineOf)),
      unsure: together(legs.unsure.map(lineOf)),
      marks: together(
        steps.filter(isLoose).map(
          ({ at, misfit, photo }): GeoJSON.Feature<GeoJSON.Point> => ({
            type: 'Feature',
            properties: { id: photo.id, fill: misfit ? 0.9 : 0.15 },
            geometry: { type: 'Point', coordinates: [at.lng, at.lat] },
          }),
        ),
      ),
    }
  }, [steps])
  return (
    <>
      <MapLineLayer data={sure} layerOrder={59} interactive={false} color="#ffffff" width={WIDTH + 2} opacity={0.7} />
      <MapLineLayer data={sure} layerOrder={59} interactive={false} color={FITS} width={WIDTH} opacity={1} />
      <MapLineLayer
        data={unsure}
        layerOrder={59}
        interactive={false}
        color={LOOSE}
        width={WIDTH}
        opacity={1}
        dashArray={[2, 1.5]}
      />
      <MapCircleLayer
        data={marks}
        layerOrder={62}
        color={LOOSE}
        opacity={['get', 'fill']}
        radius={7}
        strokeColor={LOOSE}
        strokeWidth={2}
      />
    </>
  )
}
