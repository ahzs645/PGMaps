import { useEffect, useRef, useState } from 'react'
import { useMap } from '@/components/ui/map'

const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const

/** The eight-point name of a bearing in degrees: 0 is north, 90 east. */
export function headingPoint(bearing: number): (typeof POINTS)[number] {
  const turned = ((bearing % 360) + 360) % 360
  return POINTS[Math.round(turned / 45) % 8]
}

/**
 * A flat heading needle for a map whose camera is owned elsewhere (the forestry road view's eye-level drive): it turns
 * with the bearing only and is never tilted with the pitch, so it stays readable from eye level, where the toolkit's
 * compass button (`MapControls showCompass`, tilted by `rotateX(pitch)`) flattens to a sliver. It is an indicator, not
 * a button: resetting north would turn the drive camera off its road. Put it in `MapControls`' children to stack it
 * under the zoom buttons.
 *
 * Upstream: `@pgmaps/geo-toolkit`'s `CompassButton` could take a `flat` (MapLibre's `visualizePitch: false`) and an
 * `interactive` option; until then this is the app's own.
 */
export function MapHeadingIndicator() {
  const { map, isLoaded } = useMap()
  const needle = useRef<SVGSVGElement>(null)
  // The label follows the bearing a few times a turn (by eighth of a circle); the needle every frame, by style.
  const [heading, setHeading] = useState<{ point: string; degrees: number } | null>(null)
  useEffect(() => {
    if (!isLoaded || !map) return
    const update = () => {
      const bearing = map.getBearing()
      if (needle.current) needle.current.style.transform = `rotate(${-bearing}deg)`
      const degrees = Math.round(((bearing % 360) + 360) % 360)
      const point = headingPoint(bearing)
      setHeading((current) =>
        current && current.point === point && Math.abs(current.degrees - degrees) < 5 ? current : { point, degrees },
      )
    }
    update()
    map.on('rotate', update)
    map.on('move', update)
    return () => {
      map.off('rotate', update)
      map.off('move', update)
    }
  }, [isLoaded, map])
  const label = heading ? `Facing ${heading.point} (${heading.degrees}°)` : 'Heading'
  return (
    <div
      role="img"
      aria-label={label}
      title={label}
      data-testid="map-heading-indicator"
      className="flex size-11 items-center justify-center rounded-md border border-border bg-background shadow-sm workspace-desktop:size-8"
    >
      <svg ref={needle} viewBox="0 0 24 24" className="size-5 workspace-desktop:size-4" aria-hidden="true">
        <path d="M12 2L16 12H12V2Z" className="fill-red-500" />
        <path d="M12 2L8 12H12V2Z" className="fill-red-300" />
        <path d="M12 22L16 12H12V22Z" className="fill-muted-foreground/60" />
        <path d="M12 22L8 12H12V22Z" className="fill-muted-foreground/30" />
      </svg>
    </div>
  )
}
