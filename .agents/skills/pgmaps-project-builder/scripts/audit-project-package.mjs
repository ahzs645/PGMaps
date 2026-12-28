#!/usr/bin/env node
import { validateImportedStory } from '../../../../src/maps/project-story/editorial/model/validateImport.mjs'
/* global process, console, URL */

import { gunzipSync } from 'node:zlib'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { validateEditorialDocument } from '../../../../src/maps/project-story/editorial/model/validate.mjs'

const args = process.argv.slice(2)
const draftMode = args.includes('--draft')
const packagePath = args.find((argument) => !argument.startsWith('--'))
if (!packagePath) {
  console.error('Usage: node audit-project-package.mjs <package.json> [--draft]')
  process.exit(2)
}

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..')
// Resolve the hosted story against the same vendor mappings used by the local data sync.
// The Prague files are deliberately absent from public/data in an ordinary checkout.
function storyFile(url) {
  const path = url.slice('/data/'.length)
  if (path.startsWith('story-documents/prague/') && !path.split('/').includes('..')) {
    const root = resolve(repoRoot, 'vendor/pgmaps-story-prague')
    const config = resolve(root, 'pages/site.json')
    if (existsSync(config)) {
      for (const [source, target] of JSON.parse(readFileSync(config, 'utf8')).mappings) {
        if (path === target || path.startsWith(target + '/')) {
          return resolve(root, source, path.slice(target.length + 1))
        }
      }
    }
  }
  return resolve(repoRoot, 'public', '.' + url)
}

const absolutePackagePath = resolve(process.cwd(), packagePath)
const errors = []
const warnings = []
const placeholderPattern = /^(?:tbd|todo|unknown|n\/?a|placeholder|developer review)$/i
const projectKinds = new Set(['map-story', 'raster-story', 'index-preset', 'research-pack'])
const projectThemes = new Set(['cyan', 'amber', 'emerald', 'blue', 'slate'])

let project
try {
  project = JSON.parse(readFileSync(absolutePackagePath, 'utf8'))
} catch (error) {
  console.error(`Could not read ${absolutePackagePath}: ${error instanceof Error ? error.message : String(error)}`)
  process.exit(2)
}

const requireString = (object, key, scope = 'package') => {
  if (typeof object?.[key] !== 'string' || object[key].trim() === '') {
    errors.push(`${scope}.${key} must be a non-empty string`)
    return false
  }
  return true
}

const flagPlaceholder = (value, scope) => {
  if (typeof value !== 'string' || !placeholderPattern.test(value.trim())) return
  const message = `${scope} contains unresolved placeholder text: ${JSON.stringify(value)}`
  if (draftMode) warnings.push(message)
  else errors.push(`${message}; use --draft only for an explicitly incomplete review artifact`)
}

const requireFiniteNumber = (object, key, scope) => {
  if (typeof object?.[key] !== 'number' || !Number.isFinite(object[key])) {
    errors.push(`${scope}.${key} must be a finite number`)
    return false
  }
  return true
}

const isHttpsUrl = (value) => {
  if (typeof value !== 'string') return false
  try {
    return new URL(value).protocol === 'https:'
  } catch {
    return false
  }
}

const isExplorerUrl = (value) => (typeof value === 'string' && value.startsWith('/data/')) || isHttpsUrl(value)

const validateTemplate = (value, scope) => {
  if (typeof value !== 'string' || value.trim() === '') {
    errors.push(`${scope} must be a non-empty string`)
    return
  }
  const tokens = [...value.matchAll(/\{([^{}]+)\}/g)].map((match) => match[1])
  for (const token of tokens) {
    if (token !== 'count') errors.push(`${scope} uses unsupported template token {${token}}`)
  }
}

for (const key of ['slug', 'title', 'kind', 'theme', 'owner', 'updated', 'region', 'status', 'summary', 'sourceNote']) {
  requireString(project, key)
}
for (const key of ['owner', 'updated', 'region', 'status', 'summary', 'sourceNote']) {
  flagPlaceholder(project[key], `package.${key}`)
}
if (project.version !== 1) errors.push('package.version must be 1')
if (typeof project.slug === 'string' && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(project.slug)) {
  errors.push('package.slug must use lowercase kebab-case')
}
if (typeof project.kind === 'string' && !projectKinds.has(project.kind))
  errors.push(`unsupported package.kind ${project.kind}`)
if (typeof project.theme === 'string' && !projectThemes.has(project.theme))
  errors.push(`unsupported package.theme ${project.theme}`)
for (const key of ['catalogMetrics', 'layers', 'scenes', 'files']) {
  if (!Array.isArray(project[key])) errors.push(`package.${key} must be an array`)
}
if (Array.isArray(project.catalogMetrics)) {
  if (project.kind === 'research-pack' && project.catalogMetrics.length === 0) {
    const message = 'research-pack catalogMetrics is empty; add sourced metrics before registration'
    if (draftMode) warnings.push(message)
    else errors.push(message)
  }
  project.catalogMetrics.forEach((metric, index) => {
    requireString(metric, 'label', `package.catalogMetrics[${index}]`)
    requireString(metric, 'value', `package.catalogMetrics[${index}]`)
    flagPlaceholder(metric?.value, `package.catalogMetrics[${index}].value`)
  })
}

