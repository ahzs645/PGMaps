/**
 * The maps of UNBC's Campus Master Plan 2040 (2019), each as the layers it shows and how they look. `planPage.ts`
 * draws them from our own campus drawing and `campus-plan.json`. No DOM.
 */
import { buildingHeats, buildingUses, type BuildingFacts, type PlanKind, type PlanStatus } from './planLayers'

/** How one row of a legend is drawn. */
export interface PlanLook {
  colour: string
  /** Points on the page. A dash of round dots starts with 0. */
  width?: number
  dash?: number[]
  /** A second, thinner colour along the middle of a line. */
  core?: string
  /** An area, or a circle on the ground: filled, or only its edge. */
  opacity?: number
  edge?: string
  hatch?: boolean
  /** A point: a dot, a sign with this letter, or an arrow the way it faces. */
  letter?: string
  arrow?: true
  size?: number
  /** Lines that share a road: how far to the right of it this one runs, in its own widths. */
  beside?: number
}
export interface PlanMapLayer {
  label: string
  kinds: readonly PlanKind[]
  /** Only these: what there was, or what is proposed. */
  status?: PlanStatus
  sort?: string
  look: PlanLook
  /** Names or numbers are written beside each. */
  named?: true
  /** Each has a number, and a row of its own in the legend. */
  numbered?: true
  /** Drawn, but not in the legend. */
  quiet?: true
}
export type PlanBase = 'campus' | 'future' | 'city' | 'province'
export interface PlanMap {
  id: string
  title: string
  /** In the report. */
  figure: string
  group: 'Campus today' | 'Campus plan' | 'Region'
  base: PlanBase
  /** Longitude and latitude, where it is not the whole of its base: west, south, east, north. */
  extent?: readonly [number, number, number, number]
  /** Buildings in the colours of what they are for, or of how they are heated. */
  buildings?: 'use' | 'heat'
  /** Shows only what names it in its `maps`. */
  alone?: true
  /** The words under it, when it is not after the campus plan. */
  notice?: string
  layers: readonly PlanMapLayer[]
}

type Row = { label: string; colour: string }
export const buildingRows = {
  use: {
    'student-life': { label: buildingUses['student-life'], colour: '#1d4254' },
    administration: { label: buildingUses.administration, colour: '#b5cf3a' },
    academic: { label: buildingUses.academic, colour: '#a63d50' },
    residence: { label: buildingUses.residence, colour: '#527a2b' },
    operations: { label: buildingUses.operations, colour: '#79afa4' },
  },
  heat: {
    low: { label: 'Buildings on the low-temperature loop', colour: '#b9dc3c' },
    core: { label: 'Buildings on the core loop', colour: '#3fb8b4' },
    none: { label: buildingHeats.none, colour: '#cfcfcf' },
  },
} as const satisfies {
  use: Record<NonNullable<BuildingFacts['use']>, Row>
  heat: Record<NonNullable<BuildingFacts['heat']>, Row>
}

const multiUse: PlanMapLayer = {
  label: 'Multi-use path',
  kinds: ['multi-use-path'],
  look: { colour: '#a9cc33', width: 2 },
}
const axes: PlanMapLayer = {
  label: 'Campus axis',
  kinds: ['axis'],
  look: { colour: '#8d2f1b', width: 1.1, dash: [2.6, 2] },
  named: true,
}

