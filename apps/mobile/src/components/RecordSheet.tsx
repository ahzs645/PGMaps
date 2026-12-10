import * as ImagePicker from 'expo-image-picker'
import { useEffect, useMemo, useState } from 'react'
import { Image, Text, TextInput, View } from 'react-native'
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
import { Button, Chip, Sheet, styles } from './ui'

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
  onSave(observation: PhoneObservation): void
  onCancel(): void
}

/** Records one observation: its place, which check it answers, a note and optionally a photo. */
export function RecordSheet(props: Props) {
  const [id, setId] = useState(props.newId)
  const [checkId, setCheckId] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [photo, setPhoto] = useState<string | undefined>()
  const [error, setError] = useState<string | null>(null)
  const issue = props.issues.find((i) => i.id === props.activeIssueId) ?? null

  useEffect(() => {
    if (props.target) {
      setId(props.newId())
      setCheckId(null)
      setNote('')
      setPhoto(undefined)
      setError(null)
    }
    // A new target is a new observation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.target])

  const draft = useMemo(() => {
    if (!props.target) return null
    try {
      return makeObservation(
        { issueId: issue?.id ?? null, checkId, note, ...props.target, ...(photo ? { photo } : {}) },
        id,
        new Date(),
      )
    } catch {
      return null
    }
  }, [props.target, issue, checkId, note, photo, id])
  const preview = draft ? previewObservation(props.issues, draft) : null

  async function attach(fromCamera: boolean) {
    setError(null)
    try {
      const permission = fromCamera
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync()
      if (!permission.granted) {
        setError(fromCamera ? 'Camera access is off for PGMaps Field.' : 'Photo access is off for PGMaps Field.')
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
  return (
    <Sheet
      visible={!!target}
      title={issue ? `Observation on ${issue.label}` : 'Observation'}
      onClose={() => {
        if (photo) props.discardPhoto(photo)
        props.onCancel()
      }}
      footer={
        <Button
          kind="primary"
          label="Save observation"
          disabled={!draft}
          onPress={() => {
            if (!draft) return
            try {
              // Stamped when saved, not when the sheet opened.
              props.onSave(makeObservation({ ...draft }, id, new Date()))
            } catch (e) {
              setError((e as Error).message)
            }
          }}
          testID="save-observation"
        />
      }
    >
      {target ? (
        <View style={styles.card}>
          <Text style={styles.label}>Place</Text>
          <Text style={styles.body}>
            {target.coordinate[1].toFixed(6)}, {target.coordinate[0].toFixed(6)}
          </Text>
          <Text style={styles.muted}>
            {target.source === 'gps'
              ? `Phone position${target.accuracyM ? `, ±${Math.round(target.accuracyM)} m` : ', accuracy not reported'}`
              : 'Placed on the map by hand'}
          </Text>
          {issue && preview?.stations.length ? (
            preview.stations.map((s, k) => (
              <Text key={k} style={styles.muted}>
                {k === 0 ? '' : 'or '}
                {describeStation(issue, s)}
              </Text>
            ))
          ) : issue ? (
            <Text style={styles.muted}>More than 75 m from {issue.label}; the designer will place it by hand.</Text>
          ) : null}
        </View>
      ) : null}

      {issue ? (
        <View style={styles.card}>
          <Text style={styles.label}>Answers check</Text>
          <View style={styles.row}>
            <Chip label="None (a note)" on={checkId === null} onPress={() => setCheckId(null)} />
            {issue.checks.map((c) => (
              <Chip
                key={c.id}
                label={`${c.label} ${FIELD_CHECK_KINDS[c.kind].label}`}
                on={checkId === c.id}
                onPress={() => setCheckId(c.id)}
              />
            ))}
          </View>
          {checkId ? (
            <Text style={styles.muted}>{issue.checks.find((c) => c.id === checkId)?.question}</Text>
          ) : null}
          {preview ? (
            <Text style={styles.muted}>
              {preview.joins
                ? `The designer will read this as answering ${preview.joins.label}${checkId ? '' : ' (named in the note)'}.`
                : 'The designer will read this as a note that answers no check, and may link it by hand.'}
            </Text>
          ) : null}
        </View>
      ) : (
        <Text style={styles.muted}>No pack is open: this observation will carry no issue or check.</Text>
      )}

      <View style={styles.card}>
        <Text style={styles.label}>Note</Text>
        <TextInput
          style={styles.input}
          multiline
          value={note}
          maxLength={NOTE_MAX_CHARS}
          onChangeText={setNote}
          placeholder="What you found: width, depth, flow, substrate, rock, drainage…"
          accessibilityLabel="Note"
        />
      </View>

      <View style={styles.card}>
        <Text style={styles.label}>Photo</Text>
        {photo ? (
          <>
            <Image source={{ uri: props.photoUri(photo) }} style={{ width: '100%', aspectRatio: 4 / 3, borderRadius: 6 }} resizeMode="cover" />
            <Button
              label="Remove photo"
              kind="danger"
              onPress={() => {
                props.discardPhoto(photo)
                setPhoto(undefined)
              }}
            />
          </>
        ) : (
          <View style={styles.row}>
            <Button label="Take photo" onPress={() => attach(true)} />
            <Button label="Choose photo" onPress={() => attach(false)} />
          </View>
        )}
      </View>

      {error ? <Text style={[styles.body, { color: '#b3261e' }]}>{error}</Text> : null}
    </Sheet>
  )
}
