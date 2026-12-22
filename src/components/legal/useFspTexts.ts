import { useEffect, useState } from 'react'
import { parseFspText, type FspText } from '@/lib/legal/fspText'

/** The catalogued plan texts (`catalogue/fsp/`), loaded by plan only when a page names that plan. */
const TEXTS = import.meta.glob<unknown>('../../../packages/legal-rules/catalogue/fsp/*.json', { import: 'default' })
const loaderOf = (fspId: string) => Object.entries(TEXTS).find(([path]) => path.endsWith(`/bc.fsp.${fspId}.json`))?.[1]

/** Whether PGMaps catalogues the plan's text. */
export const fspCatalogued = (fspId: string) => loaderOf(fspId) !== undefined

/** The plans whose text PGMaps catalogues, by number. */
export const CATALOGUED_FSPS = Object.keys(TEXTS)
  .flatMap((path) => /bc\.fsp\.(\d+)\.json$/.exec(path)?.[1] ?? [])
  .sort((a, b) => Number(a) - Number(b))

/** Each named plan's catalogued text as it loads, or why it did not read; plans not catalogued are left out. */
export function useFspTexts(fspIds: readonly string[]): Record<string, FspText | string> {
  const [texts, setTexts] = useState<Record<string, FspText | string>>({})
  const wanted = [...new Set(fspIds.filter(fspCatalogued))].sort().join(',')
  useEffect(() => {
    let live = true
    for (const id of wanted ? wanted.split(',') : [])
      loaderOf(id)!()
        .then((raw) => live && setTexts((t) => ({ ...t, [id]: parseFspText(raw) })))
        .catch((e: unknown) => live && setTexts((t) => ({ ...t, [id]: e instanceof Error ? e.message : 'Not read.' })))
    return () => {
      live = false
    }
  }, [wanted])
  return texts
}

/** The texts that read, for the plans named. */
export const readTexts = (texts: Record<string, FspText | string>, fspIds: readonly string[]) =>
  fspIds.flatMap((id) => (typeof texts[id] === 'object' ? [texts[id] as FspText] : []))
