import { useEffect, useMemo, useState } from 'react'
import { Button, Collapsible, Column, FieldGroup, ListItem, Row, Slider, Spacer, Text } from '@expo/ui'
import { GeoJSONSource, Layer, Marker } from '@maplibre/maplibre-react-native'
import { useWindowDimensions, View } from 'react-native'
import {
  loopTrailLabel,
  loopSummary,
  loopStartLabel,
  loopStarts,
  loopTargets,
  loopNote,
  loopHint,
  loopPickHint,
  updatingLoop,
  loopStrokes,
  loopColour,
  loopExcluded,
  loopIncluded,
  loopHighlight,
  sectionLabel,
  readPlan,
  placeColours,
  placeHints,
  planModes,
  routeClimb,
  routeRating,
  routeGaps,
  routeHint,
  routeNote,
  routeOtherColour,
  routeSummary,
  type Place,
  type PlaceRole,
} from '@/lib/mapApps/loopSuggestion'
import type { Point } from '@/lib/mapApps/trailLoopGraph'
import { routeSorts, type RouteSort } from '@/lib/mapApps/trailRoutes'
import type { RatingId } from '@/lib/mapApps/trailRatings'
import type { WalkRoute } from '@/lib/activity/walkAlerts'
import type { LoopPlanner } from '@/components/map/useLoopPlanner'
import { SegmentedPicker } from '../components/native/SegmentedPicker'
import { Sheet } from '../components/native/Sheet'
import { BareRow } from '../components/native/BareRow'
import { Supporting } from '../components/native/Supporting'
import { RowIcon, ROW_ICONS } from '../components/native/RowIcon'

function PlaceMarker({ role, point }: { role: PlaceRole; point: Point }) {
  return (
    <Marker id={'walk-' + role} lngLat={point} pointerEvents="none">
      <View
        accessibilityLabel={role === 'start' ? 'Walk start' : 'Destination'}
        style={{
          width: 18,
          height: 18,
          borderRadius: role === 'start' ? 9 : 4,
          borderWidth: 3,
          borderColor: 'white',
          backgroundColor: placeColours[role],
        }}
      />
    </Marker>
  )
}

export function LoopLine({ planner }: { planner: LoopPlanner }) {
  const { loop, open, selected, excluded, included, route, routes, from, to } = planner
  const line = route ?? loop
  const data = useMemo(
    (): GeoJSON.LineString | undefined => line && { type: 'LineString', coordinates: line.path },
    [line],
  )
  const options = useMemo(
    (): GeoJSON.MultiLineString => ({ type: 'MultiLineString', coordinates: routes.map((option) => option.path) }),
    [routes],
  )
  const avoided = useMemo(
    (): GeoJSON.MultiLineString => ({ type: 'MultiLineString', coordinates: excluded.map((part) => part.path) }),
    [excluded],
  )
  const required = useMemo(
    (): GeoJSON.MultiLineString => ({ type: 'MultiLineString', coordinates: included.map((part) => part.path) }),
    [included],
  )
  return (
    <>
      {routes.length > 1 && (
        <GeoJSONSource id="route-options" data={options}>
          <Layer
            id="route-other"
            type="line"
            layout={{ 'line-cap': 'round', 'line-join': 'round' }}
            paint={{ 'line-color': routeOtherColour, 'line-width': 4, 'line-opacity': 0.85 }}
          />
        </GeoJSONSource>
      )}
      {data && (
        <GeoJSONSource id="planned-loop" data={data}>
          {loopStrokes.map(({ id, color, width }) => (
            <Layer
              key={id}
              id={id}
              type="line"
              layout={{ 'line-cap': 'round', 'line-join': 'round' }}
              paint={{ 'line-color': color, 'line-width': width }}
            />
          ))}
        </GeoJSONSource>
      )}
      {open && included.length > 0 && (
        <GeoJSONSource id="loop-via" data={required}>
          <Layer
            id="loop-included"
            type="line"
            layout={{ 'line-cap': 'round', 'line-join': 'round' }}
            paint={{ 'line-color': loopIncluded, 'line-width': 6 }}
          />
        </GeoJSONSource>
      )}
      {open && excluded.length > 0 && (
        <GeoJSONSource id="loop-avoid" data={avoided}>
          <Layer
            id="loop-excluded"
            type="line"
            paint={{ 'line-color': loopExcluded, 'line-width': 5, 'line-dasharray': [1.5, 1] }}
          />
        </GeoJSONSource>
      )}
      {selected && (
        <GeoJSONSource id="loop-pick" data={{ type: 'LineString', coordinates: selected.path }}>
          <Layer
            id="loop-selected"
            type="line"
            layout={{ 'line-cap': 'round', 'line-join': 'round' }}
            paint={{ 'line-color': loopHighlight, 'line-width': 7 }}
          />
        </GeoJSONSource>
      )}
      {!loop && (from || route) ? <PlaceMarker role="start" point={from?.point ?? route!.path[0]} /> : null}
      {to ? <PlaceMarker role="end" point={to.point} /> : null}
      {loop && (
        <Marker id="loop-start" lngLat={loop.path[0]} pointerEvents="none">
          <View
            accessibilityLabel="Loop start and finish"
            style={{
              width: 18,
              height: 18,
              borderRadius: 9,
              borderWidth: 3,
              borderColor: 'white',
              backgroundColor: loopColour,
            }}
          />
        </Marker>
      )}
    </>
  )
}

