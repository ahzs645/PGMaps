import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import { Check, Download, Minus, Pencil, Plus, Trash2, Undo2, Upload } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { StyledSelect, NumberField } from '@/components/ui/form-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { downloadText } from '@/lib/download'
import type { Cloud } from '../cloud'
import { ACTION, Section, SELECT } from '../DisplayControls'
import { num } from '../viewState'
import { BoundaryPlot } from './BoundaryPlot'
import { boundaryGeoJSON, MAX_BYTES, readBoundaryGeoJSON } from './geojson'
import {
  boundaryFrame,
  evaluateBoundaries,
  inset,
  MAX_VERTICES,
  millimetres,
  outline,
  plotSquare,
  type Operation,
  type Outline,
  type XY,
} from './geometry'

interface Props {
  cloud: Cloud
  mask?: Uint8Array | null
  onApply: (mask: Uint8Array | null) => void
}

// The controller owns the mask across view changes. Releasing it also releases the private edit history.
const edits = new WeakMap<
  Uint8Array,
  {
    ids: Uint32Array
    outlines: Outline[]
    history: Outline[][]
    count: number
    area: number
  }
>()

export function BoundaryView(props: Props) {
  const frame = useMemo(() => boundaryFrame(props.cloud), [props.cloud])
  return <BoundaryEditor key={frame.id + frame.source} {...props} cloud={frame} />
}

