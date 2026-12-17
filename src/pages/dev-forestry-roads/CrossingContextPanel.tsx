import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { InfoTip } from '@/components/ui/info-tip'
import { insetBox } from '@/components/ui/inset-box'
import { notAsked } from '@/lib/state/reads'
import { useRead } from '@/lib/state/web/hooks'
import { cn } from '@/lib/utils'
import { watershedUrl, type CrossingContextRequest, type CrossingContextResult } from './crossingContextService'
import { CROSSING_STRUCTURE_SOURCE, RECORDED_STRUCTURE_NEAR_M, SMALL_WATERBODY_HA } from './crossingStructure'
import { measureAlong } from './fishAccess'
import { fishAccessPoints } from './FishAccessPanel'
import { dataUrl } from '@/lib/dataUrl'
import {
  CROSSING_MATCH_M,
  FISH_PASSAGE_CROSSINGS_ATTRIBUTION,
  FISH_PASSAGE_CROSSINGS_FORMAT,
  recordedCrossingText,
} from './fishPassageCrossings'
import { areaText, percentText, type FwaGradient } from './fwaCrossing'
import { crossingContextReadAtom } from './state/crossingContext'
import type { ContextFeature, Coordinate, Crossing } from './types'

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
  crossings,
}: {
  stream: ContextFeature
  crossings: readonly Crossing[]
}) {
  const points = useMemo(() => fishAccessPoints(stream, crossings), [stream, crossings])
  const [chosen, setChosen] = useState(0)
  const [asked, setAsked] = useState(false)
  const at = points[Math.min(chosen, points.length - 1)]
  const request = useMemo(() => (at ? crossingContextRequest(stream, at.point) : null), [stream, at])
  const { data, loading, error, retry } = useRead(asked && request ? crossingContextReadAtom(request) : noRead)
  if (!request || !at) return null
  return (
    <div className={cn(insetBox(), 'space-y-1 text-2xs')} data-testid="road-stream-crossing-context">
      <div className="flex items-center gap-1">
        <p className="min-w-0 flex-1 text-xs font-medium">At the crossing (FWA)</p>
        <InfoTip label="About the crossing read">
          The watershed above the crossing and the stream&apos;s gradient upstream come from the Freshwater Atlas
          through fwapg&apos;s functions on the public FWA API: the atlas&apos;s fundamental watersheds above the point,
          the one it falls in cut at the point on a DEM, and the gradient from the atlas&apos;s own stream elevations.
          The likely structure follows bcfishpass&apos;s rules for open-bottom crossings: stream order 6 or more, a
          stream mapped through a double-line river or a lake (but not a pond: a lake, wetland or man-made waterbody
          under {SMALL_WATERBODY_HA} ha), or a recorded bridge within {RECORDED_STRUCTURE_NEAR_M} m (a Ministry of
          Transportation bridge, a PSCIS crossing assessed as open-bottom, or a road atlas structure code), or a railway
          bridge within 10 m. It is evidence beside the whole catchment and the culvert check: none of it sizes a
          culvert or places a structure.
        </InfoTip>
      </div>
      {points.length > 1 && (
        <div className="flex flex-wrap gap-1">
          {points.map((p, i) => (
            <Button key={i} size="2xs" variant={i === chosen ? 'secondary' : 'outline'} onClick={() => setChosen(i)}>
              {p.label}
            </Button>
          ))}
        </div>
      )}
      {!asked ? (
        <div className="flex items-center gap-1">
          <p className="min-w-0 flex-1 text-muted-foreground">
            Read the watershed, gradient and nearby structures at {at.label.toLowerCase()}.
          </p>
          <Button size="2xs" variant="outline" onClick={() => setAsked(true)}>
            Read at the crossing
          </Button>
        </div>
      ) : loading && !data ? (
        <p className="text-muted-foreground">Reading the FWA API and structure records…</p>
      ) : error && !data ? (
        <div className="flex items-center gap-1">
          <p className="min-w-0 flex-1 text-warning">{error}</p>
          <Button size="2xs" variant="outline" onClick={retry}>
            Try again
          </Button>
        </div>
      ) : data ? (
        <CrossingContextView result={data} />
      ) : null}
    </div>
  )
}

function gradientText(g: FwaGradient): string | null {
  const parts = [
    g.firstInterval !== null && `first ${g.intervalM} m ${percentText(g.firstInterval)}`,
    g.overReach !== null && `over ${Math.round(g.readM)} m ${percentText(g.overReach)}`,
    g.steepest !== null && `steepest ${g.intervalM} m ${percentText(g.steepest)}`,
  ].filter(Boolean)
  return parts.length ? `Gradient upstream: ${parts.join(', ')}.` : null
}

