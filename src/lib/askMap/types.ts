/**
 * Ask the map: a question becomes a plan (one tool call), the tool reads live public sources, and the reply is text
 * plus annotations drawn on the map. Everything in this folder is free of the DOM, so a language model, an outside agent
 * (WebMCP) or the built-in rules (`intent.ts`) can fill in the same plan and get the same map.
 */
export type Position = [lng: number, lat: number]
export type Box = [west: number, south: number, east: number, north: number]

export type AnnotationKind = 'area' | 'route' | 'place'

/** Something the reply put on the map: outlined, then lettered and labelled. */
export interface Annotation {
  id: string
  letter: string
  /** A CSS hex colour, the same on the map and in the reply. */
  colour: string
  kind: AnnotationKind
  /** The full name, for the reply and screen readers. */
  name: string
  /** The pill beside the badge, a short name and the one number that matters. */
  label: string
  geometry: GeoJSON.Geometry
  /** Where the badge stands. */
  anchor: Position
  /** A line drawn dashed: a straight line rather than a road. */
  dashed?: boolean
}

/** A run of reply text; `ref` is the annotation it names, `href` a link. */
export interface ReplyPart {
  text: string
  ref?: string
  href?: string
}

export type ReplyBlock = { type: 'text'; parts: ReplyPart[] } | { type: 'list'; items: ReplyPart[][] }

export interface ReplySource {
  label: string
  href: string
}

export type StepIcon = 'route' | 'area' | 'layers' | 'search' | 'place' | 'think'

export interface ReplyStep {
  label: string
  icon: StepIcon
}

export type LayerId = 'construction' | 'conditions' | 'fires'

export interface Place {
  /** "Prince George, BC" */
  label: string
  /** "Prince George" */
  name: string
  position: Position
  box: Box
  country: string
}

export interface RouteLeg {
  from: Place
  to: Place
  metres: number
  seconds: number
  line: Position[]
}

export interface Route {
  legs: RouteLeg[]
  metres: number
  seconds: number
  line: Position[]
}

export type ParkLevel = 'national' | 'provincial'

export interface ParksPlan {
  tool: 'find_parks'
  level: ParkLevel
  /** A province, territory, state or country id from `regions.ts`. */
  region?: string
  near?: string
  alongRoute?: boolean
}

/** One tool call. This union is the whole contract between whatever reads the question and the map. */
export type Plan =
  | { tool: 'measure_drive'; from: string; to: string; via?: string[] }
  /** The last route again through another place, both kept on the map. */
  | { tool: 'compare_via'; via: string }
  | { tool: 'straight_line'; from?: string; to?: string }
  | ParksPlan
  | { tool: 'find_places'; category: string; near?: string }
  | { tool: 'set_layer'; layer: LayerId; on: boolean }
  /** Around a place, else along the last route, else all of it (`everywhere`: all of it whatever the route). */
  | { tool: 'read_layer'; layer: LayerId; near?: string; everywhere?: boolean }
  | { tool: 'show_place'; place: string }
  | { tool: 'clear_annotations' }
  /** Nothing here answers it; `about` is a subject people ask for that has no open source wired in. */
  | { tool: 'none'; about?: string }

/** What a follow-up can refer back to. */
export interface AskMemory {
  route?: Route
  parks?: ParksPlan
  places?: { category: string; near?: string }
}

export interface AskReply {
  blocks: ReplyBlock[]
  sources: ReplySource[]
  /** Replaces what is on the map; undefined leaves it alone. */
  annotations?: Annotation[]
  /** Layers this turned on or off. */
  layers?: Partial<Record<LayerId, boolean>>
  /** What the next question can refer to. */
  memory: AskMemory
}
