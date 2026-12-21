import { useEffect, useMemo, useState } from 'react'
import { Button, Collapsible, Column, FieldGroup, Row, Slider, Spacer, Text } from '@expo/ui'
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
  readLoop,
} from '@/lib/mapApps/loopSuggestion'
import type { TrailLoop } from '@/lib/mapApps/trailLoop'
import type { LoopPlanner } from '@/components/map/useLoopPlanner'
import { SegmentedPicker } from '../components/native/SegmentedPicker'
import { Sheet } from '../components/native/Sheet'
import { BareRow } from '../components/native/BareRow'
import { Supporting } from '../components/native/Supporting'

export function LoopLine({ planner: { loop, open, selected, excluded, included } }: { planner: LoopPlanner }) {
  const data = useMemo(
    (): GeoJSON.LineString | undefined => loop && { type: 'LineString', coordinates: loop.path },
    [loop],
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

export function LoopPlan({ planner: p, onDone }: { planner: LoopPlanner; onDone(loop: TrailLoop): void }) {
  const [expanded, setExpanded] = useState(false)
  const [trailsOpen, setTrailsOpen] = useState(false)
  const { request, loop, limits, open } = p
  if (!loop && trailsOpen) setTrailsOpen(false)
  function primaryAction() {
    if (p.selected) return { label: 'Cancel', onPress: p.cancelSelection }
    if (loop)
      return {
        label: 'Done',
        disabled: p.updating,
        onPress: () => {
          p.setOpen(false)
          onDone(loop)
        },
      }
    if (p.noMatch) return p.canUndo ? { label: 'Undo', onPress: p.undo } : undefined
    return { label: request ? 'Finding…' : 'Find loop', onPress: p.plan, disabled: !!request }
  }
  useEffect(() => {
    if (!request) return
    const controller = new AbortController()
    void readLoop(request, controller.signal)
    return () => controller.abort()
  }, [request])
  return (
    <Sheet
      visible={open}
      title="Plan a loop"
      compactHeader
      expanded={expanded || trailsOpen}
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
      <BareRow>
        <SegmentedPicker label="Start near" value={p.start} options={loopStarts} onChange={p.chooseStart} />
      </BareRow>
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
                <Supporting>{loopStartLabel(loop, p.start)}</Supporting>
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
    </Sheet>
  )
}
