/**
 * drift's transition summary for a whole watershed group, counted in the browser from the group's
 * full-resolution transition COG: the tree figures beside the ones the catalogue publishes, and the
 * area that changed by class. Over the item's whole footprint, or only the cells whose centres are
 * inside the FWA watershed group (the catalogue's `in_wsg` scope).
 */
import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { ColumnHeader, EngineeringTable } from '@/components/ui/engineering-table'
import { InlineAlert } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { TableFrame } from '@/components/ui/table-frame'
import { tallyFloodplainCog } from '@/lib/floodplain/floodplainClient'
import type { FloodplainItem } from '@/lib/floodplain/stac'
import { classBalance, transitionSummary, treeChange, type TransitionCounts } from '@/lib/floodplain/transition'
import { fwaApiUrl, FWA_API } from '@/lib/watershed/fwaApi'

type Scope = 'group' | 'footprint'
const SCOPES = [
  { value: 'group' as const, label: 'In the group' },
  { value: 'footprint' as const, label: 'Whole footprint' },
]
const CELL_M2 = 100
const ha = (v: number | null | undefined) =>
  v == null ? '—' : v.toLocaleString('en-CA', { minimumFractionDigits: 1, maximumFractionDigits: 1 })

async function watershedGroupPolygons(wsg: string, signal: AbortSignal): Promise<[number, number][][][]> {
  const url = fwaApiUrl(FWA_API, 'collections/whse_basemapping.fwa_watershed_groups_poly', {
    watershed_group_code: wsg,
    properties: 'watershed_group_code',
  })
  const response = await fetch(url, { signal })
  if (!response.ok) throw Error(`The FWA API answered ${response.status} for the group's outline.`)
  const body = (await response.json()) as { features?: { geometry?: { type: string; coordinates: unknown } }[] }
  const polygons = (body.features ?? []).flatMap((f) =>
    f.geometry?.type === 'Polygon'
      ? [f.geometry.coordinates as [number, number][][]]
      : f.geometry?.type === 'MultiPolygon'
        ? (f.geometry.coordinates as [number, number][][][])
        : [],
  )
  if (!polygons.length) throw Error(`The FWA API has no outline for ${wsg}.`)
  return polygons
}

type Run =
  | { state: 'idle' }
  | { state: 'running'; done: number; total: number }
  | { state: 'done'; scope: Scope; counts: TransitionCounts; seconds: number }
  | { state: 'error'; message: string }

