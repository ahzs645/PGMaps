import { Host, Button } from '@expo/ui'
import { SymbolView } from 'expo-symbols'
import { Glass } from '../components/Glass'
import { RoundButton, StoryModeButton } from '../components/MapChrome'
import { MapCredits } from '../components/MapCredits'
import { InfoPopover } from '../components/native/InfoPopover'
import { comparisonViewport, fitsBuildingQuery, followBuildings } from './arcgis'
import type { View as MapArea } from '../offline/area'
import { localStyle } from '../offline/localStyle'
import type { ComparisonCapture, ComparisonFrames } from './archive'
import { dividerPosition } from './divider'
import { Map, Camera, GeoJSONSource, Layer, type CameraRef, type ViewState } from '@maplibre/maplibre-react-native'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ActivityIndicator, StyleSheet, View, Text } from 'react-native'
import { sceneCamera, sceneLayers } from '@/lib/mapApps/projectScene'
import { ONLINE_STYLE_CREDIT, onlineStyleUrl, streetCreditLinks } from '../basemap/styles'
import { above } from '../maps/layerOrder'
import { reader } from '../maps/source'
import { useTheme } from '../components/theme'
import type { Book, comparisonViews } from './book'
import { SceneSources, type Frame } from './sources'
import { projectArea, projectFrame } from './projectFrame'
import { ProjectLayers } from './ProjectLayers'

type LiveComparison = {
  kind: 'comparison'
  book: Book
  views: ReturnType<typeof comparisonViews>[number]
  label?: string
  capture?: (pair?: ComparisonCapture) => void
}
export type Comparison = LiveComparison | { kind: 'comparison'; saved: ComparisonFrames; label?: string }
const pins: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }

type Props = {
  display: Comparison
  palette?: 'paper' | 'ink'
  offlineStyle?: object
  topInset?: number
  bottomInset?: number
  screenHeight?: number
  expanded?: boolean
  toggle?: () => void
}

export function ProjectComparison(props: Props) {
  // Discard online responses and gesture listeners when entering a download.
  return <ComparisonMaps key={'saved' in props.display ? 'local' : 'live'} {...props} />
}

