import { z } from 'zod'
import observation from './observation.json'

import revision from './revision.json'
export { observation }
export const engineRevision = revision.engine
export function supportsDate(date: string) {
  return date === observation.observed || (observation.previous as string[]).includes(date)
}
export const work = {
  principal: 'Principal building or addition',
  accessory: 'Accessory structure',
  secondary: 'Detached secondary dwelling',
  change: 'Change of use or occupancy',
  alteration: 'Alteration or renovation',
  plumbing: 'Plumbing',
  demolition: 'Demolition',
  subdivision: 'Subdivision',
  land: 'Land alteration',
  soil: 'Soil removal or deposit',
  trees: 'Tree cutting',
  wall: 'Retaining wall',
  sign: 'Sign',
  highway: 'Work in a City highway or boulevard',
}
export const fields = {
  stalls: 'Off-street spaces provided',
  accessible: 'Accessible spaces provided',
  studio: 'Studio dwellings',
  oneBed: 'One bedroom dwellings',
  twoBed: 'Two bedroom dwellings',
  threeBed: 'Dwellings with 3+ bedrooms',
  additionArea: 'Floor area added to principal building (m²)',
  workValue: 'Building permit work value ($)',
  parcelDensity: 'Parcels per hectare excluding roads and common areas',
  avgWidth: 'Average parcel width (m)',
  area: 'Confirmed site or new lot area (m²)',
  width: 'Width under the cited rule (m) · site width for RT1',
  lotWidth: 'RT1 lot width under § 2.3 (m)',
  units: 'Total dwellings on site',
  perBuilding: 'Dwellings per building',
  accessoryGross: 'Combined accessory gross floor area (m²)',
  principalCount: 'Principal dwellings',
  suiteCount: 'Secondary suites',
  buildings: 'Principal buildings',
  commercialShare: 'Commercial share of gross floor area (%)',
  gross: 'Principal gross floor area across all storeys (m²)',
  commercialGross: 'Total commercial gross floor area on site (m²)',
  parkSpaceWidth: 'Manufactured home space width (m)',
  parkSpaceArea: 'Manufactured home space area (m²)',
  serviceGross: 'Site gross floor area for office, financial and health services combined (m²)',
  spaceGross: 'Combined accessory gross floor area per manufactured home space (m²)',
  floor: 'Ground floor area (m²)',
  coverage: 'Site coverage (%)',
  far: 'Floor area ratio',
  accessoryArea: 'Combined accessory footprint (m²)',
  height: 'Height (m)',
  storeys: 'Storeys',
  front: 'Front yard (m)',
  rear: 'Rear yard (m)',
  interior: 'Narrowest interior side yard (m)',
  exterior: 'Exterior side yard (m)',
  separation: 'Building separation (m)',
  wideSide: 'Widest side yard (m)',
  wallHeight: 'Wall height from lower finished grade (m)',
  netSoil: 'Absolute annual net change on parcel (m³)',
  totalSoil: 'Total proposed volume (m³)',
  months: 'Cumulative duration with reclamation (months)',
  treeDistance: 'Tree distance from relevant bank or boundary (m)',
  driveWidth: 'Access width (m)',
  floodDistance: 'Flood setback (m)',
  bluffHeight: 'Bluff height (m)',
  parkDistance: 'Nearest park or education use (m)',
}
export const questions = {
  z8Exception: 'Financial service subject to a site-specific exception under § 15.8.6(3) or (4)?',
  mixedConfirmed: 'Does the building contain both housing and a verified non-residential use?',
  appendix8050: 'Confirmed among the excepted 10% of lots in Bylaw 8050 Appendix A?',
  separateHotel: 'Hotel on a separate lot?',
  interiorAbuts: 'Does the measured interior side abut a listed zone, use or street under this clause?',
  exteriorAbuts: 'Does the measured exterior side abut a listed zone, use or street under this clause?',
  rearAbuts: 'Does the rear abut a listed zone or lane under this clause?',
  parkingArea: 'Inside Parking Area Bylaw Schedule A?',
  addition: 'Only an addition to a principal building?',
  indoor: 'Only interior renovation, repair, maintenance or façade improvement?',
  exclusiveResidential: 'Exclusively self-contained residential units?',
  grouped: 'Single development permit or phased strata with more than two units?',
  water: 'Connected to municipal water?',
  sewer: 'Connected to municipal sewer?',
  protected2023: 'Protected heritage on Dec 7, 2023?',
  schedule: 'City confirmed all or part inside Schedule K?',
  lane: 'Lane access?',
  rearAccess: 'Direct vehicle access to rear or garage/carport?',
  sameWidth: 'Does the same measured width govern both the RT1 site and the lot?',
  splitApplies:
    'Do all listed zones apply to the same proposed lot or portion under § 2.2.4? Cite the survey in evidence.',
  airSpaceParcel: 'Creating an air space parcel?',
  strataLot: 'Creating a strata lot?',
  planMeetsMinimums: 'Does the entire strata plan meet the lot area and lot width provisions?',
  consolidation: 'Consolidating existing lots?',
  dedication: 'Claiming a highway or works dedication exception under § 4.6.1 or 4.6.2?',
  specialSubdivision: 'Claiming the utility, park or protection exception under § 4.6.3 or 4.6.4?',
  attached: 'One side-by-side attached unit per lot?',
  suite: 'Second unit is a secondary suite or secondary dwelling?',
  heritage: 'Currently protected, temporarily protected or on the Heritage Register?',
  groundwaterUse: 'Specified groundwater activity under § 20.4.2?',
  boundary: 'Only an internal lot line adjustment with no new lots?',
  soilException: 'Other documented § 6.1 soil exemption?',
  agAccess: 'Agricultural access exception in § 5.2?',
  drivePermit: 'Driveway access permit?',
  buffer: 'Qualifying screened buffer?',
  floodFill: 'Fill or support to raise floor above flood level?',
  bluff: 'Qualifying bluff?',
  majorRiver: 'Fraser or Nechako River?',
}
export const forms = {
  unknown: 'Select development type',
  single: 'Single detached',
  two: 'Two-unit',
  apartment: 'Apartment',
  other: 'Other housing',
  commercial: 'Commercial',
  mixed: 'Mixed use',
}
export const banks = {
  unknown: 'Select bank and use',
  low: 'Agricultural, outdoor recreation or low density',
  high: 'Commercial, industrial or institutional',
  river: 'Fraser or Nechako',
  ravine: 'Ravine at least 60 m wide',
}
export const keys = <T extends object>(o: T) => Object.keys(o) as Array<Extract<keyof T, string>>
const measure = z.number().finite().nonnegative()
export const projectSchema = z
  .strictObject({
    date: z.iso.date(),
    work: z
      .array(z.enum(keys(work)))
      .refine(
        (list) =>
          list.length === new Set(list).size &&
          list.filter((v) => ['principal', 'secondary', 'accessory'].includes(v)).length <= 1,
      ),
    use: z.string().trim().max(160).default(''),
    role: z.enum(['principalUse', 'secondaryUse']).default('principalUse'),
    form: z.enum(keys(forms)).default('unknown'),
    bank: z.enum(keys(banks)).default('unknown'),
    numbers: z.partialRecord(z.enum(keys(fields)), measure.optional()).default({}),
    answers: z.partialRecord(z.enum(keys(questions)), z.boolean().optional()).default({}),
    evidence: z.string().trim().max(2000).default(''),
  })
  .superRefine(({ numbers: n }, ctx) => {
    if (
      n.area === 0 ||
      (n.coverage ?? 0) > 100 ||
      (n.commercialShare ?? 0) > 100 ||
      [
        n.units,
        n.perBuilding,
        n.principalCount,
        n.suiteCount,
        n.buildings,
        n.stalls,
        n.accessible,
        n.studio,
        n.oneBed,
        n.twoBed,
        n.threeBed,
      ].some((x) => !Number.isInteger(x ?? 0)) ||
      (n.wideSide ?? Infinity) < (n.interior ?? 0)
    )
      ctx.addIssue({
        code: 'custom',
        message: 'Enter a positive area, coverage up to 100%, whole unit counts and consistent side yards.',
      })
  })
