import { createRoot } from 'react-dom/client'
import { GraphKitCharts } from '@/components/GraphKitCharts'
import { initializeInterfaceTheme } from '@/lib/interfaceTheme'
import { installOverlayScrollbars } from '@/lib/overlayScrollbars/install'
import { ToolState } from '@/lib/state/web/ToolState'
import { ThemeProvider } from '@/lib/theme/ThemeProvider'
import { ExplorerWorkspace } from '../src/pages/dev-lidar/explorer/ExplorerWorkspace'
import '@pgmaps/geo-toolkit/styles.css'
import '../src/index.css'

initializeInterfaceTheme()
const removeOverlayScrollbars = installOverlayScrollbars()
if (import.meta.hot) import.meta.hot.dispose(removeOverlayScrollbars)

// This private entry is the only build that can embed an optional local reference.
// The main PGMaps app and the ordinary LiDAR preview always require local attachment.
const local = import.meta.glob(
  [
    '../src/pages/dev-lidar/explorer/nazko.preview',
    '../src/pages/dev-lidar/explorer/terrain.preview',
    '../src/pages/dev-lidar/explorer/3792.preview',
    '../src/pages/dev-lidar/explorer/3793.preview',
  ],
  {
    query: '?url',
    import: 'default',
    eager: true,
  },
) as Record<string, string>
const overview = local['../src/pages/dev-lidar/explorer/nazko.preview']
const terrain = local['../src/pages/dev-lidar/explorer/terrain.preview']

const pre = local['../src/pages/dev-lidar/explorer/3792.preview']
const post = local['../src/pages/dev-lidar/explorer/3793.preview']
const pair = pre && post ? { '3792': pre, '3793': post } : undefined

// The same explorer used at /dev/lidar/explorer/, without the server-backed tool switcher.
createRoot(document.getElementById('root')!).render(
  <ThemeProvider storageKey="lidar-explorer-theme" defaultTheme="light">
    <GraphKitCharts>
      <ToolState>
        <ExplorerWorkspace standalone example={overview ? { overview, terrain, pair } : undefined} />
      </ToolState>
    </GraphKitCharts>
  </ThemeProvider>,
)
