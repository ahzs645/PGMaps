import type { MapRef } from '@maplibre/maplibre-react-native'
import { useCallback, useEffect, useImperativeHandle, useRef, useState, type Ref, type RefObject } from 'react'
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { measureMapScale } from '../maps/mapScale'
import { useTheme } from './theme'

export type MapScaleHandle = { update(pitch: number): void; hide(): void }

type Props = {
  ref: Ref<MapScaleHandle>
  map: RefObject<MapRef | null>
  top: number
  right: number
  styleRevision: number
}

/** Keep measurement updates out of the layer tree. Only the latest settled
 * camera may supply a distance, including after rotation or a style change. */
export function MapScale({ ref, map, top, right, styleRevision }: Props) {
  const theme = useTheme()
  const { width, height } = useWindowDimensions()
  const [bar, setBar] = useState<Awaited<ReturnType<typeof measureMapScale>>>(null)
  const revision = useRef(0)
  const update = useCallback(
    async (pitch?: number) => {
      const current = map.current
      if (!current) return
      const request = ++revision.current
      try {
        const angle = pitch ?? (await current.getViewState()).pitch
        const scale = await measureMapScale(current, height, angle)
        if (request === revision.current) setBar(scale)
      } catch {
        if (request === revision.current) setBar(null)
      }
    },
    [height, map],
  )
  useImperativeHandle(
    ref,
    () => ({
      update,
      hide() {
        revision.current++
        setBar(null)
      },
    }),
    [update],
  )
  useEffect(() => {
    void update()
    return () => {
      revision.current++
    }
  }, [update, width, styleRevision])
  if (!bar) return null
  return (
    <View
      pointerEvents="none"
      accessible
      accessibilityLabel={'Map scale, ' + bar.label}
      testID="map-scale"
      style={[styles.scale, { top, right, backgroundColor: theme.surface }]}
    >
      <Text maxFontSizeMultiplier={1.35} style={[styles.label, { color: theme.label }]}>
        {bar.label}
      </Text>
      <View style={[styles.line, { width: bar.pixels, borderColor: theme.label }]} />
    </View>
  )
}

const styles = StyleSheet.create({
  scale: { position: 'absolute', alignItems: 'center', paddingHorizontal: 7, paddingVertical: 4, borderRadius: 7 },
  label: { fontSize: 11, lineHeight: 13, fontWeight: '600', fontVariant: ['tabular-nums'] },
  line: { height: 5, borderLeftWidth: 2, borderRightWidth: 2, borderBottomWidth: 2 },
})
