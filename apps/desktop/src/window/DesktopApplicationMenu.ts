/** The app menu: pages, the local compute jobs, diagnostics and the LidarBC tile cache. */
import { Menu, type MenuItemConstructorOptions } from 'electron'

export interface MenuActions {
  navigate(route: string): void
  atlas: { busy: boolean; running: boolean; start(): void; cancel(): void }
  useCurrentData: boolean
  setCurrentData(enabled: boolean): void
  showDataSources(): void
  showDiagnostics(): void
  showTileCache(): void
  clearTileCache(): void
}

export function setApplicationMenu(actions: MenuActions) {
  const items: MenuItemConstructorOptions[] = [
    ...(process.platform === 'darwin' ? [{ role: 'appMenu' } as const] : []),
    {
      label: 'File',
      submenu: [
        { label: 'Home', click: () => actions.navigate('/') },
        { label: 'Visual quality', click: () => actions.navigate('/dev/forestry/visual-quality') },
        { label: 'Road design', click: () => actions.navigate('/dev/forestry/road-design') },
        { label: 'LiDAR canopy', click: () => actions.navigate('/dev/lidar/canopy') },
        { type: 'separator' },
        { role: 'close' },
      ],
    },
    { role: 'editMenu' },
    { role: 'viewMenu' },
    {
      label: 'BCDataMapper',
      submenu: [
        {
          label: 'Prefer current data',
          type: 'radio',
          checked: actions.useCurrentData,
          click: () => actions.setCurrentData(true),
        },
        {
          label: 'Use saved snapshots only',
          type: 'radio',
          checked: !actions.useCurrentData,
          click: () => actions.setCurrentData(false),
        },
        { type: 'separator' },
        { label: 'Recent data sources…', click: actions.showDataSources },
      ],
    },
    {
      label: 'Local compute',
      submenu: [
        { label: 'Generate procedural tree atlas…', enabled: !actions.atlas.busy, click: actions.atlas.start },
        { label: 'Cancel tree atlas job', enabled: actions.atlas.running, click: actions.atlas.cancel },
        { type: 'separator' },
        { label: 'Show LidarBC tile cache', click: actions.showTileCache },
        { label: 'Clear LidarBC tile cache…', click: actions.clearTileCache },
        { type: 'separator' },
        { label: 'Desktop and GPU diagnostics', click: actions.showDiagnostics },
      ],
    },
    { role: 'windowMenu' },
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(items))
}
