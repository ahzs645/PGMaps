import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowLeft,
  Box,
  Building2,
  ChevronDown,
  CircleHelp,
  Columns2,
  CloudSun,
  Compass,
  GalleryVerticalEnd,
  Home,
  Layers3,
  Link2,
  Minus,
  Mountain,
  Orbit,
  Pause,
  Pickaxe,
  Presentation,
  RectangleGoggles,
  Plus,
  Search,
  Sun,
  Trees,
  X,
  Zap,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import { AnchoredPopover } from '@/components/ui/anchored-popover'
import { DialogShell } from '@/components/ui/dialog-shell'
import type { CameraPreset } from './cityModel'
import type { Tool } from './Dock'
import type { useCityVR } from './xr/web'
import type { usePresentation } from './usePresentation'

const rooms = [
  { to: '/dev/corridor', name: 'Corridor replay', icon: ArrowLeft },
  { to: '?view=prince-george', name: 'Transmission spans', icon: Zap },
  { to: '?view=mining', name: 'BC mining', icon: Pickaxe },
  { to: '?view=forests', name: 'BC forests', icon: Trees },
  { to: '?view=energy', name: 'BC energy', icon: Zap },
  { to: '?view=screening', name: 'Wind & solar screening', icon: Sun },
  { to: '?view=tabletop', name: 'Tabletop models', icon: Box },
]

function PreviewClock({ clock }: { clock: string }) {
  return (
    <span className="city-preview-clock" title="Lighting preview · Prince George time">
      <Sun size={13} aria-hidden="true" /> Preview {clock}
    </span>
  )
}

export function TopBar({
  vr,
  preview,
  anchor,
  find,
  share,
  sources,
  tour,
  present,
}: {
  vr: ReturnType<typeof useCityVR>
  preview?: string
  anchor: RefObject<HTMLButtonElement | null>
  find: () => void
  share: () => string
  sources: () => void
  tour: () => void
  present: () => void
}) {
  const [links, setLinks] = useState(false)
  return (
    <header className="city-bar">
      <Link
        className="city-back"
        to="/dev/corridor"
        aria-label="Back to corridor replay"
        title="Back to corridor replay"
      >
        <ArrowLeft size={17} />
      </Link>
      <div className="city-name">
        <h1>
          <Button
            variant="ghost"
            size="sm"
            className="city-title"
            ref={anchor}
            aria-haspopup="dialog"
            aria-expanded={links}
            onClick={() => setLinks((v) => !v)}
          >
            <Building2 size={17} /> Prince George <ChevronDown size={13} />
          </Button>
        </h1>
        {preview ? <PreviewClock clock={preview} /> : <span className="city-badge">Live city</span>}
      </div>
      <AnchoredPopover
        anchorRef={anchor}
        open={links}
        onClose={() => setLinks(false)}
        initialFocus
        role="dialog"
        ariaLabel="Explore the corridor"
        className="city-links"
      >
        <Button
          aria-label="Presentation view"
          aria-keyshortcuts="F"
          size="sm"
          variant="ghost"
          className="justify-start"
          onClick={() => {
            setLinks(false)
            present()
          }}
        >
          <Presentation size={15} /> Presentation view <kbd className="ml-auto">F</kbd>
        </Button>
        {rooms.map(({ to, name, icon: Icon }) => (
          <Link key={to} to={to}>
            <Icon size={15} />
            {name}
          </Link>
        ))}
      </AnchoredPopover>
      <Button
        variant="outline"
        size="sm"
        className="city-find"
        aria-label="Find in Prince George"
        aria-keyshortcuts="/ Control+K Meta+K"
        title="Find a building, street or place"
        onClick={find}
      >
        <Search size={15} />
        <span>Find a building, street or place</span>
        <kbd>/</kbd>
      </Button>
      <div className="city-actions">
        <Button
          data-city-vr={vr.status}
          title={vr.message}
          aria-label={vr.label}
          disabled={vr.disabled}
          variant="ghost"
          size="sm"
          onClick={vr.toggle}
        >
          <RectangleGoggles size={16} />
          <span>{vr.status === 'unsupported' || vr.status === 'checking' ? 'VR' : vr.label}</span>
        </Button>
        <Button aria-label="City tour" title="City tour" variant="ghost" size="sm" onClick={tour}>
          <Compass size={15} />
          <span>Tour</span>
        </Button>
        <CityShare share={share} />
        <Button variant="ghost" size="sm" aria-label="Data and sources" title="Data and sources" onClick={sources}>
          <CircleHelp size={16} />
          <span>Sources</span>
        </Button>
      </div>
    </header>
  )
}

function CityShare({ share }: { share: () => string }) {
  const [copy, setCopy] = useState<string | null>(null)
  return (
    <>
      <CopyButton
        text={share}
        aria-label="Share this view"
        title="Copy a link to this view"
        className="city-share"
        onResult={({ copied, text }) => {
          if (!copied) setCopy(text)
        }}
      >
        <Link2 size={15} />
        <span>Share</span>
      </CopyButton>
      {copy && (
        <DialogShell
          theme="dark"
          onClose={() => setCopy(null)}
          title="Copy a link to this city view"
          subtitle="Select and copy this link to share the camera and map settings."
        >
          <input
            type="text"
            aria-label="Link to the city view"
            readOnly
            value={copy}
            onFocus={(e) => e.currentTarget.select()}
            className="w-full rounded-md border bg-background p-3 text-sm"
          />
        </DialogShell>
      )}
    </>
  )
}

