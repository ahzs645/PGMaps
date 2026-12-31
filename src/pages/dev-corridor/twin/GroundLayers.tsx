import { useEffect, useMemo, useState } from 'react'
import { MapCanvasLayer, MapLineLayer } from '@/components/ui/map-layers'
import { valueAt } from '@pgmaps/geo-toolkit/calculations/watch'
import { paintGround, useGround } from './ground'
import { soilWater } from './models'
import { useTwin } from './store'

// Keep the MapLibre paint expression stable when a mission advances.
const contourWidth = ['case', ['get', 'index'], 0.9, 0.45] as const

/** Contours inside the site and, on the ground page, the classes under them. */
export function GroundLayers({ classes }: { classes: boolean }) {
  const { site, time, groundTab } = useTwin()
  const { ground } = useGround(site)
  const hour = Math.round(time)
  const water = useMemo(() => valueAt(soilWater(site.stations, 75), hour), [site, hour])
  const [canvas] = useState(() => document.createElement('canvas'))
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    if (!ground || !classes) return
    paintGround(canvas, ground, groundTab, water)
    // The map uploads the canvas again when this changes.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRevision((old) => old + 1)
  }, [canvas, ground, classes, groundTab, water])
  if (!ground) return null
  return (
    <>
      {classes && (
        <MapCanvasLayer
          canvas={canvas}
          coordinates={ground.corners}
          revision={revision}
          opacity={0.72}
          resampling="nearest"
        />
      )}
      <MapLineLayer
        data={ground.contours}
        sourceKey="contours"
        color="#ffffff"
        width={contourWidth}
        opacity={classes ? 0.4 : 0.2}
        interactive={false}
      />
    </>
  )
}
