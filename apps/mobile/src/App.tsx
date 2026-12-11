import { randomUUID } from 'expo-crypto'
import * as DocumentPicker from 'expo-document-picker'
import * as Sharing from 'expo-sharing'
import { StatusBar } from 'expo-status-bar'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, StyleSheet, Text, useColorScheme, View } from 'react-native'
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
  keepPhoto,
  photoBytes,
  photoUri,
  readPicked,
  writeExport,
} from './storage/expoStorage'
import { withObservation, withoutObservation, withoutPack, withPack } from './storage/state'
import { useAppStore } from './storage/useAppStore'
import { useAppUpdates } from './updates/useAppUpdates'

export default function App() {
  useCableLayoutSelfCheck()
  return (
    <SafeAreaProvider>
      <StatusBar style="auto" />
      <FieldReview />
    </SafeAreaProvider>
  )
}

/**
 * In a development build that holds the native cable-layout module, checks it against the
 * WebAssembly's reply (`cableLayout/selfCheck.ts`) once and logs pass or fail. The module is left
 * out of the build by default (`expo.autolinking.exclude` in `package.json`), and a build without
 * it logs nothing. Field review is the app's job: there is no cable screen, and a release build
 * runs nothing.
 */
function useCableLayoutSelfCheck() {
  useEffect(() => {
    if (!__DEV__ || !cableLayoutNative) return
    void cableLayoutSelfCheck(cableLayoutNative).then((r) =>
      console.log(r.pass ? 'Cable layout self-check: pass' : `Cable layout self-check: FAIL. ${r.failures.join(' ')}`),
    )
  }, [])
}

