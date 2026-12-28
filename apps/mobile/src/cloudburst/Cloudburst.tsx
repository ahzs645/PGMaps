import { memo, useState } from 'react'
import { Modal, Text, View } from 'react-native'
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context'
import { FieldGroup, Host, ListItem, Switch } from '@expo/ui'
import {
  credits,
  defaults,
  destinations,
  galleryPrompt,
  heightLabel,
  landHint,
  layers,
  nameFor,
  ramp,
  tools,
  volumeLabel,
  type Options,
  type Command,
} from '@/lib/cloudburst/model'
import type { Report, Request } from '@/components/map/cloudburst'
import type { Fix } from '../location/useLocation'
import { ActionButton, mapHeader, RoundButton } from '../components/MapChrome'
import { Sheet, useSheetSearch } from '../components/native/Sheet'
import { Progress } from '../components/native/Progress'
import { Supporting } from '../components/native/Supporting'
import { RowIcon, ROW_ICONS } from '../components/native/RowIcon'
import { useTheme } from '../components/theme'
import { useLiveAction } from '../components/useLiveAction'
import TerrainDOM from './TerrainDOM'

const MapView = memo(TerrainDOM)
const dom = {
  style: { flex: 1 },
  scrollEnabled: false,
  bounces: false,
  automaticallyAdjustContentInsets: false,
  contentInsetAdjustmentBehavior: 'never' as const,
  unstable_useExpoModulesBridge: false,
}
type Props = { close(): void; fix: Fix | null }
export function Cloudburst({ close, fix }: Props) {
  const theme = useTheme()
  const [menu, open] = useState<'settings' | 'gallery'>()
  const [query, search] = useState('')
  const value = useSheetSearch('')
  const places = destinations(query)
  const [options, set] = useState<Options>(defaults)
  const [request, send] = useState<Request>()
  const [{ reading: r, error, loading }, update] = useState<Report>({ loading: true })
  const report = useLiveAction(async (status: Report) => update(status))
  const act = useLiveAction((action: Command) => {
    send((last) => ({ id: (last?.id ?? 0) + 1, action }))
    open(undefined)
  })
  const title = r ? (nameFor(r.view) ?? r.view.lat.toFixed(4) + ', ' + r.view.lon.toFixed(4)) : 'Cloudburst'
  const text = { color: theme.label, textAlign: 'center' as const }
  const unit = options.unit
  return (
    <Modal
      visible
      presentationStyle="fullScreen"
      supportedOrientations={['portrait', 'landscape']}
      onRequestClose={() => (menu ? open(undefined) : close())}
    >
      <SafeAreaProvider style={{ backgroundColor: theme.tableSurface }}>
        <SafeAreaView style={{ flex: 1 }}>
          <View style={{ ...mapHeader.row, paddingHorizontal: 10, paddingVertical: 4 }}>
            <RoundButton label="Close Cloudburst" symbol="cancel" onPress={close} />
            <Text numberOfLines={1} style={{ ...text, flex: 1, fontSize: 17, fontWeight: '600' }}>
              {title}
            </Text>
            <RoundButton
              label="Gallery"
              symbol="pack"
              onPress={() => {
                value.set('')
                search('')
                open('gallery')
              }}
            />
            <RoundButton label="Map settings" symbol="layers" onPress={() => open('settings')} />
          </View>
          <View style={{ flex: 1 }}>
            <MapView dom={dom} options={options} request={request} report={report} />
          </View>
          <View style={{ gap: 6, padding: 8 }}>
            {error || (r && !r.detail && !loading) ? (
              <View style={{ ...mapHeader.row }}>
                <Text style={{ ...text, flex: 1 }}>{error ?? 'Map detail unavailable.'}</Text>
                <ActionButton label="Retry" symbol="retry" onPress={() => act('retry')} />
              </View>
            ) : null}
            <View style={{ ...mapHeader.row }}>
              {r ? (
                <>
                  <View style={{ flex: 1, gap: 5 }}>
                    <Text style={{ ...text, fontSize: 12 }} adjustsFontSizeToFit numberOfLines={1}>
                      {loading ? 'Loading terrain…' : heightLabel(r.min, unit) + ' – ' + heightLabel(r.max, unit)}
                    </Text>
                    <View style={{ height: 6, flexDirection: 'row', borderRadius: 3, overflow: 'hidden' }}>
                      {ramp.map((color) => (
                        <View key={color} style={{ flex: 1, backgroundColor: color }} />
                      ))}
                    </View>
                  </View>
                  <View style={{ flex: 1, gap: 5 }}>
                    <Text style={{ ...text, fontSize: 12 }} adjustsFontSizeToFit numberOfLines={1}>
                      {volumeLabel(r.volume, unit)}
                    </Text>
                    <Host style={{ height: 6 }}>
                      <Progress value={r.remaining} />
                    </Host>
                  </View>
                </>
              ) : (
                <Text style={{ ...text, flex: 1 }}>{loading ? 'Loading terrain…' : ''}</Text>
              )}
              <ActionButton
                label="Drain"
                symbol="undo"
                testID="cloud-drain"
                disabled={!r?.volume}
                onPress={() => act('drain')}
              />
            </View>
            <Text style={{ ...text, fontSize: 13 }}>{tools.find((t) => t.value === options.tool)?.hint}</Text>
            <View style={{ ...mapHeader.row, justifyContent: 'center', gap: 4 }}>
              {tools.map((t) => (
                <ActionButton
                  key={t.value}
                  testID={'cloud-' + t.value}
                  label={t.label}
                  symbol={t.value}
                  primary={options.tool === t.value}
                  onPress={() => set({ ...options, tool: t.value })}
                />
              ))}
            </View>
            <Text style={{ ...text, fontSize: 10, color: theme.secondaryLabel }}>{credits}</Text>
          </View>
          <Sheet
            title={menu === 'gallery' ? 'Gallery' : 'Map settings'}
            visible={!!menu}
            search={
              menu === 'gallery' ? { value, hasText: !!query, prompt: galleryPrompt, onChange: search } : undefined
            }
            onClose={() => open(undefined)}
          >
            {menu === 'gallery' ? (
              <>
                <FieldGroup.Section>
                  <ListItem
                    testID="cloud-locate"
                    leading={<RowIcon name={ROW_ICONS.gps} />}
                    supportingText={
                      !fix ? <Supporting>Waiting for a position. Check location permission.</Supporting> : undefined
                    }
                    onPress={() => {
                      if (fix) act({ lat: fix.lat, lon: fix.lon, zoom: 15 })
                    }}
                  >
                    My location
                  </ListItem>
                </FieldGroup.Section>
                <FieldGroup.Section title="Landscapes">
                  {!places.length ? (
                    <Supporting>Try a gallery name or coordinates like 53.915, -122.80.</Supporting>
                  ) : null}
                  {places.map((p, i) => (
                    <ListItem
                      key={p.name}
                      testID={'cloud-place-' + i}
                      supportingText={<Supporting>{p.region}</Supporting>}
                      onPress={() => act(p)}
                    >
                      {p.name}
                    </ListItem>
                  ))}
                </FieldGroup.Section>
              </>
            ) : (
              <>
                <FieldGroup.Section title="Map detail">
                  {layers.map(([key, label]) => (
                    <Switch
                      key={key}
                      label={label}
                      value={options[key]}
                      onValueChange={() => set({ ...options, [key]: !options[key] })}
                    />
                  ))}
                  {options.land ? <Supporting>{landHint}</Supporting> : null}
                  <Switch
                    label="Use feet"
                    value={unit === 'ft'}
                    onValueChange={() => set({ ...options, unit: unit === 'm' ? 'ft' : 'm' })}
                  />
                </FieldGroup.Section>
                <FieldGroup.Section title="View">
                  <ListItem onPress={() => act('in')}>Zoom in</ListItem>
                  <ListItem onPress={() => act('out')}>Zoom out</ListItem>
                  <ListItem onPress={() => act('north')}>Face north</ListItem>
                </FieldGroup.Section>
                <FieldGroup.Section>
                  <Supporting>
                    Drag to pan. Hold still first to control rain. Use two fingers to pan, pinch or rotate. Changing
                    areas resets rain. Drain clears added rain and leaves mapped rivers flowing. Height is exaggerated.
                    Runoff is illustrative and excludes soil, buildings and storm drains.
                  </Supporting>
                </FieldGroup.Section>
              </>
            )}
          </Sheet>
        </SafeAreaView>
      </SafeAreaProvider>
    </Modal>
  )
}
