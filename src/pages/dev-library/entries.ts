import { INDOOR_CLASSES_PATH, INDOOR_LIVE_PATH, INDOOR_PATH, INDOOR_STATS_PATH } from '@/pages/dev-indoor-maps/path'
import sentinelStudy from '../dev-sentinel-lab/study.json'
import { surveyLinks } from '../dev-lidar/change/demos'
import {
  Accessibility,
  Bike,
  ClipboardCheck,
  Trees,
  Caravan,
  Waves,
  RadioTower,
  SunMedium,
  UtilityPole,
  Recycle,
  CarFront,
  Building2,
  Satellite,
  CloudLightning,
  CloudRain,
  CloudSun,
  CircleDot,
  Drill,
  Clock3,
  Compass,
  Drone,
  FileText,
  Handshake,
  Landmark,
  ListChecks,
  MapPinned,
  MessageCircleQuestion,
  Palette,
  PanelsTopLeft,
  Ship,
  TreePine,
  Wind,
  Footprints,
  ChartNoAxesGantt,
  Frame,
  Globe2,
  MountainSnow,
  Tractor,
} from 'lucide-react'

import type { DevEntry } from '@/components/dev/DevCard'
import { treeTurnover } from '../dev-reports/catalogue'
import { urbanViews } from '../dev-urban/views'
import { FOREST_DISTRICT_MAP, TIMBER_SALE_LICENCES, TIMBER_SALES_MAP } from '../forestryLinks'

const AQMAP_SAMPLE_PATH = '/dev/aqmap?lng=-96.0000&lat=56.0000&z=3.10#/3.10/56.0000/-96.0000/B1/L1/L2'

