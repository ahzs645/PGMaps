/**
 * Timber volume (`/dev/forestry/timber-volume`): for any area, which sources can estimate its timber
 * volume, the estimate from each with its definition and support beside it, the best available one
 * and why, and a volume-per-hectare map of the view. Built on the shared workspace kit, in the road
 * designer's Ribbon and Guided interfaces. Guide: `docs/forestry-timber-volume.md`.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { strToU8, zipSync } from 'fflate'
import { ForestryBackLink } from '@/components/dev/ForestryBackLink'
import { PlanBlockOffer, usePlanBlock, usePlanBlockRequested } from '@/components/forestry/PlanBlockOffer'
import exampleUrl from '../dev-lidar/volume/vri.generated.json?url'
import { takeHandedArea } from '@/components/forestry-volume/handoff'
import { StepWorkspace, useStepWorkspace } from '@/components/interfaces/StepWorkspace'
import type { Opened } from '@/components/interfaces/stepTool'
import { workspaceNotice } from '@/components/interfaces/WorkspaceNotice'
import { StyledSelect } from '@/components/ui/form-field'
import { useMapSketch } from '@/components/ui/map-sketch'
import { TilePane } from '@/components/ui/tiled-workspace'
import { joinShapes, type Shape } from '@/lib/geo/albersOverlay'
import { sketchPolygon } from '@/lib/geo/mapSketch'
import { shapeSignature } from '@/lib/geo/shapeSignature'
import type { VriUtilizationRule } from '@/lib/forestry/vriVolume'
import { saveFileAs } from '@/lib/saveFile'
import {
  estimatesCsv,
  fieldPlotsCsv,
  fieldTreesCsv,
  piecesGeoJson,
  volumePlanSummary,
  volumeReadme,
} from './exportFiles'
import type { VolumeCommand } from './interface/commands'
import { VOLUME_TOOL } from './interface/layouts'
import { EstimatesPane, MethodsPane } from './Panes'
import { AreaStep, SettingsStep, SourcesStep, UTILIZATION_OPTIONS } from './Steps'
import { useTimberVolume } from './useTimberVolume'
import { timberVolumeBindings } from './state/web'
import { ToolState } from '@/lib/state/web/ToolState'
import { HEAT_MAP_MIN_ZOOM, VolumeMap, type Fit, type HeatMapStatus } from './VolumeMap'

type ToolProps = Opened<typeof VOLUME_TOOL>

/** The tool's lazy entry: its reads' registry (`docs/state-atoms.md`, **Registries**) round the page. */
export default function TimberVolumeTool(props: ToolProps) {
  return (
    <ToolState initialValues={timberVolumeBindings}>
      <TimberVolumePage {...props} />
    </ToolState>
  )
}

