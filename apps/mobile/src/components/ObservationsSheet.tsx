import { memo } from 'react'
import { ScenePreview } from '../widgets/ScenePreview'
import { FieldGroup, ListItem, Text } from '@expo/ui'
import { description, surveyId, type Survey } from '../field/survey'
import { Alert, Image } from 'react-native'
import { observationName } from '../observations/exportKml'
import { previewObservation, type PhoneObservation } from '../observations/model'
import type { FieldIssue } from '../shared/roadDesigner'
import { DangerButton } from './native/DangerButton'
import { ROW_ICONS, RowIcon } from './native/RowIcon'
import { Progress } from './native/Progress'
import { Sheet } from './native/Sheet'
import { Supporting } from './native/Supporting'

interface Props {
  library: React.ReactNode
  onLink: (id?: string) => void
  visible: boolean
  observations: readonly PhoneObservation[]
  issues: readonly FieldIssue[]
  lastExport?: { at: string; count: number; file: string }
  surveys: Survey[]
  onGeometry(s: Survey): void
  onEdit(o: PhoneObservation | Survey): void
  onShowShape(s: Survey): void
  onRemoveShape(s: Survey): void
  onOpen(): void
  onGpx(): void
  onExport(id?: string): void
  busy: boolean
  photoUri(name: string): string
  onShare(kind: 'kml' | 'kmz'): void
  onDelete(id: string): void
  onShow(o: PhoneObservation): void
  onClose(): void
  /** Opens the library (library/LibrarySheet.tsx). */
  onLibrary?(): void
  /** Keeps a copy of a note, shape or track in the library. */
  onSaveToLibrary?(item: PhoneObservation | Survey): void
}

