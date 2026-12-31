import { useState } from 'react'
import { useAtom, useAtomValue } from '@effect/atom-react'
import { Atom } from 'effect/reactivity'
import { Boxes, Download, Save } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { CheckboxField, SelectField } from '@/components/ui/form-field'
import { InlineAlert, SidebarSection } from '@/components/ui/map-panels'
import { SaveAsButton } from '@/components/ui/save-as-button'
import { downloadBlob } from '@/lib/download'
import { formatNumber } from '@/lib/format'
import { saveFilePickerSupported } from '@/lib/saveFile'
import { failureText, settledSuccess } from '@/lib/state/results'
import { useOwnedRun } from '@/lib/state/web/hooks'
import type { WorkflowPanelProps } from '../WorkflowPanel'
import { useLidarTerrain3d } from '../lidarFrame'
import { cityJsonUrl } from '../useWorkflowData'
import {
  roofGlbAtom,
  roofTilesAtom,
  roofTilesVisibleAtom,
  roofTileStatusAtom,
  roofZipName,
  ZIP_TYPE,
} from '../state/web/roofs'
import { roofRequest, ROOF_ORIGIN, TILE_PLACEMENT } from './roofRequest'

export function RoofExports({ props }: { props: WorkflowPanelProps }) {
  const { model, data, onRoofPreview } = props
  const [scope, setScope] = useState('selected')
  const [glb, write] = useOwnedRun(roofGlbAtom)
  const [tiles, prepare] = useAtom(roofTilesAtom)
  const [visible, show] = useAtom(roofTilesVisibleAtom)
  const [status, setStatus] = useAtom(roofTileStatusAtom)
  const [raised, setRaised] = useLidarTerrain3d()
  const product = settledSuccess(tiles),
    download = settledSuccess(glb)
  const glbError = failureText(glb, 'The GLB could not be built.')
  const tileError = failureText(tiles, 'The tiles could not be built.') ?? status.error
  if (!data || !model) return null
  const selected = scope === 'selected' ? model.id : undefined
  const request = (saveAs: boolean) =>
    write({ request: roofRequest(data.models, 'glb', selected), url: cityJsonUrl, saveAs })
  const preview = (on: boolean) => {
    if (on) onRoofPreview?.()
    show(on)
  }
  const build = () => {
    setStatus({ loaded: 0 })
    prepare({ request: roofRequest(data.models, 'tiles'), url: cityJsonUrl })
    preview(true)
  }
  const zip = () => new Blob([product!.archive as BlobPart], { type: ZIP_TYPE.mime })
  return (
    <SidebarSection title="3D models" subtitle="Unverified LoD2.2 roof candidates">
      <div className="space-y-3 text-xs leading-5">
        <SelectField
          label="Blender export"
          value={scope}
          disabled={glb.waiting}
          onChange={(e) => setScope(e.target.value)}
        >
          <option value="selected">Selected patch · {model.id}</option>
          <option value="all">All {formatNumber(data.models.records.length)} patches</option>
        </SelectField>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={glb.waiting} onClick={() => request(false)}>
            <Download aria-hidden="true" />
            Download GLB
          </Button>
          {saveFilePickerSupported() && (
            <Button variant="outline" size="sm" disabled={glb.waiting} onClick={() => request(true)}>
              <Save aria-hidden="true" />
              Save as…
            </Button>
          )}
          {glb.waiting && (
            <Button size="sm" variant="ghost" onClick={() => write(Atom.Reset)}>
              Cancel
            </Button>
          )}
        </div>
        {glb.waiting && <InlineAlert loading>Checking CityJSON and building the model…</InlineAlert>}
        {glbError && <InlineAlert tone="error">{glbError}</InlineAlert>}
        {download && download.outcome !== 'cancelled' && (
          <p role="status" className="break-all">
            {download.outcome === 'saved' ? 'Saved' : 'Downloaded'} {download.fileName}
          </p>
        )}
        <p className="text-muted-foreground">
          Import as glTF 2.0 in Blender. Both GLB files store the same local origin at{' '}
          {formatNumber(ROOF_ORIGIN.easting)} m E, {formatNumber(ROOF_ORIGIN.northing)} m N (EPSG:{ROOF_ORIGIN.epsg}),{' '}
          {ROOF_ORIGIN.elevation} m above CGVD2013.
        </p>
        <div className="space-y-2 border-t pt-3">
          {!product && !tiles.waiting && (
            <Button variant="outline" size="sm" onClick={build}>
              <Boxes aria-hidden="true" />
              Preview 3D Tiles
            </Button>
          )}
          {tiles.waiting && (
            <div className="flex items-center gap-2">
              <InlineAlert loading>Building 3D Tiles…</InlineAlert>
              <Button size="sm" variant="ghost" onClick={() => prepare(Atom.Reset)}>
                Cancel
              </Button>
            </div>
          )}
          {product && (
            <>
              <CheckboxField label="Show all patches as 3D Tiles" checked={visible} onCheckedChange={preview} />
              <p role="status" className="text-muted-foreground">
                {formatNumber(product.count)} patches · {formatNumber(product.triangles)} triangles · {status.loaded} of{' '}
                {product.tileset.root.children.length} tiles viewed
              </p>
              {visible && raised && (
                <Button size="sm" variant="outline" onClick={() => setRaised(false)}>
                  Use a flat map for the preview
                </Button>
              )}
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={() => downloadBlob(zip(), roofZipName)}>
                  <Download aria-hidden="true" />
                  Download tiles ZIP
                </Button>
                <SaveAsButton size="sm" suggestedName={roofZipName} fileType={ZIP_TYPE} content={zip} />
              </div>
            </>
          )}
          {tileError && (
            <InlineAlert tone="error">
              {tileError}{' '}
              {product && (
                <Button variant="outline" size="sm" onClick={build}>
                  Retry
                </Button>
              )}
            </InlineAlert>
          )}
          <p className="text-muted-foreground">
            The 3D Tiles pilot builds a local tileset and loads tiles in view. {TILE_PLACEMENT}
          </p>
        </div>
      </div>
    </SidebarSection>
  )
}

/** The single mesh can be restored without changing the selection or the review ledger. */
export function SelectedRoofSwitch({ props }: { props: WorkflowPanelProps }) {
  const product = settledSuccess(useAtomValue(roofTilesAtom))
  const [showTiles, setShowTiles] = useAtom(roofTilesVisibleAtom)
  const [raised] = useLidarTerrain3d()
  const showingTiles = !!product && showTiles && !raised
  return (
    <CheckboxField
      label="Show selected LoD2.2 mesh"
      checked={!showingTiles && props.meshVisible}
      onCheckedChange={(shown) => {
        if (shown) setShowTiles(false)
        props.onMeshVisible(shown)
      }}
    />
  )
}