function BoundaryEditor({ cloud, mask: external, onApply }: Props) {
  const [local, setLocal] = useState<Uint8Array | null>(null)
  const mask = external === undefined ? local : external
  const saved = mask && edits.get(mask)
  const audit = saved?.ids === cloud.ids ? saved : null
  const outlines = audit?.outlines ?? []
  const [cleared, setCleared] = useState<Outline[][]>([])
  const undoStack = audit?.history ?? cleared
  const [operation, setOperation] = useState<Operation>('include')
  const [draft, setDraft] = useState<XY[]>([])
  const [editing, setEditing] = useState<number | null>(null)
  const [vertex, setVertex] = useState(0)
  const [distance, setDistance] = useState(1)
  const [error, setError] = useState('')
  const file = useRef<HTMLInputElement>(null)
  const request = useRef(0)
  useEffect(
    () => () => {
      request.current++
    },
    [],
  )
  const active = draft.length > 0 || editing !== null
  const current = Math.min(vertex, draft.length - 1)
  const last = outlines.reduce((n, s, i) => (s.operation === 'include' ? i : n), -1)
  const count = audit?.count ?? cloud.ids.length
  const area = audit?.area ?? cloud.size ** 2
  const report = (e: unknown) => setError(e instanceof Error ? e.message : 'Unable to update this boundary.')

  function cancel() {
    request.current++
    setDraft([])
    setEditing(null)
    setError('')
  }

  function commit(next: Outline[], history = [...undoStack, outlines].slice(-32)) {
    try {
      let value: Uint8Array | null = null
      if (next.length) {
        const result = evaluateBoundaries(cloud, next)
        value = result.mask
        edits.set(value, { ids: cloud.ids, outlines: next, history, count: result.count, area: result.area })
      }
      cancel()
      setCleared(value ? [] : history)
      if (external === undefined) setLocal(value)
      onApply(value)
    } catch (e) {
      report(e)
    }
  }

  function add(p: XY) {
    request.current++
    if (draft.length >= MAX_VERTICES) return setError('Use up to 512 vertices.')
    if (draft.some((v) => v[0] === p[0] && v[1] === p[1])) return setError('This corner already exists.')
    setError('')
    setDraft([...draft, p])
    setVertex(draft.length)
  }

  function finish() {
    try {
      const shape = outline(operation, draft, cloud.size)
      commit(editing === null ? [...outlines, shape] : outlines.map((s, i) => (i === editing ? shape : s)))
    } catch (e) {
      report(e)
    }
  }

  function undo() {
    setError('')
    if (draft.length) setDraft(draft.slice(0, -1))
    else if (editing !== null) cancel()
    else if (undoStack.length) commit(undoStack[undoStack.length - 1], undoStack.slice(0, -1))
  }

  function shrink() {
    try {
      const shape = inset(outlines[last]?.vertices ?? plotSquare(cloud.size), distance, cloud.size)
      commit(last < 0 ? [...outlines, shape] : outlines.map((s, i) => (i === last ? shape : s)))
    } catch (e) {
      report(e)
    }
  }

  async function open(event: ChangeEvent<HTMLInputElement>) {
    const selected = event.target.files?.[0]
    event.target.value = ''
    if (!selected) return
    const version = ++request.current
    try {
      if (selected.size > MAX_BYTES) throw Error('Choose a GeoJSON file under 512 KB.')
      const text = await selected.text()
      if (version === request.current) commit(readBoundaryGeoJSON(cloud, text))
    } catch (e) {
      if (version === request.current) report(e)
    }
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col [container-type:inline-size]">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto [@container(min-width:620px)]:flex-row">
        <BoundaryPlot {...{ cloud, mask, outlines, editing, operation, draft, current, add, finish, undo, cancel }} />
        <aside
          aria-label="Boundary controls"
          className="shrink-0 bg-background [@container(min-width:620px)]:order-first [@container(min-width:620px)]:w-[308px] [@container(min-width:620px)]:overflow-y-auto [@container(min-width:620px)]:border-r"
        >
          <Section title="Boundary audit" action={<span className="text-muted-foreground">{num(area, 2)} m²</span>}>
            <div role="status" className="flex items-baseline justify-between gap-2 tabular-nums">
              <span>
                <strong className="text-lg font-semibold tracking-tight">{num(count)}</strong> of{' '}
                {num(cloud.ids.length)} returns
              </span>
              <span className="font-semibold text-teal-700 dark:text-teal-300">
                {num((count / Math.max(1, cloud.ids.length)) * 100, 1)}% kept
              </span>
            </div>
            <SegmentedControl<Operation>
              label="Boundary operation"
              value={operation}
              onChange={setOperation}
              options={[
                {
                  value: 'include',
                  label: 'Include',
                  icon: Plus,
                  activeClassName: 'bg-teal-700 text-white dark:bg-teal-700',
                },
                {
                  value: 'exclude',
                  label: 'Exclude',
                  icon: Minus,
                  activeClassName: 'bg-rose-700 text-white dark:bg-rose-700',
                },
              ]}
            />
            <p className="leading-relaxed text-muted-foreground">
              {active
                ? `${editing === null ? 'New outline' : 'Editing #' + (editing + 1)} · ${draft.length} corners. ${draft.length < 3 ? 'Add at least three corners.' : 'Finish or tap the first corner.'}`
                : 'Tap the plot to draw. Finish an outline to filter the 3D views.'}
            </p>
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                size="field"
                touchSize="default"
                className={ACTION + ' bg-teal-700 text-white hover:bg-teal-800'}
                disabled={draft.length < 3}
                onClick={finish}
              >
                <Check />
                Finish
              </Button>
              <Button
                size="field"
                variant="outline"
                touchSize="default"
                className={ACTION}
                disabled={!active && !undoStack.length}
                onClick={undo}
              >
                <Undo2 />
                Undo
              </Button>
              {active ? (
                <Button size="field" variant="ghost" touchSize="default" className={ACTION} onClick={cancel}>
                  Cancel
                </Button>
              ) : (
                <Button
                  size="field"
                  variant="ghost"
                  touchSize="default"
                  className={ACTION}
                  disabled={!mask}
                  onClick={() => commit([])}
                >
                  Clear
                </Button>
              )}
            </div>
            {error && (
              <p role="alert" className="text-destructive">
                {error}
              </p>
            )}
            {draft.length > 0 && (
              <details>
                <summary className="cursor-pointer font-medium">Edit corner coordinates</summary>
                <div className="mt-2 grid grid-cols-3 gap-1.5">
                  <label className="space-y-1">
                    Corner
                    <StyledSelect
                      className={SELECT + ' w-full'}
                      value={current}
                      onChange={(e) => setVertex(Number(e.target.value))}
                    >
                      {draft.map((_, i) => (
                        <option key={i} value={i}>
                          #{i + 1}
                        </option>
                      ))}
                    </StyledSelect>
                  </label>
                  {([0, 1] as const).map((axis) => (
                    <NumberField
                      key={axis}
                      label={axis ? 'Y (m)' : 'X (m)'}
                      min={0}
                      max={cloud.size}
                      step={0.1}
                      value={draft[current][axis]}
                      inputClassName={SELECT + ' w-full'}
                      updateOn="commit"
                      onValueChange={(v) => {
                        const point: XY = [...draft[current]]
                        point[axis] = millimetres(v)
                        setDraft(draft.map((p, i) => (i === current ? point : p)))
                        setError('')
                      }}
                    />
                  ))}
                </div>
                <Button
                  size="field"
                  variant="ghost"
                  touchSize="default"
                  className={ACTION + ' mt-1'}
                  onClick={() => setDraft(draft.filter((_, i) => i !== current))}
                >
                  Delete corner
                </Button>
              </details>
            )}
          </Section>
          <Section title="Outlines" action={<span className="text-muted-foreground">{outlines.length} applied</span>}>
            {!!outlines.length && (
              <ol className="space-y-1">
                {outlines.map(({ operation: op, vertices }, i) => (
                  <li key={i} className="flex items-center gap-1">
                    <span
                      className={
                        op === 'include'
                          ? 'font-medium text-teal-700 dark:text-teal-300'
                          : 'font-medium text-rose-700 dark:text-rose-300'
                      }
                    >
                      #{i + 1} {op === 'include' ? 'Include' : 'Exclude'}
                    </span>
                    <span className="mr-auto text-[11px] text-muted-foreground">· {vertices.length} corners</span>
                    <Button
                      size="icon-field"
                      touchSize="default"
                      variant="ghost"
                      aria-label={`Edit outline ${i + 1}`}
                      disabled={active}
                      onClick={() => {
                        request.current++
                        setOperation(op)
                        setEditing(i)
                        setDraft(vertices)
                        setVertex(0)
                        setError('')
                      }}
                    >
                      <Pencil />
                    </Button>
                    <Button
                      size="icon-field"
                      touchSize="default"
                      variant="ghost"
                      aria-label={`Remove outline ${i + 1}`}
                      disabled={active}
                      onClick={() => commit(outlines.filter((_, j) => i !== j))}
                    >
                      <Trash2 />
                    </Button>
                  </li>
                ))}
              </ol>
            )}
            <div className="flex items-end gap-2">
              <NumberField
                label="Inset (m)"
                inputClassName={SELECT + ' w-full'}
                min={0.01}
                max={cloud.size / 2}
                step={0.1}
                value={distance}
                onValueChange={setDistance}
              />
              <Button
                variant="outline"
                size="field"
                touchSize="default"
                className={ACTION}
                disabled={active}
                onClick={shrink}
              >
                {last < 0 ? 'Inset plot' : 'Inset outline #' + (last + 1)}
              </Button>
            </div>
            <p className="leading-relaxed text-muted-foreground">
              Inclusions combine. Exclusions remove returns on and inside their edges. Inset moves each edge of a convex
              inclusion inward.
            </p>
          </Section>
          <Section title="Local GeoJSON">
            <div className="flex gap-2">
              <Button
                size="field"
                variant="outline"
                touchSize="default"
                className={ACTION + ' flex-1'}
                disabled={!outlines.length || active}
                onClick={() =>
                  downloadText(
                    boundaryGeoJSON(cloud, outlines),
                    cloud.id + '-boundaries.geojson',
                    'application/geo+json',
                  )
                }
              >
                <Download />
                Save edits
              </Button>
              <Button
                size="field"
                variant="outline"
                touchSize="default"
                className={ACTION + ' flex-1'}
                disabled={active}
                onClick={() => file.current?.click()}
              >
                <Upload />
                Open file
              </Button>
              <input
                ref={file}
                hidden
                type="file"
                aria-label="Open boundary GeoJSON"
                accept=".geojson,.json"
                onChange={open}
              />
            </div>
            <p className="leading-relaxed text-muted-foreground">
              Open saved edits or one WGS84 polygon within this plot. Save before changing plots. Shared links omit
              these edits. Source data and full-run metrics stay unchanged.
            </p>
            <details className="text-muted-foreground">
              <summary className="cursor-pointer font-medium text-foreground">Plot controls</summary>
              <p className="mt-2 leading-relaxed">
                Coordinates start at the southwest corner of the {cloud.detailTile ? 'tile' : 'plot'}. Arrows move 1 m,
                or 0.1 m with Shift. Enter adds a corner, F finishes, Backspace undoes and Escape cancels. Dim returns
                fall outside the boundary. Counts precede other view filters.
              </p>
            </details>
          </Section>
        </aside>
      </div>
    </div>
  )
}