export function LoopGoal({
  value,
  valueLabel,
  limits,
  change,
}: Pick<LoopPlanner, 'value' | 'valueLabel' | 'limits' | 'change'>) {
  const { width, fontScale } = useWindowDimensions()
  // Reserve space for both "12.0 km" and "180 min". Resizing the track
  // under a finger changes which step the same touch position selects.
  const labelWidth = Math.ceil(76 * Math.max(1, fontScale))
  const label = <Text textStyle={{ fontWeight: '600' }}>{valueLabel}</Text>
  const slider = (
    <Slider
      testID="loop-goal"
      value={value}
      min={limits.min}
      max={limits.max}
      step={limits.step}
      onValueChange={change}
    />
  )
  if (width - labelWidth < 240) {
    return (
      <Column alignment="end" spacing={4}>
        {label}
        {slider}
      </Column>
    )
  }
  return (
    <Row spacing={14} alignment="center">
      {slider}
      <Column alignment="end" style={{ width: labelWidth }}>
        {label}
      </Column>
    </Row>
  )
}

function PlaceRow({ planner: p, role, place }: { planner: LoopPlanner; role: PlaceRole; place?: Place }) {
  const placing = p.placing === role
  return (
    <ListItem
      testID={'walk-place-' + role}
      leading={<RowIcon name={role === 'start' ? ROW_ICONS.trail : ROW_ICONS.place} />}
      supportingText={
        <Supporting>
          {placing ? placeHints[role] : (place?.name ?? 'Not chosen') + ' · Tap to choose on the map'}
        </Supporting>
      }
      onPress={placing ? p.cancelPlacing : () => p.choosePlace(role)}
    >
      {role === 'start' ? 'Start' : 'Destination'}
    </ListItem>
  )
}

