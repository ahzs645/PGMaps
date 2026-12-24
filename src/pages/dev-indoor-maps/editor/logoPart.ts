import { Image } from 'lucide-react'
import { logoWords, type LogoProblem } from '../logoDraft'
import { textMatches, type Check, type SearchItem } from './registry'
import type { EditorStep } from './steps'

// The logos for the search and Check the map. No DOM.

export type LogoContext = {
  names: readonly string[]
  problems: readonly LogoProblem[]
  /** The names that offices and places use. */
  used: ReadonlySet<string>
  open: (name: string) => void
  goTo: (step: EditorStep, options?: { reveal: boolean }) => void
}
const LIMIT = 12

export const searchLogos = ({ names, goTo, open }: LogoContext, query: string): SearchItem[] =>
  names
    .filter((name) => textMatches('logo ' + logoWords(name), query))
    .slice(0, LIMIT)
    .map((name) => ({
      id: name,
      kind: 'Logo',
      name: logoWords(name),
      icon: Image,
      open: () => {
        goTo('logos')
        open(name)
      },
    }))

export function logoChecks({ names, problems, used, goTo, open }: LogoContext): Check[] {
  const found = (name: string, message: string) => ({
    id: name + '/' + message,
    name: logoWords(name),
    message,
    open: () => {
      goTo('logos')
      open(name)
    },
  })
  return [
    {
      id: 'logo-problems',
      title: 'Logos that cannot be saved yet',
      explain: 'Each needs this put right first.',
      run: () => problems.map(({ name, message }) => found(name, message)),
    },
    {
      id: 'logo-unused',
      title: 'Logos nothing uses',
      explain: 'Choose them for an office or a place, or leave them for later.',
      run: () => names.filter((name) => !used.has(name)).map((name) => found(name, 'No office or place shows it.')),
    },
  ]
}
