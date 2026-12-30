import { portable } from './portable'
import { useAtomValue } from '@effect/atom-react'
import { useEffect, useState, type PointerEvent, type ReactNode } from 'react'
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Backpack,
  Cable,
  Camera,
  ChevronRight,
  CircleHelp,
  Clapperboard,
  Coffee,
  Droplet,
  Flag,
  Fuel,
  Gauge,
  Images,
  HeartPulse,
  Map as MapIcon,
  MapPin,
  Maximize,
  Minimize,
  Mountain,
  Navigation,
  Pause,
  Power,
  RefreshCw,
  Settings2,
  Tent,
  Timer,
  Tractor,
  Volume2,
  VolumeX,
  Wrench,
  X,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { hudAtom, type Hud } from './state/trip'
import { clockText, replayAt, stages, type Location } from './core/route'
import { jobStep, position, score, solo, type Keys } from './core/drive'
import { filmNote } from './core/film'
import { jobFor, supplies } from './core/jobs'
import { Fieldwork } from './Fieldwork'
import { course } from './core/trail'
import { beats } from './core/story'
import { FIRST_STOP, stops } from './core/trip'
import type { TripController } from './controller'
import { DashMap, type LiveProps } from './TripScene'
import type { RendererStatus } from './scene/view'

type Props = { driver: TripController }
const modes = [
  { value: 'drive', label: 'Drive', icon: Tractor, title: 'Drive the route' },
  { value: 'replay', label: 'Replay', icon: Clapperboard, title: 'Follow the film (V)' },
  { value: 'map', label: 'Map', icon: MapIcon, title: 'Route map (M)' },
  { value: 'photos', label: 'Frames', icon: Images, title: 'Frame map (P)' },
] as const

export function IconButton({
  title,
  children,
  action,
  className = '',
  pressed,
}: {
  title: string
  children: ReactNode
  action: () => void
  className?: string
  pressed?: boolean
}) {
  return (
    <Button
      size="icon-sm"
      variant="ghost"
      touchSize="default"
      className={'ms-icon ' + className}
      onClick={action}
      title={title}
      aria-label={title}
      aria-pressed={pressed}
    >
      {children}
    </Button>
  )
}

