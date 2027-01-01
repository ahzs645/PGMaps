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
    id: 'lidar',
    title: 'LiDAR survey tools',
    description:
      'Inspect the Prince George survey, check terrain confidence and explore building candidates. Import & data opens local clouds and regional indexes.',
    path: '/dev/lidar/',
    stage: 'lab',
    tags: ['lidar', 'survey', 'point cloud', 'COPC', 'PDAL', 'terrain', '3D Tiles', 'GLB', 'buildings'],
  },
  {
    id: 'bc-air-quality',
    title: 'B.C. air quality',
    description:
      'Live AQHI, forecasts and pollutant readings from B.C. air monitoring stations, with 30-day histories, objectives and CAAQS status.',
    path: '/dev/gov/air',
    stage: 'lab',
    tags: ['air quality', 'aqhi', 'pm2.5', 'ozone', 'no2', 'so2', 'smoke', 'forecast', 'stations'],
  },
  {
    id: 'voyage',
    title: 'Voyage replay',
    description: 'Replay the Scheldt approach to Kallo Lock with a bow camera, 3D riverbed and under-keel clearance.',
    path: '/dev/voyage',
    stage: 'lab',
    tags: ['ship', 'vessel', 'river', 'bathymetry', 'draught', 'Antwerp'],
  },
  {
    id: 'government-map-catalog',
    title: 'Government map catalog',
    description: 'B.C. air-monitoring source maps, data-stream proposals, access findings and native recreation plans.',
    path: '/dev/gov',
    stage: 'lab',
    tags: ['government', 'air monitoring', 'aqhi', 'pollutants', 'data streams', 'catalog'],
  },
  {
    id: 'city-access',
    title: 'City access',
    description:
      'Who in Prince George can reach shops, a doctor, schools, campuses and jobs without a car, what would help, which proposed cycle links to build first, and how many ride each bus route.',
    path: '/dev/access',
    stage: 'lab',
    tags: ['access', 'equity', 'bus', 'ridership', 'jobs', 'cycling', 'walking', 'services', 'prince george'],
  },
  {
    id: 'visits',
    title: 'Visits',
    description:
      'Read the curb and tree visits people bring back from PGMaps Field, accept or reject each one, and save the list the Sidewalks and Tree change maps use.',
    path: '/dev/visits',
    stage: 'lab',
    tags: ['field', 'visits', 'review', 'curbs', 'trees', 'prince george'],
  },
  {
    id: 'bike-parking',
    title: 'Bike parking',
    description:
      'Where secure bike parking would serve the most doors downtown, at UNBC, at CNC and at the hospital in Prince George, in stages.',
    path: '/dev/bike-parking',
    stage: 'lab',
    tags: ['cycling', 'bike parking', 'downtown', 'unbc', 'cnc', 'hospital', 'prince george'],
  },
  {
    id: 'sidewalks',
    title: 'Sidewalks',
    description:
      'How steep and how wide each Prince George sidewalk is for a wheelchair, power chair, stroller or walker, where main streets and bus stops have none, and the missing curb ramps, cross slopes and obstacles the city’s 2017 survey found.',
    path: '/dev/sidewalks',
    stage: 'lab',
    tags: ['sidewalks', 'accessibility', 'wheelchair', 'slope', 'curbs', 'walking', 'prince george'],
  },
  {
    id: 'tree-change',
    title: 'Tree change',
    description:
      'Which trees stood, went and came in South Fort George, Prince George, between LiDAR surveys in 2019 and 2024, and the share of land under canopy.',
    path: '/dev/tree-change',
    stage: 'lab',
    tags: ['trees', 'canopy', 'lidar', 'urban forest', 'change', 'prince george'],
  },
  {
    id: 'isochrone',
    title: 'Walking distance',
    description:
      'Drag to explore streets and search for places within a walking time in San Francisco or Prince George.',
    path: '/dev/isochrone',
    stage: 'lab',
    tags: ['walking', 'isochrone', 'travel time', 'places', 'prince george', 'san francisco'],
  },
  {
    id: 'trip-options',
    title: 'Trip options',
    description:
      'Work through what a trip still has to decide: compare hotels, transport and activities priced through the whole trip, on a map, and export the package.',
    path: '/dev/trip-options',
    stage: 'lab',
    tags: ['trip', 'travel', 'options', 'decisions', 'budget', 'hotels', 'itinerary', 'package'],
  },
  {
    id: 'trip-planner',
    title: 'Trip planner',
    description:
      'A camping loop through B.C. worked out leg by leg on the road network, rated for grades, with open road, land and weather layers and places to stop.',
    path: '/dev/trip-planner',
    stage: 'lab',
    tags: ['trip', 'rv', 'camping', 'routes', 'grades', 'weather', 'traffic cameras', 'layers'],
  },
  {
    id: 'ask-map',
    title: 'Ask the map',
    description:
      'Ask a plain map about drives, detours, parks, places nearby and live B.C. road and fire layers; answers are traced and labelled on the map.',
    path: '/dev/ask-map',
    stage: 'lab',
    tags: ['question', 'assistant', 'routing', 'parks', 'hotels', 'construction', 'wildfire'],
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
    id: 'monitoring',
    title: 'Environmental monitoring locations',
    description:
      'Map every BC Environmental Monitoring Data System sampling location, filter by kind of site and latest visit, and see its permit holder.',
    path: '/monitoring',
    stage: 'primary',
    tags: ['environment', 'water quality', 'air', 'monitoring', 'enmods', 'ems', 'permits'],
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
    path: '/misc?tab=boundaries',
    stage: 'primary',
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
    path: '/projects/wait-times',
    stage: 'primary',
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

const lidarPath = /^\/dev\/lidar(?:\/|$)/i

function summary(experience: MapExperience, currentPath: string) {
  return {
    ...experience,
    active:
      currentPath === experience.path ||
      currentPath === experience.path.split('?')[0] ||
      currentPath.split('?')[0] === experience.path ||
      (experience.id === 'lidar' && lidarPath.test(currentPath)),
  }
}

export function useSiteWebMCP() {
  const navigate = useNavigate()
  const location = useLocation()
  // Discovery is available before survey consent. LiDAR query parameters can
  // carry a signed COPC address, a camera location or a private area.
  const currentPath = lidarPath.test(location.pathname) ? location.pathname : `${location.pathname}${location.search}`

  const tools = useMemo<WebMCPTool[]>(
    () => [
      {
        name: 'list_map_experiences',
        title: 'List PGMaps experiences',
        description:
          'Discover PGMaps workspaces beyond the project catalog. Search for QGIS to find publication maps in City data, Explorer, MMGIS and Nechako. Other topics include LiDAR, food safety, air quality, census, index building, boundaries, Indigenous research, outdoors planning and infrastructure.',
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
