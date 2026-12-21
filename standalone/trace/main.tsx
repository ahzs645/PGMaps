import { GraphKitCharts } from '@/components/GraphKitCharts'
import React, { lazy, Suspense } from 'react'
import ReactDOM from 'react-dom/client'
import { ThemeProvider } from '@/lib/theme/ThemeProvider'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { NotificationProvider } from '@/components/ui/notification'
import { initializeInterfaceTheme } from '@/lib/interfaceTheme'
import { installOverlayScrollbars } from '@/lib/overlayScrollbars/install'
import '@pgmaps/geo-toolkit/styles.css'
import '@/index.css'
import './standalone.css'

// The same Trace PGMaps serves at /dev/trace, on a site of its own: no PGMaps router, navbar or
// service worker. Where the site lives comes from the build's variables (`.env` beside this file,
// guide docs/trace.md#standalone-build-and-export).
const Trace = lazy(() => import('@/pages/DevTrace'))

initializeInterfaceTheme()
installOverlayScrollbars()

const basename = import.meta.env.BASE_URL.replace(/\/$/, '') || '/'
const loading = (
  <p className="p-6" role="status">
    Opening Trace…
  </p>
)

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ThemeProvider storageKey="trace-theme">
      <GraphKitCharts>
        <BrowserRouter basename={basename} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          <NotificationProvider>
            <main id="main-content" tabIndex={-1} className="h-full overflow-auto focus:outline-none">
              <ErrorBoundary>
                <Suspense fallback={loading}>
                  <Routes>
                    <Route path="/" element={<Trace />} />
                    <Route path="*" element={<Navigate to="/" replace />} />
                  </Routes>
                </Suspense>
              </ErrorBoundary>
            </main>
          </NotificationProvider>
        </BrowserRouter>
      </GraphKitCharts>
    </ThemeProvider>
  </React.StrictMode>,
)
