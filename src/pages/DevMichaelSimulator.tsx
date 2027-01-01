import { FilmCamera } from './dev-michael-simulator/FilmCamera'
import { filmBindings } from './dev-michael-simulator/state/web/film'
import { FramePanels } from './dev-michael-simulator/FramePanels'
import { photoBindings } from './dev-michael-simulator/state/web/atlas'
import { portable } from './dev-michael-simulator/portable'
import { drylandBankAtom, drylandPathAtom } from '@/lib/trees/state/dryland'
import vegetation from '@/lib/trees/dryland.generated.json.gz?url'
import { useState } from 'react'
import { useAtomValue } from '@effect/atom-react'
import { useStoredEnginePreference } from '@/components/ui/renderer-choice'
import { atomStore } from '@/lib/state/atomStore'
import { useRead } from '@/lib/state/web/hooks'
import { ToolState, useToolRegistry } from '@/lib/state/web/ToolState'
import { MESH_ENGINES } from '@/lib/engines/meshPlayback'
import { TripController } from './dev-michael-simulator/controller'
import { Dashboard, Header } from './dev-michael-simulator/Dashboard'
import { gridAtom, gridReaderAtom, hudAtom, type Hud } from './dev-michael-simulator/state/trip'
import { readTerrain } from './dev-michael-simulator/relief'
import { TripScene } from './dev-michael-simulator/TripScene'
import { TripMenu } from './dev-michael-simulator/TripMenu'
import { Clip, FilePicker, Timeline, useLinkedVideo } from './dev-michael-simulator/Timeline'
import type { RendererStatus } from './dev-michael-simulator/scene/view'
import './dev-michael-simulator/simulator.css'

import RouteView from './dev-michael-simulator/RouteView'
const initialValues = () =>
  [...photoBindings(), ...filmBindings, [gridReaderAtom, { read: readTerrain }], [drylandPathAtom, vegetation]] as const
const displayMap = (state: Hud) => state.map
const sideBySide = (state: Hud) => state.filmCamera && state.replay && !state.map && !!state.mediaURL

function Game() {
  const registry = useToolRegistry()
  const [driver] = useState(() => new TripController(atomStore(registry, hudAtom)))
  const [status, setStatus] = useState<RendererStatus>({ name: 'PGMaps', reason: null })
  const [retry, refresh] = useState(0)
  const [preference, change] = useStoredEnginePreference('pgmaps-michael-renderer', MESH_ENGINES)
  const file = useLinkedVideo(driver)
  const { data, error, loading, retry: readAgain } = useRead(gridAtom)
  const plants = useRead(drylandBankAtom)
  const grid = data ?? null
  const showMap = useAtomValue(hudAtom, displayMap)
  const beside = useAtomValue(hudAtom, sideBySide)
  return (
    <div
      className="michael dark"
      data-mode={showMap ? 'map' : 'scene'}
      data-beside={beside || undefined}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) e.preventDefault()
      }}
      onDrop={(e) => {
        if (!e.dataTransfer.files.length) return
        e.preventDefault()
        const video = e.dataTransfer.files[0]
        if (video.type.startsWith('video/')) driver.attach(video)
      }}
    >
      <Header driver={driver} />
      <div className="ms-window">
        <TripScene
          driver={driver}
          grid={grid}
          plants={plants.data ?? null}
          loading={loading || plants.loading}
          report={setStatus}
          retry={retry}
          preference={portable ? 'own' : preference}
        />
        <Dashboard driver={driver} grid={grid} status={status} />
        {showMap && <RouteView driver={driver} grid={grid} />}
        <Clip video={file.video} driver={driver} />
        <FilmCamera driver={driver} grid={grid} />
      </div>
      <Timeline driver={driver} openFile={file.openFile} />
      <FilePicker input={file.input} driver={driver} />
      <FramePanels
        driver={driver}
        grid={grid}
        plants={plants.data ?? null}
        openFile={file.openFile}
        video={file.video}
      />
      <TripMenu
        driver={driver}
        openFile={file.openFile}
        status={status}
        preference={preference}
        change={change}
        retry={() => refresh((r) => r + 1)}
        gridError={error}
        readAgain={readAgain}
        plantError={plants.error}
        retryPlants={plants.retry}
      />
    </div>
  )
}

export default function DevMichaelSimulator() {
  const [initial] = useState(initialValues)
  return (
    <ToolState initialValues={initial}>
      <Game />
    </ToolState>
  )
}
