import { useCallback, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Download } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DisclosureCard } from '@/components/ui/disclosure'
import { SelectField } from '@/components/ui/form-field'
import { InsetBox } from '@/components/ui/inset-box'
import { InlineAlert } from '@/components/ui/map-panels'
import { SaveAsButton } from '@/components/ui/save-as-button'
import { StatGroup } from '@/components/ui/stat-group'
import { DataTable, type DataTableColumn } from '@/components/ui/table-frame'
import { TextButton } from '@/components/ui/text-button'
import { downloadText } from '@/lib/download'
import {
  decimal,
  landingNames,
  markingRules,
  type Landing,
  type Routes,
  type TreeCase,
  type TreeRule,
  type TreeRun,
  type View,
} from './replay'
import { TreePlayer } from './TreePlayer'

export type { TreeCase, TreeRule, Landing } from './replay'

interface TreeReplayProps {
  data: TreeCase
  site: 'pg' | 'q'
  rule: TreeRule
  landing: Landing
  onRule: (rule: TreeRule) => void
  onLanding: (landing: Landing) => void
  onTerrain: () => void
}

const operatingColumns: DataTableColumn<TreeRun>[] = [
  {
    key: 'skid',
    label: 'Skidder',
    unit: 'm',
    value: (r) => r.skidder_distance_m,
    render: (r) => decimal(r.skidder_distance_m, 0),
  },
  {
    key: 'duration',
    label: 'Total time',
    unit: 'min',
    value: (r) => r.makespan_s / 60,
    render: (r) => decimal(r.makespan_s / 60, 2),
  },
]

function RunSummary({ data, run }: { data: TreeCase; run: TreeRun }) {
  const filename = `fhops-${data.cells ? 'quesnel' : 'w1548'}-${run.key}-${run.site}.json`
  const content = () =>
    JSON.stringify({ source: data.source, crs: data.crs, seed: data.seed, trees: data.trees, run }, null, 2)
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-semibold">Run totals</h3>
      <StatGroup
        variant="tiles"
        columns={2}
        items={[
          {
            label: 'Marked for cut',
            value: `${run.cut} / ${data.trees.length}`,
            note: `${run.retained} retained · ${decimal(run.ba_removed_pct)}% of basal area cut`,
          },
          { label: 'Modelled cut volume', value: `${decimal(run.volume_m3, 2)} m³`, note: 'Simplified stem model' },
          {
            label: 'Skidder travel',
            value: `${decimal(run.skidder_distance_m, 0)} m`,
            note: 'Empty and loaded travel',
          },
          {
            label: 'Total time',
            value: `${decimal(run.makespan_s / 60)} min`,
            note: 'Through the last machine or truck event',
          },
        ]}
      />
      <p className="text-xs">
        <strong>
          {run.loads} full {run.loads === 1 ? 'load' : 'loads'}
        </strong>{' '}
        · {decimal(run.dispatched_m3, 2)} m³ dispatched · {decimal(run.residual_m3, 2)} m³ left at the landing
      </p>
      <div className="flex flex-wrap gap-2">
        <Button size="xs" variant="outline" onClick={() => downloadText(content(), filename, 'application/json')}>
          <Download />
          Download run JSON
        </Button>
        <SaveAsButton
          size="xs"
          variant="outline"
          suggestedName={filename}
          content={content}
          fileType={{ mime: 'application/json', extension: 'json', description: 'Harvest replay' }}
        />
      </div>
    </div>
  )
}

function CompareLandings({ data, rule, onLanding, landing }: TreeReplayProps) {
  const rows = data.runs.filter((r) => r.key === rule).sort((a, b) => a.skidder_distance_m - b.skidder_distance_m)
  const best = rows[0],
    worst = rows[rows.length - 1]
  const change = (best.makespan_s - worst.makespan_s) / 60
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-semibold">Compare landings</h3>
      <DataTable
        rows={rows}
        label="Landing alternatives"
        rowKey={(r) => r.site}
        isSelected={(r) => r.site === landing}
        rowHeaders
        compact
        noun={['landing', 'landings']}
        columns={[
          {
            key: 'site',
            label: 'Landing',
            value: (r) => landingNames[r.site],
            render: (r) => <TextButton onClick={() => onLanding(r.site)}>{landingNames[r.site]}</TextButton>,
          },
          ...operatingColumns,
          { key: 'loads', label: 'Loads', value: (r) => r.loads },
        ]}
      />
      <p className="text-xs leading-relaxed text-muted-foreground">
        Moving the landing from {landingNames[worst.site].toLowerCase()} to {landingNames[best.site].toLowerCase()}{' '}
        reduces skidder travel by {decimal((1 - best.skidder_distance_m / worst.skidder_distance_m) * 100)}%. Total time{' '}
        {change > 0 ? 'rises' : 'falls'} by {decimal(Math.abs(change), 2)} minutes.
      </p>
    </div>
  )
}

