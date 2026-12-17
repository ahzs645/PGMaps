import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { InfoTip } from '@/components/ui/info-tip'
import { insetBox } from '@/components/ui/inset-box'
import { dataUrl } from '@/lib/dataUrl'
import { notAsked } from '@/lib/state/reads'
import { useRead } from '@/lib/state/web/hooks'
import { cn } from '@/lib/utils'
import {
  BCFISHPASS_ATTRIBUTION,
  FISH_ACCESS_FORMAT,
  FISH_ACCESS_LABELS,
  FISH_ACCESS_NEAR_M,
  PROVINCIAL_ACCESS_ATTRIBUTION,
  downstreamText,
  measureAlong,
  type FishAccessReading,
} from './fishAccess'
import type { FishAccessRequest, FishAccessResult } from './fishAccessService'
import { WIDTH_ESTIMATE_LABELS, type WidthEstimate } from './modelledWidth'
import { fishAccessReadAtom } from './state/fishAccess'
import type { ContextFeature, Coordinate, Crossing } from './types'

const noRead = notAsked<FishAccessResult, { readonly message: string }>('road-design:fish-access:none')
const MAX_POINTS = 6
const tenth = (m: number) => Math.round(m * 10) / 10

/** Where the read is asked: each crossing of the stream, or the middle of its line when none. */
export function fishAccessPoints(stream: ContextFeature, crossings: readonly Crossing[]) {
  const line = stream.geometry.type === 'LineString' ? (stream.geometry.coordinates as Coordinate[]) : null
  if (!line) return []
  if (crossings.length)
    return crossings.slice(0, MAX_POINTS).map((c, i) => ({ label: `Crossing ${i + 1}`, point: c.coordinate }))
  return [{ label: 'The middle of the line', point: line[Math.floor(line.length / 2)] }]
}

/** The read's request for a point on a provincial stream; null for a stream from anywhere else. */
export function fishAccessRequest(stream: ContextFeature, point: Coordinate): FishAccessRequest | null {
  const source = stream.streamSource
  if (source?.dataset !== 'bc-fwa' || stream.geometry.type !== 'LineString') return null
  const blueLineKey = source.blueLineKey == null ? null : Number(source.blueLineKey)
  const measure = source.downstreamRouteMeasure
  const group = source.watershedGroup
  return {
    point,
    blueLineKey,
    fallback:
      blueLineKey != null && measure != null && group
        ? {
            url: dataUrl('fish-access', `v${FISH_ACCESS_FORMAT}`, 'groups', `${group}.json`),
            watershedGroup: group,
            measureM: Math.round(measureAlong(stream.geometry.coordinates as Coordinate[], measure, point) * 10) / 10,
          }
        : null,
  }
}

/**
 * What bcfishpass says about fish access at this stream's crossings, and its modelled channel width,
 * read on request (`state/fishAccess.ts`). Context for the reviewer: it never sets a class or a fish
 * status; **Use** is the one way its width reaches the stream, as an estimate, on the reviewer's click.
 */
export function FishAccessPanel({
  stream,
  crossings,
  recordedWidthM,
  onUseWidth,
}: {
  stream: ContextFeature
  crossings: readonly Crossing[]
  recordedWidthM: number | null
  onUseWidth: (widthM: number) => void
}) {
  const points = useMemo(() => fishAccessPoints(stream, crossings), [stream, crossings])
  const [chosen, setChosen] = useState(0)
  const [asked, setAsked] = useState(false)
  const at = points[Math.min(chosen, points.length - 1)]
  const request = useMemo(() => (at ? fishAccessRequest(stream, at.point) : null), [stream, at])
  const { data, loading, error, retry } = useRead(asked && request ? fishAccessReadAtom(request) : noRead)
  if (!request || !at) return null
  return (
    <div className={cn(insetBox(), 'space-y-1 text-2xs')} data-testid="road-stream-fish-access">
      <div className="flex items-center gap-1">
        <p className="min-w-0 flex-1 text-xs font-medium">Fish access (bcfishpass)</p>
        <InfoTip label="About fish access">
          bcfishpass models which stream reaches salmon, steelhead, bull trout and westslope cutthroat can reach from
          the sea or a mainstem, past natural barriers (falls, steep reaches), and lists the human-made barriers
          downstream and the species observed upstream. It is context, not a fish-stream determination: under FPPR a
          stream under 20 % gradient is presumed fish-bearing until shown otherwise, and resident trout live above many
          natural barriers. The modelled width comes from the segment&apos;s upstream area and precipitation; near
          Prince George it gave the right S1–S4 class at about 2 in 3 field sites, so a width near a class edge needs a
          field measurement. When bcfishpass does not answer, the province&apos;s accessibility model answers for salmon
          and steelhead from a compact copy on the data site.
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
            Read at {at.label.toLowerCase()} from the public bcfishpass service.
          </p>
          <Button size="2xs" variant="outline" onClick={() => setAsked(true)}>
            Read fish access
          </Button>
        </div>
      ) : loading && !data ? (
        <p className="text-muted-foreground">Reading bcfishpass…</p>
      ) : error && !data ? (
        <div className="flex items-center gap-1">
          <p className="min-w-0 flex-1 text-warning">{error}</p>
          <Button size="2xs" variant="outline" onClick={retry}>
            Try again
          </Button>
        </div>
      ) : data ? (
        <FishAccessResultView result={data} recordedWidthM={recordedWidthM} onUseWidth={onUseWidth} />
      ) : null}
    </div>
  )
}