/** The ground as the plan proposes it. */
const openSpace: readonly PlanMapLayer[] = [
  { label: 'Botanical garden and its expansion', kinds: ['garden'], look: { colour: '#7ea867' } },
  { label: 'Meadow', kinds: ['meadow'], look: { colour: '#4f9d80' } },
  { label: 'Edge landscape', kinds: ['edge-landscape'], look: { colour: '#96d0b6' } },
  { label: 'Lawn', kinds: ['lawn'], look: { colour: '#c9de6b' } },
  { label: 'Tree grove', kinds: ['grove'], look: { colour: '#5f8f4f' } },
  { label: 'Plaza', kinds: ['plaza'], look: { colour: '#c2578f' } },
  { label: 'Courtyard', kinds: ['courtyard'], look: { colour: '#8a5fab' } },
  { label: 'Drop-off with walking first', kinds: ['pedestrian-zone'], look: { colour: '#eca083' } },
  { label: 'Outdoor seating', kinds: ['seating'], look: { colour: '#d9d3c4', edge: '#8c8570' } },
  { label: 'Outdoor stairs', kinds: ['stairs'], look: { colour: '#d5d5d5', edge: '#777777' } },
  { label: 'Pond', kinds: ['pond'], look: { colour: '#9cc6cf', edge: '#4d8794' } },
  { label: 'Deck', kinds: ['deck'], look: { colour: '#b98a5a', edge: '#7a5631' } },
  { label: 'Stream', kinds: ['stream'], look: { colour: '#3aa7ad', width: 0.9 } },
  { label: 'New tree', kinds: ['tree'], look: { colour: '#1f4f2f', size: 2.6 } },
]
const quiet = (layers: readonly PlanMapLayer[]) => layers.map((layer): PlanMapLayer => ({ ...layer, quiet: true }))
const pale = (layers: readonly PlanMapLayer[]) =>
  quiet(layers).map((layer) => ({ ...layer, look: { ...layer.look, opacity: 0.45 } }))
const walks: readonly PlanMapLayer[] = [
  { label: 'Walking path', kinds: ['outdoor-path'], look: { colour: '#a08d63', width: 1 } },
  {
    label: 'Trail',
    kinds: ['regional-trail', 'regional-trail-paved', 'trail-link'],
    look: { colour: '#a08d63', width: 0.9, dash: [2.4, 1.6] },
  },
  { label: 'Crosswalk', kinds: ['crossing'], look: { colour: '#777777', width: 2, dash: [0.8, 0.8] } },
]
const notes: PlanMapLayer = {
  label: 'Part of the plan',
  kinds: ['note'],
  look: { colour: '#24423a' },
  numbered: true,
}

