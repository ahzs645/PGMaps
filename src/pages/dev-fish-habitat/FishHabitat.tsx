import { useCallback, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Fish } from 'lucide-react'
import { ForestryBackLink } from '@/components/dev/ForestryBackLink'
import { MAP_SIDEBAR_CLASS, MapSectionLayout } from '@/components/layout/MapSectionLayout'
import { Button } from '@/components/ui/button'
import { SelectField } from '@/components/ui/form-field'
import { InlineAlert, MapSidebarShell, SidebarSection } from '@/components/ui/map-panels'
import { UPSTREAM_HABITAT_ATTRIBUTION, UpstreamHabitatTable } from '@/components/watershed/UpstreamHabitatTable'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { notAsked } from '@/lib/state/reads'
import { useRead } from '@/lib/state/web/hooks'
import { ToolState } from '@/lib/state/web/ToolState'
import { splitWatersheds, type BreakWatershed } from '@/lib/watershed/subbasins'
import type { Coordinate } from '@/lib/watershed/surfaceGrid'
import { HABITAT_SPECIES, type HabitatSpecies } from '@/lib/watershed/upstreamHabitat'
import type { UpstreamResult } from '@/lib/watershed/upstreamHabitatService'
import { FishHabitatMap } from './FishHabitatMap'
import { PassageScoreSection } from './PassageScoreSection'
import { SubbasinSection } from './SubbasinSection'
import { upstreamReadAtom } from './state/upstream'

const TITLE = 'Upstream fish habitat'
/** The Willow (WILL) group east of Prince George, where bcfishpass models bull trout, chinook and coho. */
const CAMERA = { center: [-121.95, 53.42] as Coordinate, zoom: 9 }
const noRead = notAsked<UpstreamResult, { readonly message: string }>('fish-habitat:none')
const round = (n: number) => Math.round(n * 1e5) / 1e5

function parseAt(text: string | null): Coordinate | null {
  const [lng, lat] = (text ?? '').split(',').map(Number)
  return Number.isFinite(lng) && Number.isFinite(lat) && Math.abs(lng) <= 180 && Math.abs(lat) <= 90 ? [lng, lat] : null
}

export default function FishHabitat() {
  return (
    <ToolState>
      <FishHabitatPage />
    </ToolState>
  )
}

function FishHabitatPage() {
  useDocumentTitle(`${TITLE} · PGMaps`)
  const [params, setParams] = useSearchParams()
  const point = parseAt(params.get('at'))
  const [species, setSpecies] = useState<HabitatSpecies>('bt')
  const [breaks, setBreaks] = useState<BreakWatershed<{ name: string; at: Coordinate }>[]>([])
  // readFamily keys the read by the request's JSON, so an equal point is the same read.
  const request = point ? { point, watershed: true } : null
  const { data, loading, error, retry } = useRead(request ? upstreamReadAtom(request) : noRead)
  const choose = useCallback(
    (at: Coordinate) => setParams({ at: `${round(at[0])},${round(at[1])}` }, { replace: true }),
    [setParams],
  )
  const subbasins = useMemo(() => (breaks.length ? splitWatersheds(breaks) : []), [breaks])
  const addBreak = () => {
    if (!data?.watershed || !point) return
    const name = `BLK ${data.indexed.blueLineKey} @ ${Math.round(data.indexed.measureM)} m`
    setBreaks((prev) =>
      prev.some((b) => b.point.name === name)
        ? prev
        : [...prev, { point: { name, at: point }, outline: data.watershed!.outline }],
    )
  }
  const sidebar = (
    <MapSidebarShell
      title={TITLE}
      subtitle="Modelled habitat above a stream point"
      icon={Fish}
      back={<ForestryBackLink />}
      density="compact"
      className={MAP_SIDEBAR_CLASS}
    >
      <p className="border-b px-3 py-2 text-xs leading-5 text-muted-foreground">
        Click a stream. The point snaps to the Freshwater Atlas; the page reads the network above it and bcfishpass's
        modelled habitat, and sums it as bcfishpass's crossings table does for a crossing.
      </p>
      <SidebarSection title="Upstream" data-testid="upstream-section">
        {!point && <p className="text-xs text-muted-foreground">Click a stream on the map to read what is above it.</p>}
        {point && loading && !data && (
          <p role="status" className="text-xs text-muted-foreground">
            Tracing the network above the point…
          </p>
        )}
        {error && !data && (
          <InlineAlert tone="warning" className="text-xs">
            {error}{' '}
            <Button size="2xs" variant="outline" onClick={retry}>
              Try again
            </Button>
          </InlineAlert>
        )}
        {data && (
          <div className="space-y-2">
            <p className="text-2xs text-muted-foreground" data-testid="upstream-place">
              Blue line {data.indexed.blueLineKey} at {Math.round(data.indexed.measureM)} m
              {data.indexed.distanceM > 1 ? `, ${Math.round(data.indexed.distanceM)} m from the click` : ''}
            </p>
            <UpstreamHabitatTable summary={data.summary} watershedHa={data.watershed?.areaHa ?? null} />
            {data.watershedError && <p className="text-2xs text-warning">Watershed: {data.watershedError}</p>}
            <div className="flex flex-wrap items-end gap-2">
              <SelectField
                label="Colour the network by"
                fieldClassName="min-w-40 flex-1"
                value={species}
                onChange={(e) => setSpecies(e.target.value as HabitatSpecies)}
              >
                {HABITAT_SPECIES.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.label}
                  </option>
                ))}
              </SelectField>
              <Button size="xs" variant="outline" disabled={!data.watershed} onClick={addBreak}>
                Add as break point
              </Button>
            </div>
          </div>
        )}
      </SidebarSection>
      <SubbasinSection
        subbasins={subbasins}
        onRemove={(name) => setBreaks((prev) => prev.filter((b) => b.point.name !== name))}
      />
      <PassageScoreSection channelWidthM={data?.pieces[0]?.channelWidthM ?? null} />
      <SidebarSection title="About">
        <p className="text-2xs leading-relaxed text-muted-foreground">
          Lengths are bcfishpass's model (version as served by the public FWA API), not field habitat: tested against
          New Graph's Fraser 2025 report for crossings 196332 and 126158 to its printed precision. The barriers listed
          are the human-made ones bcfishpass knows above the point. {UPSTREAM_HABITAT_ATTRIBUTION} Methods after New
          Graph Environment's fpr, breaks and fresh (MIT) and Simon Norris's bcfishpass (Apache-2.0).
        </p>
      </SidebarSection>
    </MapSidebarShell>
  )
  return (
    <MapSectionLayout
      sidebar={sidebar}
      desktopSidebarWidth={420}
      mobilePeekTitle={TITLE}
      mobilePeekSubtitle={data ? `${data.summary.totalNetworkKm.toFixed(1)} km upstream` : 'Click a stream'}
    >
      <FishHabitatMap
        camera={CAMERA}
        point={point}
        pieces={data?.pieces ?? []}
        species={species}
        watershed={data?.watershed?.outline ?? null}
        subbasins={subbasins}
        breakPoints={breaks.map((b) => b.point.at)}
        onPoint={choose}
      />
    </MapSectionLayout>
  )
}
