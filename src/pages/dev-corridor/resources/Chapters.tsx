import { Link, useLocation } from 'react-router-dom'
import { ChevronLeft, ChevronRight, Pause, Play, X } from 'lucide-react'
import { cssPictureColour } from '@/lib/theme/picture'
import { Button } from '@/components/ui/button'
import { mineSiteLink, models, type Mode, type Site } from './model'
import { regions } from './stops'

export type Tour = false | 'playing' | 'paused'

export function Chapters({
  mode,
  chapters,
  choice,
  tour,
  start,
  move,
  change,
  choose,
}: {
  mode: Mode
  chapters: Site[]
  choice?: Site
  tour: Tour
  start: () => void
  move: (index: number) => void
  change: (state: Tour) => void
  choose: (site: Site) => void
}) {
  const location = useLocation()
  const index = choice ? chapters.indexOf(choice) : -1
  const playing = tour === 'playing'
  const region = (site: Site) => (mode === 'stations' ? regions.get(site.id) : null)
  return (
    <nav className="rc-chapters" aria-label="Featured locations">
      {tour && choice && index >= 0 ? (
        <>
          <Button variant="outline" size="sm" onClick={() => change(false)}>
            <X size={14} />
            Stop tour
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Previous stop"
            disabled={index === 0}
            onClick={() => move(index - 1)}
          >
            <ChevronLeft size={16} />
          </Button>
          <span className="rc-progress" aria-live="polite">
            {index + 1} of {chapters.length}
          </span>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Next stop"
            disabled={index + 1 === chapters.length}
            onClick={() => move(index + 1)}
          >
            <ChevronRight size={16} />
          </Button>
          <Button
            variant="outline"
            size="sm"
            aria-label={playing ? 'Pause tour' : 'Resume tour'}
            onClick={() => change(playing ? 'paused' : 'playing')}
          >
            {playing ? <Pause size={14} /> : <Play size={14} />}
            {playing ? 'Pause' : 'Resume'}
          </Button>
          <span className="rc-tour-fact">
            {region(choice) ? region(choice) + ' · ' : ''}
            {choice.name} · {choice.group} · {choice.reading}
          </span>
        </>
      ) : (
        <>
          <Button
            variant="outline"
            size="sm"
            onClick={(event) => {
              event.currentTarget.closest('nav')?.scrollTo({ left: 0 })
              start()
            }}
          >
            <Play size={14} /> Tour
          </Button>
          {chapters.map((site) => {
            const model = (mode === 'mines' || mode === 'geology') && models[site.id]
            const origin = new URLSearchParams(location.search)
            origin.set('feature', site.id)
            origin.delete('row')
            return (
              <div key={site.id} className="rc-stop">
                <button
                  type="button"
                  title={site.name + ' · ' + site.reading}
                  aria-pressed={site === choice}
                  onClick={() => choose(site)}
                >
                  <i style={{ background: cssPictureColour(site.tint) }} />
                  {region(site) ?? site.name.split(' · ')[0]}
                </button>
                {model && (
                  <Link
                    aria-label={'Open ' + site.name + ' terrain model'}
                    title={'Open ' + site.name + ' terrain model'}
                    to={mineSiteLink(model, mode === 'geology')}
                    state={{ mining: '?' + origin.toString() }}
                  >
                    3D
                  </Link>
                )}
              </div>
            )
          })}
        </>
      )}
    </nav>
  )
}
