import { useContext } from 'react'
import { useWorkspace, WorkspaceProvider } from '@pgmaps/geo-toolkit/workspace/workspace-context'
// Geographic and theme defaults are application configuration.
import { useTheme } from '@/lib/theme/ThemeProvider'
import {
  PersistentMapProvider as ToolkitPersistentMapProvider,
  SharedMap as ToolkitSharedMap,
  type PersistentMapProviderProps,
  type SharedMapProps,
} from '@pgmaps/geo-toolkit/map/persistent-map'
import { PG_CENTER, PG_DEFAULT_ZOOM } from './map-styles'
import { MapEssentials, resolveMapEssentials, type MapEssentialsOptions } from './map-essentials'
import { MapExtras } from './map-extras'
import { MapNarrowAttribution } from './map-narrow-attribution'
import { appMapControls } from './map-controls'
import { usePaneResizing } from './pane-resize'
export * from '@pgmaps/geo-toolkit/map/persistent-map'
/**
 * Follows the application's shared pane drag, as the application's `Map` does, and adds the map
 * essentials (right-click menu, status bar, camera keys) on the same terms.
 */
export function SharedMap({ essentials, ...props }: SharedMapProps & { essentials?: MapEssentialsOptions | boolean }) {
  const extras = useContext(MapExtras)
  const resizing = usePaneResizing()
  const parts = resolveMapEssentials(essentials, props.controls)
  const controls = appMapControls(props.controls)
  return (
    <ToolkitSharedMap
      {...props}
      controls={parts && extras ? null : controls}
      styles={props.styles ?? (parts ? extras?.streetStyles : undefined)}
      deferResize={props.deferResize ?? resizing}
    >
      {props.children}
      <MapNarrowAttribution />
      {parts && <MapEssentials {...parts} controls={controls} />}
    </ToolkitSharedMap>
  )
}
export function PersistentMapProvider(props: PersistentMapProviderProps) {
  const { resolvedTheme } = useTheme()
  const extras = useContext(MapExtras)
  const workspace = useWorkspace()
  // Defaults go after the spread: callers such as SharedMapLayout forward `center`/`zoom`
  // as explicit undefined, which would otherwise override them and open on the world view.
  const content = (
    <ToolkitPersistentMapProvider
      {...props}
      defaultStyles={props.defaultStyles ?? extras?.streetStyles}
      center={props.center ?? PG_CENTER}
      zoom={props.zoom ?? PG_DEFAULT_ZOOM}
      theme={props.theme ?? extras?.mapTheme ?? (resolvedTheme === 'dark' ? 'dark' : 'light')}
    />
  )
  return workspace ? (
    content
  ) : (
    <WorkspaceProvider
      eventTarget={typeof window === 'undefined' ? undefined : window}
      placement="viewport"
      responsive="viewport"
      theme={props.theme ?? (resolvedTheme === 'dark' ? 'dark' : 'light')}
    >
      {content}
    </WorkspaceProvider>
  )
}
