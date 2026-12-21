import { album, photos, maxPhotos, palette, type Attachment } from '@/lib/fieldNotes/markup'
import { fillForm, type RelatedOption, formError, type Submission, type FieldForm } from '@/lib/fieldNotes/forms'
import { Fields, Choice, Input } from '../field/Fields'
import { PhotoEditor } from '../widgets/PhotoEditor'
import { photoData } from '@/lib/fieldNotes/notebook'
import { description, surveyId, type Survey } from '../field/survey'
import { withCameraFix } from '@/lib/fieldNotes/alignment'
import type { Fix } from '../location/useLocation'
import { captureFrom } from '@/components/field-notes/cameraCapture'
import { storeImage } from '../storage/expoStorage'
import { gridLabel, positionFromInput, type CoordinateInput } from '../field/coordinates'
import { categories, type Category } from '../observations/model'
import * as ImagePicker from 'expo-image-picker'
import { FieldGroup, ListItem, Picker, Switch, Text, TextInput, useNativeState } from '@expo/ui'
import { useEffect, useMemo, useState } from 'react'
import { Alert } from 'react-native'
import type { Coordinate } from '@/pages/dev-forestry-roads/types'
import {
  describeStation,
  makeObservation,
  NOTE_MAX_CHARS,
  previewObservation,
  type PhoneObservation,
  type PositionSource,
} from '../observations/model'
import { FIELD_CHECK_KINDS, type FieldIssue } from '../shared/roadDesigner'
import { haptic } from './haptics'
import { DangerButton } from './native/DangerButton'
import { ROW_ICONS, RowIcon } from './native/RowIcon'
import { Sheet } from './native/Sheet'
import { Supporting } from './native/Supporting'

export interface RecordTarget {
  form?: FieldForm
  site?: { key: string; title: string; vertex: boolean }
  photoFirst?: boolean
  observation?: PhoneObservation
  survey?: Survey
  coordinate: Coordinate
  source: PositionSource
  accuracyM?: number
}

interface Props {
  fix?: Fix | null
  centre?: import('@/lib/geo/mapSketch').LngLat
  onLocate?: (p: import('@/lib/geo/mapSketch').LngLat) => void
  scene?: import('@/lib/fieldNotes/scene').Scene
  polygons: import('@/lib/fieldNotes/scene').Rings
  forms: FieldForm[]
  target: RecordTarget | null
  issues: readonly FieldIssue[]
  activeIssueId: string | null
  newId(): string
  onSaveShape(shape: Survey): Promise<void>
  /** Deletes a photo the sheet kept and will not save. */
  discardPhoto(name: string): void
  records: (self: string) => RelatedOption[]
  onSave(observation: PhoneObservation, next?: { form?: FieldForm }): Promise<void>
  /** Also keeps the saved point, line, area or track in the library (library/save.ts); optional, off by default. */
  onSaveToLibrary?(item: PhoneObservation | Survey): void
  onCancel(): void
}

/** The picker's value for "answers no check": the platform's picker takes strings, not null. */
const NO_CHECK = ''

