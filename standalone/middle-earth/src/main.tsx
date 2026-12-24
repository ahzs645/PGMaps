import { useCallback, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { setWorkerUrl } from 'maplibre-gl'
import mapWorker from 'maplibre-gl/dist/maplibre-gl-worker.mjs?raw'
import '@pgmaps/geo-toolkit/styles.css'
import './style.css'
import { AtlasMap } from './AtlasMap'
import { useMapAssets } from '@pgmaps/geo-toolkit/map'
import { loadAtlas } from './art'
import { readSelection, type Selection } from './model'
import { Player } from './Player'
import { Compass } from './Compass'
import { Reveal } from './Reveal'
import { Colophon } from './Colophon'

// MapLibre 6 normally fetches a sibling module. Keep the route worker
// inside the single-file viewer so journeys also render offline.
setWorkerUrl(URL.createObjectURL(new Blob([mapWorker], { type: 'text/javascript' })))

function App() {
  const { resource, phase, retry, onFirstPaint, finish: finishReveal } = useMapAssets(loadAtlas)
  const done = phase === 'ready'
  const [credits, setCredits] = useState(location.hash === '#colophon')
  const [selection, select] = useState<Selection>(null)
  useEffect(() => {
    document.getElementById('splash')?.remove()
    const pop = () => setCredits(location.hash === '#colophon')
    window.addEventListener('popstate', pop)
    return () => window.removeEventListener('popstate', pop)
  }, [])
  const finish = useCallback(() => {
    if (resource)
      select(
        readSelection(resource.atlas.books, new URLSearchParams(location.search || location.hash.slice(1)).get('read')),
      )
    finishReveal()
  }, [resource, finishReveal])
  useEffect(() => {
    if (!done) return
    const url = new URL(location.href)
    if (selection && 'book' in selection) {
      const { book, step } = selection
      url.searchParams.set('read', book.id + '-' + step)
      try {
        localStorage.setItem('atlas:' + book.id, String(step))
      } catch {
        /* Optional in private browsing. */
      }
    } else url.searchParams.delete('read')
    // A file, or a map package's sealed frame, may only change its hash.
    const served = location.protocol.startsWith('http')
    if (!served) {
      url.hash = selection && 'book' in selection ? 'read=' + url.searchParams.get('read') : ''
      url.search = location.search
    }
    try {
      history.replaceState(history.state, '', url)
    } catch {
      /* A frame without an origin of its own may keep no address. */
    }
  }, [selection, done])
  if (phase === 'error')
    return (
      <section className="error">
        <h1>The map could not load</h1>
        <p>
          Prepare the local map assets with <code>npm run middle-earth:prepare -- path/to/joshpuckett.me.har</code> and
          retry.
        </p>
        <button onClick={retry}>Retry</button>
      </section>
    )
  return (
    <>
      <main
        className="atlas"
        ref={(node) => {
          if (node) node.inert = credits || !done
        }}
      >
        {resource && <AtlasMap resource={resource} selection={selection} ready={onFirstPaint} />}
        <Compass />
        {done && resource && (
          <>
            <a
              className="panel colophon"
              href="#colophon"
              onClick={(e) => {
                e.preventDefault()
                history.pushState({ fromMap: true }, '', '#colophon')
                setCredits(true)
              }}
            >
              Colophon
            </a>
            <Player atlas={resource.atlas} selection={selection} select={select} />
          </>
        )}
      </main>
      {!done && <Reveal ready={phase === 'revealing'} done={finish} />}
      {credits && <Colophon />}
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
