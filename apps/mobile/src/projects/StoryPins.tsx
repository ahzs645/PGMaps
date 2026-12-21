import { Marker } from '@maplibre/maplibre-react-native'
import { Alert, StyleSheet, Text, View } from 'react-native'
import { storyPin, tourMarker } from '@/lib/mapApps/storyNavigation'
import { useStoryTheme } from '../components/theme'
import type { StoryTour } from './reading'
import type { Frame } from './sources'

export function stopColors(dark: boolean) {
  return dark
    ? { ink: '#ffffff', paper: '#000000', border: '#888888' }
    : { ink: '#202525', paper: '#ffffff', border: '#a0a7a7' }
}

// Only the few authored story places use annotation views. Observations and
// other large datasets stay in native style layers. These labels also work
// on a downloaded basemap without a font server.
export function StoryPins({
  frame,
  tour,
  palette,
  interactive,
}: {
  frame: Frame
  palette?: 'paper' | 'ink'
  tour?: StoryTour
  interactive: boolean
}) {
  const theme = useStoryTheme(palette)
  const { ink, paper } = stopColors(theme.dark)
  if (tour?.stops.some((s) => s.point))
    return (
      <>
        {tour.stops.map((stop, i) => {
          if (!stop.point) return null
          const marker = tourMarker(stop.number ?? i + 1, stop.label, stop.choice === tour.choice)
          const key = 'tour-' + tour.chapter + '-' + stop.choice
          return (
            <Marker
              key={key}
              id={key}
              lngLat={stop.point}
              anchor="center"
              accessibilityRole="button"
              accessibilityLabel={marker.label}
              accessibilityState={{ selected: marker.selected }}
              onPress={interactive ? () => tour.jump(stop.choice) : undefined}
            >
              <View collapsable={false} style={styles.target}>
                <View
                  style={[
                    styles.shadow,
                    styles.number,
                    {
                      width: marker.size,
                      height: marker.size,
                      borderRadius: marker.size / 2,
                      borderWidth: marker.border,
                      borderColor: ink,
                      backgroundColor: marker.selected ? ink : paper,
                    },
                  ]}
                >
                  <Text
                    maxFontSizeMultiplier={1.35}
                    style={[styles.numberText, { color: marker.selected ? paper : ink }]}
                  >
                    {marker.number}
                  </Text>
                </View>
              </View>
            </Marker>
          )
        })}
      </>
    )
  return (
    <>
      {frame.pins.features.map((f, i) => {
        if (f.geometry.type !== 'Point' || !f.properties) return null
        const [lng, lat] = f.geometry.coordinates
        const { label, note, color } = f.properties
        const key = 'story-place-' + frame.chapter + '-' + i
        return (
          <Marker
            key={key}
            id={key}
            lngLat={[lng, lat]}
            anchor="bottom"
            accessibilityRole="button"
            accessibilityLabel={String(label)}
            onPress={interactive ? () => Alert.alert(String(label), String(note ?? '')) : undefined}
          >
            <View collapsable={false} style={{ alignItems: 'center' }}>
              <View style={[styles.shadow, styles.label, { backgroundColor: palette ? theme.label : ink }]}>
                <Text
                  maxFontSizeMultiplier={1.35}
                  numberOfLines={1}
                  style={[styles.text, { color: palette ? theme.card : paper }]}
                >
                  {label}
                </Text>
              </View>
              <View style={[styles.dot, styles.shadow, { backgroundColor: color }]} />
            </View>
          </Marker>
        )
      })}
    </>
  )
}
const styles = StyleSheet.create({
  target: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  number: { alignItems: 'center', justifyContent: 'center' },
  numberText: { fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'] },
  label: { maxWidth: 220, paddingVertical: 4, paddingHorizontal: 8, borderRadius: 6, marginBottom: storyPin.gap },
  text: { fontSize: storyPin.labelSize, lineHeight: 16, fontWeight: '600' },
  dot: {
    height: storyPin.diameter,
    width: storyPin.diameter,
    borderRadius: storyPin.diameter / 2,
    borderWidth: storyPin.border,
    borderColor: 'white',
  },
  shadow: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 1 },
    shadowRadius: 4,
    shadowOpacity: 0.36,
    elevation: 3,
  },
})
