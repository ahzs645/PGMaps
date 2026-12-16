import { Host, RNHostView } from '@expo/ui'
import { scaleBarFor } from '@pgmaps/geo-toolkit/map-scale'
import { scaleReading, type ScaleSettings } from '@/lib/mapApps/scale'
import { ScaleMenu } from './native/ScaleMenu'
import { ScaleMark } from './ScaleMark'
import type { MapRef } from '@maplibre/maplibre-react-native'
import { useCallback, useEffect, useImperativeHandle, useRef, useState, type Ref, type RefObject } from 'react'
import { Animated, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { measureMapScale, scaleClearance } from '../maps/mapScale'
import { mapControlInset } from './MapChrome'
import { Glass } from './Glass'
import { useMapMotion } from './useMapMotion'
import { useTheme } from './theme'

export type MapScaleHandle = {
  update(pitch: number, moving?: boolean): void
  followTable(top: number): void
}

type Props = {
  ref: Ref<MapScaleHandle>
  map: RefObject<MapRef | null>
  footer: number
  sheetTop: number
  left: number
  reduced: boolean
  settings: ScaleSettings
  onChange(value: ScaleSettings): void
  styleRevision: number
  streetCredits?: boolean
}

// Only the scale renders during a gesture. Keep one moving sample in flight
// and always take a final reading, even when movement ends between samples.
export function MapScale({ ref, map, footer, sheetTop, left, reduced, styleRevision, settings, onChange, streetCredits }: Props) {
  const theme = useTheme()
  const { width, height } = useWindowDimensions()
  const [measured, setBar] = useState<Awaited<ReturnType<typeof measureMapScale>>>(null)
  const bar = scaleReading(measured, settings.unit, scaleBarFor)
  // Only move the overlay. Camera bounds and visible table rows use the resting map frame.
  const bottom = scaleClearance(height, footer, sheetTop) + mapControlInset
  const following = useRef(false)
  const translateX = useMapMotion(left, reduced || !bar)
  const translateY = useMapMotion(-bottom, reduced || !bar)
  const revision = useRef(0)
  const sampling = useRef(false)
  const lastSample = useRef(-Infinity)
  const update = useCallback(
    async (pitch?: number, moving = false) => {
      const current = map.current
      if (!current) return
      const now = performance.now()
      if (moving && (sampling.current || now - lastSample.current < 1000 / 30)) return
      lastSample.current = now
      sampling.current = true
      const request = ++revision.current
      try {
        const angle = pitch ?? (await current.getViewState()).pitch
        const scale = await measureMapScale(current, height, angle)
        if (request === revision.current)
          setBar((old) =>
            old && scale && old.meters === scale.meters && Math.abs(old.pixels - scale.pixels) < 0.25 ? old : scale,
          )
      } catch {
        // Keep the previous label through a transient projection failure.
        if (!moving && request === revision.current) setBar(null)
      } finally {
        if (request === revision.current) sampling.current = false
      }
    },
    [height, map],
  )
  useImperativeHandle(
    ref,
    () => ({
      update,
      followTable(top) {
        const next = scaleClearance(height, footer, sheetTop, top) + mapControlInset
        // An initial layout report must not cancel the presentation spring.
        if (!following.current && Math.abs(next - bottom) < 1) return
        following.current = next !== bottom
        translateY.setValue(-next)
      },
    }),
    [update, height, footer, sheetTop, bottom, translateY],
  )
  useEffect(() => {
    following.current = false
  }, [bottom])
  useEffect(() => {
    void update()
    return () => {
      revision.current++
      sampling.current = false
    }
  }, [update, width, styleRevision])
  if (!bar) return null
  return (
    <Animated.View pointerEvents="box-none" style={{ position: 'absolute', alignItems: 'flex-start', bottom: 0, left: 0, transform: [{ translateX }, { translateY }] }}>
      <Host matchContents>
        <ScaleMenu title={'Map scale, ' + bar.label} settings={settings} onChange={onChange}>
          <RNHostView matchContents>
            <View pointerEvents="none" style={{ minHeight: 44, minWidth: 52, justifyContent: 'flex-end' }}>
              <Glass style={styles.scale}>
                <Text maxFontSizeMultiplier={1.35} style={[styles.label, { color: theme.label }]}>
                  {bar.label}
                </Text>
                <ScaleMark design={settings.style} pixels={bar.pixels} />
              </Glass>
            </View>
          </RNHostView>
        </ScaleMenu>
      </Host>
      {streetCredits && (
        <Text pointerEvents="none" maxFontSizeMultiplier={1.2} style={[styles.credit, { color: theme.label, backgroundColor: theme.surface }]}>
          © OpenMapTiles · © OpenStreetMap contributors
        </Text>
      )}
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  credit: { marginTop: 4, paddingHorizontal: 4, paddingVertical: 1, borderRadius: 4, fontSize: 10 },
  scale: { alignItems: 'center', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14 },
  label: { fontSize: 11, lineHeight: 13, fontWeight: '600', fontVariant: ['tabular-nums'] },
})
