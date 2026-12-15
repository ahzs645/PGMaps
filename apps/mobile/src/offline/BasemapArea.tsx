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
import type { Detail, Selection } from './area'
import { bcOverview, dataCoverage, planCoverage } from './coverage'

type Source = 'dataset' | 'province' | 'view' | 'boundary' | 'polygon'
const levels = Object.keys(regions) as AreaLevel[]
async function loadAreas(reader: Reader, level: AreaLevel) {
  const areas = referencePlaces(await reader.geo(regions[level].file), level)
  if (!areas.length) throw Error('No boundaries available.')
  return areas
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
  const shape = source === 'boundary' || source === 'polygon'
  const [level, setLevel] = useState<AreaLevel>('communityPolygon')
  const [area, pick] = useState<Place>()
  const enabled = !!input && (kind !== 'data' || data)
  const { reference, displayed } = w.boundary
  const boundary = enabled && source === 'boundary'
  const current = boundary && level === reference.displayed ? reference.overlay?.areas : undefined
  const { value, status } = useRead(boundary && !current ? level : undefined, loadAreas)
  const saved = useMemo(
    () => (source === 'polygon' ? (w.surveys ?? []).filter((s) => s.kind === 'polygon').map(customArea) : []),
    [source, w.surveys],
  )
  useEffect(() => {
    if (!input) {
      setSource(undefined)
      pick(undefined)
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
      return planCoverage(input, area, preferred)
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