export function Header({ driver }: Props) {
  const { sound, map, replay, camera, video, time } = useAtomValue(hudAtom)
  const [full, setFull] = useState(false)
  const [unsupported, setUnsupported] = useState(!document.fullscreenEnabled)
  useEffect(() => {
    const update = () => setFull(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', update)
    return () => document.removeEventListener('fullscreenchange', update)
  }, [])
  const brand = (
    <>
      <span className="ms-brand-icon">
        <Mountain strokeWidth={2.5} />
      </span>
      <span>PGMaps</span>
    </>
  )
  return (
    <header
      className="ms-nav"
      onClick={(e) => {
        // A pointer selection returns control to driving or film shortcuts.
        // Keyboard activations keep focus on the accessible mode switch.
        if (e.detail > 0 && e.target instanceof Element) e.target.closest<HTMLElement>('.ms-modes button')?.blur()
      }}
    >
      <div className="ms-brand">
        {portable ? (
          <span className="ms-link">{brand}</span>
        ) : (
          <Link className="ms-link" to="/dev" title="PGMaps dev library" aria-label="PGMaps dev library">
            {brand}
          </Link>
        )}
        <span className="ms-divider" />
        <h1>
          Michael <span>Simulator</span>
        </h1>
      </div>
      <SegmentedControl
        options={modes}
        value={map ? 'map' : replay ? 'replay' : 'drive'}
        label="Simulator view"
        onChange={(value) => {
          if (value === 'drive') driver.driveMode()
          else if (value === 'replay') {
            driver.map(false)
            driver.seek(time)
          } else if (value === 'photos') driver.frames()
          else driver.map()
        }}
        className="ms-modes"
        fullWidth={false}
      />
      <div className="ms-tools">
        <IconButton title="Inventory (B)" action={() => driver.panel('kit')} className="ms-pack">
          <Backpack />
        </IconButton>
        {!map && (
          <Button
            variant="ghost"
            className="ms-icon ms-cam"
            onClick={() => driver.camera()}
            size="sm"
            title="Change camera (C)"
            aria-label="Change camera"
          >
            <Camera />
            <span>{camera}</span>
          </Button>
        )}
        <IconButton
          title={sound ? 'Mute sound' : replay && video ? 'Play video sound' : 'Enable sound'}
          action={driver.audio}
          pressed={sound}
          className="ms-sound"
        >
          {sound ? <Volume2 /> : <VolumeX />}
        </IconButton>
        {!unsupported && (
          <IconButton
            title={full ? 'Exit full screen' : 'Full screen'}
            className="ms-full"
            action={() => {
              const request = full ? document.exitFullscreen() : document.documentElement.requestFullscreen()
              void request.catch(() => setUnsupported(true))
            }}
          >
            {full ? <Minimize /> : <Maximize />}
          </IconButton>
        )}
        <span className="ms-divider" />
        <IconButton title="Settings and controls" action={() => driver.panel('settings')}>
          <Settings2 />
        </IconButton>
        <IconButton title="Pause trip (Esc)" className="ms-pause" action={() => driver.panel('pause')}>
          <Pause fill="currentColor" />
        </IconButton>
      </div>
    </header>
  )
}

const detailFor = (loc: Location) => {
  const { stop, stage } = loc
  if (stop.id === 'carson') return 'Las Vegas via Brunswick Canyon'
  if (stop.id === 'reno') return 'Preparing the mowers'
  if (stop.id === 'vegas') return 'End of the route'
  if (stop.kind === 'camp') return stage.area + ' · Camp'
  return stage.area === stop.name ? stage.title : stage.area
}

function Heading({ ui, driver, loc }: { ui: Hud; loc: Location } & Props) {
  const { stop } = loc
  const { run, replay, practice } = ui
  const film = replay ? filmNote(ui.time) : null
  const stage = film?.stage ?? loc.stage
  const remaining = Math.ceil(stop.approach - run.distance)
  const riding = !replay && !run.task && !run.finished
  const chapter = String(stage.chapter + 1).padStart(2, '0')
  return (
    <div className="ms-heading">
      <div className="ms-eyebrow">
        <b>{film?.day ?? stage.day}</b>
        <span>{replay ? 'Film replay' : practice ? 'Practice' : solo(run) ? 'Solo ride' : 'With Ed'}</span>
        <span className="ms-stage-number">
          {chapter} / {stages.length}
        </span>
      </div>
      <h2>{riding ? stage.title : (film?.title ?? stop.name)}</h2>
      <div className="ms-subtitle">
        {riding ? (
          <>
            <Navigation size={15} fill="currentColor" />
            <span>{stop.name}</span>
            <strong>{remaining} m</strong>
          </>
        ) : (
          <>
            <MapPin size={16} />
            <span>{film?.held ? 'Map held at ' + stop.name : film?.aside ? stop.name : detailFor(loc)}</span>
          </>
        )}
      </div>
      {riding && (
        <div className="ms-travel">
          <i style={{ width: loc.fraction * 100 + '%' }} />
        </div>
      )}
      {practice && !replay && (
        <Button variant="ghost" size="xs" className="ms-home" onClick={() => driver.driveMode(true)}>
          <ArrowLeft />
          Back to saved trip
        </Button>
      )}
      {riding && run.cold > 0 && (
        <div className="ms-cold">
          <Timer size={15} /> Last light in {clockText(run.cold)}
        </div>
      )}
    </div>
  )
}

const gauges = [
  ['fuel', 'Fuel', Fuel],
  ['water', 'Water', Droplet],
  ['condition', 'Condition', Wrench],
  ['energy', 'Energy', HeartPulse],
] as const
export function Meters({ ui, detail = false }: { ui: Hud; detail?: boolean }) {
  return (
    <div className={'ms-meters' + (detail ? ' is-detail' : '')}>
      {gauges.map(([key, label, Icon]) => {
        const value = Math.ceil(ui.run[key])
        return (
          <div
            key={key}
            className={'ms-meter ' + key + (value < 25 ? ' is-low' : '')}
            title={label + ' ' + value + '%'}
            aria-label={label + ' ' + value + '%'}
          >
            <Icon size={15} />
            {detail && <span>{label}</span>}
            <span className="ms-bar">
              <i style={{ width: value + '%' }} />
            </span>
            <strong>
              {value}
              <small>%</small>
            </strong>
          </div>
        )
      })}
    </div>
  )
}

function Instruments({ ui, driver }: Props & { ui: Hud }) {
  const { run } = ui
  const mph = Math.round(run.speed * 2.237)
  const canChange = !run.task && !run.finished
  const gear = run.gear === 'N' ? 'Neutral' : run.gear === 'L' ? 'Low gear' : 'Drive'
  return (
    <div className="ms-instruments">
      <div className="ms-speed" aria-label={mph + ' miles per hour'}>
        <svg className="ms-tach" viewBox="0 0 150 122" aria-hidden="true">
          <path
            d="M 22 113 A 64 64 0 1 1 128 113"
            fill="none"
            stroke="currentColor"
            strokeWidth="7"
            pathLength="100"
            strokeDasharray="1.96 1.265"
          />
          <path
            d="M 22 113 A 64 64 0 1 1 128 113"
            fill="none"
            stroke="var(--ms-yellow)"
            strokeWidth="7"
            pathLength="100"
            strokeDasharray={2 + mph * 4.17 + ' 100'}
          />
          <path d="M 109 18 A 64 64 0 0 1 138.5 69" fill="none" stroke="#ff7847" strokeWidth="2" opacity=".94" />
        </svg>
        <strong>{String(mph).padStart(2, '0')}</strong>
        <span>mph</span>
        <button
          className="ms-gear"
          type="button"
          disabled={!canChange}
          onClick={driver.gear}
          title={gear + ' · Switch gear (G)'}
          aria-label={gear + ' · Switch gear'}
        >
          <b>{run.gear}</b>
          <span>{gear}</span>
        </button>
      </div>
      <div className="ms-readout">
        <Meters ui={ui} />
        {run.towing && (
          <span className="ms-towing">
            <Cable size={14} /> Towing Ed
          </span>
        )}
      </div>
    </div>
  )
}

export function rollTime(seconds: number) {
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, Math.floor(seconds) % 60]
    .map((n) => String(n).padStart(2, '0'))
    .join(':')
}

