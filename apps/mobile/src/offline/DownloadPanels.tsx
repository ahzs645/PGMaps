import { FieldGroup, ListItem, Picker, Text, TextInput, useNativeState } from '@expo/ui'
import { useEffect, useState } from 'react'
import { mapApp } from '@/lib/mapApps/catalogue'
import { ONLINE_STYLE_CREDIT } from '../basemap/styles'
import { ROW_ICONS, RowIcon } from '../components/native/RowIcon'
import { Supporting } from '../components/native/Supporting'
import type { Workspace } from '../maps/useMapWorkspace'
import { MAX_TILES, planTiles, sizeLabel, type Detail, type Selection } from './area'

export function DownloadAction({ w }: { w: Workspace }) {
  return w.offline ? (
    <ListItem leading={<RowIcon name={ROW_ICONS.online} />} onPress={w.returnOnline}>
      Return to online map
    </ListItem>
  ) : (
    <ListItem testID="download-area" leading={<RowIcon name={ROW_ICONS.update} />} onPress={w.prepare}>
      Download current area
    </ListItem>
  )
}

export function useDownloadForm(w: Workspace) {
  const [choice, setKind] = useState<string>()
  const [zoom, setZoom] = useState<Detail>(14)
  const name = useNativeState('')
  const [label, setLabel] = useState('')
  const selection = w.panel === 'download' ? w.selection : undefined
  useEffect(() => {
    if (!selection) {
      setKind(undefined)
      setZoom(14)
      name.set('')
      setLabel('')
    }
  }, [selection, name])
  if (!selection) return
  const s: Selection = selection
  const kind = s.places.length ? (choice ?? (s.toolName ? 'data' : 'both')) : 'map'
  const { start, progress, cancel } = w.downloads
  const title =
    s.toolName ??
    (w.inField ? 'Field' : mapApp(s.mode).title) + ' · ' + s.camera.lat.toFixed(3) + ', ' + s.camera.lng.toFixed(3)
  const count = kind === 'data' ? 0 : planTiles(s.bounds, zoom).count
  const records = kind === 'map' ? 0 : s.places.length
  const summary = [
    records ? records.toLocaleString() + (records === 1 ? ' record' : ' records') : '',
    count ? count.toLocaleString() + ' tiles' : '',
  ]
    .filter(Boolean)
    .join(' · ')
  async function download() {
    if (
      await start({
        selection: s,
        name: label.trim().slice(0, 100) || title,
        includeData: kind !== 'map',
        zoom: kind === 'data' ? undefined : zoom,
      })
    )
      w.setPanel('downloads')
  }
  if (progress)
    return {
      action: undefined,
      content: (
        <FieldGroup.Section title="Downloading">
          <Text>
            {progress.total
              ? progress.done + ' of ' + progress.total + ' tiles · ' + sizeLabel(progress.bytes)
              : 'Preparing files…'}
          </Text>
          <ListItem onPress={cancel}>Cancel download</ListItem>
        </FieldGroup.Section>
      ),
    }
  return {
    action: { label: 'Download', onPress: download, disabled: count > MAX_TILES },
    content: (
      <>
        <FieldGroup.Section title="Area name">
          <TextInput
            testID="area-name"
            accessibilityLabel="Area name"
            returnKeyType="done"
            value={name}
            onChangeText={setLabel}
            maxLength={100}
            placeholder={title}
          />
          <FieldGroup.SectionFooter>
            <Text>
              {summary +
                ' · 40 MB limit.' +
                (s.toolName ? ' Optional basemap covers the current view only.' : ' Uses the current map view.')}
            </Text>
          </FieldGroup.SectionFooter>
        </FieldGroup.Section>
        <FieldGroup.Section title="Include">
          {s.places.length ? (
            <Picker selectedValue={kind} onValueChange={setKind}>
              <Picker.Item label="Data and basemap" value="both" />
              <Picker.Item label="Data only" value="data" />
              {!s.toolName ? <Picker.Item label="Basemap only" value="map" /> : null}
            </Picker>
          ) : (
            <Text>Basemap only</Text>
          )}
          {kind !== 'map' && s.note ? <Text>{s.note}</Text> : null}
          <FieldGroup.SectionFooter>
            <Text>
              {s.toolName
                ? 'Includes the selected tool data even outside this view. Snapshots do not update automatically.'
                : s.reason ||
                  (kind === 'data'
                    ? 'Search and view matching records on a plain background.'
                    : kind === 'map'
                      ? 'Only the street map and its labels will be saved.'
                      : 'Includes filtered records whose bounds overlap this area. Snapshots do not update automatically.')}
            </Text>
          </FieldGroup.SectionFooter>
        </FieldGroup.Section>
        {count ? (
          <FieldGroup.Section title="Basemap detail">
            <Picker selectedValue={zoom} onValueChange={setZoom}>
              <Picker.Item label="Overview" value={12} />
              <Picker.Item label="Streets" value={14} />
            </Picker>
            <FieldGroup.SectionFooter>
              <Text>{ONLINE_STYLE_CREDIT}</Text>
            </FieldGroup.SectionFooter>
          </FieldGroup.Section>
        ) : null}
        <FieldGroup.Section>
          {count > MAX_TILES ? (
            <Text>{'Choose Overview or zoom in to stay within ' + MAX_TILES + ' tiles.'}</Text>
          ) : null}
          <ListItem onPress={() => w.setPanel(null)}>Adjust area on map</ListItem>
        </FieldGroup.Section>
      </>
    ),
  }
}
