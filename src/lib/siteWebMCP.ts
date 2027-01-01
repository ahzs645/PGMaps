import { useMemo } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

import { optionalString, requiredString, useWebMCPTools, type WebMCPTool } from './webmcp'

export interface MapExperience {
  id: string
  title: string
  description: string
  path: string
  stage: 'primary' | 'lab'
  tags: string[]
}

export const MAP_EXPERIENCES: MapExperience[] = [
  {
    id: 'government-map-catalog',
    title: 'Government map catalog',
    description: 'B.C. air-monitoring source maps, data-stream proposals, access findings and native recreation plans.',
    path: '/dev/gov',
    stage: 'lab',
    tags: ['government', 'air monitoring', 'aqhi', 'pollutants', 'data streams', 'catalog'],
  },
  {
    id: 'flatten',
    title: 'Flatten',
    description:
      'Compare walking and cycling routes by distance and climbing, plan loops and export GPX, in Prince George (/dev/flatten/pg) or San Francisco (/dev/flatten); the sidebar switches city.',
    path: '/dev/flatten/pg',
    stage: 'lab',
    tags: ['walking', 'cycling', 'routing', 'elevation', 'prince george', 'san francisco'],
  },
  {
    id: 'projects',
    title: 'Map project catalog',
    description: 'Curated map stories, raster narratives, research portals, and reusable project workspaces.',
    path: '/projects',
    stage: 'primary',
    tags: ['projects', 'stories', 'research', 'climate', 'health'],
  },
  {
    id: 'food-safety',
    title: 'Food safety inspections',
    description: 'Restaurant inspections, hazard ratings, violations, risk categories, and inspection history.',
    path: '/foodmap',
    stage: 'primary',
    tags: ['food', 'restaurants', 'inspections', 'health', 'violations'],
  },
  {
    id: 'air-quality',
    title: 'Air quality',
    description: 'Community air-quality monitors, pollutant readings, and mapped station context.',
    path: '/airquality',
    stage: 'primary',
    tags: ['air', 'health', 'pollution', 'pm2.5', 'monitors'],
  },
  {
    id: 'publication-maps',
    title: 'City data and publication maps',
    path: '/dev/data',
    stage: 'lab',
    description:
      'Import CSV points or spatial data, analyse filtered layers and prepare print figures or editable QGIS projects.',
    tags: [
      'qgis',
      'publication',
      'research figures',
      'print',
      'qgz',
      'csv',
      'observations',
      'kde',
      'hexagons',
      'gi*',
      'heatmap',
      'choropleth',
      'interpolation',
    ],
  },
  {
    id: 'explorer',
    title: 'Multi-dataset explorer',
    description: 'Filter point, line and polygon datasets and prepare publication maps from individual datasets.',
    path: '/explorer',
    stage: 'primary',
    tags: ['datasets', 'search', 'layers', 'city', 'explorer', 'qgis', 'research figures'],
  },
  {
    id: 'mmgis',
    title: 'MMGIS mission workbench',
    description: 'Prepare publication maps of mission layers with the current time, search and legend filters.',
    path: '/dev/mmgis',
    stage: 'lab',
    tags: ['mission', 'field stations', 'time window', 'qgis', 'research figures'],
  },
  {
    id: 'nechako-portal',
    title: 'Nechako Watershed Portal',
    description:
      'Prepare publication maps from visible vector layers in the watershed portal. WMS and tiles use the PNG composer.',
    path: '/dev/nechako/portal',
    stage: 'lab',
    tags: ['nechako', 'watershed', 'vectors', 'qgis', 'research figures'],
  },
  {
    id: 'census',
    title: 'Census explorer',
    description: 'Compare dissemination-area population and socioeconomic measures on a choropleth map.',
    path: '/misc?tab=census',
    stage: 'primary',
    tags: ['census', 'population', 'socioeconomic', 'demographics'],
  },
  {
    id: 'index-lab',
    title: 'Index Lab',
    description: 'Build transparent civic and environmental-health indices with adjustable weights and methods.',
    path: '/score-builder',
    stage: 'primary',
    tags: ['index', 'score', 'environment', 'health', 'walkability', 'equity'],
  },
  {
    id: 'density-lab',
    title: 'Density Lab',
    description: 'Map one metric across a study area and find the regions where it is highest.',
    path: '/density-lab',
    stage: 'primary',
    tags: ['density', 'heat map', 'metric', 'regions'],
  },
  {
    id: 'correlation-lab',
    title: 'Correlation Lab',
    description: 'Compare two metrics across regions and map where they agree or diverge.',
    path: '/correlation-lab',
    stage: 'primary',
    tags: ['correlation', 'bivariate', 'residual', 'metrics', 'regions'],
  },
  {
    id: 'parks-and-trails',
    title: 'Parks and trails',
    description: 'Explore parks, trails, recreation amenities, and nearby outdoor spaces.',
    path: '/pgdata?tab=parks',
    stage: 'primary',
    tags: ['parks', 'trails', 'recreation', 'outdoors'],
  },
  {
    id: 'boundary-explorer',
    title: 'Boundary explorer',
    description: 'Search and compare administrative, health, census, watershed, and planning boundaries.',
    path: '/dev/boundaries',
    stage: 'lab',
    tags: ['boundaries', 'census', 'health', 'watershed', 'administrative'],
  },
  {
    id: 'land-acknowledgement',
    title: 'Land acknowledgement research',
    description: 'Inspect spatial evidence and source context for place-specific acknowledgement research.',
    path: '/dev/acknowledgement',
    stage: 'lab',
    tags: ['indigenous', 'nations', 'territory', 'acknowledgement', 'research'],
  },
  {
    id: 'outdoors-planner',
    title: 'Outdoors field planner',
    description: 'Plan areas, access routes, field routes, notes, and operational map layers.',
    path: '/dev/outdoors',
    stage: 'lab',
    tags: ['outdoors', 'fieldwork', 'routes', 'planning', 'forestry'],
  },
  {
    id: 'wastewater',
    title: 'Wastewater infrastructure',
    description: 'Inspect sewage-network features and their mapped infrastructure relationships.',
    path: '/dev/interact/sewage',
    stage: 'lab',
    tags: ['wastewater', 'sewage', 'infrastructure', 'network'],
  },
  {
    id: 'health-services',
    title: 'Health services access',
    description: 'Explore health-service locations and wait-time views for regional access research.',
    path: '/dev/health/wait',
    stage: 'lab',
    tags: ['health', 'services', 'wait times', 'access'],
  },
]

