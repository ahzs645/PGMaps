import { Layers } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { InfoTip } from '@/components/ui/info-tip'
import { SidebarSection } from '@/components/ui/map-panels'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { useLidarLayersPaneOpen } from '../lidarFrame'
import type { LidarController } from '../useLidarWorkspace'
import { standLayerGroups } from './layerGroups'
import { STAND_PLOTS } from './plots'

/** What is on the map now, and the way to the Layers list, which is where layers are switched. */
export function StandLayersSection({ controller }: { controller: LidarController }) {
  const [open, setOpen] = useLidarLayersPaneOpen()
  const shown = standLayerGroups(controller)
    .flatMap((group) => group.layers)
    .filter((layer) => layer.visible)
  return (
    <SidebarSection
      title="Layers on the map"
      actions={
        <InfoTip label="About the layers">
          A layer turned on in the list stays on when you change the view. A view’s own analysis comes on with it.
        </InfoTip>
      }
    >
      <p className="text-xs leading-5 text-muted-foreground">
        {shown.length ? shown.map((layer) => layer.name).join(' · ') : 'Only the basemap.'}
      </p>
      <Button
        className="mt-2 w-full"
        size="sm"
        variant="outline"
        aria-pressed={open}
        onClick={() => {
          setOpen(!open)
          if (!open) controller.closeOnMobile()
        }}
      >
        <Layers aria-hidden="true" />
        {open ? 'Close the layers list' : 'Choose layers'}
      </Button>
      {controller.trees && (
        <NumericRangeField
          className="mt-3 text-xs"
          label="Show crown candidates ≥"
          unit="m"
          min={5}
          max={40}
          step={1}
          value={controller.minTreeHeight}
          onChange={controller.setMinTreeHeight}
        />
      )}
    </SidebarSection>
  )
}

/** The plots as buttons, for the keyboard and for finding them without hunting the map. */
export function StandPlotsSection({ openPlot }: { openPlot: (id: string) => void }) {
  return (
    <SidebarSection
      title="Open a plot in 3D"
      actions={
        <InfoTip label="About the plots">
          Seven plots of 50 m, outlined in orange on the map, with their points ready for the 3D explorer. The
          explorer’s Stand map button brings you back to this view.
        </InfoTip>
      }
    >
      <div className="flex flex-wrap gap-2">
        {STAND_PLOTS.map((plot) => (
          <Button
            key={plot.id}
            variant="outline"
            size="sm"
            onClick={() => openPlot(plot.id)}
            title={`${plot.returns.toLocaleString('en-CA')} returns`}
          >
            {plot.id}
          </Button>
        ))}
      </div>
    </SidebarSection>
  )
}
