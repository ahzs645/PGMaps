import { Button, FieldGroup, ListItem, RNHostView, Row, Text, Slider, Switch } from '@expo/ui'
import { RowIcon, ROW_ICONS } from '../components/native/RowIcon'
import { FlexibleRow } from '../components/native/FlexibleRow'
import { InfoPopover } from '../components/native/InfoPopover'
import { buttonLabel } from '../components/native/buttonLabel'
import { Supporting } from '../components/native/Supporting'
import { RecordTimeline } from './RecordTimeline'
import { AreaCard, AreaOptions } from './AreaControls'
import { recordAction } from './explorerData'
import { Menu, Choose } from '../tools/controls'
import { RecordResults, type FilterChange } from './RecordResults'
import { Swatch } from '../maps/Legend'
import { useLiveAction } from '../components/useLiveAction'
import { useState, useMemo, useEffect } from 'react'
import { Keyboard } from 'react-native'
import { RESEARCH_BOUNDARY } from '@/maps/project-explorer/adapters/researchMap'
import { ReadOriginal } from './ReadOriginal'
import { cameraFor } from '@/lib/mapApps/places'
import type { ToolProps } from '../tools/registry'
import { explorerRows, type Frame, type PaintedLayer } from './sources'

function RecordFilters({ facets, onFilter }: { facets: NonNullable<PaintedLayer['facets']>; onFilter: FilterChange }) {
  const [types, openTypes] = useState(false)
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
                  leading={<Swatch color={t.color} symbol="point" />}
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
    </>
  )
}

export function ProjectFeatures({
  frame,
  host,
  onFilter,
  onReset,
  onDrill,
  onBack,
  boundary,
}: {
  frame: Frame
  host: ToolProps
  onFilter?: FilterChange
  onReset?: () => void
  onDrill?: () => void
  onBack?: () => void
  boundary?: { visible: boolean; shading: number; shade(n: number): void; toggle(on: boolean): void }
}) {
  const panel = frame.layers.find((l) => l.controls)
  const controls = panel?.controls ?? []
  const focus = panel?.facets?.locations.find((l) => l.selected)
  const region = panel?.facets?.region
  const decades = panel?.facets?.decades ?? []
  const timeline = panel?.facets?.timeline
  const focusId = focus?.id
  const selected = focusId ? panel?.source?.features.find((f) => f.properties?.id === focusId) : undefined
  const selectedPoint = selected?.geometry
  const storyUrl = selected?.properties?.url
  const [lng, lat] = selectedPoint?.type === 'Point' ? selectedPoint.coordinates : []
  const center = useLiveAction((lng: number, lat: number, z: number) => {
    const target = { lng, lat, z: Math.max(z, frame.explorer === 'pins' ? 11 : 8) }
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
  const ranked = onFilter && panel?.facets?.ranking
  const rows = useMemo(() => (ranked ? [] : explorerRows(frame)), [frame, ranked])
  if (!frame.explorer || (!panel && !rows.length)) return null
  const [singular, subject] = {
    locations: ['research location', 'research locations'],
    pins: ['story pin', 'story pins'],
    airports: ['flight or airport', 'flights and airports'],
    areas: ['area', 'areas'],
    census: ['area', 'areas'],
    fallout: ['fallout feature', 'fallout features'],
    msp: ['MSP facility', 'MSP facilities'],
    'climate-vulnerability': ['postal area', 'postal areas'],
    'wait-times': ['facility', 'facilities'],
  }[frame.explorer]
  return (
    <>
      {panel?.area && frame.areaFocus ? (
        <AreaCard key={frame.areaFocus.row.id} panel={panel.area} frame={frame} onDrill={onDrill} />
      ) : null}
      {timeline && onFilter && decades.length ? <RecordTimeline decades={decades} onFilter={onFilter} /> : null}
      {onFilter && panel ? (
        <FieldGroup.Section title="Explore">
          {(panel.facets?.filtered || panel.area?.filtered) && onReset ? (
            <FlexibleRow trailing={<Button variant="outlined" label="Clear filters" onPress={() => onReset()} />}>
              <Text>{panel.summary}</Text>
            </FlexibleRow>
          ) : panel.summary ? (
            <Text>{panel.summary}</Text>
          ) : null}
          {focus ? (
            <>
              <FlexibleRow
                trailing={
                  <Row alignment="center" spacing={6}>
                    {frame.explorer === 'locations' && selected?.properties?.detail ? (
                      <RNHostView matchContents>
                        <InfoPopover
                          label={'Publication types in ' + focus.name}
                          description={selected.properties.detail}
                          links={[]}
                        />
                      </RNHostView>
                    ) : null}
                    <Button
                      label="Clear"
                      modifiers={[buttonLabel('Clear ' + focus.name)]}
                      variant="text"
                      onPress={() =>
                        onFilter((f) => recordAction(f, panel.facets?.preview ? 'preview' : 'focus', focus.id))
                      }
                    />
                  </Row>
                }
              >
                <Text>{focus.name}</Text>
              </FlexibleRow>
              {!selected ? (
                <Text>No matches</Text>
              ) : frame.explorer === 'pins' && selected.properties?.detail ? (
                <Supporting>{selected.properties.detail}</Supporting>
              ) : null}
              {typeof storyUrl === 'string' && storyUrl.startsWith('https://') ? (
                <ReadOriginal key={storyUrl} title={focus.name} uri={storyUrl} />
              ) : null}
            </>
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
              onChange={(i) => {
                const value = c.values[i]
                if (c.key === 'list' && panel.facets) onFilter((f) => recordAction(f, 'list', value))
                else onFilter({ [c.key]: value, ...(c.key === 'hub' ? { destination: '' } : {}) })
              }}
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
        </FieldGroup.Section>
      ) : null}
      {panel?.facets && onFilter ? <RecordFilters facets={panel.facets} onFilter={onFilter} /> : null}
      {region && onFilter ? (
        <FieldGroup.Section>
          <ListItem onPress={() => onFilter((f) => recordAction(f, 'list', 'regional'))}>
            {region.title + ' · ' + region.count.toLocaleString()}
          </ListItem>
          {boundary ? (
            <Switch label="Show watershed boundary" value={boundary.visible} onValueChange={boundary.toggle} />
          ) : null}
          {boundary?.visible ? (
            <>
              <Text>{'Boundary shading · ' + Math.round(boundary.shading * 100) + '%'}</Text>
              <Slider
                min={RESEARCH_BOUNDARY.min}
                max={RESEARCH_BOUNDARY.max}
                step={RESEARCH_BOUNDARY.step}
                value={boundary.shading}
                onValueChange={boundary.shade}
              />
            </>
          ) : null}
          {region.description ? <Supporting>{region.description}</Supporting> : null}
        </FieldGroup.Section>
      ) : null}
      {panel?.area && onFilter ? (
        <AreaOptions panel={panel.area} frame={frame} onFilter={onFilter} onBack={onBack} />
      ) : null}
      {ranked && panel?.facets && onFilter ? (
        <RecordResults panel={panel} facets={panel.facets} onFilter={onFilter} pins={frame.explorer === 'pins'} />
      ) : (
        <Choose
          browse
          externalSearch={!!onFilter && !!panel?.search}
          options={rows}
          label={rows.length.toLocaleString() + ' ' + (rows.length === 1 ? singular : subject)}
          prompt={'Search ' + subject}
          onPick={(place) => {
            if (panel?.area && frame.selectArea) {
              frame.selectArea(panel.area.rows[rows.indexOf(place)]?.id)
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
      )}
    </>
  )
}