export type Project = z.infer<typeof projectSchema>
export type Field = keyof typeof fields
export type Question = keyof typeof questions
export type Scope = 'subdivision' | 'principal' | 'accessory' | 'secondary'
export interface Reference {
  clause: string
  page: number
}
export interface Limit extends Reference {
  field: Field | 'density'
  scope: Scope
  value: number
  op: 'min' | 'max'
  conditional: boolean
  condition?: string
}
export interface Zone extends ReferenceBase {
  uses: (Reference & { role: Project['role']; name: string; qualified: boolean; qualification?: string })[]
  limits: Limit[]
  headings: (Reference & { scope: Scope })[]
}
interface ReferenceBase {
  section: string
  page: number
}
export interface Catalogue {
  sources: Record<string, { url: string; sha256: string }>
  zones: Record<string, Zone>
  register: { id: string; number: string; title: string; adopted: string; missing: boolean; weak: boolean }[]
}
export interface History {
  amendments: {
    number: string
    adopted: string
    page: number
    subject: string
    purpose: string
    matches: { pid: string; basis: 'legal-description' | 'published-pid' | 'address' }[]
  }[]
  exhibits: {
    number: string
    expected: string
    adopted: string
    source: string
    adoptionSource: string | null
    subject: string
    scopeReview?: boolean
  }[]
}

