import { exampleCatalogue, recipeBoundaryLabel } from '@/maps/scorebuilder/lib/recipeCatalogue'
import { SCORE_PRESETS } from '@/maps/scorebuilder/constants/presets'
import { showsIndexMonitors } from '@/maps/scorebuilder/lib/indexMonitors'
import { editedWeights, modelFor, studySources, type Model, type Edits } from './model'
import { acceptsStudy } from './projectStudy'

export function sourceTitle(model: Model) {
  return (
    exampleCatalogue.find((entry) => entry.slug === model.slug)?.example.label ??
    SCORE_PRESETS.find((entry) => entry.key === model.recipe?.presetKey)?.label ??
    model.slug.replaceAll('-', ' ')
  )
}

export function alternateSystems(model: Model) {
  const current = model.rows[0].region.level
  return [...new Set(studySources().map((s) => s.level))]
    .filter((level) => level !== current)
    .map((level) => ({ level, label: recipeBoundaryLabel(level) }))
    .sort((a, b) => a.label.localeCompare(b.label))
}

// Reject incompatible settings directly from the packed headers. Expanding
// even one provincial candidate involves hundreds of thousands of cells.
function compatible(
  current: Model,
  target: { settings: Pick<Model['settings'], 'aggregation' | 'missingData'>; recipe: Model['recipe'] },
  edits: Edits,
  weights: Model['weights'],
) {
  if (edits.points || edits.recipes?.some((c) => c.values) || edits.surface) return false
  const method = edits.additive ? 'additive' : current.settings.aggregation
  if (method !== 'additive' && (target.settings.aggregation !== method || method !== 'geometric')) return false
  if (target.settings.missingData !== current.settings.missingData) return false
  return (
    !showsIndexMonitors(weights) ||
    JSON.stringify(target.recipe?.selectedNetworks) === JSON.stringify(current.recipe?.selectedNetworks)
  )
}

// Scores and point aggregates are specific to a geography. Never copy a value or
// silently drop a weighted metric. Only carry the formula across compatible sources.
export function transferStudy(original: Model, current: Model, target: Model, edits: Edits) {
  const weights = editedWeights(current, edits)
  if (!compatible(current, target, edits, weights)) return
  const method = edits.additive ? 'additive' : current.settings.aggregation
  const next: Edits = {
    boundary: target.slug === original.slug ? undefined : target.slug,
    normal: edits.normal ?? current.settings.normalization,
    additive: method === 'additive' && target.settings.aggregation !== 'additive',
    recipes: edits.recipes,
    weights: Object.fromEntries(
      Object.entries(weights).filter(
        ([key, value]) => !!value || !!target.weights[key] || edits.recipes?.some((c) => c.recipe.id === key),
      ),
    ),
  }
  return acceptsStudy(target, next) ? next : undefined
}

export function selectSystem(original: Model, current: Model, level: string, edits: Edits) {
  const weights = editedWeights(current, edits)
  // Prefer the original source when switching back, then the closest captured recipe.
  const candidates = studySources()
    .filter((s) => s.level === level)
    .map((s) => {
      const active = Object.keys(s.recipe.weights).filter((k) => s.recipe.weights[k])
      const overlap = active.filter((k) => weights[k]).length
      return { ...s, fit: s.slug === original.slug ? Infinity : overlap * 1000 + active.length }
    })
    .sort((a, b) => b.fit - a.fit)
  let fallback: Model | undefined
  for (const candidate of candidates) {
    // Always load a fallback, even if it requires a fresh recipe.
    if (fallback && !compatible(current, candidate, edits, weights)) continue
    const { slug } = candidate
    const target = slug === original.slug ? original : modelFor(slug)
    if (!target?.recipe || !target.rows.length) continue
    fallback ??= target
    const next = transferStudy(original, current, target, edits)
    if (next) return { target, next, transferred: true }
    // This panel offers only one source per system. If the original recipe
    // cannot be carried back, restoring the project's published inputs wins.
    if (target === original) break
  }
  if (!fallback) throw Error('No matching regional inputs are installed.')
  const next: Edits = { weights: {}, boundary: fallback === original ? undefined : fallback.slug }
  return { target: fallback, next, transferred: false }
}
