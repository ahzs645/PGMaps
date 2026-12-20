import { FieldGroup, ListItem, Picker, Text } from '@expo/ui'
import { useEffect, useMemo, useState } from 'react'
import { regions, type AreaLevel } from '@/lib/mapApps/boundaries'
import { referencePlaces } from '@/lib/mapApps/referenceAreas'
import type { Place } from '@/lib/mapApps/places'
import { sketchPolygon } from '@/lib/geo/mapSketch'
import { Choose, useRead } from '../tools/controls'
import type { Reader } from '../maps/source'
import type { Workspace } from '../maps/useMapWorkspace'
import type { Survey } from '../field/survey'
import type { Corridor, Detail, Selection } from './area'
import { bcOverview, dataCoverage, planCoverage } from './coverage'
import { corridorPolygon } from '@/lib/offlinePacks/coverage'
import { CORRIDOR_BUFFERS } from '@/lib/offlinePacks/model'
import { itemLabel } from '@/lib/library/model'
import { useLibrary } from '../library/useLibrary'

type Source = 'dataset' | 'province' | 'view' | 'boundary' | 'polygon' | 'corridor'
const levels = Object.keys(regions) as AreaLevel[]
async function loadAreas(reader: Reader, level: AreaLevel) {
  const areas = referencePlaces(await reader.geo(regions[level].file), level)
  if (!areas.length) throw Error('No boundaries available.')
  return areas
}
const distance = (m: number) => (m >= 1000 ? m / 1000 + ' km' : m + ' m')
/** A line a corridor can follow: a drawn line or recorded track in Field notes, or a library route or track. */
type CorridorLine = Pick<Survey, 'title' | 'points' | 'at'> & { kind: Survey['kind'] | 'route'; routeId?: string }
const lineTitle = (l: CorridorLine) =>
  l.title || (l.kind === 'track' ? 'GPS track' : l.kind === 'route' ? 'Route' : 'Line')
/** A drawn line or a recorded track, buffered on each side into the download's outline. */
function corridorArea(survey: CorridorLine, bufferMetres: number): Place & { corridor: Corridor } {
  const line = survey.points.map(([lng, lat]) => [lng, lat] as [number, number])
  return {
    title: lineTitle(survey) + ' · ' + distance(bufferMetres) + ' corridor',
    geometry: corridorPolygon(line, bufferMetres),
    layer: survey.points.length + ' points',
    detail: [new Date(survey.at).toLocaleDateString()],
    // A library route keeps its id: the pack's selector is a `route` (packRequest.ts).
    corridor: { line, bufferMetres, ...(survey.routeId ? { routeId: survey.routeId } : {}) },
  }
}
function customArea(survey: Survey): Place {
  return {
    title: survey.title || 'Custom polygon',
    geometry: sketchPolygon(survey.points) ?? undefined,
    layer: survey.points.length + ' vertices',
    detail: [new Date(survey.at).toLocaleDateString()],
  }
}

