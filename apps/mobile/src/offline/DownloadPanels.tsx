import { FieldGroup, ListItem, Picker, Text, TextInput, useNativeState } from '@expo/ui'
import { Progress } from '../components/native/Progress'
import { storedMap, archivedLayerCount, offlineLayerSummary, offlineMapSummary } from '../projects/archive'
import { storedDocument } from './storyMedia'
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
import { useDownloadArea } from './BasemapArea'
import { sizePreview } from './estimate'
import { usePackOptions } from './PackOptions'
import { MAX_BYTES, MAX_TILES, firstZoom, canDownloadArea, supportsAreaData, type Detail, type Selection } from './area'

export type DownloadActionProps = Pick<
  Workspace,
  'offline' | 'inField' | 'app' | 'returnOnline' | 'prepare' | 'prepareMap'
>
export function DownloadAction({ w }: { w: DownloadActionProps }) {
  const mode = w.app.id
  return w.offline ? (
    <ListItem leading={<RowIcon name={ROW_ICONS.online} />} onPress={w.returnOnline}>
      Return to online map
    </ListItem>
  ) : (
    <>
      {!w.inField && canDownloadArea(mode) && supportsAreaData(mode) ? (
        <ListItem
          testID="download-data"
          leading={<RowIcon name={ROW_ICONS.update} />}
          onPress={() => w.prepareMap(mode)}
        >
          Download data
        </ListItem>
      ) : null}
      <ListItem
        testID="download-basemap"
        leading={<RowIcon name={ROW_ICONS.place} />}
        onPress={() => w.prepareMap('explorer', true)}
      >
        Download basemap
      </ListItem>
      {!w.inField && supportsAreaData(mode) ? (
        <ListItem testID="download-area" leading={<RowIcon name={ROW_ICONS.offline} />} onPress={w.prepare}>
          Download current area
        </ListItem>
      ) : null}
    </>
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
  const [preview, setPreview] = useState<{
    selection?: Selection
    records?: Dataset['places']
    noView?: boolean
    error?: string
  }>({})
  const [attempt, retry] = useState(0)
  useEffect(() => {
    if (!request) return
    const controller = new AbortController()
    const signal = controller.signal
    async function prepare() {
      if (!request) return
      const view = await currentView()?.catch(() => undefined)
      if (signal.aborted) return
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
  const [useAll, setUseAll] = useState(false)
  const filtered = !!request?.unfiltered && !useAll
  const candidates = request ? (useAll && request.unfiltered ? request.unfiltered : preview.records) : w.areaRecords
  const hasData = !!selection?.places.length || !!candidates?.length
  const kind = request
    ? request.basemapOnly
      ? 'map'
      : 'data'
    : hasData
      ? (choice ?? (selection?.toolName ? 'data' : 'both'))
      : 'map'
  const coverage = useDownloadArea(
    w,
    selection,
    kind,
    preferred,
    request ? candidates : undefined,
    filtered,
    preview.noView,
  )
  useEffect(() => {
    if (!selection) {
      setKind(undefined)
      setUseAll(false)
      setZoom(undefined)
      name.set('')
      setLabel('')
    }
  }, [selection, name])
  // Terrain and conditions go with a basemap: never with data alone or a tool's snapshot.
  const packs = usePackOptions(
    coverage.selection ?? selection,
    !!selection && kind !== 'data' && !selection.toolName && !coverage.incomplete,
  )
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
              <Text>{request.basemapOnly ? 'Preparing basemap…' : 'Checking map records…'}</Text>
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
    (kind === 'map' ? 'Basemap' : w.inField && !request ? 'Field' : mapApp(s.mode).title) +
      ' · ' +
      (s.coverage ?? s.camera.lat.toFixed(3) + ', ' + s.camera.lng.toFixed(3))
  const title = coverage.incomplete ? 'Name this download' : defaultName(s)
  const records = kind === 'map' || coverage.incomplete ? 0 : s.places.length
  const project = s.mode === 'projects' ? storedMap(s.places[0]) : undefined
  const media = s.mode === 'projects' ? storedDocument(s.places[0])?.assets.length : undefined
  const size =
    coverage.incomplete || count > MAX_TILES || (!records && !count)
      ? undefined
      : sizePreview(s.places, kind, coverage.basemapBytes)
  const limit = MAX_BYTES / 1e6 + ' MB'
  const summary = [
    project && records
      ? (s.places[0].facts?.chapters?.length ?? 0) +
        ' chapters · ' +
        archivedLayerCount(project) +
        (archivedLayerCount(project) === 1 ? ' layer' : ' layers')
      : records
        ? records.toLocaleString() + (records === 1 ? ' record' : ' records')
        : '',
    count > MAX_TILES ? 'Over ' + MAX_TILES + ' tiles' : count ? count.toLocaleString() + ' tiles' : '',
  ]
    .filter(Boolean)
    .join(' · ')
  async function download(selected: Selection, detail?: Detail) {
    if (coverage.incomplete || (kind !== 'map' && (!selected.places.length || selected.reason))) return
    w.previewFrame()
    if (
      await start({
        selection: selected,
        name: (label.trim() || defaultName(selected)).slice(0, 100),
        includeData: kind !== 'map',
        zoom: detail,
        pack: detail ? packs.request : undefined,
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
        coverage.incomplete ||
        (size?.records ?? 0) > MAX_BYTES ||
        count > MAX_TILES ||
        !!packs.plan?.problem ||
        (kind !== 'map' && (!records || !!s.reason)),
    },
    content: (
      <>
        <FieldGroup.Section
          title={
            s.mode === 'projects' && s.toolName
              ? s.places[0]?.title
              : request?.basemapOnly
                ? 'Basemap'
                : request
                  ? mapApp(s.mode).title
                  : 'Area name'
          }
        >
          <TextInput
            testID="area-name"
            accessibilityLabel="Download name"
            returnKeyType="done"
            value={name}
            onChangeText={setLabel}
            maxLength={100}
            placeholder={title}
          />
          <FieldGroup.SectionFooter>
            {!coverage.incomplete ? (
              <Text>{[size?.label, summary, s.coverage].filter(Boolean).join(' · ')}</Text>
            ) : null}
            {!coverage.incomplete && request && s.reason ? <Text>{s.reason}</Text> : null}
            {size && size.bytes > MAX_BYTES ? (
              <Text>
                {size.records > MAX_BYTES
                  ? project?.comparison
                    ? 'Both sides exceed the ' +
                      limit +
                      ' limit together. Choose a single map view or save only the story.'
                    : 'Data exceeds the ' + limit + ' limit. Select fewer records.'
                  : 'May exceed the ' + limit + ' limit. Choose less detail or a smaller area.'}
              </Text>
            ) : null}
          </FieldGroup.SectionFooter>
        </FieldGroup.Section>
        {request?.unfiltered ? (
          <FieldGroup.Section title="Records">
            <Picker
              accessibilityLabel="Records"
              selectedValue={useAll ? 'all' : 'filtered'}
              onValueChange={(value) => setUseAll(value === 'all')}
            >
              <Picker.Item label={'Current filters · ' + preview.records?.length.toLocaleString()} value="filtered" />
              <Picker.Item label={'All records · ' + request.unfiltered.length.toLocaleString()} value="all" />
            </Picker>
          </FieldGroup.Section>
        ) : null}
        {request ? coverage.content : null}
        {!coverage.incomplete && !coverage.fixed && !(s.toolName && kind === 'data') ? (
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
        {request ? (
          kind === 'data' ? (
            <FieldGroup.Section>
              {s.note ? <Text>{s.note}</Text> : null}
              <Text>Includes map records and details. Saved basemaps are shared across maps.</Text>
            </FieldGroup.Section>
          ) : null
        ) : (
          <>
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
              {project ? <Text>{offlineLayerSummary(project)}</Text> : null}
              {media ? (
                <Text>
                  {'Up to ' +
                    media +
                    (media === 1 ? ' media file' : ' media files') +
                    ' within the remaining ' +
                    limit +
                    ' budget. Unavailable files stay online.'}
                </Text>
              ) : null}
              <FieldGroup.SectionFooter>
                <Text>
                  {project
                    ? offlineMapSummary(project) + ' Streaming tiles and external links need a connection.'
                    : s.toolName
                      ? 'Includes the selected tool data even outside this view. Snapshots do not update automatically.'
                      : s.reason ||
                        (kind === 'data'
                          ? 'Search and view matching records. Saved basemaps can be reused.'
                          : kind === 'map'
                            ? 'Only the street map and its labels will be saved.'
                            : 'Includes filtered records whose bounds overlap this area. Snapshots do not update automatically.')}
                </Text>
              </FieldGroup.SectionFooter>
            </FieldGroup.Section>
            {coverage.content}
          </>
        )}
        {count ? (
          <FieldGroup.Section title="Basemap detail">
            {coverage.fixed ? (
              <Text>BC overview</Text>
            ) : (
              <Picker selectedValue={zoom} onValueChange={setZoom}>
                <Picker.Item label="Regional" value={9} />
                <Picker.Item label="Overview" value={12} />
                <Picker.Item label="Streets" value={14} />
              </Picker>
            )}
            <FieldGroup.SectionFooter>
              <Text>
                {'Zoom ' +
                  firstZoom(zoom) +
                  '–' +
                  zoom +
                  (!coverage.fixed && zoom !== 14 && preferred === undefined
                    ? ' · Reduced detail to stay within the tile limit.'
                    : '')}
              </Text>
              <Text>{ONLINE_STYLE_CREDIT}</Text>
            </FieldGroup.SectionFooter>
          </FieldGroup.Section>
        ) : null}
        {count ? packs.content : null}
        {count > MAX_TILES ? (
          <FieldGroup.Section>
            <Text>{'Choose less detail or a smaller area to stay within ' + MAX_TILES + ' tiles.'}</Text>
          </FieldGroup.Section>
        ) : null}
      </>
    ),
  }
}