function ComparisonMaps({
  display,
  palette,
  offlineStyle,
  topInset = 0,
  bottomInset = 0,
  screenHeight,
  expanded,
  toggle,
}: Props) {
  const theme = useTheme()
  const saved = 'saved' in display ? display.saved : undefined
  const { views, book, capture } = 'book' in display ? display : {}
  const style = useMemo(
    () => (saved ? (offlineStyle ?? localStyle(undefined, '', theme.dark)) : onlineStyleUrl(theme.dark)),
    [saved, offlineStyle, theme.dark],
  )
  const [shown, set] = useState<{ frames: [Frame, Frame]; views: LiveComparison['views']; target: MapArea['camera'] }>()
  const frames = saved?.frames ?? shown?.frames
  const [pan, request] = useState<{ area: MapArea; views: LiveComparison['views'] }>()
  const [position, remember] = useState<{ area: MapArea; views: LiveComparison['views'] }>()
  const area = pan && pan.views === views ? pan.area : undefined
  const [attempt, retry] = useState(0)
  const [{ width, height }, measure] = useState({ width: 0, height: 0 })
  const cameras = useRef<(CameraRef | null)[]>([])
  const leader = useRef(0)
  const view = views?.[0]
  const needsArea = !!views?.some((v) => v.ids.some((id) => book?.workspace.layers.find((l) => l.id === id)?.webMap))
  const tooWide = !!(area && !fitsBuildingQuery(area.bounds))
  const sources = useMemo(() => book && new SceneSources(book), [book])
  const follower = useRef<ReturnType<typeof followBuildings> | undefined>(undefined)
  // Load the full display once for either sheet height. Toggling the story
  // must not change the camera or initiate a second pair of network reads.
  const readHeight = height && needsArea && screenHeight ? screenHeight : height
  const query = useMemo(() => ({ area, attempt, views, width, readHeight }), [area, attempt, views, width, readHeight])
  const [result, finish] = useState<{ query: typeof query; failed: boolean }>()
  const busy = !saved && !tooWide && result?.query !== query
  const error = result?.query === query && result.failed
  const missingRaster = frames?.some((frame) => frame.layers.some((layer) => layer.missingRaster))
  const archive = frames?.flatMap((frame) => frame.layers).find((layer) => layer.raster?.plan)
  const offlineCredits =
    saved &&
    [
      ...new Set(
        [
          ...saved.frames.flatMap((frame) =>
            frame.layers.map((layer) => layer.credit ?? layer.style.layer.attribution),
          ),
          offlineStyle && 'sources' in offlineStyle && (offlineStyle.sources as { area?: unknown })?.area
            ? ONLINE_STYLE_CREDIT
            : undefined,
        ].filter(Boolean),
      ),
    ].join(' · ')
  const retryArea = () => {
    sources?.retryMissingImagery()
    retry((n) => n + 1)
  }
  const moved = useRef(false)
  const displayed = shown?.views ?? views
  const target = saved?.target ?? shown?.target
  useEffect(() => {
    if (!capture || !views || !shown || shown.views !== views || busy || error || tooWide) return
    const current = position?.views === views ? position.area : area
    capture({
      frames: shown.frames,
      labels: [views[0].label, views[1].label],
      target: current?.camera ?? shown.target,
      bounds: current?.bounds,
    })
    return () => capture()
  }, [capture, views, shown, busy, error, tooWide, area, position])
  const previous = useRef(displayed)
  const [reset, resetMap] = useState(0)
  useLayoutEffect(() => {
    if (!target || previous.current === displayed) return
    previous.current = displayed
    moved.current = false
    for (const ref of cameras.current)
      ref?.jumpTo({ center: [target.lng, target.lat], zoom: target.z, bearing: 0, pitch: 0 })
  }, [displayed, target])
  useEffect(() => {
    if (!needsArea || !views) return
    const follow = followBuildings((area) => request({ views, area }))
    follower.current = follow
    return () => {
      follower.current = undefined
      follow.dispose()
    }
  }, [needsArea, views, reset])
  useEffect(() => {
    if (saved || !width || !readHeight || tooWide) return
    const controller = new AbortController()
    const r = reader(controller.signal)
    const timer = setTimeout(() => {
      controller.abort()
      finish({ query, failed: true })
    }, 45_000)
    async function read() {
      if (!book || !view || !views || !sources) return
      const loaded: Frame[] = []
      const initial = sceneCamera(book, view.scene, view, width, readHeight)
      if (!initial) throw Error('Missing comparison camera.')
      const viewport = needsArea ? comparisonViewport(initial, width, readHeight) : undefined
      // Reuse geometry across two styles of the same source.
      for (const v of views) {
        const styles = sceneLayers(book, v.scene, v.ids)
        const layers = await sources.load(r, styles, area ?? viewport ?? projectArea(styles, initial))
        if (!layers.length || layers.some((l) => l.warning)) throw Error('Could not load both maps.')
        loaded.push(projectFrame(book, v.scene, layers))
      }
      // Publish only a complete pair for the same gesture.
      if (!controller.signal.aborted) {
        set({ frames: [loaded[0], loaded[1]], views, target: viewport?.camera ?? initial })
        finish({ query, failed: false })
      }
    }
    void read()
      .catch(() => {
        if (!controller.signal.aborted) finish({ query, failed: true })
      })
      .finally(() => clearTimeout(timer))
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [saved, views, book, sources, query, width, readHeight, view, area, tooWide, needsArea])
  function map(i: number) {
    if (!target || !frames || !width || !height) return null
    const sync = ({ center, zoom, bearing, pitch, bounds }: ViewState, moving: boolean) => {
      if (leader.current !== i) return
      cameras.current[1 - i]?.jumpTo({ center, zoom, bearing, pitch })
      if (capture && views && displayed === views && !moving) {
        const area = { camera: { lng: center[0], lat: center[1], z: zoom }, bounds }
        remember((p) => (p?.views === views && p.area.bounds.every((n, j) => n === bounds[j]) ? p : { area, views }))
      }
      if (!moved.current || displayed !== views) return
      follower.current?.update({ camera: { lng: center[0], lat: center[1], z: zoom }, bounds }, moving)
      if (!moving) moved.current = false
    }
    return (
      <Map
        style={{ width, height }}
        androidView="texture"
        mapStyle={style as string}
        attribution={false}
        logo={false}
        compass={false}
        onRegionWillChange={({ nativeEvent }) => {
          if (nativeEvent.userInteraction) {
            leader.current = i
            moved.current = true
          }
        }}
        onRegionIsChanging={(event) => sync(event.nativeEvent, true)}
        onRegionDidChange={(event) => sync(event.nativeEvent, false)}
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
        <ProjectLayers palette={palette} frame={frames[i]} icons={0} />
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
      {error && !frames ? (
        <View style={styles.center}>
          <Text style={{ color: theme.label }}>Couldn’t load both maps.</Text>
          <Host seedColor={theme.tint} matchContents>
            <Button label="Retry" onPress={retryArea} />
          </Host>
        </View>
      ) : !frames || !width || !height ? (
        <ActivityIndicator style={styles.center} accessibilityLabel="Loading both maps" color={theme.tint} />
      ) : (
        <>
          <SwipeMap
            key={reset}
            topInset={topInset}
            bottomInset={bottomInset}
            width={width}
            left={saved?.labels[0] ?? displayed?.[0].label ?? ''}
            right={saved?.labels[1] ?? displayed?.[1].label ?? ''}
          >
            {map(0)}
            {map(1)}
          </SwipeMap>
          {busy || tooWide || error || missingRaster ? (
            <View pointerEvents="box-none" style={[styles.reload, { bottom: bottomInset + 36 }]}>
              {busy ? (
                <ActivityIndicator color={theme.tint} accessibilityLabel="Loading map area" />
              ) : tooWide ? (
                <Glass style={styles.caption}>
                  <Text style={{ color: theme.label }}>Zoom in to load building details</Text>
                </Glass>
              ) : missingRaster && !error ? (
                <Glass style={styles.caption}>
                  <Text style={{ color: theme.label }}>Some original map imagery is unavailable.</Text>
                  <Host matchContents seedColor={theme.tint}>
                    <Button label="Retry imagery" onPress={retryArea} />
                  </Host>
                </Glass>
              ) : (
                <Host matchContents seedColor={theme.tint}>
                  <Button label="Retry area" onPress={retryArea} />
                </Host>
              )}
            </View>
          ) : null}
          <View style={[styles.info, { top: topInset + 55 }]}>
            <Glass style={{ borderRadius: 22, flexDirection: 'row', alignItems: 'center' }}>
              <MapCredits />
              <InfoPopover
                label="Map information"
                description={
                  saved
                    ? offlineCredits || 'Downloaded comparison'
                    : (archive?.credit ??
                      (needsArea ? 'Buildings by IPR Prague · Street map credits' : 'Street map credits'))
                }
                links={
                  saved
                    ? []
                    : archive?.raster?.plan
                      ? [
                          { title: 'IPR Prague · Plan catalogue', url: archive.raster.plan.catalogue },
                          ...streetCreditLinks,
                        ]
                      : streetCreditLinks
                }
              />
            </Glass>
          </View>
          {archive?.credit ? (
            <View pointerEvents="none" style={[styles.archiveCredit, { bottom: bottomInset + 8 }]}>
              <Glass style={styles.caption}>
                <Text style={{ color: theme.label, fontSize: 11 }}>{archive.credit}</Text>
              </Glass>
            </View>
          ) : null}
        </>
      )}
      {toggle ? (
        <View style={[styles.actions, { top: topInset + 55 }]}>
          <StoryModeButton expanded={expanded} toggle={toggle} />
          {frames ? (
            <RoundButton
              symbol="retry"
              label="Reset comparison"
              onPress={() => {
                request(undefined)
                remember(undefined)
                moved.current = false
                resetMap((n) => n + 1)
              }}
            />
          ) : null}
        </View>
      ) : null}
    </View>
  )
}

// Only the clip and the divider move. Neither MapLibre view resizes or gets new
// props during a drag. Each side receives taps on its own visible features.
function SwipeMap({
  bottomInset,
  topInset,
  width,
  left,
  right,
  children,
}: {
  topInset: number
  bottomInset: number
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
      <View pointerEvents="none" style={[styles.captions, { top: topInset + 10 }]}>
        {[left, right].map((label, i) => {
          const available = (i ? width - x : x) - 24
          return (
            <View key={i} style={{ maxWidth: Math.max(0, available) }}>
              {available >= 84 ? (
                <Glass style={styles.caption}>
                  <Text
                    numberOfLines={2}
                    adjustsFontSizeToFit
                    minimumFontScale={0.85}
                    style={{ color: theme.label, fontSize: 13, fontWeight: '500' }}
                  >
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
        style={[styles.handle, { left: x - 22, paddingBottom: bottomInset, paddingTop: topInset }]}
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
  info: { position: 'absolute', right: 10 },
  actions: { position: 'absolute', left: 10, gap: 8, alignItems: 'flex-start' },
  archiveCredit: { position: 'absolute', bottom: 8, left: 8, maxWidth: '42%' },
})
