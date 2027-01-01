import type { ActionMenuItem } from '@/components/ui/action-menu'
import { attributeLabel, availableAttributes, type Attribute } from '../../attributes'
import type { Cloud, Segmentation } from '../../cloud'
import { hasBackdrop } from '../../overlays/backdrop'
import { plotFrame, surveyProducts } from '../../rasters/products'
import type { SceneController } from '../../useScene'

export function heading(id: string, label: string): ActionMenuItem {
  return { type: 'label', id, label }
}

export function choice(id: string, label: string, checked: boolean, onSelect: () => void): ActionMenuItem {
  return { id, label, radio: true, checked, onSelect }
}

const segmentKeys: Attribute[] = ['instance', 'semantic', 'colorId', 'score', 'agreement']
const speciesKeys: Attribute[] = ['species', 'probability']

/** Restore an already chosen colour without clearing its range or category filters. */
export function showColour(c: SceneController, key: Attribute, modelId?: string) {
  if (key !== c.s.attribute || (modelId && modelId !== c.model.id)) c.goToAttribute(key, modelId)
  else if (c.s.hidePoints) c.patch({ hidePoints: false })
}

const gridNames = [
  ['dtm', 'Terrain model'],
  ['dsm', 'Surface model'],
  ['chm', 'Canopy height'],
] as const

/** Match the same registration and NoData checks used by the actual sheet, without retaining grid buffers. */
export function surveyGrids(cloud: Cloud) {
  if (!cloud.rasters || cloud.local) return []
  const { layers } = surveyProducts(cloud.rasters, cloud.id, plotFrame(cloud))
  return gridNames.flatMap(([key, name]) => {
    const layer = layers[key]
    if (!hasBackdrop(cloud, key) || !layer?.grid || !layer.valid) return []
    const { width, height, resolution } = layer.grid
    return [
      {
        key,
        label: name + ' · ' + resolution + ' m',
        detail: width + ' × ' + height + ' cells. ' + layer.description,
      },
    ]
  })
}

/** Build across models so a field belonging only to a different model can be selected in one step. */
export function pointChoices(c: SceneController) {
  const { cloud, model, s } = c
  const available = availableAttributes(cloud, model)
  const field = (key: Attribute, label = attributeLabel(cloud, key), source?: Segmentation) => {
    const active = !(s.hidePoints && c.backdrop) && s.attribute === key && (!source || source.id === model.id)
    return choice((source?.id ?? 'field') + '-' + key, label, active, () => showColour(c, key, source?.id))
  }
  const basic: Attribute[] = available.includes('rgb') ? ['rgb', 'height'] : ['height']
  const fields = available
    .filter((key) => !basic.includes(key) && !segmentKeys.includes(key) && !speciesKeys.includes(key))
    .map((key) => field(key))
  const segments: ActionMenuItem[] = []
  const species: ActionMenuItem[] = []
  for (const source of cloud.models) {
    const keys = availableAttributes(cloud, source)
    const add = (list: ActionMenuItem[], key: Attribute, label: string) => {
      if (keys.includes(key)) list.push(field(key, source.label + ' · ' + label, source))
    }
    add(segments, 'instance', 'segments')
    add(segments, 'semantic', 'classes')
    add(segments, 'colorId', 'colour groups')
    add(segments, 'score', 'score')
    add(species, 'species', 'species IDs')
    add(species, 'probability', 'probability')
  }
  // Assignment status compares the first two models, regardless of which model is active.
  if (cloud.models.length > 1)
    segments.push(
      field('agreement', attributeLabel(cloud, 'agreement'), available.includes('agreement') ? model : cloud.models[0]),
    )
  return {
    basic,
    segments,
    species,
    fields,
    segmentActive: segmentKeys.includes(s.attribute),
    speciesActive: speciesKeys.includes(s.attribute),
    all: [
      ...basic.map((key) => field(key)),
      ...(segments.length ? [heading('segments', 'Segmentation'), ...segments] : []),
      ...(species.length ? [heading('species', 'Experimental predictions'), ...species] : []),
      heading('fields', 'Point attributes'),
      ...fields,
    ],
  }
}
