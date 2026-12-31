import { useState } from 'react'
import { FieldGroup, ListItem, Text } from '@expo/ui'
import { formatDate } from '@/lib/format'
import type { Place } from '@/lib/mapApps/places'
import { readWaterRecords, sampleText, noticeText, type RecordKind, type WaterRequest } from '../maps/water'
import { useRead } from './controls'

const titles: Record<RecordKind, string> = {
  notices: 'Dated notices',
  bacteriological: 'Bacteriological samples',
  chemical: 'Chemical results',
}

export function WaterDetails({ place, offline }: { place: Place; offline: boolean }) {
  const site = place.facts?.water
  if (offline || !site)
    return (
      <FieldGroup.Section title="Water records">
        <Text>
          {offline
            ? 'Open this facility online to check dated samples and notices.'
            : 'This facility has no identifier for matching records.'}
        </Text>
      </FieldGroup.Section>
    )
  return <WaterRecords key={site.id} site={site} />
}

function WaterRecords({ site }: { site: WaterRequest['site'] }) {
  const [request, select] = useState<WaterRequest>()
  const [limit, show] = useState(8)
  // Hold only the selected facility's results while its sheet is open. Switching
  // between samples and notices should not transfer the province-wide files again.
  type Results = Awaited<ReturnType<typeof readWaterRecords>>
  const [saved, save] = useState<Partial<Record<RecordKind, Results>>>({})
  const prior = request && saved[request.kind]
  const { value: loaded, status } = useRead(prior ? undefined : request, readWaterRecords)
  const value = prior ?? loaded
  return (
    <>
      <FieldGroup.Section title="Water records">
        {(Object.keys(titles) as RecordKind[]).map((kind) => (
          <ListItem
            key={kind}
            testID={'water-' + kind}
            onPress={() => {
              if (loaded && (loaded.kind !== 'notices' || !loaded.partial)) save({ ...saved, [loaded.kind]: loaded })
              select(kind === request?.kind ? undefined : { site, kind })
              show(8)
            }}
          >
            {kind === request?.kind ? 'Hide ' + titles[kind].toLowerCase() : titles[kind]}
          </ListItem>
        ))}
        <FieldGroup.SectionFooter>
          <Text>These records are snapshots. Confirm current notices and service coverage with the issuer.</Text>
          {!site.unique && (
            <Text>Several facilities share this name and city. Only records with a matching identifier are shown.</Text>
          )}
        </FieldGroup.SectionFooter>
      </FieldGroup.Section>
      {status}
      {value ? (
        <FieldGroup.Section title={titles[value.kind] + ' · ' + value.rows.length}>
          {value.kind === 'notices' && value.partial ? <Text>Some notice sources were unavailable.</Text> : null}
          {!value.rows.length ? <Text>No matching records in this extract.</Text> : null}
          {value.kind === 'notices'
            ? value.rows
                .slice(0, limit)
                .map((n) => (
                  <Text key={n.id}>
                    {[
                      n.type,
                      n.date ? 'Started ' + formatDate(n.date) : 'Start date unavailable',
                      n.status + ' in the snapshot',
                      ...noticeText(n),
                    ].join('\n')}
                  </Text>
                ))
            : value.rows
                .slice(0, limit)
                .map((s, index) => (
                  <Text key={s.id + '-' + index}>
                    {[formatDate(s.date, { fallback: 'Date unavailable' }), ...sampleText(s)].join('\n')}
                  </Text>
                ))}
          {value.rows.length > limit ? (
            <ListItem testID="water-more" onPress={() => show((n) => n + 12)}>
              Show more records
            </ListItem>
          ) : null}
          <FieldGroup.SectionFooter>
            <Text>
              {value.dates.length ? ['Source snapshots', ...value.dates].join('\n') : 'Snapshot date unavailable.'}
            </Text>
          </FieldGroup.SectionFooter>
        </FieldGroup.Section>
      ) : null}
    </>
  )
}
