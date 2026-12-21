import { useEffect, useRef, useState } from 'react'
import { BookOpen, ChevronDown, ChevronLeft, ChevronRight, CircleSlash, X } from 'lucide-react'
import { clamp, type Atlas, type Book, type Selection } from './model'

function resume(book: Book) {
  try {
    return clamp(Number(localStorage.getItem('atlas:' + book.id)) || 1, 1, book.chapters.length)
  } catch {
    return 1
  }
}

function Chapters({ book, step, go }: { book: Book; step: number; go: (n: number) => void }) {
  const current = book.chapters[step - 1]
  function scrub(rail: HTMLDivElement, x: number) {
    const rect = rail.getBoundingClientRect()
    go(1 + Math.floor(((x - rect.left) / rect.width) * book.chapters.length))
  }
  return (
    <div
      className="rail"
      role="slider"
      aria-label="Chapter"
      aria-valuemin={1}
      aria-valuemax={book.chapters.length}
      aria-valuenow={step}
      aria-valuetext={`${current.part ?? ''} Chapter ${current.num}, ${current.title}`}
      tabIndex={0}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        scrub(e.currentTarget, e.clientX)
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) scrub(e.currentTarget, e.clientX)
      }}
      onKeyDown={(e) => {
        const key = e.key
        if (['Home', 'End', 'ArrowUp', 'ArrowDown'].includes(key)) {
          e.preventDefault()
          go(key === 'Home' ? 1 : key === 'End' ? book.chapters.length : step + (key === 'ArrowUp' ? 1 : -1))
        }
      }}
    >
      {book.chapters.map((c, i) => (
        <span
          key={c.n}
          data-past={i + 1 < step}
          data-current={i + 1 === step}
          className={i && c.num === 1 ? 'part' : ''}
          title={c.title}
        >
          <i />
          {c.num}
        </span>
      ))}
    </div>
  )
}

export function Player({
  atlas,
  selection,
  select,
}: {
  atlas: Atlas
  selection: Selection
  select: (s: Selection) => void
}) {
  const [menu, setMenu] = useState<'journeys' | 'books' | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  const journey = selection && 'journey' in selection ? selection.journey : null
  const book = selection && 'book' in selection ? selection.book : null
  const step = selection?.step ?? 0
  const max = book?.chapters.length ?? journey?.stops.length ?? 0
  const chapter = book?.chapters[step - 1]
  const min = book ? 1 : 0
  function choose(value: Selection) {
    select(value)
    setMenu(null)
  }
  function go(to: number) {
    const next = clamp(to, min, max)
    if (next !== step && selection) choose({ ...selection, step: next })
  }

  useEffect(() => {
    function keys(e: KeyboardEvent) {
      if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented || location.hash === '#colophon') return
      if (e.key === 'Escape' && (menu || selection)) {
        e.preventDefault()
        if (menu) setMenu(null)
        else if (journey && step) go(0)
        else choose(null)
      } else if (selection && !e.shiftKey && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
        e.preventDefault()
        go(step + (e.key === 'ArrowRight' ? 1 : -1))
      }
    }
    const close = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setMenu(null)
    }
    window.addEventListener('keydown', keys, true)
    document.addEventListener('pointerdown', close)
    return () => {
      window.removeEventListener('keydown', keys, true)
      document.removeEventListener('pointerdown', close)
    }
  })
  const stepButtons = (back: boolean) => (
    <button
      className="step"
      aria-label={(back ? 'Previous ' : 'Next ') + (book ? 'chapter' : 'stop')}
      disabled={step === (back ? min : max)}
      onClick={() => go(step + (back ? -1 : 1))}
    >
      {back ? <ChevronLeft /> : <ChevronRight />}
    </button>
  )
  return (
    <div className="player" ref={ref}>
      {menu && (
        <div
          className="menu panel"
          role="listbox"
          aria-label={menu === 'books' ? 'Follow along in a book' : 'Journeys'}
        >
          {menu === 'books' ? (
            atlas.books.map((b) => (
              <button
                key={b.id}
                role="option"
                aria-selected={b === book}
                onClick={() => choose({ book: b, step: resume(b) })}
              >
                {b.title}
              </button>
            ))
          ) : (
            <>
              {['hobbit', 'lotr'].map((tale) => (
                <div key={tale}>
                  <h2>{tale === 'hobbit' ? 'The Hobbit' : 'The Lord of the Rings'}</h2>
                  {atlas.journeys
                    .filter((j) => j.tale === tale)
                    .map((j) => (
                      <button
                        key={j.id}
                        role="option"
                        aria-selected={j === journey}
                        onClick={() => choose({ journey: j, step: 0 })}
                      >
                        <i className={j.travel} />
                        {j.title}
                      </button>
                    ))}
                </div>
              ))}
              <button className="none" role="option" aria-selected={!journey} onClick={() => choose(null)}>
                <CircleSlash />
                No journey
              </button>
            </>
          )}
        </div>
      )}
      <div className={'panel dock' + (book ? ' reading' : '')}>
        <div className="row">
          {selection && stepButtons(true)}
          {book && chapter ? (
            <button
              className="chapter"
              aria-expanded={menu === 'books'}
              aria-live="polite"
              onClick={() => setMenu(menu ? null : 'books')}
            >
              <small>
                {book.short} · {chapter.part ? chapter.part + ', Ch. ' : 'Chapter '}
                {chapter.num}
              </small>
              <span>{chapter.title}</span>
            </button>
          ) : (
            <button
              className="choose"
              aria-expanded={menu === 'journeys'}
              aria-label={journey && step ? `${journey.title}, stop ${step} of ${max}` : undefined}
              onClick={() => setMenu(menu === 'journeys' ? null : 'journeys')}
            >
              {journey && <i className={journey.travel} />}
              <span className={step ? 'count' : ''}>
                {journey ? (step ? step + ' of ' + max : journey.title) : 'Journeys'}
              </span>
              <ChevronDown />
            </button>
          )}
          {!selection ? (
            <button
              className="choose follow"
              aria-expanded={menu === 'books'}
              onClick={() => setMenu(menu === 'books' ? null : 'books')}
            >
              <BookOpen />
              Follow along
              <ChevronDown />
            </button>
          ) : (
            <>
              {stepButtons(false)}
              <button
                className="step exit"
                aria-label={book ? 'Stop following along' : 'Close the journey'}
                onClick={() => choose(null)}
              >
                <X />
              </button>
            </>
          )}
        </div>
        {book && <Chapters book={book} step={step} go={go} />}
        {journey && step > 0 && (
          <span className="sr" aria-live="polite">
            {journey.stops[step - 1].title} {journey.stops[step - 1].date}
          </span>
        )}
      </div>
    </div>
  )
}
