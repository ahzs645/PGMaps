import { expect, it } from 'vitest'
import { groupFields } from './modelFields'

const group = (names: string[], chosen?: string[]) => {
  const fields = names.map((name) => ({ name }))
  const { models, others } = groupFields(
    fields,
    chosen?.map((name) => fields.find((field) => field.name === name)!),
  )
  return {
    models: models.map(({ id, label, instance }) => [id, label, instance.name]),
    others: others.map(({ name }) => name),
  }
}

it('groups every model by its suffix, the known ones first and under their full names', () => {
  expect(
    group(['PredInstance_TreeX', 'PredScore_TreeX', 'PredInstance_SAT', 'pred-instance FoMa', 'Amplitude']),
  ).toEqual({
    models: [
      ['fm', 'ForestMamba', 'pred-instance FoMa'],
      ['sat', 'SegmentAnyTree', 'PredInstance_SAT'],
      ['treex', 'TreeX', 'PredInstance_TreeX'],
    ],
    others: ['Amplitude'],
  })
})

it.each([
  'treeID',
  'tree_id',
  'Scalar field TreeID',
  'instance',
  'segment_id',
  'pred_tree_id',
  'crown_id',
  'cluster',
  'finalSegs',
])('takes %s as a field of tree IDs', (name) => expect(group([name]).models).toHaveLength(1))
it.each([
  'tree_height',
  'crown_area',
  'cluster_size',
  'stem',
  'treeness',
  'PredSemantic_SAT',
  'species_id_fm',
  'Distance',
])('leaves %s with the other fields', (name) => expect(group([name])).toEqual({ models: [], others: [name] }))

it('keeps the fields of a model that is left out, and accepts any field chosen for tree IDs', () => {
  const names = ['PredInstance_SAT', 'PredSemantic_SAT', 'treeID', 'label']
  expect(group(names, [])).toEqual({ models: [], others: names })
  expect(group(names, ['label', 'treeID'])).toEqual({
    models: [
      ['id-treeid', 'treeID', 'treeID'],
      ['id-label', 'label', 'label'],
    ],
    others: ['PredInstance_SAT', 'PredSemantic_SAT'],
  })
})
