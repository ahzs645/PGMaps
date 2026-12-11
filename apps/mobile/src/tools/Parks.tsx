import { FieldGroup, ListItem, Text } from '@expo/ui'
import { Alert, Linking } from 'react-native'
import { useMemo, useState } from 'react'
import { haversineKm } from '@/lib/geo'
import { cameraFor, type Place } from '@/lib/mapApps/places'
import { directions } from '../components/native/directions'
import { Supporting } from '../components/native/Supporting'
import { Keep, Choose, NoData, PlaceActions, usePlaces, useRead } from './controls'
import { SeriesChart } from '../widgets/SeriesChart'
import { elevation, sampleTrail } from './terrain'
import type { ToolProps } from './registry'

const park = (p: Place) => ['Trails', 'Parks', 'Amenities'].includes(p.layer)
const isTrail = (p: Place) => p.layer === 'Trails'
export function Parks(props: ToolProps) {
  const { options, first: p, setPrimary } = usePlaces(props, park, isTrail)
  const [requested, request] = useState<Place>()
  const trail = useMemo(
    () => (p?.geometry?.type === 'LineString' ? sampleTrail(p.geometry.coordinates) : undefined),
    [p],
  )
  const profile = useRead(!props.downloaded && requested === p ? trail : undefined, elevation)
  if (!p?.geometry) return <NoData {...props} />
  const center = cameraFor(p.geometry)!
  const { lng, lat } = trail?.samples[0] ?? center
  const near = options
    .flatMap((q) => {
      if (q === p || q.layer !== 'Amenities' || q.geometry?.type !== 'Point') return []
      const [x, y] = q.geometry.coordinates
      const distance = haversineKm(lat, lng, y, x)
      return distance <= 1 ? [{ q, distance }] : []
    })
    .sort((a, b) => a.distance - b.distance)
  const meters = props.downloaded ? p.facts?.profile : profile.value
  return (
    <>
      <Choose
        label="Park, trail or amenity"
        value={p}
        options={options}
        onPick={(v) => {
          props.setMapChoice(undefined)
          setPrimary(v)
        }}
      />
      <FieldGroup.Section title={p.title}>
        {trail ? <Text>{Math.round(trail.length).toLocaleString() + ' m · mapped segment'}</Text> : null}
        <Text>{p.detail.join(' · ')}</Text>
        <PlaceActions p={p} host={props} />
        <ListItem
          onPress={() =>
            void Linking.openURL(directions(lat, lng)).catch(() => Alert.alert('Unable to open directions'))
          }
        >
          Directions in Maps
        </ListItem>
        <FieldGroup.SectionFooter>
          <Text>
            {(trail
              ? 'Start of the mapped segment'
              : p.layer === 'Parks'
                ? 'Centre of the mapped area'
                : 'Mapped amenity') + '. Check entrances and access before you go.'}
          </Text>
        </FieldGroup.SectionFooter>
      </FieldGroup.Section>
      {trail ? (
        meters ? (
          <>
            <SeriesChart
              onSelect={(i) => {
                const sample = trail.samples[i]
                props.setMapChoice({
                  kind: 'trail',
                  name: p.title,
                  start: p.geometry?.type === 'LineString' ? p.geometry.coordinates[0] : [],
                  lng: sample.lng,
                  lat: sample.lat,
                  meters: sample.m,
                  elevation: meters[i],
                })
              }}
              title="Elevation along trail"
              index={
                props.colourChoice?.kind === 'trail' && props.colourChoice.name === p.title
                  ? trail.samples.findIndex(
                      (s) => s.m === (props.colourChoice?.kind === 'trail' ? props.colourChoice.meters : -1),
                    )
                  : undefined
              }
              names={['Elevation']}
              unit="m"
              dates={trail.samples.map((v) => Math.round(v.m) + ' m')}
              first={meters}
              minimum={Math.min(...meters) - 1}
              caption={
                'Range ' +
                Math.min(...meters) +
                '–' +
                Math.max(...meters) +
                ' m · approximate terrain from AWS Open Data (SRTM/CDEM). Horizontal distance follows the mapped line.'
              }
            />
            <Keep
              host={props}
              label="Save profile and amenities offline"
              snapshot={{ kind: 'parks', trail: p, profile: meters, amenities: near.map((v) => v.q) }}
            />
          </>
        ) : (
          (profile.status ?? (
            <FieldGroup.Section>
              {props.downloaded ? (
                <Text>
                  This download has no elevation profile. Load the profile online and save it for offline use.
                </Text>
              ) : (
                <ListItem testID="load-elevation" onPress={() => request(p)}>
                  Load elevation profile
                </ListItem>
              )}
            </FieldGroup.Section>
          ))
        )
      ) : null}
      <FieldGroup.Section title="Amenities within 1 km">
        {!near.length ? <Text>No other mapped amenities nearby.</Text> : null}
        {near.slice(0, 15).map(({ q, distance }, i) => (
          <ListItem
            key={i}
            onPress={() => props.inspect(q)}
            supportingText={
              <Supporting>{[Math.round(distance * 1000) + ' m', q.detail[0]].filter(Boolean).join(' · ')}</Supporting>
            }
          >
            {q.title}
          </ListItem>
        ))}
        <FieldGroup.SectionFooter>
          <Text>Straight-line distance from the directions point. Up to 15 nearest amenities.</Text>
        </FieldGroup.SectionFooter>
      </FieldGroup.Section>
    </>
  )
}
