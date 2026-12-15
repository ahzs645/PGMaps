import type { MiniAppManifest } from './miniApp'

export function miniMapSearchText(map: MiniAppManifest) {
  return ['mini maps', map.title, map.description, ...map.layers.map((layer) => layer.label)].join(' ').toLowerCase()
}

export function miniMapMatches(text: string, query: string) {
  return query
    .toLowerCase()
    .trim()
    .split(/\s+/)
    .every((word) => text.includes(word))
}

export function miniMapSummary({ layers }: MiniAppManifest) {
  const total = layers.reduce((count, layer) => count + layer.count, 0)
  return (
    layers.length +
    (layers.length === 1 ? ' layer' : ' layers') +
    ' · ' +
    total.toLocaleString('en-CA') +
    (total === 1 ? ' feature' : ' features')
  )
}
