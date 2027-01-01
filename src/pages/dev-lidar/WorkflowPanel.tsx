import { SelectField } from '@/components/ui/form-field'
import { Button } from '@/components/ui/button'
import { InlineAlert, SidebarSection } from '@/components/ui/map-panels'
import { useRef } from 'react'
import { CanopyHeatmapPanel } from './CanopyHeatmapPanel'
import { ForestryPanel } from './ForestryPanel'
import { ScreeningPanel } from './ScreeningPanel'
import { SpeciesPanel } from './SpeciesPanel'
import { TreeIsolationPanel, type TreePanelData } from './TreeIsolationPanel'
import { WorkflowDownloads } from './WorkflowDownloads'
import { RoofExports } from './buildings/RoofExports'
import {
  ANALYSIS_MODES,
  type AnalysisMode,
  type BuildingModel,
  type ModelData,
  type WorkflowData,
  type WorkflowFeature,
  type WorkflowOptions,
} from './analysisWorkflows'
import { isHeatmapMode, type CanopyHeatmaps } from './canopyHeatmaps'
import { isForestMode, type ForestData, type ForestProperties } from './forestry'
import { isSpeciesMode, type SpeciesContext, type SpeciesData } from './species'
import type { CrownFeature } from './treeIsolation'

export interface WorkflowPanelProps {
  allowedModes?: AnalysisMode[]
  treeProduct?: TreePanelData
  selectedCrown?: CrownFeature | null
  onIsolateTree?: () => void
  onAllTrees?: () => void
  data: {
    workflows: WorkflowData
    models: ModelData
    forestry: ForestData
    heatmaps: CanopyHeatmaps
    species: SpeciesData
    speciesContext: SpeciesContext
  } | null
  error: string
  retry: () => void
  options: WorkflowOptions
  features: WorkflowFeature[]
  selected: WorkflowFeature | null
  model: BuildingModel | null
  meshVisible: boolean
  onMeshVisible: (visible: boolean) => void
  onRoofPreview?: () => void
  onMode: (mode: AnalysisMode) => void
  onOptions: (options: Partial<WorkflowOptions>) => void
  onSelect: (id: string) => void
  onPoints: () => void
  onForestPoints: (plot: ForestProperties) => void
}
export function WorkflowPanel(props: WorkflowPanelProps) {
  const { data, options, features, selected } = props
  const modes = props.allowedModes
    ? props.allowedModes.map((id) => ANALYSIS_MODES.find((m) => m.id === id)!).filter(Boolean)
    : ANALYSIS_MODES
  const root = useRef<HTMLDivElement>(null)
  const choose = (id: string) => {
    props.onSelect(id)
    root.current?.closest<HTMLElement>('[data-map-sidebar-scroll]')?.scrollTo({ top: 0 })
  }
  return (
    <div ref={root}>
      <SidebarSection title="Workspace analysis" subtitle="Processed from your tile · selectable parameters">
        <SelectField
          aria-label="LiDAR workflow"
          label="LiDAR workflow"
          hideLabel
          value={options.mode ?? ''}
          onChange={(event) => props.onMode(event.target.value as AnalysisMode)}
          description="The map shows the selected workflow. Layers you turned on yourself stay."
        >
          <option value="" disabled>
            Choose an analysis…
          </option>
          {modes.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
            </option>
          ))}
        </SelectField>
        {!data &&
          options.mode !== 'trees' &&
          (props.error ? (
            <InlineAlert tone="error" className="mt-3">
              {props.error}
            </InlineAlert>
          ) : (
            <InlineAlert loading className="mt-3">
              Loading and checking workflow products…
            </InlineAlert>
          ))}
        {props.error && (
          <Button size="sm" variant="outline" className="mt-2" onClick={props.retry}>
            Retry
          </Button>
        )}
      </SidebarSection>
      {options.mode === 'trees' && props.treeProduct && (
        <TreeIsolationPanel
          product={props.treeProduct}
          options={options}
          features={features}
          selected={props.selectedCrown ?? null}
          onOptions={props.onOptions}
          onSelect={choose}
          onIsolate={props.onIsolateTree!}
          onAll={props.onAllTrees!}
        />
      )}
      {data && isSpeciesMode(options.mode) && (
        <SpeciesPanel
          data={data.species}
          forest={data.forestry}
          context={data.speciesContext}
          features={features}
          onOptions={props.onOptions}
          onPoints={props.onForestPoints}
          options={options}
          selectedId={selected?.properties.id ?? null}
          onMode={props.onMode}
          onSelect={choose}
        />
      )}
      {data && isHeatmapMode(options.mode) && (
        <CanopyHeatmapPanel data={data.heatmaps} options={options} onOptions={props.onOptions} onMode={props.onMode} />
      )}
      {data && isForestMode(options.mode) && (
        <ForestryPanel
          data={data.forestry}
          options={options}
          features={features}
          selectedId={selected?.properties.id ?? null}
          onOptions={props.onOptions}
          onSelect={choose}
          onPoints={props.onForestPoints}
        />
      )}
      {data && options.mode === 'models' && <RoofExports key={data.models.cityjson_sha256} props={props} />}
      <ScreeningPanel props={props} choose={choose} />
      {data && options.mode !== 'trees' && <WorkflowDownloads mode={options.mode} />}
    </div>
  )
}
