import { useEffect, useMemo, useState } from 'react'
import { Button, Host, Row, Spacer, Text as Label } from '@expo/ui'
import { BackHandler, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { Place } from '@/lib/mapApps/places'
import { Glass } from '../components/Glass'
import { useMapTheme } from '../components/theme'
import type { Workspace } from '../maps/useMapWorkspace'
import { MAX_TILES, MAX_BYTES, type Detail, type Selection, type View as Extent } from './area'
import { sizePreview } from './estimate'
import { planCoverage } from './coverage'
import { reframe, type FrameRect } from './frame'

type Props = {
  workspace: Workspace
  source: Selection
  records?: Place[]
  kind: string
  preferred?: Detail
  download: (selection: Selection, zoom?: Detail) => Promise<void>
}

// Keep the map itself touchable everywhere outside the action card. The
// renderer and this overlay share the same full-window coordinate space.
export function DownloadFrame({ workspace: w, source, records, kind, preferred, download }: Props) {
  const theme = useMapTheme()
  const safe = useSafeAreaInsets()
  const { width, height } = useWindowDimensions()
  const [bar, setBar] = useState(122)
  const [sample, setSample] = useState<{ view?: Extent; error?: string; revision: number; rect: FrameRect }>()
  const { frameMoving: moving, frameRevision: revision, readFrame, previewFrame } = w
  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      previewFrame()
      return true
    })
    return () => listener.remove()
  }, [previewFrame])
  const top = safe.top + 22,
    bottom = safe.bottom + bar + 27
  const left = safe.left + 24,
    right = safe.right + 24
  const rect = useMemo(
    () => ({ x: left, y: top, width: width - left - right, height: height - top - bottom }),
    [width, height, left, right, top, bottom],
  )
  const fixed = !!source.polygon
  useEffect(() => {
    if (fixed) return
    let active = true
    let timer: ReturnType<typeof setTimeout> | undefined
    // Keep at most one projection in flight. Leave the previous estimate
    // visible during a gesture, then require a final fresh sample to save.
    async function sampleFrame() {
      try {
        const view = await readFrame(rect)
        if (!view) throw Error('Wait for the map to open.')
        if (active) setSample({ view, rect, revision })
      } catch (e) {
        if (active && !moving)
          setSample({ error: e instanceof Error ? e.message : 'Check the map area.', rect, revision })
      }
      if (active && moving) timer = setTimeout(sampleFrame, 160)
    }
    void sampleFrame()
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [readFrame, moving, fixed, rect, revision])
  const settled = fixed || (!moving && sample?.rect === rect && sample.revision === revision)
  const result = useMemo(() => {
    const view = fixed ? source : sample?.view
    if (!view) return { message: sample?.error ?? 'Checking selected area…' }
    try {
      const selected = reframe(source, view, records)
      const plan =
        kind === 'data'
          ? { selection: selected, count: 0, zoom: undefined, basemapBytes: 0 }
          : planCoverage(selected, undefined, preferred)
      if (plan.count > MAX_TILES)
        return {
          message: fixed
            ? 'Choose less detail or a smaller boundary.'
            : 'Zoom in to stay within ' + MAX_TILES + ' tiles.',
        }
      const n = selected.places.length
      if (!n && kind !== 'map')
        return {
          message: fixed
            ? 'No matching records in this boundary.'
            : 'No matching records here. Move the map to include data.',
        }
      const size = sizePreview(selected.places, kind, plan.basemapBytes)
      if (size.records > MAX_BYTES)
        return { message: 'Data exceeds ' + MAX_BYTES / 1e6 + ' MB. Select fewer records.', size }
      const message = [
        kind !== 'map' ? n.toLocaleString() + (n === 1 ? ' record' : ' records') : '',
        plan.count ? plan.count.toLocaleString() + (plan.count === 1 ? ' tile' : ' tiles') : '',
        size.bytes > MAX_BYTES ? 'May exceed ' + MAX_BYTES / 1e6 + ' MB' : '',
      ]
        .filter(Boolean)
        .join(' · ')
      return { message, plan, size }
    } catch (e) {
      return { message: e instanceof Error ? e.message : 'Choose a smaller area.' }
    }
  }, [sample, source, records, preferred, kind, fixed])
  const plan = settled ? result.plan : undefined
  return (
    <View
      style={StyleSheet.absoluteFill}
      pointerEvents="box-none"
      accessibilityViewIsModal
      onAccessibilityEscape={() => previewFrame()}
    >
      {!fixed && (
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          <View style={[styles.shade, { top: 0, left: 0, right: 0, height: top }]} />
          <View style={[styles.shade, { bottom: 0, left: 0, right: 0, height: bottom }]} />
          <View style={[styles.shade, { top, bottom, left: 0, width: left }]} />
          <View style={[styles.shade, { top, bottom, right: 0, width: right }]} />
          <View style={[styles.frame, { top, bottom, left, right }]} />
        </View>
      )}
      <View
        style={{
          position: 'absolute',
          bottom: safe.bottom + 10,
          left: safe.left + 10,
          right: safe.right + 10,
          alignItems: 'center',
        }}
      >
        <Glass style={styles.card}>
          <View onLayout={(e) => setBar(Math.ceil(e.nativeEvent.layout.height))} style={styles.content}>
            <Text style={[styles.title, { color: theme.label }]}>{result.size?.label ?? 'Download area'}</Text>
            <Text style={[styles.info, { color: theme.label }]} testID="area-counts">
              {result.message}
            </Text>
            <Text style={[styles.hint, { color: theme.label }]}>
              {fixed ? source.coverage : 'Pan and zoom to select the area'}
            </Text>
            <View style={styles.actions}>
              <Host style={styles.button}>
                <Button variant="outlined" onPress={() => previewFrame()} style={{ width: '100%' }}>
                  <Row style={{ paddingVertical: 5 }}>
                    <Spacer flexible />
                    <Label textStyle={{ fontSize: 17, fontWeight: '600', color: theme.label }}>Cancel</Label>
                    <Spacer flexible />
                  </Row>
                </Button>
              </Host>
              <Host style={styles.button}>
                <Button
                  testID="frame-download"
                  disabled={!plan}
                  onPress={() => {
                    if (plan) void download(plan.selection, plan.zoom)
                  }}
                  style={{ width: '100%' }}
                >
                  <Row style={{ paddingVertical: 5 }}>
                    <Spacer flexible />
                    <Label textStyle={{ fontSize: 17, fontWeight: '600' }}>Download</Label>
                    <Spacer flexible />
                  </Row>
                </Button>
              </Host>
            </View>
          </View>
        </Glass>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  shade: { position: 'absolute', backgroundColor: 'rgba(0,0,0,0.55)' },
  frame: {
    position: 'absolute',
    borderWidth: 3,
    borderColor: '#ffffff',
    borderRadius: 10,
    boxShadow: '0 0 0 1px rgba(0,0,0,0.45)',
  },
  card: { width: '100%', maxWidth: 480, borderRadius: 32 },
  content: { padding: 14, gap: 4 },
  title: { fontSize: 17, fontWeight: '600', textAlign: 'center' },
  hint: { fontSize: 13, opacity: 0.8, textAlign: 'center' },
  info: { fontSize: 15, textAlign: 'center' },
  actions: { flexDirection: 'row', gap: 10, marginTop: 8 },
  button: { flex: 1, height: 48 },
})
