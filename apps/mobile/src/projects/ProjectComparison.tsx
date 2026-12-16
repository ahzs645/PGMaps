import { Host, Button } from '@expo/ui'
import { SymbolView } from 'expo-symbols'
import { Glass } from '../components/Glass'
import { MapCredits } from '../components/MapCredits'
import { InfoPopover } from '../components/native/InfoPopover'
import { fitsBuildingQuery } from './arcgis'
import type { View as MapArea } from '../offline/area'
import { dividerPosition } from './divider'
import { Map, Camera, GeoJSONSource, Layer, type CameraRef, type ViewState } from '@maplibre/maplibre-react-native'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ActivityIndicator, StyleSheet, View, Text } from 'react-native'
import { sceneCamera, sceneLayers } from '@/lib/mapApps/projectScene'
import { onlineStyleUrl, streetCreditLinks } from '../basemap/styles'
import { above } from '../maps/layerOrder'
import { reader } from '../maps/source'
import { useTheme } from '../components/theme'
import type { Book, comparisonViews } from './book'
import { SceneSources, type Frame } from './sources'
import { projectArea, projectFrame } from './projectFrame'
import { ProjectLayers } from './ProjectLayers'

export type Comparison = {
  kind: 'comparison'
  book: Book
  views: ReturnType<typeof comparisonViews>[number]
  label?: string
}
const pins: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }

export function ProjectComparison({ display: { views, book } }: { display: Comparison }) {
  const theme = useTheme()
  const [frames, set] = useState<Frame[]>()
  const [error, fail] = useState(false)
  const [pending, suggest] = useState<MapArea>()
  const [area, request] = useState<MapArea>()
  const [busy, loading] = useState(false)
  const [attempt, retry] = useState(0)
  const [{ width, height }, measure] = useState({ width: 0, height: 0 })
  const cameras = useRef<(CameraRef | null)[]>([])
  const leader = useRef(0)
  const view = views[0]
  const needsArea = views.some((v) => v.ids.some((id) => book.workspace.layers.find((l) => l.id === id)?.webMap))
  const moved = useRef(false)
  const target = sceneCamera(book, view.scene, view, width, height)
  useEffect(() => {
    if (!width || !height) return
    fail(false)
    loading(true)
    const controller = new AbortController()
    const r = reader(controller.signal)
    const sources = new SceneSources(book)
    async function read() {
      const loaded: Frame[] = []
      // Reuse geometry across two styles of the same source.
      for (const v of views) {
        const styles = sceneLayers(book, v.scene, v.ids)
        const layers = await sources.load(
          r,
          styles,
          area ?? projectArea(styles, sceneCamera(book, view.scene, view, width, height)),
        )
        if (!layers.length || layers.some((l) => l.warning)) throw Error('Could not load both maps.')
        loaded.push(projectFrame(book, v.scene, layers))
      }
      if (!controller.signal.aborted) set(loaded)
    }
    void read()
      .catch(() => {
        if (!controller.signal.aborted) fail(true)
      })
      .finally(() => {
        if (!controller.signal.aborted) loading(false)
      })
    return () => controller.abort()
  }, [views, book, attempt, width, height, view, area])
  function map(i: number) {
    if (!target || !frames || !width || !height) return null
    const sync = ({ nativeEvent: { center, zoom, bearing, pitch } }: { nativeEvent: ViewState }) => {
      if (leader.current === i) cameras.current[1 - i]?.jumpTo({ center, zoom, bearing, pitch })
    }
    return (
      <Map
        style={{ width, height }}
        androidView="texture"
        mapStyle={onlineStyleUrl(theme.dark)}
        attribution={false}
        logo={false}
        compass={false}
        onRegionWillChange={({ nativeEvent }) => {
          if (nativeEvent.userInteraction) {
            leader.current = i
            moved.current = true
          }
        }}
        onRegionIsChanging={sync}
        onRegionDidChange={(event) => {
          sync(event)
          if (!needsArea || leader.current !== i || !moved.current) return
          moved.current = false
          const { center, zoom, bounds } = event.nativeEvent
          suggest({ camera: { lng: center[0], lat: center[1], z: zoom }, bounds })
        }}
      >
        <Camera
          ref={(ref) => {
            cameras.current[i] = ref
          }}
          initialViewState={{ center: [target.lng, target.lat], zoom: target.z }}
        />
        <GeoJSONSource id="map-order" data={pins}>
          {Object.values(above).map((id) => (
            <Layer key={id} id={id} type="circle" />
          ))}
        </GeoJSONSource>
        <ProjectLayers frame={frames[i]} icons={0} />
      </Map>
    )
  }
  return (
    <View
      style={{ flex: 1, overflow: 'hidden' }}
      onLayout={({
        nativeEvent: {
          layout: { width, height },
        },
      }) => measure({ width, height })}
    >
      {(error && !frames) || (width > 0 && !target) ? (
        <View style={styles.center}>
          <Text style={{ color: theme.label }}>Couldn’t load both maps.</Text>
          <Host seedColor={theme.tint} matchContents>
            <Button label="Retry" onPress={() => retry((n) => n + 1)} />
          </Host>
        </View>
      ) : !frames || !width || !height ? (
        <ActivityIndicator style={styles.center} accessibilityLabel="Loading both maps" color={theme.tint} />
      ) : (
        <>
          <SwipeMap width={width} left={views[0].label} right={views[1].label}>
            {map(0)}
            {map(1)}
          </SwipeMap>
          {needsArea && (busy || pending || error) ? (
            <View pointerEvents="box-none" style={styles.reload}>
              {busy ? (
                <ActivityIndicator color={theme.tint} accessibilityLabel="Loading map area" />
              ) : pending && !fitsBuildingQuery(pending.bounds) ? (
                <Glass style={styles.caption}>
                  <Text style={{ color: theme.label }}>Zoom in to load building details</Text>
                </Glass>
              ) : (
                <Host matchContents seedColor={theme.tint}>
                  <Button
                    label={pending ? 'Load this area' : 'Retry area'}
                    onPress={() => {
                      if (pending) {
                        request(pending)
                        suggest(undefined)
                      } else retry((n) => n + 1)
                    }}
                  />
                </Host>
              )}
            </View>
          ) : null}
          <View style={styles.info}>
            <Glass style={{ borderRadius: 22, flexDirection: 'row', alignItems: 'center' }}>
              <MapCredits />
              <InfoPopover
                label="Map information"
                description={needsArea ? 'Buildings by IPR Prague · Street map credits' : 'Street map credits'}
                links={streetCreditLinks}
              />
            </Glass>
          </View>
        </>
      )}
    </View>
  )
}