export function ChangeSummary({ item }: { item: FloodplainItem | null }) {
  const [scope, setScope] = useState<Scope>('group')
  const [run, setRun] = useState<Run>({ state: 'idle' })
  const abort = useRef<AbortController | null>(null)
  // The page gives each group its own instance (`key`), so a count never outlives its group.
  useEffect(() => () => abort.current?.abort(), [])

  const start = async () => {
    if (!item) return
    abort.current?.abort()
    const controller = new AbortController()
    abort.current = controller
    const started = performance.now()
    setRun({ state: 'running', done: 0, total: 0 })
    try {
      const mask = scope === 'group' ? await watershedGroupPolygons(item.wsg, controller.signal) : null
      const counts = await tallyFloodplainCog(item.transitionHref, item.epsg, mask, controller.signal, (done, total) =>
        setRun({ state: 'running', done, total }),
      )
      setRun({ state: 'done', scope, counts, seconds: (performance.now() - started) / 1000 })
    } catch (error) {
      if (!controller.signal.aborted)
        setRun({ state: 'error', message: error instanceof Error ? error.message : 'The count failed.' })
    }
  }

  if (!item) return null
  const done = run.state === 'done' ? run : null
  const change = done ? treeChange(done.counts, CELL_M2) : null
  const published = item.published
  const pub =
    done?.scope === 'footprint'
      ? { loss: published.grossLossFootprintHa, gain: published.grossGainFootprintHa, net: published.netFootprintHa }
      : { loss: published.grossLossHa, gain: published.grossGainHa, net: published.netHa }
  const changed = done ? transitionSummary(done.counts, CELL_M2).filter((r) => r.fromClass !== r.toClass) : []
  const balance = done ? classBalance(done.counts, CELL_M2).filter((r) => r.lostHa + r.gainedHa >= 0.05) : []

  return (
    <div className="space-y-3" data-testid="floodplain-change-summary">
      <SegmentedControl<Scope> label="Count over" size="sm" value={scope} options={SCOPES} onChange={setScope} />
      <Button size="sm" onClick={() => void start()} disabled={run.state === 'running'}>
        {run.state === 'running' ? 'Counting…' : 'Count change at 10 m'}
      </Button>
      {run.state === 'running' && (
        <InlineAlert loading>
          {run.total ? `Reading tile ${run.done} of ${run.total} of the transition COG` : 'Reading the group outline'}
        </InlineAlert>
      )}
      {run.state === 'error' && <InlineAlert tone="error">{run.message}</InlineAlert>}
      {done && change && (
        <>
          <TableFrame>
            <EngineeringTable compact rowHeaders aria-label="Tree change, counted and published">
              <thead>
                <tr>
                  <ColumnHeader label="Hectares" />
                  <ColumnHeader label="Counted here" />
                  <ColumnHeader label="Published" />
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row">Tree loss</th>
                  <td data-testid="counted-loss">{ha(change.lossHa)}</td>
                  <td>{ha(pub.loss)}</td>
                </tr>
                <tr>
                  <th scope="row">Tree gain</th>
                  <td data-testid="counted-gain">{ha(change.gainHa)}</td>
                  <td>{ha(pub.gain)}</td>
                </tr>
                <tr>
                  <th scope="row">Net</th>
                  <td>{ha(change.netHa)}</td>
                  <td>{ha(pub.net)}</td>
                </tr>
                <tr>
                  <th scope="row">Mapped</th>
                  <td>{ha(change.totalHa)}</td>
                  <td>—</td>
                </tr>
              </tbody>
            </EngineeringTable>
          </TableFrame>
          <p className="text-xs text-muted-foreground">
            {done.scope === 'group'
              ? `Cells with centres inside the FWA watershed group ${item.wsg}, against the item's in-group figures.`
              : "Every cell of the item's rasters, against its footprint figures."}{' '}
            {done.seconds.toFixed(1)} s. The COG is already sieved to 1 ha patches.
          </p>
          <TableFrame>
            <EngineeringTable compact aria-label="Area by class, 2017 and 2023">
              <thead>
                <tr>
                  <ColumnHeader label="Class" className="text-left" />
                  <ColumnHeader label="2017 ha" />
                  <ColumnHeader label="2023 ha" />
                  <ColumnHeader label="Lost" />
                  <ColumnHeader label="Gained" />
                </tr>
              </thead>
              <tbody>
                {balance.map((row) => (
                  <tr key={row.code}>
                    <td className="text-left">{row.name}</td>
                    <td>{ha(row.fromHa)}</td>
                    <td>{ha(row.toHa)}</td>
                    <td>{ha(row.lostHa)}</td>
                    <td>{ha(row.gainedHa)}</td>
                  </tr>
                ))}
              </tbody>
            </EngineeringTable>
          </TableFrame>
          <TableFrame>
            <EngineeringTable compact aria-label="Largest transitions">
              <thead>
                <tr>
                  <ColumnHeader label="From → to" className="text-left" />
                  <ColumnHeader label="ha" />
                  <ColumnHeader label="% of mapped" />
                </tr>
              </thead>
              <tbody>
                {changed.slice(0, 10).map((row) => (
                  <tr key={row.code}>
                    <td className="text-left">
                      {row.fromClass} → {row.toClass}
                    </td>
                    <td>{ha(row.area)}</td>
                    <td>{row.pct.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </EngineeringTable>
          </TableFrame>
        </>
      )}
    </div>
  )
}
