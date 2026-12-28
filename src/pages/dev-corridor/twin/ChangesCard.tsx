import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronRight, History, Plane, Satellite, X } from 'lucide-react'
import { againstWords, changesBetween, isJump, type Change } from './changes'
import { hourOn } from './failure'
import { Dot } from './parts'
import { useTwin } from './store'

/** The clock has come to rest once it has stood this long, ms: a drag or a held key is one move. */
const REST = 450

/** The list of what the last jump of the clock changed: null after a nudge, while playing, and at another place. */
export function useChanges(open: boolean) {
  const { site, time, playing, live, missions } = useTwin()
  const [jump, setJump] = useState<{ site: string; from: number; to: number; seen: boolean } | null>(null)
  const seriesOf = useMemo(() => (item: Parameters<typeof live>[0]) => live(item, 0).series, [live])
  // Where the clock last stood still.
  const rest = useRef({ site: site.id, time })
  const now = useRef({ seriesOf, missions, open })
  useEffect(() => {
    now.current = { seriesOf, missions, open }
  })
  useEffect(() => {
    if (playing) return
    const wait = window.setTimeout(() => {
      const from = rest.current.site === site.id ? rest.current.time : time
      rest.current = { site: site.id, time }
      if (from === time) return
      const found = changesBetween(site, now.current.seriesOf, now.current.missions, from, time)
      if (isJump(from, time, found)) setJump({ site: site.id, from, to: time, seen: !now.current.open })
      else setJump(null)
    }, REST)
    return () => window.clearTimeout(wait)
  }, [site, time, playing])

  const shown = jump && jump.site === site.id && jump.to === time && !playing ? jump : null
  const list = useMemo(
    () => (shown ? changesBetween(site, seriesOf, missions, shown.from, shown.to) : []),
    [shown, site, seriesOf, missions],
  )
  return {
    jump: shown,
    list,
    isOpen: Boolean(shown && list.length && !shown.seen),
    toggle: (next: boolean) => setJump((old) => old && { ...old, seen: !next }),
  }
}
export type Changes = ReturnType<typeof useChanges>

const count = (list: readonly Change[]) => `${list.length} ${list.length === 1 ? 'change' : 'changes'}`

/** The button that opens the list again, or first on a phone. */
export function ChangesChip({ changes }: { changes: Changes }) {
  const { list, isOpen, toggle } = changes
  if (!list.length) return null
  return (
    <button type="button" className="tw-changechip" aria-expanded={isOpen} onClick={() => toggle(!isOpen)}>
      <History size={13} aria-hidden="true" /> {count(list)}
    </button>
  )
}

/** `shuts`: opening a row puts the list away, where the details need its room. */
export function ChangesCard({ changes, shuts }: { changes: Changes; shuts: boolean }) {
  const { site, simulating, items, go } = useTwin()
  const { jump, list, isOpen, toggle } = changes
  if (!jump || !isOpen) return null
  const open = (item: Change) => {
    if (shuts) toggle(false)
    if (item.mission) return go({ page: 'missions', mission: item.mission })
    if (!item.condition) return
    go({
      page: 'control',
      condition: item.condition,
      asset: null,
      ...(simulating ? { mode: 'simulate' as const } : {}),
    })
  }
  return (
    <section
      className="tw-card tw-changes"
      aria-label="What changed"
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        event.preventDefault()
        toggle(false)
      }}
    >
      <header>
        <span>
          <b>What changed by {hourOn(site, jump.to, jump.from)}</b>
          <small>
            Against {againstWords(site, jump.from, jump.to)}
            {items.length > 0 && ', what-if included'}
          </small>
        </span>
        <button type="button" className="tw-iconbtn" aria-label="Close the list" onClick={() => toggle(false)}>
          <X size={15} />
        </button>
      </header>
      <ul className="tw-list">
        {list.map((item) => (
          <li key={item.id}>
            <button type="button" onClick={() => open(item)}>
              {item.kind === 'mission' ? (
                <Plane size={12} aria-hidden="true" />
              ) : item.kind === 'hotspots' ? (
                <Satellite size={12} aria-hidden="true" />
              ) : (
                <Dot level={item.level} />
              )}
              <span>
                <span className="tw-was">
                  <b>
                    {item.title} {item.drill && <em className="tw-drill">Drill</em>}
                  </b>
                  {item.values && (
                    <span>
                      {item.values[0]} → <b>{item.values[1]}</b>
                    </span>
                  )}
                </span>
                {item.place && <small>{item.place}</small>}
                <small>{item.detail}</small>
              </span>
              <ChevronRight size={13} aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Said once per jump, whether or not the list is open. It stays mounted, or a screen reader would miss it. */
export function ChangesSpoken({ changes }: { changes: Changes }) {
  const { site } = useTwin()
  const { jump, list } = changes
  return (
    <p className="sr-only" role="status">
      {jump && list.length > 0 && (
        <>
          {count(list)} by {hourOn(site, jump.to, jump.from)}. First: {list[0].title}
          {list[0].values && `, ${list[0].values[0]} to ${list[0].values[1]}`}. {list[0].detail}
        </>
      )}
    </p>
  )
}
