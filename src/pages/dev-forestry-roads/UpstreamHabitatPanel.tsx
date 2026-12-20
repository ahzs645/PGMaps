import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { InfoTip } from '@/components/ui/info-tip'
import { UPSTREAM_HABITAT_ATTRIBUTION, UpstreamHabitatTable } from '@/components/watershed/UpstreamHabitatTable'
import { notAsked } from '@/lib/state/reads'
import { useRead } from '@/lib/state/web/hooks'
import { measureAlong } from '@/lib/watershed/fishAccess'
import type { UpstreamRequest, UpstreamResult } from '@/lib/watershed/upstreamHabitatService'
import { upstreamHabitatReadAtom } from './state/upstreamHabitat'
import type { ContextFeature, Coordinate } from './types'

const noRead = notAsked<UpstreamResult, { readonly message: string }>('road-design:upstream-habitat:none')

/** The read's request for a crossing of a provincial stream: its blue line and route measure; null otherwise. */
export function upstreamHabitatRequest(stream: ContextFeature, point: Coordinate): UpstreamRequest | null {
  const source = stream.streamSource
  if (source?.dataset !== 'bc-fwa' || stream.geometry.type !== 'LineString') return null
  const blueLineKey = source.blueLineKey == null ? null : Number(source.blueLineKey)
  const measure = source.downstreamRouteMeasure
  const measureM =
    blueLineKey != null && measure != null
      ? Math.round(measureAlong(stream.geometry.coordinates as Coordinate[], measure, point) * 10) / 10
      : null
  return { point, blueLineKey, measureM }
}

/**
 * What a crossing here would cut off: bcfishpass's modelled habitat above the point, by species, and
 * the human-made barriers already above it. Read on request; context for the reviewer, never a class.
 */
export function UpstreamHabitatPanel({ stream, point }: { stream: ContextFeature; point: Coordinate }) {
  const [asked, setAsked] = useState(false)
  const request = useMemo(() => upstreamHabitatRequest(stream, point), [stream, point])
  const { data, loading, error, retry } = useRead(asked && request ? upstreamHabitatReadAtom(request) : noRead)
  if (!request) return null
  return (
    <div className="space-y-1.5 border-t pt-2" data-testid="road-stream-upstream-habitat">
      <div className="flex items-center gap-2" aria-live="polite">
        {!asked ? (
          <Button size="xs" variant="outline" onClick={() => setAsked(true)}>
            Read upstream habitat
          </Button>
        ) : (
          <p className="text-sm font-semibold">{loading && !data ? 'Tracing upstream…' : 'Upstream habitat'}</p>
        )}
        <span className="ml-auto text-muted-foreground">bcfishpass</span>
        <InfoTip label="About upstream habitat">
          The stream network above this point and the habitat bcfishpass models in it for each species, summed as its
          crossings table does: what a barrier here would cut off. A model, not a field survey.{' '}
          {UPSTREAM_HABITAT_ATTRIBUTION}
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
      {data && <UpstreamHabitatTable summary={data.summary} compact />}
    </div>
  )
}