export function findMapExperiences(query = ''): MapExperience[] {
  const normalized = query.trim().toLowerCase()
  if (!normalized) return MAP_EXPERIENCES
  return MAP_EXPERIENCES.filter((experience) =>
    [experience.id, experience.title, experience.description, experience.stage, ...experience.tags]
      .join(' ')
      .toLowerCase()
      .includes(normalized),
  )
}

function summary(experience: MapExperience, currentPath: string) {
  return {
    ...experience,
    active:
      currentPath === experience.path ||
      currentPath === experience.path.split('?')[0] ||
      currentPath.split('?')[0] === experience.path,
  }
}

export function useSiteWebMCP() {
  const navigate = useNavigate()
  const location = useLocation()
  const currentPath = `${location.pathname}${location.search}`

  const tools = useMemo<WebMCPTool[]>(
    () => [
      {
        name: 'list_map_experiences',
        title: 'List PGMaps experiences',
        description:
          'Discover PGMaps workspaces beyond the project catalog. Search for QGIS to find publication maps in City data, Explorer, MMGIS and Nechako. Other topics include food safety, air quality, census, boundaries and infrastructure.',
        inputSchema: {
          type: 'object',
          properties: {
            query: { type: 'string', maxLength: 160, description: 'Optional topic, place, dataset, or activity.' },
          },
          additionalProperties: false,
        },
        annotations: { readOnlyHint: true, untrustedContentHint: true, consequentialHint: false },
        execute(input) {
          const query = optionalString(input, 'query') ?? ''
          const matches = findMapExperiences(query)
          return {
            currentPath,
            count: matches.length,
            experiences: matches.map((experience) => summary(experience, currentPath)),
          }
        },
      },
      {
        name: 'open_map_experience',
        title: 'Open a PGMaps experience',
        description:
          'Open a PGMaps workspace by the exact ID returned by list_map_experiences so the person and agent share its visible map state.',
        inputSchema: {
          type: 'object',
          properties: {
            id: { type: 'string', enum: MAP_EXPERIENCES.map((experience) => experience.id) },
          },
          required: ['id'],
          additionalProperties: false,
        },
        annotations: { readOnlyHint: false, untrustedContentHint: true, consequentialHint: false },
        execute(input) {
          const id = requiredString(input, 'id')
          const experience = MAP_EXPERIENCES.find((candidate) => candidate.id === id)
          if (!experience) {
            throw new Error(`Unknown map experience "${id}". Call list_map_experiences to discover valid IDs.`)
          }
          navigate(experience.path)
          return { opened: summary(experience, experience.path), path: experience.path }
        },
      },
    ],
    [currentPath, navigate],
  )

  useWebMCPTools(tools)
}
