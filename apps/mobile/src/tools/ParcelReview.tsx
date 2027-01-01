import { FieldGroup, ListItem, Picker, Text } from '@expo/ui'
import { Fragment, useMemo, useState } from 'react'
import { normalizePid } from '@/maps/bcassessment/bylaws/cityLayers'
import { OVERLAYS, zoneProvision, type BylawLink } from '@/maps/bcassessment/bylaws/sources'
import { zoningExhibitNumbers, zoningExhibitSource } from '@/maps/bcassessment/bylaws/zoningExhibits'
import {
  AMENDMENT_INDEX,
  amendmentsOnExhibits,
  amendmentLink,
  basisLabel,
  constructionTiming,
  timingLabel,
  originalExhibitLink,
  parcelHistoryEvidence,
} from '@/maps/bcassessment/bylaws/zoningHistory'
import { parcelLineage } from '@/maps/bcassessment/bylaws/parcelLineage'
import { parcelReviewItems } from '@/maps/bcassessment/bylaws/parcelReviewEvidence'
import type { ParcelScreen } from '@/maps/bcassessment/bylaws/screen'
import { scheduleKSheet } from '@/maps/bcassessment/bylaws/scheduleK'
import { CITY_PROPERTY_RECORDS } from '@/maps/bcassessment/bylaws/parcelRecords'
import { PARCEL_MAP } from '@/maps/bcassessment/bylaws/parcelMap'
import type { Place } from '@/lib/mapApps/places'
import type { ParcelLayersState } from '../maps/ParcelLayers'
import { ParcelComparison } from './ParcelComparison'
import { checkParcel, datedRecords, type Site } from './parcelReads'
import { useRead } from './controls'

export type ReviewMode = 'overlays' | 'dates' | 'history'
type Props = {
  place: Place
  layers: ParcelLayersState
  mode: ReviewMode
  source: (link: BylawLink) => React.ReactElement
}
type Info = Omit<Props, 'mode'> & { pid: string | null; result: ParcelScreen }
const sqm = (n: number) => n.toLocaleString('en-CA', { maximumFractionDigits: 1 }) + ' m²'

