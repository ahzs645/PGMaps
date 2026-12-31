import { useEffect } from 'react'
import {
  ArrowDownToLine,
  CircleHelp,
  FolderOpen,
  PanelRight,
  Pause,
  Play,
  Redo2,
  Search,
  Sun,
  Sunrise,
  Sunset,
  Undo2,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Slider } from '@/components/ui/slider'
import { useOfflineTool } from '@/lib/offline/offlineTools'
import { CorridorHeader, CorridorViewMenu, CorridorWorkspace } from '../shell/CorridorShell'
import { screeningForPoint } from '../shell/handoff'
import { cityCentre, inCity } from './site'
import { diagramToCity } from './links'
import { CanvasView } from './CanvasView'
import { Sidebar } from './Sidebar'
import { Dialogs } from './Dialogs'
import { clockText, minutes } from './sun'
import { useDiagram, type Diagram } from './useDiagram'
import './diagram.css'

function Header({ d }: { d: Diagram }) {
  const { p } = d
  return (
    <CorridorHeader className="sd-head">
      <CorridorViewMenu
        view="diagram"
        linkFor={(view) => {
          if (view === 'city' && inCity(p.site)) return diagramToCity(cityCentre(p.site), p.radius, p.clock.minute)
          if (view === 'screening') return screeningForPoint(p.site)
        }}
      />
      <Button
        size="sm"
        variant="ghost"
        title="Project and files"
        aria-label="Project and files"
        className="sd-project"
        onClick={() => d.dialog('project')}
      >
        <FolderOpen />
        <span>{p.name}</span>
      </Button>
      <div className="sd-actions">
        <Button
          variant="ghost"
          size="icon-sm"
          title="Undo"
          aria-label="Undo"
          disabled={!d.canUndo}
          onClick={() => d.undo('undo')}
        >
          <Undo2 />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          title="Redo"
          aria-label="Redo"
          disabled={!d.canRedo}
          onClick={() => d.undo('redo')}
        >
          <Redo2 />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          title="Find tools"
          aria-label="Find tools"
          className="sd-wide"
          onClick={() => d.dialog('find')}
        >
          <Search />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          title="Help"
          aria-label="Help"
          className="sd-wide"
          onClick={() => d.dialog('help')}
        >
          <CircleHelp />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          title="Toggle inspector"
          aria-label="Toggle inspector"
          aria-pressed={!d.folded}
          className="sd-wide"
          onClick={() => d.fold(!d.folded)}
        >
          <PanelRight />
        </Button>
        <Button
          size="sm"
          className="sd-export"
          aria-label="Export"
          onClick={() => d.dialog('export')}
          disabled={!d.available}
        >
          <ArrowDownToLine />
          <span>Export</span>
        </Button>
      </div>
    </CorridorHeader>
  )
}

function Timeline({ d }: { d: Diagram }) {
  const { day, sun } = d
  return (
    <section className="sd-timebar" aria-label="Solar time">
      <Button
        size="icon-sm"
        variant="outline"
        aria-label={d.playing ? 'Pause day' : 'Play day'}
        title={d.playing ? 'Pause day' : 'Play day'}
        onClick={() => d.play(!d.playing)}
      >
        {d.playing ? <Pause /> : <Play />}
      </Button>
      <div className="sd-now">
        <strong>{sun.time}</strong>
        <span>{sun.altitude >= 0 ? sun.altitude.toFixed(1) + '° altitude' : 'Below horizon'}</span>
      </div>
      <div className="sd-clock-track">
        <div className="sd-times">
          <Button
            variant="ghost"
            size="xs"
            aria-label="Go to sunrise"
            disabled={!day.events.sunrise}
            onClick={() => d.time({ minute: minutes(day.morning) })}
          >
            <Sunrise /> <span>Sunrise</span> {day.morning}
          </Button>
          <Button
            variant="ghost"
            size="xs"
            aria-label="Go to solar noon"
            onClick={() => d.time({ minute: day.noonMinute })}
          >
            <Sun /> <span>Solar noon</span> {clockText(day.noonMinute)}
          </Button>
          <Button
            variant="ghost"
            size="xs"
            aria-label="Go to sunset"
            disabled={!day.events.sunset}
            onClick={() => d.time({ minute: minutes(day.evening) })}
          >
            <Sunset /> <span>Sunset</span> {day.evening}
          </Button>
        </div>
        <Slider
          aria-label="Time of day"
          min={0}
          max={1439}
          step={1}
          value={[d.clock.minute]}
          formatValue={clockText}
          onValueChange={([minute]) => d.time({ minute })}
        />
      </div>
    </section>
  )
}

function useShortcuts(d: Diagram) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        d.modal ||
        e.defaultPrevented ||
        (e.target instanceof HTMLElement &&
          e.target.closest('input,textarea,select,[role="combobox"],[contenteditable=true],[role=dialog]'))
      )
        return
      const ctrl = e.ctrlKey || e.metaKey
      const key = e.key.toLowerCase()
      if (ctrl && key === 'z') d.undo(e.shiftKey ? 'redo' : 'undo')
      else if (ctrl && key === 'y') d.undo('redo')
      else if (ctrl && key === 'd' && d.item) d.duplicate()
      else if (ctrl && key === 's') d.dialog('project')
      else if (ctrl && key === 'k') d.dialog('find')
      else if (ctrl || e.altKey) return
      else if (key === 'escape') {
        d.select(null)
        d.mode('select')
        d.stop()
      } else if (key === 'enter' && d.drawing && d.canFinish) d.finish()
      else if ((key === 'backspace' || key === 'delete') && d.selected) d.remove()
      else if (key === '?' || key === 'h') d.dialog('help')
      else if (key === 'home' || (key === 'z' && e.shiftKey)) d.viewer.current?.action('fit')
      else if (key === 't') d.viewer.current?.action('top')
      else if (key === '+' || key === '=' || key === 'z') d.viewer.current?.action('in')
      else if (key === '-') d.viewer.current?.action('out')
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [d])
}
export default function SiteDiagram() {
  useOfflineTool('site-diagram')
  const d = useDiagram()
  useShortcuts(d)
  return (
    <CorridorWorkspace className="sd-workspace">
      <div className="sd">
        <Header d={d} />
        <main className="cv-body sd-body" data-folded={d.folded}>
          <div className="cv-stage">
            <CanvasView d={d} />
            <Timeline d={d} />
          </div>
          {!d.folded && <Sidebar d={d} />}
        </main>
        <Dialogs d={d} />
      </div>
    </CorridorWorkspace>
  )
}
