import { useState } from 'react'
import { GROUPS } from '@/lib/drillholes/sites'

const KEY = 'pgmaps-drillhole-rock-colors'
const PLAIN_KEY = 'pgmaps-drillhole-rock-plain'

type Chosen = Record<string, string>

function read(): Chosen {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    if (!saved || typeof saved !== 'object') return {}
    return Object.fromEntries(Object.entries(saved).filter(([, color]) => /^#[0-9a-f]{6}$/.test(String(color))))
  } catch {
    return {}
  }
}

export interface RockColors {
  /** In the order of `GROUPS`. */
  colors: readonly string[]
  isChosen: (group: number) => boolean
  /** null goes back to the page's own colour. */
  choose: (group: number, color: string | null) => void
  /** Whether the log and the key draw each group's mark over its colour. */
  marked: boolean
  setMarked: (marked: boolean) => void
}

const save = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value)
  } catch {
    // Storage full or off: the choice lasts as long as the page.
  }
}
const readMarked = () => {
  try {
    return localStorage.getItem(PLAIN_KEY) !== 'true'
  } catch {
    return true
  }
}

/** Each rock group's colour, a person's own where they chose one. Kept in this browser. */
export function useRockColors(): RockColors {
  const [chosen, setChosen] = useState(read)
  const [marked, setMarked] = useState(readMarked)
  return {
    colors: GROUPS.map(({ color }, group) => chosen[group] ?? color),
    isChosen: (group) => group in chosen,
    choose: (group, color) => {
      const next = { ...chosen }
      if (color) next[group] = color
      else delete next[group]
      setChosen(next)
      save(KEY, JSON.stringify(next))
    },
    marked,
    setMarked: (next) => {
      setMarked(next)
      save(PLAIN_KEY, String(!next))
    },
  }
}
