import { FieldGroup, ListItem, Text } from '@expo/ui'
import { Alert, Image } from 'react-native'
import { observationName } from '../observations/exportKml'
import { previewObservation, type PhoneObservation } from '../observations/model'
import type { FieldIssue } from '../shared/roadDesigner'
import { DangerButton } from './native/DangerButton'
import { ROW_ICONS, RowIcon } from './native/RowIcon'
import { Sheet } from './native/Sheet'
import { Supporting } from './native/Supporting'

interface Props {
  visible: boolean
  observations: readonly PhoneObservation[]
  issues: readonly FieldIssue[]
  lastExport?: { at: string; count: number; file: string }
  busy: boolean
  photoUri(name: string): string
  onShare(kind: 'kml' | 'kmz'): void
  onDelete(id: string): void
  onShow(o: PhoneObservation): void
  onClose(): void
}

/** What has been recorded, newest first, and the two ways to share it. Pressing a row shows it on the map. */
export function ObservationsSheet(props: Props) {
  const withPhotos = props.observations.filter((o) => o.photo).length
  const none = props.observations.length === 0
  return (
    <Sheet visible={props.visible} title={`Observations (${props.observations.length})`} onClose={props.onClose}>
      <FieldGroup.Section title="Share">
        <ListItem
          testID="share-kml"
          onPress={none || props.busy ? undefined : () => props.onShare('kml')}
          leading={<RowIcon name={ROW_ICONS.share} tone={none ? 'muted' : 'tint'} />}
          supportingText={none ? <Supporting>Nothing recorded yet. Use Record here or Place.</Supporting> : undefined}
        >
          Share KML
        </ListItem>
        {withPhotos ? (
          <ListItem
            testID="share-kmz"
            onPress={props.busy ? undefined : () => props.onShare('kmz')}
            leading={<RowIcon name={ROW_ICONS.share} />}
          >
            {`Share KMZ with ${withPhotos} photo${withPhotos === 1 ? '' : 's'}`}
          </ListItem>
        ) : null}
        <FieldGroup.SectionFooter>
          <Text>
            {`${
              props.lastExport
                ? `Last shared ${new Date(props.lastExport.at).toLocaleString()}: ${props.lastExport.count} in ${props.lastExport.file}. `
                : ''
            }Sharing again is safe: the road designer adds nothing it already holds.`}
          </Text>
        </FieldGroup.SectionFooter>
      </FieldGroup.Section>

      {[...props.observations].reverse().map((o) => {
        const preview = previewObservation(props.issues, o)
        const how = `${preview.joins ? `Answers ${preview.joins.label}` : 'A note (answers no check)'} · ${
          o.source === 'gps' ? `GPS${o.accuracyM !== undefined ? ` ±${Math.round(o.accuracyM)} m` : ''}` : 'placed on map'
        }`
        return (
          <FieldGroup.Section key={o.id}>
            <ListItem
              onPress={() => props.onShow(o)}
              supportingText={<Supporting>{o.note ? `${how}\n${o.note}` : how}</Supporting>}
              trailing={
                o.photo ? (
                  <Image source={{ uri: props.photoUri(o.photo) }} style={{ width: 64, height: 48, borderRadius: 6 }} />
                ) : undefined
              }
            >
              {observationName(o, preview.issue)}
            </ListItem>
            <DangerButton
              label="Delete"
              onPress={() =>
                Alert.alert('Delete this observation?', 'It is removed from this phone. A copy already shared is not affected.', [
                  { text: 'Keep', style: 'cancel' },
                  { text: 'Delete', style: 'destructive', onPress: () => props.onDelete(o.id) },
                ])
              }
            />
          </FieldGroup.Section>
        )
      })}
    </Sheet>
  )
}
