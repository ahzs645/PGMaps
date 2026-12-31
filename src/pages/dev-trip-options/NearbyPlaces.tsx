/** Places near by that are not in the trip, as small dots in one colour of their own, each with a card. */
import { Plus } from 'lucide-react'
import { useMemo } from 'react'
import { Button } from '@/components/ui/button'
import { MapPopup } from '@/components/ui/map'
import { MapCircleLayer } from '@/components/ui/map-layers'
import { mapTooltipHtml } from '@/components/ui/map-tooltip-card'
import { comeInAt, type NearbyPlace } from '@/lib/osm/places'
import { EntryPhoto } from './EntryPhoto'
import { NEARBY_COLOUR } from './mapLegend'
import { PlaceLinks } from './shared'

/** From here on a dot is a little larger: about the first few dozen of a city. */
const WELL_KNOWN = 12
const byFame = (known: number, other: number) => ['case', ['>=', ['get', 'fame'], WELL_KNOWN], known, other]

export function NearbyPlaces({
  places,
  open,
  onOpen,
  onAdd,
}: {
  places: NearbyPlace[]
  open: string | null
  onOpen: (id: string | null) => void
  onAdd: (place: NearbyPlace) => void
}) {
  const from = useMemo(() => comeInAt(places), [places])
  const data = useMemo(
    (): GeoJSON.FeatureCollection => ({
      type: 'FeatureCollection',
      features: places.map(({ id, name, category, at, fame }) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: at },
        // The open one keeps its dot however far out the map goes.
        properties: { id, name, category, fame, from: id === open ? 0 : from.get(id) },
      })),
    }),
    [places, from, open],
  )
  const card = places.find(({ id }) => id === open)
  return (
    <>
      <MapCircleLayer
        data={data}
        sourceKey="nearby-places"
        filter={['>=', ['zoom'], ['get', 'from']]}
        layerOrder={6}
        color={NEARBY_COLOUR}
        radius={['interpolate', ['linear'], ['zoom'], 11, byFame(4, 3), 16, byFame(7, 5)]}
        strokeWidth={1}
        opacity={0.85}
        hoverHtml={({ name, category }) => mapTooltipHtml({ title: String(name), subtitle: String(category) })}
        onFeatureClick={(id) => onOpen(String(id))}
      />
      {card && (
        <MapPopup
          key={card.id}
          longitude={card.at[0]}
          latitude={card.at[1]}
          closeButton
          focusAfterOpen={false}
          onClose={() => onOpen(null)}
        >
          <div className="w-64 space-y-2 text-xs" data-testid="nearby-card">
            <div className="pr-6">
              <h3 className="text-sm font-semibold">{card.name}</h3>
              <p className="text-muted-foreground">{[card.local, card.category].filter(Boolean).join(' · ')}</p>
            </div>
            <EntryPhoto key={card.entry} entry={card.entry} name={card.name} />
            {card.hours && <p className="text-muted-foreground">Hours: {card.hours}</p>}
            <div className="flex flex-wrap items-center gap-1.5">
              <PlaceLinks
                place={{ ...card, url: card.website }}
                more={[{ title: 'OpenStreetMap', url: `https://www.openstreetmap.org/${card.id}` }]}
              />
              <Button
                size="xs"
                onClick={() => {
                  onOpen(null)
                  onAdd(card)
                }}
              >
                <Plus aria-hidden /> Add to trip
              </Button>
            </div>
          </div>
        </MapPopup>
      )}
    </>
  )
}