export function TreeReplay(props: TreeReplayProps) {
  const { data, site, rule, landing, onRule, onLanding, onTerrain } = props
  const [view, setView] = useState<View>(site === 'pg' ? 'east' : 'west')
  const [routes, setRoutes] = useState<Routes>('skidder')
  const [speed, setSpeed] = useState(120)
  const [params, setParams] = useSearchParams()
  const [synthetic, setSynthetic] = useState('')
  const centre = params.get('crown')
  const selected = site === 'pg' ? synthetic : (data.trees.find((t) => [t.x, t.y].join(',') === centre)?.tree_id ?? '')
  const setSelected = useCallback(
    (id: string) => {
      if (site === 'pg') return setSynthetic(id)
      const tree = data.trees.find((t) => t.tree_id === id)
      if (tree) {
        const next = new URLSearchParams(params)
        next.set('crown', [tree.x, tree.y].join(','))
        setParams(next, { replace: true, preventScrollReset: true })
      }
    },
    [data, params, site, setParams],
  )
  const run = data.runs.find((r) => r.key === rule && r.site === landing)
  if (!run) return <InlineAlert tone="warning">No recorded run matches the current selection.</InlineAlert>
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-[2fr_1fr_1.25fr_1.25fr_1fr]">
        <SelectField
          label="Marking rule"
          value={rule}
          fieldClassName="col-span-2 lg:col-span-1"
          onValueChange={(v) => onRule(v as TreeRule)}
        >
          {Object.entries(markingRules).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
        <SelectField label="Landing" value={landing} onValueChange={(v) => onLanding(v as Landing)}>
          {Object.entries(landingNames).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
        <SelectField label="Stand view" value={view} onValueChange={(v) => setView(v as View)}>
          <option value="overhead">Overhead</option>
          <option value="west">Oblique · west</option>
          <option value="east">Oblique · east</option>
        </SelectField>
        <SelectField label="Travel paths" value={routes} onValueChange={(v) => setRoutes(v as Routes)}>
          <option value="skidder">Skidder</option>
          <option value="both">Both machines</option>
          <option value="none">Hidden</option>
        </SelectField>
        <SelectField label="Playback speed" value={speed} onValueChange={(v) => setSpeed(Number(v))}>
          {[12, 30, 60, 120, 240].map((rate) => (
            <option key={rate} value={rate}>
              {rate}×
            </option>
          ))}
        </SelectField>
      </div>
      <div className="grid gap-4 lg:grid-cols-[1.3fr_1fr]">
        <TreePlayer
          key={site + rule + landing}
          data={data}
          run={run}
          quesnel={site === 'q'}
          selected={selected}
          onSelect={setSelected}
          view={view}
          speed={speed}
          routes={routes}
        />
        <div className="min-w-0 space-y-3">
          <RunSummary data={data} run={run} />
          <InsetBox padding="lg">
            <CompareLandings {...props} />
            {site === 'q' && (
              <Button className="mt-2" variant="outline" size="sm" onClick={onTerrain}>
                Check terrain with all 103 peaks
              </Button>
            )}
          </InsetBox>
          <InlineAlert>{data.source} Retained stems do not block machine movement in these runs.</InlineAlert>
          <DisclosureCard title="Simulation assumptions">
            <p>
              Each replay follows one feller-buncher, grapple skidder, processor and loader. Only full 30 m³ trucks
              leave. The landing positions and direct travel over flat ground are hypothetical.
            </p>
            {site === 'q' ? (
              <p>
                Seven 0.04 ha Quesnel cells include H024, outlined in the stand. The simulation uses only the original
                103 detections. The 57 candidate peaks and the estimate of 169.48 stems are separate. FHOPS uses peak
                height less a 0.3 m stump.
              </p>
            ) : (
              <p>
                W1548-24 uses 120 synthetic stems with merchantable heights. The scenario tables were reconstructed from
                the FHOPS control. These trees represent only a sample of the woodlot.
              </p>
            )}
            <p>
              Both examples use a 0.45 form factor. Compare alternatives within a stand because the two sites use
              different height inputs. Field review is required for operational planning.
            </p>
          </DisclosureCard>
        </div>
      </div>
      <div className="space-y-2">
        <h3 className="text-sm font-semibold">Marking alternatives · {landingNames[landing]} landing</h3>
        <DataTable
          rows={data.runs.filter((r) => r.site === landing)}
          label="Marking alternatives"
          rowKey={(r) => r.key}
          rowHeaders
          isSelected={(r) => r.key === rule}
          csvFileName={`fhops-${site}-${landing}-marking.csv`}
          columns={[
            {
              key: 'rule',
              label: 'Selection',
              value: (r) => markingRules[r.key],
              render: (r) => <TextButton onClick={() => onRule(r.key)}>{markingRules[r.key]}</TextButton>,
            },
            { key: 'cut', label: 'Cut', value: (r) => r.cut },
            { key: 'retain', label: 'Retained', value: (r) => r.retained },
            {
              key: 'ba',
              label: 'Basal area cut',
              unit: '%',
              value: (r) => r.ba_removed_pct,
              render: (r) => decimal(r.ba_removed_pct, 2),
            },
            {
              key: 'left',
              label: 'Basal area left',
              unit: 'm²',
              value: (r) => r.retained_ba_m2,
              render: (r) => decimal(r.retained_ba_m2, 2),
            },
            {
              key: 'volume',
              label: 'Cut volume',
              unit: 'm³',
              value: (r) => r.volume_m3,
              render: (r) => decimal(r.volume_m3, 2),
            },
            ...operatingColumns,
          ]}
        />
        <p className="text-xs text-muted-foreground">
          DBH means diameter at breast height. Basal area sums the stem cross sections at that height. Each 30%
          selection stops at the first whole stem that reaches the target. The random order uses seed {data.seed}.
        </p>
      </div>
    </div>
  )
}