function RouteChoices({ planner: p, rating }: { planner: LoopPlanner; rating: RatingId }) {
  if (!p.route)
    return (
      <BareRow>
        <Column style={{ paddingHorizontal: 10 }}>
          <Supporting>{routeNote}</Supporting>
        </Column>
      </BareRow>
    )
  const gaps = routeGaps(p.route)
  return (
    <>
      {p.routes.length > 1 ? (
        <BareRow>
          <SegmentedPicker<RouteSort> label="Sort routes" value={p.sort} options={routeSorts} onChange={p.chooseSort} />
        </BareRow>
      ) : null}
      <FieldGroup.Section>
        {p.routes.map((option) => (
          <ListItem
            key={option.id}
            supportingText={
              <Supporting>
                {[routeClimb(option), routeRating(option, rating), option.names.slice(0, 3).join(', ')]
                  .filter(Boolean)
                  .join('\n')}
              </Supporting>
            }
            trailing={option === p.route ? <RowIcon name={ROW_ICONS.selected} /> : undefined}
            onPress={() => p.chooseRoute(option)}
          >
            {routeSummary(option)}
          </ListItem>
        ))}
        <ListItem onPress={p.clear}>Clear routes</ListItem>
        <FieldGroup.SectionFooter>
          <Text>{[p.routes.length > 1 && routeHint, gaps, routeNote].filter(Boolean).join(' ')}</Text>
        </FieldGroup.SectionFooter>
      </FieldGroup.Section>
    </>
  )
}

export function LoopPlan({
  planner: p,
  rating,
  onDone,
  startWalk,
}: {
  planner: LoopPlanner
  /** The difficulty system the map shows, for the routes too. */
  rating: RatingId
  onDone(walk: { path: Point[] }): void
  /** Records the planned walk with its alerts; absent while another recording is open. */
  startWalk?: (walk: WalkRoute) => void
}) {
  const [expanded, setExpanded] = useState(false)
  const [trailsOpen, setTrailsOpen] = useState(false)
  const { request, loop, route, open } = p
  const walk = loop ?? route
  if (!loop && trailsOpen) setTrailsOpen(false)
  function primaryAction() {
    if (p.selected) return { label: 'Cancel', onPress: p.cancelSelection }
    if (p.placing) return { label: 'Cancel', onPress: p.cancelPlacing }
    if (walk)
      return {
        label: 'Done',
        disabled: p.updating,
        onPress: () => {
          p.setOpen(false)
          onDone(walk)
        },
      }
    if (p.noMatch) return p.canUndo ? { label: 'Undo', onPress: p.undo } : undefined
    const [label, onPress] = p.mode === 'route' ? ['Find routes', p.findRoutes] : ['Find loop', p.plan]
    return { label: request ? 'Finding…' : label, onPress, disabled: !!request || !!p.missing }
  }
  useEffect(() => {
    if (!request) return
    const controller = new AbortController()
    void readPlan(request, controller.signal)
    return () => controller.abort()
  }, [request])
  return (
    <Sheet
      visible={open}
      title="Plan a walk"
      // Out of the way of the map while a place is chosen on it.
      expanded={(expanded || trailsOpen) && !p.placing}
      onExpand={(large) => {
        if (!large) setTrailsOpen(false)
        if (!large || !trailsOpen) setExpanded(large)
      }}
      onDismiss={() => {
        setExpanded(false)
        setTrailsOpen(false)
      }}
      onClose={() => p.setOpen(false)}
      action={primaryAction()}
    >
      <FieldGroup.Section>
        <BareRow>
          <SegmentedPicker label="Kind of walk" value={p.mode} options={planModes} onChange={p.chooseMode} />
        </BareRow>
        <BareRow>
          <SegmentedPicker label="Start near" value={p.start} options={loopStarts} onChange={p.chooseStart} />
        </BareRow>
      </FieldGroup.Section>
      {p.start === 'place' || p.mode === 'route' ? (
        <FieldGroup.Section>
          {p.start === 'place' ? <PlaceRow planner={p} role="start" place={p.from} /> : null}
          {p.mode === 'route' ? <PlaceRow planner={p} role="end" place={p.to} /> : null}
          {p.mode === 'route' && p.error ? <Text>{p.error}</Text> : null}
        </FieldGroup.Section>
      ) : null}
      {walk ? (
        <FieldGroup.Section>
          <ListItem
            testID="start-walk"
            leading={<RowIcon name={ROW_ICONS.gps} />}
            onPress={
              startWalk && !p.updating
                ? () => {
                    const planned = p.walk()
                    if (planned) startWalk(planned)
                  }
                : undefined
            }
          >
            Start walk…
          </ListItem>
          <FieldGroup.SectionFooter>
            <Text>
              {startWalk
                ? 'Records your track and buzzes on the way. Choose the alerts in Measurements.'
                : 'Finish the recording in Measurements before starting another.'}
            </Text>
          </FieldGroup.SectionFooter>
        </FieldGroup.Section>
      ) : null}
      {p.mode === 'route' ? (
        <RouteChoices planner={p} rating={rating} />
      ) : (
        <LoopChoice planner={p} trailsOpen={trailsOpen} setTrailsOpen={setTrailsOpen} />
      )}
    </Sheet>
  )
}