/** Both kinds of saved work use the same editor. The road designer exchange stays point-only. */
export const ObservationsSheet = memo(
  function ObservationsSheet(props: Props) {
    const withPhotos = props.observations.filter((o) => o.photo).length
    const count = props.observations.length + props.surveys.length
    const actions = (item: PhoneObservation | Survey) => (
      <>
        <ListItem onPress={props.busy ? undefined : () => props.onEdit(item)}>Edit note and photo</ListItem>
        <ListItem onPress={props.busy ? undefined : () => props.onExport('kind' in item ? surveyId(item) : item.id)}>
          Share this item…
        </ListItem>
        <ListItem onPress={() => props.onLink('kind' in item ? surveyId(item) : item.id)}>Share item link</ListItem>
        {props.onSaveToLibrary ? (
          <ListItem
            testID={'library-save-' + ('kind' in item ? surveyId(item) : item.id)}
            onPress={props.busy ? undefined : () => props.onSaveToLibrary?.(item)}
          >
            Save to library
          </ListItem>
        ) : null}
      </>
    )
    const none = props.observations.length === 0
    return (
      <Sheet visible={props.visible} title={`Field notes (${count})`} locked={props.busy} full onClose={props.onClose}>
        <FieldGroup.Section title="Phone and desktop">
          <ListItem
            testID="open-notes"
            leading={<RowIcon name={ROW_ICONS.open} />}
            onPress={props.busy ? undefined : props.onOpen}
          >
            Open field notes…
          </ListItem>
          {count ? (
            <ListItem
              testID="share-notes"
              leading={<RowIcon name={ROW_ICONS.share} />}
              onPress={props.busy ? undefined : () => props.onExport()}
            >
              Share all field notes…
            </ListItem>
          ) : null}
          <ListItem testID="share-view" onPress={() => props.onLink()}>
            Share map view
          </ListItem>
          {count ? (
            <ListItem testID="share-map" onPress={() => props.onLink('*')}>
              Share map with all notes
            </ListItem>
          ) : null}
          {count ? (
            <ListItem
              onPress={() =>
                Alert.alert(
                  'Share GPX?',
                  'Includes exact locations, titles and notes. Areas become outline tracks. Photos and form answers are omitted.',
                  [
                    { text: 'Cancel', style: 'cancel' },
                    { text: 'Share', onPress: props.onGpx },
                  ],
                )
              }
            >
              Share GPX…
            </ListItem>
          ) : null}
          {props.busy ? <Progress /> : null}
          <FieldGroup.SectionFooter>
            <Text>
              Open GPX, WGS84 GeoPackage copies, Field GeoJSON, simple WGS84 features or map notes from a Road Design
              project. Use Field GeoJSON to keep photos, forms and markup.
            </Text>
          </FieldGroup.SectionFooter>
        </FieldGroup.Section>
        {props.onLibrary ? (
          <FieldGroup.Section title="Library">
            <ListItem
              testID="library-open"
              leading={<RowIcon name={ROW_ICONS.open} />}
              trailing={<RowIcon name={ROW_ICONS.forward} tone="muted" />}
              onPress={props.onLibrary}
            >
              Library
            </ListItem>
            <FieldGroup.SectionFooter>
              <Text>
                Routes, tracks, areas, waypoints and notes you keep, in folders and lists. Share a list as a copy by
                link or file.
              </Text>
            </FieldGroup.SectionFooter>
          </FieldGroup.Section>
        ) : null}
        {props.library}
        <FieldGroup.Section title="Visual Quality · Preview">
          <ScenePreview polygons={props.surveys.filter((s) => s.kind === 'polygon').map((s) => s.points)} />
        </FieldGroup.Section>
        {props.surveys.map((s) => (
          <FieldGroup.Section key={surveyId(s)}>
            <ListItem
              onPress={props.busy ? undefined : () => props.onShowShape(s)}
              supportingText={<Supporting>{[description(s), s.note, s.caption].filter(Boolean).join('\n')}</Supporting>}
              trailing={
                s.photo ? (
                  <Image source={{ uri: props.photoUri(s.photo) }} style={{ width: 64, height: 48, borderRadius: 6 }} />
                ) : undefined
              }
            >
              {s.title || { line: 'Line', polygon: 'Polygon', track: 'GPS track' }[s.kind]}
            </ListItem>
            {s.kind !== 'track' ? <ListItem onPress={() => props.onGeometry(s)}>Edit vertices</ListItem> : null}
            {actions(s)}
            <DangerButton
              label="Delete"
              onPress={() =>
                Alert.alert('Delete this shape?', 'This removes its note and photo from the phone.', [
                  { text: 'Keep', style: 'cancel' },
                  { text: 'Delete', style: 'destructive', onPress: () => props.onRemoveShape(s) },
                ])
              }
            />
          </FieldGroup.Section>
        ))}
        {!count ? (
          <FieldGroup.Section>
            <Text>
              Choose Place for a point or tap the ruler to draw a line or polygon. Save a note and photo with each one.
            </Text>
          </FieldGroup.Section>
        ) : null}
        {[...props.observations].reverse().map((o) => renderPoint(o))}
        {!none ? (
          <FieldGroup.Section title="Road designer · points only">
            <ListItem
              testID="share-kml"
              onPress={props.busy ? undefined : () => props.onShare('kml')}
              leading={<RowIcon name={ROW_ICONS.share} />}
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
                    ? `Last export prepared ${new Date(props.lastExport.at).toLocaleString()}: ${props.lastExport.count} in ${props.lastExport.file}. `
                    : ''
                }The share sheet cannot confirm delivery. The road designer skips duplicates.`}
              </Text>
            </FieldGroup.SectionFooter>
          </FieldGroup.Section>
        ) : null}
      </Sheet>
    )
    function renderPoint(o: PhoneObservation) {
      const preview = previewObservation(props.issues, o)
      const how = `${preview.joins ? `Answers ${preview.joins.label}` : 'A note (answers no check)'} · ${
        o.source === 'gps' ? `GPS${o.accuracyM !== undefined ? ` ±${Math.round(o.accuracyM)} m` : ''}` : 'placed on map'
      }`
      return (
        <FieldGroup.Section key={o.id}>
          <ListItem
            onPress={props.busy ? undefined : () => props.onShow(o)}
            supportingText={<Supporting>{[how, o.category, o.note, o.caption].filter(Boolean).join('\n')}</Supporting>}
            trailing={
              o.photo ? (
                <Image source={{ uri: props.photoUri(o.photo) }} style={{ width: 64, height: 48, borderRadius: 6 }} />
              ) : undefined
            }
          >
            {o.title || observationName(o, preview.issue)}
          </ListItem>
          {actions(o)}
          <DangerButton
            label="Delete"
            onPress={() =>
              Alert.alert(
                'Delete this observation?',
                'It is removed from this phone. A copy already shared is not affected.',
                [
                  { text: 'Keep', style: 'cancel' },
                  { text: 'Delete', style: 'destructive', onPress: () => props.onDelete(o.id) },
                ],
              )
            }
          />
        </FieldGroup.Section>
      )
    }
  },
  (last, next) => !last.visible && !next.visible,
)
