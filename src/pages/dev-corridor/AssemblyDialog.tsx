import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Box, Download, Eye, EyeOff, Pause, Play, RotateCcw, Route } from 'lucide-react'
import { powerAssembly, type PowerAssembly, type PowerStage } from '@pgmaps/geo-toolkit/calculations/power-assembly'
import { downloadBlob } from '@pgmaps/geo-toolkit/export'
import { DialogShell } from '@/components/ui/dialog-shell'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { study, supportName, useLine } from './transmission'
import { lineSource } from './mcbride'
import { assemblyViewer } from './assemblyViewer'
import { exportAssembly, partStyle } from './powerMesh'
import './assembly.css'

type Scope = 'tower' | 'span'
type Ground = { start: number; end?: number; source: string }
interface Props {
  index: number
  terrain: (number | null)[]
  onClose: () => void
}

function groundFor(pg: boolean, index: number, terrain: Props['terrain'], span: boolean): Ground {
  const a = study.checks[index],
    b = study.checks[index + 1]
  // Never combine a scan elevation with display terrain in the same span.
  if (pg && a && (!span || b))
    return { start: a.ground, end: span ? b.ground : undefined, source: 'LidarBC · July 2024' }
  const [start, end] = terrain
  if (start != null && (!span || end != null))
    return { start, end: span ? end! : undefined, source: 'AWS terrain estimate' }
  return { start: 0, end: span ? 0 : undefined, source: 'Level base assumption' }
}

export default function AssemblyDialog({ index, terrain, onClose }: Props) {
  const { path, pg, name } = useLine()
  const [scope, setScope] = useState<Scope>('tower')
  const span = scope === 'span'
  const support = path[index]
  const ground = useMemo(() => groundFor(pg, index, terrain, span), [pg, index, terrain, span])
  const plan = useMemo(() => powerAssembly(path, index, ground), [path, index, ground])
  const title = span ? supportName(index) + ' → ' + supportName(index + 1) : supportName(index)
  const design = support.design === 'delta' ? 'Delta frame' : support.design === 'lattice' ? 'Lattice tower' : 'Pole'
  return (
    <DialogShell
      theme="dark"
      size="xl"
      title={title + ' · ' + design}
      subtitle={name + ' / ' + ground.source}
      onClose={onClose}
      closeLabel="Close 3D parts"
      className="assembly-shell"
      bodyClassName="assembly-body"
    >
      <Inspector key={scope} {...{ index, plan, scope, setScope, ground }} />
    </DialogShell>
  )
}

function Inspector({
  index,
  plan,
  scope,
  setScope,
  ground,
}: {
  index: number
  plan: PowerAssembly
  scope: Scope
  setScope: (s: Scope) => void
  ground: Ground
}) {
  const { pg, id, path, name } = useLine()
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
  const fit = pg && Boolean(study.spans[index])
  const support = path[index]
  const checked = pg && Boolean(study.checks[index])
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
        corridor: name,
        supports: path.slice(index, index + (span ? 2 : 1)).map((s, i) => ({
          label: supportName(index + i),
          point: s.point,
          height: s.height,
          design: s.design,
          osmId: pg ? study.nodes[index + i].id : undefined,
        })),
        source: pg ? study.source : lineSource,
        attribution: (pg ? study.attribution + ' · ' : '') + 'Open Government Licence – British Columbia',
        ground: ground.source,
        geometry: 'Illustrative frame and hardware. Visual review only.',
        wireSag: span ? support.sag : undefined,
        wireSource: span ? (fit ? 'LidarBC 2024 fit' : 'Modelled') : undefined,
        scan: checked ? study.scans[1] : undefined,
      })
      downloadBlob(blob, id + '-T' + String(index + 1).padStart(3, '0') + '-' + scope + '.glb')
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
            {selected ? partStyle[selected].name + ' highlighted' : 'Drag to orbit · Scroll or pinch to zoom'}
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
            <span>{span ? (fit ? 'Centre sag' : 'Max model sag') : 'Attachments'}</span>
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
              ? 'Wire sag uses July 2024 LiDAR.'
              : 'Wire sag is modelled.'
            : checked
              ? 'Frame height uses July 2024 LiDAR.'
              : 'Frame dimensions are modelled.'}{' '}
          Hardware and thickness are illustrative.
        </p>
        <button className="assembly-export" onClick={save} disabled={saving || playing}>
          <Download size={16} />
          {saving ? 'Preparing GLB…' : 'Export visible parts · GLB'}
        </button>
        {failed && <p role="alert">Export failed. Try again.</p>}
      </div>
    </div>
  )
}
