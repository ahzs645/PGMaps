import { FieldGroup, ListItem, Text } from '@expo/ui'
import { Fragment, useState, lazy, Suspense } from 'react'
import { normalizePid } from '@/maps/bcassessment/bylaws/cityLayers'
import { readCityCadastre, cadastreZones } from '@/maps/bcassessment/bylaws/cadastre'
import { ZONING_SOURCE, zoneProvision, housingZoneProvision, type BylawLink } from '@/maps/bcassessment/bylaws/sources'
import { useRead } from './controls'
import type { Reader } from '../maps/source'
import type { OnlinePage } from '../outdoors/SpecialistWorkspace'

import type { Place } from '@/lib/mapApps/places'
import type { ParcelLayersState } from '../maps/ParcelLayers'
import type { ReviewMode } from './ParcelReview'
const ParcelReview = lazy(() => import('./ParcelReview'))
async function loadZones(r: Reader, pid: string) {
  const records = await readCityCadastre(pid, r.signal)
  return { codes: cadastreZones(records), count: records.length }
}

export function ParcelZoning({
  place,
  layers,
  offline,
  open,
}: {
  place: Place
  layers?: ParcelLayersState
  offline: boolean
  open: (page: OnlinePage) => void
}) {
  const [mode, set] = useState<ReviewMode>()
  const pid = place.facts?.pid
  const [expanded, show] = useState(false)
  const key = normalizePid(pid ?? null)
  const { value, status } = useRead(!offline && expanded && key ? key : undefined, loadZones)
  function provision(link: BylawLink, code?: string) {
    const title = [code, link.label].filter(Boolean).join(' · ')
    return (
      <ListItem key={title} onPress={() => open({ title, uri: link.url })}>
        {title}
      </ListItem>
    )
  }
  return (
    <>
      <FieldGroup.Section title="City zoning and bylaws">
        {offline ? (
          <Text>Open this parcel online for the current City records.</Text>
        ) : key ? (
          <ListItem testID="parcel-zoning" onPress={() => show(!expanded)}>
            {expanded ? 'Hide zoning' : 'Look up zoning by PID'}
          </ListItem>
        ) : (
          <Text>This assessment has no usable parcel identifier for the City lookup.</Text>
        )}
        {layers && !offline ? (
          <>
            <ListItem testID="parcel-bylaws" onPress={() => set(mode === 'overlays' ? undefined : 'overlays')}>
              {mode === 'overlays' ? 'Hide mapped bylaws' : 'Check mapped bylaws'}
            </ListItem>
            <ListItem testID="parcel-amendments" onPress={() => set(mode === 'history' ? undefined : 'history')}>
              {mode === 'history' ? 'Hide history' : 'Zoning amendments and permits'}
            </ListItem>
            <ListItem testID="parcel-dates" onPress={() => set(mode === 'dates' ? undefined : 'dates')}>
              {mode === 'dates' ? 'Hide comparison' : 'Compare parcel and zoning dates'}
            </ListItem>
          </>
        ) : null}
      </FieldGroup.Section>
      {mode && layers && !offline ? (
        <Suspense
          fallback={
            <FieldGroup.Section>
              <Text>Opening parcel review…</Text>
            </FieldGroup.Section>
          }
        >
          <ParcelReview mode={mode} place={place} layers={layers} source={provision} />
        </Suspense>
      ) : null}
      {status}
      {value ? (
        <FieldGroup.Section title="Prince George cadastre">
          <Text>
            {!value.count
              ? 'No City parcel matched this PID.'
              : !value.codes.length
                ? 'The City record has no zoning code.'
                : 'Recorded zoning · ' + value.codes.join(', ')}
          </Text>
          {value.count > 1 ? (
            <Text>{value.count + ' records share this PID. Check the mapped boundaries for this property.'}</Text>
          ) : null}
          {value.codes.map((code) => {
            const section = zoneProvision(code),
              housing = housingZoneProvision(code)
            return (
              <Fragment key={code}>
                {section ? (
                  provision(section, code)
                ) : (
                  <Text>{code + ' · Check the current bylaw and amendments for this code.'}</Text>
                )}
                {housing ? provision(housing) : null}
              </Fragment>
            )
          })}
          {provision(ZONING_SOURCE.bylaw)}
          {ZONING_SOURCE.also.map((link) => provision(link))}
          <FieldGroup.SectionFooter>
            <Text>
              The City attribute can differ from the mapped zone. Use Check mapped bylaws to compare footprints. Confirm
              current rules with the City.
            </Text>
          </FieldGroup.SectionFooter>
        </FieldGroup.Section>
      ) : null}
    </>
  )
}
