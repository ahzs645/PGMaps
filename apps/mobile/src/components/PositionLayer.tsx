import { useEffect, useMemo, useState } from 'react'
import { GeoJSONSource, Images, Layer } from '@maplibre/maplibre-react-native'
import { accuracyRing, type Fix } from '../location/useLocation'
import { coneHalfAngle } from '../location/compass'
import { HEADING_CONE_ICON_SIZE, headingConeImage } from '../location/headingCone'
import { useTheme } from './theme'

/** The openings the beam is drawn at (`coneHalfAngle`), all registered together. */
const OPENINGS = [3, 2, 1, 0].map(coneHalfAngle)

/**
 * MapLibre Native lays out an icon it does not have yet at placeholder size (`ClusterImages.tsx`). The beam's images
 * are registered first, and its feature is added this long after, once they are in the style.
 */
const IMAGE_SETTLE_MS = 180

/**
 * The phone's position: its accuracy ring, a dot and, with a compass heading (true north), a beam the way the
 * phone faces, opening wider as the compass is less sure. The beam turns with the map (`icon-rotation-alignment`).
 */
export function PositionLayer(props: {
  fix: Fix | null
  heading?: number | null
  headingAccuracy?: number | null
  /** Changes when the style reloads, so the beam's image is added to the new style. */
  styleRevision?: number
}) {
  const theme = useTheme()
  const { fix, heading } = props
  // The images are made and registered from the first heading on, for every opening, before any beam uses them.
  const [wanted, setWanted] = useState(false)
  if (!wanted && heading != null && fix) setWanted(true)
  const images = useMemo(
    () =>
      wanted
        ? Object.fromEntries(OPENINGS.map((half) => [`position-heading-${half}`, headingConeImage(theme.tint, half)]))
        : {},
    [wanted, theme.tint],
  )
  // Registered for this colour and this style (a style reload drops them): only then is the beam drawn.
  const imageKey = `${theme.tint}/${props.styleRevision ?? 0}`
  const [registered, setRegistered] = useState<string>()
  useEffect(() => {
    if (!wanted) return
    const timer = setTimeout(() => setRegistered(imageKey), IMAGE_SETTLE_MS)
    return () => clearTimeout(timer)
  }, [wanted, imageKey])
  const cone =
    heading == null || !fix || registered !== imageKey
      ? null
      : `position-heading-${coneHalfAngle(props.headingAccuracy ?? null)}`
  const position = useMemo<GeoJSON.FeatureCollection>(() => {
    if (!fix) return { type: 'FeatureCollection', features: [] }
    return {
      type: 'FeatureCollection',
      features: [
        ...(fix.accuracyM
          ? [
              {
                type: 'Feature' as const,
                properties: { kind: 'accuracy' },
                geometry: { type: 'Polygon' as const, coordinates: [accuracyRing(fix.lon, fix.lat, fix.accuracyM)] },
              },
            ]
          : []),
        ...(cone && heading != null
          ? [
              {
                type: 'Feature' as const,
                properties: { kind: 'heading', heading, image: cone },
                geometry: { type: 'Point' as const, coordinates: [fix.lon, fix.lat] },
              },
            ]
          : []),
        { type: 'Feature', properties: { kind: 'fix' }, geometry: { type: 'Point', coordinates: [fix.lon, fix.lat] } },
      ],
    }
  }, [fix, heading, cone])
  return (
    <>
      <Images key={props.styleRevision} images={images} />
      <GeoJSONSource id="position" data={position}>
        <Layer
          type="fill"
          id="position-accuracy"
          filter={['==', ['get', 'kind'], 'accuracy']}
          paint={{ 'fill-color': '#2a7de1', 'fill-opacity': 0.15, 'fill-outline-color': '#2a7de1' }}
        />
        <Layer
          type="symbol"
          id="position-heading"
          filter={['==', ['get', 'kind'], 'heading']}
          layout={{
            'icon-image': ['get', 'image'],
            'icon-size': HEADING_CONE_ICON_SIZE,
            'icon-rotate': ['get', 'heading'],
            'icon-rotation-alignment': 'map',
            'icon-pitch-alignment': 'map',
            'icon-allow-overlap': true,
            'icon-ignore-placement': true,
          }}
        />
        <Layer
          type="circle"
          id="position-dot"
          filter={['==', ['get', 'kind'], 'fix']}
          paint={{
            'circle-radius': 7,
            'circle-color': '#2a7de1',
            'circle-stroke-color': '#ffffff',
            'circle-stroke-width': 2.5,
          }}
        />
      </GeoJSONSource>
    </>
  )
}
