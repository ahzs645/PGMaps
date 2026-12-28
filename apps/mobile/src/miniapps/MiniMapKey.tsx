import { Host, RNHostView } from '@expo/ui'
import { useEffect, useState, type RefObject } from 'react'
import type { MapRef } from '@maplibre/maplibre-react-native'
import { MapEntry } from '../components/native/MapEntry'
import { Pressable, Text, View } from 'react-native'
import { SymbolView } from 'expo-symbols'
import type { MiniAppManifest } from '@/lib/mapApps/miniApp'
import { ratingLabel, ratingNote, type RatingId } from '@/lib/mapApps/trailRatings'
import type { trailLegend, TrailKeySection } from '@/lib/mapApps/miniMapStyle'
import { useMapTheme } from '../components/theme'
import { LegendGroup, Swatch } from '../maps/Legend'

export function MiniMapKey({
  manifest,
  ratings,
  map,
  refresh,
  styleRevision,
  hidden,
  toggleLayer,
  rating,
  setRating,
  labels,
  toggle,
}: {
  manifest: MiniAppManifest
  ratings: ReturnType<typeof trailLegend>
  map: RefObject<MapRef | null>
  refresh: RefObject<(() => void) | null>
  styleRevision: number
  hidden: string[]
  toggleLayer(id: string): void
  rating: RatingId
  setRating(id: RatingId): void
  labels: boolean
  toggle(): void
}) {
  const { single, choose, choices } = ratings
  const [result, setResult] = useState<{ ratings: typeof ratings; sections: TrailKeySection[] }>()
  const sections = result?.ratings === ratings ? result.sections : []

  // Only the open legend subscribes. Coalesce the camera and tile callbacks
  // and ignore results from a previous view, style, layer choice or mode.
  useEffect(() => {
    if (!styleRevision || !ratings.layerIds.length) return
    const layers = ratings.layerIds.map((id) => 'mini-' + id)
    let timer: ReturnType<typeof setTimeout>
    let revision = 0
    function schedule() {
      clearTimeout(timer)
      const current = ++revision
      timer = setTimeout(async () => {
        const features = await map.current?.queryRenderedFeatures({ layers }).catch(() => undefined)
        if (features && current === revision) setResult({ ratings, sections: ratings.inView(features) })
      }, 140)
    }
    refresh.current = schedule
    schedule()
    return () => {
      ++revision
      clearTimeout(timer)
      refresh.current = null
    }
  }, [map, refresh, ratings, styleRevision])
  const visible = !single || !hidden.includes(single)
  const theme = useMapTheme()
  if (!manifest.layers.some((l) => l.geometry === 'line')) return null
  const style = { flexDirection: 'row' as const, alignItems: 'center' as const, minHeight: 34, gap: 7 }
  const text = { color: theme.label, fontSize: 13 }
  return (
    <>
      <Pressable
        accessibilityRole="switch"
        accessibilityState={{ checked: labels }}
        accessibilityLabel="Line labels"
        style={style}
        onPress={toggle}
      >
        <SymbolView name={{ ios: 'textformat', android: 'text_fields' }} size={14} tintColor={theme.label} />
        <Text style={text}>Line labels</Text>
        <View style={{ marginLeft: 'auto' }}>
          <SymbolView
            name={labels ? { ios: 'checkmark', android: 'check' } : { ios: 'eye.slash', android: 'visibility_off' }}
            size={14}
            tintColor={labels ? theme.tint : theme.secondaryLabel}
          />
        </View>
      </Pressable>

      {choose ? (
        <View style={{ ...style, gap: 3 }}>
          {single ? (
            <Pressable
              accessibilityRole="switch"
              accessibilityLabel="Show trails"
              accessibilityState={{ checked: visible }}
              onPress={() => toggleLayer(single)}
              style={{ ...style, minHeight: 40, flexGrow: 1, flexShrink: 1 }}
            >
              <SymbolView
                name={visible ? { ios: 'eye', android: 'visibility' } : { ios: 'eye.slash', android: 'visibility_off' }}
                size={15}
                tintColor={visible ? theme.tint : theme.secondaryLabel}
              />
              <Text
                style={{
                  ...text,
                  fontWeight: '600',
                  flexShrink: 1,
                  color: visible ? theme.label : theme.secondaryLabel,
                }}
              >
                {ratings.title}
              </Text>
            </Pressable>
          ) : (
            <Text style={{ ...text, fontWeight: '600', flexGrow: 1, flexShrink: 1 }}>{ratings.title}</Text>
          )}
          <Host matchContents>
            <MapEntry
              title="Trail colours"
              id="mini-map-ratings"
              actions={choices.map((id) => ({
                id: 'mini-map-' + id,
                label: ratingLabel(id),
                selected: rating === id,
                onPress: () => setRating(id),
              }))}
            >
              <RNHostView matchContents>
                <View
                  pointerEvents="none"
                  style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}
                >
                  <SymbolView name={{ ios: 'ellipsis', android: 'more_horiz' }} size={18} tintColor={theme.tint} />
                </View>
              </RNHostView>
            </MapEntry>
          </Host>
        </View>
      ) : null}
      {choose && rating !== 'source' ? (
        <Text style={{ color: theme.secondaryLabel, fontSize: 12, paddingBottom: 4 }}>{ratingNote(rating)}</Text>
      ) : null}
      {sections.map(({ title, items }) => (
        <LegendGroup key={title} divided title={!choose || title !== ratings.title ? title : undefined}>
          {items.map((entry) => (
            <View key={entry.label} style={{ ...style, minHeight: 23 }}>
              <Swatch color={entry.color} symbol="line" small />
              <Text style={{ ...text, flexShrink: 1 }}>{entry.label}</Text>
            </View>
          ))}
        </LegendGroup>
      ))}
    </>
  )
}
