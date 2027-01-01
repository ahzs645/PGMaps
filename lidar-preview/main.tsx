import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { InlineAlert } from '@/components/ui/map-panels'
import { ThemeProvider } from '@/lib/theme/ThemeProvider'
import { initializeInterfaceTheme } from '@/lib/interfaceTheme'
import { LidarWorkspace } from '../src/pages/dev-lidar/LidarWorkspace'
import '@pgmaps/geo-toolkit/styles.css'
import '../src/index.css'

initializeInterfaceTheme()

const Restoration = React.lazy(() => import('../src/pages/DevLidarRestoration'))

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ThemeProvider>
      <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <Routes>
          <Route
            path="/dev/lidar/restoration"
            element={
              <React.Suspense
                fallback={
                  <InlineAlert loading className="m-4">
                    Opening LiDAR road restoration…
                  </InlineAlert>
                }
              >
                <Restoration />
              </React.Suspense>
            }
          />
          <Route
            path="*"
            element={
              <LidarWorkspace
                cloudBase={new URL('/data/lidar/', location.origin).href}
                analysisBase={new URL('/data/lidar-analysis/bc-093g086/', location.origin).href}
              />
            }
          />
        </Routes>
      </BrowserRouter>
    </ThemeProvider>
  </React.StrictMode>,
)
