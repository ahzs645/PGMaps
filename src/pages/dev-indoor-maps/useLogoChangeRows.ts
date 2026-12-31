import { useAtomSet } from '@effect/atom-react'
import { useRead } from '@/lib/state/web/hooks'
import { dropLogo, logoProblems, logoWords } from './logoDraft'
import { sizeEnding, type LogoSize } from './logoSizes'
import { logoOpenAtom, logosAtom } from './state/logos'

const parts: Record<LogoSize, string> = { page: 'the whole logo', lists: 'lists', map: 'the map' }

/** What has changed in the logos, for the list of every step's changes. */
export function useLogoChangeRows(onStep: () => void) {
  const { data: desk } = useRead(logosAtom)
  const act = useAtomSet(logosAtom)
  const open = useAtomSet(logoOpenAtom)
  if (!desk) return { rows: [], wrong: [] }
  return {
    rows: Object.entries(desk.draft).map(([name, { added, files }]) => {
      const sizes = (Object.keys(sizeEnding) as LogoSize[]).filter((size) => files[size] !== undefined)
      return {
        key: name,
        title: logoWords(name),
        note: added ? 'Added' : 'Changed' + (sizes.length ? ': ' + sizes.map((size) => parts[size]).join(', ') : ''),
        onOpen: () => {
          onStep()
          open(name)
        },
        onRevert: () => act({ edit: (now) => dropLogo(now, name) }),
      }
    }),
    wrong: logoProblems(desk.draft).map(({ name, message }) => [logoWords(name), message]),
  }
}
