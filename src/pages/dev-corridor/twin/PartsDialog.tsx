import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Box, Download, Eye, EyeOff, Pause, Play, RotateCcw, Route } from 'lucide-react'
import { powerAssembly, type PowerAssembly, type PowerStage } from '@pgmaps/geo-toolkit/calculations/power-assembly'
import { downloadBlob } from '@pgmaps/geo-toolkit/export'
import { DialogShell } from '@/components/ui/dialog-shell'
import { SegmentedControl } from '@/components/ui/segmented-control'
import type { TwinLine, TwinSupports } from './model'
import { assemblyViewer } from '../assemblyViewer'
import { exportAssembly, partStyle } from '../powerMesh'
import '../assembly.css'

type Scope = 'tower' | 'span'
type Ground = { start: number; end?: number; source: string }
interface Props {
  supports: TwinSupports
  line: TwinLine
  /** Where the line is, for the title and the exported file. */
  place: string
  index: number
  /** The map's ground under this support and the next. */
  terrain: (number | null)[]
  onClose: () => void
}

function groundFor({ supports, index, terrain }: Props, span: boolean): Ground {
  const [a, b] = [supports.scanGround?.(index), supports.scanGround?.(index + 1)]
  // Never combine a scan elevation with display terrain in the same span.
  if (a != null && (!span || b != null))
    return { start: a, end: span ? b! : undefined, source: 'Ground from the laser scan' }
  const [start, end] = terrain
  if (start != null && (!span || end != null))
    return { start, end: span ? end! : undefined, source: 'Ground from AWS terrain tiles' }
  return { start: 0, end: span ? 0 : undefined, source: 'Level ground assumed' }
}

export default function PartsDialog(props: Props) {
  const { supports, line, place, index, onClose } = props
  const [scope, setScope] = useState<Scope>('tower')
  const span = scope === 'span'
  const { start, end, source } = groundFor(props, span)
  const plan = useMemo(() => powerAssembly(supports.route, index, { start, end }), [supports, index, start, end])
  const title = span ? `${supports.name(index)} to ${supports.name(index + 1)}` : supports.name(index)
  return (
    <DialogShell
      theme="dark"
      size="xl"
      title={`${title}, ${supports.design}`}
      subtitle={`${line.name}, ${place}. ${source}`}
      onClose={onClose}
      closeLabel="Close 3D parts"
      className="assembly-shell"
      bodyClassName="assembly-body"
    >
      <Inspector key={scope} {...{ ...props, plan, scope, setScope }} ground={source} />
    </DialogShell>
  )
}

