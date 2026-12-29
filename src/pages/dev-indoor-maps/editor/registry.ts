import type { LucideIcon } from 'lucide-react'
import type { DisplayStorey } from '../mapFloors'
import type { XY } from '../walking'
import type { EditorStep } from './steps'

// What a step of the campus editor gives the parts that serve all of them: the search, Check the map, and the
// commands that act on whatever is chosen. `useEditorParts` (parts.ts) collects one from each step. No DOM.

/** Something the search finds. Opening it goes to its step, chooses it and shows it on the map. */
export type SearchItem = {
  /** Unique within its kind. */
  id: string
  /** The heading it is listed under: "Paths", "Lifts". */
  kind: string
  name: string
  detail?: string
  icon: LucideIcon
  open: () => void
}

/** One thing a check found. */
export type Problem = {
  id: string
  /** What it is about, as the person knows it. */
  name: string
  /** What is wrong with this one, when the check's own words are not enough. */
  message?: string
  /** Brings it into view and leaves the list open. */
  show?: () => void
  /** Goes to its step and opens it there. */
  open?: () => void
}
export type Check = {
  id: string
  /** What is wrong with these, as a heading: "Paths that are cut off". */
  title: string
  /** Why it matters and what to do, in a sentence or two. */
  explain: string
  /**
   * Its problems. A check that has a lot to go through is a generator that also yields `undefined` between pieces of
   * work, so the page can carry on in between.
   */
  run: () => Iterable<Problem | undefined>
}

/** A place on the map. `floor` is there for something indoors, in the drawing's own metres. */
export type Spot = { at: XY; floor?: { storey: DisplayStorey; metres: XY } }

/** What is chosen in a step. The commands and keys that a thing has no use for are left out. */
export type Selection = {
  name: string
  spot?: () => Spot | undefined
  /** Brings it into view. */
  show?: () => void
  /** Takes it away, as one step of Undo. */
  remove?: () => void
  /** Moves it by metres east and north. Moves that follow each other are one step of Undo. */
  nudge?: (east: number, north: number) => void
  clear?: () => void
}

export type StepPart = {
  /** One step, or several that share a file. */
  steps: readonly EditorStep[]
  search?: (query: string) => readonly SearchItem[]
  checks?: readonly Check[]
  /** What is chosen now, while one of its steps is open. */
  selection?: Selection
}

/**
 * Everything a search finds. Something of exactly that name comes first, with its heading, then the open step's own. Fewer than two letters
 * find nothing.
 */
export function searchParts(parts: readonly StepPart[], query: string, step: EditorStep): SearchItem[] {
  const asked = query.trim()
  if (asked.length < 2) return []
  const found = [...parts]
    .sort((a, b) => Number(b.steps.includes(step)) - Number(a.steps.includes(step)))
    .flatMap((part) => part.search?.(asked) ?? [])
  // Two parts may use one heading, and a heading is shown once.
  const kinds = new Map<string, SearchItem[]>()
  for (const item of found) {
    const own = kinds.get(item.kind) ?? []
    if (!own.some(({ id }) => id === item.id)) kinds.set(item.kind, [...own, item])
  }
  const exact = ({ name }: SearchItem) => name.toLowerCase() === asked.toLowerCase()
  return [...kinds.values()]
    .map((items) => items.sort((a, b) => Number(exact(b)) - Number(exact(a))))
    .sort(([a], [b]) => Number(exact(b)) - Number(exact(a)))
    .flat()
}

/** Every word typed begins a word of the text, whatever the accents and the order. */
export function textMatches(text: string, query: string) {
  const words = (of: string) =>
    of
      .normalize('NFD')
      .replace(/[\u0300-\u036f’']/g, '')
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(Boolean)
  const own = words(text)
  const asked = words(query)
  return asked.length > 0 && asked.every((word) => own.some((w) => w.startsWith(word)))
}

export type Checked = { check: Check; problems: Problem[]; failed?: true }

/** How long the checks may keep the page before it gets a turn, in milliseconds. */
const SLICE = 8
const nextTurn = () => new Promise<void>((done) => setTimeout(done))

/**
 * Runs the checks one after another in short turns. `onDone` gives the results so far after each. One that throws
 * is marked as failed and the others go on. Nothing more is reported once `signal` is aborted.
 */
export async function runChecks(
  checks: readonly Check[],
  {
    signal,
    onDone,
    now = () => performance.now(),
    turn = nextTurn,
  }: {
    signal?: AbortSignal
    onDone?: (results: readonly Checked[]) => void
    now?: () => number
    turn?: () => Promise<void>
  } = {},
): Promise<readonly Checked[] | undefined> {
  const results: Checked[] = []
  let started = now()
  for (const check of checks) {
    const problems: Problem[] = []
    let failed = false
    try {
      for (const problem of check.run()) {
        if (problem) problems.push(problem)
        if (now() - started < SLICE) continue
        await turn()
        if (signal?.aborted) return undefined
        started = now()
      }
    } catch {
      failed = true
    }
    results.push({ check, problems, ...(failed && { failed: true }) })
    onDone?.([...results])
    await turn()
    if (signal?.aborted) return undefined
    started = now()
  }
  return results
}