const featureRegistry = {
  'summary-stats': {
    component: 'src/maps/project-explorer/features/SummaryStatsFeature.tsx',
    reference: '.agents/skills/pgmaps-project-builder/references/map-explorer-features/summary-stats.md',
  },
  timeline: {
    component: 'src/maps/project-explorer/features/TimelineFeature.tsx',
    reference: '.agents/skills/pgmaps-project-builder/references/map-explorer-features/timeline.md',
  },
  'category-filter': {
    component: 'src/maps/project-explorer/features/CategoryFilterFeature.tsx',
    reference: '.agents/skills/pgmaps-project-builder/references/map-explorer-features/category-filter.md',
  },
  'aggregate-records': {
    component: 'src/maps/project-explorer/features/AggregateRecordsFeature.tsx',
    reference: '.agents/skills/pgmaps-project-builder/references/map-explorer-features/aggregate-records.md',
  },
  'aggregate-boundary': {
    component: 'src/maps/project-explorer/features/AggregateBoundaryFeature.tsx',
    reference: '.agents/skills/pgmaps-project-builder/references/map-explorer-features/aggregate-boundary.md',
  },
  search: {
    component: 'src/maps/project-explorer/features/SearchFeature.tsx',
    reference: '.agents/skills/pgmaps-project-builder/references/map-explorer-features/search.md',
  },
  'ranked-list': {
    component: 'src/maps/project-explorer/features/RankedListFeature.tsx',
    reference: '.agents/skills/pgmaps-project-builder/references/map-explorer-features/ranked-list.md',
  },
  'point-table': {
    component: 'src/maps/project-explorer/features/PointTableFeature.tsx',
    reference: '.agents/skills/pgmaps-project-builder/references/map-explorer-features/point-table.md',
  },
  'line-overlays': {
    component: 'src/maps/project-explorer/features/LineOverlaysFeature.tsx',
    reference: '.agents/skills/pgmaps-project-builder/references/map-explorer-features/line-overlays.md',
  },
  'map-legend': {
    component: 'src/maps/project-explorer/features/MapLegendFeature.tsx',
    reference: '.agents/skills/pgmaps-project-builder/references/map-explorer-features/map-legend.md',
  },
  'location-popup': {
    component: 'src/maps/project-explorer/features/LocationPopupFeature.tsx',
    reference: '.agents/skills/pgmaps-project-builder/references/map-explorer-features/location-popup.md',
  },
}

const coverage = []
let mode = 'catalog-only'