function Finish({ ui, driver }: Props & { ui: Hud }) {
  const { run, practice } = ui
  return (
    <section className="ms-card ms-finish">
      <span className="ms-tag">
        <Flag /> {practice ? 'Practice complete' : 'Trip complete'}
      </span>
      <h3>Las Vegas!</h3>
      <p>
        {rollTime(run.seconds)} · {run.camps} camps · {run.repairs} repairs · {run.finds} finds
      </p>
      <div className="ms-finish-score">
        {score(run).toLocaleString()} <span>points</span>
      </div>
      <Button className="ms-primary" onClick={() => (practice ? driver.driveMode(true) : driver.panel('restart'))}>
        <RefreshCw />
        {practice ? 'Back to saved trip' : 'Drive again'}
      </Button>
    </section>
  )
}
function Task({ driver, ui }: Props & { ui: Hud }) {
  const { run } = ui
  const step = jobStep(run)
  if (!step) return null
  const job = jobFor(run.index)!
  const stop = stops[run.index]
  const camp = stop.kind === 'camp'
  const find = step.search
  const startup = run.index === FIRST_STOP
  const Icon = startup ? Power : camp ? Tent : find ? Backpack : job.repair ? Wrench : Coffee
  const label = startup
    ? 'Ignition'
    : find
      ? 'Search nearby'
      : camp
        ? 'Set up camp'
        : job.repair
          ? 'Trail repair'
          : 'Trail stop'
  const single = step.choices.length === 1
  return (
    <section key={step.title} className={'ms-card ms-task' + (startup ? ' is-start' : '')} aria-label="Current task">
      <div className="ms-card-caption">
        <span className="ms-tag">
          <Icon />
          {label}
        </span>
        <span className="ms-step">
          {job.steps.map((_, i) => (
            <i key={i} data-complete={i <= run.step} />
          ))}
        </span>
      </div>
      <h3>{step.title}</h3>
      <p aria-live={find ? 'polite' : undefined}>{step.text}</p>
      {step.challenge ? (
        <Fieldwork r={run} driver={driver} game={step.challenge} />
      ) : (
        <div className={'ms-choices ' + (single ? 'single' : 'many')}>
          {step.choices.map((c, i) => (
            <Button
              variant="ghost"
              size={single ? 'lg' : 'sm'}
              className={single ? 'ms-primary' : 'ms-choice'}
              key={c.label}
              disabled={c.checked}
              aria-keyshortcuts={single ? 'E' : String(i + 1)}
              onClick={() => driver.answer(i)}
            >
              <kbd>{single ? 'E' : i + 1}</kbd>
              <span>{c.label}</span>
              {c.checked ? <small>{find ? 'Checked' : 'Ruled out'}</small> : <ChevronRight />}
            </Button>
          ))}
        </div>
      )}
    </section>
  )
}

