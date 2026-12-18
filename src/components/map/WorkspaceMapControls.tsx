import { keepAttributionFolded } from '@/components/ui/map-attribution'
import { useEffect, useRef } from 'react'
import { LocateFixed, Ruler } from 'lucide-react'
import { fitMapToPoints, type LngLatPoint } from '@pgmaps/geo-toolkit/map/map-fit'
import { MapControls, useMap, type MapRef } from '@/components/ui/map'
import { MapControlOverflow } from '@/components/ui/map-control-overflow'
import { MapMeasureControl } from '@/components/ui/map-measure'
import { BASEMAP_CHOICES, MapBasemapControl, type BasemapChoice } from '@/components/ui/map-satellite-imagery'
import { Button } from '@/components/ui/button'
import { useIsMobile } from '@/hooks/useIsMobile'

export const pointFrame = { minSpan: 0.015, padding: 54, maxZoom: 15 }

type Props = {
  locations: LngLatPoint[]
  fitKey?: string
  basemap: BasemapChoice
  onBasemapChange: (choice: BasemapChoice) => void
  measuring: boolean
  onMeasure: () => void
}

function camera(map: MapRef) {
  return [...map.getCenter().toArray(), map.getZoom(), map.getPitch(), map.getBearing()]
}

/** Keep the fitted extent in a resizable pane until a user pans, zooms or selects a location.
 * Filtering alone never moves the camera. Fit to data starts tracking the visible extent again. */
export function WorkspaceMapControls({ locations, fitKey, basemap, onBasemapChange, measuring, onMeasure }: Props) {
  const { map } = useMap()
  const phone = useIsMobile()
  const fitted = useRef(locations)
  const previousKey = useRef(fitKey)
  const lastFit = useRef<number[]>([])
  useEffect(() => {
    if (!map) return
    const release = keepAttributionFolded(map.getContainer())
    lastFit.current = camera(map)
    const resize = () => {
      if (camera(map).some((v, i) => Math.abs(v - lastFit.current[i]) > 1e-6)) return
      // When a sheet docks, the camera can already use the new container size
      // while the canvas still reports its old width. Leave room in both.
      const { clientWidth, clientHeight } = map.getContainer()
      const padding = Math.max(0, Math.min(pointFrame.padding, (Math.min(clientWidth, clientHeight) - 40) / 2))
      fitMapToPoints(map, fitted.current, { ...pointFrame, padding, duration: 0 })
      lastFit.current = camera(map)
    }
    map.on('resize', resize)
    return () => {
      release()
      map.off('resize', resize)
    }
  }, [map])
  function fit() {
    if (!map || !locations.length) return
    fitted.current = locations
    fitMapToPoints(map, locations, { ...pointFrame, duration: 0 })
    lastFit.current = camera(map)
  }
  // Switching to another route explicitly changes the extent. Layer and table filters do not.
  useEffect(() => {
    if (map && previousKey.current !== fitKey) {
      previousKey.current = fitKey
      fitted.current = locations
      fitMapToPoints(map, locations, { ...pointFrame, duration: 0 })
      lastFit.current = camera(map)
    }
  }, [fitKey, locations, map])
  const fitButton = (
    <Button
      size="icon"
      variant="outline"
      className="size-11 bg-background shadow-sm md:size-8"
      aria-label="Fit to data"
      title="Fit to data"
      disabled={!locations.length}
      onClick={fit}
    >
      <LocateFixed className="size-4" />
    </Button>
  )
  const picker = <MapBasemapControl choices={BASEMAP_CHOICES} value={basemap} onChange={onBasemapChange} />
  if (phone)
    return (
      <MapControls position="top-right" showZoom={false} showCompass={false} className="items-end">
        <MapControlOverflow
          label="More map tools"
          zoom={{ priority: 1 }}
          items={[
            {
              id: 'fit',
              priority: 5,
              node: fitButton,
              menu: { icon: LocateFixed, label: 'Fit to data', onSelect: fit },
            },
            { id: 'basemap', priority: 10, node: picker },
            {
              id: 'measure',
              priority: 4,
              node: <MapMeasureControl active={measuring} onToggle={onMeasure} />,
              menu: { icon: Ruler, label: 'Measure', pressed: measuring, onSelect: onMeasure },
            },
          ]}
        />
      </MapControls>
    )
  return (
    <>
      <div className="absolute right-2 top-2 z-30 flex gap-1">{fitButton}</div>
      <MapControls position="top-right" showZoom showCompass={false} className="top-12">
        {picker}
      </MapControls>
    </>
  )
}
