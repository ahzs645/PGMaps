import { useAtomSet } from '@effect/atom-react'
import { useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { InfoTip } from '@/components/ui/info-tip'
import { DisclosureRow } from '@/components/ui/disclosure'
import { StatGroup } from '@/components/ui/stat-group'
import { notAsked } from '@/lib/state/reads'
import { useRead } from '@/lib/state/web/hooks'
import { watershedUrl, type CrossingContextRequest, type CrossingContextResult } from './crossingContextService'
import {
  CROSSING_STRUCTURE_SOURCE,
  LIKELY_BRIDGE_ORDER,
  RAIL_BRIDGE_NEAR_M,
  RECORDED_STRUCTURE_NEAR_M,
  SMALL_WATERBODY_HA,
} from './crossingStructure'
import { measureAlong } from './fishAccess'
import { dataUrl } from '@/lib/dataUrl'
import {
  CROSSING_MATCH_M,
  FISH_PASSAGE_CROSSINGS_ATTRIBUTION,
  FISH_PASSAGE_CROSSINGS_FORMAT,
  recordedCrossingText,
} from './fishPassageCrossings'
import { areaText, percentText, type FwaGradient } from './fwaCrossing'
import { structureReadKey } from './crossingComparison'
import { crossingContextReadAtom, structureReadsAtom } from './state/crossingContext'
import { WetFlowSection } from './WetFlowSection'
import type { ContextFeature, Coordinate } from './types'

const noRead = notAsked<CrossingContextResult, { readonly message: string }>('road-design:crossing-context:none')
/** FPPR presumes fish in a stream under this gradient. */
const FISH_PRESUMED_UNDER = 0.2

/** The read's request at a point: the stream's own blue line and measure when it is a provincial stream. */
export function crossingContextRequest(stream: ContextFeature, point: Coordinate): CrossingContextRequest {
  const source = stream.streamSource?.dataset === 'bc-fwa' ? stream.streamSource : null
  const blueLineKey = source?.blueLineKey == null ? null : Number(source.blueLineKey)
  const measure = source?.downstreamRouteMeasure
  const line = stream.geometry.type === 'LineString' ? (stream.geometry.coordinates as Coordinate[]) : null
  return {
    point,
    blueLineKey: Number.isSafeInteger(blueLineKey) ? blueLineKey : null,
    measureM:
      blueLineKey != null && measure != null && line ? Math.round(measureAlong(line, measure, point) * 10) / 10 : null,
    streamOrder: source?.streamOrder ?? null,
    edgeType: source?.edgeType ?? null,
    crossingsUrl: source?.watershedGroup
      ? dataUrl(
          'fish-passage-crossings',
          `v${FISH_PASSAGE_CROSSINGS_FORMAT}`,
          'groups',
          `${source.watershedGroup}.json`,
        )
      : null,
  }
}

/**
 * What the Freshwater Atlas and the structure records say at this stream's crossings, read on request
 * (`state/crossingContext.ts`): the watershed above the crossing, the gradient upstream, and whether
 * bcfishpass's rules would call the crossing a likely bridge. Evidence for the reviewer: it never
 * sizes a culvert, changes a modelled flow or places a structure.
 */
export function CrossingContextPanel({
  stream,
  point,
  station,
  requested,
}: {
  stream: ContextFeature
  point: Coordinate
  station?: string
  requested?: boolean
}) {
  const [manual, setManual] = useState(false)
  const asked = requested || manual
  const request = useMemo(() => crossingContextRequest(stream, point), [stream, point])
  const { data, loading, error, retry } = useRead(asked ? crossingContextReadAtom(request) : noRead)
  const remember = useAtomSet(structureReadsAtom)
  const key = structureReadKey(stream, point)
  useEffect(() => {
    if (!data || loading || error) return
    const incomplete = !!(data.structureErrors.length || data.waterbodyError || data.indexError || data.recordedError)
    remember((previous) => new Map(previous).set(key, { kind: data.suggestion.kind, incomplete }))
  }, [data, loading, error, remember, key])
  return (
    <div className="space-y-1.5" data-testid="road-stream-crossing-context">
      <div className="flex items-center gap-2" aria-live="polite">
        {!asked ? (
          <Button size="xs" variant="outline" onClick={() => setManual(true)}>
            {station ? 'Read at the crossing' : 'Read on stream'}
          </Button>
        ) : data ? (
          <p
            className="min-w-0 flex-1 text-sm font-semibold"
            data-testid="road-stream-likely-structure"
            data-structure={data.suggestion.kind}
          >
            {data.suggestion.kind === 'bridge' ? 'Likely bridge or open-bottom structure' : 'Likely culvert'}
          </p>
        ) : (
          <p className="text-xs font-medium">{loading ? 'Reading crossing…' : 'Crossing'}</p>
        )}
        <span className="ml-auto shrink-0 text-muted-foreground tabular-nums">
          {data ? (station ?? 'Stream line') : 'FWA'}
        </span>
        <InfoTip label="About the crossing read">
          The Freshwater Atlas provides the upstream watershed and gradient. Stream order, mapped waterbodies and nearby
          structures suggest a bridge or culvert for planning. This check never places or sizes a structure.
        </InfoTip>
      </div>
      {error && !data && (
        <div className="flex items-center gap-1">
          <p className="min-w-0 flex-1 text-warning">{error}</p>
          <Button size="2xs" variant="outline" onClick={retry}>
            Try again
          </Button>
        </div>
      )}
      {data && <CrossingContextView result={data} />}
    </div>
  )
}

function Gradient({ gradient: g }: { gradient: FwaGradient }) {
  const intervals = [
    { label: `First ${g.intervalM} m`, value: g.firstInterval },
    { label: `Full ${Math.round(g.readM)} m`, value: g.overReach },
    { label: `Steepest ${g.intervalM} m`, value: g.steepest },
  ]
  const items = intervals.flatMap(({ label, value }) => (value === null ? [] : [{ label, value: percentText(value) }]))
  if (!items.length)
    return (
      <p className="text-muted-foreground">
        {g.readM === 0 ? `No full ${g.intervalM} m interval upstream.` : 'Upstream gradient unavailable.'}
      </p>
    )
  return (
    <div className="space-y-1" data-testid="road-stream-fwa-gradient">
      <p className="text-muted-foreground">Upstream gradient</p>
      <StatGroup items={items} aria-label="Upstream gradient" />
      {g.steepest !== null && g.steepest >= FISH_PRESUMED_UNDER && (
        <p className="text-warning">Check the steep reach (20 % or more) for fish.</p>
      )}
    </div>
  )
}

function CrossingContextView({ result: r }: { result: CrossingContextResult }) {
  const s = r.suggestion
  const atMouth = r.watershedMeasureM !== r.indexed?.measureM
  return (
    <>
      {s.notes.map((note) => (
        <p key={note} data-testid="road-stream-structure-note">
          {note}
        </p>
      ))}
      {s.reasons.length > 0 && (
        <ul className="space-y-1">
          {s.reasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      )}
      {r.waterbodyError && <p className="text-warning">Waterbody size unavailable. The lake rule still applies.</p>}
      {r.structureErrors.length > 0 && (
        <p className="text-warning">
          Bridge records incomplete · {r.structureErrors.length} {r.structureErrors.length === 1 ? 'source' : 'sources'}{' '}
          unavailable.
        </p>
      )}
      {r.recorded ? (
        <p data-testid="road-stream-recorded-crossing" data-crossing-type={r.recorded.type ?? ''}>
          <span className="font-medium">Nearby record · </span>
          {recordedCrossingText(r.recorded)}
        </p>
      ) : r.recordedRead ? (
        <p className="text-muted-foreground" data-testid="road-stream-recorded-crossing">
          No bcfishpass crossing within {CROSSING_MATCH_M} m on this stream.
        </p>
      ) : (
        r.recordedError && <p className="text-warning">bcfishpass crossings unavailable.</p>
      )}
      {r.indexError && <p className="text-warning">Watershed and gradient unavailable.</p>}
      {r.watershed && r.indexed && r.watershedMeasureM !== null && (
        <div
          className="border-t pt-1.5"
          data-testid="road-stream-fwa-watershed"
          data-area-ha={r.watershed.areaHa.toFixed(2)}
        >
          <p className="flex flex-wrap items-baseline justify-between gap-x-2">
            <span className="text-muted-foreground">Watershed above</span>
            <strong className="text-xs tabular-nums">
              {atMouth && 'At most '}
              {areaText(r.watershed.areaHa)}
            </strong>
          </p>
          {atMouth && <p className="text-warning">Only the whole watershed at the stream mouth was available.</p>}
        </div>
      )}
      {r.watershedError && <p className="text-warning">Watershed unavailable.</p>}
      {r.gradient && <Gradient gradient={r.gradient} />}
      {r.gradientError && <p className="text-warning">Gradient unavailable.</p>}
      {r.indexed && <WetFlowSection at={r.indexed} />}
      <DisclosureRow
        title="Crossing details"
        summary={r.recordedRead ? 'BCFISHPASS (ODbL)' : 'Sources & rules'}
        contentClassName="space-y-2 text-muted-foreground"
      >
        {r.waterbodyError && <p className="text-warning">Waterbody lookup failed. {r.waterbodyError}</p>}
        {r.structureErrors.map((error) => (
          <p key={error} className="text-warning">
            {error}
          </p>
        ))}
        {r.recordedError && <p className="text-warning">{r.recordedError}</p>}
        {r.indexError && <p className="text-warning">{r.indexError}</p>}
        {r.watershedError && <p className="text-warning">{r.watershedError}</p>}
        {r.gradientError && <p className="text-warning">{r.gradientError}</p>}
        {s.others.length > 0 && <p>Other nearby structures · {s.others.join(' ')}</p>}
        {r.indexed && (
          <p>
            Blue line {r.indexed.blueLineKey} at {Math.round(r.indexed.measureM)} m
            {r.indexed.distanceM > 0 ? `, ${r.indexed.distanceM.toFixed(0)} m from the point` : ''}.
          </p>
        )}
        {r.watershed && r.indexed && r.watershedMeasureM !== null && (
          <p>
            <a
              className="underline"
              href={watershedUrl(r.indexed.blueLineKey, r.watershedMeasureM)}
              target="_blank"
              rel="noreferrer"
            >
              Watershed outline (GeoJSON)
            </a>
            {r.watershed.refineMethod && ` · ${r.watershed.refineMethod} refinement`}
          </p>
        )}
        <p>
          A bridge is likely for stream order {LIKELY_BRIDGE_ORDER} or higher, a double-line river or a lake. We exclude
          lakes, wetlands and artificial ponds under {SMALL_WATERBODY_HA} ha from the lake rule. A bridge in ministry,
          PSCIS or road atlas records within {RECORDED_STRUCTURE_NEAR_M} m or a railway bridge within{' '}
          {RAIL_BRIDGE_NEAR_M} m still counts. Otherwise the estimate is a culvert.
        </p>
        <p>FPPR presumes fish below 20 % gradient. A steeper reach alone cannot establish absence.</p>
        <p>Freshwater Atlas through fwapg (Simon Norris, MIT) on the public FWA API. {CROSSING_STRUCTURE_SOURCE}</p>
        {r.recordedRead && <p>{FISH_PASSAGE_CROSSINGS_ATTRIBUTION}</p>}
      </DisclosureRow>
    </>
  )
}