export const planMaps: readonly PlanMap[] = [
  {
    id: 'campus-locations',
    title: 'UNBC campuses and regions',
    figure: '1.0',
    group: 'Region',
    base: 'province',
    layers: [
      { label: 'Rest of British Columbia', kinds: ['region'], sort: 'rest', look: { colour: '#dadbd0' } },
      { label: 'Northwest', kinds: ['region'], sort: 'northwest', look: { colour: '#527a2b' } },
      { label: 'Peace River-Liard', kinds: ['region'], sort: 'peace', look: { colour: '#7d7a6e' } },
      { label: 'South Central', kinds: ['region'], sort: 'south-central', look: { colour: '#569c8a' } },
      { label: 'Campus', kinds: ['town'], sort: 'campus', look: { colour: '#c18e12', size: 9 }, named: true },
      { label: 'Community', kinds: ['town'], sort: 'town', look: { colour: '#333333', size: 3 }, named: true },
    ],
  },
  {
    id: 'downtown',
    title: 'Downtown locations',
    figure: '2.0',
    group: 'Region',
    base: 'city',
    extent: [-122.8245, 53.8875, -122.7315, 53.922],
    layers: [{ label: 'UNBC', kinds: ['town'], sort: 'site', look: { colour: '#569c8a', size: 11 }, named: true }],
  },
  {
    id: 'context',
    title: 'Around the campus',
    figure: '2.1',
    group: 'Region',
    base: 'city',
    layers: [
      {
        label: 'UNBC core lands',
        kinds: ['land'],
        sort: 'core',
        look: { colour: '#569c8a', opacity: 0.75, hatch: true },
      },
      {
        label: 'UNBC land reserve',
        kinds: ['land'],
        sort: 'reserve',
        look: { colour: '#8a5560', opacity: 0, hatch: true },
      },
      { label: 'University Heights', kinds: ['land'], sort: 'heights', look: { colour: '#a24aa5', opacity: 0.7 } },
      { label: 'City park', kinds: ['land'], sort: 'park', look: { colour: '#c4d94e', opacity: 0.8 } },
      { label: 'Community forest', kinds: ['land'], sort: 'forest', look: { colour: '#5f8a36', opacity: 0.7 } },
      { label: 'Education', kinds: ['land'], sort: 'education', look: { colour: '#b5465c', opacity: 0.7 } },
      { label: 'Commercial', kinds: ['land'], sort: 'commercial', look: { colour: '#b85a34', opacity: 0.7 } },
      { label: 'Place of worship', kinds: ['land'], sort: 'worship', look: { colour: '#3f6473', opacity: 0.8 } },
      {
        label: 'Trail',
        kinds: ['regional-trail', 'regional-trail-paved'],
        look: { colour: '#36491f', width: 1.1 },
        named: true,
      },
    ],
  },
  {
    id: 'cycling',
    title: 'Cycling infrastructure',
    figure: '2.11',
    group: 'Campus today',
    base: 'campus',
    layers: [
      multiUse,
      { label: 'Showers', kinds: ['shower'], look: { colour: '#1d4254' } },
      { label: 'Bike storage', kinds: ['bike-storage'], look: { colour: '#a9cc33' } },
      { label: 'Bike repair stand', kinds: ['bike-stand'], look: { colour: '#a63d50' } },
    ],
  },
  {
    id: 'walking',
    title: 'Walking network and open space',
    figure: '2.12',
    group: 'Campus today',
    base: 'campus',
    layers: [
      multiUse,
      { label: 'Indoor walking path', kinds: ['indoor-path'], look: { colour: '#569c8a', width: 1.6, dash: [2, 1.4] } },
      {
        label: 'Outdoor walking path',
        kinds: ['outdoor-path'],
        status: 'existing',
        look: { colour: '#c18e12', width: 1.6, dash: [2, 1.4] },
      },
      {
        label: 'UNBC Connector trail',
        kinds: ['connector-trail'],
        look: { colour: '#5b2333', width: 1.6, dash: [2, 1.4] },
      },
    ],
  },
  {
    id: 'transit',
    title: 'Transit routes',
    figure: '2.13',
    group: 'Campus today',
    base: 'campus',
    layers: [
      { label: 'Route 15', kinds: ['bus-route'], sort: '15', look: { colour: '#a4432a', width: 1.6, beside: -1.5 } },
      { label: 'Route 16', kinds: ['bus-route'], sort: '16', look: { colour: '#79afa4', width: 1.6, beside: -0.5 } },
      { label: 'Route 17', kinds: ['bus-route'], sort: '17', look: { colour: '#7fae3a', width: 1.6, beside: 0.5 } },
      { label: 'Route 18', kinds: ['bus-route'], sort: '18', look: { colour: '#2f5d1c', width: 1.6, beside: 1.5 } },
      { label: 'Bus stop', kinds: ['bus-stop'], status: 'existing', look: { colour: '#c18e12' } },
    ],
  },
  {
    id: 'parking',
    title: 'Parking, servicing and loading',
    figure: '2.14',
    group: 'Campus today',
    base: 'campus',
    layers: [
      { label: 'Road', kinds: ['roadway'], look: { colour: '#c6c6c6', width: 4 } },
      { label: 'Parking lot', kinds: ['parking-lot'], status: 'existing', look: { colour: '#56293a' } },
      {
        label: 'Drop-off, also for emergency vehicles',
        kinds: ['drop-off'],
        look: { colour: '#c18e12', width: 4 },
      },
      {
        label: 'Servicing and loading, also for emergency vehicles',
        kinds: ['service'],
        look: { colour: '#e2622f', width: 4 },
      },
      { label: 'Ring Road', kinds: ['ring-road'], status: 'existing', look: { colour: '#8a3a26', width: 5 } },
    ],
  },
  {
    id: 'uses',
    title: 'Building uses',
    figure: '2.15',
    group: 'Campus today',
    base: 'campus',
    buildings: 'use',
    layers: [],
  },
  { id: 'axes', title: 'Campus axes', figure: '2.16', group: 'Campus today', base: 'campus', layers: [axes] },
  {
    id: 'energy',
    title: 'Energy systems',
    figure: '2.20',
    group: 'Campus today',
    base: 'campus',
    buildings: 'heat',
    layers: [
      { label: buildingHeats.low, kinds: ['heat'], sort: 'low', look: { colour: '#9cc425', width: 2 } },
      { label: buildingHeats.core, kinds: ['heat'], sort: 'core', look: { colour: '#249e9a', width: 2 } },
    ],
  },
  {
    id: 'concept',
    title: 'Concept plan',
    figure: '6.1',
    group: 'Campus plan',
    base: 'future',
    layers: [...openSpace, ...walks, notes],
  },
  {
    id: 'open-space',
    title: 'Open space framework',
    figure: '6.2',
    group: 'Campus plan',
    base: 'future',
    layers: [...openSpace, { label: 'Green roof', kinds: ['green-roof'], look: { colour: '#8ca396' } }],
  },
  {
    id: 'future-axes',
    title: 'Campus axes in the plan',
    figure: '6.3',
    group: 'Campus plan',
    base: 'future',
    layers: [axes],
  },
  {
    id: 'views',
    title: 'Views',
    figure: '6.4',
    group: 'Campus plan',
    base: 'future',
    layers: [{ label: 'View to keep', kinds: ['view'], look: { colour: '#e0522b', width: 1.3 }, named: true }],
  },
  {
    id: 'landscape',
    title: 'Landscape areas',
    figure: '6.5',
    group: 'Campus plan',
    base: 'future',
    layers: [
      ...pale(openSpace),
      { label: 'Landscape area', kinds: ['landscape-area'], look: { colour: '#3f6b35' }, numbered: true },
    ],
  },
  {
    id: 'agora-walk',
    title: 'The Agora Walk',
    figure: '6.6',
    group: 'Campus plan',
    base: 'future',
    extent: [-122.8151, 53.8914, -122.8079, 53.8942],
    layers: [...quiet(openSpace), ...quiet(walks), notes],
  },
  {
    id: 'quadrangle',
    title: 'The Quadrangle',
    figure: '6.7',
    group: 'Campus plan',
    base: 'future',
    extent: [-122.8173, 53.8897, -122.8112, 53.8926],
    layers: [...quiet(openSpace), ...quiet(walks), notes],
  },
  {
    id: 'districts',
    title: 'Campus districts',
    figure: '6.10',
    group: 'Campus plan',
    base: 'future',
    layers: [
      { label: 'Academic focus', kinds: ['district'], sort: 'academic', look: { colour: '#d7365c', opacity: 0.35 } },
      { label: 'Academic mixed use', kinds: ['district'], sort: 'mixed', look: { colour: '#8d47a8', opacity: 0.35 } },
      { label: 'Student life', kinds: ['district'], sort: 'student-life', look: { colour: '#e07b2e', opacity: 0.35 } },
      { label: 'Wellness', kinds: ['district'], sort: 'wellness', look: { colour: '#3d9c86', opacity: 0.35 } },
    ],
  },
  {
    id: 'built-form',
    title: 'Built form framework',
    figure: '6.11',
    group: 'Campus plan',
    base: 'future',
    layers: [
      { label: 'Future land trust', kinds: ['land-trust'], look: { colour: '#e8d84a', opacity: 0.55 } },
      { label: 'New building', kinds: ['building'], look: { colour: '#db5f28', edge: '#5b2411' } },
      { label: 'Building expansion', kinds: ['building-expansion'], look: { colour: '#e9a428', edge: '#6b4a10' } },
      axes,
      { label: 'Better way to open space', kinds: ['connection'], look: { colour: '#c8175a', size: 9, arrow: true } },
    ],
  },
  {
    id: 'amenities',
    title: 'Amenity areas',
    figure: '6.13',
    group: 'Campus plan',
    base: 'future',
    layers: [
      {
        label: 'Amenity area',
        kinds: ['amenity-area'],
        look: { colour: '#d5174a', width: 2, dash: [0, 3.4], opacity: 0 },
      },
    ],
  },
  {
    id: 'gateways',
    title: 'Gateways',
    figure: '6.14',
    group: 'Campus plan',
    base: 'future',
    layers: [
      { label: 'Gateway', kinds: ['gateway'], look: { colour: '#7d3a94', width: 1.8, dash: [4, 2.4], opacity: 0 } },
    ],
  },
  {
    id: 'active-transportation',
    title: 'Walking and cycling framework',
    figure: '6.17',
    group: 'Campus plan',
    base: 'future',
    layers: [
      { label: 'Pedestrian crossing', kinds: ['crossing-area'], look: { colour: '#f0b058', opacity: 0.75 } },
      { label: 'Regional trail', kinds: ['regional-trail'], look: { colour: '#2c7412', width: 1 } },
      { label: 'Paved regional trail', kinds: ['regional-trail-paved'], look: { colour: '#a14a9e', width: 1 } },
      {
        label: 'New trail connection',
        kinds: ['trail-link'],
        look: { colour: '#b52c4b', width: 1.2, dash: [2.6, 1.8] },
      },
      { label: 'Outdoor walking path', kinds: ['outdoor-path'], look: { colour: '#d3204f', width: 1.2 } },
      {
        label: 'Main indoor walking path',
        kinds: ['indoor-path'],
        look: { colour: '#4fae92', width: 1.2, dash: [1.6, 1.4] },
      },
      { label: 'Cycle lanes both ways', kinds: ['cycle-lane'], look: { colour: '#1c8fbf', width: 1.6, dash: [4, 2] } },
      {
        label: 'Shared lane for cycling',
        kinds: ['cycle-sharrow'],
        look: { colour: '#1c8fbf', width: 1.6, dash: [0, 3] },
      },
      { label: 'Main entrance', kinds: ['entrance'], look: { colour: '#3c9a7c', size: 5.5, arrow: true } },
    ],
  },
  {
    id: 'vehicles',
    title: 'Vehicle framework',
    figure: '6.18',
    group: 'Campus plan',
    base: 'future',
    layers: [
      { label: 'Pedestrian crossing', kinds: ['crossing-area'], look: { colour: '#f0b058', opacity: 0.75 } },
      { label: 'Parking', kinds: ['parking-lot'], look: { colour: '#aedde6' } },
      { label: 'Road', kinds: ['roadway'], look: { colour: '#23608f', width: 2 } },
      { label: 'Ring Road', kinds: ['ring-road'], look: { colour: '#23608f', width: 4 } },
      {
        label: 'Drop-off with walking first',
        kinds: ['drop-off'],
        look: { colour: '#17a28b', width: 2.6, dash: [2.6, 1.4] },
      },
      {
        label: 'Loading and servicing',
        kinds: ['service'],
        look: { colour: '#17a28b', width: 1.8 },
      },
      { label: 'New bus stop', kinds: ['bus-stop'], status: 'proposed', look: { colour: '#85c81e' } },
      { label: 'Bus stop today', kinds: ['bus-stop'], status: 'existing', look: { colour: '#4d1638' } },
    ],
  },
  {
    id: 'garden-concept',
    title: 'Botanical garden concept',
    figure: 'garden',
    alone: true,
    group: 'Campus plan',
    base: 'campus',
    notice:
      'It shows what the concept proposed, not what is there now. A map from PGMaps, drawn after the concept plan ' +
      'of the David Douglas Botanical Garden. It is not an official map.',
    extent: [-122.8185, 53.8887, -122.8147, 53.8907],
    layers: [
      { label: 'Garden', kinds: ['garden'], look: { colour: '#7ea867' } },
      ...quiet(openSpace.filter(({ kinds }) => !kinds.includes('garden'))),
      { label: 'Parking', kinds: ['parking-lot'], look: { colour: '#c9c9c9' }, quiet: true },
      {
        label: 'Possible visitor centre',
        kinds: ['building'],
        look: { colour: '#f3e2c3', edge: '#6b5a3a', dash: [2.4, 1.4] },
      },
      { label: 'Path', kinds: ['outdoor-path'], look: { colour: '#a08d63', width: 1.8 } },
      notes,
    ],
  },
]
