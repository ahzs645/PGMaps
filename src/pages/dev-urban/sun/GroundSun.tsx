import { useMemo, useState } from 'react'
import { Download } from 'lucide-react'
import { csvRows } from '@pgmaps/geo-toolkit/export'
import type { SolarDay } from '@pgmaps/geo-toolkit/planning'
import { SelectField } from '@/components/ui/form-field'
import { MapCircleLayer } from '@/components/ui/map-layers'
import { InlineAlert, MapSwatch } from '@/components/ui/map-panels'
import { COLOR_SCALES } from '@/components/ui/map-styles'
import { StatGroup } from '@/components/ui/stat-group'
import { TextButton } from '@/components/ui/text-button'
import { downloadText } from '@/lib/download'
import { formatPercent } from '@/lib/format'
import type { Study } from '../types'
import { useStudyWorker } from '../useStudyWorker'
import { GRID_SIZE, STEP_MINUTES, type ExposureInput, type ExposureResult } from './exposure'
import { MIN_ELEVATION } from './shadows'
import { clockTime, duration } from './SunPath'

const createWorker = () => new Worker(new URL('./exposure.worker.ts', import.meta.url), { type: 'module' })
const ABOVE = COLOR_SCALES.amber[3]
const BELOW = COLOR_SCALES.blue[4]

interface Options {
  study: Study
  baseline: boolean
  day: SolarDay | null
  date: string
  zone: string
}

export function useGroundSun({ study, baseline, day, date, zone }: Options) {
  const [request, setRequest] = useState<ExposureInput | null>(null)
  const [hours, setHours] = useState(2)
  const [failed, setFailed] = useState(false)
  const scene = useMemo(() => {
    if (!day) return null
    const buildings = baseline ? study.baseline : study.proposed
    return buildings.length
      ? { site: study.site, buildings, floorHeightM: study.floorHeightM, samples: day.samples }
      : null
  }, [day, study, baseline])
  const input = request === scene ? scene : null
  const reply = useStudyWorker<ExposureInput, ExposureResult>(input, createWorker, 'ground sun')
  const result = reply && 'result' in reply ? reply.result : null
  const points = result?.data.features ?? []
  const count = points.filter((p) => p.properties.sun_minutes >= hours * 60).length
  const minutes = (result?.times.length ?? 0) * STEP_MINUTES
  const scenario = baseline ? 'Baseline' : 'Proposal'

  function save(kind: 'points' | 'times') {
    if (!result) return
    setFailed(false)
    const metadata = {
      date,
      zone,
      scenario,
      method:
        'Open ground grid centres, flat ground and constant building heights. Trees, terrain and off-site footprints omitted.',
      step_minutes: STEP_MINUTES,
      measured_minutes: minutes,
      min_elevation_deg: MIN_ELEVATION,
      floor_height_m: study.floorHeightM,
      heights_supplied: result.supplied,
      heights_estimated: result.estimated,
      heights_unknown: result.missing,
      target_hours: hours,
    }
    try {
      if (kind === 'points') {
        downloadText(JSON.stringify({ ...result.data, metadata }), 'urban-sun-points.geojson', 'application/geo+json')
      } else {
        const csv = csvRows([
          [
            'scenario',
            'local_time',
            'zone',
            'utc_time',
            'step_minutes',
            'azimuth_deg',
            'elevation_deg',
            'ground_points',
            'sunlit_points',
            'shaded_points',
            'heights_supplied',
            'heights_estimated',
            'heights_unknown',
            'floor_height_m',
          ],
          ...result.times.map((t) => [
            scenario,
            `${date}T${clockTime(t.wallMinutes)}`,
            zone,
            new Date(t.utcMs),
            STEP_MINUTES,
            t.azimuth,
            t.altitude,
            points.length,
            t.sunlit,
            points.length - t.sunlit,
            result.supplied,
            result.estimated,
            result.missing,
            study.floorHeightM,
          ]),
        ])
        downloadText(csv, 'urban-sun-times.csv', 'text/csv;charset=utf-8')
      }
    } catch {
      setFailed(true)
    }
  }

  return {
    panel: scene && (
      <div className="space-y-2 border-t border-border pt-2">
        <TextButton
          onClick={() => {
            setRequest(input ? null : scene)
            setFailed(false)
          }}
        >
          {!input ? 'Measure ground sun' : !reply ? 'Cancel ground sun' : 'Hide ground sun'}
        </TextButton>
        <p className="text-muted-foreground">
          Sample direct sun at open centres of a {GRID_SIZE} × {GRID_SIZE} grid every {STEP_MINUTES} minutes. Excludes
          elevations below {MIN_ELEVATION}°.
        </p>
        {input && !reply && <p role="status">Measuring direct sun through the day…</p>}
        {reply && 'error' in reply && <InlineAlert tone="warning">{reply.error}</InlineAlert>}
        {result && (
          <>
            <SelectField label="Sun target (hours)" value={hours} onChange={(e) => setHours(Number(e.target.value))}>
              {[1, 2, 3, 4, 5, 6, 8, 10, 12].map((h) => (
                <option key={h} value={h}>
                  {h} h
                </option>
              ))}
            </SelectField>
            <StatGroup
              variant="tiles"
              size="sm"
              columns={2}
              items={[
                { label: 'Time sampled', value: duration(minutes) },
                { label: 'Meet target', value: formatPercent(count / points.length) },
              ]}
            />
            <div className="flex flex-wrap gap-x-3" aria-live="polite">
              <span className="inline-flex items-center gap-1">
                <MapSwatch color={ABOVE} />
                {count} at least {hours} h
              </span>
              <span className="inline-flex items-center gap-1">
                <MapSwatch color={BELOW} />
                {points.length - count} below {hours} h
              </span>
            </div>
            <p className="text-muted-foreground">
              {scenario} · {result.supplied} supplied heights · {result.estimated} estimated · {result.missing} unknown
              omitted. These are point estimates. Small courtyards may fall between samples.
            </p>
            <div className="flex flex-wrap gap-x-3 gap-y-1">
              <TextButton onClick={() => save('points')}>
                <Download aria-hidden className="size-3.5" /> Export sun points GeoJSON
              </TextButton>
              <TextButton onClick={() => save('times')}>
                <Download aria-hidden className="size-3.5" /> Export sun by time CSV
              </TextButton>
            </div>
            {failed && <InlineAlert tone="error">Could not save the ground sun results.</InlineAlert>}
          </>
        )}
      </div>
    ),
    layers: result && (
      <MapCircleLayer
        sourceKey="urban-ground-sun"
        data={result.data}
        layerOrder={32}
        interactive={false}
        color={['case', ['>=', ['get', 'sun_minutes'], hours * 60], ABOVE, BELOW]}
        radius={3.5}
      />
    ),
  }
}