function Inspector({
  supports,
  line,
  place,
  index,
  plan,
  scope,
  setScope,
  ground,
}: Props & { plan: PowerAssembly; scope: Scope; setScope: (scope: Scope) => void; ground: string }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const viewer = useRef<ReturnType<typeof assemblyViewer> | null>(null)
  const [unavailable, setUnavailable] = useState(false)
  const [selected, setSelected] = useState<PowerStage | null>(null)
  const [hidden, setHidden] = useState<PowerStage[]>([])
  const [playing, setPlaying] = useState(false)
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const { stages, pieces } = plan
  const [step, setStep] = useState(stages.length)
  const visible = useMemo(() => stages.slice(0, step).filter((role) => !hidden.includes(role)), [stages, step, hidden])
  const span = scope === 'span'
  const support = supports.route[index]
  const fit = Boolean(supports.profile?.(index))
  const { size } = supports.known(index)
  const pick = useCallback((role: PowerStage | null) => setSelected((prev) => (prev === role ? null : role)), [])
  useEffect(() => {
    try {
      const control = assemblyViewer(canvas.current!, plan, pick)
      viewer.current = control
      return () => {
        control.dispose()
        viewer.current = null
      }
    } catch (error) {
      console.warn('Unable to initialize the 3D inspector', error)
      setUnavailable(true)
    }
  }, [plan, pick])
  useEffect(() => viewer.current?.display(visible, selected), [visible, selected])
  useEffect(() => {
    if (!playing) return
    const timer = setTimeout(() => {
      if (step + 1 >= stages.length) setPlaying(false)
      setStep(step + 1)
    }, 950)
    return () => clearTimeout(timer)
  }, [playing, step, stages.length])
  function scrub(to: number) {
    setPlaying(false)
    setSelected(null)
    setHidden([])
    setStep(to)
  }
  function toggle(role: PowerStage) {
    setPlaying(false)
    if (selected === role) setSelected(null)
    setHidden(hidden.includes(role) ? hidden.filter((r) => r !== role) : [...hidden, role])
  }
  function play() {
    if (!playing) {
      setSelected(null)
      setHidden([])
      if (step === stages.length) setStep(1)
    }
    setPlaying(!playing)
  }
  async function save() {
    setSaving(true)
    setFailed(false)
    try {
      const blob = await exportAssembly(plan, visible, {
        corridor: `${line.name}, ${place}`,
        supports: supports.route.slice(index, index + (span ? 2 : 1)).map(({ point, height, design }, i) => ({
          label: supports.name(index + i),
          point,
          height,
          design,
          known: supports.known(index + i),
        })),
        source: supports.source,
        ground,
        geometry: 'Illustrative frame and hardware. Visual review only.',
        wireSag: span ? support.sag : undefined,
        wireSource: span ? (fit ? 'Fitted to a laser scan' : 'Assumed') : undefined,
      })
      downloadBlob(blob, `${line.id}-${supports.name(index)}-${scope}.glb`)
    } catch (error) {
      console.warn('Unable to export assembly', error)
      setFailed(true)
    } finally {
      setSaving(false)
    }
  }
  const counts = stages.map((role) => {
    if (role === 'conductor') return support.sag!.length
    return pieces.filter((p) => p.role === role && p.shape !== 'disc').length
  })
  const middleSag = support.sag?.[Math.floor(support.sag.length / 2)]
  return (
    <div className="assembly">
      <div className="assembly-stage">
        <canvas ref={canvas} aria-label="Interactive 3D structure" data-visible={visible.join(' ')} />
        <div className="assembly-toolbar">
          <SegmentedControl<Scope>
            label="Model extent"
            value={scope}
            options={[
              { value: 'tower', label: 'Tower', icon: Box },
              { value: 'span', label: 'Full span', icon: Route, disabled: !support.sag },
            ]}
            fullWidth={false}
            onChange={setScope}
          />
          <button
            className="assembly-reset"
            aria-label="Reset model camera"
            title="Reset model camera"
            onClick={() => viewer.current?.reset()}
          >
            <RotateCcw size={16} />
          </button>
        </div>
        {unavailable ? (
          <p className="assembly-error">WebGL is unavailable. You can still export the selected parts.</p>
        ) : (
          <p className="assembly-hint">
            {selected ? partStyle[selected].name + ' highlighted' : 'Drag to turn, scroll or pinch to zoom'}
          </p>
        )}
      </div>
      <div className="assembly-panel">
        <div className="assembly-measures">
          <div>
            <span>{span ? 'Span length' : 'Frame height'}</span>
            <strong>{(span ? plan.span! : support.height).toFixed(1)} m</strong>
          </div>
          <div>
            <span>{span ? (fit ? 'Centre sag' : 'Largest sag') : 'Attachments'}</span>
            <strong>
              {span ? (fit ? middleSag! : Math.max(...support.sag!)).toFixed(1) + ' m' : support.attachments.length}
            </strong>
          </div>
        </div>
        <div className="assembly-steps">
          <div className="assembly-section">
            <strong>Assembly</strong>
            <span>
              {step} / {stages.length}
            </span>
          </div>
          <div className="assembly-play">
            <button
              onClick={play}
              title={playing ? 'Pause assembly' : 'Play assembly'}
              aria-label={playing ? 'Pause assembly' : 'Play assembly'}
            >
              {playing ? <Pause size={14} /> : <Play size={14} fill="currentColor" />}
            </button>
            <input
              type="range"
              aria-label="Assembly stage"
              min={1}
              max={stages.length}
              value={step}
              aria-valuetext={partStyle[stages[step - 1]].name}
              onChange={(e) => scrub(+e.target.value)}
            />
          </div>
        </div>
        <div className="assembly-section">
          <strong>Parts</strong>
          <button onClick={() => scrub(stages.length)}>Show all</button>
        </div>
        <div className="assembly-parts">
          {stages.map((role, i) => {
            const shown = visible.includes(role)
            const { color, name: label } = partStyle[role]
            return (
              <div key={role} className="assembly-part" data-hidden={!shown}>
                <button
                  aria-pressed={selected === role}
                  disabled={!shown}
                  aria-label={'Highlight ' + label}
                  onClick={() => pick(role)}
                >
                  <i style={{ background: color }} />
                  {label}
                  <span>{counts[i]}</span>
                </button>
                <button
                  disabled={i >= step || (shown && visible.length === 1)}
                  onClick={() => toggle(role)}
                  title={(shown ? 'Hide ' : 'Show ') + label}
                  aria-label={(shown ? 'Hide ' : 'Show ') + label}
                >
                  {shown ? <Eye size={16} /> : <EyeOff size={16} />}
                </button>
              </div>
            )
          })}
        </div>
        <p className="assembly-note">
          {span
            ? fit
              ? 'Wire sag comes from a laser scan.'
              : 'Wire sag is assumed.'
            : size === 'Measured'
              ? 'Height comes from a laser scan.'
              : `Height is ${size.toLowerCase()}.`}{' '}
          Hardware and thickness are illustrative.
        </p>
        <button className="assembly-export" onClick={save} disabled={saving || playing}>
          <Download size={16} />
          {saving ? 'Preparing GLB…' : 'Export visible parts, GLB'}
        </button>
        {failed && <p role="alert">Export failed. Try again.</p>}
      </div>
    </div>
  )
}