if (project.workspace?.type === 'linked-maps') {
  const { schema, initial, data } = project.workspace
  mode = 'linked-maps-v1'
  if (schema !== mode) errors.push('workspace.schema must be linked-maps-v1')
  const component = 'src/maps/project-linked/ProjectLinkedMaps.tsx'
  const reference = 'docs/project-linked-maps.md'
  const componentExists = existsSync(resolve(repoRoot, component))
  const referenceExists = existsSync(resolve(repoRoot, reference))
  coverage.push({ type: mode, component, reference, componentExists, referenceExists })
  if (!componentExists || !referenceExists) errors.push('Missing linked map renderer or documentation')
  if (
    !Array.isArray(initial) ||
    !initial.length ||
    initial.length > 16 ||
    new Set(initial).size !== initial.length ||
    !initial.every((id) => typeof id === 'string' && /^[a-z0-9-]+$/.test(id))
  ) {
    errors.push('workspace.initial needs 1–16 unique dataset IDs')
  }
  if (typeof data !== 'string' || !/^\/data\/linked-maps\/[a-z0-9-]+\.json(?:\.gz)?$/.test(data)) {
    errors.push('Expected a local linked-maps JSON dataset')
  } else {
    try {
      const bytes = readFileSync(resolve(repoRoot, 'public' + data))
      const source = JSON.parse((data.endsWith('.gz') ? gunzipSync(bytes) : bytes).toString())
      const ids = new Set(source.metrics.map((m) => m.id))
      if (
        source.schema !== 'linked-areas-v1' ||
        !source.features.length ||
        ids.size !== source.metrics.length ||
        !source.features.every((f) => f.values.length === ids.size) ||
        !initial.every((id) => ids.has(id))
      )
        errors.push('The linked area data and package disagree')
    } catch {
      errors.push('Missing or unreadable linked area data. Build it before auditing with npm run projects:linked.')
    }
  }
} else if (project.workspace?.type === 'map-explorer') {
  mode = project.workspace.schema ?? 'map-explorer (missing schema)'
  if (project.workspace.schema !== 'map-explorer-v1') errors.push('workspace.schema must be map-explorer-v1')
  const source = project.workspace.data
  switch (source?.adapter) {
    case 'research-records-v1':
      if (!isHttpsUrl(source.baseUrl)) errors.push('workspace.data.baseUrl must be HTTPS')
      for (const fileKey of ['overview', 'records', 'locations', 'timeline']) {
        requireString(source.files, fileKey, 'workspace.data.files')
      }
      break
    case 'iea-hubs-v1':
      if (!isExplorerUrl(source.baseUrl)) errors.push('workspace.data.baseUrl must be a /data/ path or HTTPS URL')
      if (!/^[\w-]+\.json(\.gz)?$/.test(source.files?.records))
        errors.push('workspace.data.files.records must be a JSON or gzipped JSON filename')
      break
    case 'geojson-points-v1':
      if (!(typeof source.url === 'string' && source.url.startsWith('/data/')) && !isHttpsUrl(source.url)) {
        errors.push('workspace.data.url must be a /data/ path or HTTPS URL')
      }
      break
    default:
      errors.push('map-explorer-v1 requires data.adapter research-records-v1, geojson-points-v1 or iea-hubs-v1')
  }
  const categories = project.workspace.data?.categories
  if (!Array.isArray(categories) || categories.length === 0) {
    errors.push('workspace.data.categories must contain at least one category')
  } else {
    const categoryIds = new Set()
    categories.forEach((category, index) => {
      const scope = `workspace.data.categories[${index}]`
      requireString(category, 'id', scope)
      requireString(category, 'label', scope)
      requireString(category, 'color', scope)
      if (typeof category?.id === 'string' && categoryIds.has(category.id)) {
        errors.push(`${scope}.id duplicates category ${category.id}`)
      }
      categoryIds.add(category?.id)
    })
  }
  if (!Array.isArray(project.workspace.data?.aggregateLocationIds)) {
    errors.push('workspace.data.aggregateLocationIds must be an array')
  } else if (project.workspace.data.aggregateLocationIds.some((id) => typeof id !== 'string' || id.trim() === '')) {
    errors.push('workspace.data.aggregateLocationIds must contain only non-empty strings')
  }

  const map = project.workspace.map
  const center = map?.center
  if (
    !Array.isArray(center) ||
    center.length !== 2 ||
    !center.every((coordinate) => typeof coordinate === 'number' && Number.isFinite(coordinate)) ||
    center[0] < -180 ||
    center[0] > 180 ||
    center[1] < -90 ||
    center[1] > 90
  ) {
    errors.push('workspace.map.center must be a valid [longitude, latitude] pair')
  }
  const hasZoom = requireFiniteNumber(map, 'zoom', 'workspace.map')
  const hasMinZoom = requireFiniteNumber(map, 'minZoom', 'workspace.map')
  const hasMaxZoom = requireFiniteNumber(map, 'maxZoom', 'workspace.map')
  if (hasMinZoom && hasMaxZoom && map.minZoom > map.maxZoom) {
    errors.push('workspace.map.minZoom must not exceed maxZoom')
  }
  if (hasZoom && hasMinZoom && map.zoom < map.minZoom) errors.push('workspace.map.zoom must be at least minZoom')
  if (hasZoom && hasMaxZoom && map.zoom > map.maxZoom) errors.push('workspace.map.zoom must not exceed maxZoom')

  for (const key of [
    'recordSingular',
    'recordPlural',
    'locationSingular',
    'locationPlural',
    'yearPlural',
    'loading',
    'unavailable',
  ]) {
    requireString(project.workspace.labels, key, 'workspace.labels')
  }
  if (!Array.isArray(project.workspace.features)) {
    errors.push('workspace.features must be an array')
  } else if (project.workspace.features.length === 0) {
    errors.push('workspace.features must contain at least one feature')
  } else {
    const seen = new Set()
    for (const feature of project.workspace.features) {
      const type = feature?.type
      if (typeof type !== 'string') {
        errors.push('every workspace feature needs a string type')
        continue
      }
      if (seen.has(type)) warnings.push(`feature ${type} appears more than once`)
      seen.add(type)
      const registration = featureRegistry[type]
      if (!registration) {
        errors.push(`feature ${type} has no registered component/reference`)
        continue
      }
      const componentExists = existsSync(resolve(repoRoot, registration.component))
      const referenceExists = existsSync(resolve(repoRoot, registration.reference))
      if (!componentExists) errors.push(`feature ${type} component is missing: ${registration.component}`)
      if (!referenceExists) errors.push(`feature ${type} reference is missing: ${registration.reference}`)
      coverage.push({ type, ...registration, componentExists, referenceExists })

      const scope = `workspace.features[${project.workspace.features.indexOf(feature)}]`
      switch (type) {
        case 'summary-stats': {
          if (!Array.isArray(feature.items) || feature.items.length === 0) {
            errors.push(`${scope}.items must contain at least one summary metric`)
            break
          }
          const allowedMetrics = new Set(['records', 'locations', 'year-range', 'groups'])
          const allowedIcons = new Set(['book-open', 'map-pin', 'calendar', 'globe'])
          feature.items.forEach((item, index) => {
            if (!allowedMetrics.has(item?.metric)) errors.push(`${scope}.items[${index}].metric is unsupported`)
            requireString(item, 'label', `${scope}.items[${index}]`)
            if (!allowedIcons.has(item?.icon)) errors.push(`${scope}.items[${index}].icon is unsupported`)
          })
          break
        }
        case 'timeline':
          requireString(feature, 'title', scope)
          requireString(feature, 'showLabel', scope)
          requireString(feature, 'hideLabel', scope)
          if (feature.granularity !== 'decade') errors.push(`${scope}.granularity must be decade`)
          break
        case 'category-filter':
          requireString(feature, 'title', scope)
          break
        case 'aggregate-records':
          validateTemplate(feature.triggerTemplate, `${scope}.triggerTemplate`)
          requireString(feature, 'modalTitle', scope)
          validateTemplate(feature.modalDescription, `${scope}.modalDescription`)
          break
        case 'aggregate-boundary':
          for (const key of ['title', 'data', 'idProperty', 'featureId', 'description'])
            requireString(feature, key, scope)
          if (!(typeof feature.data === 'string' && feature.data.startsWith('/data/')) && !isHttpsUrl(feature.data))
            errors.push(`${scope}.data must be a /data/ path or HTTPS URL`)
          break
        case 'search': {
          requireString(feature, 'placeholder', scope)
          const allowedFields = new Set(['title', 'author', 'tags'])
          if (!Array.isArray(feature.fields) || feature.fields.length === 0) {
            errors.push(`${scope}.fields must contain at least one search field`)
          } else if (feature.fields.some((field) => !allowedFields.has(field))) {
            errors.push(`${scope}.fields contains an unsupported search field`)
          }
          break
        }
        case 'ranked-list':
          requireString(feature, 'title', scope)
          if (!Number.isInteger(feature.limit) || feature.limit < 1)
            errors.push(`${scope}.limit must be a positive integer`)
          break
        case 'point-table':
          requireString(feature, 'title', scope)
          requireString(feature, 'groupLabel', scope)
          if (source?.adapter !== 'iea-hubs-v1') errors.push(`${scope} needs an adapter with measured points`)
          if (!Number.isInteger(feature.limit) || feature.limit < 1 || feature.limit > 100)
            errors.push(`${scope}.limit must be an integer from 1 to 100`)
          break
        case 'line-overlays': {
          requireString(feature, 'title', scope)
          if (!Array.isArray(feature.layers) || !feature.layers.length) {
            errors.push(`${scope}.layers must contain at least one line overlay`)
            break
          }
          const ids = new Set()
          feature.layers.forEach((layer, index) => {
            const path = `${scope}.layers[${index}]`
            for (const key of ['id', 'label', 'color', 'credit']) requireString(layer, key, path)
            if (!/^[a-z0-9-]+$/.test(layer?.id) || ids.has(layer?.id)) errors.push(`${path}.id must be unique and lowercase`)
            ids.add(layer?.id)
            if (!/^#[0-9a-f]{6}$/i.test(layer?.color)) errors.push(`${path}.color must be a six-digit hex colour`)
            if (layer?.visible !== undefined && typeof layer.visible !== 'boolean') errors.push(`${path}.visible must be boolean`)
            if (layer?.format === 'geojson') {
              if (!isExplorerUrl(layer.data)) errors.push(`${path}.data must be a /data/ path or HTTPS URL`)
            } else if (layer?.format === 'vector') {
              if (!isHttpsUrl(layer.tiles) || !['{z}', '{x}', '{y}'].every(token => layer.tiles.includes(token)))
                errors.push(`${path}.tiles must be an HTTPS XYZ template`)
              requireString(layer, 'sourceLayer', path)
              requireString(layer.minimum, 'field', `${path}.minimum`)
              requireFiniteNumber(layer.minimum, 'value', `${path}.minimum`)
            } else errors.push(`${path}.format must be geojson or vector`)
          })
          break
        }
        case 'map-legend':
          requireString(feature, 'title', scope)
          if (feature.description !== undefined && typeof feature.description !== 'string') {
            errors.push(`${scope}.description must be a string when provided`)
          }
          break
        case 'location-popup':
          if (!Number.isInteger(feature.maxCategories) || feature.maxCategories < 1) {
            errors.push(`${scope}.maxCategories must be a positive integer`)
          }
          break
      }
    }
  }
} else if (project.workspace?.type === 'story-map') {
  mode = project.workspace.schema ?? 'story-map (missing schema)'
  if (project.workspace.schema !== 'story-map-v1') errors.push('workspace.schema must be story-map-v1')
  const workspace = project.workspace
  const document = workspace.document
  if (document !== undefined) {
    if (document.basemap !== undefined && !['source', 'pgmaps-dark', 'pgmaps'].includes(document.basemap))
      errors.push('workspace.document.basemap must be source, pgmaps-dark or pgmaps')
    if (!['arcgis-story-document-v1', 'pgmaps-editorial-v1'].includes(document?.schema))
      errors.push('workspace.document.schema must be arcgis-story-document-v1 or pgmaps-editorial-v1')
    if (typeof document?.data !== 'string' || !(document.data.startsWith('/data/') || isHttpsUrl(document.data)))
      errors.push('workspace.document.data must be a /data/ path or HTTPS URL')
    else if (document.data.startsWith('/data/')) {
      const documentPath = storyFile(document.data)
      try {
        const graph = JSON.parse(readFileSync(documentPath, 'utf8'))
        if (document.schema === 'pgmaps-editorial-v1') {
          errors.push(...validateEditorialDocument(graph))
          const checkFiles = (value) => {
            if (Array.isArray(value)) {
              value.forEach(checkFiles)
              return
            }
            if (!value || typeof value !== 'object') return
            for (const [key, child] of Object.entries(value)) {
              if (
                ['src', 'poster', 'video', 'data'].includes(key) &&
                typeof child === 'string' &&
                child.startsWith('/data/') &&
                !existsSync(storyFile(child))
              )
                errors.push(`Native story file missing: ${child}`)
              checkFiles(child)
            }
          }
          checkFiles(graph)
        } else {
          errors.push(...validateImportedStory(graph))
          if (
            typeof graph.root !== 'string' ||
            !graph.nodes?.[graph.root] ||
            !graph.resources ||
            !Array.isArray(graph.actions)
          )
            errors.push('Editorial document requires root, nodes, resources and actions')
          const nodeTypes = new Set([
            'story',
            'storycover',
            'navigation',
            'text',
            'image',
            'video',
            'separator',
            'button',
            'carousel',
            'immersive',
            'immersive-slide',
            'immersive-narrative-panel',
            'webmap',
            'swipe',
            'tour',
            'tour-map',
            'credits',
            'attribution',
          ])
          for (const [id, node] of Object.entries(graph.nodes ?? {})) {
            if (!nodeTypes.has(node.type)) errors.push(`Editorial node ${id} uses unsupported type ${node.type}`)
            for (const child of node.children ?? [])
              if (!graph.nodes[child]) errors.push(`Editorial node ${id} references missing child ${child}`)
          }
          for (const resource of Object.values(graph.resources ?? {})) {
            const url = resource.data?.url
            if (url?.startsWith('/data/') && !existsSync(storyFile(url))) errors.push(`Editorial media missing: ${url}`)
          }
        }
      } catch (error) {
        errors.push(`Cannot read editorial document: ${error.message}`)
      }
    }
  }
  const map = workspace.map
  const center = map?.center
  if (
    !Array.isArray(center) ||
    center.length !== 2 ||
    !center.every((coordinate) => typeof coordinate === 'number' && Number.isFinite(coordinate)) ||
    center[0] < -180 ||
    center[0] > 180 ||
    center[1] < -90 ||
    center[1] > 90
  ) {
    errors.push('workspace.map.center must be a valid [longitude, latitude] pair')
  }
  const hasZoom = requireFiniteNumber(map, 'zoom', 'workspace.map')
  const hasMinZoom = requireFiniteNumber(map, 'minZoom', 'workspace.map')
  const hasMaxZoom = requireFiniteNumber(map, 'maxZoom', 'workspace.map')
  if (hasMinZoom && hasMaxZoom && map.minZoom > map.maxZoom) {
    errors.push('workspace.map.minZoom must not exceed maxZoom')
  }
  if (hasZoom && hasMinZoom && map.zoom < map.minZoom) errors.push('workspace.map.zoom must be at least minZoom')
  if (hasZoom && hasMaxZoom && map.zoom > map.maxZoom) errors.push('workspace.map.zoom must not exceed maxZoom')
  if (map?.basemap !== undefined && !['auto', 'light', 'dark'].includes(map.basemap)) {
    errors.push('workspace.map.basemap must be auto, light, or dark when provided')
  }

  if (workspace.options !== undefined) {
    const options = workspace.options
    const allowedOptions = {
      layout: ['panel', 'scrolly', 'slides', 'sidecar'],
      sidecarVariant: ['docked', 'floating', 'slideshow'],
      storyTheme: ['paper', 'ink'],
      narrativeSide: ['left', 'right'],
      narrativeWidth: ['medium', 'large'],
      sceneTransition: ['ease', 'fly', 'jump'],
      mobileSheet: ['collapsed', 'half', 'full'],
      legendCollapsed: ['auto', 'always', 'never'],
      mapControls: ['auto', 'hidden'],
      cameraFit: ['auto', 'off'],
      slidesSwipeHint: ['off', 'pane', 'fullscreen', true],
    }
    for (const [key, allowed] of Object.entries(allowedOptions)) {
      if (options[key] !== undefined && !allowed.includes(options[key])) {
        errors.push(`workspace.options.${key} has an unsupported value`)
      }
    }
    if (
      options.sceneTransitionMs !== undefined &&
      (typeof options.sceneTransitionMs !== 'number' ||
        !Number.isFinite(options.sceneTransitionMs) ||
        options.sceneTransitionMs < 0 ||
        options.sceneTransitionMs > 5000)
    ) {
      errors.push('workspace.options.sceneTransitionMs must be between 0 and 5000')
    }
    for (const key of ['mobilePeekSceneText', 'mobilePeekTicker', 'storyCover', 'chapterNavigation', 'sectionUrl']) {
      if (options[key] !== undefined && typeof options[key] !== 'boolean') {
        errors.push(`workspace.options.${key} must be boolean when provided`)
      }
    }
  }

  const topLayerIds = new Set()
  if (Array.isArray(project.layers)) {
    project.layers.forEach((layer, index) => {
      requireString(layer, 'id', `package.layers[${index}]`)
      if (typeof layer?.id === 'string' && topLayerIds.has(layer.id)) {
        errors.push(`package.layers[${index}].id duplicates layer ${layer.id}`)
      }
      topLayerIds.add(layer?.id)
    })
  }

  const storyLayerIds = new Set()
  if (!Array.isArray(workspace.layers) || (workspace.layers.length === 0 && !document)) {
    errors.push('workspace.layers must contain at least one layer unless an editorial document supplies its maps')
  } else {
    workspace.layers.forEach((layer, index) => {
      const scope = `workspace.layers[${index}]`
      for (const key of ['id', 'data', 'idProperty', 'labelProperty', 'fillColor', 'lineColor']) {
        requireString(layer, key, scope)
      }
      if (typeof layer?.id === 'string' && storyLayerIds.has(layer.id)) {
        errors.push(`${scope}.id duplicates story layer ${layer.id}`)
      }
      storyLayerIds.add(layer?.id)
      if (typeof layer?.id === 'string' && !topLayerIds.has(layer.id)) {
        errors.push(`${scope}.id ${layer.id} is missing from package.layers`)
      }
      if (
        typeof layer?.data === 'string' &&
        !((layer.data.startsWith('/') && !layer.data.startsWith('//')) || isHttpsUrl(layer.data))
      ) {
        errors.push(`${scope}.data must be a repository-root path or HTTPS URL`)
      }
      if (layer?.format === 'pmtiles' && (typeof layer.sourceLayer !== 'string' || layer.sourceLayer.trim() === '')) {
        errors.push(`${scope}.sourceLayer is required for PMTiles`)
      }
      if (layer?.format !== undefined && !['geojson', 'pmtiles', 'climate-grid'].includes(layer.format)) {
        errors.push(`${scope}.format must be geojson, pmtiles or climate-grid when provided`)
      }
      if (layer?.format === 'climate-grid') {
        const c = layer.climate
        const valid =
          c &&
          typeof c.product === 'string' &&
          c.product.trim() &&
          /^\d{4}-\d{4}$/.test(c.horizon ?? '') &&
          [null, 'p10', 'p50', 'p90'].includes(c.percentile) &&
          ['annual', 'spring', 'summer', 'autumn', 'winter'].includes(c.season) &&
          ['absolute', 'source-delta'].includes(c.measure) &&
          (c.measure === 'absolute' ? c.baseline === null : /^\d{4}-\d{4}$/.test(c.baseline ?? '')) &&
          Array.isArray(c.domain) &&
          c.domain.length === 2 &&
          c.domain.every(Number.isFinite) &&
          c.domain[0] < c.domain[1] &&
          Array.isArray(c.colors) &&
          c.colors.length >= 2 &&
          c.colors.length <= 9 &&
          c.colors.every((color) => /^#[\da-f]{6}$/i.test(color)) &&
          (c.breaks === undefined ||
            (Array.isArray(c.breaks) &&
              c.breaks.length === c.colors.length - 1 &&
              c.breaks.every((edge, index) => Number.isFinite(edge) && (index === 0 || edge > c.breaks[index - 1])))) &&
          typeof c.units === 'string' &&
          c.units.trim() &&
          (c.minZoom === undefined || (Number.isFinite(c.minZoom) && c.minZoom >= 0 && c.minZoom <= 22))
        if (!valid)
          errors.push(
            `${scope}.climate must specify an exact band selection, units, fixed increasing domain and 2–9 hex colours`,
          )
      }
      for (const key of ['fillOpacity', 'lineOpacity']) {
        if (typeof layer?.[key] !== 'number' || !Number.isFinite(layer[key]) || layer[key] < 0 || layer[key] > 1) {
          errors.push(`${scope}.${key} must be between 0 and 1`)
        }
      }
      if (typeof layer?.lineWidth !== 'number' || !Number.isFinite(layer.lineWidth) || layer.lineWidth < 0) {
        errors.push(`${scope}.lineWidth must be a non-negative number`)
      }
    })
  }

  const placeIds = new Set()
  if (!Array.isArray(workspace.places)) {
    errors.push('workspace.places must be an array')
  } else {
    workspace.places.forEach((place, index) => {
      const scope = `workspace.places[${index}]`
      requireString(place, 'id', scope)
      requireString(place, 'label', scope)
      if (
        !Array.isArray(place?.coordinates) ||
        place.coordinates.length !== 2 ||
        !place.coordinates.every((coordinate) => typeof coordinate === 'number' && Number.isFinite(coordinate)) ||
        place.coordinates[0] < -180 ||
        place.coordinates[0] > 180 ||
        place.coordinates[1] < -90 ||
        place.coordinates[1] > 90
      ) {
        errors.push(`${scope}.coordinates must be a valid [longitude, latitude] pair`)
      }
      if (typeof place?.id === 'string' && placeIds.has(place.id))
        errors.push(`${scope}.id duplicates place ${place.id}`)
      placeIds.add(place?.id)
    })
  }

  if (!Array.isArray(project.scenes) || project.scenes.length === 0) {
    errors.push('package.scenes must contain at least one scene')
  } else {
    if (
      project.defaultLocale !== undefined ||
      project.translations !== undefined ||
      project.scenes.some((scene) => scene?.id !== undefined)
    ) {
      try {
        const { identifyScenes, readStoryLanguages } = await import('@pgmaps/geo-toolkit/stories/storyLanguage')
        readStoryLanguages({ ...project, scenes: identifyScenes(project.scenes) }, project)
      } catch (error) {
        errors.push(error.message)
      }
    }
    project.scenes.forEach((scene, index) => {
      const scope = `package.scenes[${index}]`
      for (const key of ['label', 'title', 'text', 'focus']) requireString(scene, key, scope)
      if (scene?.presentation !== undefined && !['docked', 'floating', 'slideshow'].includes(scene.presentation)) {
        errors.push(`${scope}.presentation must be docked, floating, or slideshow`)
      }
      if (
        scene?.paragraphs !== undefined &&
        (!Array.isArray(scene.paragraphs) || scene.paragraphs.some((p) => typeof p !== 'string' || !p.trim()))
      ) {
        errors.push(`${scope}.paragraphs must be an array of non-empty strings`)
      }
      if (scene?.mapActions !== undefined) {
        if (!Array.isArray(scene.mapActions) || !scene.mapActions.length)
          errors.push(`${scope}.mapActions must be a non-empty array`)
        else
          scene.mapActions.forEach((action, actionIndex) => {
            const actionScope = `${scope}.mapActions[${actionIndex}]`
            requireString(action, 'label', actionScope)
            if (!Array.isArray(action?.visibleLayerIds)) errors.push(`${actionScope}.visibleLayerIds must be an array`)
            else
              for (const id of action.visibleLayerIds) {
                if (typeof id !== 'string' || !storyLayerIds.has(id))
                  errors.push(`${actionScope}.visibleLayerIds references unknown story layer ${String(id)}`)
              }
            if (action?.camera !== undefined) {
              const camera = action.camera
              if (
                !Array.isArray(camera?.center) ||
                camera.center.length !== 2 ||
                !camera.center.every(Number.isFinite) ||
                !Number.isFinite(camera?.zoom) ||
                camera.zoom < 0 ||
                camera.zoom > 22 ||
                (camera.pitch !== undefined &&
                  (!Number.isFinite(camera.pitch) || camera.pitch < 0 || camera.pitch > 85)) ||
                (camera.bearing !== undefined && !Number.isFinite(camera.bearing))
              ) {
                errors.push(
                  `${actionScope}.camera must have finite center, zoom 0–22, and optional pitch 0–85 and finite bearing`,
                )
              }
            }
          })
      }
      if (scene?.comparison !== undefined) {
        const comparison = scene.comparison
        requireString(comparison, 'leftLabel', `${scope}.comparison`)
        requireString(comparison, 'rightLabel', `${scope}.comparison`)
        if (scene.mapActions !== undefined) errors.push(`${scope} cannot combine comparison and mapActions`)
        for (const key of ['leftLayerIds', 'rightLayerIds']) {
          if (!Array.isArray(comparison?.[key]) || !comparison[key].length) {
            errors.push(`${scope}.comparison.${key} must be a non-empty array`)
          } else
            for (const id of comparison[key]) {
              if (typeof id !== 'string' || !storyLayerIds.has(id))
                errors.push(`${scope}.comparison.${key} references unknown story layer ${String(id)}`)
              else if (!scene.visibleLayerIds?.includes(id))
                errors.push(`${scope}.comparison.${key} layer ${id} must also appear in visibleLayerIds`)
              if (
                Array.isArray(workspace.layers) &&
                workspace.layers.some((layer) => layer.id === id && layer.format === 'climate-grid')
              ) {
                errors.push(`${scope}.comparison.${key} cannot include climate-grid layers`)
              }
            }
        }
      }
      if (!Array.isArray(scene?.visibleLayerIds)) {
        errors.push(`${scope}.visibleLayerIds must be an array`)
      } else {
        for (const layerId of scene.visibleLayerIds) {
          if (typeof layerId !== 'string' || !storyLayerIds.has(layerId)) {
            errors.push(`${scope}.visibleLayerIds references unknown story layer ${String(layerId)}`)
          }
        }
      }
      if (scene?.interaction !== undefined) {
        const block = scene.interaction
        if (!['choices', 'bars', 'hierarchy'].includes(block?.type)) errors.push(`${scope}.interaction.type is invalid`)
        requireString(block, 'title', `${scope}.interaction`)
        if (!Array.isArray(block?.items) || block.items.length === 0)
          errors.push(`${scope}.interaction.items must be non-empty`)
        else
          for (const item of block.items) {
            requireString(item, 'label', `${scope}.interaction item`)
            const targets = project.scenes.filter((s) =>
              item?.sceneId ? s.id === item.sceneId : s.label === item?.sceneLabel,
            )
            if (targets.length !== 1)
              errors.push(
                `${scope}.interaction target must resolve to exactly one scene: ${item?.sceneId ?? item?.sceneLabel}`,
              )
            if (block.type === 'bars' && (!Number.isFinite(item?.share) || item.share < 0 || item.share > 1))
              errors.push(`${scope}.interaction share must be between 0 and 1`)
          }
      }
      if (scene?.placeIds !== undefined) {
        if (!Array.isArray(scene.placeIds)) {
          errors.push(`${scope}.placeIds must be an array when provided`)
        } else {
          for (const placeId of scene.placeIds) {
            if (typeof placeId !== 'string' || !placeIds.has(placeId)) {
              errors.push(`${scope}.placeIds references unknown place ${String(placeId)}`)
            }
          }
        }
      }
      if (scene?.camera !== undefined) {
        const cameraCenter = scene.camera?.center
        if (
          !Array.isArray(cameraCenter) ||
          cameraCenter.length !== 2 ||
          !cameraCenter.every((coordinate) => typeof coordinate === 'number' && Number.isFinite(coordinate)) ||
          !Number.isFinite(scene.camera?.zoom)
        ) {
          errors.push(`${scope}.camera must contain a finite center and zoom`)
        }
      }
      if (scene?.highlights !== undefined) {
        if (!Array.isArray(scene.highlights)) {
          errors.push(`${scope}.highlights must be an array when provided`)
        } else {
          scene.highlights.forEach((highlight, highlightIndex) => {
            const highlightScope = `${scope}.highlights[${highlightIndex}]`
            requireString(highlight, 'layerId', highlightScope)
            requireString(highlight, 'property', highlightScope)
            if (!storyLayerIds.has(highlight?.layerId)) {
              errors.push(`${highlightScope}.layerId references unknown story layer ${String(highlight?.layerId)}`)
            } else if (!scene.visibleLayerIds?.includes(highlight.layerId)) {
              errors.push(`${highlightScope}.layerId must also appear in the scene's visibleLayerIds`)
            }
            if (!Array.isArray(highlight?.values) || highlight.values.length === 0) {
              errors.push(`${highlightScope}.values must contain at least one value`)
            }
          })
        }
      }
      if (scene?.legend !== undefined) {
        if (!Array.isArray(scene.legend)) {
          errors.push(`${scope}.legend must be an array when provided`)
        } else {
          scene.legend.forEach((entry, entryIndex) => {
            const entryScope = `${scope}.legend[${entryIndex}]`
            requireString(entry, 'label', entryScope)
            requireString(entry, 'color', entryScope)
            // A named layer lists the entry under it in the Map layers panel;
            // without one the entry stands for the scene as a whole.
            if (entry?.layerId === undefined) return
            if (!storyLayerIds.has(entry.layerId)) {
              errors.push(`${entryScope}.layerId references unknown story layer ${String(entry.layerId)}`)
            } else if (!scene.visibleLayerIds?.includes(entry.layerId)) {
              errors.push(`${entryScope}.layerId must also appear in the scene's visibleLayerIds`)
            }
          })
        }
      }
      if (scene?.layerOverrides !== undefined) {
        if (
          typeof scene.layerOverrides !== 'object' ||
          scene.layerOverrides === null ||
          Array.isArray(scene.layerOverrides)
        ) {
          errors.push(`${scope}.layerOverrides must be an object when provided`)
        } else {
          for (const layerId of Object.keys(scene.layerOverrides)) {
            if (!storyLayerIds.has(layerId)) errors.push(`${scope}.layerOverrides references unknown layer ${layerId}`)
            else if (!scene.visibleLayerIds?.includes(layerId)) {
              errors.push(`${scope}.layerOverrides.${layerId} must also appear in visibleLayerIds`)
            }
          }
        }
      }
    })
  }
} else if (project.workspace?.type === 'area-explorer') {
  mode = project.workspace.schema ?? 'area-explorer (missing schema)'
  const workspace = project.workspace
  if (workspace.schema !== 'area-explorer-v1') errors.push('workspace.schema must be area-explorer-v1')
  const map = workspace.map
  const center = map?.center
  if (
    !Array.isArray(center) ||
    center.length !== 2 ||
    !center.every((coordinate) => typeof coordinate === 'number' && Number.isFinite(coordinate))
  )
    errors.push('workspace.map.center must be a valid [longitude, latitude] pair')
  requireFiniteNumber(map, 'zoom', 'workspace.map')
  // A path on this site, or HTTPS; a template's {keys} are filled with a placeholder first.
  const isAreaUrl = (value) =>
    typeof value === 'string' &&
    ((value.startsWith('/') && !value.startsWith('//')) || isHttpsUrl(value.replace(/\{[^{}]+\}/g, '0')))
  const checkDataPath = (value, scope) => {
    if (!isAreaUrl(value)) {
      errors.push(`${scope} must be a site path or an HTTPS URL`)
      return
    }
    if (value.startsWith('/data/') && !existsSync(resolve(repoRoot, 'public', value.slice(1).split('?')[0])))
      warnings.push(`${scope} ${value} is not in public/data (run the data sync if a scraper writes it)`)
  }
  const levels = Array.isArray(workspace.levels) ? workspace.levels : []
  if (levels.length === 0) errors.push('workspace.levels must contain at least one level')
  const levelIds = new Set()
  levels.forEach((level, index) => {
    const scope = `workspace.levels[${index}]`
    for (const key of ['id', 'label', 'idProperty', 'nameProperty']) requireString(level, key, scope)
    if (levelIds.has(level?.id)) errors.push(`${scope}.id ${level.id} is used twice`)
    levelIds.add(level?.id)
    checkDataPath(level?.data, `${scope}.data`)
    if (level?.attributes !== undefined) {
      checkDataPath(level.attributes.data, `${scope}.attributes.data`)
      requireString(level.attributes, 'boundaryProperty', `${scope}.attributes`)
      requireString(level.attributes, 'attributeProperty', `${scope}.attributes`)
    }
    if (!Array.isArray(level?.colourBy) || level.colourBy.length === 0)
      errors.push(`${scope}.colourBy must contain at least one colouring`)
    else
      level.colourBy.forEach((colour, colourIndex) => {
        const colourScope = `${scope}.colourBy[${colourIndex}]`
        for (const key of ['id', 'label', 'property']) requireString(colour, key, colourScope)
        if (!Array.isArray(colour?.classes) || colour.classes.length === 0)
          errors.push(`${colourScope}.classes must not be empty`)
        else
          for (const item of colour.classes)
            if (typeof item?.value !== 'string' || !/^#[0-9a-f]{6}$/i.test(item?.color ?? ''))
              errors.push(
                `${colourScope} class ${JSON.stringify(item?.value)} needs a string value and a #rrggbb colour`,
              )
        if (colour?.focusView !== undefined && !['tiles', 'flights', 'density'].includes(colour.focusView))
          errors.push(`${colourScope}.focusView must be tiles, flights or density`)
        if (colour?.hatch !== undefined) {
          requireString(colour.hatch, 'label', `${colourScope}.hatch`)
          if (!/^#[0-9a-f]{6}$/i.test(colour.hatch?.color ?? ''))
            errors.push(`${colourScope}.hatch.color must be a #rrggbb colour`)
          const where = colour.hatch?.where
          if (
            !Array.isArray(where) ||
            !where.length ||
            !where.every((item) => typeof item?.property === 'string' && item.property && Number.isFinite(item.min))
          )
            errors.push(`${colourScope}.hatch.where needs a property and a finite min in every condition`)
        }
      })
    if (!Array.isArray(level?.fields) || level.fields.length === 0)
      errors.push(`${scope}.fields must contain at least one field`)
    else
      for (const field of level.fields) {
        requireString(field, 'property', `${scope}.fields`)
        requireString(field, 'label', `${scope}.fields`)
        if (
          field?.format !== undefined &&
          !['text', 'number', 'percent', 'hectares', 'year', 'years'].includes(field.format)
        )
          errors.push(`${scope}.fields ${field.property} has an unsupported format ${field.format}`)
        if (field?.amount !== undefined && !(field.format === 'percent' && typeof field.amount === 'string'))
          errors.push(`${scope}.fields ${field.property} amount needs a property name and the percent format`)
        if (field?.of !== undefined && !(field.format === 'number' && typeof field.of === 'string'))
          errors.push(`${scope}.fields ${field.property} of needs a property name and the number format`)
      }
    if (
      level?.parts !== undefined &&
      !(
        Number.isInteger(level.parts) &&
        level.parts >= 2 &&
        level.parts <= 12 &&
        /^https:\/\/[^?]+\/(MapServer|FeatureServer)\/\d+\/query(\?|$)/.test(String(level.data))
      )
    )
      errors.push(`${scope}.parts must be 2–12 and its data an HTTPS ArcGIS /query URL`)
    for (const link of level?.links ?? [])
      if (!isAreaUrl(link?.href))
        errors.push(`${scope}.links ${JSON.stringify(link?.label)} must be a site path or HTTPS`)
    for (const list of level?.lists ?? [])
      if (list?.href !== undefined && !isAreaUrl(list.href))
        errors.push(`${scope}.lists ${JSON.stringify(list?.label)} href must be a site path or HTTPS`)
    if (level?.focus !== undefined) {
      if (level.focus.type !== 'lidarbc-tiles') errors.push(`${scope}.focus.type must be lidarbc-tiles`)
      if (level.focus.flown !== undefined)
        for (const key of ['label', 'unflownLabel']) requireString(level.focus.flown, key, `${scope}.focus.flown`)
      if (level.focus.outline !== undefined && !isAreaUrl(level.focus.outline))
        errors.push(`${scope}.focus.outline must be a site path or HTTPS`)
    }
  })
  levels.forEach((level, index) => {
    if (level?.drill !== undefined && !levelIds.has(level.drill.level))
      errors.push(`workspace.levels[${index}].drill.level references unknown level ${String(level.drill.level)}`)
  })
} else if (project.kind === 'index-preset') {
  mode = 'index-preset'
  if (!project.lab || typeof project.lab !== 'object') errors.push('index-preset packages require a lab recipe')
} else if (project.workspace) {
  errors.push(`unsupported workspace.type ${String(project.workspace.type)}`)
}

console.log(`PGMaps project audit: ${project.title ?? absolutePackagePath}`)
console.log(`Mode: ${mode}`)
console.log(`Audit target: ${draftMode ? 'draft structure' : 'repository-ready structure'}`)
if (coverage.length > 0) {
  console.log('Feature coverage:')
  for (const item of coverage) {
    const status = item.componentExists && item.referenceExists ? 'ok' : 'missing'
    console.log(`- ${item.type}: ${status}`)
    console.log(`  component: ${item.component}`)
    console.log(`  reference: ${item.reference}`)
  }
}
for (const warning of warnings) console.warn(`Warning: ${warning}`)
if (errors.length > 0) {
  for (const error of errors) console.error(`Error: ${error}`)
  console.error('Audit failed.')
  process.exit(1)
}
if (draftMode) {
  console.log(
    warnings.length > 0
      ? `Draft structural audit passed with ${warnings.length} warning(s); artifact is not repository-ready.`
      : 'Draft structural audit passed; run without --draft before calling the artifact repository-ready.',
  )
} else {
  console.log('Audit passed.')
}
