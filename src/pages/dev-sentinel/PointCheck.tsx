import { useEffect, useRef, useState } from 'react'
import { LocateFixed, Satellite } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FORM_INPUT_CLASS, FormField, SelectField } from '@/components/ui/form-field'
import { InlineAlert, SidebarSection } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Calendar, Records, SoilSummary, ForestSummary } from './Evidence'
import { lookupHistory, type History } from './bcHistory'
import { loadYear } from './live'
import type { Point } from './examples'

type Result = Awaited<ReturnType<typeof loadYear>>
// Keep successful responses within this visit only. No background prefetch on pan.
export function PointCheck({
  point,
  locate,
  initialView,
}: {
  point: Point
  locate: (p: Point) => void
  initialView: 'field' | 'forest'
}) {
  const [cache] = useState(() => new Map<string, Result>())
  const [records] = useState(() => new Map<string, History>())
  const [year, setYear] = useState(2025)
  const [view, setView] = useState(initialView)
  const key = point.join(',')
  return (
    <>
      <SidebarSection
        title="Choose a point"
        subtitle="Click the map or enter decimal degrees and press Go to move the pin."
      >
        <form
          key={key}
          className="flex items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            const values = new FormData(event.currentTarget)
            locate([Number(values.get('lng')), Number(values.get('lat'))])
          }}
        >
          <FormField label="Latitude">
            <input
              className={FORM_INPUT_CLASS}
              name="lat"
              type="number"
              step="any"
              min={-85}
              max={85}
              required
              defaultValue={point[1]}
            />
          </FormField>
          <FormField label="Longitude">
            <input
              className={FORM_INPUT_CLASS}
              name="lng"
              type="number"
              step="any"
              min={-180}
              max={180}
              required
              defaultValue={point[0]}
            />
          </FormField>
          <Button size="sm" variant="outline" type="submit">
            <LocateFixed />
            Go
          </Button>
        </form>
        <p className="mt-2 text-xs text-muted-foreground">
          Lookups send the pin at {point[1].toFixed(5)}, {point[0].toFixed(5)} to the selected provider.
        </p>
      </SidebarSection>
      <HistoryCheck key={key} point={point} cache={records} />
      <SidebarSection title="Sentinel-2 point sample" subtitle="Planetary Computer · Up to 13 requests per year">
        <div className="flex items-end gap-2">
          <SelectField label="Year" value={year} onChange={(e) => setYear(Number(e.target.value))}>
            {Array.from({ length: 8 }, (_, i) => (
              <option key={i}>{2025 - i}</option>
            ))}
          </SelectField>
          <SegmentedControl<'field' | 'forest'>
            label="Point interpretation"
            value={view}
            options={[
              { value: 'forest', label: 'Forest' },
              { value: 'field', label: 'Cropland' },
            ]}
            onChange={setView}
          />
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          One pixel per band, 10–20 m. Use cropland only inside a known field.
        </p>
      </SidebarSection>
      <SampleCheck key={key + ':' + year} point={point} year={year} forest={view === 'forest'} cache={cache} />
    </>
  )
}

function useRequest() {
  const controller = useRef<AbortController | null>(null)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  useEffect(() => () => controller.current?.abort(), [])
  function cancel() {
    controller.current?.abort()
    setStatus('')
  }
  async function run(action: (signal: AbortSignal, progress: (message: string) => void) => Promise<void>) {
    cancel()
    const task = new AbortController()
    controller.current = task
    setError('')
    setStatus('Connecting…')
    try {
      await action(task.signal, (message) => {
        if (!task.signal.aborted) setStatus(message)
      })
    } catch (err) {
      if (!task.signal.aborted)
        setError(
          err instanceof TypeError
            ? 'Could not reach the service. Check your connection or try again later.'
            : err instanceof Error
              ? err.message
              : 'Could not load the data.',
        )
    } finally {
      if (!task.signal.aborted) setStatus('')
    }
  }
  const feedback = status ? (
    <div className="flex items-center justify-between gap-1">
      <InlineAlert loading>{status}</InlineAlert>
      <Button size="sm" variant="outline" onClick={cancel}>
        Cancel
      </Button>
    </div>
  ) : error ? (
    <InlineAlert tone="error">{error}</InlineAlert>
  ) : null
  return { run, feedback, busy: !!status }
}

function HistoryCheck({ point, cache }: { point: Point; cache: Map<string, History> }) {
  const key = point.join(',')
  const [result, setResult] = useState(() => cache.get(key))
  const { run, busy, feedback } = useRequest()
  const retry = !result || result.fire.error || result.harvest.error
  return (
    <SidebarSection
      title="B.C. records"
      subtitle="DataBC · Historical fires and consolidated cutblocks"
      className="space-y-2"
    >
      {result && <Records history={result} />}
      {feedback}
      {retry && !busy && (
        <Button
          className="w-full"
          variant="outline"
          onClick={() =>
            run(async (signal) => {
              const history = await lookupHistory(...point, signal)
              if (signal.aborted) return
              if (!history.fire.error && !history.harvest.error) cache.set(key, history)
              setResult(history)
            })
          }
        >
          Check B.C. records
        </Button>
      )}
    </SidebarSection>
  )
}

function SampleCheck({
  point,
  year,
  forest,
  cache,
}: {
  point: Point
  year: number
  forest: boolean
  cache: Map<string, Result>
}) {
  const key = point.join(',') + ':' + year
  const [result, setResult] = useState(() => cache.get(key))
  const { run, busy, feedback } = useRequest()
  const previous = [...cache.entries()].filter(([id]) => id.startsWith(point.join(',') + ':')).sort()
  return (
    <>
      <SidebarSection className="space-y-3">
        {feedback}
        {!busy && (!result || !!result.failed) && (
          <Button
            className="w-full"
            onClick={() =>
              run(async (signal, progress) => {
                const next = await loadYear(...point, year, signal, (i, n) =>
                  progress('Reading scenes · ' + i + ' / ' + n),
                )
                if (signal.aborted) return
                if (!next.failed) cache.set(key, next)
                setResult(next)
              })
            }
          >
            <Satellite />
            Sample {year}
          </Button>
        )}
        {result && (
          <>
            {!!result.failed && (
              <InlineAlert tone="warning">
                {result.failed} scene requests failed. Missing values stay unknown.
              </InlineAlert>
            )}
            {result.samples.length === 0 ? (
              <InlineAlert>No samples returned.</InlineAlert>
            ) : forest ? (
              <p className="text-xs">
                {result.samples.filter((s) => s.nbr !== null).length} of 12 months usable. Low NBR can reflect dryness
                or canopy loss. Check local records for the cause.
              </p>
            ) : (
              <SoilSummary samples={result.samples} period={[year]} />
            )}
          </>
        )}
      </SidebarSection>
      {forest && previous.length > 1 && (
        <SidebarSection>
          <ForestSummary
            samples={previous.flatMap(([, v]) => v.samples)}
            period={previous.map(([id]) => Number(id.split(':')[1]))}
          />
        </SidebarSection>
      )}
      {result && result.samples.length > 0 && (
        <Calendar
          key={String(forest)}
          samples={result.samples}
          period={[year]}
          point={point}
          site="point"
          forest={forest}
        />
      )}
    </>
  )
}
