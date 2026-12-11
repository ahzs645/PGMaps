import * as ImagePicker from 'expo-image-picker'
import { FieldGroup, ListItem, Picker, RNHostView, Text, TextInput, useNativeState } from '@expo/ui'
import { useEffect, useMemo, useState } from 'react'
import { Alert, Image } from 'react-native'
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
  coordinate: Coordinate
  source: PositionSource
  accuracyM?: number
}

interface Props {
  target: RecordTarget | null
  issues: readonly FieldIssue[]
  activeIssueId: string | null
  newId(): string
  /** Copies a picked or taken photo into the app's folder, returning its file name. */
  keepPhoto(uri: string, id: string): Promise<string>
  photoUri(name: string): string
  /** Deletes a photo the sheet kept and will not save. */
  discardPhoto(name: string): void
  onSave(observation: PhoneObservation): Promise<void>
  onCancel(): void
}

/** The picker's value for "answers no check": the platform's picker takes strings, not null. */
const NO_CHECK = ''

/** Records one observation: its place, which check it answers, a note and optionally a photo. */
export function RecordSheet(props: Props) {
  const [saving, setSaving] = useState(false)
  const [id, setId] = useState(props.newId)
  const [checkId, setCheckId] = useState<string | null>(null)
  const [note, setNote] = useState('')
  // The platform's text field keeps its own text; this is the handle that clears it for a new
  // observation. `note` follows it through `onChangeText`.
  const noteField = useNativeState('')
  const [photo, setPhoto] = useState<string | undefined>()
  // A refusal (camera off, a photo that could not be kept) is said in the system's own alert.
  const setError = (message: string | null) => {
    if (!message) return
    haptic.refused()
    Alert.alert('Not done', message)
  }
  const issue = props.issues.find((i) => i.id === props.activeIssueId) ?? null

  useEffect(() => {
    if (props.target) {
      setId(props.newId())
      setCheckId(null)
      setNote('')
      noteField.set('')
      setPhoto(undefined)
    }
    // A new target is a new observation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.target])

  const draft = useMemo(() => {
    if (!props.target) return null
    try {
      return makeObservation({ issueId: issue?.id ?? null, checkId, note, ...props.target, ...(photo ? { photo } : {}) }, id, new Date())
    } catch {
      return null
    }
  }, [props.target, issue, checkId, note, photo, id])
  const preview = draft ? previewObservation(props.issues, draft) : null

  async function attach(fromCamera: boolean) {
    setError(null)
    try {
      // Only the camera is asked for. The system's photo picker hands over the one photo chosen and
      // needs no access to the library: asking first showed "access your photo library?" and, once
      // refused, kept the crew from choosing a photo at all.
      if (fromCamera && !(await ImagePicker.requestCameraPermissionsAsync()).granted) {
        setError('Camera access is off for PGMaps Field.')
        return
      }
      const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.8, exif: false }
      const result = fromCamera ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options)
      if (result.canceled || !result.assets[0]) return
      setPhoto(await props.keepPhoto(result.assets[0].uri, id))
    } catch (e) {
      setError(`The photo could not be attached: ${(e as Error).message}`)
    }
  }

  const target = props.target
  const dirty = !!note.trim() || !!photo
  const discard = () => {
    if (photo) props.discardPhoto(photo)
    props.onCancel()
  }
  const chosen = issue && checkId ? issue.checks.find((c) => c.id === checkId) : undefined
  return (
    <Sheet
      visible={!!target}
      title={issue ? `Observation on ${issue.label}` : 'Observation'}
      full
      // With a note or a photo entered, a drag down does not close the sheet, and Close asks first:
      // a brushed sheet once threw a typed note away with nothing asked.
      locked={dirty || saving}
      onClose={() => {
        if (saving) return
        if (!dirty) return discard()
        Alert.alert('Discard this observation?', 'The note and photo entered here have not been saved.', [
          { text: 'Keep editing', style: 'cancel' },
          { text: 'Discard', style: 'destructive', onPress: discard },
        ])
      }}
      action={{
        label: 'Save',
        disabled: !draft || saving,
        onPress: async () => {
          if (!draft || saving) return
          setSaving(true)
          try {
            // Stamped when saved, not when the sheet opened.
            await props.onSave(makeObservation({ ...draft }, id, new Date()))
          } catch (e) {
            setError((e as Error).message)
          } finally {
            setSaving(false)
          }
        },
      }}
    >
      {target ? (
        <FieldGroup.Section title="Place">
          <ListItem
            leading={<RowIcon name={ROW_ICONS.place} tone="muted" />}
            supportingText={
              <Supporting>
                {target.source === 'gps'
                  ? `Phone position${target.accuracyM ? `, ±${Math.round(target.accuracyM)} m` : ', accuracy not reported'}`
                  : 'Placed on the map by hand'}
              </Supporting>
            }
          >
            {`${target.coordinate[1].toFixed(6)}, ${target.coordinate[0].toFixed(6)}`}
          </ListItem>
          {issue ? (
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
      ) : (
        <FieldGroup.Section>
          <Text>No pack is open: this observation will carry no issue or check.</Text>
        </FieldGroup.Section>
      )}

      <FieldGroup.Section title="Note">
        <TextInput
          testID="note"
          multiline
          numberOfLines={4}
          value={noteField}
          maxLength={NOTE_MAX_CHARS}
          onChangeText={setNote}
          placeholder="What you found: width, depth, flow, substrate, rock, drainage…"
          accessibilityLabel="Note"
        />
      </FieldGroup.Section>

      <FieldGroup.Section title="Photo">
        {photo ? (
          <>
            <RNHostView matchContents>
              <Image source={{ uri: props.photoUri(photo) }} style={{ width: 280, height: 210, borderRadius: 8 }} resizeMode="cover" />
            </RNHostView>
            <DangerButton
              label="Remove photo"
              onPress={() => {
                props.discardPhoto(photo)
                setPhoto(undefined)
              }}
            />
          </>
        ) : (
          <>
            <ListItem onPress={() => attach(true)} leading={<RowIcon name={ROW_ICONS.camera} />}>
              Take photo
            </ListItem>
            <ListItem onPress={() => attach(false)} leading={<RowIcon name={ROW_ICONS.photos} />}>
              Choose photo
            </ListItem>
          </>
        )}
      </FieldGroup.Section>
    </Sheet>
  )
}
