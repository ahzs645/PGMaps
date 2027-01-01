import { attributeCategory } from '@/lib/featureAttributes'
import type { Vector } from './analysis'

/** OGR can expose a mixed GeoJSON column as JSON, which QGIS reads as NULL
 * even for its numeric rows. Copy only the fields whose type or whitespace
 * would change the category, numeric rule or label shown in the preview.
 * The source properties remain available for editing and reanalysis. */
export function qgisFields({ style, labelField, features }: Vector) {
  const copies: { source: string; target: string; numeric: boolean }[] = []
  let used: Set<string> | undefined

  function field(source: string, role: 'value' | 'category' | 'label') {
    if (!source) return source
    const numeric = role === 'value'
    const existing = copies.find((copy) => copy.source === source && copy.numeric === numeric)
    if (existing) return existing.target
    let type: string | undefined = numeric ? 'number' : undefined
    const needsCopy = features.some(({ properties }) => {
      const value = properties?.[source]
      if (value == null) return false
      // SVG trims labels. QGIS label fields are literal, and even its category
      // trim() leaves a trailing byte order mark behind after concatenated CSVs.
      if (typeof value === 'string' && (role === 'label' || value.includes('\uFEFF')) && value.trim() !== value)
        return true
      type ??= typeof value
      return typeof value !== type
    })
    if (!needsCopy) return source

    if (!used) {
      used = new Set()
      for (const { properties } of features)
        for (const key of Object.keys(properties ?? {})) used.add(key.toLowerCase())
    }
    let target = 'pgmaps_' + role
    while (used.has(target)) target += '_'
    used.add(target)
    copies.push({ source, target, numeric })
    return target
  }

  if (style.type !== 'simple') {
    const column = field(style.column, style.type === 'categories' ? 'category' : 'value')
    if (column !== style.column) style = { ...style, column }
  }
  return {
    rendering: { style, labelField: field(labelField, 'label') },
    // Generating the QML only needs field names. Copy rows when writing GeoJSON.
    features() {
      if (!copies.length) return features
      return features.map((feature) => {
        const properties = { ...feature.properties }
        for (const { source, target, numeric } of copies) {
          const value = properties[source]
          properties[target] = numeric ? (Number.isFinite(value) ? value : null) : attributeCategory(value)
        }
        return { ...feature, properties }
      })
    },
  }
}