// Keep GIS geometry and host application types out of the replay contract.
const schedule = z.object({
  coverage: z.enum(['full', 'partial', 'outside']),
  overlap: z.enum(['mapped', 'small', 'edge', 'none']),
  squareMetres: measure,
  pages: z.array(z.number().int().positive()),
})
const layer = z
  .object({
    id: z.string().trim().min(1),
    status: z.enum(['mapped', 'review', 'no-overlap', 'unavailable']),
    labels: z.array(z.object({ name: z.string().min(1), squareMetres: measure })),
    squareMetres: measure.nullable(),
    notes: z.array(z.string()),
    zoneDiscrepancy: z.array(z.string()).optional(),
  })
  .refine(
    (o) => !['unavailable', 'no-overlap'].includes(o.status) || o.labels.length === 0,
    'Inactive layers cannot supply designations',
  )
export const siteSchema = z.object({
  cityZoning: z
    .object({
      attribute: z.array(z.string().trim().min(1)),
      mapped: z.array(z.string().trim().min(1)),
      records: z.number().int().positive(),
    })
    .optional(),
  pid: z
    .string()
    .regex(/^\d{9}$/)
    .nullable(),
  address: z.string(),
  outsideCity: z.boolean(),
  legal: z
    .object({ lot: z.string(), districtLot: z.string(), plan: z.string(), block: z.string().optional() })
    .nullish(),
  capturedAt: z.iso.datetime().optional(),
  parcelArea: z.number().positive(),
  notes: z.array(z.string()),
  heritage: z.string().optional(),
  scheduleK: z.object({ assessment: schedule, city: schedule.nullable() }).nullish(),
  parcelMapArea: z
    .union([
      z.object({ status: z.literal('found'), squareMetres: z.number().positive(), plan: z.string().nullable() }),
      z.object({ status: z.enum(['unavailable', 'ambiguous', 'no-match']) }),
    ])
    .optional(),
  overlays: z
    .array(layer)
    .refine((items) => new Set(items.map((item) => item.id)).size === items.length, 'Duplicate site layer'),
})
export type Site = z.infer<typeof siteSchema>

// Recalculate from saved facts only. Never read decisions, links or code from the file.
const savedScreen = z.object({
  format: z.enum(['pgmaps-municipal-1', 'pgmaps-municipal-2']),
  engineRevision: z.string().optional(),
  current: z.literal(true),
  observation: z.object({ catalogue: z.literal(observation.catalogue), observed: z.iso.date().refine(supportsDate) }),
  pid: siteSchema.shape.pid,
  address: z.string(),
  project: projectSchema,
  evidence: z.object({
    cityZoning: siteSchema.shape.cityZoning,
    legal: siteSchema.shape.legal,
    capturedAt: siteSchema.shape.capturedAt,
    area: siteSchema.shape.parcelArea,
    notes: siteSchema.shape.notes,
    layers: siteSchema.shape.overlays,
    schedule: z.tuple([schedule.nullable(), schedule.nullable()]),
    parcelMap: siteSchema.shape.parcelMapArea,
    heritage: siteSchema.shape.heritage,
  }),
})
export function savedInputs(input: unknown) {
  const {
    pid,
    address,
    project,
    observation: savedObservation,
    evidence: e,
    format,
    engineRevision: sourceRevision,
  } = savedScreen.parse(input)
  if (format === 'pgmaps-municipal-2' && sourceRevision !== engineRevision)
    throw Error('Use the matching engine revision for exact replay.')
  if (project.date !== savedObservation.observed) throw Error('The saved project falls outside this public edition.')
  const [assessment, city] = e.schedule
  const site: Site = {
    cityZoning: e.cityZoning,
    pid,
    address,
    legal: e.legal,
    capturedAt: e.capturedAt,
    parcelArea: e.area,
    notes: e.notes,
    overlays: e.layers,
    outsideCity: false,
    heritage: e.heritage,
    parcelMapArea: e.parcelMap,
    scheduleK: assessment ? { assessment, city } : null,
  }
  return { site, project }
}
export const labels = {
  conflict: 'Discrepancy',
  outside: 'Outside baseline',
  missing: 'More information needed',
  review: 'Verify',
  within: 'Within baseline',
  info: 'Evidence',
  inactive: 'No trigger found',
  unavailable: 'Out of scope',
}
export type Status = keyof typeof labels
export interface Finding {
  evidenceLevel: 'provisional' | 'unresolved'
  conditionalStatus?: 'within' | 'outside' | 'inactive'
  id: string
  status: Status
  title: string
  detail: string
  bylaw: string
  clause: string
  page: number
}
export interface Context {
  project: Project
  site: Site
  add: (id: string, status: Status, title: string, detail: string, bylaw: string, clause: string, page: number) => void
  need: (...names: Field[]) => void
  ask: (...names: Question[]) => void
}
export function vancouverDay(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Vancouver',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date)
}
export function verifyCatalogue(c: Catalogue) {
  if (
    c.register.length !== observation.records ||
    Object.keys(c.zones).length !== 68 ||
    Object.entries(observation.documents).some(
      ([n, hash]) => c.sources[n]?.sha256 !== hash || !c.sources[n]?.url.startsWith('https://www.princegeorge.ca/'),
    )
  )
    throw Error('Municipal catalogue does not match the reviewed edition.')
  return c
}
