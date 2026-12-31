import { landingNames, markingRules, type Landing, type TreeRule } from './trees/replay'

export const sections = {
  trees: 'Tree replay',
  terrain: 'Terrain',
  crews: 'Crew schedules',
  mills: 'Mill routing',
  history: 'HectaresBC',
  projects: 'Research',
}

export type Panel = keyof typeof sections
export type Site = 'q' | 'pg'
export type Selection = { view: Panel; site: Site; rule: TreeRule; landing: Landing }

function choice<T extends string>(options: Record<T, string>, key: string | null, fallback: T): T {
  return key && Object.prototype.hasOwnProperty.call(options, key) ? (key as T) : fallback
}

export function readSelection(params: URLSearchParams): Selection {
  const id = params.get('site')
  return {
    site: id === 'prince-george' || id === 'pg' ? 'pg' : 'q',
    view: choice(sections, params.get('view'), 'trees'),
    rule: choice(markingRules, params.get('rule'), 'below30'),
    landing: choice(landingNames, params.get('landing'), 'MID'),
  }
}

// These are bookmarkable scenario inputs. Playback time, search and other
// panel-local controls do not go in the URL or trigger additional data reads.
export function changeSelection(params: URLSearchParams, patch: Partial<Selection>) {
  const next = new URLSearchParams(params)
  const { site, view, rule, landing } = { ...readSelection(params), ...patch }
  if (site === 'pg') next.delete('crown')
  next.set('site', site === 'pg' ? 'prince-george' : 'quesnel')
  next.set('view', view)
  next.set('rule', rule)
  next.set('landing', landing)
  return next
}