function FieldReview() {
  const { state, packs, update, notice, setNotice, flush } = useAppStore()
  const updates = useAppUpdates(flush)
  const location = useLocation()
  const map = useRef<FieldMapHandle>(null)
  const [placing, setPlacing] = useState(false)
  const [target, setTarget] = useState<RecordTarget | null>(null)
  const [sheet, setSheet] = useState<'packs' | 'observations' | null>(null)
  const [busy, setBusy] = useState(false)
  const theme = useTheme()
  const dark = useColorScheme() === 'dark'

  const issues = useMemo(() => packs.packs.map((p) => p.issue), [packs])
  const active = issues.find((i) => i.id === state?.activeIssueId) ?? null

  const mapStyle = useMemo(() => {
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
  }, [state?.basemap, state?.basemaps, dark])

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
        type: ['application/vnd.google-earth.kml+xml', 'application/vnd.google-earth.kmz', 'application/xml', 'text/xml', '*/*'],
        copyToCacheDirectory: true,
        multiple: false,
      })
      if (picked.canceled || !picked.assets[0]) return
      const asset = picked.assets[0]
      const read = await readPicked(asset.uri)
      const kml = read.text ?? (await kmzDocument(read.bytes!))
      const opened: { result?: ReturnType<typeof withPack> } = {}
      update((s) => {
        opened.result = withPack(s, asset.name, kml, new Date())
        return opened.result.state
      })
      const { pack, replaced } = opened.result!
      haptic.done()
      setNotice(replaced ? `${pack.issue.label} was already open; it now reads from ${asset.name}.` : `Opened ${pack.issue.label}.`)
      setSheet(null)
      const bounds = issueBounds(pack.issue)
      if (bounds) setTimeout(() => map.current?.fit(bounds), 300)
    })

  const addArchive = () =>
    run(async () => {
      const picked = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true, multiple: false })
      if (picked.canceled || !picked.assets[0]) return
      const { file, header } = await addBasemap(picked.assets[0].uri, picked.assets[0].name)
      update((s) => ({
        ...s,
        basemaps: [...s.basemaps.filter((b) => b.file !== file), { file, tileType: header.tileType, addedAt: new Date().toISOString() }],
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
          state.observations.filter((o) => o.photo).map(async (o) => ({ name: o.photo!, bytes: await photoBytes(o.photo!) })),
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
      update((s) => ({ ...s, lastExport: { at: now.toISOString(), count: s.observations.length, file } }))
    })

  const tryEdit = (edit: Parameters<typeof update>[0]) => {
    try {
      update(edit)
    } catch (error) {
      haptic.refused()
      setNotice((error as Error).message)
    }
  }

  const onMapPress = (coordinate: Coordinate) => {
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

  const fix = location.fix
  return (
    <View style={{ flex: 1 }}>
      <FieldMap
        ref={map}
        mapStyle={mapStyle.style}
        labels={mapStyle.labels}
        issues={issues}
        activeIssueId={state.activeIssueId}
        observations={state.observations}
        fix={fix}
        pending={target?.coordinate ?? null}
        initialBounds={issueBounds(active)}
        onPress={onMapPress}
      />
      <SafeAreaView edges={['top']} style={ui.top} pointerEvents="box-none">
        <PackBar
          title={active ? `${active.label} · ${active.roadName || 'Unnamed road'}` : 'No field pack open'}
          subtitle={
            active
              ? `Rev ${active.revision || '—'} · ${active.checks.length} checks · tap for packs and basemaps`
              : 'Tap to open the KML from the road designer'
          }
          onPress={() => setSheet('packs')}
        />
        {notice ? <Notice text={notice} onDismiss={() => setNotice(null)} /> : null}
        {placing ? <Notice text="Tap the map where the observation is." /> : null}
      </SafeAreaView>

      {/* A sheet covers the foot of the map; its glass would show the actions through it. */}
      <SafeAreaView edges={['bottom']} style={[ui.bottom, (sheet || target) && ui.hidden]} pointerEvents={sheet || target ? 'none' : 'box-none'}>
        <View style={ui.cameraButtons} pointerEvents="box-none">
          {active ? (
            <RoundButton
              symbol="fit"
              label="Fit road"
              onPress={() => {
                const b = issueBounds(active)
                if (b) map.current?.fit(b)
              }}
            />
          ) : null}
          {fix ? <RoundButton symbol="centre" label="Centre on me" onPress={() => map.current?.centre(fix.lon, fix.lat)} /> : null}
        </View>
        <PositionLine
          text={
            fix
              ? `You: ${fix.lat.toFixed(5)}, ${fix.lon.toFixed(5)}${fix.accuracyM ? ` ±${Math.round(fix.accuracyM)} m` : ''}`
              : location.message ?? (location.status === 'asking' ? 'Finding your position…' : 'Waiting for a position fix…')
          }
        />
        <View style={ui.actions}>
          <ActionButton
            primary
            symbol="record"
            label="Record here"
            disabled={!fix}
            onPress={() =>
              fix && setTarget({ coordinate: [fix.lon, fix.lat], source: 'gps', ...(fix.accuracyM ? { accuracyM: fix.accuracyM } : {}) })
            }
            testID="record-here"
          />
          <ActionButton
            symbol={placing ? 'cancel' : 'place'}
            label={placing ? 'Cancel' : 'Place'}
            onPress={() => setPlacing((p) => !p)}
            testID="place-on-map"
          />
          <ActionButton symbol="list" label="List" count={state.observations.length} onPress={() => setSheet('observations')} testID="list" />
        </View>
      </SafeAreaView>

      <RecordSheet
        target={target}
        issues={issues}
        activeIssueId={state.activeIssueId}
        newId={randomUUID}
        keepPhoto={keepPhoto}
        photoUri={photoUri}
        discardPhoto={deletePhoto}
        onCancel={() => setTarget(null)}
        onSave={(o) => {
          tryEdit((s) => withObservation(s, o))
          haptic.done()
          setTarget(null)
        }}
      />
      <ObservationsSheet
        visible={sheet === 'observations'}
        observations={state.observations}
        issues={issues}
        lastExport={state.lastExport}
        busy={busy}
        photoUri={photoUri}
        onShare={share}
        onDelete={(id) => {
          const photo = state.observations.find((o) => o.id === id)?.photo
          tryEdit((s) => withoutObservation(s, id))
          haptic.warn()
          if (photo) deletePhoto(photo)
        }}
        onShow={(o) => {
          setSheet(null)
          map.current?.centre(o.coordinate[0], o.coordinate[1])
        }}
        onClose={() => setSheet(null)}
      />
      <PacksSheet
        visible={sheet === 'packs'}
        packs={packs.packs}
        unreadable={packs.unreadable}
        state={state}
        busy={busy}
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
            return { ...s, basemap: entry ? { kind: 'pmtiles', file: entry.file, tileType: entry.tileType } : { kind: 'online' } }
          })
        }
        onRemoveBasemap={(file) => {
          tryEdit((s) => ({ ...s, basemaps: s.basemaps.filter((b) => b.file !== file) }))
          deleteBasemap(file)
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
  bottom: { position: 'absolute', bottom: 0, left: 0, right: 0, paddingHorizontal: 12, paddingBottom: 8, gap: 8 },
  // The camera controls stand at the right edge, above the actions.
  cameraButtons: { alignSelf: 'flex-end', gap: 10, marginBottom: 4 },
  actions: { flexDirection: 'row', gap: 8 },
  hidden: { opacity: 0 },
  busy: { position: 'absolute', top: '50%', alignSelf: 'center' },
})
