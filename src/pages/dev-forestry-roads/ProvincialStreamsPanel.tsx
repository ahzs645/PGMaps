import { useAtomValue, useAtomSet } from '@effect/atom-react'
import { useState } from 'react'
import { insetBox } from '@/components/ui/inset-box'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { DisclosureRow } from '@/components/ui/disclosure'
import { InfoTip } from '@/components/ui/info-tip'
import { InlineAlert } from '@/components/ui/map-panels'
import { provincialProgressAtom, provincialRunAtom } from './state/provincialStreams'
import {
  STREAM_SOURCE_LABELS,
  type ProvincialDataset,
  BC_STREAM_SOURCES,
  mergeProvincialStreams,
  streamQueryBounds,
  parseStreamQueryBounds,
} from './provincialStreamData'
import { parseProject } from './project'
import type { ContextFeature } from './types'
import type { RoadWorkspace } from './useRoadWorkspace'

export function ProvincialStreamsPanel({
  workspace: w,
  inspecting,
}: {
  workspace: RoadWorkspace
  inspecting?: boolean
}) {
  const progress = useAtomValue(provincialProgressAtom)
  const run = useAtomSet(provincialRunAtom)
  const [error, setError] = useState('')
  const road = w.project.designPlaceholderId ? undefined : w.alignment
  const data = w.project.provincialStreamData
  const loading = !!progress?.pending.length
  const sources = Object.keys(STREAM_SOURCE_LABELS) as ProvincialDataset[]
  const missing =
    data?.coverage === 'partial-query' ? sources.filter((key) => data.sourceCounts[key] === undefined) : []
  const load = (retry = false) => {
    setError('')
    try {
      const resume = retry ? data : undefined
      if (!road && !w.project.terrain.bounds && !resume) throw Error('Draw a road to define the stream query area.')
      const bounds =
        resume?.bounds ??
        (road
          ? streamQueryBounds(road.points.map((p) => p.coordinate))
          : parseStreamQueryBounds(w.project.terrain.bounds))
      let expected = data
      run({
        bounds,
        resume,
        publish: (next, streams) => {
          w.update(
            (project) => {
              // Undo, opening a project or a newer load must never be overwritten by a late page.
              if (project.provincialStreamData !== expected) throw Error('Saved query changed. Reload the corridor.')
              if (streams) {
                const context = mergeProvincialStreams(project.context, streams)
                parseProject({ ...project, context, provincialStreamData: next })
                return { ...project, context, provincialStreamData: next }
              }
              return { ...project, provincialStreamData: next }
            },
            streams ? 'Load BC streams' : 'Update stream evidence',
          )
          expected = next
        },
      })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load provincial stream evidence.')
    }
  }
  const outsideScope =
    data &&
    road?.points.some(
      ({ coordinate: [x, y] }) => x < data.bounds[0] || x > data.bounds[2] || y < data.bounds[1] || y > data.bounds[3],
    )
  const failed = sources.filter((key) => progress?.failures[key])
  const retry = missing.length > 0 && !failed.includes('streams') && !outsideScope
  if (inspecting && !loading && !failed.length && !missing.length && !outsideScope) return null
  return (
    <div className={cn(insetBox(), 'space-y-1')} data-testid="provincial-stream-context">
      {!inspecting && (
        <div className="flex items-center gap-1">
          <Button
            size="sm"
            variant="outline"
            className="min-w-0 flex-1 text-xs"
            disabled={loading || !!w.busy}
            onClick={() => load()}
          >
            {loading ? 'Loading BC stream evidence…' : 'Load BC streams & evidence'}
          </Button>
          <InfoTip label="About provincial stream evidence">
            Reads the regional terrain area before drawing, then the active road’s bounds plus 500 m. Retry uses the
            saved area. Missing records cannot rule out fish or a watershed. A refresh keeps your streams and notes.
            Review any reach whose geometry changed.
          </InfoTip>
          {loading && (
            <Button variant="ghost" size="sm" onClick={() => run(null)}>
              Cancel
            </Button>
          )}
        </div>
      )}
      <div role="status" className="space-y-1 text-2xs">
        {loading && <p>Pending · {progress?.pending.map((key) => STREAM_SOURCE_LABELS[key]).join(', ')}</p>}
        {failed.map((key) => (
          <p key={key} className="text-warning">
            {STREAM_SOURCE_LABELS[key]} · {progress?.failures[key]}
          </p>
        ))}
        {missing.length > 0 && !loading && (
          <p className="text-warning">
            Evidence incomplete · {missing.map((key) => STREAM_SOURCE_LABELS[key]).join(', ')}
          </p>
        )}
        {retry && !loading && (
          <Button size="xs" variant="outline" disabled={!!w.busy} onClick={() => load(true)}>
            Retry missing sources
          </Button>
        )}
      </div>
      {error && <InlineAlert tone="warning">{error}</InlineAlert>}
      {outsideScope && (
        <InlineAlert tone="warning">
          The active road extends outside the saved provincial query. Load evidence for its current corridor.
        </InlineAlert>
      )}
      {data && !inspecting && (
        <DisclosureRow
          title="BC evidence"
          summary={
            missing.length
              ? `${data.streamFeatureIds.length} flow arcs · evidence incomplete`
              : `${data.streamFeatureIds.length} flow arcs · ${data.fish.length} fish observations · ${data.watersheds.length} watersheds${data.fieldWidths ? ` · ${data.fieldWidths.length} measured widths` : ''}`
          }
          contentClassName="space-y-1 text-2xs"
        >
          {missing.length > 0 &&
            sources.map((key) => (
              <p key={key}>
                {STREAM_SOURCE_LABELS[key]} · {data.sourceCounts[key] ?? 'Unchecked'}
              </p>
            ))}
          <p className="text-muted-foreground">Retrieved {data.retrievedAt}. Results cover this query only.</p>
          <p className="break-words text-muted-foreground">
            Query W/S/E/N: {data.bounds.map((v) => v.toFixed(5)).join(', ')}
          </p>
          <p className="text-muted-foreground">
            FWA flow lines include inferred and constructed reaches. Check banks in the field. Violet points mark fish
            observations and amber outlines mark community watersheds. Measured channel widths are listed under each
            stream{data.fieldWidths ? '' : ' (not in this query: load again to add them)'}.
          </p>
          <div className="flex flex-wrap gap-x-2 gap-y-1">
            {Object.entries(BC_STREAM_SOURCES).map(([id, source]) => (
              <a key={id} className="underline" href={source.catalogueUrl} target="_blank" rel="noreferrer">
                {source.name}
              </a>
            ))}
          </div>
        </DisclosureRow>
      )}
    </div>
  )
}

export function ProvincialStreamSourceView({ stream }: { stream: ContextFeature }) {
  const source = stream.streamSource
  if (!source) return null
  return (
    <div className="text-2xs text-muted-foreground" data-testid="stream-source-evidence">
      <DisclosureRow
        title="FWA source"
        summary={`Order ${source.streamOrder ?? 'unknown'} · #${source.sourceId}`}
        contentClassName="space-y-1 [overflow-wrap:anywhere]"
      >
        <p>
          FWA source record {source.sourceId} · retrieved {source.retrievedAt.slice(0, 10)}
        </p>
        <p>
          Flow arc type {source.edgeType ?? 'unknown'} · source {source.featureSource ?? 'not recorded'} · stream order{' '}
          {source.streamOrder ?? 'unknown'}
        </p>
        <p>Stream order is a network attribute; it does not determine the riparian class.</p>
        <a
          className="underline"
          href={`${BC_STREAM_SOURCES.streams.serviceUrl}/query?${new URLSearchParams({ f: 'pjson', objectIds: source.sourceId, outFields: '*', returnGeometry: 'false' })}`}
          target="_blank"
          rel="noreferrer"
        >
          Inspect provincial source record
        </a>
      </DisclosureRow>
    </div>
  )
}