/** Records one observation: its place, which check it answers, a note and optionally a photo. */
export function RecordSheet(props: Props) {
  const target = props.target
  const [expanded, expand] = useState(false)
  const [input, setInput] = useState<CoordinateInput>()
  const position = useMemo(() => (target ? positionFromInput(target, input) : undefined), [target, input])
  const moved = position !== target && !!target
  const original = props.target?.observation
  const shape = props.target?.survey
  const initial = original ?? shape
  const initialTitle = initial?.title ?? props.target?.site?.title.slice(0, 120) ?? ''
  const [title, setTitle] = useState('')
  const titleField = useNativeState('')
  const [pictures, setPictures] = useState<Attachment<'photo'>[]>([])
  const [index, show] = useState(0)
  const [entered, respond] = useState<Submission>()
  const [color, paint] = useState<string>()
  const [arrow, point] = useState<boolean>()
  const originals = photos('photo', initial ?? {})
  const selected = pictures[index]
  const photo = pictures[0]?.photo
  const [saving, setSaving] = useState(false)
  const [toLibrary, keepInLibrary] = useState(false)
  const [id, setId] = useState(props.newId)
  const [checkId, setCheckId] = useState<string | null>(null)
  const [category, setCategory] = useState<Category>()
  const [note, setNote] = useState('')
  // The platform's text field keeps its own text; this is the handle that clears it for a new
  // observation. `note` follows it through `onChangeText`.
  const noteField = useNativeState('')

  // A refusal (camera off, a photo that could not be kept) is said in the system's own alert.
  const setError = (message: string | null) => {
    if (!message) return
    haptic.refused()
    Alert.alert('Not done', message)
  }
  const issueId = shape ? null : original ? original.issueId : props.activeIssueId
  const issue = props.issues.find((i) => i.id === issueId) ?? null
  // "Save to library" at the moment of saving: a new pin, or a drawn shape or finished track.
  // An edited point is saved to the library from Notes instead.
  const libraryChoice = !!props.onSaveToLibrary && !!target && (!!shape || !original)

  useEffect(() => {
    setInput(undefined)
    expand(false)
    keepInLibrary(false)
    if (!props.target) {
      setPictures([])
    } else {
      setId(shape ? surveyId(shape) : (original?.id ?? props.newId()))
      setCheckId(original?.checkId ?? null)
      setCategory(initial?.category)
      setNote(initial?.note ?? '')
      noteField.set(initial?.note ?? '')
      setPictures(photos('photo', initial ?? {}))
      show(0)
      respond(initial?.submission ?? (props.target.form ? { form: props.target.form, answers: {} } : undefined))
      paint(initial?.color)
      point(shape?.arrow)
      setTitle(initialTitle)
      titleField.set(initialTitle)
    }
    // A new target is a new observation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.target])

  const draft = useMemo(() => {
    if (!position) return null
    try {
      return makeObservation(
        { issueId, checkId, category, note, ...position, ...(photo ? { photo } : {}) },
        id,
        new Date(),
      )
    } catch {
      return null
    }
  }, [position, issueId, checkId, category, note, photo, id])
  const preview = draft ? previewObservation(props.issues, draft) : null

  async function attach(fromCamera: boolean) {
    setSaving(true)
    try {
      // Only the camera is asked for. The system's photo picker hands over the one photo chosen and
      // needs no access to the library: asking first showed "access your photo library?" and, once
      // refused, kept the crew from choosing a photo at all.
      if (fromCamera && !(await ImagePicker.requestCameraPermissionsAsync()).granted) {
        setError('Camera access is off for PGMaps Field.')
        return
      }
      const options: ImagePicker.ImagePickerOptions = {
        mediaTypes: ['images'],
        quality: 0.8,
        exif: true,
        base64: true,
      }
      const result = fromCamera
        ? await ImagePicker.launchCameraAsync(options)
        : await ImagePicker.launchImageLibraryAsync(options)
      if (result.canceled || !result.assets[0]) return
      const data = result.assets[0].base64
      if (!data) throw Error('The photo could not be read.')
      const metadata = captureFrom(result.assets[0].exif, result.assets[0])
      const capture = fromCamera ? withCameraFix(metadata, props.fix, Date.now()) : metadata
      const name = await storeImage(photoData(data), props.newId())
      setPictures([...pictures, { photo: name, capture }])
      show(pictures.length)
    } catch (e) {
      setError(`The photo could not be attached: ${(e as Error).message}`)
    } finally {
      setSaving(false)
    }
  }

  const dirty =
    moved ||
    category !== initial?.category ||
    note !== (initial?.note ?? '') ||
    title !== initialTitle ||
    color !== initial?.color ||
    arrow !== shape?.arrow ||
    (entered !== initial?.submission &&
      !(target?.form && entered?.form === target.form && !Object.keys(entered.answers).length)) ||
    checkId !== (original?.checkId ?? null) ||
    pictures.length !== originals.length ||
    pictures.some(
      (p, i) =>
        p.photo !== originals[i]?.photo ||
        p.caption !== originals[i]?.caption ||
        p.ink !== originals[i]?.ink ||
        p.alignment !== originals[i]?.alignment,
    )
  const discardIfNew = (name: string) => {
    if (!originals.some((p) => p.photo === name)) props.discardPhoto(name)
  }
  const discard = () => {
    pictures.forEach((p) => discardIfNew(p.photo))
    props.onCancel()
  }
  const photoSection = (
    <FieldGroup.Section title={pictures.length ? 'Photos · ' + pictures.length + ' of ' + maxPhotos : 'Photo'}>
      {selected && target ? (
        <>
          {pictures.length > 1 ? (
            <Choice
              label="Edit photo"
              value={String(index)}
              change={(v) => show(Number(v))}
              options={pictures.map((p, i) => ({ label: 'Photo ' + (i + 1), value: String(i) }))}
            />
          ) : null}
          <Input
            key={'caption-' + selected.photo}
            label="Photo caption"
            id="photo-caption"
            initial={selected.caption ?? ''}
            change={(caption) =>
              setPictures((list) => list.map((p) => (p.photo === selected.photo ? { ...p, caption } : p)))
            }
          />
          <PhotoEditor
            key={selected.photo}
            scene={props.scene}
            centre={props.centre}
            onLocate={props.onLocate}
            polygons={props.polygons}
            name={selected.photo}
            alignment={selected.alignment}
            capture={selected.capture}
            setAlignment={(alignment) =>
              setPictures((list) => list.map((p) => (p.photo === selected.photo ? { ...p, alignment } : p)))
            }
            ink={selected.ink ?? []}
            setInk={(update) =>
              setPictures((list) =>
                list.map((p) =>
                  p.photo === selected.photo
                    ? { ...p, ink: typeof update === 'function' ? update(p.ink ?? []) : update }
                    : p,
                ),
              )
            }
          />
          <DangerButton
            label="Remove photo"
            onPress={() => {
              if (saving) return
              discardIfNew(selected.photo)
              setPictures(pictures.filter((p) => p !== selected))
              show(Math.max(0, index - 1))
            }}
          />
        </>
      ) : null}
      {pictures.length < maxPhotos && (
        <>
          <ListItem onPress={saving ? undefined : () => attach(true)} leading={<RowIcon name={ROW_ICONS.camera} />}>
            Take photo
          </ListItem>
          <ListItem onPress={saving ? undefined : () => attach(false)} leading={<RowIcon name={ROW_ICONS.photos} />}>
            Choose photo
          </ListItem>
          <Text>
            New camera photos can include a recent GPS fix. Project files and Field GeoJSON include photo locations.
          </Text>
        </>
      )}
    </FieldGroup.Section>
  )
  const context = {
    at: original?.recordedAt ?? shape?.at ?? draft?.recordedAt ?? '',
    source: shape ? undefined : draft?.source,
    accuracyM: original && !moved ? original.accuracyM : draft?.accuracyM,
  }
  const submission = entered ? fillForm(entered, context) : undefined
  async function save(again: boolean) {
    if (!draft || saving || formError(submission)) return
    setSaving(true)
    try {
      const now = new Date()
      const details = {
        title: title.trim() || undefined,
        note: note.trim(),
        category,
        ...album('photo', pictures),
        color,
        arrow,
        submission: entered
          ? fillForm(entered, { ...context, at: original?.recordedAt ?? shape?.at ?? now.toISOString() })
          : undefined,
      }
      const saved = shape
        ? { ...shape, ...details, id }
        : {
            ...makeObservation(draft, id, now),
            siteKey: original?.siteKey ?? target?.site?.key,
            ...details,
            ...(original ? { recordedAt: original.recordedAt } : {}),
            ...(original && !moved ? { coordinate: original.coordinate, accuracyM: original.accuracyM } : {}),
          }
      if ('kind' in saved) await props.onSaveShape(saved)
      else await props.onSave(saved, again ? { form: submission?.form } : undefined)
      if (toLibrary && libraryChoice) props.onSaveToLibrary?.(saved)
      for (const p of originals) if (!pictures.some((v) => v.photo === p.photo)) props.discardPhoto(p.photo)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setSaving(false)
    }
  }
  const chosen = issue && checkId ? issue.checks.find((c) => c.id === checkId) : undefined
  return (
    <Sheet
      visible={!!target}
      title={
        shape
          ? { line: 'Line', polygon: 'Polygon', track: 'GPS track' }[shape.kind]
          : original
            ? 'Edit point'
            : issue
              ? `Observation on ${issue.label}`
              : 'New point'
      }
      full
      // With a note or a photo entered, a drag down does not close the sheet, and Close asks first:
      // a brushed sheet once threw a typed note away with nothing asked.
      locked={dirty || saving}
      onClose={() => {
        if (saving || !target) return
        if (!dirty) return discard()
        Alert.alert('Discard changes?', 'Your edits have not been saved.', [
          { text: 'Keep editing', style: 'cancel' },
          { text: 'Discard', style: 'destructive', onPress: discard },
        ])
      }}
      action={{
        label: 'Save',
        disabled: !draft || saving || !!formError(submission),
        onPress: () => save(false),
      }}
    >
      {target?.photoFirst ? photoSection : null}
      <FieldGroup.Section title={shape ? description(shape) : 'Title'}>
        <TextInput
          testID="field-title"
          accessibilityLabel="Title"
          placeholder="Give this place a name"
          maxLength={120}
          value={titleField}
          onChangeText={setTitle}
        />
      </FieldGroup.Section>
      {target && !shape ? (
        <FieldGroup.Section title="Place">
          <ListItem
            testID="point-location"
            leading={<RowIcon name={ROW_ICONS.place} tone="muted" />}
            trailing={
              <RowIcon
                name={
                  expanded
                    ? { ios: 'chevron.up', android: 'expand_less' }
                    : { ios: 'chevron.down', android: 'expand_more' }
                }
                tone="muted"
              />
            }
            onPress={() => expand(!expanded)}
            supportingText={
              <Supporting>
                {position
                  ? position.coordinate[1].toFixed(6) + ', ' + position.coordinate[0].toFixed(6)
                  : 'Check latitude and longitude'}
              </Supporting>
            }
          >
            {moved
              ? 'Manual position'
              : target.source === 'gps'
                ? 'GPS position' + (target.accuracyM != null ? ' · ±' + Math.round(target.accuracyM) + ' m' : '')
                : target.site?.vertex
                  ? 'First mapped vertex · verify before saving'
                  : target.site || original?.siteKey
                    ? 'Linked map feature'
                    : 'Map pin'}
          </ListItem>
          {expanded ? (
            <>
              {!target.site && !original?.siteKey ? (
                <>
                  <Text>Latitude</Text>
                  <Input
                    key={id + '-lat'}
                    id="point-latitude"
                    label="Latitude"
                    initial={input?.latitude ?? target.coordinate[1].toFixed(7)}
                    change={(latitude) =>
                      setInput((prev) => ({ latitude, longitude: prev?.longitude ?? String(target.coordinate[0]) }))
                    }
                    max={24}
                  />
                  <Text>Longitude</Text>
                  <Input
                    key={id + '-lng'}
                    id="point-longitude"
                    label="Longitude"
                    initial={input?.longitude ?? target.coordinate[0].toFixed(7)}
                    change={(longitude) =>
                      setInput((prev) => ({ longitude, latitude: prev?.latitude ?? String(target.coordinate[1]) }))
                    }
                    max={24}
                  />
                  {!position ? (
                    <Text>Use decimal degrees. Latitude must be between −85 and 85, longitude from −180 to 180.</Text>
                  ) : null}
                  {moved ? (
                    <ListItem
                      testID="reset-position"
                      onPress={() => {
                        setInput(undefined)
                        expand(false)
                      }}
                    >
                      Restore original position
                    </ListItem>
                  ) : null}
                </>
              ) : null}
              {position && gridLabel(position.coordinate) ? <Text>{gridLabel(position.coordinate)}</Text> : null}
            </>
          ) : null}
          {issue && preview ? (
            <FieldGroup.SectionFooter>
              <Text>
                {preview?.stations.length
                  ? preview.stations.map((s, k) => `${k === 0 ? '' : 'or '}${describeStation(issue, s)}`).join('\n')
                  : `More than 75 m from ${issue.label}; the designer will place it by hand.`}
              </Text>
            </FieldGroup.SectionFooter>
          ) : null}
        </FieldGroup.Section>
      ) : null}

      {issue ? (
        <FieldGroup.Section title="Answers check">
          <Picker
            accessibilityLabel="Answers check"
            selectedValue={checkId ?? NO_CHECK}
            onValueChange={(value) => {
              haptic.select()
              setCheckId(value === NO_CHECK ? null : value)
            }}
          >
            <Picker.Item label="None (a note)" value={NO_CHECK} />
            {issue.checks.map((c) => (
              <Picker.Item key={c.id} label={`${c.label} ${FIELD_CHECK_KINDS[c.kind].label}`} value={c.id} />
            ))}
          </Picker>
          <FieldGroup.SectionFooter>
            <Text>
              {[
                chosen?.question,
                preview
                  ? preview.joins
                    ? `The designer will read this as answering ${preview.joins.label}${checkId ? '' : ' (named in the note)'}.`
                    : 'The designer will read this as a note that answers no check, and may link it by hand.'
                  : undefined,
              ]
                .filter(Boolean)
                .join('\n')}
            </Text>
          </FieldGroup.SectionFooter>
        </FieldGroup.Section>
      ) : null}

      <FieldGroup.Section title="Category">
        <Picker
          accessibilityLabel="Category"
          selectedValue={category ?? ''}
          onValueChange={(c) => setCategory(categories.find((v) => v === c))}
        >
          <Picker.Item value="" label="Uncategorized" />
          {categories.map((c) => (
            <Picker.Item key={c} value={c} label={c} />
          ))}
        </Picker>
      </FieldGroup.Section>
      <FieldGroup.Section title="Note">
        <TextInput
          testID="note"
          multiline
          numberOfLines={4}
          value={noteField}
          maxLength={NOTE_MAX_CHARS}
          onChangeText={setNote}
          placeholder="What did you observe?"
          accessibilityLabel="Note"
        />
      </FieldGroup.Section>

      <FieldGroup.Section title="Map style">
        <Choice
          label="Map colour"
          value={color ?? ''}
          change={(v) => paint(v || undefined)}
          options={[{ value: '', label: 'Default colour' }, ...palette]}
        />
        {shape?.kind === 'line' ? (
          <Choice
            label="Line style"
            value={arrow ? 'arrow' : 'line'}
            change={(v) => point(v === 'arrow' || undefined)}
            options={[
              { value: 'line', label: 'Line' },
              { value: 'arrow', label: 'Arrow' },
            ]}
          />
        ) : null}
      </FieldGroup.Section>
      {libraryChoice ? (
        <FieldGroup.Section title="Library">
          <Switch
            testID={shape ? (shape.kind === 'track' ? 'library-save-track' : 'library-save-shape') : 'library-save-pin'}
            label="Also save to library"
            value={toLibrary}
            onValueChange={keepInLibrary}
          />
        </FieldGroup.Section>
      ) : null}
      {target ? (
        <Fields
          records={submission?.form.fields.some((q) => q.type === 'related') ? props.records(id) : []}
          key={id}
          forms={props.forms}
          s={submission}
          change={respond}
        />
      ) : null}
      {target?.photoFirst ? null : photoSection}
      {target && !initial ? (
        <FieldGroup.Section>
          <ListItem
            testID="save-next"
            onPress={!draft || saving || formError(submission) ? undefined : () => void save(true)}
          >
            Save &amp; next
          </ListItem>
          <Text>Keep the form and choose a new location. Answers and photos start empty.</Text>
        </FieldGroup.Section>
      ) : null}
    </Sheet>
  )
}
