import { useContext } from 'react'
import { useWorkspace, WorkspaceProvider } from '@pgmaps/geo-toolkit/workspace/workspace-context'
// Application adapter: the map follows the app's colour scheme (`@/lib/theme/ThemeProvider`).
import { forwardRef } from 'react'
import { useTheme } from '@/lib/theme/ThemeProvider'
import { usePaneResizing } from './pane-resize'
import { MapEssentials, resolveMapEssentials, type MapEssentialsOptions } from './map-essentials'
import { MapExtras } from './map-extras'
import { MapNarrowAttribution } from './map-narrow-attribution'
import { Map as ToolkitMap, type MapProps as ToolkitMapProps, type MapRef } from '@pgmaps/geo-toolkit/map/map'
import { appMapControls } from './map-controls'
import { MapCarrier, type SharedMapOptions } from './map-carrier'
export * from '@pgmaps/geo-toolkit/map/map'
export { MapControls } from './map-controls'
export { MapScaleBar } from './map-scale-bar'

export type MapProps = ToolkitMapProps & {
  /**
   * Let a workspace that carries one map between its tools stand in for this one (`map-carrier.ts`). Without
   * such a workspace it changes nothing. A shared map takes no `ref`, `viewport` or
   * `onMoveEnd`: read the map from its context or `onMapCreate` instead.
   */
  shared?: SharedMapOptions
  /**
   * The right-click menu, status bar and camera keys every map gets (`map-essentials.tsx`).
   * `false` leaves them all out; an object switches single parts off. A map with
   * `controls={null}` goes without unless this is given.
   */
  essentials?: MapEssentialsOptions | boolean
}

export const Map = forwardRef<MapRef, MapProps>(function Map({ essentials, shared, ...props }, ref) {
  const { resolvedTheme, forcedTheme } = useTheme()
  const theme = props.theme ?? ((forcedTheme ?? resolvedTheme) === 'dark' ? 'dark' : 'light')
  const extras = useContext(MapExtras)
  const workspace = useWorkspace()
  const carry = useContext(MapCarrier)
  const resizing = usePaneResizing()
  const parts = resolveMapEssentials(essentials, props.controls)
  const controls = appMapControls(props.controls)
  const settings: ToolkitMapProps = {
    ...props,
    controls: parts && extras ? null : controls,
    styles: props.styles ?? (parts ? extras?.streetStyles : undefined),
    deferResize: props.deferResize ?? resizing,
    theme: props.theme ?? (parts && extras ? extras.mapTheme : theme),
    children: (
      <>
        {props.children}
        <MapNarrowAttribution />
        {parts && <MapEssentials {...parts} controls={controls} />}
      </>
    ),
  }
  const content = shared && carry ? carry({ ...settings, shared }) : <ToolkitMap {...settings} ref={ref} />
  return workspace ? (
    content
  ) : (
    <WorkspaceProvider
      eventTarget={typeof window === 'undefined' ? undefined : window}
      placement="viewport"
      responsive="viewport"
      theme={theme}
    >
      {content}
    </WorkspaceProvider>
  )
})
