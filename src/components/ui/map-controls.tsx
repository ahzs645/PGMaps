import { isValidElement, type ComponentProps, type ReactNode } from 'react'
import { MapControls as ToolkitControls, DEFAULT_MAP_CONTROLS } from '@pgmaps/geo-toolkit/map/map-controls'
import { useMap } from './map-context'
import { MapControlLayout, useComparisonLayout } from './map-control-layout'
import { cn } from '@/lib/utils'

export * from '@pgmaps/geo-toolkit/map/map-controls'
export { MapScaleBar } from './map-scale-bar'

type ControlsProps = ComponentProps<typeof ToolkitControls> & {
  /** One shared toolbar drives several panes whose own controls are off. */
  comparison?: boolean
}

/** Keep the toolkit's actions, placement and compass gestures for every stack. */
export function MapControls({ className, comparison, ...props }: ControlsProps) {
  const { map } = useMap()
  const multipleVisible = useComparisonLayout(map?.getContainer() ?? null)
  const comparing = comparison ?? multipleVisible
  return (
    <MapControlLayout value={comparing}>
      <ToolkitControls
        {...props}
        className={cn('map-pane-controls', comparing && 'map-pane-controls--comparison', className)}
      />
    </MapControlLayout>
  )
}

/** Both toolkit presets are elements. Adapt them before the notebook combines
 * the page's controls with its own. Preserve null (a deliberately bare map). */
export function appMapControls(controls: ReactNode = DEFAULT_MAP_CONTROLS) {
  return isValidElement<ControlsProps>(controls) && controls.type === ToolkitControls ? (
    <MapControls {...controls.props} />
  ) : (
    controls
  )
}
