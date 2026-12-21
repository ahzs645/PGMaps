import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { DisclosureRow } from '@/components/ui/disclosure'
import { ColumnHeader, EngineeringTable } from '@/components/ui/engineering-table'
import { InfoTip } from '@/components/ui/info-tip'
import { StatGroup } from '@/components/ui/stat-group'
import { TableFrame } from '@/components/ui/table-frame'
import { notAsked } from '@/lib/state/reads'
import { useRead } from '@/lib/state/web/hooks'
import {
  flowInUnit,
  flowTableUnit,
  flowText,
  summariseFlow,
  WET_CAVEATS,
  WET_SOURCE_LABEL,
  WET_SOURCE_SHORT,
  type WetFlowRequest,
  type WetSegmentFlow,
} from '@/lib/watershed/wetFlow'
import type { FwaIndexedPoint } from './fwaCrossing'
import { wetFlowReadAtom } from './state/wetFlow'

const noRead = notAsked<WetSegmentFlow, { readonly message: string }>('road-design:wet-flow:none')
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/**
 * wet's modelled long-term monthly flow on the FWA segment at a crossing (`src/lib/watershed/wetFlow.ts`),
 * read on request: about 2 MB from wet's public files. Evidence beside the drainage check's own peak
 * flow: a 1981–2010 monthly mean, never a design flood, and it never sizes a culvert.
 */
export function WetFlowSection({ at }: { at: FwaIndexedPoint }) {
  const [asked, setAsked] = useState(false)
  const request = useMemo<WetFlowRequest>(
    () => ({ blueLineKey: at.blueLineKey, measureM: Math.round(at.measureM * 10) / 10 }),
    [at.blueLineKey, at.measureM],
  )
  const { data, loading, error, retry } = useRead(asked ? wetFlowReadAtom(request) : noRead)
  return (
    <div className="space-y-1.5 border-t pt-1.5" data-testid="road-stream-wet-flow">
      <div className="flex items-center gap-2">
        <p className="min-w-0 flex-1 text-muted-foreground">Modelled flow, 1981–2010</p>
        {!asked && (
          <Button size="2xs" variant="outline" onClick={() => setAsked(true)} data-testid="road-stream-wet-flow-read">
            Read modelled flow
          </Button>
        )}
        {loading && <span className="text-muted-foreground">Reading…</span>}
        <InfoTip label="About the modelled flow">
          Long-term monthly mean flow on this Freshwater Atlas segment from New Graph Environment’s wet: PCIC’s routed
          VIC-GL model and wet’s open water balance. A model estimate, not a gauge and not a design flood. Reads about 2
          MB.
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
      {data && <WetFlowView flow={data} />}
    </div>
  )
}

function WetFlowView({ flow }: { flow: WetSegmentFlow }) {
  if (!flow.flows.length)
    return (
      <p className="text-muted-foreground">wet publishes no flow for this segment (a connector or side channel).</p>
    )
  const preferred = flow.flows.find((f) => f.pick) ?? flow.flows[0]
  const s = summariseFlow(preferred)
  const items = [
    { label: 'Mean annual', value: flowText(s.meanAnnual) },
    { label: `High · ${s.highMonth ? MONTHS[s.highMonth - 1] : '—'}`, value: flowText(s.high) },
    { label: `Low · ${s.lowMonth ? MONTHS[s.lowMonth - 1] : '—'}`, value: flowText(s.low) },
  ]
  // Short source names and one unit keep the table inside the narrowest panel; the legend names them in full.
  const unit = flowTableUnit(flow.flows)
  return (
    <>
      <p className="text-xs">
        <span className="font-medium">Estimate · </span>
        {WET_SOURCE_LABEL[preferred.source]}
        {preferred.pick ? ', wet’s default here' : ''}
      </p>
      <div data-testid="road-stream-wet-flow-summary" data-mean-annual={s.meanAnnual?.toPrecision(4)}>
        <StatGroup items={items} aria-label="Modelled monthly flow" />
      </div>
      <TableFrame bordered={false}>
        <EngineeringTable rowHeaders compact data-testid="road-stream-wet-flow-table">
          <thead>
            <tr>
              <ColumnHeader label="Month" className="text-left" />
              {flow.flows.map((f) => (
                <ColumnHeader key={f.source} label={WET_SOURCE_SHORT[f.source] + (f.pick ? ' *' : '')} unit={unit} />
              ))}
            </tr>
          </thead>
          <tbody>
            {['Year', ...MONTHS].map((label, m) => (
              <tr key={label}>
                <th scope="row">{label}</th>
                {flow.flows.map((f) => (
                  <td key={f.source}>{flowInUnit(f.q[m] ?? null, unit)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </EngineeringTable>
      </TableFrame>
      <p className="text-muted-foreground" data-testid="road-stream-wet-flow-legend">
        {flow.flows.some((f) => f.pick) && '* wet’s default here. '}
        {flow.flows.map((f) => `${WET_SOURCE_SHORT[f.source]}: ${WET_SOURCE_LABEL[f.source]}.`).join(' ')}
      </p>
      {WET_CAVEATS.map((c) => (
        <p key={c} className="text-muted-foreground">
          {c}
        </p>
      ))}
      <DisclosureRow title="Flow details" summary="wet (MIT) · PCIC" contentClassName="space-y-2 text-muted-foreground">
        <p>
          FWA segment {flow.segment.linearFeatureId}, watershed group {flow.segment.watershedGroup}, drainage{' '}
          {flow.segment.drainageCode}. * marks wet’s default source for the segment: PCIC routed unless it is far below
          the balance.
        </p>
        {flow.missing.length > 0 && (
          <p>No {flow.missing.map((s) => WET_SOURCE_LABEL[s]).join(' or ')} for this segment.</p>
        )}
        <p>
          Read {(flow.bytesRead / 1e6).toFixed(1)} MB of wet’s published discharge
          {flow.built ? `, build of ${flow.built.slice(0, 10)}` : ''}.
        </p>
        <p>
          New Graph Environment Ltd., wet: stream flow for the BC Freshwater Atlas (MIT). Pacific Climate Impacts
          Consortium, hydromosaic routed streamflow. The balance contains modified Copernicus Climate Change Service
          information.
        </p>
      </DisclosureRow>
    </>
  )
}
