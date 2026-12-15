import { FieldGroup, ListItem, Text, TextInput, useNativeState } from '@expo/ui'
import { RowIcon, ROW_ICONS } from '../components/native/RowIcon'
import { SeriesChart } from '../widgets/SeriesChart'
import { recordAction } from './explorerData'
import { Menu, Choose } from '../tools/controls'
import type { Filters } from './linkedViews'
import { useLiveAction } from '../components/useLiveAction'
import { useState, useMemo, useRef, useEffect } from 'react'
import { Alert, Keyboard } from 'react-native'
import { cameraFor } from '@/lib/mapApps/places'
import type { ToolProps } from '../tools/registry'
import { explorerRows, type Frame, type PaintedLayer } from './sources'

type FilterChange = (changes: Filters | ((filters: Filters) => Filters)) => void
function RecordFilters({ facets, onFilter }: { facets: NonNullable<PaintedLayer['facets']>; onFilter: FilterChange }) {
  const [types, openTypes] = useState(false)
  const { locations } = facets
  const selected = locations.find((l) => l.selected)
  const active = facets.types.filter((t) => t.selected)
  return (
    <>
      {facets.types.length ? (
        <FieldGroup.Section title={facets.title}>
          <ListItem onPress={() => openTypes(!types)}>
            {types
              ? 'Hide choices'
              : active.length
                ? active.map((t) => t.label).join(', ')
                : 'All ' + facets.title?.toLowerCase()}
          </ListItem>
          {types
            ? facets.types.map((t) => (
                <ListItem
                  key={t.id}
                  testID={'category-' + t.id}
                  trailing={t.selected ? <RowIcon name={ROW_ICONS.selected} /> : undefined}
                  onPress={() => onFilter((f) => recordAction(f, 'category', t.id))}
                >
                  {t.label + ' · ' + t.count.toLocaleString()}
                </ListItem>
              ))
            : null}
          {active.length ? <ListItem onPress={() => onFilter({ category: '' })}>Clear categories</ListItem> : null}
        </FieldGroup.Section>
      ) : null}
      {locations.length ? (
        <FieldGroup.Section title="Locations">
          <Menu
            title="Focus location"
            options={['All locations', ...locations.map((l) => l.name + ' · ' + l.count)]}
            value={locations.findIndex((l) => l.selected) + 1}
            onChange={(i) => {
              const id = i ? locations[i - 1].id : selected?.id
              if (id) onFilter((f) => recordAction(f, 'focus', id))
            }}
          />
          <Menu
            title="Exclude locations"
            options={['Exclude locations', ...locations.map((l) => (l.excluded ? 'Restore ' : 'Exclude ') + l.name)]}
            value={0}
            onChange={(i) => {
              if (i) onFilter((f) => recordAction(f, 'exclude', locations[i - 1].id))
            }}
          />
          {locations
            .filter((l) => l.excluded)
            .map((l) => (
              <ListItem key={l.id} onPress={() => onFilter((f) => recordAction(f, 'exclude', l.id))}>
                {'Restore ' + l.name}
              </ListItem>
            ))}
        </FieldGroup.Section>
      ) : null}
    </>
  )
}

export function ProjectFeatures({
  frame,
  host,
  onFilter,
  query,
}: {
  query?: string
  frame: Frame
  host: ToolProps
  onFilter?: FilterChange
}) {
  const search = useNativeState(query ?? '')
  const pending = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(pending.current), [])
  const panel = frame.layers.find((l) => l.controls)
  const controls = panel?.controls ?? []
  const focus = panel?.facets?.locations.find((l) => l.selected)
  const decades = panel?.facets?.decades ?? []
  const timeline = panel?.facets?.timeline
  const focusId = focus?.id
  const selectedPoint = focusId
    ? panel?.source?.features.find((f) => f.properties?.id === focusId)?.geometry
    : undefined
  const [lng, lat] = selectedPoint?.type === 'Point' ? selectedPoint.coordinates : []
  const center = useLiveAction((lng: number, lat: number, z: number) => {
    const target = { lng, lat, z: Math.max(z, 8) }
    host.reader?.focusArea(target, 'half')
    host.preview(target)
  })
  const currentView = useLiveAction(host.currentView)
  useEffect(() => {
    if (!focusId || lng === undefined || lat === undefined) return
    let live = true
    void Promise.resolve(currentView())
      .catch(() => undefined)
      .then((view) => {
        if (live) center(lng, lat, view?.camera.z ?? 8)
      })
    return () => {
      live = false
    }
  }, [focusId, lng, lat, currentView, center])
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
      {timeline && onFilter && decades.length ? (
        <SeriesChart
          title="Timeline"
          dates={decades.map((d) => d.decade + 's')}
          first={decades.map((d) => d.total)}
          names={['Publications']}
          unit=""
          minimum={0}
          index={Math.max(
            0,
            decades.findIndex((d) => d.selected),
          )}
          onSelect={(i) => onFilter({ timelineDecade: String(decades[i].decade) })}
          control={<ListItem onPress={() => onFilter({ timeline: '' })}>Hide timeline</ListItem>}
        />
      ) : null}
      {onFilter && panel ? (
        <FieldGroup.Section title="Explore">
          {panel.summary ? <Text>{panel.summary}</Text> : null}
          {focus ? (
            <ListItem onPress={() => onFilter((f) => recordAction(f, 'focus', focus.id))}>
              {'Clear ' + focus.name}
            </ListItem>
          ) : null}
          {focus ? (
            <Text>
              {panel.source?.features.find((f) => f.properties?.id === focus.id)?.properties?.detail ?? 'No matches'}
            </Text>
          ) : null}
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
          {decades.length && !timeline ? (
            <ListItem onPress={() => onFilter({ timeline: 'on' })}>Show timeline</ListItem>
          ) : null}
          {panel.facets ? (
            <ListItem
              onPress={() => {
                clearTimeout(pending.current)
                search.set('')
                onFilter({
                  category: '',
                  exclude: '',
                  location: '',
                  list: '',
                  decade: '',
                  timeline: '',
                  timelineDecade: '',
                  query: '',
                })
              }}
            >
              Clear filters
            </ListItem>
          ) : null}
        </FieldGroup.Section>
      ) : null}
      {panel?.facets && onFilter ? <RecordFilters facets={panel.facets} onFilter={onFilter} /> : null}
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
          if (panel?.proportional && onFilter) {
            const id = panel.source?.features.find((f) => f.geometry === place.geometry)?.properties?.id
            if (typeof id === 'string' && id !== focus?.id) {
              onFilter((f) => recordAction(f, 'focus', id))
              return
            }
          }
          host.reader?.focusArea(target, 'half')
          host.preview(target)
        }}
      />
    </>
  )
}
