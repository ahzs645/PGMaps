import { useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import type { Shape } from '@/lib/geo/albersOverlay'
import {
  captureLabel,
  compareParcelLayers,
  defaultComparisonFrom,
  historicalExhibit,
  observedParcelExtent,
  readLiveComparison,
  readObservation,
  readParcelObservations,
  type ComparisonSide,
  type ParcelComparison,
  type ParcelObservation,
} from './parcelComparison'
import { drawParcelComparisonMap, zoneColor } from './parcelComparisonCanvas'
import { parcelReviewItems } from './parcelReviewEvidence'
import { downloadParcelReport } from './parcelReport'
import { ZONING_SOURCE, zoneProvision, type BylawLink } from './sources'
import { zoningExhibitNumbers } from './zoningExhibits'
import { amendmentLink, amendmentsOnExhibits } from './zoningHistory'
import type { ParcelScreen } from './screen'
import { StyledSelect } from '@/components/ui/styled-select'

export interface ComparisonSelection {
  open: boolean
  from: string | null
  to: string | null
}

const ratio = new Intl.NumberFormat('en-CA', { style: 'percent', maximumFractionDigits: 1 })
const sqm = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 1 })
const date = new Intl.DateTimeFormat('en-CA', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'America/Vancouver',
})
const isControlDate = (value: string) => value === 'exhibit' || value === 'live' || Number.isFinite(Date.parse(value))
export function readComparisonSelection(params: URLSearchParams): ComparisonSelection {
  const from = params.get('parcelFrom')
  const to = params.get('parcelTo')
  return {
    open: params.get('parcelCompare') === '1',
    from: from && isControlDate(from) ? from : null,
    to: to && to !== 'exhibit' && isControlDate(to) ? to : null,
  }
}

export function parcelComparisonLink(href: string, from: string, to: string) {
  const url = new URL(href)
  url.searchParams.set('parcelCompare', '1')
  url.searchParams.set('parcelFrom', from)
  url.searchParams.set('parcelTo', to)
  return url.href
}

function ComparisonMap({ side, shapes, overlay }: { side: ComparisonSide; shapes: Shape[]; overlay?: Shape | null }) {
  const canvas = useRef<HTMLCanvasElement | null>(null)
  useEffect(() => {
    if (canvas.current) drawParcelComparisonMap(canvas.current, side, shapes, overlay)
  }, [side, shapes, overlay])
  const codes = [...new Set(side.zoning.map(({ code }) => code))].sort()
  return (
    <figure className="min-w-0 space-y-1">
      <figcaption>
        <p className="font-semibold">{side.label}</p>
        <p>{side.date}</p>
      </figcaption>
      {side.parcels.length ? (
        <canvas
          ref={canvas}
          width={400}
          height={270}
          className="h-auto w-full rounded border"
          role="img"
          aria-label={`${side.label}: ${side.parcels.length} footprints, zoning ${codes.join(', ') || 'unavailable'}`}
        />
      ) : (
        <p>No matching or overlapping footprints in this observation.</p>
      )}
      <p className="flex flex-wrap gap-x-2">
        {codes.map((code) => (
          <span key={code} className="inline-flex items-center gap-1">
            <span
              aria-hidden="true"
              className="h-2.5 w-2.5 rounded border border-slate-500"
              style={{ background: zoneColor(code) }}
            />
            {code}
          </span>
        ))}
      </p>
      {side.sources.map(({ url, label }) => (
        <a key={url} className="block text-primary underline" href={url} target="_blank" rel="noreferrer">
          {label}
        </a>
      ))}
    </figure>
  )
}