/** Every development page. The Dev library shows a card for each, and Urban studio's tools list searches them. */
export const devEntries: DevEntry[] = [
  {
    title: 'Reports',
    description:
      'Read research reports and inspect the observations behind each figure. Start with tree mortality and recruitment in B.C. forests.',
    href: '/dev/reports',
    label: '/dev/reports',
    icon: FileText,
    color: 'bg-teal-800',
    subpages: [{ label: treeTurnover.label, href: treeTurnover.href }],
  },
  {
    title: 'Land history',
    description:
      'Draw an area in B.C. to date fires and harvests, look for vegetation recovery and check projected tree height. Explore five years of soil cover in Delta.',
    href: '/dev/sentinel',
    label: '/dev/sentinel',
    icon: Satellite,
    color: 'bg-emerald-700',
  },
  {
    title: 'Sentinel-2 Lab',
    description:
      'Compare satellite imagery and modelled detail around ' +
      sentinelStudy.place +
      '. Measure where burn and water estimates differ.',
    href: '/dev/sentinel-lab',
    label: '/dev/sentinel-lab',
    icon: Satellite,
    color: 'bg-sky-700',
  },
  {
    title: 'Cloudburst',
    description: 'Make it rain on a 3D relief map and follow runoff downhill in Prince George or around the world.',
    href: '/dev/cloudburst',
    label: '/dev/cloudburst',
    icon: CloudRain,
    color: 'bg-teal-700',
    urban: [{ group: 'Environment', terms: 'rain runoff flood stormwater drainage rainfall relief' }],
  },
  {
    title: 'UNBC indoor map',
    description:
      'Find a room, explore each floor in 3D and follow indoor directions. Preview walks to the bus shelter and campus trails.',
    href: INDOOR_PATH,
    icon: Building2,
    color: 'bg-sky-700',
    label: INDOOR_PATH,
    subpages: [
      { label: 'Class schedule', href: INDOOR_CLASSES_PATH },
      { label: 'Directions', href: INDOOR_PATH + '?view=directions' },
      { label: 'Try an indoor route', href: INDOOR_PATH + '?from=08-155&to=10-1060&instruction=1' },
      { label: 'Northern Sport Centre', href: INDOOR_PATH + '?view=nsc' },
      { label: 'Enhanced Forestry Lab', href: INDOOR_PATH + '?view=efl' },
      { label: 'Outdoor paths', href: INDOOR_PATH + '?view=trails' },
      { label: 'Walking distances', href: INDOOR_STATS_PATH },
      { label: 'Live building view (simulated)', href: INDOOR_LIVE_PATH },
    ],
    urban: [{ group: 'Land and buildings', terms: 'campus rooms floors floor plan building interior directions' }],
  },
  {
    title: 'Site diagram',
    description:
      'Study sunlight, shadows and wind on a 3D site. Style the buildings and landscape, draw on the scene and export a presentation board.',
    href: '/dev/site-diagram',
    label: '/dev/site-diagram',
    icon: SunMedium,
    color: 'bg-amber-700',
    subpages: [
      { label: 'Blank studio', href: '/dev/site-diagram?blank=1' },
      { label: 'Live city', href: '/dev/corridor?view=city' },
    ],
    urban: [
      {
        group: 'Land and buildings',
        terms: 'sun path wind shadows site analysis presentation board massing 3D downtown',
      },
    ],
  },
  {
    title: 'Corridor watch',
    description:
      'Watch power lines and pipelines through real B.C. events: replay the 2021 Coldwater flood, the 2023 Shuswap fire and the 2018 Shelley rupture, test what-ifs and plan the response.',
    href: '/dev/corridor',
    icon: RadioTower,
    color: 'bg-slate-800',
    label: '/dev/corridor',
    subpages: [
      { label: 'Bush Creek East fire', href: '/dev/corridor?condition=fire-5l072' },
      { label: 'Digging near a pipeline', href: '/dev/corridor?condition=digging-dpr2021-243&page=session' },
      { label: 'Risk register', href: '/dev/corridor?page=risk' },
      { label: 'Prince George, tower by tower', href: '/dev/corridor?site=beaverley&tower=beaverley:1' },
      { label: 'LiDAR spans', href: '/dev/corridor?site=mcbride-2021&tower=scanned-line:0' },
      { label: 'Teare Creek fire', href: '/dev/corridor?condition=fire-teare-creek' },
      { label: 'Live city, Prince George', href: '/dev/corridor?view=city' },
      { label: 'Site diagram', href: '/dev/corridor?view=diagram' },
      { label: 'BC mining', href: '/dev/corridor?view=mining' },
      { label: 'BC forests', href: '/dev/corridor?view=forests' },
      { label: 'BC energy', href: '/dev/corridor?view=energy' },
      { label: 'Wind and solar screening', href: '/dev/corridor?view=screening' },
      { label: 'Tabletop models', href: '/dev/corridor?view=tabletop' },
    ],
    urban: [
      {
        group: 'Land and buildings',
        label: 'Live city',
        href: '/dev/corridor?view=city',
        terms: 'downtown 3D buildings utilities water mains zoning height',
      },
    ],
  },
  {
    title: 'Trace',
    description:
      'Plan recycling pickups in São Paulo, reconcile manifests and weigh-ins, compare offers and prepare a municipal summary. Includes a guided demo in English and Portuguese.',
    href: '/dev/trace',
    icon: Recycle,
    color: 'bg-teal-700',
    label: '/dev/trace',
    subpages: [{ label: 'Demonstração em português', href: '/dev/trace?lang=pt&tour=1' }],
  },
  {
    title: 'Brazil infrastructure',
    description:
      'Play a day of scheduled power flow along Brazil’s transmission lines, with every registered power plant, substations, refineries, platforms, ports and mines. In English and Portuguese.',
    href: '/dev/brazil-infrastructure',
    icon: UtilityPole,
    color: 'bg-yellow-700',
    label: '/dev/brazil-infrastructure',
    subpages: [
      { label: 'Em português', href: '/dev/brazil-infrastructure?lang=pt' },
      { label: 'Oil and gas', href: '/dev/brazil-infrastructure?sector=oil' },
      { label: 'Rio de Janeiro', href: '/dev/brazil-infrastructure?lng=-43.4109&lat=-22.8027&z=11.13' },
      { label: 'Belo Monte', href: '/dev/brazil-infrastructure?f=asset:belo-monte' },
    ],
  },
  {
    title: 'Georeference maps',
    description:
      'Match image and map landmarks, preview scale and local warp adjustments, and download editable projects or rectified GeoTIFFs.',
    href: '/dev/georeference',
    icon: MapPinned,
    color: 'bg-sky-700',
    label: '/dev/georeference',
  },
  {
    title: 'Government map catalog',
    description:
      'B.C. air-monitoring maps, their data streams and access limits, each with its native view on the air-quality dashboard.',
    href: '/dev/gov',
    icon: Landmark,
    color: 'bg-sky-700',
    label: '/dev/gov',
    subpages: [
      { label: 'Air-quality dashboard', href: '/dev/gov/air' },
      { label: 'PM2.5 (24 h)', href: '/dev/gov/air?view=pm25-24hr' },
    ],
  },
  {
    title: 'Mission workbench',
    description:
      'MMGIS-inspired Earth GIS: layers, imports, editing, linked plan and globe views, terrain, time and portable local missions.',
    href: '/dev/mmgis',
    icon: Globe2,
    color: 'bg-teal-700',
    label: '/dev/mmgis',
    urban: [{ group: 'Maps and data', terms: 'MMGIS GIS layers imagery globe' }],
  },
  {
    title: 'Urban studio',
    description: 'Explore a site plan, inspect the surrounding neighbourhood, design a street and study the terrain.',
    href: '/dev/urban',
    icon: Building2,
    color: 'bg-indigo-700',
    label: '/dev/urban',
    subpages: urbanViews.map(({ value, label }) => ({ label, href: `/dev/urban?view=${value}` })),
  },
  {
    title: 'LiDAR explorer',
    description:
      'Native LiDAR workbench with terrain, canopy-height proxy, crown and roof candidates, actual GeoLibre algorithm runs and full-cloud streaming.',
    href: '/dev/lidar',
    icon: MapPinned,
    color: 'bg-cyan-700',
    label: '/dev/lidar',
    subpages: surveyLinks,
    urban: [
      {
        group: 'Land and buildings',
        label: 'LiDAR buildings',
        href: '/dev/lidar/buildings/',
        terms: 'roofs heights 3D models',
      },
      { group: 'Environment', label: 'Tree canopy', href: '/dev/lidar/canopy/', terms: 'LiDAR heights density' },
      {
        group: 'Maps and data',
        label: 'LiDAR transects',
        href: '/dev/lidar/transects/',
        terms: 'point cloud cross sections',
      },
    ],
  },
  {
    title: 'Drone forecast',
    description:
      'Compare aircraft limits with five days of weather, explore winds by height and check B.C. aviation, park and wildfire references.',
    href: '/dev/drone',
    icon: Drone,
    color: 'bg-sky-700',
    label: '/dev/drone',
  },
  {
    title: 'Viewshed',
    description:
      'Drag an observer across 3D terrain, compare seated and standing visibility, check the sun against ridges, or import a local DEM.',
    href: '/dev/viewshed',
    icon: MapPinned,
    color: 'bg-rose-600',
    label: '/dev/viewshed',
    subpages: [{ label: 'Local DEM tools', href: '/dev/viewshed/terrain' }],
    urban: [
      {
        group: 'Environment',
        label: 'Viewshed and sun',
        href: '/dev/viewshed',
        terms: 'terrain visibility skyline solar',
      },
      {
        group: 'Maps and data',
        label: 'Local DEM tools',
        href: '/dev/viewshed/terrain',
        terms: 'GeoTIFF elevation terrain viewshed',
      },
    ],
  },
  {
    title: 'Nechako portal',
    description:
      'Bundled research data, maps and timelines, portal services and search, GIS imports, monitoring and a full capability comparison.',
    href: '/dev/nechako',
    icon: MapPinned,
    color: 'bg-teal-700',
    label: '/dev/nechako',
    subpages: [
      { label: 'Portal interface', href: '/dev/nechako/portal' },
      { label: 'Showcase', href: '/dev/nechako?view=showcase' },
      { label: 'Research map', href: '/dev/nechako?view=research-map' },
      { label: 'Comparison', href: '/dev/nechako?view=compare' },
    ],
  },
  {
    title: 'Stream explorer',
    description:
      'Follow streams, trace drainage areas and inspect flow gauges in this Cambio-inspired map. Open GeoJSON for other regions.',
    href: '/dev/cambio',
    icon: Waves,
    color: 'bg-teal-700',
    label: '/dev/cambio',
  },
  {
    title: 'Voyage replay',
    description:
      'Follow a ship up the Scheldt to Kallo Lock with a bow camera, 3D riverbed and route map. Adjust the draught to explore under-keel clearance.',
    href: '/dev/voyage',
    icon: Ship,
    color: 'bg-cyan-700',
    label: '/dev/voyage',
  },
  {
    title: 'Nechako water, weather and streamflow',
    description:
      'Explore UNBC water temperatures and weather observations, and compare daily streamflow with water temperature.',
    href: '/dev/water-temperature',
    icon: CircleDot,
    color: 'bg-sky-600',
    label: '/dev/water-temperature',
    subpages: [
      { label: 'Weather stations', href: '/dev/water-temperature?view=weather' },
      { label: 'Streamflow', href: '/dev/water-temperature?view=flow' },
    ],
  },
  {
    title: 'Weather Studio',
    description:
      'Follow a Pacific cyclone, inspect a storm in 3D, and combine weather, satellite, air quality and hazard layers on a shared timeline.',
    href: '/dev/weather-studio',
    icon: CloudLightning,
    color: 'bg-cyan-700',
    label: '/dev/weather-studio',
    subpages: [
      { label: '3D storm', href: '/dev/weather-studio?scene=storm' },
      { label: 'Fraser Valley radar', href: '/dev/weather-studio?scene=fraser' },
      { label: 'Prince George humidity', href: '/dev/weather-studio?scene=interior' },
      { label: 'Milton radar and GOES', href: '/dev/weather-studio?scene=milton-radar' },
      { label: '3D cloud tops', href: '/dev/weather-studio?scene=clouds' },
      { label: '3D city', href: '/dev/weather-studio?scene=city' },
      { label: 'BC air replay', href: '/dev/weather-studio?scene=smoke-replay' },
      { label: 'BC smoke and wind', href: '/dev/weather-studio?scene=smoke' },
    ],
  },
  {
    title: 'Weather radar, lightning and alerts',
    description:
      'ECCC radar (rain and snow), lightning, GOES-West satellite and weather alerts, live from MSC GeoMet, with radar colour tables from wxtools.org or your own .pal file.',
    href: '/dev/weather',
    icon: CloudSun,
    color: 'bg-sky-700',
    label: '/dev/weather',
  },
  {
    title: 'BCER oil and gas wells',
    description:
      'The BC Energy Regulator well data viewer: map and search every well, open its production, completions, gas analysis and drilling records, and compare operators, areas and formations.',
    href: '/dev/bcer',
    icon: CircleDot,
    color: 'bg-orange-600',
    label: '/dev/bcer',
    subpages: [
      { label: 'Dashboard', href: '/dev/bcer?view=dashboard' },
      { label: 'Operators', href: '/dev/bcer?view=operators' },
      { label: 'Areas', href: '/dev/bcer?view=areas' },
      { label: 'Formations', href: '/dev/bcer?view=formations' },
    ],
  },
  {
    title: 'BC drillhole explorer',
    description:
      'Open a BC drillhole package to explore geology and assays in 3D, cut sections and check estimates against hidden holes. Includes map views for coal boreholes and reports awaiting digitization.',
    href: '/dev/drillholes',
    icon: Drill,
    color: 'bg-rose-700',
    label: '/dev/drillholes',
    subpages: [{ label: 'Interpolation checks', href: '/dev/drillholes?check=1' }],
  },
  {
    title: 'Creek gold model',
    description:
      'Let gold grains go in a creek and see where the water leaves them, in steady flows and through a season of floods. With drillholes in 3D, a section along the creek and repeat runs, for a made-up creek, Lightning Creek at Wingdam or your own files.',
    href: '/dev/goldflow',
    icon: Waves,
    color: 'bg-yellow-700',
    label: '/dev/goldflow',
    subpages: [
      { label: 'Lightning Creek at Wingdam', href: '/dev/goldflow?study=wingdam' },
      { label: 'Floods and storage', href: '/dev/goldflow?view=storage' },
      { label: 'Underground', href: '/dev/goldflow?view=ground' },
      { label: 'Sensitivity', href: '/dev/goldflow?view=trials' },
    ],
  },
  {
    title: 'City access',
    description:
      'Who in Prince George can reach shops, a doctor, schools, campuses and jobs without a car, who misses out, what would help, which proposed cycle links to build first, and how many ride each bus route.',
    href: '/dev/access',
    icon: MapPinned,
    color: 'bg-blue-700',
    label: '/dev/access',
    subpages: [
      { label: 'Who misses out', href: '/dev/access?view=who' },
      { label: 'What would help', href: '/dev/access?view=help' },
      { label: 'Build order', href: '/dev/access?view=build' },
      { label: 'Jobs', href: '/dev/access?service=jobs' },
      { label: 'Bus riders', href: '/dev/access?view=bus' },
    ],
    urban: [
      {
        group: 'Travel and streets',
        terms: 'walking cycling distance services groceries schools parks amenities 15 minute',
      },
    ],
  },
  {
    title: 'Visits',
    description:
      'Read the curb and tree visits people bring back from the field, accept or reject each one, and save the list the maps use.',
    href: '/dev/visits',
    icon: ClipboardCheck,
    color: 'bg-emerald-700',
    label: '/dev/visits',
  },
  {
    title: 'Bike parking',
    description:
      'Where secure bike parking would serve the most doors downtown, on two campuses and at the hospital, in stages.',
    href: '/dev/bike-parking',
    icon: Bike,
    color: 'bg-blue-700',
    label: '/dev/bike-parking',
    urban: [{ group: 'Travel and streets', terms: 'cycling bicycle racks' }],
  },
  {
    title: 'Sidewalks',
    description:
      'How steep and how wide each Prince George sidewalk is for a wheelchair, a stroller or a walker, where there is none, and the missing curb ramps and obstacles a 2017 survey found.',
    href: '/dev/sidewalks',
    icon: Accessibility,
    color: 'bg-red-700',
    label: '/dev/sidewalks',
    urban: [{ group: 'Travel and streets', terms: 'pedestrian walking footpath missing gaps crossings' }],
  },
  {
    title: 'Tree change',
    description:
      'Which trees stood, went and came in one Prince George neighbourhood between two LiDAR surveys, each with a number that lasts.',
    href: '/dev/tree-change',
    icon: Trees,
    color: 'bg-green-700',
    label: '/dev/tree-change',
    urban: [{ group: 'Environment', terms: 'canopy gain loss urban forest' }],
  },
  {
    title: 'Walking distance',
    description:
      'Drag from the blue dot to light up walkable streets, then search for places within that time in San Francisco or Prince George.',
    href: '/dev/isochrone',
    icon: Footprints,
    color: 'bg-amber-600',
    label: '/dev/isochrone',
    urban: [{ group: 'Travel and streets', terms: 'isochrone walkshed reachable minutes' }],
  },
  {
    title: 'Trip Options',
    description:
      'Open a trip package and work through what is still undecided. Each option is priced through the whole trip and shown on the map, and the package exports with your choices and notes in it.',
    href: '/dev/trip-options',
    icon: ListChecks,
    color: 'bg-teal-700',
    label: '/dev/trip-options',
  },
  {
    title: 'Trip planner',
    description:
      'Watch a camping loop through BC worked out leg by leg on the road network and rated for grades, with 23 open data layers to lay over it, each previewed before it is turned on.',
    href: '/dev/trip-planner',
    icon: Caravan,
    color: 'bg-emerald-600',
    label: '/dev/trip-planner',
    subpages: [
      { label: 'Trip and route search', href: '/dev/trip-planner' },
      { label: 'Search layers with previews', href: '/dev/trip-planner?open=search' },
      { label: 'Layers beside the map', href: '/dev/trip-planner?open=layers&layers=temperature&basemap=outlined' },
    ],
  },
  {
    title: 'Ask the map',
    description:
      'Type a question about a drive, parks or places nearby and watch the answer traced, lettered and labelled on a plain map, from live public sources.',
    href: '/dev/ask-map',
    icon: MessageCircleQuestion,
    color: 'bg-amber-600',
    label: '/dev/ask-map',
  },
  {
    title: 'Flatten',
    description:
      'Walking and cycling routes in Prince George and San Francisco, with live dragging, shortest-to-flattest trade-offs, loops, elevation profiles and GPX export.',
    href: '/dev/flatten/pg',
    icon: MapPinned,
    color: 'bg-emerald-600',
    label: '/dev/flatten',
    subpages: [
      { label: 'Prince George', href: '/dev/flatten/pg' },
      { label: 'San Francisco', href: '/dev/flatten' },
    ],
    urban: [
      {
        group: 'Travel and streets',
        label: 'Walk and cycle routes',
        href: '/dev/flatten/pg',
        terms: 'flatten walking cycling bike hills grades',
      },
    ],
  },
  {
    title: 'Illustrated map workshop',
    description:
      'Rainforest to Rockies vector reconstruction: inspect each element, generate flowing forest hatching, compare the page 8 reference, and export SVGs.',
    href: '/dev/illustrated-map',
    icon: Palette,
    color: 'bg-emerald-700',
    label: '/dev/illustrated-map',
  },
  {
    title: 'City poster',
    description:
      'Frame Prince George or any city, style it, add a pin or a route, and save a print, a wallpaper or a social image.',
    href: '/dev/poster',
    icon: Frame,
    color: 'bg-stone-700',
    label: '/dev/poster',
    urban: [{ group: 'Maps and data', terms: 'print poster map design figure ground' }],
  },
  {
    title: 'Timelines',
    description: 'Try seventeen ways to scrub through time, each driving the same map with real records.',
    href: '/dev/timelines',
    icon: ChartNoAxesGantt,
    color: 'bg-amber-700',
    label: '/dev/timelines',
  },
  ...(import.meta.env.DEV
    ? [
        {
          title: 'Early development',
          description: 'Local EDI review: historical and current results, source releases, and boundary editions.',
          href: '/dev/early-learning',
          icon: MapPinned,
          color: 'bg-emerald-600',
          label: '/dev/early-learning',
        },
      ]
    : []),
  {
    title: 'AQMap',
    description: 'Air-quality map prototype with URL state, overlays, smoke layers, and AQMap-style controls.',
    href: AQMAP_SAMPLE_PATH,
    icon: Wind,
    color: 'bg-sky-500',
    label: '/dev/aqmap',
    subpages: [{ label: 'Main variant', href: '/dev/aqmap/main' }],
    urban: [
      { group: 'Environment', label: 'Wind vectors', href: '/dev/aqmap?windBarbs=vector', terms: 'AQMap air quality' },
    ],
  },
  {
    title: 'BCER raw vs optimized',
    description: 'Compare the original BCER administrative zones with the optimized map geometry.',
    href: '/dev/boundaries/bcer',
    icon: MapPinned,
    color: 'bg-teal-600',
    label: '/dev/boundaries/bcer',
  },
  {
    title: 'Traffic explorer',
    description:
      'Explore B.C. traffic history and survey counts for driving, walking and cycling. Compare rush hour and road safety in Prince George.',
    href: '/dev/traffic',
    icon: CarFront,
    color: 'bg-indigo-700',
    label: '/dev/traffic',
    urban: [{ group: 'Travel and streets', terms: 'vehicle counts volumes congestion cars' }],
  },
  {
    title: 'Transit Travel Times',
    description:
      'Prince George travel-time colours and contours from a movable starting point, with scheduled bus journeys, walking comparison, address search and shareable views.',
    href: '/dev/transit',
    icon: Clock3,
    color: 'bg-emerald-700',
    label: '/dev/transit',
    urban: [
      {
        group: 'Travel and streets',
        label: 'Travel times',
        href: '/dev/transit',
        terms: 'isochrones walking bus transit schedule',
      },
    ],
  },
  {
    title: 'Outdoors Planner',
    description:
      'Hunting/fishing trip planner over the WMU PMTiles layer — waypoints, routes, and closure/hunt areas save as JSON, share as a link, and export/import as files, with a real MU 7-42 sample plan.',
    href: '/dev/outdoors',
    icon: Compass,
    color: 'bg-green-700',
    label: '/dev/outdoors',
  },
  {
    title: 'Ski Hills',
    description:
      'Check snow and weather on Otway’s Nordic trails in Prince George, or plan and ride downhill at Troll Resort, Hart Ski Hill and Revelstoke.',
    href: '/dev/ski-hills',
    icon: MountainSnow,
    color: 'bg-sky-700',
    label: '/dev/ski-hills',
  },
  {
    title: 'Michael Simulator',
    description:
      'Drive a red riding mower across Nevada. Follow the film on the map, tow Ed through the mountains and make camp on the way to Las Vegas.',
    href: '/dev/michael-simulator',
    icon: Tractor,
    color: 'bg-amber-700',
    label: '/dev/michael-simulator',
  },
  {
    title: 'Interface',
    description:
      'Colour palettes, the map style lab, loading screens, the map data table, map interactions and legends: the shared pieces map pages are built from.',
    href: '/dev/interface',
    icon: PanelsTopLeft,
    color: 'bg-violet-600',
    label: '/dev/interface',
    subpages: [
      { label: 'Colour palettes', href: '/dev/color-palettes' },
      { label: 'Design lab', href: '/dev/design' },
      { label: 'Loading screen', href: '/dev/load' },
      { label: 'Data table and publication maps', href: '/dev/data' },
      { label: 'Interaction lab', href: '/dev/interact' },
      { label: 'Sewage sites', href: '/dev/interact/sewage' },
    ],
  },
  {
    title: 'Forestry tools',
    description:
      'Explore forest districts and timber sales alongside Castor scenarios, drought risk, visual quality, AVAST block volume, CCISS suitability and LiDAR forestry views.',
    href: '/dev/forestry',
    icon: TreePine,
    color: 'bg-emerald-700',
    label: '/dev/forestry',
    relatedLink: { label: 'Timber Sale Licences', href: TIMBER_SALE_LICENCES },
    subpages: [
      { label: 'Cutblock editor', href: '/dev/forestry/cutblock-editor' },
      { label: 'Standards unit builder', href: '/dev/forestry/standards-unit-builder' },
      { label: 'Block planning', href: '/dev/forestry/block-planning' },
      { label: 'Legal rules workbench', href: '/dev/legal-rules' },
      { label: 'FRESH harvest lab', href: '/dev/forestry/fresh' },
      { label: 'Watershed ECA', href: '/dev/forestry/eca/' },
      { label: 'Castor scenarios', href: '/dev/forestry/castor' },
      { label: 'Drought risk', href: '/dev/forestry/drought-risk' },
      { label: 'Road restoration', href: '/dev/forestry/road-restoration' },
      { label: 'Visual quality', href: '/dev/forestry/visual-quality' },
      { label: 'AVAST volume', href: '/dev/forestry/avast-volume' },
      { label: 'THLB impact', href: '/dev/forestry/thlb-impact' },
      { label: 'CCISS suitability', href: '/dev/forestry/cciss-suitability' },
      { label: 'BC Timber Sales', href: TIMBER_SALES_MAP },
      { label: 'Resource road radio', href: '/dev/forestry/road-radio' },
      { label: 'BCTS sales schedule', href: '/dev/forestry/bcts-sales' },
      { label: 'Forest district map', href: FOREST_DISTRICT_MAP },
      { label: 'LiDAR forestry', href: '/dev/lidar/forestry/' },
    ],
    urban: [
      {
        group: 'Travel and streets',
        label: 'Road design',
        href: '/dev/forestry/road-design',
        terms: 'forestry alignment profile cross section cut fill',
      },
    ],
  },
  {
    title: 'Contract review',
    description: 'Find and annotate contract clauses, look up citations, and compare Word amendments in your browser.',
    href: '/dev/contract-review',
    icon: FileText,
    color: 'bg-sky-700',
    label: '/dev/contract-review',
  },
  {
    title: 'Acknowledgment Builder',
    description:
      'See which Nations are named for a place in B.C., who names them, and draft a territorial acknowledgment from it.',
    href: '/dev/acknowledgement',
    icon: Handshake,
    color: 'bg-teal-700',
    label: '/dev/acknowledgement',
  },
]
