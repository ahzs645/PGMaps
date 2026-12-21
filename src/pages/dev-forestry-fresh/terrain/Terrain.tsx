import { liveMarks } from '@/lib/chartMarks'
import { AnalysisFigureButton } from '@/components/AnalysisFigureButton'
import * as plots from '@/lib/plotExport'
import { useState } from 'react'
import { Play } from 'lucide-react'
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Button } from '@/components/ui/button'
import { ChartAxisTitles } from '@/components/ui/chart-axis-titles'
import { SelectField } from '@/components/ui/form-field'
import { InlineAlert } from '@/components/ui/map-panels'
import { StatGroup } from '@/components/ui/stat-group'
import { DataTable } from '@/components/ui/table-frame'
import { ExternalLink, TextButton } from '@/components/ui/text-button'
import { landingNames, type Landing } from '../trees/replay'
import { Surface } from './Surface'
import { elevationProfile, steepestLeg, type Movement, type TerrainData, type TerrainRun } from './profile'

export type { TerrainData } from './profile'

const dem = 'https://nrs.objectstore.gov.bc.ca/gdwuts/093/093b/2024/dem/bc_093b096_xli1m_utm10_20240508_20240509.tif'

function Profile({ leg }: { leg: Movement }) {
  const points = elevationProfile(leg)
  const end = points[points.length - 1]
  return (
    <div className="space-y-3" aria-live="polite">
      <StatGroup
        items={[
          { label: 'Distance', value: end.distance.toFixed(1) + ' m' },
          { label: 'Travel time', value: (leg.end_s - leg.start_s).toFixed(1) + ' s' },
          { label: 'Max grade', value: leg.max_grade_pct.toFixed(1) + '%' },
        ]}
      />
      <ChartAxisTitles y="Ground elevation (m)" x="Distance from start (m)">
        <div className="h-40">
          <ResponsiveContainer width="100%" height="100%" minWidth={0} initialDimension={{ width: 300, height: 160 }}>
            <LineChart data={points} margin={{ left: 0, right: 18, top: 6 }}>
              <CartesianGrid vertical={false} strokeDasharray="3 3" opacity={0.35} />
              <XAxis
                {...liveMarks.axis}
                dataKey="distance"
                type="number"
                stroke="hsl(var(--muted-foreground))"
                domain={[0, 'dataMax']}
                tickFormatter={(v: number) => v.toFixed(1)}
                fontSize={11}
                height={22}
              />
              <YAxis
                {...liveMarks.axis}
                stroke="hsl(var(--muted-foreground))"
                domain={['dataMin - 0.2', 'dataMax + 0.2']}
                tickFormatter={(v: number) => v.toFixed(1)}
                width={46}
                fontSize={11}
              />
              <Tooltip
                labelFormatter={(v) => Number(v).toFixed(1) + ' m from start'}
                formatter={(v) => Number(v).toFixed(2) + ' m'}
                contentStyle={{ background: 'hsl(var(--popover))', borderColor: 'hsl(var(--border))', fontSize: 12 }}
                itemStyle={{ color: 'hsl(var(--popover-foreground))' }}
              />
              <Line
                shape={liveMarks.line}
                dataKey="elevation"
                name="Elevation"
                type="linear"
                isAnimationActive={false}
                stroke="hsl(var(--primary))"
                strokeWidth={2}
                dot={{ r: 3 }}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </ChartAxisTitles>
      <AnalysisFigureButton
        build={() =>
          plots.lines('Terrain profile', 'Distance (m)', 'Elevation (m)', [
            { name: 'Elevation', points: points.map((p) => [p.distance, p.elevation]) },
          ])
        }
      />

      <p className="text-xs text-muted-foreground">
        {leg.type === 'travel_loaded' ? 'Loaded return to the landing' : 'Empty trip from the landing'} ·{' '}
        {points[0].elevation.toFixed(2)} m to {end.elevation.toFixed(2)} m across {points.length} samples.
      </p>
    </div>
  )
}

type TerrainProps = {
  data: TerrainData
  landing: Landing
  onLanding: (site: Landing) => void
  onReplay: () => void
}

export function Terrain(props: TerrainProps) {
  const run = props.data.runs.find((r) => r.site === props.landing)
  if (!run?.traces.length) return <InlineAlert tone="error">No skidder movements for this landing.</InlineAlert>
  return <LandingStudy key={run.site} run={run} {...props} />
}

