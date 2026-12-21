import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { InfoTip } from '@/components/ui/info-tip'
import { DisclosureRow } from '@/components/ui/disclosure'
import { KeyValueRows } from '@/components/ui/map-panels'
import { dataUrl } from '@/lib/dataUrl'
import { notAsked } from '@/lib/state/reads'
import { useRead } from '@/lib/state/web/hooks'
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
import { MODELLED_WIDTH_ATTRIBUTION, WIDTH_ESTIMATE_LABELS, type WidthEstimate } from './modelledWidth'
import { fishAccessReadAtom } from './state/fishAccess'
import type { ContextFeature, Coordinate } from './types'

const noRead = notAsked<FishAccessResult, { readonly message: string }>('road-design:fish-access:none')
const tenth = (m: number) => Math.round(m * 10) / 10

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
  point,
  location,
  recordedWidthM,
  onUseWidth,
}: {
  stream: ContextFeature
  point: Coordinate
  location: string
  recordedWidthM: number | null
  onUseWidth: (widthM: number) => void
}) {
  const [asked, setAsked] = useState(false)
  const request = useMemo(() => fishAccessRequest(stream, point), [stream, point])
  const { data, loading, error, retry } = useRead(asked && request ? fishAccessReadAtom(request) : noRead)
  if (!request) return null
  return (
    <div className="space-y-1.5 border-t pt-2" data-testid="road-stream-fish-access">
      <div className="flex items-center gap-2" aria-live="polite">
        {!asked ? (
          <Button size="xs" variant="outline" onClick={() => setAsked(true)}>
            Read fish access
          </Button>
        ) : (
          <p className="text-sm font-semibold">{loading && !data ? 'Reading fish access…' : 'Fish access'}</p>
        )}
        <span className="ml-auto text-muted-foreground">{data ? location : 'bcfishpass'}</span>
        <InfoTip label="About fish access">
          Check which fish can reach this point and get a channel width estimate. Resident fish may live above barriers.
          FPPR presumes fish below 20 % gradient. This check never sets fish status or class.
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
      {data && <FishAccessResultView result={data} recordedWidthM={recordedWidthM} onUseWidth={onUseWidth} />}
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
  const provincial = r?.source === 'provincial-model'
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
            No modelled stream within {FISH_ACCESS_NEAR_M} m. Fish are still presumed below 20 % gradient.
          </p>
        )
      )}
      {result.width ? (
        <WidthView width={result.width} recordedWidthM={recordedWidthM} onUseWidth={onUseWidth} />
      ) : (
        result.widthError && <p className="text-muted-foreground">Modelled width: {result.widthError}</p>
      )}
      <DisclosureRow
        title="Fish details"
        summary={provincial ? (result.width ? 'BC (OGL) + ODbL' : 'BC (OGL)') : 'BCFISHPASS (ODbL)'}
        contentClassName="space-y-2 text-muted-foreground"
      >
        {r?.observedUpstream && (
          <p>
            Upstream observations · {r.observedUpstream.length ? r.observedUpstream.join(', ') : 'none recorded'}
            {r.speciesDownstream?.length ? `. Downstream species · ${r.speciesDownstream.join(', ')}` : ''}.
          </p>
        )}
        {r && (
          <p>
            Blue line {r.blueLineKey} at {r.measureM.toFixed(0)} m, {r.watershedGroup}.
            {r.source === 'bcfishpass' && ` Segment ${r.distanceM.toFixed(0)} m from the point.`}
            {r.gradient !== null && ` Gradient ${(r.gradient * 100).toFixed(1)} %.`}
          </p>
        )}
        {result.width && <p>Channel width · {WIDTH_ESTIMATE_LABELS[result.width.source]}</p>}
        <p>{provincial ? PROVINCIAL_ACCESS_ATTRIBUTION : BCFISHPASS_ATTRIBUTION}</p>
        {provincial && result.width && <p>{MODELLED_WIDTH_ATTRIBUTION}</p>}
      </DisclosureRow>
    </>
  )
}

function ReadingView({ reading: r }: { reading: FishAccessReading }) {
  const downstream = downstreamText(r)
  const rows = (['observed', 'accessible', 'barrier-downstream', 'not-modelled'] as const).flatMap((access) => {
    const groups = r.groups.filter((g) => g.access === access)
    if (!groups.length) return []
    const label = FISH_ACCESS_LABELS[access]
    return [
      {
        key: access,
        label: label[0].toUpperCase() + label.slice(1),
        value: groups.map((group, i) => (
          <span key={group.key} data-fish-group={group.key} data-fish-access={access}>
            {i > 0 && ', '}
            {group.label}
          </span>
        )),
      },
    ]
  })
  return (
    <div className="space-y-1" data-fish-access-source={r.source}>
      <KeyValueRows rows={rows} variant="grid" className="gap-y-1 text-2xs" />
      {downstream && <p>{downstream}</p>}
      {r.changeWithinM !== null && r.changeWithinM < 25 && (
        <p className="text-warning">
          The model changes {r.changeWithinM.toFixed(0)} m away. Check which side the crossing is on.
        </p>
      )}
    </div>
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
    <div className="space-y-1 border-t pt-1.5" data-testid="road-stream-modelled-width">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <span className="text-xs font-medium">
          {estimate ? 'Estimated' : width.source === 'bcfishpass-field' ? 'Crew' : 'Mapped'} width · {w} m
        </span>
        <Button
          size="2xs"
          variant="outline"
          disabled={inUse}
          onClick={() => onUseWidth(w)}
          aria-label={inUse ? 'In use as channel width' : `Use estimate of ${w} m as channel width`}
        >
          {inUse ? 'In use' : 'Use estimate'}
        </Button>
      </div>
      {estimate && (
        <p className="text-muted-foreground">
          Half of field widths fall within {tenth(width.rangeM[0])}–{tenth(width.rangeM[1])} m.
        </p>
      )}
      {estimate && width.nearEdgesM.length > 0 && (
        <p className="text-warning">
          Near the {width.nearEdgesM.join(' and ')} m class edge{width.nearEdgesM.length > 1 ? 's' : ''}. Measure in the
          field.
        </p>
      )}
      {width.source === 'bcfishpass-field' && width.formulaM !== null && (
        <p className="text-muted-foreground">The model alone gives {tenth(width.formulaM)} m.</p>
      )}
    </div>
  )
}