export function useDownloadArea(
  w: Workspace,
  input: Selection | undefined,
  kind: string,
  preferred?: Detail,
  records?: Place[],
  filtered = false,
  noView = false,
) {
  const data = kind === 'data' && !!records
  const [choice, setSource] = useState<Source>()
  const source =
    choice === 'province' && kind !== 'map' ? 'view' : (choice ?? (data ? 'dataset' : noView ? 'province' : 'view'))
  const shape = source === 'boundary' || source === 'polygon' || source === 'corridor'
  const [level, setLevel] = useState<AreaLevel>('communityPolygon')
  const [picked, pick] = useState<Place>()
  // A corridor is kept as its line and width; the outline is rebuilt when the width changes.
  const [line, pickLine] = useState<CorridorLine>()
  const [buffer, setBuffer] = useState<number>(500)
  const enabled = !!input && (kind !== 'data' || data)
  const { reference, displayed } = w.boundary
  const boundary = enabled && source === 'boundary'
  const current = boundary && level === reference.displayed ? reference.overlay?.areas : undefined
  const { value, status } = useRead(boundary && !current ? level : undefined, loadAreas)
  const saved = useMemo(
    () => (source === 'polygon' ? (w.surveys ?? []).filter((s) => s.kind === 'polygon').map(customArea) : []),
    [source, w.surveys],
  )
  // The library is read only while a corridor is being chosen.
  const library = useLibrary(enabled && source === 'corridor').records
  const lines = useMemo<CorridorLine[]>(
    () =>
      source === 'corridor'
        ? [
            ...(w.surveys ?? []).filter((s) => (s.kind === 'line' || s.kind === 'track') && s.points.length >= 2),
            ...(library?.items ?? []).flatMap((item): CorridorLine[] =>
              (item.kind === 'route' || item.kind === 'track') &&
              item.geometry?.type === 'LineString' &&
              item.geometry.coordinates.length >= 2
                ? [
                    {
                      title: itemLabel(item),
                      kind: item.kind,
                      points: item.geometry.coordinates.map(([lng, lat]) => [lng, lat] as [number, number]),
                      at: item.updatedAt,
                      routeId: item.id,
                    },
                  ]
                : [],
            ),
          ]
        : [],
    [source, w.surveys, library],
  )
  const lineOptions = useMemo<Place[]>(
    () =>
      lines.map((l) => ({
        title: lineTitle(l),
        layer: (l.routeId ? 'Library · ' : '') + l.points.length + ' points',
        detail: [new Date(l.at).toLocaleDateString()],
      })),
    [lines],
  )
  const corridor = useMemo(() => {
    if (source !== 'corridor' || !line) return
    try {
      return corridorArea(line, buffer)
    } catch {
      return
    }
  }, [source, line, buffer])
  const area = source === 'corridor' ? corridor : picked
  useEffect(() => {
    if (!input) {
      setSource(undefined)
      pick(undefined)
      pickLine(undefined)
    }
  }, [input])
  const result = useMemo<Partial<ReturnType<typeof planCoverage>> & { error?: string }>(() => {
    if (!input || !enabled || (shape && !area)) return {}
    try {
      if (source === 'province') {
        return planCoverage({ ...input, ...bcOverview, coverage: 'British Columbia' }, undefined, 7)
      }
      if (data && records) {
        const scope = source === 'dataset' || source === 'view' ? source : area
        if (scope) return { selection: dataCoverage(input, records, scope, filtered) }
        return {}
      }
      const plan = planCoverage(input, area, preferred)
      const kept = source === 'corridor' && area && (area as Place & { corridor?: Corridor }).corridor
      return kept ? { ...plan, selection: { ...plan.selection, corridor: kept } } : plan
    } catch (e) {
      return { error: e instanceof Error ? e.message : 'Unable to use this polygon.' }
    }
  }, [input, enabled, source, area, preferred, data, shape, records, filtered])
  const options = current ?? value
  const content = enabled ? (
    <>
      <FieldGroup.Section title={data ? 'Data coverage' : 'Basemap area'}>
        <Picker
          testID={data ? 'data-coverage' : 'basemap-area'}
          accessibilityLabel={data ? 'Data coverage' : 'Basemap area'}
          selectedValue={source}
          onValueChange={(next: Source) => {
            setSource(next)
            setLevel(reference.displayed ?? displayed ?? 'communityPolygon')
            pick(undefined)
          }}
        >
          {data ? <Picker.Item label={filtered ? 'Filtered results' : 'Entire dataset'} value="dataset" /> : null}
          {kind === 'map' ? <Picker.Item label="BC overview" value="province" /> : null}
          {!noView ? <Picker.Item label="Current view" value="view" /> : null}
          <Picker.Item label="Named boundary" value="boundary" />
          <Picker.Item label="Custom polygon" value="polygon" />
          {!data ? <Picker.Item label="Corridor along a line" value="corridor" /> : null}
        </Picker>
        {boundary ? (
          <Picker
            testID="download-boundary"
            accessibilityLabel="Boundary type"
            selectedValue={level}
            onValueChange={(next: AreaLevel) => {
              setLevel(next)
              pick(undefined)
            }}
          >
            {levels.map((key) => (
              <Picker.Item key={key} label={regions[key].label} value={key} />
            ))}
          </Picker>
        ) : null}
        {source === 'polygon' ? (
          <ListItem testID="draw-download" onPress={() => w.drawArea((survey) => pick(customArea(survey)))}>
            {area ? 'Draw another polygon' : 'Draw on map'}
          </ListItem>
        ) : null}
        {source === 'corridor' ? (
          <>
            <Picker
              testID="corridor-width"
              accessibilityLabel="Corridor width"
              selectedValue={buffer}
              onValueChange={(next: number) => setBuffer(next)}
            >
              {CORRIDOR_BUFFERS.map((m) => (
                <Picker.Item key={m} label={distance(m) + ' each side'} value={m} />
              ))}
            </Picker>
            <ListItem testID="draw-corridor" onPress={() => w.drawArea((survey) => pickLine(survey), 'line')}>
              {line ? 'Draw another line' : 'Draw a line on the map'}
            </ListItem>
          </>
        ) : null}
        {source === 'province' ? (
          <FieldGroup.SectionFooter>
            <Text>Major roads, water and places across British Columbia. Save a smaller area for street detail.</Text>
          </FieldGroup.SectionFooter>
        ) : shape ? (
          <FieldGroup.SectionFooter>
            <Text>
              {(boundary ? regions[level].credit + ' · ' : '') +
                (data
                  ? 'Includes whole records that intersect the shape.'
                  : 'Saves whole street tiles touching the shape.') +
                (kind === 'both' ? ' The data selection stays unchanged.' : '')}
            </Text>
          </FieldGroup.SectionFooter>
        ) : null}
      </FieldGroup.Section>
      {status}
      {boundary && options ? (
        <Choose label="Boundary" prompt="Choose an area" value={area} options={options} onPick={pick} key={level} />
      ) : null}
      {source === 'polygon' && saved.length ? (
        <Choose label="Field polygons" prompt="Choose a saved polygon" value={area} options={saved} onPick={pick} />
      ) : null}
      {source === 'corridor' && lines.length ? (
        <Choose
          label="Lines, tracks and library routes"
          prompt="Choose a saved line"
          value={line && lines.includes(line) ? lineOptions[lines.indexOf(line)] : undefined}
          options={lineOptions}
          onPick={(p) => pickLine(lines[lineOptions.indexOf(p)])}
        />
      ) : null}
      {source === 'corridor' && area ? (
        <FieldGroup.Section>
          <Text>{area.title}</Text>
        </FieldGroup.Section>
      ) : null}
      {source === 'polygon' && area && !saved.length ? (
        <FieldGroup.Section>
          <Text>{area.title + ' · ' + area.layer}</Text>
        </FieldGroup.Section>
      ) : null}
      {result.error ? (
        <FieldGroup.Section>
          <Text>{result.error}</Text>
        </FieldGroup.Section>
      ) : null}
    </>
  ) : null
  return {
    ...result,
    content,
    fixed: source === 'dataset' || source === 'province',
    incomplete: enabled && !result.selection,
  }
}
