import { asset } from './assets'
import { useEffect, useState } from 'react'
import { getJson } from './art'
type Sources = {
  paragraphs: string[]
  groups: { author: string; items: { id: string; href: string; alt: string }[] }[]
  reading: { title: string; href?: string; by: string }[]
}
export function Colophon() {
  const [sources, setSources] = useState<Sources>()
  useEffect(() => {
    void getJson<Sources>('/sources.json').then(setSources)
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        history.back()
      }
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [])
  return (
    <article className="credits">
      <a
        aria-label="Return to the map"
        href={location.search || '/'}
        onClick={(e) => {
          if (history.state?.fromMap) {
            e.preventDefault()
            history.back()
          }
        }}
      >
        <img src={asset('/plate.svg')} width={70} alt="Map of Middle-earth" />
      </a>
      <h1>Colophon</h1>
      <section>
        <div>
          {sources?.paragraphs.map((p) => (
            <p key={p}>{p}</p>
          ))}
          <p>
            From <a href="https://joshpuckett.me/middle-earth/colophon">Josh Puckett’s original colophon</a>. This local
            study uses GeoToolkit.
          </p>
        </div>
        <aside>
          <h2>Wynn</h2>
          <p>
            <span style={{ fontWeight: 300 }}>Fine</span> · Book · <b>Bold</b>
          </p>
          <p>
            Josh Puckett based this typeface on Karen Wynn Fonstad’s lettering in <em>The Atlas of Middle-earth</em>.
          </p>
          <a href="https://joshpuckett.me/middle-earth/Wynn.zip">Download Wynn</a>
        </aside>
      </section>
      {sources?.groups.map((group) => (
        <div key={group.author}>
          <h2>{group.author}</h2>
          <div className="gallery">
            {group.items.map((item) => (
              <a key={item.id} href={item.href} target="_blank" rel="noreferrer">
                <img loading="lazy" src={asset('/' + item.id + '.jpg')} alt={item.alt} />
                {item.alt}
              </a>
            ))}
          </div>
        </div>
      ))}
      <h2>Further reading</h2>
      {sources?.reading.map((item) => (
        <p key={item.title}>
          <a href={item.href}>{item.title}</a> · {item.by}
        </p>
      ))}
    </article>
  )
}
