import { fetchJson } from '@/lib/fetchJson'
import type { NationRegistryEntry } from './organizations/nations'

/** PofBC collects the logos from the Nations' own sites and files each under the registry's `id`. */
const POFBC = 'https://projects.ahmadjalil.com/PofBC/'

export type NationLogo = {
  label: string
  /** Path below PofBC's root. */
  file: string
  /** The background the Nation drew it for. It is shown on that one in both themes, never recoloured. */
  ground: 'light' | 'dark'
}
type NationLogoList = { notice: string; nations: Record<string, NationLogo> }

let list: Promise<NationLogoList> | undefined

/** The list is small and the same for every Nation, so it is read once, when a Nation's sources first open. */
export function loadNationLogos() {
  list ??= fetchJson<NationLogoList>(`${POFBC}first-nations/logos.json`).catch((error) => {
    list = undefined
    throw error
  })
  return list
}

export const nationLogoUrl = (logo: NationLogo) => `${POFBC}${logo.file}`
export const nationLogoPage = ({ id }: Pick<NationRegistryEntry, 'id'>) =>
  `${POFBC}?view=first-nations&nation=${encodeURIComponent(id)}`
