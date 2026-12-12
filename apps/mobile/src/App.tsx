import { FieldLibrary, shareMap, useIncomingFieldLink } from './field/FieldLibrary'
import type { MapCamera } from '@/lib/mapApps/links'
import { useSheetLibrary } from './field/useSheetLibrary'
import { SurveyTools, useSurvey, surveyHint } from './field/SurveyTools'
import { noteBounds } from '@/lib/fieldNotes/notebook'
import { OfflineProject } from './field/OfflineProject'
import { projectMapStyle } from './field/projectMapFiles'
import { newAssets } from '@/lib/fieldNotes/project'
import { TeamFiles } from './field/TeamFiles'
import { shareNotes, openNotes, shareGpx } from './field/exchange'
import type { PhoneObservation } from './observations/model'
import { validSurvey, surveyId, type Survey } from './field/survey'
import { boundsOf, onSheet } from './field/sheets'
import { randomUUID } from 'expo-crypto'
import * as DocumentPicker from 'expo-document-picker'
import * as Sharing from 'expo-sharing'
import { StatusBar } from 'expo-status-bar'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Alert, ActivityIndicator, StyleSheet, Text, useColorScheme, View } from 'react-native'
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context'
import type { Coordinate } from '@/pages/dev-forestry-roads/types'
import { cableLayoutNative } from '../modules/cable-layout'
import { onlineStyleUrl, pmtilesStyle } from './basemap/styles'
import { cableLayoutSelfCheck } from './cableLayout/selfCheck'
import { FieldMap, type FieldMapHandle } from './components/FieldMap'
import { ObservationsSheet } from './components/ObservationsSheet'
import { PacksSheet } from './components/PacksSheet'
import { RecordSheet, type RecordTarget } from './components/RecordSheet'
import { haptic } from './components/haptics'
import { ActionButton, Notice, PackBar, PositionLine, RoundButton } from './components/MapChrome'
import { useTheme } from './components/theme'
import { useTracking } from './location/Tracking'
import { useLocation } from './location/useLocation'
import { exportFileName, observationsKml } from './observations/exportKml'
import { observationsKmz } from './observations/kmz'
import { issueBounds } from './pack/mapFeatures'
import { kmzDocument } from './shared/roadDesigner'
import {
  addBasemap,
  basemapUri,
  deleteBasemap,
  deletePhoto,
  photoBytes,
  photoUri,
  readPicked,
  writeExport,
} from './storage/expoStorage'
import { withObservation, withoutObservation, withoutPack, withPack } from './storage/state'
import { MapNavigation } from './components/native/MapNavigation'
import { useMapWorkspace } from './maps/useMapWorkspace'
import { areaStyle } from './offline/files'
import { MapKey } from './maps/Legend'
import { MapPanels } from './maps/MapPanels'
import { useAppStore } from './storage/useAppStore'
import { useAppUpdates } from './updates/useAppUpdates'

export default function App() {
  useCableLayoutSelfCheck()
  return (
    <SafeAreaProvider>
      <StatusBar style="auto" />
      <MapWorkspace />
    </SafeAreaProvider>
  )
}

/**
 * In a development build that holds the native cable-layout module, checks it against the
 * WebAssembly's reply (`cableLayout/selfCheck.ts`) once and logs pass or fail. A build without the
 * module (one that excludes it from autolinking) logs nothing. Field review is the app's job: there
 * is no cable screen, and a release build runs nothing.
 */
function useCableLayoutSelfCheck() {
  useEffect(() => {
    if (!__DEV__ || !cableLayoutNative) return
    void cableLayoutSelfCheck(cableLayoutNative).then((r) =>
      console.log(r.pass ? 'Cable layout self-check: pass' : `Cable layout self-check: FAIL. ${r.failures.join(' ')}`),
    )
  }, [])
}