function TimberVolumePage(props: ToolProps) {
  const workspace = useStepWorkspace(VOLUME_TOOL, props)
  const state = useTimberVolume()
  const fromPlan = usePlanBlockRequested()
  const planBlock = usePlanBlock()
  const [heatMap, setHeatMap] = useState(true)
  const [heat, setHeat] = useState<HeatMapStatus | null>(null)
  const [mapShows, setMapShows] = useState('vri')
  const [fit, setFit] = useState<Fit>({ key: 0, asked: false })
  const frameAreas = (asked: boolean) => setFit((f) => ({ key: f.key + 1, asked }))
  const viewRef = useRef<(() => [number, number, number, number] | null) | null>(null)
  const onHeatStatus = useCallback((s: HeatMapStatus) => setHeat(s), [])

  // --- Drawing ----------------------------------------------------------------------------------------
  const sketch = useMapSketch()
  const [drawing, setDrawing] = useState(false)
  const toggleDrawing = () => {
    if (drawing) {
      setDrawing(false)
      if (sketch.canFinish) sketch.finish()
      else sketch.clear()
      return
    }
    setDrawing(true)
    workspace.clearView()
    sketch.start('polygon')
  }
  useEffect(() => {
    if (sketch.state.mode !== 'complete' || !drawing) return
    const geometry = sketchPolygon(sketch.state.points)
    sketch.clear()
    setDrawing(false)
    if (geometry) state.addArea(geometry)
    // Commit once, when the sketch completes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sketch.state.mode])

  const useView = () => {
    const b = viewRef.current?.()
    if (!b) return
    const [w, s, e, n] = b
    state.addArea(
      {
        type: 'Polygon',
        coordinates: [
          [
            [w, s],
            [e, s],
            [e, n],
            [w, n],
            [w, s],
          ],
        ],
      },
      'Map view',
    )
  }
  const loadExample = async () => {
    // Fetched, never imported: the snapshot is too large to bundle or type as a JSON module.
    const saved = (await fetch(exampleUrl).then((r) => {
      if (!r.ok) throw Error('The 093G086 example could not be loaded.')
      return r.json()
    })) as { stands: { features: { geometry: GeoJSON.Geometry }[] } }
    state.addArea(joinShapes(saved.stands.features.map((f) => f.geometry as Shape)), '093G086 LiDAR volume example')
    frameAreas(true)
  }
  // An area handed from another map's *Timber volume of an area* tool, taken once.
  useEffect(() => {
    if (fromPlan) return
    const handed = takeHandedArea()
    if (handed) state.addArea(handed.shape, handed.name)
    // Once, on opening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  // A new area is framed once it arrives.
  const areaCount = state.areas.length
  useEffect(() => {
    if (areaCount) frameAreas(false)
  }, [areaCount])
  const opensOn = planBlock?.geometry
  useEffect(() => {
    if (opensOn && !areaCount) frameAreas(false)
    // Once the plan's block is read. After that the areas are framed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opensOn])

  const exportZip = () => {
    if (!state.area) return state.setNotice({ text: 'Choose an area first.', error: true })
    const area = state.area
    void saveFileAs({
      suggestedName: `timber-volume_${area.name.replace(/[^A-Za-z0-9_-]+/g, '-').slice(0, 50)}`,
      type: { mime: 'application/zip', extension: 'zip', description: 'ZIP archive' },
      rememberFolderAs: 'pgmaps-timber-volume',
      content: () =>
        new Blob(
          [
            zipSync({
              'estimates.csv': strToU8(estimatesCsv(area.name, state.estimates)),
              'vri-pieces.geojson': strToU8(piecesGeoJson(state.vriPieces)),
              'README.txt': strToU8(volumeReadme(area.name, state.estimates, state.best)),
              ...(state.fieldCompiled
                ? {
                    'field-trees.csv': strToU8(fieldTreesCsv(state.fieldCompiled.trees)),
                    'field-plots.csv': strToU8(fieldPlotsCsv(state.fieldCompiled.plots)),
                  }
                : {}),
            }),
          ],
          { type: 'application/zip' },
        ),
    }).then(
      (r) =>
        r.outcome !== 'cancelled' &&
        state.setNotice({ text: `${r.outcome === 'saved' ? 'Saved' : 'Downloaded'} ${r.fileName}.` }),
      (e) => state.setNotice({ text: e instanceof Error ? e.message : 'The export failed.', error: true }),
    )
  }

  // --- Interface ------------------------------------------------------------------------------------
  const fileInput = useRef<HTMLInputElement>(null)
  function runCommand(id: VolumeCommand) {
    switch (id) {
      case 'importFiles':
        return fileInput.current?.click()
      case 'drawArea':
        workspace.showStep('area', { reveal: false })
        return toggleDrawing()
      case 'clearAreas':
        return state.clearAreas()
      case 'heatMap':
        return setHeatMap(!heatMap)
      case 'fitArea':
        return frameAreas(true)
      case 'export':
        return exportZip()
    }
  }
  // --- Views ------------------------------------------------------------------------------------------
  const heatNote =
    heatMap && heat
      ? heat.belowMinZoom
        ? `Zoom in to level ${HEAT_MAP_MIN_ZOOM} for the volume heat map.`
        : heat.error
          ? `Heat map: ${heat.error}`
          : heat.loading
            ? 'Reading inventory stands for the view…'
            : heat.truncated
              ? `Heat map: the first ${heat.stands.toLocaleString()} stands of the view; zoom in for the rest.`
              : null
      : null
  const panes = {
    map: (
      <TilePane title="Volume map · m³/ha">
        {() => (
          <div className="relative min-h-0 flex-1 overflow-hidden rounded-md">
            <VolumeMap
              state={state}
              sketch={sketch}
              heatMap={heatMap}
              onHeatStatus={onHeatStatus}
              mapShows={mapShows}
              onMapShows={setMapShows}
              fit={fit}
              viewRef={viewRef}
              around={planBlock?.geometry}
            />
            {heatNote && (
              <p
                role="status"
                className="pointer-events-none absolute bottom-2 left-2 z-10 max-w-[70%] rounded-md bg-background/90 px-2 py-1 text-2xs shadow-sm"
              >
                {heatNote}
              </p>
            )}
          </div>
        )}
      </TilePane>
    ),
    results: <TilePane title="Estimates">{() => <EstimatesPane state={state} />}</TilePane>,
    methods: <TilePane title="Methods for this area">{() => <MethodsPane state={state} />}</TilePane>,
  }
  return (
    <StepWorkspace
      state={workspace}
      back={<ForestryBackLink />}
      place={state.area?.name ?? (state.areas.length > 1 ? `${state.areas.length} areas` : undefined)}
      status={
        state.best ? `Best available: ${state.best.estimate.label}` : state.area ? 'See estimates' : 'No area chosen'
      }
      notice={workspaceNotice(state.notice, { dismiss: () => state.setNotice(null) })}
      states={{
        drawArea: { pressed: drawing, label: drawing ? 'Finish area' : undefined },
        clearAreas: { disabled: !state.areas.length, reason: 'There are no areas yet.' },
        heatMap: { pressed: heatMap },
        fitArea: { disabled: !state.areas.length, reason: 'There are no areas to frame yet.' },
        export: { disabled: !state.estimates.length, reason: 'Choose an area with an estimate first.' },
      }}
      presentations={{
        importFiles: { captionFrom: 'lg', shortLabel: 'Import' },
        heatMap: { captionFrom: 'xl', shortLabel: 'Heat map' },
        export: { captionFrom: 'lg', emphasis: 'primary' },
      }}
      widgets={{
        areaPicker: (
          <StyledSelect
            aria-label="Area"
            className="h-7 w-48 text-xs"
            value={state.selected ?? ''}
            onValueChange={(id) => state.setSelected(id || null)}
            options={[
              ...(state.areas.length ? [] : [{ value: '', label: 'No area yet' }]),
              ...(state.areas.length > 1 ? [{ value: 'all', label: `All ${state.areas.length} areas` }] : []),
              ...state.areas.map((a) => ({ value: a.id, label: a.name })),
            ]}
          />
        ),
        utilizationPicker: (
          <StyledSelect
            aria-label="Utilization"
            className="h-7 w-44 text-xs"
            value={String(state.rules.utilization)}
            onValueChange={(v) =>
              state.setRules((r) => ({
                ...r,
                utilization: (v === 'species' ? 'species' : Number(v)) as VriUtilizationRule,
              }))
            }
            options={UTILIZATION_OPTIONS}
          />
        ),
      }}
      onCommand={runCommand}
      steps={{
        area: (
          <AreaStep
            state={state}
            drawing={drawing}
            onDraw={toggleDrawing}
            onUseView={useView}
            onExample={() =>
              loadExample().catch((e) =>
                state.setNotice({
                  text: e instanceof Error ? e.message : 'The example could not be loaded.',
                  error: true,
                }),
              )
            }
          />
        ),
        sources: <SourcesStep state={state} />,
        settings: <SettingsStep state={state} />,
      }}
      stepStatus={{
        area: state.areas.length ? 'done' : 'todo',
        sources: state.estimates.length ? 'done' : 'todo',
      }}
      views={panes}
      sheet={{
        snapTo: drawing || state.area?.planFootprint ? 'collapsed' : 'full',
        snapKey: drawing ? 'drawing' : 'steps',
      }}
      offer={
        <PlanBlockOffer
          action="Estimate volume"
          automatic
          detail="This sends the boundary to DataBC for inventory and, when enabled, requests biomass tiles for the area."
          onUse={(block) => {
            if (drawing) throw Error('Finish or cancel the drawing before adding the block.')
            const key = shapeSignature(block.geometry)
            const existing = state.areas.find((a) => a.planFootprint === key)
            if (existing) state.setSelected(existing.id)
            else state.addArea(block.geometry, block.name, key)
            workspace.setPhonePane('results')
          }}
          applied={(block) => state.area?.planFootprint === shapeSignature(block.geometry)}
          result={() => (state.bestSettled ? volumePlanSummary(state.best) : null)}
        />
      }
    >
      <input
        ref={fileInput}
        type="file"
        multiple
        hidden
        aria-label="Import blocks or volume files"
        onChange={(e) => {
          const files = [...(e.target.files ?? [])]
          e.target.value = ''
          if (files.length) void state.importFiles(files)
        }}
      />
    </StepWorkspace>
  )
}
