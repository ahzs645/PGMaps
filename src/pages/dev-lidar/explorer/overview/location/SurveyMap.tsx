import { useEffect, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import type { ImageryBasemap } from '@/components/ui/imagery-basemap'
import { useMap } from '@/components/ui/map'
import { LidarMap } from '../../../LidarMap'
import { imageryLevel } from './ImagerySource'

interface Props {
  label: string
  basemap: ImageryBasemap
  bounds: [number, number, number, number]
  padding: number
  inset?: boolean
  onStatus: (state: 'ready' | 'failed') => void
  onLevel: (level: number | null) => void
  children: ReactNode
}

function PlotControls({
  bounds,
  padding,
  onStatus,
  onLevel,
}: Pick<Props, 'bounds' | 'padding' | 'onStatus' | 'onLevel'>) {
  const { map, isLoaded } = useMap()
  useEffect(() => {
    if (!map) return
    const fail = () => onStatus('failed')
    const update = () => onLevel(imageryLevel(map.getZoom()))
    map.on('error', fail)
    map.on('webglcontextlost', fail)
    map.on('moveend', update)
    if (isLoaded) {
      // The initial fit can finish before the first move listener is installed.
      update()
      onStatus('ready')
    }
    return () => {
      map.off('error', fail)
      map.off('webglcontextlost', fail)
      map.off('moveend', update)
    }
  }, [map, isLoaded, onStatus, onLevel])
  return (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      className="absolute left-2 top-2 z-10"
      onClick={() => map?.fitBounds(bounds, { padding, duration: 0 })}
    >
      Fit plot
    </Button>
  )
}

/** Only imported by the opt-in maps. Map and Satellite share the same map, camera and plot layers. */
export function SurveyMap({ label, basemap, bounds, padding, inset, onStatus, onLevel, children }: Props) {
  return (
    <LidarMap
      pane="single"
      label={label}
      basemap={basemap}
      bounds={bounds}
      fitBoundsOptions={{ padding }}
      onMapCreate={(map) => {
        // Don't trap scrolling in the dataset sidebar.
        if (inset) map.scrollZoom.disable()
      }}
      onCreateError={() => onStatus('failed')}
    >
      {children}
      <PlotControls bounds={bounds} padding={padding} onStatus={onStatus} onLevel={onLevel} />
    </LidarMap>
  )
}
