import { KeyValueRows } from '@/components/ui/map-panels'
import { areaText } from '@/lib/watershed/fwaCrossing'
import type { UpstreamSummary } from '@/lib/watershed/upstreamHabitat'

export const UPSTREAM_HABITAT_ATTRIBUTION =
  'Contains information from BCFISHPASS, which is made available here under the Open Database License (ODbL). ' +
  'Contains information licensed under the Open Government Licence – British Columbia (Freshwater Atlas).'

const km = (v: number | null) => (v === null ? '–' : v < 10 ? v.toFixed(2) : v.toFixed(1))

/**
 * bcfishpass's habitat above a point, as its `crossings_vw` reports it for a crossing: the network, the
 * part below the next human-made barrier, and per modelled species the length it can reach, spawn and
 * rear in. Shared by the upstream habitat page and the road designer's stream panel. Presentational.
 */
export function UpstreamHabitatTable({
  summary,
  watershedHa,
  compact = false,
}: {
  summary: UpstreamSummary
  /** The FWA watershed above the point, ha, when read. */
  watershedHa?: number | null
  compact?: boolean
}) {
  const modelled = summary.species.filter((s) => s.modelled)
  const text = compact ? 'text-2xs' : 'text-xs'
  return (
    <div className="space-y-2" data-testid="upstream-habitat">
      <KeyValueRows
        variant="grid"
        className={`gap-y-1 ${text}`}
        rows={[
          ...(watershedHa ? [{ key: 'shed', label: 'Watershed', value: areaText(watershedHa) }] : []),
          {
            key: 'network',
            label: 'Stream network',
            value: `${km(summary.totalNetworkKm)} km (${km(summary.totalStreamKm)} km of stream)`,
          },
          {
            key: 'below',
            label: 'Below the next barrier',
            value: `${km(summary.belowBarriers.networkKm)} km`,
          },
          {
            key: 'barriers',
            label: 'Human-made barriers upstream',
            value: String(summary.barriersUpstream.length),
          },
        ]}
      />
      {modelled.length ? (
        <table className={`w-full tabular-nums ${text}`} data-testid="upstream-habitat-species">
          <caption className="sr-only">Modelled habitat upstream, km</caption>
          <thead className="text-muted-foreground">
            <tr className="text-left">
              <th className="font-medium">Species</th>
              <th className="text-right font-medium">Reach</th>
              <th className="text-right font-medium">Spawn</th>
              <th className="text-right font-medium">Rear</th>
              <th className="text-right font-medium" title="Spawning or rearing below the next human-made barrier">
                Below barrier
              </th>
            </tr>
          </thead>
          <tbody>
            {modelled.map((s) => (
              <tr key={s.key} data-species={s.key} className="border-t border-border/50">
                <td>{s.label}</td>
                <td className="text-right">{km(s.networkKm)}</td>
                <td className="text-right">{km(s.spawningKm)}</td>
                <td className="text-right">{km(s.rearingKm)}</td>
                <td className="text-right">{km(s.belowBarriers.spawningRearingKm)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className={`${text} text-muted-foreground`}>bcfishpass models no species on these streams.</p>
      )}
      {summary.unmatchedKm > 0.05 && (
        <p className={`${text} text-warning`}>
          {km(summary.unmatchedKm)} km of the traced network has no bcfishpass piece: the two reads disagree.
        </p>
      )}
    </div>
  )
}
