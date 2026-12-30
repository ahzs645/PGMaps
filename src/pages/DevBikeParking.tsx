import { useState } from 'react'
import { Bike } from 'lucide-react'
import { CompareInLab } from '@/components/area-measures/CompareInLab'
import { MAP_SIDEBAR_CLASS, MapSectionLayout } from '@/components/layout/MapSectionLayout'
import { DataRelease } from '@/components/map/DataRelease'
import { NumberKinds } from '@/components/map/NumberKinds'
import { SelectField } from '@/components/ui/form-field'
import { CollapsibleSection, KeyValueRows, MapSidebarShell, SidebarSection } from '@/components/ui/map-panels'
import { ListState, ResultRow } from '@/components/ui/result-list'
import { StatGroup } from '@/components/ui/stat-group'
import { ExternalLink, TextButton } from '@/components/ui/text-button'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { useFetchData } from '@/hooks/useFetchData'
import { useUrlState, type UrlCodec } from '@/hooks/useUrlState'
import { withBase } from '@/lib/dataUrl'
import { BIKE_PARKING_MEASURES } from '@/lib/bikeParking/areaMeasureSet'
import { STAGES, type BikeParking } from '@/lib/bikeParking/types'
import { formatNumber } from '@/lib/format'
import { heldText, STAGE_LOOK } from './dev-bike-parking/look'
import { ParkingMap } from './dev-bike-parking/ParkingMap'

const TITLE = 'Bike parking'
const PATH = '/data/bike-parking/prince-george.json'

const textCodec: UrlCodec<string> = { encode: (value) => value || null, decode: (raw) => raw ?? '' }
const percent = (share: number) => `${Math.round(share * 100)}%`

export default function DevBikeParking() {
  useDocumentTitle(`${TITLE} · PGMaps`)
  const { data, loading, error, retry } = useFetchData<BikeParking>(withBase(PATH))
  if (data) return <ParkingPage parking={data} />
  return (
    <div className="p-6">
      <ListState
        loading={loading}
        loadingLabel="Loading Prince George…"
        empty={!!error}
        emptyLabel="The sites could not be loaded."
      />
      {error && <TextButton onClick={retry}>Try again</TextButton>}
    </div>
  )
}

function ParkingPage({ parking }: { parking: BikeParking }) {
  const [centreId, setCentre] = useUrlState('at', textCodec)
  const [selected, setSelected] = useState<number | null>(null)
  const centre = parking.centres.find(({ id }) => id === centreId) ?? parking.centres[0]
  const first = centre.sites.filter(({ stage }) => stage === 1).at(-1)!
  const { walk, tests, built, release } = parking
  const subtitle = `${parking.name} · where to put it first`
  return (
    <MapSectionLayout
      desktopSidebarWidth={400}
      mobileInitialSheetState="half"
      showMobilePeek
      mobilePeekTitle={TITLE}
      mobilePeekSubtitle={subtitle}
      sidebar={
        <MapSidebarShell title={TITLE} subtitle={subtitle} icon={Bike} density="compact" className={MAP_SIDEBAR_CLASS}>
          <SidebarSection className="space-y-3">
            <SelectField
              label="Centre"
              value={centre.id}
              onChange={(event) => {
                setSelected(null)
                setCentre(event.target.value)
              }}
            >
              {parking.centres.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </SelectField>
            <StatGroup
              variant="tiles"
              size="sm"
              columns={2}
              items={[
                { label: 'Served by the first sites', value: percent(first.served) },
                { label: 'By all of them', value: percent(centre.sites.at(-1)!.served) },
              ]}
            />
            <p className="text-xs leading-5 text-muted-foreground">
              {centre.doors} One within {walk.near} m of a site is served in full, and one {walk.far} m away not at all.
            </p>
            <KeyValueRows
              variant="grid"
              rows={[
                { label: 'Live within a calm ride of 20 minutes', value: formatNumber(centre.people.twenty) },
                { label: 'Within 40 minutes', value: formatNumber(centre.people.forty) },
              ]}
            />
            <CompareInLab set={BIKE_PARKING_MEASURES} measure={centre.id} />
          </SidebarSection>
          {STAGES.map((stage) => {
            const sites = centre.sites.flatMap((site, i) => (site.stage === stage ? [{ ...site, i }] : []))
            return (
              sites.length > 0 && (
                <SidebarSection key={stage} title={STAGE_LOOK[stage].label}>
                  {sites.map(({ i, name, held, served }) => (
                    <ResultRow
                      key={i}
                      title={`${i + 1}. ${name}`}
                      subtitle={`${heldText(held)} · within ${tests.within} m in ${percent(held)} of test runs`}
                      trailing={percent(served)}
                      dotColor={STAGE_LOOK[stage].color}
                      selected={selected === i}
                      onClick={() => setSelected(i)}
                    />
                  ))}
                </SidebarSection>
              )
            )
          })}
          <CollapsibleSection
            label="How it is worked out"
            contentClassName="space-y-2 px-3 pb-3 text-xs leading-5 text-muted-foreground"
          >
            <NumberKinds
              recorded="Businesses, buildings, streets, people"
              estimated="Sites, the share served, people within a calm ride"
              assumed="How far people will walk from a rack, and that every business counts the same"
            />
            <p>
              The first sites are the ones that together serve the most doors, then the next are added to them. Downtown
              a site is a street corner, reached along the streets. On a campus it is beside a building, and the walk is
              the straight line and 30% more. A site that adds under 2% is left out.
            </p>
            <p>
              The sites were chosen again {tests.runs} times with other walking distances and a quarter of the doors
              left out. A calm ride is City access’s: quiet streets and paths, with the bike walked along the rest.
            </p>
            <p>
              Not known: how many people would use one, where racks are now, who owns the land, or whether there is
              power. No one has counted bikes at these places, so there is no number of riders here. Ask for a count
              before building the second stage.
            </p>
            <p>
              Doors: {built.doors}; the outlines are from 2014, so newer buildings are missing. Streets: {built.streets}
              . People: {built.census}. <DataRelease release={release} path={PATH} />
            </p>
            <p>
              The three stages follow <ExternalLink href="https://www.betterplaces.auckland.ac.nz/">STAND</ExternalLink>{' '}
              by the Better Places Lab, University of Auckland. Its method could not be read, so the choosing is our
              own.
            </p>
          </CollapsibleSection>
        </MapSidebarShell>
      }
    >
      <ParkingMap parking={parking} centre={centre} selected={selected} onSelect={setSelected} />
    </MapSectionLayout>
  )
}