// Only the clip and the divider move. Neither MapLibre view resizes or gets new
// props during a drag. Each side receives taps on its own visible features.
function SwipeMap({
  width,
  left,
  right,
  children,
}: {
  width: number
  left: string
  right: string
  children: [ReactNode, ReactNode]
}) {
  const theme = useTheme()
  const [fraction, setFraction] = useState(0.5)
  const origin = useRef(0)
  const x = dividerPosition(width, fraction * width)
  const percent = Math.round((100 * x) / width)
  const move = (position: number) => setFraction(dividerPosition(width, position) / width)
  return (
    <>
      <View style={[styles.clip, { left: 0, width: x }]}>{children[0]}</View>
      <View style={[styles.clip, { right: 0, width: width - x, alignItems: 'flex-end' }]}>{children[1]}</View>
      <View pointerEvents="none" style={styles.captions}>
        {[left, right].map((label, i) => {
          const available = (i ? width - x : x) - 24
          return (
            <View key={i} style={{ maxWidth: Math.max(0, available) }}>
              {available >= 84 ? (
                <Glass style={styles.caption}>
                  <Text numberOfLines={2} style={{ color: theme.label, fontSize: 13, fontWeight: '500' }}>
                    {label}
                  </Text>
                </Glass>
              ) : null}
            </View>
          )
        })}
      </View>
      <View
        testID="comparison-divider"
        style={[styles.handle, { left: x - 22 }]}
        pointerEvents="box-only"
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={'Compare ' + left + ' and ' + right}
        accessibilityHint="Drag left or right to reveal the other map."
        accessibilityValue={{ min: 0, max: 100, now: percent, text: percent + '% ' + left }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={({ nativeEvent: { actionName } }) =>
          move(x + ((actionName === 'increment' ? 1 : -1) * width) / 10)
        }
        onStartShouldSetResponder={() => true}
        onResponderGrant={(e) => {
          origin.current = e.nativeEvent.pageX - x
        }}
        onResponderTerminationRequest={() => false}
        onResponderMove={(e) => move(e.nativeEvent.pageX - origin.current)}
      >
        <View style={[styles.line, { backgroundColor: theme.tint }]} />
        <Glass interactive style={styles.pill}>
          <SymbolView
            name={{ ios: 'arrow.left.and.right', android: 'swap_horiz' }}
            size={18}
            weight="semibold"
            tintColor={theme.tint}
          />
        </Glass>
      </View>
    </>
  )
}
const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 },
  clip: { position: 'absolute', top: 0, bottom: 0, overflow: 'hidden' },
  handle: { position: 'absolute', top: 0, bottom: 0, width: 44, alignItems: 'center', justifyContent: 'center' },
  line: { position: 'absolute', top: 0, bottom: 0, width: 2 },
  pill: { width: 40, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  captions: {
    position: 'absolute',
    top: 10,
    left: 10,
    right: 10,
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },
  caption: { paddingHorizontal: 11, paddingVertical: 6, borderRadius: 16 },
  reload: { position: 'absolute', bottom: 36, left: 0, right: 0, alignItems: 'center' },
  info: { position: 'absolute', top: 62, right: 10 },
})
