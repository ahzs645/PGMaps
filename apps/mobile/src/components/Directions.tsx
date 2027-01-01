import { ListItem } from '@expo/ui'
import { destinationFor } from '@/lib/mapApps/featureDetails'
import type { Place } from '@/lib/mapApps/places'
import { directions } from './native/directions'
import { RowIcon, ROW_ICONS } from './native/RowIcon'
import { Supporting } from './native/Supporting'

export function Directions({ place }: { place: Place }) {
  const destination = destinationFor(place)
  if (!destination) return null
  return (
    <ListItem
      testID="directions"
      leading={<RowIcon name={ROW_ICONS.directions} />}
      supportingText={destination.hint ? <Supporting>{destination.hint}</Supporting> : undefined}
      onPress={() => directions(destination)}
    >
      Directions
    </ListItem>
  )
}
