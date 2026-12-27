import { useEffect, useRef, useState } from 'react'
import type * as MapLibreGL from 'maplibre-gl'
import { Button } from '@/components/ui/button'
import { tourFor } from '@/lib/earth/time'
import type { Place } from '@/lib/earth/document'

export function EarthTour({ node, map }: { node: Place; map: MapLibreGL.Map | null }) {
  const [playing, setPlaying] = useState(false)
  const moves = node.steps.filter((step) => step.kind === 'FlyTo' && step.view)
  const steps = useRef(node.steps)
  useEffect(() => {
    steps.current = node.steps
  }, [node.steps])
  useEffect(() => {
    if (!playing || !map) return
    map.stop()
    const center = map.getCenter()
    const timeline = tourFor(
      steps.current,
      { lng: center.lng, lat: center.lat, zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing() },
      map.getContainer().clientHeight,
    )
    const start = performance.now()
    let frame = 0
    const tick = (now: number) => {
      const pose = timeline.poseAt(now - start)
      map.jumpTo({
        center: [pose.lng, pose.lat],
        zoom: pose.zoom,
        bearing: pose.bearing,
        pitch: Math.min(pose.pitch, map.getMaxPitch()),
      })
      if (now - start >= timeline.durationMs) setPlaying(false)
      else frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [playing, map])
  return (
    <Button size="xs" variant="outline" disabled={!map || !moves.length} onClick={() => setPlaying((v) => !v)}>
      {playing ? 'Stop tour' : `Play tour · ${moves.length} views`}
    </Button>
  )
}
