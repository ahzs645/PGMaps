import type { ProjectPackage, ProjectKind, ProjectTheme } from '@/lib/projectPackages'
// A project's theme is the package's own identity, so it stays fixed under an Appearance theme.
export const THEME_ICON: Record<ProjectTheme, string> = {
  cyan: 'fixed-palette bg-cyan-600',
  amber: 'bg-amber-600',
  emerald: 'bg-emerald-600',
  blue: 'fixed-palette bg-blue-600',
  slate: 'bg-slate-600',
}

export const KIND_LABELS: Record<ProjectKind, string> = {
  'map-story': 'Map story',
  'raster-story': 'Raster story',
  'index-preset': 'Index preset',
  'research-pack': 'Research pack',
}

export function iconClass(project: ProjectPackage): string {
  return THEME_ICON[project.theme]
}

/**
 * Whether a package's scenes are worth listing beside its Layers tab. In this
 * workspace a scene only sets which layers are visible, so scenes that between
 * them vary a single layer (the score packages' Overview/Surface/Recipe, which
 * only switch the facility points) repeat that layer's own toggle.
 */
export function scenesAddToLayers(project: Pick<ProjectPackage, 'scenes'>): boolean {
  if (project.scenes.length < 2) return false
  const sets = project.scenes.map((scene) => new Set(scene.visibleLayerIds))
  const varied = new Set<string>()
  for (const set of sets) {
    for (const id of set) if (sets.some((other) => !other.has(id))) varied.add(id)
  }
  return varied.size > 1
}
