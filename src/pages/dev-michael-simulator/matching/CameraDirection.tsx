import { MapMarker, MarkerContent } from '@/components/ui/map'
import type { PhotoPose } from '@/lib/photoMatching/photoPose'
import { horizontalView } from './camera'
import './direction.css'

export function CameraDirection({ pose, proposed = false }: { pose: PhotoPose; proposed?: boolean }) {
  const { hfov: field, bearing } = horizontalView(pose)
  return (
    <MapMarker longitude={pose.lng} latitude={pose.lat} rotation={bearing} rotationAlignment="map">
      <MarkerContent className="pointer-events-none">
        <div
          className="mf-look"
          role="img"
          aria-label={
            (proposed ? 'Proposed camera direction ' : 'Kept camera direction ') +
            Math.round(bearing) +
            '°, field of view ' +
            Math.round(field) +
            '°'
          }
          style={{
            backgroundImage:
              'conic-gradient(from -' + field / 2 + 'deg, #7afddd 0deg ' + field + 'deg, transparent ' + field + 'deg)',
          }}
        />
      </MarkerContent>
    </MapMarker>
  )
}
