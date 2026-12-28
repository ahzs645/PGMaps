import { memo, useMemo } from 'react'
import { useLiveAction } from '../../components/useLiveAction'
import { Column, FieldGroup, RNHostView, Row, Spacer, Text } from '@expo/ui'
import { SymbolView, type SymbolViewProps } from 'expo-symbols'
import { useWindowDimensions, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { findMaps, mapApp, MAP_TOPICS, type MapApp, type MapAppId, type MapTone } from '@/lib/mapApps/catalogue'
import { ROW_ICONS } from '../../components/native/RowIcon'
import { BareRow } from '../../components/native/BareRow'
import { MapEntry } from '../../components/native/MapEntry'
import type { MapEntryProps } from '../../components/native/MapEntry.types'
import type { Workspace } from '../../maps/useMapWorkspace'
import { sizeLabel, type SavedMiniApp } from '../../miniapps/files'
import type { MapLibrary } from '../../miniapps/useMapLibrary'
import { areaDownloadLabel, canDownloadArea, mapDownloads } from '../../offline/area'
import { formRowMargins, useTheme } from '../../components/theme'
import {
  indoorEntry,
  isIndoorDefault,
  isIndoorMap,
  miniDefault,
  type IndoorEntry,
  type RecentMap,
} from '../../indoor/catalogue'
import { skiEntry, firstHill, matchingHills, type SkiDestination } from '../../ski/catalogue'
import { hasRide, skiMaps } from '@/pages/dev-ski-hills/skiDestinations'
import { matchesCampus } from '../../indoor/model'

const symbols = {
  explorer: { ios: 'safari.fill', android: 'explore' },
  food: ROW_ICONS.dining,
  parks: ROW_ICONS.trail,
  transit: ROW_ICONS.bus,
  ev: { ios: 'bolt.car.fill', android: 'ev_station' },
  projects: ROW_ICONS.story,
  air: { ios: 'wind', android: 'air' },
  heatShade: { ios: 'sun.max.fill', android: 'wb_sunny' },
  water: { ios: 'drop.fill', android: 'water_drop' },
  flood: { ios: 'water.waves', android: 'waves' },
  drought: { ios: 'sun.haze.fill', android: 'sunny' },
  monitoring: { ios: 'waveform.path.ecg', android: 'monitor_heart' },
  canue: { ios: 'cloud.sun.fill', android: 'cloud' },
  openLitterMap: { ios: 'trash.fill', android: 'delete' },
  census: { ios: 'person.3.fill', android: 'groups' },
  crime: { ios: 'shield.fill', android: 'shield' },
  walkability: { ios: 'figure.walk', android: 'directions_walk' },
  network: { ios: 'antenna.radiowaves.left.and.right', android: 'cell_tower' },
  icbc: { ios: 'car.fill', android: 'directions_car' },
  wars: { ios: 'pawprint.fill', android: 'pets' },
  assessment: { ios: 'house.fill', android: 'home' },
  parcelmap: { ios: 'square.split.2x2', android: 'grid_view' },
  bcer: { ios: 'flame.fill', android: 'local_fire_department' },
  remediation: { ios: 'leaf.fill', android: 'eco' },
  index: ROW_ICONS.chart,
  density: { ios: 'circle.grid.3x3.fill', android: 'apps' },
  correlate: { ios: 'chart.xyaxis.line', android: 'show_chart' },
} satisfies Record<MapAppId, SymbolViewProps['name']>
const tones = {
  blue: '#2467C9',
  green: '#178452',
  orange: '#D25A19',
  sky: '#087EBA',
  teal: '#07847F',
  indigo: '#5356BE',
  amber: '#B9750B',
  violet: '#8650C7',
  rose: '#C04168',
} satisfies Record<MapTone, string>

type CatalogueMap = MapApp | SavedMiniApp | IndoorEntry | typeof skiEntry
const mapKey = (app: CatalogueMap) => ('manifest' in app ? app.key : app.id)
const isIndoor = (app: CatalogueMap): app is IndoorEntry => !('manifest' in app) && isIndoorMap(app.id)
const skiSymbol = { ios: 'figure.skiing.downhill', android: 'downhill_skiing' } as const
const indoorSymbol = { ios: 'building.2.fill', android: 'apartment' } as const

export function MapIcon({
  app,
  size,
  selected,
  downloaded,
}: {
  app: CatalogueMap
  size: number
  selected?: boolean
  downloaded?: boolean
}) {
  const theme = useTheme()
  return (
    <View
      style={{
        width: size,
        height: size,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: size * 0.28,
        backgroundColor: 'manifest' in app ? tones.teal : tones[app.tone],
      }}
    >
      <SymbolView
        name={
          'manifest' in app
            ? { ios: 'map.fill', android: 'map' }
            : isIndoor(app)
              ? indoorSymbol
              : app.id === skiEntry.id
                ? skiSymbol
                : symbols[app.id]
        }
        size={size / 2}
        tintColor="#ffffff"
      />
      {selected || downloaded ? (
        <View
          style={{
            position: 'absolute',
            bottom: -3,
            right: -4,
            backgroundColor: selected ? theme.tint : theme.tableSurface,
            borderRadius: 11,
            borderWidth: 2,
            borderColor: theme.tableSurface,
            width: 22,
            height: 22,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {selected ? (
            <SymbolView name={ROW_ICONS.selected} size={12} tintColor={theme.onTint} />
          ) : (
            <SymbolView
              name={{ ios: 'arrow.down.circle.fill', android: 'offline_pin' }}
              size={18}
              tintColor={theme.secondaryLabel}
            />
          )}
        </View>
      ) : null}
    </View>
  )
}

// Menu actions use current filters and bounds even after the card has been
// reused. A tab change alone doesn't alter the menu or any of its symbols.
export function useMapEntries(w: Workspace, library: MapLibrary) {
  const open = useLiveAction(w.open)
  const setPanel = useLiveAction(w.setPanel)
  const prepareMap = useLiveAction(w.prepareMap)
  const useArea = useLiveAction(w.useArea)
  const openIndoor = useLiveAction(w.openIndoor)
  const openSki = useLiveAction(w.openSki)
  const home = library.home
  const preferred = typeof home === 'object' && 'ski' in home ? home.ski : undefined
  const skiId = w.ski?.id ?? preferred ?? w.skiCopies[0]?.id ?? firstHill
  const skiCopies = w.skiCopies
  const { areas } = w.downloads
  const actions = useMemo(
    () => ({
      open,
      setPanel,
      prepareMap,
      useArea,
      openIndoor,
      openSki,
      skiId,
      skiCopies,
      areas,
      offline: w.offline,
      library,
    }),
    [open, setPanel, prepareMap, useArea, openIndoor, openSki, skiId, skiCopies, areas, w.offline, library],
  )
  const active = w.inField || library.current ? undefined : w.ski ? skiEntry.id : w.indoor ? indoorEntry.id : w.app.id
  return useMemo(() => ({ actions, active }), [actions, active])
}
type Entries = ReturnType<typeof useMapEntries>
type DestinationProps = {
  app: CatalogueMap
  skiTarget?: SkiDestination
  cellWidth?: number
  current?: boolean
}

export function MapDestination({ w, ...props }: DestinationProps & { w: Entries }) {
  return <MapCard {...props} w={w.actions} selected={mapKey(props.app) === w.active} />
}

const MapCard = memo(function MapCard({
  w,
  app,
  skiTarget,
  cellWidth,
  current = false,
  selected,
}: DestinationProps & { w: Entries['actions']; selected: boolean }) {
  if ('manifest' in app) {
    const home = app.key === miniDefault(w.library.home)
    const count = app.manifest.layers.length
    const open = () => w.library.open(app)
    const actions: MapEntryProps['actions'] = [
      { id: 'open', label: 'Open map', icon: 'open', onPress: open },
      {
        id: 'default-mini-' + app.manifest.id,
        label: home ? 'Use Explorer as default' : 'Make default',
        icon: home ? 'starred' : 'star',
        onPress: () => w.library.makeDefault(home ? 'explorer' : { mini: app.key }),
      },
      { id: 'manage', label: 'Manage mini maps', icon: 'manage', onPress: () => w.library.show({}) },
      {
        id: 'remove-mini-' + app.key,
        label: 'Remove from device',
        icon: 'remove',
        destructive: true,
        onPress: () => w.library.confirmRemove(app),
      },
    ]
    return (
      <Card
        app={app}
        cellWidth={cellWidth}
        selected={app.key === w.library.current?.key}
        downloaded
        id={'mini-map-' + app.manifest.id}
        title={app.manifest.title}
        onPress={open}
        actions={actions}
        summary={(home ? 'Default · ' : '') + count + (count === 1 ? ' layer · ' : ' layers · ') + sizeLabel(app.bytes)}
      />
    )
  }
  if (app.id === skiEntry.id) {
    const id = skiTarget?.id ?? w.skiId
    if (!hasRide(id)) {
      const open = () => w.openSki(id)
      return (
        <Card
          app={app}
          cellWidth={cellWidth}
          selected={selected && id === w.skiId}
          downloaded={false}
          id="open-ski-hills"
          title={skiMaps[id].name}
          onPress={open}
          summary="Cross-country trails and snow conditions · Online"
          actions={[{ id: 'open', label: 'Open online map', icon: 'open', onPress: open }]}
        />
      )
    }
    const home = typeof w.library.home === 'object' && 'ski' in w.library.home && w.library.home.ski === id
    const same = selected && id === w.skiId
    const saved = w.skiCopies.some((copy) => copy.id === id)
    const open = () => (same ? w.setPanel(null) : w.openSki(id))
    return (
      <Card
        app={app}
        cellWidth={cellWidth}
        selected={same}
        downloaded={skiTarget ? saved : !!w.skiCopies.length}
        id="open-ski-hills"
        title={app.title}
        onPress={open}
        summary={(home && !current ? 'Default · ' : '') + (skiTarget?.name ?? app.summary)}
        actions={[
          { id: 'open', label: 'Open map', icon: 'open', onPress: open },
          {
            id: 'hills',
            label: 'Choose a hill',
            icon: 'open',
            onPress: () => w.openSki(id, true),
          },
          ...w.skiCopies.map((hill) => ({
            id: 'offline-' + hill.id,
            label: 'Open offline · ' + hill.name,
            icon: 'offline' as const,
            onPress: () => w.openSki(hill.id),
          })),
          {
            id: 'default-map-ski-hills',
            label: home ? 'Use Explorer as default' : 'Make default',
            icon: home ? 'starred' : 'star',
            selected: home,
            onPress: () => w.library.makeDefault(home ? 'explorer' : { ski: id }),
          },
        ]}
      />
    )
  }
  if (isIndoor(app)) {
    const home = isIndoorDefault(w.library.home)
    const open = () => (selected ? w.setPanel(null) : w.openIndoor())
    return (
      <Card
        app={app}
        cellWidth={cellWidth}
        selected={selected}
        downloaded={false}
        id={'open-' + app.id}
        title={app.title}
        onPress={open}
        actions={[
          { id: 'open', label: 'Open map', icon: 'open', onPress: open },
          {
            id: 'default-map-' + app.id,
            label: home ? 'Use Explorer as default' : 'Make default',
            icon: home ? 'starred' : 'star',
            selected: home,
            onPress: () => w.library.makeDefault(home ? 'explorer' : { indoor: app.id }),
          },
        ]}
        summary={(home && !current ? 'Default · ' : '') + app.summary}
      />
    )
  }
  const title = current && w.offline ? w.offline.name : app.title
  const mode = app.id
  const open = () => {
    if (mode !== 'projects' && selected && (current || !w.offline)) w.setPanel(null)
    else void w.open(mode)
  }
  const copies = mapDownloads(w.areas, mode)
  const duplicateNames = copies.length > 1 && copies[0].name === copies[1].name
  const actions: MapEntryProps['actions'] = [
    { id: 'open', label: mode === 'projects' ? 'Browse projects' : 'Open map', icon: 'open', onPress: open },
  ]
  if (canDownloadArea(mode))
    actions.push({
      id: 'download',
      label: areaDownloadLabel(mode),
      icon: 'download',
      onPress: () => w.prepareMap(mode),
    })
  copies.slice(0, 2).forEach((area, index) => {
    actions.push({
      id: area.id,
      label: duplicateNames
        ? index === 0
          ? 'Open latest offline copy'
          : 'Open previous offline copy'
        : 'Open offline · ' + area.name,
      icon: 'offline',
      onPress: () => void w.useArea(area),
    })
  })
  if (copies.length)
    actions.push({ id: 'manage', label: 'Manage downloads', icon: 'manage', onPress: () => w.setPanel('downloads') })
  if (!(current && w.offline)) {
    const home = mode === w.library.home
    actions.push({
      id: 'default-map-' + mode,
      label: home ? (mode === 'explorer' ? 'Default map' : 'Use Explorer as default') : 'Make default',
      icon: home ? 'starred' : 'star',
      selected: home,
      onPress: () => w.library.makeDefault(home ? 'explorer' : mode),
    })
  }
  return (
    <Card
      app={app}
      cellWidth={cellWidth}
      selected={selected}
      downloaded={copies.length > 0}
      id={'mode-' + mode}
      title={title}
      onPress={open}
      actions={actions}
      summary={(w.library.home === mode && !current ? 'Default · ' : '') + app.summary}
    />
  )
})

function Card({
  app,
  cellWidth,
  selected,
  downloaded,
  summary,
  ...entry
}: DestinationProps &
  Omit<MapEntryProps, 'children'> & {
    selected: boolean
    downloaded: boolean
    summary: string
  }) {
  const theme = useTheme()
  const card = { borderRadius: 18, backgroundColor: theme.pageCard }
  const { title } = entry
  const icon = (
    <RNHostView matchContents>
      <MapIcon app={app} size={cellWidth ? 46 : 40} selected={selected} downloaded={downloaded} />
    </RNHostView>
  )
  return (
    <MapEntry {...entry}>
      {cellWidth ? (
        <Column alignment="center" spacing={5} style={{ width: cellWidth, height: 107, ...card }}>
          <Spacer flexible />
          {icon}
          <Text
            numberOfLines={2}
            textStyle={{
              fontSize: 13,
              fontWeight: selected ? '700' : '500',
              textAlign: 'center',
              color: selected ? theme.tint : theme.label,
            }}
          >
            {title}
          </Text>
          <Spacer flexible />
        </Column>
      ) : (
        <Row
          alignment="center"
          spacing={14}
          style={{ width: '100%', paddingVertical: 12, paddingHorizontal: 12, ...card }}
        >
          {icon}
          <Column spacing={3}>
            <Text textStyle={{ fontWeight: '600', color: theme.label }}>{title}</Text>
            <Text textStyle={{ fontSize: 14, color: theme.secondaryLabel }}>{summary}</Text>
          </Column>
          <Spacer flexible />
        </Row>
      )}
    </MapEntry>
  )
}

interface Props {
  miniMaps: SavedMiniApp[]
  w: Entries
  recentMaps: RecentMap[]
  search: string
  list: boolean
}

export function useMapCards(list: boolean) {
  const { width, fontScale } = useWindowDimensions()
  const { left, right } = useSafeAreaInsets()
  const available = width - left - right
  const gap = 9
  // The Maps tab occupies the whole window, including iPad split views.
  const contentWidth = available - formRowMargins(available)
  const columns = Math.max(3, Math.floor((contentWidth + gap) / 145))
  const cellWidth = Math.floor((contentWidth - (columns - 1) * gap) / columns)
  return { columns, gap, cellWidth: list || fontScale > 1.2 || available < 350 ? undefined : cellWidth }
}

export const MapCatalogue = memo(function MapCatalogue({ w, recentMaps, search, list, miniMaps }: Props) {
  const { active } = w
  const apps = findMaps(search)
  const { columns, cellWidth, gap } = useMapCards(list || !!search.trim())
  const recentIds = search.trim() ? [] : recentMaps.slice(0, columns)
  const groups: { topic: string; group: CatalogueMap[] }[] = MAP_TOPICS.map((topic) => ({
    topic,
    group: apps.filter(
      (app) => app.topic === topic && (search.trim() || (app.id !== active && !recentIds.includes(app.id))),
    ),
  }))
  const targets = matchingHills(search)
  const ski = search.trim() ? targets.length > 0 : active !== skiEntry.id && !recentIds.includes(skiEntry.id)
  if (ski) groups[0].group.push(skiEntry)
  const indoor = search.trim()
    ? matchesCampus(search)
    : indoorEntry.id !== active && !recentIds.includes(indoorEntry.id)
  groups.splice(1, 0, { topic: indoorEntry.topic, group: indoor ? [indoorEntry] : [] })
  if (recentIds.length)
    groups.unshift({
      topic: 'Recently opened',
      group: recentIds.map(
        (id): CatalogueMap => (isIndoorMap(id) ? indoorEntry : id === skiEntry.id ? skiEntry : mapApp(id)),
      ),
    })
  const imports = search.trim() ? miniMaps : miniMaps.filter((map) => map.key !== w.actions.library.current?.key)
  if (imports.length) groups.unshift({ topic: 'Mini maps', group: imports })
  return (
    <>
      {groups.map(({ topic, group }) => {
        if (!group.length) return null
        return (
          <FieldGroup.Section key={topic} title={topic}>
            {!cellWidth
              ? group.map((app) => (
                  <BareRow key={mapKey(app)}>
                    <MapDestination w={w} app={app} skiTarget={targets.length === 1 ? targets[0] : undefined} />
                  </BareRow>
                ))
              : Array.from({ length: Math.ceil(group.length / columns) }, (_, row) => (
                  <BareRow key={row}>
                    <Row spacing={gap} style={{ width: '100%', paddingVertical: 2 }}>
                      {group.slice(row * columns, (row + 1) * columns).map((app) => (
                        <MapDestination key={mapKey(app)} w={w} app={app} cellWidth={cellWidth} />
                      ))}
                    </Row>
                  </BareRow>
                ))}
          </FieldGroup.Section>
        )
      })}
    </>
  )
})