function MapEvidence({ result, place, layers, source, pid }: Info) {
  const [overlay, choose] = useState('zoning')
  const [review, show] = useState(false)
  const rows = result.overlays.map((row) => ({
    row,
    definition: OVERLAYS.find((s) => s.id === row.id) ?? zoningExhibitSource(row.id),
  }))
  const { row, definition } = rows.find(({ row }) => row.id === overlay) ?? rows[0] ?? {}
  const label = definition?.label ?? overlay
  const pm = result.parcelMapArea
  const notes = parcelReviewItems(pid, result)
  const displayed = layers.review?.label
  const links = new Map<string, BylawLink>()
  for (const l of [
    definition?.bylaw,
    ...(definition?.also ?? []),
    ...(row?.links ?? []),
    ...(row?.id === 'zoning' ? row.labels.map((v) => zoneProvision(v.name)) : []),
  ])
    if (l) links.set(l.url, l)
  return (
    <>
      <FieldGroup.Section title="Parcel comparison">
        <Text>{'Assessment footprint · ' + sqm(result.parcelArea)}</Text>
        {result.capturedAt ? <Text>{'Checked ' + new Date(result.capturedAt).toLocaleString()}</Text> : null}
        {result.outsideCity ? <Text>The assessment footprint is outside the mapped City boundary.</Text> : null}
        {result.cityZoning ? (
          <>
            <Text>
              {'City cadastre · ' +
                (result.cityZoning.attribute.join(', ') || 'No zoning code') +
                ' · ' +
                result.cityZoning.records +
                ' matched'}
            </Text>
            <Text>
              {'Schedule A on City footprint · ' + (result.cityZoning.mapped.join(', ') || 'No mapped code confirmed')}
            </Text>
          </>
        ) : null}
        {pm ? (
          <Text>
            {pm.status === 'found'
              ? [PARCEL_MAP.label, sqm(pm.squareMetres), pm.plan].filter(Boolean).join(' · ')
              : 'ParcelMap BC · ' + pm.status}
          </Text>
        ) : null}
        {result.notes.map((note) => (
          <Text key={note}>{note}</Text>
        ))}
        {result.cityFootprint ? (
          <ListItem
            testID="parcel-city-outline"
            onPress={() =>
              layers.display(
                displayed === 'City footprint'
                  ? undefined
                  : { label: 'City footprint', place, geometry: result.cityFootprint! },
              )
            }
          >
            {displayed === 'City footprint' ? 'Hide City footprint' : 'Show City footprint'}
          </ListItem>
        ) : null}
        {pm ? source(PARCEL_MAP) : null}
      </FieldGroup.Section>
      {row ? (
        <FieldGroup.Section title="Mapped bylaws">
          <Picker
            testID="parcel-overlay"
            accessibilityLabel="City overlay"
            selectedValue={row.id}
            onValueChange={(value: string) => {
              choose(value)
              layers.display(undefined)
            }}
          >
            {rows.map(({ row, definition }) => (
              <Picker.Item key={row.id} value={row.id} label={(definition?.label ?? row.id) + ' · ' + row.status} />
            ))}
          </Picker>
          <Text>
            {[label, row.status, row.squareMetres === null ? null : sqm(row.squareMetres)].filter(Boolean).join(' · ')}
          </Text>
          {row.labels.map((x) => (
            <Text key={x.name}>{x.name + ' · ' + sqm(x.squareMetres)}</Text>
          ))}
          {row.notes.map((note) => (
            <Text key={note}>{note}</Text>
          ))}
          {row.geometry ? (
            <ListItem
              testID="parcel-show-overlay"
              onPress={() =>
                layers.display(displayed === label ? undefined : { id: row.id, place, label, geometry: row.geometry! })
              }
            >
              {displayed === label ? 'Hide overlap' : 'Show overlap on map'}
            </ListItem>
          ) : null}
          {Array.from(links.values()).map(source)}
          <FieldGroup.SectionFooter>
            <Text>These are mapped observations. Check current bylaws and title records with the City.</Text>
          </FieldGroup.SectionFooter>
        </FieldGroup.Section>
      ) : null}
      {result.scheduleK !== undefined ? (
        <FieldGroup.Section title="Schedule K">
          {result.scheduleK ? (
            (
              [
                ['Assessment', result.scheduleK.assessment],
                ['City', result.scheduleK.city],
              ] as const
            ).map(([title, k]) =>
              k ? (
                <Fragment key={title}>
                  <Text>{[title, k.coverage + ' sheet coverage', k.overlap, sqm(k.squareMetres)].join(' · ')}</Text>
                  {k.geometry ? (
                    <ListItem
                      onPress={() => layers.display({ place, label: 'Schedule K · ' + title, geometry: k.geometry! })}
                    >
                      {'Show ' + title + ' overlap'}
                    </ListItem>
                  ) : null}
                </Fragment>
              ) : null,
            )
          ) : (
            <Text>Published map unavailable.</Text>
          )}
          {result.scheduleK &&
            Array.from(
              new Set([...(result.scheduleK.assessment?.pages ?? []), ...(result.scheduleK.city?.pages ?? [])]),
            ).map((page) => source(scheduleKSheet(page)))}
        </FieldGroup.Section>
      ) : null}
      {notes.length ? (
        <FieldGroup.Section title="Records to verify">
          <ListItem onPress={() => show(!review)}>
            {(review ? 'Hide' : 'Show') + ' review items · ' + notes.length}
          </ListItem>
          {review
            ? notes.map((item) => (
                <Fragment key={item.id}>
                  <Text>{item.title}</Text>
                  {item.details.map((d) => (
                    <Text key={d}>{d}</Text>
                  ))}
                  <Text>{item.nextEvidence}</Text>
                  {item.sources.map(source)}
                </Fragment>
              ))
            : null}
        </FieldGroup.Section>
      ) : null}
    </>
  )
}

