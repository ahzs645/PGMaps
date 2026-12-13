import { Boundary } from './features/diagnostics/Boundary'
import { FieldLibrary, shareMap } from './features/forms/FieldLibrary'
import { pickIncoming, reviewField } from './features/field/incoming'
import { useInbox } from './navigation/useInbox'
import { useNavigation } from './navigation/useNavigation'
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
import { importPack, importArchive } from './features/field/maps'
import * as Sharing from 'expo-sharing'
import { StatusBar } from 'expo-status-bar'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Appearance, Alert, ActivityIndicator, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'
import type { Coordinate } from '@/pages/dev-forestry-roads/types'
import { cableLayoutNative } from '../modules/cable-layout'
import { onlineStyle, pmtilesStyle, usesDarkMap } from './basemap/styles'
import { MapAppearanceSection } from './features/settings/MapAppearanceSection'
import { cableLayoutSelfCheck } from './cableLayout/selfCheck'
import { FieldMap, type FieldMapHandle } from './components/FieldMap'
import { MapSurface } from './components/Glass'
import { ObservationsSheet } from './components/ObservationsSheet'
import { PacksSheet } from './components/PacksSheet'
import { RecordSheet } from './components/RecordSheet'
import { haptic } from './components/haptics'
import { ActionButton, Notice, PackBar, PositionLine, RoundButton } from './components/MapChrome'
import { AddSheet, LayersSheet } from './features/map/MapCommands'
import type { MapAction, MapPreferences } from '@/lib/mapApps/controls'
import { AccentContext, useTheme } from './components/theme'
import { useTracking } from './location/Tracking'
import { useLocation } from './location/useLocation'
import { exportFileName, observationsKml } from './observations/exportKml'
import { observationsKmz } from './observations/kmz'
import { issueBounds } from './pack/mapFeatures'
import { basemapUri, deleteBasemap, deletePhoto, photoBytes, photoUri, writeExport } from './storage/expoStorage'
import { withObservation, withoutObservation, withoutPack } from './storage/state'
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
      <Boundary>
        <MapWorkspace />
      </Boundary>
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
  const store = useAppStore()
  const mode = store.state?.appAppearance
  useEffect(() => {
    Appearance.setColorScheme(!mode || mode === 'system' ? 'auto' : mode)
  }, [mode])
  return (
    <AccentContext value={store.state?.accent ?? 'blue'}>
      <MapScreen store={store} />
    </AccentContext>
  )
}