export function PresentationBar({
  mode: { controls, reduced, orbit, spin, toggle },
  preview,
  step,
  share,
}: {
  mode: ReturnType<typeof usePresentation>
  preview?: string
  step: () => void
  share: () => string
}) {
  return (
    <div className="city-presentation city-panel" role="group" aria-label="Presentation view">
      {preview && <PreviewClock clock={preview} />}
      <Button
        ref={controls}
        variant="ghost"
        size="sm"
        aria-pressed={reduced ? undefined : orbit}
        aria-label={reduced ? 'Turn 15 degrees' : 'Orbit the city'}
        title={reduced ? 'Turn 15°' : orbit ? 'Pause orbit' : 'Orbit the city'}
        onClick={reduced ? step : spin}
      >
        {orbit ? <Pause size={15} /> : <Orbit size={15} />}
        {reduced ? 'Turn 15°' : orbit ? 'Pause' : 'Orbit'}
      </Button>
      <CityShare share={share} />
      <Button
        variant="ghost"
        size="sm"
        aria-label="Exit presentation view"
        aria-keyshortcuts="F Escape"
        title="Show controls (F)"
        onClick={toggle}
      >
        <X size={16} /> Exit
      </Button>
    </div>
  )
}

export type CameraAction = CameraPreset | 'north' | 'in' | 'out' | 'turn'
export function Viewpoint({
  move,
  heading,
}: {
  move: (a: CameraAction) => void
  heading: RefObject<HTMLButtonElement | null>
}) {
  return (
    <div role="group" aria-label="Camera" className="city-viewpoint city-panel">
      <Button
        variant="ghost"
        size="icon"
        touchSize="sm"
        aria-label="Face north"
        ref={heading}
        onClick={() => move('north')}
      >
        <svg className="city-needle" width="18" height="23" viewBox="0 0 18 23" aria-hidden="true">
          <path d="M9 0L15 12L9 10L3 12Z" fill="#ff927b" />
          <path d="M9 23L15 12L9 14L3 12Z" fill="currentColor" />
        </svg>
      </Button>
      <Button
        variant="ghost"
        size="icon"
        touchSize="sm"
        aria-label="Zoom in"
        title="Zoom in (+)"
        onClick={() => move('in')}
      >
        <Plus size={16} />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        touchSize="sm"
        aria-label="Zoom out"
        title="Zoom out (−)"
        onClick={() => move('out')}
      >
        <Minus size={16} />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        touchSize="sm"
        aria-label="Home view"
        aria-keyshortcuts="H"
        title="Home (H)"
        onClick={() => move('home')}
      >
        <Home size={15} />
      </Button>
      {(['top', 'drone', 'street'] as const).map((a) => (
        <Button variant="ghost" size="xs" touchSize="sm" key={a} aria-label={a + ' view'} onClick={() => move(a)}>
          {a}
        </Button>
      ))}
    </div>
  )
}
export type Panel = 'layers' | 'current' | 'record'

/** These panels precede the toolbar in tab order. Enter them when activated from the keyboard. */
function PanelButton({
  panel,
  shown,
  toggle,
  children,
}: {
  panel: 'layers' | 'current'
  shown: boolean
  toggle: (p: Panel) => void
  children: ReactNode
}) {
  const id = 'city-' + panel
  const opener = useRef<HTMLButtonElement>(null)
  const keyboard = useRef(false)
  useEffect(() => {
    if (!keyboard.current) return
    const target = document.getElementById(id)
    if (shown) target?.focus({ preventScroll: true })
    else {
      keyboard.current = false
      if (document.activeElement === document.body || target?.contains(document.activeElement)) {
        opener.current?.focus({ preventScroll: true })
      }
    }
  }, [id, shown])
  return (
    <Button
      ref={opener}
      size="xs"
      variant="ghost"
      aria-pressed={shown}
      aria-controls={shown ? id : undefined}
      onClick={(event) => {
        keyboard.current = !shown && event.detail === 0
        toggle(panel)
      }}
    >
      {children}
    </Button>
  )
}

export function ToolBar({
  tool,
  hasYears,
  open,
  change,
  choose,
}: {
  tool: Tool
  hasYears: boolean
  open: (p: Panel) => boolean
  change: (p: Panel) => void
  choose: (t: Tool) => void
}) {
  return (
    <nav aria-label="City tools" className="city-tools city-panel">
      <PanelButton panel="layers" shown={open('layers')} toggle={change}>
        <Layers3 size={15} />
        Layers
      </PanelButton>
      <Button
        size="xs"
        variant="ghost"
        aria-pressed={tool === 'age'}
        title={hasYears ? 'Filter by parcel year or utility installation year' : 'Filter mains by installation year'}
        onClick={() => choose(tool === 'age' ? 'sun' : 'age')}
      >
        <GalleryVerticalEnd size={15} />
        Years
      </Button>
      <Button
        size="xs"
        variant="ghost"
        aria-pressed={tool === 'compare'}
        title="Compare building inventories"
        onClick={() => choose(tool === 'compare' ? 'sun' : 'compare')}
      >
        <Columns2 size={15} />
        Compare
      </Button>
      <Button
        size="xs"
        variant="ghost"
        aria-pressed={tool === 'profile'}
        onClick={() => choose(tool === 'profile' ? 'sun' : 'profile')}
      >
        <Mountain size={15} />
        Profile
      </Button>
      <PanelButton panel="current" shown={open('current')} toggle={change}>
        <CloudSun size={15} />
        Now
      </PanelButton>
    </nav>
  )
}
