import type { ProjectLayerDef, ProjectPortalMapDef } from '../projectTypes'

export const portalOpacity = { min: 20, max: 100, step: 5 } as const

export function initialPortalOpacity(portal?: ProjectPortalMapDef) {
  return portal?.rasterLayers.some((layer) => layer.vectorManifest) ? 100 : 82
}

export function checkedProjectLayers(layers: readonly ProjectLayerDef[]) {
  return new Set(layers.filter((l) => l.checked).map((l) => l.id))
}

export function changeProjectLayer(
  layers: readonly ProjectLayerDef[],
  current: Set<string>,
  id: string,
  action: 'show' | 'hide' | 'toggle' = 'toggle',
) {
  const layer = layers.find((l) => l.id === id)
  if (!layer || layer.locked) return current
  const next = new Set(current)
  if (action === 'show' || (action === 'toggle' && !current.has(id))) next.add(id)
  else next.delete(id)
  return next
}

/** A context switch may own several drawings. The last enabled surface is drawn on top. */
export function portalStack(portal: ProjectPortalMapDef, visible: ReadonlySet<string>) {
  const rasters = portal.rasterLayers.filter((layer) => visible.has(layer.id))
  return {
    rasters,
    context: portal.contextLayers.filter((layer) => visible.has(layer.id)),
    top: rasters.at(-1),
  }
}