function MapScreen({ store }: { store: ReturnType<typeof useAppStore> }) {
  const { state, packs, update, notice, setNotice, flush, reopen } = store
  const updates = useAppUpdates(flush)
  const phone = useLocation()
  const tracking = useTracking(update)
  const location = tracking.endpoint
    ? { status: tracking.fix ? 'watching' : 'unavailable', message: tracking.status, fix: tracking.fix }
    : phone
  const tools = useSurvey(location.fix, state, update)
  const { draft } = tools
  const map = useRef<FieldMapHandle>(null)
  const [placing, setPlacing] = useState<'point' | 'photo' | false>(false)
  const [fieldNotes, setFieldNotes] = useState(true)
  const [exploreNotes, setExploreNotes] = useState(false)
  const [showPacks, setShowPacks] = useState(true)
  const [headerHeight, setHeaderHeight] = useState(0)
  const { width, height } = useWindowDimensions()
  const safe = useSafeAreaInsets()
  const usable = width - safe.left - safe.right
  const landscape = width > height && height < 540 && usable >= 560
  const navigation = useNavigation()
  const { sheet, setSheet, target, setTarget } = navigation
  const [photoPoint, markPhotoPoint] = useState<Coordinate | null>(null)
  const [project, setProject] = useState(newAssets)
  const [busy, setBusy] = useState(false)
  const theme = useTheme()
  const dark = usesDarkMap(state?.mapAppearance, theme.dark)

  const issues = useMemo(() => packs.packs.map((p) => p.issue), [packs])
  const active = issues.find((i) => i.id === state?.activeIssueId) ?? null

  const library = useSheetLibrary(state, update, map, () => setSheet(null))
  const pdf = library.active
  const workspace = useMapWorkspace({
    map,
    state,
    update,
    position: location.fix ? { lat: location.fix.lat, lng: location.fix.lon } : undefined,
    navigation,
    onField: () => {
      const b = pdf ? boundsOf(pdf.corners) : issueBounds(active)
      if (b) map.current?.fit(b)
    },
  })
  const { inField } = workspace
  const showNotes = inField ? fieldNotes : exploreNotes
  const setShowNotes = inField ? setFieldNotes : setExploreNotes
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
  const inbox = useInbox(
    !!state &&
      (!sheet || sheet === 'observations') &&
      !busy &&
      !target &&
      !draft &&
      !placing &&
      !workspace.panel &&
      !library.importing &&
      !workspace.downloads.progress,
    sheet === 'observations',
    async (item) => {
      if (!state) return
      if (item.kind === 'map') return workspace.open(item.destination.id, item.destination.camera)
      if (item.kind !== 'notes') return reviewField(item, update, showShared)
      const notes = await openNotes(item, state, update)
      if (!notes) return
      setSheet(null)
      const bounds = noteBounds(notes)
      if (bounds[0] === bounds[2] && bounds[1] === bounds[3]) map.current?.centre(bounds[0], bounds[1])
      else map.current?.fit(bounds)
      setNotice(`Opened ${notes.length} field ${notes.length === 1 ? 'note' : 'notes'}. Tap Notes to see all.`)
    },
  )
  function pick(kind: 'notes' | 'form') {
    void exchange(async () => {
      const item = await pickIncoming(kind)
      if (item) inbox.add(item)
    })
  }
  const controlsHidden = !!(sheet || target || workspace.panel)

  const mapStyle = useMemo(() => {
    if (projectMap) return { ...projectMapStyle(projectMap, dark), fixed: projectMap.kind === 'pdf' }
    if (workspace.offline) return { style: areaStyle(workspace.offline, dark), labels: !!workspace.offline.tiles }
    if (inField && library.style) return { style: library.style, labels: false, fixed: true }
    if (state?.basemap.kind === 'pmtiles') {
      const chosen = state.basemap
      const entry = state.basemaps.find((b) => b.file === chosen.file)
      try {
        if (entry) return { style: pmtilesStyle(basemapUri(entry.file), entry.tileType), labels: false, fixed: true }
      } catch {
        // falls through to the online map, and the basemap row says the archive cannot be drawn
      }
    }
    const base = state?.baseLayer ?? 'streets'
    return {
      style: onlineStyle(base, dark),
      labels: true,
      imagery: base !== 'streets',
      dark: base === 'streets' ? dark : base !== 'terrain',
    }
  }, [projectMap, state?.baseLayer, state?.basemap, state?.basemaps, workspace.offline, dark, inField, library.style])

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
      const result = await importPack(update)
      if (!result) return
      haptic.done()
      setNotice(result.message)
      setSheet(null)
      const bounds = issueBounds(result.issue)
      if (bounds) setTimeout(() => map.current?.fit(bounds), 300)
    })
  const addArchive = () =>
    run(async () => {
      const bounds = await importArchive(update)
      if (bounds) map.current?.fit(bounds)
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
    setTarget({ coordinate, source: 'map', photoFirst: placing === 'photo' })
  }

  if (!state)
    return (
      <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
        {notice ? (
          <>
            <Text style={{ padding: 24, color: theme.label }}>{notice}</Text>
            <ActionButton symbol="retry" label="Try again" onPress={reopen} />
          </>
        ) : (
          <ActivityIndicator />
        )}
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
  const fixedMap = !!mapStyle.fixed
  const darkMap = mapStyle.dark ?? dark
  const savePreferences = (patch: MapPreferences) => void tryEdit((s) => ({ ...s, ...patch }), haptic.select)
  function create(action: MapAction) {
    workspace.pinMode()
    setSheet(null)
    if (action === 'point' || action === 'photo') setPlacing(action)
    else tools.start(action)
  }
  const mapAppearance = (
    <MapAppearanceSection
      fixedMap={fixedMap || !!mapStyle.imagery}
      value={state.mapAppearance ?? 'system'}
      onChange={(mapAppearance) => {
        if (mapAppearance === (state.mapAppearance ?? 'system')) return
        savePreferences({ mapAppearance })
      }}
    />
  )
  return (
    <MapSurface dark={fixedMap ? undefined : darkMap}>
      <StatusBar style={fixedMap ? 'auto' : darkMap ? 'light' : 'dark'} />
      <FieldMap
        ref={map}
        headerHeight={headerHeight}
        landscape={landscape}
        workspace={workspace}
        mapStyle={mapStyle.style}
        darkMap={darkMap}
        drawing={!!placing || !!draft}
        labels={mapStyle.labels}
        issues={inField && showPacks ? issues : []}
        activeIssueId={state.activeIssueId}
        observations={showNotes ? state.observations : []}
        fix={fix}
        draft={draft}
        activeVertex={tools.vertex}
        surveys={
          showNotes
            ? draft
              ? state.surveys?.filter((s) => surveyId(s) !== surveyId(draft))
              : state.surveys
            : undefined
        }
        pending={target?.survey ? null : (target?.coordinate ?? (!draft && !placing ? photoPoint : null))}
        onNote={
          showNotes && !draft && !placing && !target && !sheet && !workspace.panel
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
      <SafeAreaView
        edges={['top', 'left', 'right']}
        style={ui.top}
        pointerEvents="box-none"
        onLayout={({ nativeEvent }) => setHeaderHeight(Math.ceil(nativeEvent.layout.height))}
      >
        <View style={[ui.mapHeader, landscape && { width: Math.min(360, usable - 264) }]} pointerEvents="box-none">
          {!placing && !draft ? <RoundButton symbol="record" label="Add" onPress={() => setSheet('add')} /> : null}
          <View style={{ flex: 1 }}>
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
                  if (!draft && !placing) setSheet(projectMap ? 'observations' : 'packs')
                }}
              />
            ) : (
              <PackBar
                title={workspace.offline?.name ?? workspace.app.title}
                subtitle={workspace.status}
                onPress={() => {
                  if (!placing && !draft) workspace.setPanel('results')
                }}
              />
            )}
          </View>
        </View>
        {!draft && !placing ? <MapKey w={workspace} /> : null}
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
        {placing ? (
          <Notice text={placing === 'photo' ? 'Tap the map to place your photo.' : 'Tap the map to place a point.'} />
        ) : null}
      </SafeAreaView>

      {/* A sheet covers the foot of the map; its glass would show the actions through it. */}
      <SafeAreaView
        edges={placing || draft ? ['left', 'right', 'bottom'] : ['left', 'right']}
        style={[ui.bottom, landscape && { paddingBottom: 10 }, controlsHidden && ui.hidden]}
        pointerEvents={controlsHidden ? 'none' : 'box-none'}
      >
        <View
          style={[
            ui.cameraButtons,
            landscape && {
              flexWrap: 'wrap-reverse',
              maxHeight: Math.max(48, height - safe.top - safe.bottom - (inField || draft ? 235 : 167)),
            },
          ]}
          pointerEvents="box-none"
        >
          {!placing && !draft ? (
            <RoundButton symbol="layers" label="Map layers" onPress={() => setSheet('layers')} />
          ) : null}
          {!inField && !placing && !draft && workspace.results.length > 0 ? (
            <RoundButton symbol="table" label="Map table" onPress={() => workspace.setPanel('table')} />
          ) : null}
          {!inField && !placing && !draft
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
        {draft ? (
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
              <RoundButton symbol="cancel" label="Cancel" onPress={tools.cancel} />
            </View>
          </>
        ) : placing ? (
          <ActionButton symbol="cancel" label="Cancel" onPress={() => setPlacing(false)} />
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
              <ActionButton symbol="place" label="Place" onPress={() => create('point')} testID="place-on-map" />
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

      <AddSheet
        visible={sheet === 'add'}
        close={() => navigation.closeSheet('add')}
        create={create}
        gps={
          fix
            ? () => {
                workspace.pinMode()
                setTarget({ coordinate: [fix.lon, fix.lat], source: 'gps', accuracyM: fix.accuracyM ?? undefined })
              }
            : undefined
        }
        notes={() => {
          workspace.pinMode()
          setSheet('observations')
        }}
      />
      <LayersSheet
        visible={sheet === 'layers'}
        close={() => navigation.closeSheet('layers')}
        w={workspace}
        prefs={state}
        change={savePreferences}
        dark={dark}
        appearance={mapAppearance}
        localName={
          projectMap?.name ??
          workspace.offline?.name ??
          (fixedMap ? (inField && pdf ? pdf.name : 'Imported archive') : undefined)
        }
        showNotes={showNotes}
        toggleNotes={() => setShowNotes(!showNotes)}
        showPacks={showPacks}
        togglePacks={() => setShowPacks(!showPacks)}
        downloads={() => {
          if ((inField || fixedMap) && !workspace.offline) setSheet(projectMap ? 'observations' : 'packs')
          else workspace.setPanel('downloads')
        }}
      />
      <MapPanels workspace={workspace} mapAppearance={mapAppearance} />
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
        activeIssueId={inField ? state.activeIssueId : null}
        newId={randomUUID}
        onSaveShape={async (shape) => {
          await update((s) => ({
            ...s,
            surveys: [shape, ...(s.surveys ?? []).filter((i) => surveyId(i) !== surveyId(shape))],
          }))
          setShowNotes(true)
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
          setShowNotes(true)
          haptic.done()
          setTarget(null)
        }}
      />
      <ObservationsSheet
        library={
          <>
            <FieldLibrary
              forms={state.forms ?? []}
              update={update}
              pick={() => pick('form')}
              preview={(url) => inbox.add({ kind: 'field', url, pasted: true })}
            />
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
          setShowNotes(true)
          map.current?.fit(boundsOf(s.points))
          tools.edit(s)
        }}
        onShowShape={(s) => {
          setShowNotes(true)
          setSheet(null)
          map.current?.fit(boundsOf(s.points))
        }}
        onRemoveShape={tools.remove}
        onOpen={() => pick('notes')}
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
          setShowNotes(true)
          setSheet(null)
          map.current?.centre(o.coordinate[0], o.coordinate[1])
        }}
        onClose={() => setSheet(null)}
      />
      <PacksSheet
        mapAppearance={mapAppearance}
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
    </MapSurface>
  )
}

const ui = StyleSheet.create({
  mapHeader: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  top: { position: 'absolute', top: 0, left: 0, right: 0, paddingHorizontal: 12, paddingTop: 4, gap: 8 },
  bottom: { position: 'absolute', bottom: 0, left: 0, right: 0, paddingHorizontal: 12, gap: 8 },
  // The camera controls stand at the right edge, above the actions.
  cameraButtons: { alignSelf: 'flex-end', gap: 10, marginBottom: 4 },
  actions: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  hidden: { opacity: 0 },
  busy: { position: 'absolute', top: '50%', alignSelf: 'center' },
})
