import { useMemo } from 'react'
import { Coffee, Eye, Landmark, MapPin, Trees, ShoppingBag, Waves, BusFront, Footprints } from 'lucide-react'
import { MapMarker, MarkerContent, useMap } from '@/components/ui/map'
import { useMapViewport } from '@pgmaps/geo-toolkit/map'
import type { WalkPlace, Position } from './walk'

function category({ name, kind }: WalkPlace) {
  if (kind === 'food' || /café|coffee|cafe|brew|pub|pizza/i.test(name)) return [Coffee, '#ffad72'] as const
  if (kind === 'viewpoint' || /overlook|vista point/i.test(name)) return [Eye, '#6adce8'] as const
  if (kind === 'shop') return [ShoppingBag, '#efa3cc'] as const
  if (kind === 'transit' || kind === 'station') return [BusFront, '#83bfff'] as const
  if (['beach', 'pier', 'marina'].includes(kind)) return [Waves, '#75d2ff'] as const
  if (['playground', 'park', 'garden', 'peak'].includes(kind) || /park|garden/i.test(name))
    return [Trees, '#80dfa2'] as const
  if (kind === 'landmark' || /museum|city hall/i.test(name)) return [Landmark, '#c5a1ff'] as const
  return [MapPin, '#98bcff'] as const
}

export function PlaceIcon({ place }: { place: WalkPlace }) {
  const [Icon, color] = category(place)
  return (
    <span className="walk-symbol" style={{ backgroundColor: color }}>
      <Icon size={16} strokeWidth={2.3} />
    </span>
  )
}

// Prefer recognisable destinations and leave space for the marker, its
// two-line label and the origin's grab area. All results remain in the list.
const highlights =
  /museum|overlook|city hall|outpost|park$|coffee|café|tunnel tops|il parco|golden gate bridge$|beach$|fort point$|library|plaza$/i
export function PlacePins({
  places,
  origin,
  onSelect,
  selected,
}: {
  places: WalkPlace[]
  origin: Position
  onSelect: (place: WalkPlace) => void
  selected?: WalkPlace
}) {
  const { map } = useMap()
  const view = useMapViewport(map, { initial: 'always' })
  const pins = useMemo(() => {
    if (selected) return [selected]
    if (!map || !view) return []
    const mobile = view.width < 768
    const center = map.project(origin)
    const occupied: { x: number; y: number }[] = []
    const visible: WalkPlace[] = []
    for (const featured of [true, false]) {
      for (const place of places) {
        if (highlights.test(place.name) !== featured || place.name.length > 33) continue
        const { x, y } = map.project([place.lon, place.lat])
        if (
          x < (mobile ? 58 : 420) ||
          x > view.width - (mobile ? (y < 415 ? 119 : 61) : 110) ||
          y < (mobile ? 120 : 70) ||
          y > view.height - (mobile ? 252 : 86)
        )
          continue
        if (Math.abs(x - center.x) < (mobile ? 70 : 95) && y > center.y - 47 && y < center.y + 95) continue
        if (occupied.some((p) => Math.abs(x - p.x) < (mobile ? 115 : 156) && Math.abs(y - p.y) < 90)) continue
        occupied.push({ x, y })
        visible.push(place)
        if (visible.length >= (mobile ? 5 : 11)) return visible
      }
    }
    return visible
  }, [map, view, origin, places, selected])

  return pins.map((place) => (
    <MapMarker key={place.id} longitude={place.lon} latitude={place.lat}>
      <MarkerContent>
        <button
          type="button"
          className="walk-pin"
          aria-label={`Show ${place.name}, ${place.minutes} min walk`}
          onClick={() => onSelect(place)}
        >
          <PlaceIcon place={place} />
          <span className="walk-label">
            <span>{place.name}</span>
            <strong>
              <Footprints size={12} />
              {place.minutes} min
            </strong>
          </span>
        </button>
      </MarkerContent>
    </MapMarker>
  ))
}
