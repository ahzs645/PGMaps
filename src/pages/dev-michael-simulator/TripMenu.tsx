import { portable } from './portable'
import { Scenery } from './Scenery'
import { useAtomValue } from '@effect/atom-react'
import {
  Backpack,
  CircleHelp,
  Clapperboard,
  FileVideo2,
  MapIcon,
  Play,
  RotateCcw,
  Settings2,
  Tractor,
  Trees,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { DialogShell } from '@/components/ui/dialog-shell'
import { CheckboxField } from '@/components/ui/form-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { RendererChoiceField } from '@/components/ui/renderer-choice'
import type { EnginePreference } from '@/lib/engines/chooseEngine'
import { MESH_OPTIONS, OWN_RENDERER } from '@/lib/engines/meshPlayback'
import { type TripController } from './controller'
import { score } from './core/drive'
import { jobFor, supplies } from './core/jobs'
import { stops } from './core/trip'
import { hudAtom } from './state/trip'
import { views, type RendererStatus } from './scene/view'
import { Meters, rollTime } from './Dashboard'

const controls = [
  ['W / ↑', 'Hold to accelerate. The mower follows the trail’s bends.'],
  ['A D / ← →', 'Steer around rocks and through yellow parts markers.'],
  ['S / ↓', 'Brake and cancel cruise.'],
  ['F', 'Hold the throttle automatically until the next task.'],
  ['G', 'Switch between drive and low gear for extra grip.'],
  ['E / 1–7', 'Do a single action or use the numbered controls at a stop.'],
  ['R', 'Recover in the centre of the trail and resupply for 20 seconds.'],
  ['B', 'Check supplies and trip stats.'],
  ['C / Drag', 'Change camera or look around. Double-click to reset the view.'],
  ['P', 'Open the frame map, find a detail in the film or match a camera.'],
  ['V / M', 'Switch between Drive and Replay or open the route map.'],
  ['Space / J K L', 'In Replay, play or pause with Space or K. Step five seconds with J or L.'],
  ['Esc / H', 'Pause the trip or view controls.'],
]
const names = {
  kit: 'Trip inventory',
  pause: 'Trip paused',
  controls: 'How to play',
  settings: 'Settings',
  scenery: 'Roadside scenery',
  restart: 'Start a new trip?',
  video: 'Video sync',
}

const touchHelp = (
  <p>
    On touch screens, hold the arrows to steer, accelerate and brake. Tap the gear indicator to shift. Drag the
    landscape to look around.
  </p>
)

export function TripMenu({
  driver,
  status,
  preference,
  change,
  retry,
  openFile,
  gridError,
  readAgain,
  plantError,
  retryPlants,
}: {
  driver: TripController
  status: RendererStatus
  preference: EnginePreference
  change: (p: EnginePreference) => void
  plantError: string
  retryPlants: () => void
  retry: () => void
  openFile: () => void
  gridError: string
  readAgain: () => void
}) {
  const ui = useAtomValue(hudAtom)
  const { panel, run, video } = ui
  if (!panel || panel === 'match' || panel === 'photos') return null
  const close = () => driver.panel(null)
  const toSettings = panel === 'controls' || panel === 'scenery'
  const backup = ui.practice ? 'Practice leaves your saved trip unchanged.' : 'This browser saves your trip as you go.'
  return (
    <DialogShell
      theme="dark"
      size="md"
      title={names[panel]}
      eyebrow="Michael Simulator"
      onClose={close}
      className="ms-menu"
      footer={
        <div className="flex w-full flex-wrap justify-end gap-2">
          {panel === 'restart' ? (
            <>
              <Button variant="ghost" onClick={close}>
                Cancel
              </Button>
              <Button variant="destructive" onClick={driver.restart}>
                Start new trip
              </Button>
            </>
          ) : (
            <>
              <Button variant="ghost" onClick={() => driver.panel(toSettings ? 'settings' : 'controls')}>
                {toSettings ? (
                  <>
                    <Settings2 />
                    Settings
                  </>
                ) : (
                  <>
                    <CircleHelp />
                    Controls
                  </>
                )}
              </Button>
              <Button className="ms-primary" onClick={close}>
                <Play />
                Resume
              </Button>
            </>
          )}
        </div>
      }
    >
      <div className="ms-menu-body">
        {panel === 'pause' && (
          <>
            <div className="ms-stat-row">
              <b>{stops[run.index].name}</b>
              <span>{rollTime(run.seconds)}</span>
            </div>
            <p>{ui.storage || backup}</p>
            <div className="ms-menu-grid">
              <Button variant="outline" onClick={() => driver.panel('kit')}>
                <Backpack />
                Inventory
              </Button>
              <Button variant="outline" onClick={() => driver.panel('settings')}>
                <Settings2 />
                Settings
              </Button>
              <Button variant="outline" onClick={() => driver.map(true)}>
                <MapIcon />
                Route map
              </Button>
              <Button variant="outline" onClick={() => driver.panel('video')}>
                <Clapperboard />
                Video sync
              </Button>
              {ui.practice && (
                <Button variant="outline" onClick={() => driver.driveMode(true)}>
                  <Tractor />
                  Saved trip
                </Button>
              )}
              <Button variant="ghost" onClick={() => driver.panel('restart')}>
                <RotateCcw />
                New trip
              </Button>
            </div>
            {!portable && <Link to="/dev">Back to the PGMaps dev library</Link>}
          </>
        )}
        {panel === 'restart' && (
          <p>
            This will replace the saved trip in this browser and put both mowers back in Carson City. Use Practice on
            the map to try another leg and keep your current save.
          </p>
        )}
        {panel === 'kit' && (
          <>
            <div className="ms-stat-row">
              <strong>{score(run).toLocaleString()} points</strong>
              <span>{rollTime(run.seconds)}</span>
            </div>
            <Meters ui={ui} detail />
            <div className="ms-stat-row">
              <span>{run.repairs} repairs</span>
              <span>{run.camps} camps</span>
              <span>{run.finds} finds</span>
              <span>{run.stumbles} setbacks</span>
            </div>
            <p>
              Roadside pickups · {run.pickups} (+{run.pickups * 25} points)
            </p>
            <h3>On the mower</h3>
            <div className="ms-items">
              {run.kit.map((i) => (
                <span key={i}>{supplies[i]}</span>
              ))}
            </div>
            <p>Steer through yellow markers to collect parts. Miss one and you can search for it at the next repair.</p>
            {jobFor(run.index)?.pickup && (
              <p>
                Part on this leg · <strong>{supplies[jobFor(run.index)!.pickup!]}</strong>
              </p>
            )}
            {!run.task && !run.finished && !ui.map && !ui.replay && (
              <Button
                variant="outline"
                onClick={() => {
                  close()
                  driver.returnToTrack()
                }}
              >
                Recover and resupply (+20 s)
              </Button>
            )}
            <p>{ui.storage || backup}</p>
          </>
        )}
        {panel === 'controls' && (
          <>
            <p>
              Take Michael’s modified riding mower from Carson City to Las Vegas. Collect tools, keep Ed moving and make
              camp. After Beatty, finish the ride alone.
            </p>
            {ui.touch && touchHelp}
            <div className="ms-key-list">
              {controls.map(([keys, action]) => (
                <div key={keys}>
                  <kbd>{keys}</kbd>
                  <span>{action}</span>
                </div>
              ))}
            </div>
            {!ui.touch && touchHelp}
            <p>
              Earn 100 points per repair, 75 per camp, 35 per find and 500 for finishing. Collect a part while driving
              for 25 extra points. Each setback costs 10 points. The game uses compressed distances and fictional repair
              choices. Real off-road travel and repairs need proper planning and equipment.
            </p>
            <p>
              Drag the film timeline to replay a scene. Open the map to inspect evidence for a stop, watch its film
              segment or practice a leg without changing your saved trip.
            </p>
          </>
        )}
        {panel === 'settings' && (
          <>
            <h3>Camera</h3>
            <SegmentedControl
              label="Camera"
              value={ui.camera}
              options={views.map((value) => ({ value, label: value }))}
              onChange={driver.camera}
              className="ms-options"
            />
            <CheckboxField
              label="Reduce motion"
              checked={ui.reduceMotion}
              onCheckedChange={driver.motion}
              description="Remove bumps, dust and camera easing."
            />
            <CheckboxField label="Show touch controls" checked={ui.touch} onCheckedChange={driver.touch} />
            <CheckboxField
              label="Sound"
              checked={ui.sound}
              onCheckedChange={driver.audio}
              description="Engine sound in Drive, linked video audio in Replay."
            />
            {!portable ? (
              <RendererChoiceField
                engines={MESH_OPTIONS}
                ownLabel={OWN_RENDERER}
                value={preference}
                onChange={change}
                note={status.name + ' · ' + (status.reason || 'Rendering the route')}
              />
            ) : (
              <p>Portable edition · {status.name} 3D</p>
            )}
            <Button variant="outline" onClick={() => driver.panel('scenery')}>
              <Trees />
              Scenery &amp; models
            </Button>
            {plantError && <p>TreeGen scenery is unavailable. Open Scenery &amp; models to try again.</p>}
            {gridError && (
              <Button variant="outline" onClick={readAgain}>
                Retry terrain
              </Button>
            )}
            {status.failure && (
              <Button variant="outline" onClick={retry}>
                Retry 3D
              </Button>
            )}
            <div className="ms-menu-grid">
              <Button variant="outline" onClick={() => driver.panel('video')}>
                <Clapperboard />
                Video sync
              </Button>
              <Button variant="outline" onClick={() => driver.panel('kit')}>
                <Backpack />
                Inventory
              </Button>
              <Button
                variant="ghost"
                onClick={() => {
                  driver.resetCamera()
                  close()
                }}
              >
                Reset camera
              </Button>
              <Button variant="ghost" onClick={() => driver.panel('restart')}>
                New trip
              </Button>
            </div>
            <p>{ui.storage || backup}</p>
            <p>
              Route reconstructed from the film and checked against{' '}
              <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
                © OpenStreetMap contributors
              </a>
              . Terrain from{' '}
              <a href="https://www.usgs.gov/3d-elevation-program" target="_blank" rel="noreferrer">
                USGS 3DEP
              </a>
              . The film’s 700-mile estimate includes unmapped travel. Locations and weather are approximations.
            </p>
          </>
        )}
        {panel === 'scenery' &&
          (plantError ? (
            <>
              <p>TreeGen scenery could not load. You can still drive the route.</p>
              <Button variant="outline" onClick={retryPlants}>
                Retry scenery
              </Button>
            </>
          ) : (
            <Scenery driver={driver} ui={ui} />
          ))}
        {panel === 'video' && (
          <>
            <p>
              Choose your local copy of <strong>Very Normal Video</strong> (41:05). Its playback clock will move the
              mower and the map in Replay. The file stays on your device and is unlinked when you leave this page.
            </p>
            {video && (
              <>
                <p className="ms-filename">{video}</p>
                <CheckboxField
                  label="Fit video length to the route"
                  checked={ui.scaleVideo}
                  onCheckedChange={driver.fit}
                  description="Leave off for the original cut. Fitting stretches time uniformly and cannot match missing scenes."
                />
                <CheckboxField label="Video sound" checked={ui.sound} onCheckedChange={driver.audio} />
                <CheckboxField
                  label="Follow the film’s camera"
                  checked={ui.filmCamera}
                  onCheckedChange={driver.filmCamera}
                  description="In Replay, shows the film beside the simulator from the same camera, for the shots matched to the ridges."
                />
              </>
            )}
            <div className="ms-menu-grid">
              <Button variant="outline" onClick={() => driver.frames()}>
                <MapIcon />
                Frame map
              </Button>
              <Button variant="outline" onClick={openFile}>
                <FileVideo2 />
                {video ? 'Change file' : 'Choose video'}
              </Button>
              {video && (
                <Button variant="ghost" onClick={driver.detach}>
                  Unlink video
                </Button>
              )}
            </div>
            <p>
              Without a file you can play the same timeline from the timestamps, including the mining-town cuts and the
              return to Beatty.
            </p>
            <a
              href={'https://www.youtube.com/watch?v=Dcfc4CezDy0&t=' + Math.floor(ui.time) + 's'}
              rel="noreferrer"
              target="_blank"
            >
              Open this moment on YouTube ↗
            </a>
          </>
        )}
      </div>
    </DialogShell>
  )
}
