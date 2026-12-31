import { GraphKitCharts } from '@/components/GraphKitCharts'
import React from 'react'
import ReactDOM from 'react-dom/client'
import { ThemeProvider } from '@/lib/theme/ThemeProvider'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import '@pgmaps/geo-toolkit/styles.css'
import './index.css'
import './components/ui/stat-group.css'
import { dataHostOrigins } from '@/lib/dataHosts'
import { DATA_HOSTS } from '@/lib/dataUrl'
import { initializeInterfaceTheme } from '@/lib/interfaceTheme'
import { installChunkReload } from '@/lib/offline/chunkReloadBrowser'
import { OFFLINE_REFRESH_DELAY_MS, refreshOfflineFiles } from '@/lib/offline/offlineTools'
import { installOverlayScrollbars } from './lib/overlayScrollbars/install'

initializeInterfaceTheme()

// A tab left open across a deploy asks for built files the deploy replaced: reload once to load the
// new build, never in a loop and never with no network (`src/lib/offline/chunkReload.ts`).
const removeChunkReload = installChunkReload()
if (import.meta.hot) import.meta.hot.dispose(removeChunkReload)

// The service worker caches aggressively, so it stays production-only; in dev
// it would keep serving stale modules across edits.
// A shared photo host is online only. It always loads the published app and the current access policy.
if ('serviceWorker' in navigator && !document.querySelector('meta[name="pgmaps-public-photos"][content="1"]')) {
  window.addEventListener('load', () => {
    if (import.meta.env.PROD) {
      // Data hosts other than this site get the same cache rules as /data here.
      const dataOrigins = dataHostOrigins(DATA_HOSTS)
      const serviceWorkerUrl = `${import.meta.env.BASE_URL}sw.js${
        dataOrigins.length > 0 ? `?dataOrigins=${encodeURIComponent(dataOrigins.join(','))}` : ''
      }`
      void navigator.serviceWorker
        .register(serviceWorkerUrl, { updateViaCache: 'none' })
        .then((registration) => registration?.update())
        .catch(() => {
          // Offline caching is optional; restricted browsers and failed updates
          // must not produce an unhandled rejection while the app is usable.
        })
      // Bring what is held offline up to the build now deployed: the shell, and any tool opened
      // on an earlier visit (`src/lib/offline/offlineTools.ts`). The worker only changes when
      // `sw.js` does, so without this a new build's files would wait for the tool to be opened.
      setTimeout(() => void refreshOfflineFiles(), OFFLINE_REFRESH_DELAY_MS)
    } else {
      void navigator.serviceWorker.getRegistrations().then((registrations) => {
        registrations.forEach((registration) => void registration.unregister())
      })
    }
  })
}

// One scrollbar for every scroller in the app, drawn over the content (`src/lib/overlayScrollbars/install.ts`).
const removeOverlayScrollbars = installOverlayScrollbars()
if (import.meta.hot) import.meta.hot.dispose(removeOverlayScrollbars)

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ThemeProvider>
      <GraphKitCharts>
        <BrowserRouter
          future={{
            v7_startTransition: true,
            v7_relativeSplatPath: true,
          }}
        >
          <App />
        </BrowserRouter>
      </GraphKitCharts>
    </ThemeProvider>
  </React.StrictMode>,
)
