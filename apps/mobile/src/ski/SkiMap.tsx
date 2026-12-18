import { useEffect, useMemo, useRef, useState } from 'react'
import { Alert, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import { FieldGroup, Host, ListItem, Text as FormText } from '@expo/ui'
import { Camera, GeoJSONSource, Layer, Map, type CameraRef } from '@maplibre/maplibre-react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import {
  BOUNDARY_COLOR,
  LIFT_COLOR,
  RATINGS,
  UNRATED_COLOR,
  metres,
  panLimits,
  rise,
  type SkiItem,
} from '@/pages/dev-ski-hills/skiHill'
import { ActionButton, mapHeader, PackBar } from '../components/MapChrome'
import { FullScreen } from '../components/native/FullScreen'
import { Glass } from '../components/Glass'
import { Sheet, useSheetSearch } from '../components/native/Sheet'
import { Progress } from '../components/native/Progress'
import { Supporting } from '../components/native/Supporting'
import { RowIcon, ROW_ICONS } from '../components/native/RowIcon'
import { useLiveAction } from '../components/useLiveAction'
import { useReduceMotion } from '../components/useMapMotion'
import { useTheme } from '../components/theme'
import { CompactLegend } from '../maps/Legend'
import type { Workspace } from '../maps/useMapWorkspace'
import { sizeLabel } from '../offline/area'
import { hills, ridePackage, type SkiId } from './catalogue'
import { saveRide, removeRide } from './storage'
import { trailCamera, trailMap, winterLayers, winterPaper } from './style'
import { RideScreen } from './RideScreen'
import { HillCredits } from './HillCredits'
import { RideButton } from '../components/native/RideButton'

const keyEntries = [
  ...RATINGS.map(({ label, color }) => ({ label, color })),
  { label: 'Not rated', color: UNRATED_COLOR },
  { label: 'Lift', color: LIFT_COLOR, dashed: true },
  { label: 'Ski area boundary', color: BOUNDARY_COLOR, dashed: true },
]

function details(item: SkiItem) {
  if (item.type === 'run') return [item.subtitle, metres(item.run.lengthM), rise(item.run.dropM) + ' drop'].join(' · ')
  if (item.type === 'lift') return [item.subtitle, metres(item.lift.lengthM)].join(' · ')
  return item.subtitle
}

