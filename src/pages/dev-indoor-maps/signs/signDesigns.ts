/** The campus's sign designs, ready to look up. The Signs page shows its own unsaved ones from `state/signs.ts`. */
import { readDesigns, type SignDesign } from './signArt'
import file from './sign-designs.json'

export const signDesigns: readonly SignDesign[] = readDesigns(file)
const byId = new Map(signDesigns.map((design) => [design.id, design]))
export const designOf = (id: string): SignDesign | undefined => byId.get(id)
/** What a mark outdoors can be drawn as. */
export const outdoorDesigns = signDesigns.filter(({ group }) => group === 'campus' || group === 'road')
