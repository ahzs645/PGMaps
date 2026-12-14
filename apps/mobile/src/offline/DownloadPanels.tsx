import { FieldGroup, ListItem, Picker, Text, TextInput, useNativeState } from '@expo/ui'
import { Progress } from '../components/native/Progress'
import { storedMap } from '../projects/archive'
import { downloadStatus } from './progress'
import { useEffect, useState } from 'react'
import { DownloadFrame } from './DownloadFrame'
import { readDataset, type Dataset } from '../maps/datasets'
import { catalogueSelection } from './catalogue'
import { mapApp } from '@/lib/mapApps/catalogue'
import { ONLINE_STYLE_CREDIT } from '../basemap/styles'
import { ROW_ICONS, RowIcon } from '../components/native/RowIcon'
import { Supporting } from '../components/native/Supporting'
import type { Workspace } from '../maps/useMapWorkspace'
import { useBasemapArea } from './BasemapArea'
import { sizePreview } from './estimate'
import { MAX_BYTES, MAX_TILES, canDownloadArea, sizeLabel, type Detail, type Selection } from './area'

export type DownloadActionProps = Pick<Workspace, 'offline' | 'inField' | 'app' | 'returnOnline' | 'prepare'>
export function DownloadAction({ w }: { w: DownloadActionProps }) {
  if (!w.inField && !w.offline && !canDownloadArea(w.app.id)) return null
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

export function TransferStatus({ w, name }: { w: Workspace; name?: string }) {
  const { progress, cancel, pause, resumable } = w.downloads
  if (!progress) return null
  const status = downloadStatus(progress)
  return (
    <FieldGroup.Section title={status.title}>
      <ListItem
        leading={<RowIcon name={ROW_ICONS.offline} />}
        supportingText={<Supporting>{status.detail}</Supporting>}
      >
        {name || 'Saving area'}
      </ListItem>
      <Progress value={status.fraction} />
      {resumable ? (
        <ListItem
          testID="pause-download"
          onPress={() => {
            pause()
            w.setPanel('downloads')
          }}
        >
          Pause download
        </ListItem>
      ) : null}
      <ListItem onPress={cancel}>Cancel download</ListItem>
    </FieldGroup.Section>
  )
}

function useCataloguePreview({ catalogueRequest: request, toolInputs: { currentView } }: Workspace) {
  const [preview, setPreview] = useState<{ selection?: Selection; records?: Dataset['places']; error?: string }>({})
  const [attempt, retry] = useState(0)
  useEffect(() => {
    if (!request) return
    const controller = new AbortController()
    const signal = controller.signal
    async function prepare() {
      if (!request) return
      const view = await currentView()
      if (!view || signal.aborted) throw Error('Wait for the map to open.')
      return catalogueSelection(view, request, signal, readDataset)
    }
    void prepare().then(
      (ready) => {
        if (!signal.aborted && ready) setPreview(ready)
      },
      (error) => {
        if (!signal.aborted) setPreview({ error: error instanceof Error ? error.message : 'Could not read map data.' })
      },
    )
    return () => {
      controller.abort()
      setPreview({})
    }
  }, [request, currentView, attempt])
  return { ...preview, retry: () => retry((n) => n + 1) }
}

export function useDownloadForm(w: Workspace) {
  const preview = useCataloguePreview(w)
  const request = w.catalogueRequest
  const [choice, setKind] = useState<string>()
  const [preferred, setZoom] = useState<Detail>()
  const name = useNativeState('')
  const [label, setLabel] = useState('')
  const selection = request ? preview.selection : w.panel === 'download' ? w.selection : undefined
  const candidates = request ? preview.records : w.areaRecords
  const hasData = !!selection?.places.length || !!candidates?.length
  const kind = hasData ? (choice ?? (selection?.toolName ? 'data' : 'both')) : 'map'
  const coverage = useBasemapArea(w, selection, kind, preferred)
  useEffect(() => {
    if (!selection) {
      setKind(undefined)
      setZoom(undefined)
      name.set('')
      setLabel('')
    }
  }, [selection, name])
  if (request && !selection)
    return {
      action: undefined,
      content: (
        <FieldGroup.Section title={mapApp(request.mode).title}>
          {preview.error ? (
            <>
              <Text>{preview.error}</Text>
              <ListItem onPress={preview.retry}>Try again</ListItem>
            </>
          ) : (
            <>
              <Text>Checking the current area…</Text>
              <Progress />
            </>
          )}
        </FieldGroup.Section>
      ),
    }
  if (!selection) return
  const s: Selection = coverage.selection ?? selection
  const { zoom = 14, count = 0 } = coverage
  const { start, progress } = w.downloads
  const defaultName = (s: Selection) =>
    s.toolName ??
    (w.inField && !request ? 'Field' : mapApp(s.mode).title) +
      ' · ' +
      (s.coverage ?? s.camera.lat.toFixed(3) + ', ' + s.camera.lng.toFixed(3))
  const title = defaultName(s)
  const records = kind === 'map' ? 0 : s.places.length
  const project = s.mode === 'projects' ? storedMap(s.places[0]) : undefined
  const size =
    coverage.incomplete || count > MAX_TILES || (!records && !count)
      ? undefined
      : sizePreview(s.places, kind, coverage.basemapBytes)
  const limit = MAX_BYTES / 1e6 + ' MB'
  const summary = [
    project && records
      ? (s.places[0].facts?.chapters?.length ?? 0) +
        ' chapters · ' +
        project.frame.layers.length +
        (project.frame.layers.length === 1 ? ' layer' : ' layers')
      : records
        ? records.toLocaleString() + (records === 1 ? ' record' : ' records')
        : '',
    count > MAX_TILES ? 'Over ' + MAX_TILES + ' tiles' : count ? count.toLocaleString() + ' tiles' : '',
  ]
    .filter(Boolean)
    .join(' · ')
  async function download(selected: Selection, detail?: Detail) {
    w.previewFrame()
    if (
      await start({
        selection: selected,
        name: (label.trim() || defaultName(selected)).slice(0, 100),
        includeData: kind !== 'map',
        zoom: detail,
      })
    )
      w.setPanel('downloads')
  }
  if (progress) return { action: undefined, content: <TransferStatus w={w} name={w.downloads.jobName} /> }
  return {
    frame: w.framing ? (
      <DownloadFrame
        workspace={w}
        source={w.framing}
        records={candidates}
        kind={kind}
        preferred={preferred}
        download={download}
      />
    ) : undefined,
    action: {
      label: 'Download',
      onPress: () => download(s, kind === 'data' ? undefined : zoom),
      disabled:
        coverage.incomplete || (size?.records ?? 0) > MAX_BYTES || count > MAX_TILES || (kind !== 'map' && !records),
    },
    content: (
      <>
        <FieldGroup.Section
          title={
            s.mode === 'projects' && s.toolName ? s.places[0]?.title : request ? mapApp(s.mode).title : 'Area name'
          }
        >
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
            <Text>{[size?.label, summary, s.coverage].filter(Boolean).join(' · ')}</Text>
            {size && size.bytes > MAX_BYTES ? (
              <Text>
                {size.records > MAX_BYTES
                  ? 'Data exceeds the ' + limit + ' limit. Select fewer records.'
                  : 'May exceed the ' + limit + ' limit. Choose less detail or a smaller area.'}
              </Text>
            ) : null}
          </FieldGroup.SectionFooter>
        </FieldGroup.Section>
        {!coverage.incomplete && !(s.toolName && kind === 'data') ? (
          <FieldGroup.Section>
            <ListItem
              testID="preview-download"
              leading={<RowIcon name={ROW_ICONS.place} />}
              onPress={() => w.previewFrame(s)}
            >
              {s.polygon ? 'Preview boundary on map' : 'Adjust area on map'}
            </ListItem>
          </FieldGroup.Section>
        ) : null}
        <FieldGroup.Section title="Include">
          {hasData ? (
            <Picker selectedValue={kind} onValueChange={setKind}>
              <Picker.Item label="Data and basemap" value="both" />
              <Picker.Item label="Data only" value="data" />
              {!s.toolName ? <Picker.Item label="Basemap only" value="map" /> : null}
            </Picker>
          ) : (
            <Text>Basemap only</Text>
          )}
          {project ? (
            <ListItem
              leading={<RowIcon name={ROW_ICONS.place} />}
              supportingText={
                <Supporting>
                  {kind === 'data'
                    ? 'Interactive layers on a plain background'
                    : 'Interactive layers with streets and labels'}
                </Supporting>
              }
            >
              {project.title}
            </ListItem>
          ) : kind !== 'map' && s.note ? (
            <Text>{s.note}</Text>
          ) : null}
          <FieldGroup.SectionFooter>
            <Text>
              {project
                ? 'Saved copies stay as downloaded. Media and streaming tiles need a connection.'
                : s.toolName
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
        {coverage.content}
        {count ? (
          <FieldGroup.Section title="Basemap detail">
            <Picker selectedValue={zoom} onValueChange={setZoom}>
              <Picker.Item label="Regional" value={9} />
              <Picker.Item label="Overview" value={12} />
              <Picker.Item label="Streets" value={14} />
            </Picker>
            <FieldGroup.SectionFooter>
              <Text>
                {'Zoom 6–' +
                  zoom +
                  (zoom !== 14 && preferred === undefined ? ' · Reduced detail to stay within the tile limit.' : '')}
              </Text>
              <Text>{ONLINE_STYLE_CREDIT}</Text>
            </FieldGroup.SectionFooter>
          </FieldGroup.Section>
        ) : null}
        {count > MAX_TILES ? (
          <FieldGroup.Section>
            <Text>{'Choose less detail or a smaller area to stay within ' + MAX_TILES + ' tiles.'}</Text>
          </FieldGroup.Section>
        ) : null}
      </>
    ),
  }
}