function MapWorkspace() {
  const { state, packs, update, notice, setNotice, flush } = useAppStore()
  const updates = useAppUpdates(flush)
  const phone = useLocation()
  const tracking = useTracking(update)
  const location = tracking.endpoint
    ? { status: tracking.fix ? 'watching' : 'unavailable', message: tracking.status, fix: tracking.fix }
    : phone
  const tools = useSurvey(location.fix, state, update)
  const { draft } = tools
  const map = useRef<FieldMapHandle>(null)
  const [placing, setPlacing] = useState(false)
  const [target, setTarget] = useState<RecordTarget | null>(null)
  const [photoPoint, markPhotoPoint] = useState<Coordinate | null>(null)
  const [project, setProject] = useState(newAssets)
  const [sheet, setSheet] = useState<'packs' | 'observations' | 'measure' | null>(null)
  const [busy, setBusy] = useState(false)
  const theme = useTheme()
  const dark = useColorScheme() === 'dark'

  const issues = useMemo(() => packs.packs.map((p) => p.issue), [packs])
  const active = issues.find((i) => i.id === state?.activeIssueId) ?? null

  const library = useSheetLibrary(state, update, map, () => setSheet(null))
  const pdf = library.active
  const workspace = useMapWorkspace({
    map,
    state,
    update,
    position: location.fix ? { lat: location.fix.lat, lng: location.fix.lon } : undefined,
    fieldBusy: !!(target || sheet || busy || library.importing || placing || draft),
    onField: () => {
      const b = pdf ? boundsOf(pdf.corners) : issueBounds(active)
      if (b) map.current?.fit(b)
    },
  })
  const { inField } = workspace
  const projectMap = inField ? project.maps?.[project.activeMap ?? -1] : undefined
  const mapCentre = workspace.resultCenter()
  function locateGround([lng, lat]: Coordinate) {
    markPhotoPoint([lng, lat])
    map.current?.centre(lng, lat)
    setNotice('Ring marks the estimated ground point. Tap the map to clear it.')
  }
  function showShared(camera: MapCamera) {
    markPhotoPoint(null)
    setSheet(null)
    workspace.openShared(camera)
  }
  useIncomingFieldLink(
    !!state &&
      !sheet &&
      !busy &&
      !target &&
      !draft &&
      !placing &&
      !workspace.panel &&
      !library.importing &&
      !workspace.downloads.progress,
    update,
    showShared,
  )
  const controlsHidden = !!(sheet || target || workspace.panel)

  const mapStyle = useMemo(() => {
    if (projectMap) return projectMapStyle(projectMap, dark)
    if (workspace.offline) return { style: areaStyle(workspace.offline, dark), labels: !!workspace.offline.tiles }
    if (inField && library.style) return { style: library.style, labels: false }
    if (state?.basemap.kind === 'pmtiles') {
      const chosen = state.basemap
      const entry = state.basemaps.find((b) => b.file === chosen.file)
      try {
        if (entry) return { style: pmtilesStyle(basemapUri(entry.file), entry.tileType), labels: false }
      } catch {
        // falls through to the online map, and the basemap row says the archive cannot be drawn
      }
    }
    return { style: onlineStyleUrl(dark), labels: true }
  }, [projectMap, state?.basemap, state?.basemaps, workspace.offline, dark, inField, library.style])

  const run = async (job: () => Promise<void>) => {
    setBusy(true)
    try {
      await job()
    } catch (error) {
      haptic.refused()
      setNotice((error as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const openPack = () =>
    run(async () => {
      const picked = await DocumentPicker.getDocumentAsync({
        type: [
          'application/vnd.google-earth.kml+xml',
          'application/vnd.google-earth.kmz',
          'application/xml',
          'text/xml',
          '*/*',
        ],
        copyToCacheDirectory: true,
        multiple: false,
      })
      if (picked.canceled || !picked.assets[0]) return
      const asset = picked.assets[0]
      const read = await readPicked(asset.uri)
      const kml = read.text ?? (await kmzDocument(read.bytes!))
      const opened: { result?: ReturnType<typeof withPack> } = {}
      await update((s) => {
        opened.result = withPack(s, asset.name, kml, new Date())
        return opened.result.state
      })
      const { pack, replaced } = opened.result!
      haptic.done()
      setNotice(
        replaced
          ? `${pack.issue.label} was already open; it now reads from ${asset.name}.`
          : `Opened ${pack.issue.label}.`,
      )
      setSheet(null)
      const bounds = issueBounds(pack.issue)
      if (bounds) setTimeout(() => map.current?.fit(bounds), 300)
    })

  const addArchive = () =>
    run(async () => {
      const picked = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true, multiple: false })
      if (picked.canceled || !picked.assets[0]) return
      const { file, header } = await addBasemap(picked.assets[0].uri, picked.assets[0].name)
      await update((s) => ({
        ...s,
        activeArea: undefined,
        basemaps: [
          ...s.basemaps.filter((b) => b.file !== file),
          { file, tileType: header.tileType, addedAt: new Date().toISOString() },
        ],
        basemap: { kind: 'pmtiles', file, tileType: header.tileType },
      }))
      map.current?.fit(header.bounds)
    })

  const share = (kind: 'kml' | 'kmz') =>
    run(async () => {
      if (!state) return
      const now = new Date()
      const kml = observationsKml({ observations: state.observations, issues, exportedAt: now.toISOString() })
      const base = exportFileName(state.observations, issues, now)
      let uri: string
      let file: string
      if (kind === 'kmz') {
        const photos = await Promise.all(
          state.observations
            .filter((o) => o.photo)
            .map(async (o) => ({ name: o.photo!, bytes: await photoBytes(o.photo!) })),
        )
        file = `${base}.kmz`
        uri = await writeExport(file, await observationsKmz(kml, photos))
      } else {
        file = `${base}.kml`
        uri = await writeExport(file, kml)
      }
      if (!(await Sharing.isAvailableAsync())) throw Error('Sharing is not available on this phone.')
      await Sharing.shareAsync(uri, {
        mimeType: kind === 'kmz' ? 'application/vnd.google-earth.kmz' : 'application/vnd.google-earth.kml+xml',
        UTI: kind === 'kmz' ? 'com.google.earth.kmz' : 'com.google.earth.kml',
        dialogTitle: 'Share field observations',
      })
      await update((s) => ({ ...s, lastExport: { at: now.toISOString(), count: s.observations.length, file } }))
    })

  const tryEdit = async (edit: Parameters<typeof update>[0], done?: () => void) => {
    try {
      await update(edit)
      done?.()
    } catch (error) {
      haptic.refused()
      setNotice((error as Error).message)
    }
  }

  const onMapPress = (coordinate: Coordinate) => {
    if (photoPoint) {
      markPhotoPoint(null)
      setNotice(null)
    }
    if (draft) return tools.add([coordinate[0], coordinate[1]])
    if (!placing) return
    setPlacing(false)
    setTarget({ coordinate, source: 'map' })
  }

  if (!state)
    return (
      <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
        {notice ? <Text style={{ padding: 24, color: theme.label }}>{notice}</Text> : <ActivityIndicator />}
      </View>
    )

  function editItem(item: PhoneObservation | Survey) {
    setSheet(null)
    setTarget(
      'kind' in item
        ? { survey: item, coordinate: item.points[0], source: 'map' }
        : { observation: item, coordinate: item.coordinate, source: item.source, accuracyM: item.accuracyM },
    )
  }
  const exchange = async (job: () => Promise<void>) => {
    setBusy(true)
    try {
      await job()
    } catch (e) {
      Alert.alert('Field notes', (e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const fix = location.fix
  return (
    <View style={{ flex: 1 }}>
      <FieldMap
        ref={map}
        workspace={workspace}
        mapStyle={mapStyle.style}
        labels={mapStyle.labels}
        issues={inField ? issues : []}
        activeIssueId={state.activeIssueId}
        observations={inField ? state.observations : []}
        fix={fix}
        draft={inField ? draft : undefined}
        activeVertex={tools.vertex}
        surveys={
          inField ? (draft ? state.surveys?.filter((s) => surveyId(s) !== surveyId(draft)) : state.surveys) : undefined
        }
        pending={target?.survey ? null : (target?.coordinate ?? (inField && !draft && !placing ? photoPoint : null))}
        onNote={
          inField && !draft && !placing && !target && !sheet
            ? (id) => {
                const item =
                  state.observations.find((o) => o.id === id) ?? state.surveys?.find((s) => surveyId(s) === id)
                if (item) editItem(item)
              }
            : undefined
        }
        initialBounds={pdf ? boundsOf(pdf.corners) : issueBounds(active)}
        onPress={onMapPress}
      />
      <SafeAreaView edges={['top']} style={ui.top} pointerEvents="box-none">
        {inField ? (
          <PackBar
            title={
              projectMap
                ? projectMap.name
                : active
                  ? `${active.label} · ${active.roadName || 'Unnamed road'}`
                  : pdf
                    ? pdf.name
                    : 'Field maps and packs'
            }
            subtitle={
              projectMap
                ? 'Project · ' +
                  (projectMap.kind === 'streets' ? 'Offline streets' : 'PDF page ' + projectMap.registration.page) +
                  ' · Tap for maps'
                : workspace.offline
                  ? 'Offline · ' + workspace.offline.name
                  : pdf
                    ? (fix && !onSheet(pdf, [fix.lon, fix.lat]) ? 'GPS outside sheet' : 'Offline PDF') +
                      ' · ' +
                      (active ? pdf.name + ' · ' : '') +
                      'Page ' +
                      pdf.page +
                      ' · Tap for maps'
                    : active
                      ? `Rev ${active.revision || '—'} · ${active.checks.length} checks · tap for packs and basemaps`
                      : 'Open a PDF map, field pack or offline basemap'
            }
            onPress={() => {
              if (!draft) setSheet(projectMap ? 'observations' : 'packs')
            }}
          />
        ) : (
          <PackBar
            title={workspace.offline?.name ?? workspace.app.title}
            subtitle={workspace.status}
            onPress={() => workspace.setPanel('results')}
          />
        )}
        <MapKey w={workspace} />
        {workspace.outside ? <Notice text="Outside the downloaded area. Tap the viewfinder to return." /> : null}
        {!inField && workspace.previous ? (
          <Notice
            text={
              'Still showing ' + workspace.previous + '. ' + (workspace.error || 'Loading ' + workspace.app.title + '…')
            }
          />
        ) : null}
        {!inField && workspace.error && !workspace.previous ? <Notice text={workspace.error} /> : null}
        {notice ? <Notice text={notice} onDismiss={() => setNotice(null)} /> : null}
        {placing ? <Notice text="Tap the map where the observation is." /> : null}
      </SafeAreaView>

      {/* A sheet covers the foot of the map; its glass would show the actions through it. */}
      <SafeAreaView
        edges={placing || draft ? ['bottom'] : []}
        style={[ui.bottom, controlsHidden && ui.hidden]}
        pointerEvents={controlsHidden ? 'none' : 'box-none'}
      >
        <View style={ui.cameraButtons} pointerEvents="box-none">
          {!inField
            ? workspace.tools?.map((tool) =>
                tool.shortcut ? (
                  <RoundButton
                    key={tool.id}
                    symbol={tool.shortcut}
                    label={tool.title}
                    onPress={() => workspace.openTool(tool)}
                  />
                ) : null,
              )
            : null}
          {workspace.offline ? (
            <RoundButton symbol="area" label="Return to downloaded area" onPress={workspace.recenter} />
          ) : null}
          {inField && !placing && !draft ? (
            <RoundButton symbol="measure" label="Measurements" onPress={() => setSheet('measure')} />
          ) : null}
          {inField && !projectMap && pdf ? (
            <RoundButton symbol="area" label="Fit PDF map" onPress={() => map.current?.fit(boundsOf(pdf.corners))} />
          ) : null}
          {inField && active ? (
            <RoundButton
              symbol="fit"
              label="Fit road"
              onPress={() => {
                const b = issueBounds(active)
                if (b) map.current?.fit(b)
              }}
            />
          ) : null}
          {fix ? (
            <RoundButton symbol="centre" label="Centre on me" onPress={() => map.current?.centre(fix.lon, fix.lat)} />
          ) : null}
        </View>
        {inField && draft ? (
          <>
            <PositionLine
              text={
                tools.vertex !== undefined
                  ? 'Tap to move vertex ' + (tools.vertex + 1) + ' of ' + draft.points.length
                  : (tools.error ?? surveyHint(draft, tools.recording))
              }
            />
            <View style={ui.actions}>
              <ActionButton
                symbol="save"
                primary
                label="Next"
                testID="save-survey"
                disabled={!validSurvey(draft) || !!tools.error}
                onPress={() => {
                  tools.pause()
                  editItem(draft)
                }}
              />
              {draft.kind !== 'track' ? (
                <>
                  <ActionButton
                    symbol="place"
                    label={tools.vertex !== undefined ? 'Cycle' : 'Edit'}
                    disabled={!draft.points.length}
                    onPress={tools.next}
                  />
                  <ActionButton
                    symbol="undo"
                    label={tools.vertex === undefined ? 'Undo' : 'Remove'}
                    disabled={!draft.points.length}
                    onPress={tools.vertex === undefined ? tools.undo : tools.removeVertex}
                  />
                </>
              ) : null}
              <ActionButton symbol="cancel" label="Cancel" onPress={tools.cancel} />
            </View>
          </>
        ) : inField ? (
          <>
            <PositionLine
              text={
                tracking.session
                  ? (tracking.session.stopped
                      ? 'Review stopped track'
                      : 'Recording GPS · ' + tracking.session.count + ' fixes') + ' · Measurements'
                  : fix
                    ? `${tracking.endpoint ? 'GNSS' : 'You'}: ${fix.lat.toFixed(5)}, ${fix.lon.toFixed(5)}${fix.accuracyM ? ` ±${Math.round(fix.accuracyM)} m` : ''}`
                    : (location.message ??
                      (location.status === 'asking' ? 'Finding your position…' : 'Waiting for a position fix…'))
              }
            />
            <View style={ui.actions}>
              <ActionButton
                primary
                symbol="record"
                label="Record here"
                disabled={!fix}
                onPress={() =>
                  fix &&
                  setTarget({
                    coordinate: [fix.lon, fix.lat],
                    source: 'gps',
                    ...(fix.accuracyM ? { accuracyM: fix.accuracyM } : {}),
                  })
                }
                testID="record-here"
              />
              <ActionButton
                symbol={placing ? 'cancel' : 'place'}
                label={placing ? 'Cancel' : 'Place'}
                onPress={() => setPlacing((p) => !p)}
                testID="place-on-map"
              />
              <ActionButton
                symbol="list"
                label="Notes"
                count={state.observations.length + (state.surveys?.length ?? 0)}
                onPress={() => setSheet('observations')}
                testID="list"
              />
            </View>
          </>
        ) : null}
        {!placing && !draft ? <MapNavigation selected={workspace.tab} onSelect={workspace.navigate} /> : null}
      </SafeAreaView>

      <MapPanels workspace={workspace} />
      <SurveyTools
        tools={tools}
        tracking={tracking}
        visible={sheet === 'measure'}
        close={() => setSheet(null)}
        items={state.surveys ?? []}
        canTrack={location.status === 'watching'}
        fit={(bounds) => map.current?.fit(bounds)}
      />
      <RecordSheet
        fix={fix}
        scene={project.scene}
        centre={mapCentre ? [mapCentre.lng, mapCentre.lat] : undefined}
        onLocate={locateGround}
        polygons={(state.surveys ?? []).filter((s) => s.kind === 'polygon').map((s) => s.points)}
        forms={state.forms ?? []}
        target={target}
        issues={issues}
        activeIssueId={state.activeIssueId}
        newId={randomUUID}
        onSaveShape={async (shape) => {
          await update((s) => ({
            ...s,
            surveys: [shape, ...(s.surveys ?? []).filter((i) => surveyId(i) !== surveyId(shape))],
          }))
          tools.finish()
          haptic.done()
          setTarget(null)
        }}
        discardPhoto={deletePhoto}
        onCancel={() => setTarget(null)}
        onSave={async (o) => {
          await update((s) =>
            target?.observation
              ? { ...s, observations: s.observations.map((v) => (v.id === o.id ? o : v)) }
              : withObservation(s, o),
          )
          haptic.done()
          setTarget(null)
        }}
      />
      <ObservationsSheet
        library={
          <>
            <FieldLibrary forms={state.forms ?? []} update={update} show={showShared} />
            <OfflineProject
              state={state}
              assets={project}
              set={setProject}
              camera={workspace.resultCenter}
              show={showShared}
              onLocate={(p) => {
                setSheet(null)
                locateGround(p)
              }}
              update={update}
              busy={busy}
              run={exchange}
            />
            <TeamFiles state={state} update={update} busy={busy} run={exchange} />
          </>
        }
        onGpx={() => void exchange(() => shareGpx(state))}
        onLink={(id) => shareMap(state, workspace.resultCenter(), id)}
        visible={sheet === 'observations'}
        observations={state.observations}
        issues={issues}
        lastExport={state.lastExport}
        busy={busy}
        photoUri={photoUri}
        surveys={state.surveys ?? []}
        onEdit={editItem}
        onGeometry={(s) => {
          setSheet(null)
          map.current?.fit(boundsOf(s.points))
          tools.edit(s)
        }}
        onShowShape={(s) => {
          setSheet(null)
          map.current?.fit(boundsOf(s.points))
        }}
        onRemoveShape={tools.remove}
        onOpen={() =>
          void exchange(async () => {
            const notes = await openNotes(state, update)
            if (!notes) return
            setSheet(null)
            const bounds = noteBounds(notes)
            if (bounds[0] === bounds[2] && bounds[1] === bounds[3]) map.current?.centre(bounds[0], bounds[1])
            else map.current?.fit(bounds)
            setNotice(`Opened ${notes.length} field ${notes.length === 1 ? 'note' : 'notes'}. Tap Notes to see all.`)
          })
        }
        onExport={(id) =>
          Alert.alert(
            id ? 'Share this item?' : 'Share all field notes?',
            'The editable GeoJSON includes exact locations and original photos, which may include metadata. Drawings do not hide the original.',
            [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Share', onPress: () => void exchange(() => shareNotes(state, id)) },
            ],
          )
        }
        onShare={share}
        onDelete={(id) => {
          const item = state.observations.find((o) => o.id === id)
          void tryEdit(
            (s) => withoutObservation(s, id),
            () => {
              haptic.warn()
              if (item?.photo) deletePhoto(item.photo)
              for (const p of item?.morePhotos ?? []) deletePhoto(p.photo)
            },
          )
        }}
        onShow={(o) => {
          setSheet(null)
          map.current?.centre(o.coordinate[0], o.coordinate[1])
        }}
        onClose={() => setSheet(null)}
      />
      <PacksSheet
        library={library}
        visible={sheet === 'packs'}
        packs={packs.packs}
        unreadable={packs.unreadable}
        state={state}
        busy={busy || library.importing}
        about={updates.about}
        onCheckForUpdate={updates.check}
        onRestartIntoUpdate={updates.restart}
        onOpenPack={openPack}
        onChoosePack={(issueId) => {
          tryEdit((s) => ({ ...s, activeIssueId: issueId }))
          const b = issueBounds(issues.find((i) => i.id === issueId))
          if (b) map.current?.fit(b)
        }}
        onRemovePack={(issueId) => tryEdit((s) => withoutPack(s, issueId))}
        onAddBasemap={addArchive}
        onChooseBasemap={(file) =>
          tryEdit((s) => {
            const entry = file ? s.basemaps.find((b) => b.file === file) : undefined
            return {
              ...s,
              activeArea: undefined,
              basemap: entry ? { kind: 'pmtiles', file: entry.file, tileType: entry.tileType } : { kind: 'online' },
            }
          })
        }
        onRemoveBasemap={(file) => {
          void tryEdit(
            (s) => ({ ...s, basemaps: s.basemaps.filter((b) => b.file !== file) }),
            () => deleteBasemap(file),
          )
        }}
        onClose={() => setSheet(null)}
      />
      {busy ? (
        <View style={ui.busy} pointerEvents="none">
          <ActivityIndicator color={theme.tint} />
        </View>
      ) : null}
    </View>
  )
}

const ui = StyleSheet.create({
  top: { position: 'absolute', top: 0, left: 0, right: 0, paddingHorizontal: 12, paddingTop: 4, gap: 8 },
  bottom: { position: 'absolute', bottom: 0, left: 0, right: 0, paddingHorizontal: 12, gap: 8 },
  // The camera controls stand at the right edge, above the actions.
  cameraButtons: { alignSelf: 'flex-end', gap: 10, marginBottom: 4 },
  actions: { flexDirection: 'row', gap: 8 },
  hidden: { opacity: 0 },
  busy: { position: 'absolute', top: '50%', alignSelf: 'center' },
})
