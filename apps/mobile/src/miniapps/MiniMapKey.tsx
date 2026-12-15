import { hikingScale } from '@/lib/mapApps/trailDetails'
import { useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { SymbolView } from 'expo-symbols'
import type { MiniAppManifest } from '@/lib/mapApps/miniApp'
import { miniMapPalette } from '@/lib/mapApps/miniMapStyle'
import { useTheme } from '../components/theme'
import { Swatch } from '../maps/Legend'

export function MiniMapKey({
  manifest,
  hiking,
  sourceRatings,
  toggleRatings,
  labels,
  toggle,
}: {
  manifest: MiniAppManifest
  hiking: boolean
  sourceRatings: boolean
  toggleRatings?: () => void
  labels: boolean
  toggle(): void
}) {
  const [show, setShow] = useState<string>()
  const theme = useTheme()
  const palette = miniMapPalette(manifest)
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
      {toggleRatings ? (
        <Pressable
          testID="mini-map-estimates"
          accessibilityRole="switch"
          accessibilityState={{ checked: !sourceRatings }}
          accessibilityLabel="Use hiking estimates"
          style={style}
          onPress={toggleRatings}
        >
          <SymbolView name={{ ios: 'figure.hiking', android: 'hiking' }} size={14} tintColor={theme.label} />
          <Text style={text}>Use hiking estimates</Text>
          <View style={{ marginLeft: 'auto' }}>
            <SymbolView
              name={
                sourceRatings
                  ? { ios: 'circle', android: 'radio_button_unchecked' }
                  : { ios: 'checkmark.circle.fill', android: 'check_circle' }
              }
              size={14}
              tintColor={sourceRatings ? theme.secondaryLabel : theme.tint}
            />
          </View>
        </Pressable>
      ) : null}
      {[
        ...(hiking && !sourceRatings ? [{ title: 'Est. hiking effort', items: hikingScale }] : []),
        ...(palette.length && (!toggleRatings || sourceRatings)
          ? [{ title: hiking ? 'Source ratings' : 'Difficulty', items: palette }]
          : []),
      ].map(({ title, items }) => (
        <View key={title}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: show === title }}
            accessibilityLabel={title}
            style={style}
            onPress={() => setShow(show === title ? undefined : title)}
          >
            <SymbolView name={{ ios: 'mountain.2', android: 'landscape' }} size={14} tintColor={theme.label} />
            <Text style={text}>{title}</Text>
            <View style={{ marginLeft: 'auto' }}>
              <SymbolView
                name={
                  show === title
                    ? { ios: 'chevron.up', android: 'expand_less' }
                    : { ios: 'chevron.down', android: 'expand_more' }
                }
                size={12}
                tintColor={theme.secondaryLabel}
              />
            </View>
          </Pressable>
          {show === title &&
            items.map((entry) => (
              <View key={entry.label} style={{ ...style, minHeight: 24 }}>
                <Swatch color={entry.color} symbol="line" small />
                <Text style={text}>{entry.label}</Text>
              </View>
            ))}
        </View>
      ))}
    </>
  )
}
