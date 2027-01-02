/**
 * Which fields of a file belong together as one tree model.
 *
 * 3DTrees writes up to six fields for each model: PredInstance, PredSemantic, PredScore, species_id, species_prob and
 * coloring_id, each ending in the model's short name. Other tools write one field of tree IDs under a name of their own.
 * LAS, LAZ, COPC and Potree files all go through this list, so the same file shows the same groupings in any of them.
 */
import type { Segmentation } from '../cloud'

const PARTS = {
  predinstance: 'instance',
  predsemantic: 'semantic',
  predscore: 'score',
  speciesid: 'species',
  speciesprob: 'probability',
  coloringid: 'colorId',
} as const
export type ModelPart = (typeof PARTS)[keyof typeof PARTS]
export const PART_NAMES: Record<Exclude<ModelPart, 'instance'>, string> = {
  semantic: 'tree parts',
  score: 'confidence',
  species: 'species',
  probability: 'species probability',
  colorId: 'colour groups',
}

const KNOWN: Record<string, Pick<Segmentation, 'label' | 'classes'>> = {
  fm: { label: 'ForestMamba', classes: ['Ground', 'Wood', 'Leaf'] },
  sat: { label: 'SegmentAnyTree', classes: ['Non-vegetation', 'Vegetation'] },
}
const prefixes = Object.keys(PARTS).join('|')
const modelField = new RegExp('^(' + prefixes + ')(.*)$')
/** Tree IDs under the names that other tools give them, such as treeID in lidR, TreeLearn and FOR-instance. */
const treeIds =
  /^(pred|predicted|gt|ref)?((tree|instance|segment|stem|crown|cluster)s?(ids?|index|instance|number|label)|instances?|segments?|clusters?)(pred)?$|^finalsegs$/

/** One spelling for a field. CloudCompare puts "Scalar field" before the names it writes. */
export const fieldKey = (name: string) =>
  name
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, '')
    .replace(/^scalar(field)?(?=.)/, '')
    // 3DTrees' converter accepts PredInstance_FoMa as well as PredInstance_FM.
    .replace(new RegExp('^(' + prefixes + ')foma$'), '$1fm')

export type ModelFields<Field> = Pick<Segmentation, 'id' | 'label' | 'classes'> & { instance: Field } & Partial<
    Record<Exclude<ModelPart, 'instance'>, Field>
  >

/**
 * Sort a file's fields into models and the rest. `chosen` names the ID fields to use, for a file whose own names say
 * nothing or too much. Fields of a model that is left out stay with the rest, so that nothing disappears.
 */
export function groupFields<Field extends { name: string }>(fields: readonly Field[], chosen?: readonly Field[]) {
  const groups = new Map<string, Partial<Record<ModelPart, Field>>>()
  const keys = new Map(fields.map((field) => [field, fieldKey(field.name)]))
  const names = new Set(keys.values())
  for (const [field, key] of keys) {
    const match = modelField.exec(key)
    if (match) {
      const part = PARTS[match[1] as keyof typeof PARTS]
      // The converter pairs a bare PredInstance with coloring_id_sat. A SAT field of its own wins.
      const model =
        match[2] || (key === 'predinstance' && names.has('coloringidsat') && !names.has('predinstancesat') ? 'sat' : '')
      const group = groups.get(model) ?? {}
      if (group[part]) continue
      group[part] = field
      groups.set(model, group)
    } else if (treeIds.test(key)) groups.set('id-' + key, { instance: field })
  }
  for (const field of chosen ?? [])
    if (![...groups.values()].some((group) => group.instance === field))
      groups.set('id-' + keys.get(field), { instance: field })
  const found: ModelFields<Field>[] = []
  for (const [id, { instance, ...parts }] of groups)
    if (instance) {
      const known = KNOWN[id] ?? {
        label: id && !id.startsWith('id-') ? instance.name.replace(/^pred_?instance_?/i, '') : instance.name,
      }
      found.push({ id: id || 'file', ...known, instance, ...parts })
    }
  // The order of the built-in surveys, whichever a file lists first.
  const order = Object.keys(KNOWN)
  const place = ({ id }: { id: string }) => (order.includes(id) ? order.indexOf(id) : order.length)
  found.sort((a, b) => place(a) - place(b))
  const models = chosen ? found.filter(({ instance }) => chosen.includes(instance)) : found
  const used = new Set<unknown>(models.flatMap((model) => Object.values(model)))
  return { models, others: fields.filter((field) => !used.has(field)) }
}
