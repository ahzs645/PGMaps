import { FieldGroup, ListItem, Text, TextInput, useNativeState } from '@expo/ui'
import { Menu, Choose } from '../tools/controls'
import type { Filters } from './linkedViews'
import { useMemo, useRef, useEffect } from 'react'
import { Alert, Keyboard } from 'react-native'
import { cameraFor } from '@/lib/mapApps/places'
import type { ToolProps } from '../tools/registry'
import { explorerRows, type Frame } from './sources'

export function ProjectFeatures({
  frame,
  host,
  onFilter,
  query,
}: {
  query?: string
  frame: Frame
  host: ToolProps
  onFilter?: (changes: Filters) => void
}) {
  const search = useNativeState(query ?? '')
  const pending = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(pending.current), [])
  const panel = frame.layers.find((l) => l.controls)
  const controls = panel?.controls ?? []
  const primary = controls.find((c) => c.key === 'indicator')
  const secondary = controls.find((c) => c.key === 'compare')
  const rows = useMemo(() => panel?.records?.rows ?? explorerRows(frame), [frame, panel])
  if (!frame.explorer || (!panel && !rows.length)) return null
  const subject =
    frame.explorer === 'locations'
      ? 'research locations'
      : frame.explorer === 'pins'
        ? 'story pins'
        : frame.explorer === 'airports'
          ? 'flights and airports'
          : 'areas'
  return (
    <>
      {onFilter && panel ? (
        <FieldGroup.Section title="Explore">
          {panel.search ? (
            <TextInput
              value={search}
              placeholder={panel.search}
              accessibilityLabel={panel.search}
              returnKeyType="done"
              onChangeText={(query) => {
                clearTimeout(pending.current)
                pending.current = setTimeout(() => onFilter({ query }), 220)
              }}
            />
          ) : null}
          {controls.map((c) => (
            <Menu
              key={c.key}
              title={c.title}
              options={c.labels.map((l) =>
                c.key === 'hub' || c.key === 'destination' || c.key === 'indicator' || c.key === 'compare'
                  ? c.title + ' · ' + l
                  : l,
              )}
              value={Math.max(0, c.values.indexOf(c.selected))}
              onChange={(i) => onFilter({ [c.key]: c.values[i], ...(c.key === 'hub' ? { destination: '' } : {}) })}
            />
          ))}
          {primary && secondary ? (
            <ListItem
              testID="swap-indicators"
              onPress={() => onFilter({ indicator: secondary.selected, compare: primary.selected })}
            >
              Swap indicators
            </ListItem>
          ) : null}
          {panel.summary ? <Text>{panel.summary}</Text> : null}
        </FieldGroup.Section>
      ) : null}
      <Choose
        browse
        externalSearch={!!onFilter && !!panel?.search}
        options={rows}
        label={rows.length.toLocaleString() + ' ' + (panel?.records?.label ?? subject)}
        prompt={'Search ' + subject}
        onPick={(place) => {
          if (panel?.records) {
            Keyboard.dismiss()
            Alert.alert(place.title, place.detail.join('\n'))
            return
          }
          const camera = place.geometry && cameraFor(place.geometry)
          if (!camera) return
          Keyboard.dismiss()
          const target = place.geometry?.type === 'Point' ? { ...camera, z: 11 } : camera
          host.reader?.focusArea(target, 'half')
          host.preview(target)
        }}
      />
    </>
  )
}
