import { FieldGroup, ListItem, Picker, RNHostView, Text } from '@expo/ui'
import { useMemo, useState } from 'react'
import Svg, { Path, Line, Text as SvgText } from 'react-native-svg'
import type { Shape } from '@/lib/geo/albersOverlay'
import {
  captureLabel,
  defaultComparisonFrom,
  historicalExhibit,
  type ComparisonSide,
} from '@/maps/bcassessment/bylaws/parcelComparisonCore'
import { parcelDrawing, polygons, zoneColor } from '@/maps/bcassessment/bylaws/parcelDrawing'
import type { BylawLink } from '@/maps/bcassessment/bylaws/sources'
import { cityDates, compareDates, type Site, type DatedPair } from './parcelReads'
import { useRead } from './controls'

const sqm = (n: number) => n.toLocaleString('en-CA', { maximumFractionDigits: 1 }) + ' m²'
const share = (n: number) => n.toLocaleString('en-CA', { style: 'percent', maximumFractionDigits: 1 })
type Source = (link: BylawLink) => React.ReactElement
function Diagram({ side, shapes, source }: { side: ComparisonSide; shapes: Shape[]; source: Source }) {
  const { scale, length, project } = parcelDrawing(shapes, 320, 208)
  function path(shape: Shape) {
    return polygons(shape)
      .map((p) =>
        p
          .map((ring) => ring.map(([lon, lat], i) => (i ? 'L' : 'M') + project(lon, lat).join(' ')).join('') + 'Z')
          .join(''),
      )
      .join('')
  }
  return (
    <FieldGroup.Section title={side.label}>
      <Text>{side.date}</Text>
      {side.parcels.length ? (
        <RNHostView matchContents={{ vertical: true }}>
          <Svg
            width="100%"
            height={208}
            viewBox="0 0 320 208"
            style={{ backgroundColor: '#f8fafc' }}
            accessibilityLabel={'Parcel boundaries · ' + side.date}
          >
            {side.zoning.map((z, i) => (
              <Path key={i} d={path(z.geometry)} fill={zoneColor(z.code)} fillRule="evenodd" />
            ))}
            {side.parcels.map((p, i) => (
              <Path key={i} d={path(p.geometry)} fill="none" stroke="#1e3a5f" strokeWidth={2} />
            ))}
            <Line x1={12} x2={12 + length * scale} y1={197} y2={197} stroke="#334155" strokeWidth={2} />
            <SvgText x={12} y={193} fill="#334155">
              {length + ' m'}
            </SvgText>
            <SvgText x={259} y={17} fill="#334155">
              Grid N ↑
            </SvgText>
          </Svg>
        </RNHostView>
      ) : (
        <Text>No matching lot on this date.</Text>
      )}
      {side.parcels.map((p, i) => (
        <Text key={i}>{p.label + ' · ' + sqm(p.area)}</Text>
      ))}
      {side.zoning.map((z, i) => (
        <Text key={z.code + i}>{z.code + ' · ' + sqm(z.area)}</Text>
      ))}
      {side.sources.map(source)}
    </FieldGroup.Section>
  )
}

export function ParcelComparison({ site, source }: { site: Site; source: Source }) {
  const dates = useRead('city', cityDates)
  const exhibit = useMemo(() => historicalExhibit(site.pid), [site.pid])
  const [from, choose] = useState('')
  const [to, until] = useState('live')
  const start = from || defaultComparisonFrom(dates.value, exhibit)
  const pair = useMemo((): DatedPair | undefined => {
    const earlier = start === 'exhibit' ? 'exhibit' : dates.value?.find((e) => e.observedAt === start)
    const later = to === 'live' ? 'live' : dates.value?.find((e) => e.observedAt === to)
    if (earlier && later) return { ...site, from: earlier, to: later }
  }, [start, to, dates.value, site])
  const [selected, compare] = useState<DatedPair>()
  const { value, status } = useRead(selected, compareDates, 60000)
  const shapes = useMemo(
    () => (value ? [...value.earlier.parcels, ...value.later.parcels].map((p) => p.geometry) : []),
    [value],
  )
  return (
    <>
      {dates.status}
      <FieldGroup.Section title="Compare parcel and zoning dates">
        {pair ? (
          <>
            <Picker
              testID="parcel-from"
              accessibilityLabel="Earlier source"
              selectedValue={start}
              onValueChange={(date: string) => {
                choose(date)
                if (to !== 'live' && date !== 'exhibit' && date > to) until('live')
                compare(undefined)
              }}
            >
              {exhibit ? <Picker.Item value="exhibit" label={exhibit.date + ' · ' + exhibit.label} /> : null}
              {(dates.value ?? []).map((d) => (
                <Picker.Item key={d.observedAt} value={d.observedAt} label={captureLabel(d.observedAt)} />
              ))}
            </Picker>
            <Picker
              testID="parcel-to"
              accessibilityLabel="Later source"
              selectedValue={to}
              onValueChange={(date: string) => {
                until(date)
                compare(undefined)
              }}
            >
              <Picker.Item value="live" label="Live City layers" />
              {(dates.value ?? [])
                .filter((d) => start === 'exhibit' || d.observedAt >= start)
                .map((d) => (
                  <Picker.Item key={d.observedAt} value={d.observedAt} label={captureLabel(d.observedAt)} />
                ))}
            </Picker>
            <ListItem testID="parcel-run-comparison" onPress={() => compare({ ...pair })}>
              {selected ? 'Compare again' : 'Compare these dates'}
            </ListItem>
            <FieldGroup.SectionFooter>
              <Text>
                Archives show the City GIS at the selected dates. Exhibits show the published amendment area. Both
                drawings use the same scale.
              </Text>
            </FieldGroup.SectionFooter>
          </>
        ) : dates.value ? (
          <Text>No earlier City layer available for this parcel.</Text>
        ) : (
          <Text>City dates unavailable.</Text>
        )}
      </FieldGroup.Section>
      {status}
      {value ? (
        <>
          <Diagram side={value.earlier} shapes={shapes} source={source} />
          <Diagram side={value.later} shapes={shapes} source={source} />
          <FieldGroup.Section title="Parcel overlaps">
            {value.hasSplit ? <Text>Possible subdivision</Text> : null}
            {value.hasConsolidation ? <Text>Possible consolidation</Text> : null}
            {value.overlaps.length ? (
              value.overlaps.map((l, i) => (
                <Text key={i}>
                  {l.earlierLabel +
                    ' → ' +
                    l.laterLabel +
                    ' · ' +
                    l.basis +
                    ' · ' +
                    sqm(l.area) +
                    ' · ' +
                    share(l.earlierShare) +
                    ' of earlier · ' +
                    share(l.laterShare) +
                    ' of later'}
                </Text>
              ))
            ) : (
              <Text>No matching PID or significant overlap found.</Text>
            )}
            <FieldGroup.SectionFooter>
              <Text>Check the registered plan and title records to confirm legal parcel succession.</Text>
            </FieldGroup.SectionFooter>
          </FieldGroup.Section>
        </>
      ) : null}
    </>
  )
}
