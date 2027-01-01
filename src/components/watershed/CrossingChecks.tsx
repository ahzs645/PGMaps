import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { downloadText } from '@/lib/download'
import { type CorridorScreen } from '../../lib/watershed/corridorScreen'
import { crossingProximity, REVIEW_DISTANCE_M, type StreamObservation } from '../../lib/watershed/evidence'

export function CrossingChecks({
  report,
  fullGrid,
  controls,
  observations,
  onStation,
}: {
  report?: CorridorScreen
  fullGrid?: boolean
  controls?: React.ReactNode
  observations?: StreamObservation[]
  onStation: (m: number) => void
}) {
  const [expanded, setExpanded] = useState(false)
  if (!report) return null
  const { mapped, ground } = report
  const contacts = ground?.contacts ?? []
  const nearby = crossingProximity(contacts, mapped)
  const points = [
    ...mapped.map((m) => ({
      at: m.chainage,
      xy: m.coordinate,
      kind: 'Mapped',
      label: m.name,
      detail: m.riparian?.code ?? 'Class unresolved',
    })),
    ...contacts.map((t, i) => {
      const match = nearby[i]
      const label =
        match.kind === 'terrain-only'
          ? 'Terrain only'
          : match.kind === 'nearby'
            ? 'Near ' + mapped[match.index].name
            : 'Ambiguous overlap'
      return {
        at: t.chainage,
        xy: t.coordinate,
        kind: 'Terrain',
        label,
        detail: t.areaHa.toFixed(2) + ' ha' + (t.limited ? ' · edge limited' : ''),
      }
    }),
  ].sort((a, b) => a.at - b.at)
  const exportChecks = () =>
    downloadText(
      JSON.stringify({
        type: 'FeatureCollection',
        features: [
          ...points.map(({ xy, ...properties }) => ({
            type: 'Feature',
            geometry: { type: 'Point', coordinates: xy },
            properties: {
              ...properties,
              stationM: properties.at,
              grid: ground ? (fullGrid ? 'source' : 'corridor') : undefined,
              gridM: ground?.cellM,
              thresholdHa: ground?.thresholdHa,
            },
          })),
          ...(observations ?? []).map(({ coordinate, ...p }) => ({
            type: 'Feature',
            geometry: { type: 'Point', coordinates: coordinate },
            properties: { ...p, kind: 'Field observation' },
          })),
        ],
      }),
      'crossing-checks.geojson',
      'application/geo+json',
    )
  return (
    <details className="my-2 rounded-md border p-2 text-xs" data-testid="crossing-checks">
      <summary className="cursor-pointer font-semibold">
        Crossing checks · {mapped.length} mapped · {contacts.length} terrain
      </summary>
      <p className="my-2 text-muted-foreground">
        Select a station on the active road. Nearby means within {REVIEW_DISTANCE_M} m along the road and on the map.
        Terrain contacts are unpriced leads. Ambiguous matches need individual review.
      </p>
      {controls}
      {ground && (
        <p>
          {fullGrid ? 'Source' : 'Corridor'} grid {Number(ground.cellM.toFixed(2))} m · ≥{ground.thresholdHa} ha{' '}
          {ground.gaps || ground.missing > 0 ? '· gaps in terrain' : ''}
        </p>
      )}
      {report.error && <p>{report.error}</p>}
      {points.slice(0, expanded ? points.length : 12).map(({ at, kind, label, detail }, i) => (
        <button
          type="button"
          key={i}
          onClick={() => onStation(at)}
          className="flex w-full items-start gap-2 border-b py-2 text-left hover:bg-muted"
        >
          <strong className="min-w-14 tabular-nums">{at.toFixed(1)} m</strong>
          <span>
            {kind === 'Mapped' ? 'Mapped · ' : ''}
            {label}
            <span className="block text-muted-foreground">{detail}</span>
          </span>
        </button>
      ))}
      {points.length > 12 && (
        <Button size="sm" variant="ghost" onClick={() => setExpanded(!expanded)}>
          {expanded ? 'Show fewer' : 'Show all ' + points.length}
        </Button>
      )}
      {!!observations?.length && (
        <div className="my-3 space-y-1">
          <strong>Field widths · project area</strong>
          {observations.map((site) => (
            <div key={site.id}>
              Site {site.id} · {site.channelWidthM} m · {site.date}
            </div>
          ))}
          <p className="text-muted-foreground">
            Survey points are independent of crossing locations and class assignments.
          </p>
        </div>
      )}
      {ground && ground.cellM >= 10 && (
        <p className="my-2 font-medium">
          Coarse ground can miss small channels. Check the original stream inventory and field evidence.
        </p>
      )}
      {(points.length > 0 || !!observations?.length) && (
        <Button size="sm" variant="outline" className="mt-2" onClick={exportChecks}>
          Export check points
        </Button>
      )}
    </details>
  )
}
