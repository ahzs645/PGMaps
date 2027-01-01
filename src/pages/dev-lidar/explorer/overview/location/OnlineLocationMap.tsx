import { useState } from 'react'
import { MapFillLayer } from '@/components/ui/map-layers'
import type { ImageryBasemap } from '@/components/ui/imagery-basemap'
import type { Cloud } from '../../cloud'
import { ImagerySource } from './ImagerySource'
import { SurveyRequest } from './SurveyRequest'
import { SurveyMap } from './SurveyMap'
import type { geographicSite, Site } from './site'

type Geometry = NonNullable<ReturnType<typeof geographicSite>>

export default function OnlineLocationMap({
  basemap,
  cloud,
  geometry,
  site,
  offline,
}: {
  basemap: ImageryBasemap
  cloud: Cloud
  geometry: Geometry
  site: Site
  offline: React.ReactNode
}) {
  const [level, setLevel] = useState<number | null>(null)
  return (
    <SurveyRequest
      basemap={basemap}
      fallback={
        <>
          {offline}
          <p role="status">Basemap unavailable. Showing the offline grid.</p>
        </>
      }
    >
      {(ready, onStatus) => (
        <>
          <div className="relative h-[208px] overflow-hidden rounded-md">
            <SurveyMap
              label="Survey location"
              basemap={basemap}
              bounds={geometry.bounds}
              padding={34}
              inset
              onStatus={onStatus}
              onLevel={setLevel}
            >
              <MapFillLayer
                data={geometry.collection}
                fillColor="#14b8a6"
                fillOpacity={0.28}
                lineColor="#0f766e"
                lineWidth={1.4}
                lineOpacity={1}
                selectedId={site.detail ?? null}
                selectionColor="#ffc34d"
                selectionWidth={3}
              />
            </SurveyMap>
          </div>
          <div className="text-2xs text-muted-foreground">
            {basemap === 'satellite' ? (
              ready ? (
                <ImagerySource bounds={geometry.bounds} level={level} cloud={cloud} />
              ) : (
                'Loading Esri World Imagery…'
              )
            ) : (
              'Survey footprint · Map attribution in the lower corner'
            )}
          </div>
        </>
      )}
    </SurveyRequest>
  )
}