function CrossingContextView({ result: r }: { result: CrossingContextResult }) {
  const g = r.gradient && gradientText(r.gradient)
  const s = r.suggestion
  return (
    <>
      {r.indexError && <p className="text-warning">Watershed and gradient: {r.indexError}</p>}
      {r.watershed && r.indexed && r.watershedMeasureM !== null && (
        <p data-testid="road-stream-fwa-watershed" data-area-ha={r.watershed.areaHa.toFixed(2)}>
          Watershed above: {r.watershedMeasureM === r.indexed.measureM ? '' : 'at most '}
          {areaText(r.watershed.areaHa)}
          {r.watershedMeasureM !== r.indexed.measureM
            ? ' (fwapg could not cut one at the crossing: this is the whole stream’s, at its mouth)'
            : r.watershed.refineMethod === 'DEM'
              ? ' (the piece the crossing falls in cut at the crossing on a DEM)'
              : r.watershed.refineMethod
                ? ` (fwapg’s refinement: ${r.watershed.refineMethod})`
                : ''}
          .{' '}
          <a
            className="underline"
            href={watershedUrl(r.indexed.blueLineKey, r.watershedMeasureM)}
            target="_blank"
            rel="noreferrer"
          >
            Outline (GeoJSON)
          </a>
        </p>
      )}
      {r.watershedError && <p className="text-muted-foreground">Watershed: {r.watershedError}</p>}
      {g && <p data-testid="road-stream-fwa-gradient">{g}</p>}
      {r.gradient?.steepest != null && r.gradient.steepest >= FISH_PRESUMED_UNDER && (
        <p className="text-muted-foreground">
          A reach of 20 % or more upstream: fish are presumed only under 20 %, so a field check of that reach can matter
          to the class.
        </p>
      )}
      {r.gradientError && <p className="text-muted-foreground">Gradient: {r.gradientError}</p>}
      {r.gradient && r.gradient.readM === 0 && (
        <p className="text-muted-foreground">
          Gradient: no whole {r.gradient.intervalM} m interval upstream of the point (it may be near the stream&apos;s
          head).
        </p>
      )}
      {r.indexed && (
        <p className="text-muted-foreground">
          Blue line {r.indexed.blueLineKey} at {Math.round(r.indexed.measureM)} m
          {r.indexed.distanceM > 0 ? `, ${r.indexed.distanceM.toFixed(0)} m from the point` : ''}.
        </p>
      )}
      <div data-testid="road-stream-likely-structure" data-structure={s.kind}>
        <p className="font-medium">
          {s.kind === 'bridge' ? 'Likely bridge or open-bottom structure' : 'Likely culvert'}
          {s.kind === 'culvert' && !s.notes.length
            ? ': nothing here meets bcfishpass’s rules for an open-bottom structure.'
            : ':'}
        </p>
        {s.reasons.length > 0 && (
          <ul className="list-disc pl-4">
            {s.reasons.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
        )}
        {s.notes.map((note) => (
          <p key={note} data-testid="road-stream-structure-note">
            {note}
          </p>
        ))}
        {r.waterbodyError && (
          <p className="text-muted-foreground">
            Waterbody: {r.waterbodyError} The rule for lines through rivers and lakes applies whatever its size.
          </p>
        )}
        {s.others.length > 0 && <p className="text-muted-foreground">Also recorded: {s.others.join(' ')}</p>}
      </div>
      {r.recorded ? (
        <p data-testid="road-stream-recorded-crossing" data-crossing-type={r.recorded.type ?? ''}>
          bcfishpass records: {recordedCrossingText(r.recorded)}
        </p>
      ) : r.recordedRead ? (
        <p className="text-muted-foreground" data-testid="road-stream-recorded-crossing">
          bcfishpass records no crossing on this stream within {CROSSING_MATCH_M} m.
        </p>
      ) : (
        r.recordedError && <p className="text-muted-foreground">bcfishpass crossings: {r.recordedError}</p>
      )}
      {r.structureErrors.length > 0 && (
        <p className="text-warning">Not read, so the call may miss a recorded bridge: {r.structureErrors.join(' ')}</p>
      )}
      <p className="text-muted-foreground">
        Freshwater Atlas through fwapg (Simon Norris, MIT) on the public FWA API. {CROSSING_STRUCTURE_SOURCE}
        {r.recordedRead ? ` ${FISH_PASSAGE_CROSSINGS_ATTRIBUTION}` : ''}
      </p>
    </>
  )
}