function FishAccessResultView({
  result,
  recordedWidthM,
  onUseWidth,
}: {
  result: FishAccessResult
  recordedWidthM: number | null
  onUseWidth: (widthM: number) => void
}) {
  const r = result.reading
  return (
    <>
      {result.liveError && (
        <p className="text-warning">
          {result.liveError}{' '}
          {r ? 'Showing the provincial model (salmon and steelhead only).' : (result.fallbackError ?? '')}
        </p>
      )}
      {r ? (
        <ReadingView reading={r} />
      ) : (
        !result.liveError && (
          <p className="text-muted-foreground">
            No modelled stream within {FISH_ACCESS_NEAR_M} m of this point. That is not a finding: fish are presumed
            under 20 % gradient.
          </p>
        )
      )}
      {result.width ? (
        <WidthView width={result.width} recordedWidthM={recordedWidthM} onUseWidth={onUseWidth} />
      ) : (
        result.widthError && <p className="text-muted-foreground">Modelled width: {result.widthError}</p>
      )}
      <p className="text-muted-foreground">
        {r?.source === 'provincial-model' ? PROVINCIAL_ACCESS_ATTRIBUTION : BCFISHPASS_ATTRIBUTION}
      </p>
    </>
  )
}

function ReadingView({ reading: r }: { reading: FishAccessReading }) {
  const downstream = downstreamText(r)
  return (
    <>
      <ul className="grid grid-cols-[auto_1fr] gap-x-2" data-fish-access-source={r.source}>
        {r.groups.map((g) => (
          <li key={g.key} className="contents" data-fish-group={g.key} data-fish-access={g.access}>
            <span>{g.label}</span>
            <span className={g.access === 'not-modelled' ? 'text-muted-foreground' : undefined}>
              {FISH_ACCESS_LABELS[g.access]}
            </span>
          </li>
        ))}
      </ul>
      {downstream && <p>{downstream}</p>}
      {r.observedUpstream && (
        <p>
          Observed upstream: {r.observedUpstream.length ? r.observedUpstream.join(', ') : 'none recorded'}
          {r.speciesDownstream?.length ? `; downstream: ${r.speciesDownstream.join(', ')}` : ''}.
        </p>
      )}
      <p className="text-muted-foreground">
        {r.source === 'bcfishpass'
          ? `Segment ${r.distanceM.toFixed(0)} m from the point, blue line ${r.blueLineKey}, ${r.watershedGroup}` +
            (r.gradient !== null ? `, gradient ${(r.gradient * 100).toFixed(1)} %.` : '.')
          : `Blue line ${r.blueLineKey} at ${r.measureM.toFixed(0)} m, ${r.watershedGroup}.` +
            (r.changeWithinM !== null && r.changeWithinM < 25
              ? ` The model changes ${r.changeWithinM.toFixed(0)} m away: check which side the crossing is on.`
              : '')}
      </p>
    </>
  )
}

function WidthView({
  width,
  recordedWidthM,
  onUseWidth,
}: {
  width: WidthEstimate
  recordedWidthM: number | null
  onUseWidth: (widthM: number) => void
}) {
  const w = tenth(width.widthM)
  const inUse = recordedWidthM === w
  const estimate = width.source === 'bcfishpass-model' || width.source === 'formula'
  return (
    <div data-testid="road-stream-modelled-width">
      <p>
        Channel width {w} m: {WIDTH_ESTIMATE_LABELS[width.source]}
        {estimate ? `, half of crews within ${tenth(width.rangeM[0])}–${tenth(width.rangeM[1])} m` : ''}.
      </p>
      {estimate && width.nearEdgesM.length > 0 && (
        <p className="text-warning">
          Near the {width.nearEdgesM.join(' and ')} m class edge{width.nearEdgesM.length > 1 ? 's' : ''}: measure the
          channel before relying on its class.
        </p>
      )}
      {width.source === 'bcfishpass-field' && width.formulaM !== null && (
        <p className="text-muted-foreground">The model alone gives {tenth(width.formulaM)} m.</p>
      )}
      <Button size="2xs" variant="outline" disabled={inUse} onClick={() => onUseWidth(w)}>
        {inUse ? 'In use as channel width' : `Use ${w} m as an estimated channel width`}
      </Button>
    </div>
  )
}
