import { AssessmentHistory } from '../../tools/AssessmentHistory'
import { SITE_RECORDS_URL } from '@/maps/remediation/snapshot'
import { WaterDetails } from '../../tools/WaterDetails'
import { WellRecord } from '../../maps/WellControls'
import { ParcelZoning } from '../../tools/ParcelZoning'
import { useState, type ReactNode } from 'react'
import { FieldGroup, ListItem, Text } from '@expo/ui'
import type { RecordTarget } from '../../components/RecordSheet'
import { Supporting } from '../../components/native/Supporting'
import { distanceKmToGeometry } from '@/lib/mapApps/proximity'
import { Directions } from '../../components/Directions'
import { destinationFor, featureDetails, resultSubtitle } from '@/lib/mapApps/featureDetails'
import { DownloadAction } from '../../offline/DownloadPanels'
import type { Workspace } from '../../maps/useMapWorkspace'

function SiteNotes({ w, edit }: { w: Workspace; edit: (target: RecordTarget) => void }) {
  const { site, selected } = w
  if (!site || !selected) return null
  const add = (photoFirst: boolean) =>
    edit({ site: { ...site, title: selected.title }, coordinate: site.coordinate, source: 'map', photoFirst })
  return (
    <FieldGroup.Section title="Field notes">
      <ListItem testID="site-note" onPress={() => add(false)}>
        Add field note
      </ListItem>
      <ListItem testID="site-photo" onPress={() => add(true)}>
        Add photo and markup
      </ListItem>
      {w.siteNotes.map((note) => (
        <ListItem
          key={note.id}
          onPress={() =>
            edit({ observation: note, coordinate: note.coordinate, source: note.source, accuracyM: note.accuracyM })
          }
          supportingText={
            <Supporting>
              {[note.photo ? 'Photo' : undefined, note.note, new Date(note.recordedAt).toLocaleDateString()]
                .filter(Boolean)
                .join(' · ')}
            </Supporting>
          }
        >
          {note.title || 'Field note'}
        </ListItem>
      ))}
      {site.vertex ? (
        <FieldGroup.SectionFooter>
          <Text>New notes use the first mapped vertex. Use Add on the map to choose another point.</Text>
        </FieldGroup.SectionFooter>
      ) : null}
    </FieldGroup.Section>
  )
}

export function Matches({ w }: { w: Workspace }) {
  const [limit, more] = useState(20)
  return (
    <FieldGroup.Section title={w.matchesAtPoint.length + ' records here'}>
      {w.matchesAtPoint.slice(0, limit).map((place, i) => (
        <ListItem
          key={i}
          testID={'match-' + i}
          onPress={() => w.inspect(place, true)}
          supportingText={<Supporting>{resultSubtitle(w.app.id, place)}</Supporting>}
        >
          {place.title}
        </ListItem>
      ))}
      {limit < w.matchesAtPoint.length ? <ListItem onPress={() => more((n) => n + 20)}>Show more</ListItem> : null}
    </FieldGroup.Section>
  )
}

export function FeatureInspector({
  w,
  edit,
  tools,
  links,
}: {
  w: Workspace
  edit: (target: RecordTarget) => void
  tools: ReactNode
  links: ReactNode
}) {
  const detail = w.selected
  if (!detail) return null
  const km =
    detail?.geometry && w.toolInputs.position ? distanceKmToGeometry(w.toolInputs.position, detail.geometry) : undefined
  const measurement =
    w.colours && w.colourChoice?.kind === 'assessment'
      ? w.colours.title + ' · ' + w.colours.describe(detail)
      : w.colours && w.colourChoice && w.results.includes(detail)
        ? [w.colours.title, w.colours.period, w.colours.describe(detail)].filter(Boolean).join(' · ')
        : undefined
  const info = featureDetails(w.app.id, detail, km, measurement)
  return (
    <>
      <FieldGroup.Section>
        <ListItem supportingText={info.subtitle ? <Supporting>{info.subtitle}</Supporting> : undefined}>
          {info.title}
        </ListItem>
        {info.primary.map((line) => (
          <Text key={line}>{line}</Text>
        ))}
        {destinationFor(detail) ? <Directions place={detail} /> : null}
        {info.note ? (
          <FieldGroup.SectionFooter>
            <Text>{info.note}</Text>
          </FieldGroup.SectionFooter>
        ) : null}
      </FieldGroup.Section>
      {w.app.id === 'assessment' && <AssessmentHistory w={w} parcel />}
      {w.app.id === 'assessment' ? (
        <ParcelZoning
          key={detail.facts?.assessmentId ?? detail.facts?.pid}
          place={detail}
          layers={w.assessment}
          offline={!!w.offline}
          open={w.openOnline}
        />
      ) : null}
      {/* A shaded area holds many facilities, and has no records of its own. */}
      {w.app.id === 'water' && !w.boundary.reference.counted?.areas.includes(detail) ? (
        <WaterDetails place={detail} offline={!!w.offline} />
      ) : null}
      {detail.facts?.well && !w.offline ? (
        <WellRecord key={detail.facts.well.waNum} waNum={detail.facts.well.waNum} />
      ) : null}
      {w.app.id === 'remediation' && !w.offline ? (
        <FieldGroup.Section>
          <ListItem onPress={() => w.openOnline({ title: 'BC site records', uri: SITE_RECORDS_URL })}>
            How to obtain site records
          </ListItem>
        </FieldGroup.Section>
      ) : null}
      {tools}
      {info.more.length ? (
        <FieldGroup.Section title={info.section}>
          {info.more.map((line) => (
            <Text key={line}>{line}</Text>
          ))}
        </FieldGroup.Section>
      ) : null}
      <SiteNotes w={w} edit={edit} />
      {links}
      {w.site ? (
        <FieldGroup.Section>
          <DownloadAction w={w} />
        </FieldGroup.Section>
      ) : null}
    </>
  )
}
