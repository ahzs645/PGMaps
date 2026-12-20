import { useEffect, useRef, useState, useMemo } from 'react'
import { Button } from '@/components/ui/button'
import { FormField, FORM_INPUT_CLASS, NumberField, SelectField } from '@/components/ui/form-field'
import { InlineAlert } from '@/components/ui/map-panels'
import { ToolSection } from '@/components/ui/tool-section'
import { setCanopyNote } from '../edits'
import type { StepProps } from '../steps/types'
import type { PatchMethods } from './usePatchMethods'
import type { CanopyResult } from './canopy'
import type { CanopyJob } from './canopy.worker'

export function CanopyReview({ methods: m, edit, plan }: Pick<StepProps, 'edit' | 'plan'> & { methods: PatchMethods }) {
  const { block, shape, entry, shown, setCanopy, link } = m
  const [file, setFile] = useState<File>()
  const [flight, setFlight] = useState('')
  const [threshold, setThreshold] = useState(10)
  const [inset, setInset] = useState(20)
  const [aggregation, setAggregation] = useState<'max' | 'mean'>('max')
  const [target, setTarget] = useState(-1)
  const [note, setNote] = useState('')
  const worker = useRef<Worker | null>(null)
  const gap = link?.edges[target]?.line
  const geometry = shape?.geometry
  const job = useMemo<CanopyJob | undefined>(
    () => (geometry ? { geometry, gap, file, flight, threshold, inset, aggregation } : undefined),
    [geometry, gap, file, flight, threshold, inset, aggregation],
  )
  const [run, setRun] = useState<{
    input: CanopyJob
    running?: boolean
    error?: string
    screen?: { result: CanopyResult; source: string }
  }>()
  const { screen, error, running } = run?.input === job && run ? run : {}
  useEffect(() => {
    return () => {
      worker.current?.terminate()
      worker.current = null
      setCanopy(undefined)
    }
  }, [job, setCanopy])
  if (!shape || !block || !entry) return null
  const stored = plan.blocks.find((b) => b.id === block.id)?.shapes.find((s) => s.id === shape.id)?.canopyNote
  const summary = screen
    ? `${screen.source} · ${plan.schedules.find((s) => s.id === shown.schedule)?.name} · ${entry.year === null ? 'uncut' : 'harvest ' + entry.year} · ${gap ? 'gap ' + (target + 1) + ' of pass ' + link?.stage : 'block'} · ${aggregation} ≥ ${threshold} m · inset ${inset} m · ${screen.result.selected}/${screen.result.valid} cells · ${screen.result.sizes.length} ${screen.result.sizes.length === 1 ? 'group' : 'groups'}`
    : ''
  function start() {
    if (!job) return
    if (running) {
      worker.current?.terminate()
      worker.current = null
      setRun(undefined)
      return
    }
    const w = new Worker(new URL('./canopy.worker.ts', import.meta.url), { type: 'module' })
    worker.current = w
    setCanopy(undefined)
    setRun({ input: job, running: true })
    function stop() {
      w.terminate()
      worker.current = null
    }
    w.onerror = () => {
      stop()
      setRun({ input: job, error: 'Could not read the canopy window.' })
    }
    w.onmessage = ({ data }) => {
      stop()
      if (data.error) {
        setRun({ input: job, error: data.error })
        return
      }
      setRun({ input: job, screen: data })
      setCanopy(data.result)
      m.setIllustration('final')
      m.setSwipe(false)
      m.setView('trial')
      m.focusBlock()
    }
    w.postMessage(job)
  }
  const r = screen?.result
  return (
    <ToolSection
      title="Canopy evidence"
      summary={stored ? 'Note saved' : 'Optional'}
      help="Inspect measured height separately from patch calculations. Before harvest, tall cells are potential retention. Later flights can include regrowth."
    >
      <p>
        Use the overlapping Quesnel, Omineca or Thompson inventory tile, or load a canopy-height GeoTIFF in metres (1 m
        or finer).
      </p>
      <FormField label="Local canopy GeoTIFF">
        <input
          type="file"
          accept=".tif,.tiff"
          className={FORM_INPUT_CLASS}
          onChange={(e) => {
            setFile(e.target.files?.[0])
            setFlight('')
          }}
        />
      </FormField>
      {file && (
        <FormField label="Flight date">
          <input className={FORM_INPUT_CLASS} type="date" value={flight} onChange={(e) => setFlight(e.target.value)} />
        </FormField>
      )}
      {link && (
        <SelectField
          label="Inspect canopy over"
          value={String(gap ? target : -1)}
          onValueChange={(v) => setTarget(Number(v))}
        >
          <option value="-1">Selected block</option>
          {link.edges.map((e, i) => (
            <option key={i} value={String(i)}>
              Gap {i + 1} · {e.gap.toFixed(1)} m ± 30 m
            </option>
          ))}
        </SelectField>
      )}
      <div className="grid grid-cols-2 gap-2">
        <NumberField
          label="Minimum height (m)"
          value={threshold}
          min={0}
          max={100}
          onValueChange={(v) => setThreshold(Math.max(0, Math.min(100, v)))}
          updateOn="commit"
        />
        <NumberField
          label="Inset (m)"
          value={inset}
          min={0}
          max={250}
          onValueChange={(v) => setInset(Math.max(0, Math.min(250, v)))}
          updateOn="commit"
        />
      </div>
      <SelectField
        label="Height per 4 m cell"
        value={aggregation}
        onValueChange={(v) => setAggregation(v === 'max' ? 'max' : 'mean')}
      >
        <option value="max">Maximum</option>
        <option value="mean">Mean</option>
      </SelectField>
      <Button size="sm" variant="outline" onClick={start}>
        {running ? 'Cancel screen' : 'Screen canopy'}
      </Button>
      {error && <InlineAlert tone="warning">{error}</InlineAlert>}
      {r && (
        <div data-testid="canopy-results" className="space-y-1 rounded-md bg-muted/50 p-2">
          <p className="break-words">{summary}</p>
          <p>
            {r.rawHa.toFixed(4)} ha of tall pixels ·{' '}
            {r.bufferedHa === undefined
              ? 'Buffered area withheld for missing or dense grids'
              : r.bufferedHa.toFixed(4) + ' ha in clipped 6 m buffers'}
          </p>
          <p>
            Tile covers {r.observedHa.toFixed(3)} of {r.coreHa.toFixed(3)} interior ha · {r.missing} incomplete cells
            excluded. Dots mark possible retained trees. Verify them in the field.
          </p>
          <Button
            size="xs"
            variant="outline"
            onClick={() => {
              if (!m.canopy) {
                m.setIllustration('final')
                m.setSwipe(false)
                m.setView('trial')
              }
              setCanopy(m.canopy ? undefined : r)
            }}
          >
            {m.canopy ? 'Hide canopy layer' : 'Show canopy layer'}
          </Button>
        </div>
      )}
      {stored && <p className="max-h-36 overflow-auto whitespace-pre-wrap break-words">{stored}</p>}
      <FormField label="Review note for this shape">
        <textarea
          className={FORM_INPUT_CLASS}
          value={note}
          maxLength={2000}
          onChange={(e) => setNote(e.target.value)}
        />
      </FormField>
      <Button
        size="xs"
        disabled={!note.trim()}
        onClick={() => {
          const text = [summary, note.trim()].filter(Boolean).join('\n')
          edit((p) => setCanopyNote(p, block.id, shape.id, text))
          setNote('')
        }}
      >
        {stored ? 'Replace review note' : 'Save review note'}
      </Button>
    </ToolSection>
  )
}