export function TaskPractice({ driver, index }: Props & { index: number }) {
  const job = jobFor(index)
  if (!job || !stops[index].approach) return null
  const camp = stops[index].kind === 'camp'
  if (!job.repair && !camp) return null
  return (
    <Button variant="outline" size="sm" className="ms-try" onClick={() => driver.practice(index, true)}>
      {camp ? (
        <>
          <Tent />
          Make camp
        </>
      ) : (
        <>
          <Wrench />
          Try repair
        </>
      )}
    </Button>
  )
}
function ReplayCard({ driver, ui, loc }: Props & { ui: Hud; loc: Location }) {
  const film = filmNote(ui.time)
  return (
    <section className="ms-card ms-replay-card" aria-label="Film notes">
      <span className="ms-tag">
        <Clapperboard />
        {clockText(film.at)} ·{' '}
        {film.held
          ? 'Unlocated shot'
          : loc.stop.evidence === 'Area'
            ? 'Approximate area'
            : loc.stop.evidence === 'Place'
              ? 'Mapped place'
              : 'Inferred stop'}
      </span>
      <p>{film.note}</p>
      <Button variant="ghost" size="sm" className="ms-primary" onClick={() => driver.practice(loc.index)}>
        <Tractor />
        {film.held ? 'Practice route leg' : 'Practice this leg'}
        <ChevronRight />
      </Button>
      <TaskPractice driver={driver} index={loc.index} />
      {ui.practice && (
        <Button variant="ghost" size="sm" className="ms-back" onClick={() => driver.driveMode(true)}>
          Back to saved trip
        </Button>
      )}
    </section>
  )
}

function Pedal({
  name,
  driver,
  children,
  active = false,
}: Props & { name: keyof Keys; children: ReactNode; active?: boolean }) {
  const [held, setHeld] = useState(false)
  const release = () => {
    driver.control(name, false)
    setHeld(false)
  }
  const press = (e: PointerEvent<HTMLButtonElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    e.preventDefault()
    setHeld(true)
    driver.control(name, true)
  }
  return (
    <button
      type="button"
      className={'ms-pedal ' + name}
      onPointerDown={press}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
      onContextMenu={(e) => e.preventDefault()}
      aria-label={name === 'forward' ? 'Throttle' : name === 'brake' ? 'Brake' : 'Steer ' + name}
      onKeyDown={(e) => {
        if (e.key === 'Enter') driver.control(name, true)
      }}
      onKeyUp={(e) => {
        if (e.key === 'Enter') release()
      }}
      aria-pressed={held || active}
    >
      {children}
    </button>
  )
}

function HandControls({ driver, ui }: Props & { ui: Hud }) {
  return (
    <div className="ms-touch">
      <div>
        <Pedal driver={driver} name="left">
          <ArrowLeft />
        </Pedal>
        <Pedal driver={driver} name="right">
          <ArrowRight />
        </Pedal>
      </div>
      <Button variant="ghost" size="sm" className="ms-cruise" onClick={driver.cruise} aria-pressed={ui.cruise}>
        <Gauge />
        Cruise
      </Button>
      <div>
        <Pedal driver={driver} name="brake">
          <ArrowDown />
        </Pedal>
        <Pedal driver={driver} name="forward" active={ui.cruise}>
          <ArrowUp />
        </Pedal>
      </div>
    </div>
  )
}

