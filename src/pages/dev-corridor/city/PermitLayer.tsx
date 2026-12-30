import { useMemo } from 'react'
import { FileCheck2 } from 'lucide-react'
import { cssPictureColour } from '@/lib/theme/picture'
import { useRead } from '@/lib/state/web/hooks'
import { Button } from '@/components/ui/button'
import { StyledSelect } from '@/components/ui/styled-select'
import { formatCurrency, formatNumber } from '@/lib/format'
import type { CityData } from './sceneData'
import {
  COMPLETION_COLOUR,
  completionSites,
  permitLocations,
  emptyLocations,
  permitSites,
  type PermitSite,
} from './state/permitSites'
import { cityReadingAtom } from './state/liveReadings'

export function usePermitLayer(data: CityData, enabled: boolean, completed: number | null) {
  const summary = useRead(cityReadingAtom('permits'))
  const issued = enabled && completed === null
  // A shared link can restore the layer while the summary is still in flight. Wait for that first
  // result so the initial refresh key can't request the same list twice. Allow an independent retry
  // if the summary itself is unavailable.
  const waiting = issued && !summary.data && !summary.error
  const layer = useRead(issued && !waiting ? permitLocations(summary.data?.checked ?? 0) : emptyLocations)
  const sites = useMemo<PermitSite[]>(() => {
    if (!enabled) return []
    if (completed !== null) return completionSites(data, completed)
    return permitSites(data, layer.data?.records ?? [])
  }, [data, enabled, completed, layer.data])
  const count = sites.reduce((n, site) => n + site.files.length, 0)
  return {
    completed,
    sites,
    count,
    // Only the full completion extract has a citywide total. A year filter
    // changes the matched downtown count alone.
    total: completed !== null ? data.completions?.citywide : layer.data?.summary.count,
    partial: completed !== null ? false : layer.data?.summary.partial,
    loading: waiting || (issued && layer.loading),
    error:
      completed !== null ? (enabled && !data.completions ? 'Completion records unavailable.' : undefined) : layer.error,
    retry: layer.retry,
  }
}
export type PermitMarkers = ReturnType<typeof usePermitLayer>

export function PermitKey({
  report,
  data,
  go,
}: {
  report: PermitMarkers
  data: CityData
  go: (index: number) => void
}) {
  const { completed, sites, loading, total, partial, count, error, retry } = report
  const history = completed !== null
  return (
    <div className="city-layer-key city-permit-key">
      <div className="flex items-center gap-1.5">
        <FileCheck2 size={14} color={history ? COMPLETION_COLOUR : undefined} />
        <b>{history ? 'New-build permits completed' : 'Issued in 90 days'}</b>
      </div>
      {loading && <p role="status">Checking civic labels…</p>}
      {error && history && <p role="status">{error}</p>}
      {error && !history && (
        <p role="status">
          Locations unavailable.{' '}
          <Button variant="secondary" size="2xs" onClick={retry}>
            Retry map
          </Button>
        </p>
      )}
      {total !== undefined && (
        <>
          {history ? (
            <>
              <p>
                {count} {count === 1 ? 'file' : 'files'} at {sites.length} downtown{' '}
                {sites.length === 1 ? 'address' : 'addresses'} · {completed === 2012 ? '2012' : '2012–' + completed}
              </p>
              <p>Pink stems grow with the number of completed permits per civic label.</p>
              <p>
                City of Prince George · {formatNumber(total)} citywide from 2012 through {data.completions?.asOf}.
              </p>
            </>
          ) : (
            <>
              <p>
                {count} of {partial ? 'at least ' : ''}
                {total} citywide files matched {sites.length} downtown addresses.
              </p>
              {!!sites.length && (
                <p>White stems mark civic address labels. Taller stems indicate larger combined reported values.</p>
              )}
            </>
          )}
          {sites.length === 1 && (
            <Button size="xs" variant="secondary" onClick={() => go(sites[0].index)}>
              Inspect an address
            </Button>
          )}
          {sites.length > 1 && (
            <StyledSelect
              aria-label="Inspect an address"
              className="w-full text-xs"
              value=""
              onChange={(e) => {
                if (e.target.value) go(Number(e.target.value))
              }}
            >
              <option value="" disabled>
                Find a permit address
              </option>
              {sites.map(({ index, files }) => (
                <option key={index} value={index}>
                  {data.addresses[index].name} · {files.length}
                </option>
              ))}
            </StyledSelect>
          )}
        </>
      )}
    </div>
  )
}
export function AtAddress({ site }: { site: PermitSite }) {
  if (site.kind === 'completed') {
    const categories = new Map<string, number>()
    for (const { year, type } of site.files) {
      const label = year + ' · ' + type
      categories.set(label, (categories.get(label) ?? 0) + 1)
    }
    return (
      <div className="city-files">
        <p className="city-record-source" style={{ color: cssPictureColour(COMPLETION_COLOUR) }}>
          New-build permits completed through {site.through} · {site.files.length}
        </p>
        {Array.from(categories, ([label, count]) => (
          <p key={label}>
            <b>{label}</b>
            {count > 1 && ' × ' + count}
          </p>
        ))}
        <p>
          City of Prince George permit completion dates. A civic label can cover multiple buildings. These dates do not
          establish a construction year.
        </p>
      </div>
    )
  }
  return (
    <div className="city-files">
      <p className="city-record-source">Issued in 90 days · {site.files.length}</p>
      {site.files.map((file) => (
        <p key={file.file}>
          <b>{file.kind || 'Building permit'}</b> · {file.day}
          <br />
          {file.file} · {file.value === null ? 'Value unknown' : formatCurrency(file.value)}
        </p>
      ))}
      <p>The City records issuance. Work may be elsewhere on the parcel or incomplete.</p>
    </div>
  )
}
