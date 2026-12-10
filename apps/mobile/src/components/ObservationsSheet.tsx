import { Alert, Image, Text, View } from 'react-native'
import { observationName } from '../observations/exportKml'
import { previewObservation, type PhoneObservation } from '../observations/model'
import type { FieldIssue } from '../shared/roadDesigner'
import { Button, Sheet, styles } from './ui'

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

export function ObservationsSheet(props: Props) {
  const withPhotos = props.observations.filter((o) => o.photo).length
  return (
    <Sheet
      visible={props.visible}
      title={`Observations (${props.observations.length})`}
      onClose={props.onClose}
      footer={
        <>
          <Button
            kind="primary"
            label="Share KML"
            disabled={!props.observations.length || props.busy}
            onPress={() => props.onShare('kml')}
            testID="share-kml"
          />
          {withPhotos ? (
            <Button
              label={`Share KMZ with ${withPhotos} photo${withPhotos === 1 ? '' : 's'}`}
              disabled={props.busy}
              onPress={() => props.onShare('kmz')}
            />
          ) : null}
          <Text style={styles.muted}>
            {props.lastExport
              ? `Last shared ${new Date(props.lastExport.at).toLocaleString()}: ${props.lastExport.count} in ${props.lastExport.file}. `
              : ''}
            Sharing again is safe: the road designer adds nothing it already holds.
          </Text>
        </>
      }
    >
      {props.observations.length ? null : (
        <Text style={styles.muted}>Nothing recorded yet. Use Record here or Place on map.</Text>
      )}
      {[...props.observations].reverse().map((o) => {
        const preview = previewObservation(props.issues, o)
        return (
          <View key={o.id} style={styles.card}>
            <Text style={styles.body}>{observationName(o, preview.issue)}</Text>
            <Text style={styles.muted}>
              {preview.joins ? `Answers ${preview.joins.label}` : 'A note (answers no check)'} ·{' '}
              {o.source === 'gps' ? `GPS${o.accuracyM !== undefined ? ` ±${Math.round(o.accuracyM)} m` : ''}` : 'placed on map'}
            </Text>
            {o.note ? <Text style={styles.body}>{o.note}</Text> : null}
            {o.photo ? (
              <Image source={{ uri: props.photoUri(o.photo) }} style={{ width: 96, height: 72, borderRadius: 4 }} />
            ) : null}
            <View style={styles.row}>
              <Button label="Show on map" onPress={() => props.onShow(o)} />
              <Button
                label="Delete"
                kind="danger"
                onPress={() =>
                  Alert.alert('Delete this observation?', 'It is removed from this phone. A copy already shared is not affected.', [
                    { text: 'Keep', style: 'cancel' },
                    { text: 'Delete', style: 'destructive', onPress: () => props.onDelete(o.id) },
                  ])
                }
              />
            </View>
          </View>
        )
      })}
    </Sheet>
  )
}