type Props = Pick<Workspace, 'skiCopies' | 'refreshSki' | 'openSki'> & {
  hill: NonNullable<Workspace['ski']>
  close(): void
  tabHeight: number
  sideWidth: number
  active: boolean
}
export function SkiMap({ hill, skiCopies, refreshSki, openSki, close, tabHeight, sideWidth, active }: Props) {
  const { id } = hill
  const { data, items, destination, shapes } = useMemo(() => trailMap(id), [id])
  const bounds = useMemo(() => {
    const [[west, south], [east, north]] = panLimits(data)
    return [west, south, east, north] as [number, number, number, number]
  }, [data])
  const pack = useMemo(() => ridePackage(id), [id])
  const saved = skiCopies.some((h) => h.id === id)
  const camera = useRef<CameraRef>(null)
  // The React ref can be set before the native map has attached its camera.
  const [cameraReady, setCameraReady] = useState(false)
  const theme = useTheme()
  const reduced = useReduceMotion()
  const safe = useSafeAreaInsets()
  const { width, height } = useWindowDimensions()
  const [panel, show] = useState<'hills' | 'runs' | 'credits' | null>(hill.downloads ? 'hills' : null)
  const [selection, select] = useState<SkiItem>()
  const [ride, start] = useState<{ id: SkiId; run: string | null }>()
  const transfer = useRef<AbortController | null>(null)
  const [progress, setProgress] = useState<number>()
  const [footer, setFooter] = useState(80)
  const [query, search] = useState('')
  const value = useSheetSearch('')
  const queryText = query.trim().toLowerCase()
  const choices = items.filter(
    (i) => i.type !== 'boundary' && (i.title + ' ' + i.subtitle).toLowerCase().includes(queryText),
  )
  const bottom = Math.max(safe.bottom, tabHeight) + 8
  const left = sideWidth + safe.left + 12
  const right = safe.right + 12
  const top = safe.top + mapHeader.top
  const layers = useMemo(() => winterLayers(selection?.id), [selection?.id])
  const frame = (item?: SkiItem) =>
    trailCamera(item?.points ?? data.boundary, {
      width,
      height,
      insets: { top: top + 72, left: left + 18, right: right + 18, bottom: bottom + footer + 16 },
    })
  const initial = frame()
  function focus(item?: SkiItem) {
    select(item)
    const target = frame(item)
    if (cameraReady && target) void camera.current?.flyTo({ ...target, duration: reduced ? 0 : 420 })
  }
  useEffect(() => {
    return () => transfer.current?.abort()
  }, [id])
  useEffect(() => {
    if (!active) show(null)
    else if (hill.downloads) show('hills')
  }, [active, hill])
  const resetView = useLiveAction(() => {
    select(undefined)
    search('')
    value.set('')
    if (cameraReady && initial) void camera.current?.jumpTo(initial)
  })
  useEffect(resetView, [id, resetView])
  const reframe = useLiveAction(() => {
    const target = frame(selection)
    if (cameraReady && target) void camera.current?.flyTo({ ...target, duration: reduced ? 0 : 320 })
  })
  useEffect(reframe, [cameraReady, width, height, left, right, top, bottom, footer, reframe])
  function closePanel() {
    show(null)
    if (hill.downloads) openSki(id)
  }
  const rideHere = () => start({ id, run: selection?.type === 'run' ? selection.id : null })
  const showDownloaded = useLiveAction((downloaded: SkiId, run: string | null) => {
    if (active && id === downloaded) start({ id, run })
  })
  async function download(play: boolean) {
    if (transfer.current) return
    const controller = new AbortController()
    transfer.current = controller
    setProgress(0)
    const timeout = setTimeout(() => {
      controller.abort()
      Alert.alert(
        'Download timed out',
        'The trail map is still available. Try the ride download again with a better connection.',
      )
    }, 90000)
    try {
      await saveRide(id, controller.signal, setProgress)
      if (controller.signal.aborted) return
      refreshSki()
      if (play) showDownloaded(id, selection?.type === 'run' ? selection.id : null)
    } catch (error) {
      if (!controller.signal.aborted)
        Alert.alert(
          'Download incomplete',
          'The trail map is still available. Check your connection and storage, then try again.\n' + String(error),
        )
    } finally {
      clearTimeout(timeout)
      transfer.current = null
      setProgress(undefined)
    }
  }
  function confirmDownload(play: boolean) {
    Alert.alert(
      destination.name,
      'Save the map and ride offline? ' +
        sizeLabel(pack.bytes) +
        ' includes terrain, trees, buildings, runs and lifts.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: play ? 'Download and ride' : 'Download', onPress: () => void download(play) },
      ],
    )
  }
  function confirmRemove() {
    Alert.alert(
      'Remove the ride for ' + destination.name + '?',
      'This frees ' + sizeLabel(pack.bytes) + '. You can still use the trail map.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: () => {
            try {
              removeRide(id)
              refreshSki()
            } catch {
              Alert.alert('Could not remove this download.')
            }
          },
        },
      ],
    )
  }
  const action = selection?.type === 'run' ? 'Ride this run' : 'Free ride'
  return (
    <FullScreen onClose={panel ? closePanel : close}>
      <Map
        mapStyle={winterPaper}
        onDidFinishLoadingStyle={() => setCameraReady(true)}
        style={StyleSheet.absoluteFill}
        logo={false}
        compass={false}
        attribution={false}
        touchPitch={false}
        touchRotate={false}
        scaleBar={false}
      >
        <Camera
          ref={camera}
          initialViewState={initial ?? undefined}
          maxBounds={bounds}
          minZoom={Math.max(5, (initial?.zoom ?? 8) - 1)}
          maxZoom={19}
        />
        <GeoJSONSource
          id="ski-trails"
          data={shapes}
          onPress={(event) => {
            const hit = event.nativeEvent.features.find((feature) => feature.properties?.id)
            const item = items.find((i) => i.id === hit?.properties?.id)
            if (item) focus(item)
          }}
        >
          {layers.map((layer) => (
            <Layer key={layer.id} {...layer} />
          ))}
        </GeoJSONSource>
      </Map>
      <View pointerEvents="box-none" style={{ position: 'absolute', left, right, top, gap: mapHeader.gap }}>
        <View style={mapHeader.row}>
          <RideButton action="cancel" label="Close ski hills" onPress={close} />
          <View style={{ flex: 1 }}>
            <PackBar
              title={destination.name}
              subtitle={saved ? 'Map and ride offline' : destination.place}
              onPress={() => show('hills')}
            />
          </View>
          <RideButton action="search" label="Find runs and lifts" onPress={() => show('runs')} />
        </View>
        <View
          style={{ ...mapHeader.row, alignItems: 'flex-start', justifyContent: 'space-between' }}
          pointerEvents="box-none"
        >
          <CompactLegend
            testID="ski-legend"
            label="Ski map legend"
            entries={keyEntries}
            maxHeight={Math.max(64, height - bottom - top - footer - 190)}
          />
          <View style={{ gap: mapHeader.gap }}>
            <RideButton action="area" label="Show whole hill" onPress={() => focus()} />
            <RideButton action="options" label="Map credits and sources" onPress={() => show('credits')} />
          </View>
        </View>
      </View>
      <View
        pointerEvents="box-none"
        onLayout={(e) => setFooter(e.nativeEvent.layout.height)}
        style={{ position: 'absolute', bottom, left, right, gap: 8, alignItems: 'center' }}
      >
        {selection && (
          <Glass style={{ padding: 12, gap: 4, maxWidth: '100%', borderRadius: 18 }}>
            <Text style={{ color: theme.label, fontSize: 17, fontWeight: '600' }} numberOfLines={2}>
              {selection.title}
            </Text>
            <Text style={{ color: theme.secondaryLabel, fontSize: 14 }}>{details(selection)}</Text>
          </Glass>
        )}
        {progress !== undefined ? (
          <Glass style={{ width: '100%', padding: 12, borderRadius: 18, gap: 6 }}>
            <Host matchContents={{ vertical: true }}>
              <Progress value={progress} />
            </Host>
            <ActionButton
              symbol="cancel"
              label={'Cancel download · ' + Math.floor(progress * 100) + '%'}
              onPress={() => transfer.current?.abort()}
            />
          </Glass>
        ) : (
          <View style={mapHeader.row}>
            <ActionButton symbol="list" label="Trails" onPress={() => show('runs')} />
            <ActionButton
              primary
              testID="ski-ride"
              symbol="ski"
              label={saved ? action : 'Download & ride'}
              onPress={() => (saved ? rideHere() : confirmDownload(true))}
            />
          </View>
        )}
      </View>
      <Sheet visible={panel === 'credits'} title={destination.name} onClose={closePanel}>
        <HillCredits id={id} />
      </Sheet>
      <Sheet
        visible={panel === 'hills'}
        title="Ski Hills"
        onClose={closePanel}
        action={
          progress === undefined ? undefined : { label: 'Cancel download', onPress: () => transfer.current?.abort() }
        }
      >
        <FieldGroup.Section title="Choose a hill">
          {hills.map((h) => (
            <ListItem
              key={h.id}
              testID={'ski-hill-' + h.id}
              leading={<RowIcon name={h.id === id ? ROW_ICONS.selected : ROW_ICONS.trail} />}
              supportingText={
                <Supporting>
                  {h.place + (skiCopies.some((copy) => copy.id === h.id) ? ' · Offline ride' : '')}
                </Supporting>
              }
              onPress={() => {
                if (!transfer.current) {
                  if (!hill.downloads) show(null)
                  openSki(h.id, hill.downloads)
                }
              }}
            >
              {h.name}
            </ListItem>
          ))}
        </FieldGroup.Section>
        <FieldGroup.Section title={destination.name}>
          <FormText>{data.runs.length + ' runs · ' + data.lifts.length + ' lifts'}</FormText>
          {progress !== undefined ? (
            <Progress value={progress} />
          ) : (
            <ListItem
              testID="ski-save"
              leading={<RowIcon name={ROW_ICONS.offline} />}
              onPress={() => (saved ? confirmRemove() : confirmDownload(false))}
              supportingText={<Supporting>{sizeLabel(pack.bytes) + ' · Includes terrain, trees and lifts'}</Supporting>}
            >
              {saved ? 'Remove downloaded ride' : 'Download map and ride'}
            </ListItem>
          )}
          <FieldGroup.SectionFooter>
            <FormText>
              {'The trail map is included with Field. A ride needs one download per hill. OpenStreetMap contributors (ODbL) · ' +
                data.osmDate +
                '. Terrain and trees © NRCan. Check local signs for closures.'}
            </FormText>
          </FieldGroup.SectionFooter>
        </FieldGroup.Section>
      </Sheet>
      <Sheet
        visible={panel === 'runs'}
        title="Runs and lifts"
        onClose={closePanel}
        search={{ value, hasText: !!query, prompt: 'Search names or difficulty', onChange: search }}
      >
        <FieldGroup.Section title={destination.name}>
          {!choices.length && <FormText>No matching trails or lifts.</FormText>}
          {choices.map((item) => (
            <ListItem
              key={item.id}
              testID={'ski-' + item.id}
              supportingText={<Supporting>{details(item)}</Supporting>}
              onPress={() => {
                closePanel()
                focus(item)
              }}
            >
              {item.title}
            </ListItem>
          ))}
        </FieldGroup.Section>
      </Sheet>
      {ride && <RideScreen id={ride.id} run={ride.run} close={() => start(undefined)} />}
    </FullScreen>
  )
}