function Hints({ driver, ui }: Props & { ui: Hud }) {
  return (
    <div className="ms-hints">
      <Button variant="ghost" size="xs" onClick={() => driver.panel('controls')} title="Driving controls (H)">
        <kbd>W</kbd>
        <kbd>A</kbd>
        <kbd>S</kbd>
        <kbd>D</kbd> Drive
      </Button>
      <Button variant="ghost" size="xs" onClick={driver.gear}>
        <kbd>G</kbd> Gear
      </Button>
      <Button variant="ghost" size="xs" onClick={driver.cruise} aria-pressed={ui.cruise}>
        <kbd>F</kbd> Cruise
      </Button>
      <Button variant="ghost" size="xs" onClick={driver.returnToTrack}>
        <kbd>R</kbd> Recover
      </Button>
      <IconButton title="Controls (H)" action={() => driver.panel('controls')}>
        <CircleHelp />
      </IconButton>
    </div>
  )
}

function Notice({ ui, driver, loc }: Props & { ui: Hud; loc: Location }) {
  const { run, replay, warning } = ui
  const pick = course[loc.stage.chapter].pickups.find(
    (p) => p.index === run.index && !run.kit.includes(p.item) && p.s > loc.s,
  )
  const low = Math.min(run.fuel, run.water, run.condition, run.energy) < 1
  // The start of a leg tells the story, unless there is a part to steer for.
  const beat =
    !replay && !run.task && !run.finished && run.distance < Math.min(45, loc.stop.approach * 0.55)
      ? beats[loc.stop.id as keyof typeof beats]
      : undefined
  const near = pick && pick.s - loc.s < 30
  const story = !warning && !low && !near && !(run.remaining > 0) ? beat : undefined
  const text =
    story ||
    warning ||
    (replay
      ? ''
      : run.remaining > 0
        ? run.message
        : !run.task && pick
          ? (pick.x < 0 ? '← ' : '→ ') + supplies[pick.item] + ' · ' + Math.ceil(pick.s - loc.s) + ' m'
          : !run.task && low
            ? 'Running low · Recover for a resupply'
            : '')
  return (
    <div role="status" className={'ms-notice' + (story ? ' is-story' : '')}>
      {text && (
        <div>
          {text}
          {warning && (
            <IconButton title="Dismiss" action={driver.dismiss}>
              <X />
            </IconButton>
          )}
        </div>
      )}
    </div>
  )
}

export function Dashboard({ driver, grid, status }: LiveProps & { status: RendererStatus }) {
  const ui = useAtomValue(hudAtom)
  if (ui.map) return null
  const { run, replay } = ui
  const loc = replay ? replayAt(ui.time) : position(run)
  const control = ui.touch && !replay && !run.task && !run.finished
  return (
    <div
      className={
        'ms-dash' +
        (control ? ' is-touch' : '') +
        (replay ? ' is-replay' : '') +
        (run.task && !replay ? ' has-task' : '') +
        (ui.practice ? ' is-practice' : '')
      }
    >
      <Heading ui={ui} driver={driver} loc={loc} />
      <DashMap driver={driver} grid={grid} />
      {!replay && <Instruments ui={ui} driver={driver} />}
      {replay ? (
        <ReplayCard driver={driver} ui={ui} loc={loc} />
      ) : run.finished ? (
        <Finish driver={driver} ui={ui} />
      ) : run.task ? (
        <Task driver={driver} ui={ui} />
      ) : control ? (
        <HandControls driver={driver} ui={ui} />
      ) : (
        <Hints driver={driver} ui={ui} />
      )}
      <Notice ui={ui} driver={driver} loc={loc} />
      {status.failure && (
        <div className="ms-error">
          <span>{status.reason}</span>
          <Button size="sm" onClick={() => driver.map(true)}>
            Follow on map
          </Button>
          <Button size="sm" onClick={() => driver.panel('settings')}>
            Settings
          </Button>
        </div>
      )}
      {!status.failure && status.reason && (
        <button
          className="ms-renderer"
          type="button"
          onClick={() => driver.panel('settings')}
          title={status.reason}
          aria-label={status.name + ' · ' + status.reason}
        >
          {status.name} 3D
        </button>
      )}
      <span className="sr-only" aria-live="polite">
        {loc.stop.name} {replay ? '' : jobStep(run)?.title}
      </span>
    </div>
  )
}