function LoopChoice({
  planner: p,
  trailsOpen,
  setTrailsOpen,
}: {
  planner: LoopPlanner
  trailsOpen: boolean
  setTrailsOpen(open: boolean): void
}) {
  const { loop, limits } = p
  return (
    <>
      <FieldGroup.Section>
        <Column spacing={8}>
          <SegmentedPicker label="Loop target" value={p.target} options={loopTargets} onChange={p.chooseTarget} />
          <LoopGoal value={p.value} valueLabel={p.valueLabel} limits={limits} change={p.change} />
        </Column>
        {p.error ? <Text>{p.error}</Text> : null}
      </FieldGroup.Section>
      {loop || p.noMatch || p.selected ? (
        <FieldGroup.Section>
          <Column spacing={8}>
            {p.choices.length > 1 ? (
              <SegmentedPicker label="Loop options" options={p.choices} value={String(p.index)} onChange={p.choose} />
            ) : null}
            {loop ? (
              <Row alignment="center">
                <Text textStyle={{ fontWeight: '600', fontSize: 18 }}>
                  {p.updating ? updatingLoop : loopSummary(loop)}
                </Text>
                <Spacer flexible />
                <Supporting>{loopStartLabel(loop)}</Supporting>
              </Row>
            ) : p.noMatch ? (
              <Text>{p.updating ? updatingLoop : p.noMatchMessage}</Text>
            ) : null}
            {p.selected ? (
              <Column spacing={4}>
                <Text numberOfLines={2} textStyle={{ fontWeight: '600' }}>
                  {sectionLabel(p.selected)}
                </Text>
                <Row alignment="center">
                  {p.canExclude ? <Button variant="text" label="Exclude section" onPress={p.exclude} /> : null}
                  <Spacer flexible />
                  <Button
                    variant="outlined"
                    label={p.marked ? 'Remove choice' : 'Include trail'}
                    onPress={p.marked ? p.remove : p.include}
                  />
                </Row>
              </Column>
            ) : (
              <Row alignment="center" spacing={8}>
                {p.editSummary || loop ? <Supporting>{p.editSummary || loopHint}</Supporting> : null}
                {p.canUndo && loop ? <Button variant="text" label="Undo" onPress={p.undo} /> : null}
                <Spacer flexible />
                <Button variant="text" label="Clear" onPress={p.clear} />
              </Row>
            )}
          </Column>
        </FieldGroup.Section>
      ) : (
        <BareRow>
          <Column style={{ paddingHorizontal: 10 }}>
            <Supporting>{loopPickHint}</Supporting>
          </Column>
        </BareRow>
      )}
      {loop ? (
        <FieldGroup.Section>
          <Collapsible label={loopTrailLabel(loop)} isOpen={trailsOpen} onOpenChange={setTrailsOpen}>
            {loop.names.map((name) => (
              <Text key={name}>{name}</Text>
            ))}
            <Supporting>{loopNote}</Supporting>
          </Collapsible>
        </FieldGroup.Section>
      ) : (
        <BareRow>
          <Column style={{ paddingHorizontal: 10 }}>
            <Supporting>{loopNote}</Supporting>
          </Column>
        </BareRow>
      )}
    </>
  )
}