function History({ result, place, pid, source }: Info) {
  const [look, search] = useState(false)
  const [limit, more] = useState(12)
  const key = useMemo(
    () => (look ? { pid, address: place.title, city: result.cityParcel } : undefined),
    [look, pid, place, result],
  )
  const { value, status } = useRead(key, datedRecords, 45000)
  const lineage = parcelLineage(pid)
  const evidence = parcelHistoryEvidence(pid)
  const amendments = amendmentsOnExhibits(pid, zoningExhibitNumbers(result.overlays))
  const events = [
    ...amendments.map(({ amendment: a, basis }) => {
      const original = originalExhibitLink(a.number)
      return {
        id: a.number,
        date: a.adopted,
        entry: (
          <>
            <Text>{a.adopted + ' · Bylaw ' + a.number}</Text>
            <Text>{basisLabel[basis]}</Text>
            <Text>{a.purpose}</Text>
            {original && basis !== 'exhibit' ? (
              <Text>Register link only. An exhibit overlap was not confirmed.</Text>
            ) : null}
            <Text>{timingLabel[constructionTiming(place.facts?.yearBuilt ?? null, a.adopted)]}</Text>
            {source(amendmentLink(a))}
            {original ? source(original) : null}
          </>
        ),
      }
    }),
    ...(value?.events ?? []).map(({ id, date, event, record, conflict }) => ({
      id,
      date,
      entry: (
        <>
          <Text>{[date, event.label, record.id, record.type, record.status].filter(Boolean).join(' · ')}</Text>
          <Text>
            {(record.basis === 'legal-description' ? 'Legal description match' : 'Civic match · verify parcel') +
              ' · ' +
              record.address}
          </Text>
          {source(record.source)}
          {conflict ? (
            <>
              <Text>{conflict.detail}</Text>
              {source(conflict.source)}
            </>
          ) : null}
        </>
      ),
    })),
  ].sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '') || a.id.localeCompare(b.id))
  return (
    <>
      {lineage ? (
        <FieldGroup.Section title="Earlier lot and current parcels">
          <Text>{lineage.earlier}</Text>
          <Text>{'Current PIDs · ' + lineage.current.join(', ')}</Text>
          <Text>{lineage.finding}</Text>
          {lineage.sources.map(source)}
        </FieldGroup.Section>
      ) : null}
      {evidence.map((e) => (
        <FieldGroup.Section key={e.amendment + e.type} title={e.type}>
          <Text>{e.detail}</Text>
          {e.documentedUse ? (
            <Text>{[e.documentedUse.use, e.documentedUse.period, e.documentedUse.continuity].join(' · ')}</Text>
          ) : null}
          {e.sources.map(source)}
        </FieldGroup.Section>
      ))}
      <FieldGroup.Section title="Zoning and permit history">
        <Text>{amendments.length + ' linked amendments in the published register.'}</Text>
        {source(AMENDMENT_INDEX)}
        <ListItem testID="parcel-records" onPress={() => search(!look)}>
          {look ? 'Hide City records' : 'Read permits, planning and subdivisions'}
        </ListItem>
        {value?.feeds.map((f) => (
          <Text key={f.kind}>{f.label + ' · ' + (f.status === 'read' ? f.records.length + ' matches' : f.status)}</Text>
        ))}
        {value?.candidates === null ? <Text>City address lookup unavailable.</Text> : null}
        {value?.candidates?.map((c) => (
          <Text key={c.pid}>{'Candidate PID ' + c.pid + ' · ' + c.match}</Text>
        ))}
        {source(CITY_PROPERTY_RECORDS)}
        <FieldGroup.SectionFooter>
          <Text>
            Historical records alone cannot establish lawful non-conforming status. Verify prior use and continuity with
            dated evidence.
          </Text>
        </FieldGroup.SectionFooter>
      </FieldGroup.Section>
      {status}
      {events.slice(0, limit).map((item) => (
        <FieldGroup.Section key={item.id}>{item.entry}</FieldGroup.Section>
      ))}
      {events.length > limit ? (
        <FieldGroup.Section>
          <ListItem onPress={() => more(limit + 12)}>Show more records</ListItem>
        </FieldGroup.Section>
      ) : null}
    </>
  )
}

export default function ParcelReview({ mode, place, source, layers }: Props) {
  const site = useMemo((): Site | undefined => {
    const geometry = place.geometry
    return geometry && (geometry.type === 'Polygon' || geometry.type === 'MultiPolygon')
      ? { geometry, pid: normalizePid(place.facts?.pid ?? null) }
      : undefined
  }, [place])
  const { value, status } = useRead(mode !== 'dates' ? site : undefined, checkParcel, 45000)
  if (!site)
    return (
      <FieldGroup.Section>
        <Text>No parcel footprint is available.</Text>
      </FieldGroup.Section>
    )
  if (mode === 'dates') return <ParcelComparison site={site} source={source} />
  if (!value) return status
  const props = { result: value, place, pid: site.pid, source, layers }
  return mode === 'history' ? <History {...props} /> : <MapEvidence {...props} />
}