function LandingStudy({ run, data, landing, onLanding, onReplay }: TerrainProps & { run: TerrainRun }) {
  const [index, setIndex] = useState(() => steepestLeg(run.traces))
  const leg = run.traces[index]
  const delay = run.dem_travel_s - run.flat_travel_s
  return (
    <div className="grid min-w-0 items-start gap-4 lg:grid-cols-2">
      <section className="min-w-0 space-y-3 rounded-lg border bg-card p-4 text-card-foreground">
        <h2 className="font-semibold tracking-tight">Quesnel ground surface</h2>
        <p className="text-sm text-muted-foreground">
          The middle landing has the shortest travel distance and the steepest sampled grade. Choose a landing to
          inspect its steepest leg first.
        </p>
        <div className="grid gap-3 sm:grid-cols-[1fr_1.4fr]">
          <SelectField label="Landing" value={landing} onValueChange={(v) => onLanding(v as Landing)}>
            {data.runs.map((r) => (
              <option key={r.site} value={r.site}>
                {landingNames[r.site]}
              </option>
            ))}
          </SelectField>
          <SelectField
            label="Skidder movement"
            value={String(index)}
            onValueChange={(v) => setIndex(Number(v))}
            searchable={false}
          >
            {run.traces.map((t, i) => (
              <option key={t.start_s} value={String(i)}>
                {i + 1} · {t.type === 'travel_loaded' ? 'Loaded' : 'Empty'} · {(t.end_s - t.start_s).toFixed(1)} s
              </option>
            ))}
          </SelectField>
        </div>
        <Surface data={data} run={run} leg={leg} />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <ExternalLink href={dem}>2024 LidarBC · 1 m DEM</ExternalLink>
          <Button size="sm" variant="outline" onClick={onReplay}>
            <Play aria-hidden="true" />
            Replay all stems on flat ground
          </Button>
        </div>
      </section>
      <div className="grid min-w-0 gap-4">
        <section className="min-w-0 space-y-3 rounded-lg border bg-card p-4 text-card-foreground">
          <h2 className="font-semibold tracking-tight">
            Leg {index + 1} of {run.traces.length} · {landingNames[landing]} landing
          </h2>
          <Profile leg={leg} />
        </section>
        <section className="min-w-0 space-y-3 rounded-lg border bg-card p-4 text-card-foreground">
          <h2 className="font-semibold tracking-tight">All skidder movements</h2>
          <DataTable
            label="Skidder travel by landing"
            rows={data.runs}
            rowKey={(row) => row.site}
            isSelected={(row) => row.site === landing}
            rowHeaders
            compact
            noun={['landing', 'landings']}
            csvFileName="Quesnel-skidder-travel.csv"
            columns={[
              {
                key: 'site',
                label: 'Landing',
                value: (r) => landingNames[r.site],
                render: (r) => <TextButton onClick={() => onLanding(r.site)}>{landingNames[r.site]}</TextButton>,
              },
              {
                key: 'distance',
                label: 'Travel',
                unit: 'm',
                value: (r) => r.dem_distance_m,
                render: (r) => r.dem_distance_m.toFixed(1),
              },
              {
                key: 'flat',
                label: 'Flat',
                unit: 's',
                value: (r) => r.flat_travel_s,
                render: (r) => r.flat_travel_s.toFixed(1),
              },
              {
                key: 'terrain',
                label: 'Terrain',
                unit: 's',
                value: (r) => r.dem_travel_s,
                render: (r) => r.dem_travel_s.toFixed(1),
              },
              {
                key: 'grade',
                label: 'Max grade',
                unit: '%',
                value: (r) => r.max_grade_pct,
                render: (r) => r.max_grade_pct.toFixed(2),
              },
            ]}
          />
          <p className="text-sm">
            Terrain adds {delay.toFixed(1)} s of travel at the {landingNames[landing].toLowerCase()} landing, excluding
            loading and unloading. All three simulations kept the same straight routes.
          </p>
          <InlineAlert>
            FHOPS adjusts handling time to fit a calibrated cycle. Longer travel can slightly shorten the simulated
            total. These routes assume direct access and have no checks for soil or equipment limits.
          </InlineAlert>
        </section>
      </div>
    </div>
  )
}
