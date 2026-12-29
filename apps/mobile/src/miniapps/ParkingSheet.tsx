import { useState } from 'react'
import { FieldGroup, ListItem, Text } from '@expo/ui'
import { Alert, Clipboard, Share } from 'react-native'
import { parkingLocation } from '@/lib/mapApps/miniMapParking'
import type { LocatedTrail } from '@/components/map/useTrailCursor'
import type { Place, PlaceRole } from '@/lib/mapApps/loopSuggestion'
import { Sheet } from '../components/native/Sheet'
import { RowIcon, ROW_ICONS } from '../components/native/RowIcon'
import { directions } from '../components/native/directions'

export function ParkingSheet({
  row,
  close,
  onPlan,
}: {
  row: LocatedTrail
  close(): void
  /** Starts or ends a planned walk here; absent on a map without hiking trails. */
  onPlan?: (role: PlaceRole, place: Place) => void
}) {
  const destination = parkingLocation(row)
  const [copied, setCopied] = useState(false)
  const [visible, setVisible] = useState(true)
  const { coordinates, name, url } = destination
  const place: Place = { point: row.parking ?? [row.longitude, row.latitude], name }
  return (
    <Sheet
      visible={visible}
      title={name}
      compactHeight={onPlan ? 392 : 288}
      onClose={() => setVisible(false)}
      onDismiss={close}
    >
      <FieldGroup.Section title={[row.region, coordinates].filter(Boolean).join('\n')}>
        {onPlan ? (
          <ListItem leading={<RowIcon name={ROW_ICONS.trail} />} onPress={() => onPlan('start', place)}>
            Start a walk here
          </ListItem>
        ) : null}
        {onPlan ? (
          <ListItem leading={<RowIcon name={ROW_ICONS.place} />} onPress={() => onPlan('end', place)}>
            Walk here
          </ListItem>
        ) : null}
        <ListItem
          leading={<RowIcon name={ROW_ICONS.directions} />}
          onPress={() => directions({ ...destination, driving: true })}
        >
          Driving directions
        </ListItem>
        <ListItem
          leading={<RowIcon name={ROW_ICONS.share} />}
          onPress={() =>
            void Share.share({ message: name + '\n' + url }).catch(() => Alert.alert('Unable to share this location'))
          }
        >
          Share
        </ListItem>
        <ListItem
          leading={<RowIcon name={{ ios: 'doc.on.doc', android: 'content_copy' }} />}
          onPress={() => {
            try {
              Clipboard.setString(coordinates)
              setCopied(true)
            } catch {
              Alert.alert('Parking location', coordinates)
            }
          }}
        >
          <Text>{copied ? 'Location copied' : 'Copy location'}</Text>
        </ListItem>
      </FieldGroup.Section>
    </Sheet>
  )
}
