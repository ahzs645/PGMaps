import React, { lazy, Suspense } from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { GraphKitCharts } from '@/components/GraphKitCharts'
import { InlineAlert } from '@/components/ui/map-panels'
import { ThemeProvider } from '@/lib/theme/ThemeProvider'
import { initializeInterfaceTheme } from '@/lib/interfaceTheme'
import { installOverlayScrollbars } from '@/lib/overlayScrollbars/install'
import { withBase } from '@/lib/dataUrl'
import '@pgmaps/geo-toolkit/styles.css'
import '../src/index.css'

initializeInterfaceTheme()
const removeOverlayScrollbars = installOverlayScrollbars()
if (import.meta.hot) import.meta.hot.dispose(removeOverlayScrollbars)

const LidarRouteSession = lazy(() =>
  import('@/pages/dev-lidar/LidarRoutes').then((m) => ({ default: m.LidarRouteSession })),
)
const LidarEntryRoute = lazy(() =>
  import('@/pages/dev-lidar/LidarRoutes').then((m) => ({ default: m.LidarEntryRoute })),
)
const LidarWorkspace = lazy(() =>
  import('@/pages/dev-lidar/LidarWorkspace').then((m) => ({ default: m.LidarWorkspace })),
)
const Change = lazy(() => import('@/pages/DevLidarChange'))
const Walk = lazy(() => import('@/pages/DevLidarWalk'))
const Restoration = lazy(() => import('@/pages/DevLidarRestoration'))

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ThemeProvider>
      <GraphKitCharts>
        <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          <Suspense
            fallback={
              <InlineAlert loading className="m-4">
                Opening LiDAR tools…
              </InlineAlert>
            }
          >
            <Routes>
              <Route path="/dev/lidar/change" element={<Change />} />
              <Route path="/dev/lidar/walk" element={<Walk />} />
              <Route path="/dev/lidar/restoration" element={<Restoration />} />
              <Route element={<LidarRouteSession />}>
                <Route path="/dev/lidar" element={<LidarEntryRoute />} />
                <Route path="/dev/lidar/explorer" element={<LidarEntryRoute explorer />} />
                <Route
                  path="/dev/lidar/*"
                  element={
                    <LidarWorkspace
                      cloudBase={new URL(withBase('/data/lidar/'), location.origin).href}
                      analysisBase={new URL(withBase('/data/lidar-analysis/bc-093g086/'), location.origin).href}
                    />
                  }
                />
                <Route path="*" element={<LidarEntryRoute />} />
              </Route>
            </Routes>
          </Suspense>
        </BrowserRouter>
      </GraphKitCharts>
    </ThemeProvider>
  </React.StrictMode>,
)