export function ParcelComparisonPanel({
  pid,
  address,
  geometry,
  selection,
  onSelection,
  result,
  screenPending,
  overlay,
  overlayLabel,
  overlaySource,
}: {
  pid: string | null
  address: string
  geometry: Shape
  selection: ComparisonSelection
  onSelection: (selection: ComparisonSelection) => void
  result?: ParcelScreen
  screenPending: boolean
  overlay?: Shape | null
  overlayLabel?: string
  overlaySource?: BylawLink
}) {
  const [index, setIndex] = useState<ParcelObservation[] | null>(null)
  const [archiveError, setArchiveError] = useState(false)
  const [retry, setRetry] = useState(0)
  const [comparison, setComparison] = useState<{ key: string; value: ParcelComparison } | null>(null)
  const [comparisonError, setComparisonError] = useState<string | null>(null)
  const [downloadError, setDownloadError] = useState(false)
  const exhibit = useMemo(() => historicalExhibit(pid), [pid])
  useEffect(() => {
    if (!selection.open || index) return
    const controller = new AbortController()
    void readParcelObservations(controller.signal)
      .then((entries) => {
        if (!controller.signal.aborted) setIndex(entries)
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setArchiveError(true)
          setIndex([])
        }
      })
    return () => controller.abort()
  }, [selection.open, index, retry])

  const from = selection.from ?? defaultComparisonFrom(index, exhibit)
  const to = selection.to ?? 'live'
  const earlier = index?.find((value) => value.observedAt === from)
  const later = index?.find((value) => value.observedAt === to)
  const datesOrdered = !earlier || !later || earlier.observedAt <= later.observedAt
  const valid = !!(from === 'exhibit' ? exhibit : earlier) && (to === 'live' || !!later) && datesOrdered
  const key = `${from}|${to}|${retry}`
  useEffect(() => {
    if (!selection.open || !valid) return
    const controller = new AbortController()
    const signal = controller.signal
    async function compare() {
      const source = from === 'exhibit' && exhibit ? exhibit : await readObservation(earlier!, signal)
      const next = later
        ? await readObservation(later, signal)
        : await readLiveComparison(observedParcelExtent(source, geometry, pid), signal)
      if (!signal.aborted) setComparison({ key, value: compareParcelLayers(source, next, geometry, pid) })
    }
    void compare().catch(() => {
      if (!signal.aborted) setComparisonError(key)
    })
    return () => controller.abort()
  }, [selection.open, valid, from, exhibit, earlier, later, geometry, pid, key])

  const displayed = comparison?.key === key ? comparison.value : null
  const shapes = useMemo(
    () => (displayed ? [...displayed.earlier.parcels, ...displayed.later.parcels].map((p) => p.geometry) : []),
    [displayed],
  )
  const share = selection.open && valid ? parcelComparisonLink(window.location.href, from, to) : ''
  const review = useMemo(() => parcelReviewItems(pid, result), [pid, result])
  const unmatchedDate = !!index && !valid && (!!from || to !== 'live')

  function saveReport() {
    if (!displayed) return
    try {
      const linked: BylawLink[] = [
        ZONING_SOURCE.bylaw,
        ...(ZONING_SOURCE.also ?? []),
        ...displayed.later.zoning.flatMap(({ code }) => zoneProvision(code) ?? []),
        ...amendmentsOnExhibits(pid, zoningExhibitNumbers(result?.overlays ?? [])).map(({ amendment }) =>
          amendmentLink(amendment),
        ),
        ...review.flatMap((item) => item.sources),
      ]
      if (overlaySource) linked.push(overlaySource)
      const clauses = [...new Map(linked.map((source) => [source.url, source])).values()]
      // The report is written after its writer loads: a failure there is said like one in building it.
      downloadParcelReport(
        { address, pid, share, comparison: displayed, review, clauses, madeAt: date.format(new Date()), overlayLabel },
        overlay,
      ).then(
        () => setDownloadError(false),
        () => setDownloadError(true),
      )
    } catch {
      setDownloadError(true)
    }
  }

  return (
    <details
      className="rounded-md border bg-background p-2"
      open={selection.open}
      onToggle={({ currentTarget }) => {
        if (selection.open !== currentTarget.open) onSelection({ ...selection, open: currentTarget.open })
      }}
    >
      <summary className="cursor-pointer font-semibold">Compare parcel and zoning dates</summary>
      {selection.open && (
        <div className="mt-2 space-y-2">
          <p>
            City layers show capture dates or their GIS state as of a historical query date. Adopted exhibits show the
            cited amendment footprint and zoning.
          </p>
          {archiveError && (
            <p className="text-warning">
              City archive unavailable. Adopted exhibits and live City layers may still be available.{' '}
              <button
                type="button"
                className="underline"
                onClick={() => {
                  setArchiveError(false)
                  setIndex(null)
                }}
              >
                Retry archive
              </button>
            </p>
          )}
          <div className="grid grid-cols-2 gap-2">
            <label className="min-w-0">
              Earlier source
              <StyledSelect
                aria-label="Earlier source"
                className="block w-full rounded border bg-background p-1"
                value={from}
                onChange={({ target }) => onSelection({ ...selection, from: target.value })}
              >
                {!from && <option value="">Choose a source</option>}
                {unmatchedDate && from && from !== 'exhibit' && !earlier && (
                  <option value={from}>Requested observation unavailable</option>
                )}
                {exhibit && (
                  <option value="exhibit">
                    {exhibit.date} · {exhibit.label}
                  </option>
                )}
                {index?.map(({ observedAt }) => (
                  <option key={observedAt} value={observedAt}>
                    {captureLabel(observedAt)} · City archive
                  </option>
                ))}
              </StyledSelect>
            </label>
            <label className="min-w-0">
              Later source
              <StyledSelect
                aria-label="Later source"
                className="block w-full rounded border bg-background p-1"
                value={to}
                onChange={({ target }) => onSelection({ ...selection, to: target.value })}
              >
                <option value="live">Live City layers</option>
                {unmatchedDate && to !== 'live' && !later && (
                  <option value={to}>Requested observation unavailable</option>
                )}
                {index
                  ?.filter(({ observedAt }) => !earlier || observedAt >= earlier.observedAt)
                  .map(({ observedAt }) => (
                    <option key={observedAt} value={observedAt}>
                      {captureLabel(observedAt)} · City archive
                    </option>
                  ))}
              </StyledSelect>
            </label>
          </div>
          {index?.[0] && <p>Earliest City GIS date in this archive · {captureLabel(index[0].observedAt)}</p>}
          {unmatchedDate && <p className="text-warning">Choose an available earlier and later source.</p>}
          {valid && comparisonError === key && (
            <div className="space-y-1">
              <p role="alert">Could not read or compare the chosen sources.</p>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  if (archiveError) setIndex(null)
                  setRetry((n) => n + 1)
                }}
              >
                Retry comparison
              </Button>
            </div>
          )}
          {!displayed && comparisonError !== key && (valid || !index) && (
            <p role="status">Reading comparison sources…</p>
          )}
          {displayed && (
            <>
              <div className="grid grid-cols-2 gap-2">
                <ComparisonMap side={displayed.earlier} shapes={shapes} />
                <ComparisonMap side={displayed.later} shapes={shapes} overlay={overlay} />
              </div>
              {overlayLabel && <p>Dashed outline · {overlayLabel}</p>}
              {!displayed.earlier.parcels.length && (
                <p className="text-warning">
                  Earlier GIS coverage gap. Use the dated exhibit where available and obtain the registered plan to
                  verify the earlier outline.
                </p>
              )}
              {displayed.hasSplit && (
                <p className="font-medium">Possible split from overlapping earlier and later footprints</p>
              )}
              {displayed.hasConsolidation && (
                <p className="font-medium">Possible consolidation from overlapping earlier and later footprints</p>
              )}
              <details>
                <summary className="cursor-pointer font-medium">
                  {displayed.overlaps.length} measured parcel links
                </summary>
                <ul className="mt-1 space-y-2">
                  {displayed.overlaps.map((link) => (
                    <li key={`${link.earlier}-${link.later}`} className="border-t pt-1">
                      <p>
                        {link.earlierLabel} → {link.laterLabel}
                      </p>
                      <p>
                        {sqm.format(link.area)} m² · {ratio.format(link.earlierShare)} of earlier ·{' '}
                        {ratio.format(link.laterShare)} of later · {link.basis}
                      </p>
                    </li>
                  ))}
                </ul>
                <p className="mt-1">Use the registered plan and title records to verify legal parcel succession.</p>
              </details>
              <div className="flex flex-wrap gap-2">
                <CopyButton className="rounded border px-2 py-1 text-primary" text={share}>
                  Copy comparison link
                </CopyButton>
                <Button size="sm" variant="outline" onClick={saveReport} disabled={screenPending}>
                  Download parcel report
                </Button>
              </div>
              {screenPending && (
                <p role="status">Waiting for live overlays and review flags before preparing the report.</p>
              )}
              {downloadError && <p role="alert">The parcel report could not be downloaded.</p>}
            </>
          )}
        </div>
      )}
    </details>
  )
}
