import { RIPARIAN_WIDTHS, streamStatus, type StreamAssessment } from './streamClass'
import { screenStream, type ReachHydrology } from './streamScreen'

/** A separate record for plan attributes. Order and gradient are never legal class codes. */
export interface StreamReach {
  streamId?: string
  reachId?: string
  streamOrder?: number
  geometrySource?: string
  classificationMethod?: string
  confidence?: string
  gradientPercent?: number
  verificationRequired?: boolean
  fishSensitive?: boolean
  reserveM?: number
  managementM?: number
  strategy?: string
}

export function readStreamReach(raw: unknown): StreamReach | undefined {
  if (raw == null) return
  if (typeof raw !== 'object' || Array.isArray(raw)) throw Error('Expected stream reach attributes.')
  const r = raw as Record<string, unknown>
  const result: StreamReach = {}
  for (const key of [
    'streamId',
    'reachId',
    'geometrySource',
    'classificationMethod',
    'confidence',
    'strategy',
  ] as const) {
    const v = r[key] ?? (key === 'streamId' ? r.stream_id : key === 'reachId' ? r.reach_id : undefined)
    if (v != null && (typeof v === 'string' || typeof v === 'number') && String(v).trim())
      result[key] = String(v).trim().slice(0, 256)
  }
  if (typeof r.gradientPercent === 'number' && Number.isFinite(r.gradientPercent) && r.gradientPercent >= 0)
    result.gradientPercent = r.gradientPercent
  const order = r.streamOrder ?? r.STREAM_ORDER ?? r.stream_order
  if (typeof order === 'number' && Number.isSafeInteger(order) && order > 0) result.streamOrder = order
  if (
    r.verificationRequired === true ||
    (r.Chk_class != null && !/^(?:0|false|no|n|)$/i.test(String(r.Chk_class).trim()))
  )
    result.verificationRequired = true
  if (r.fishSensitive === true) result.fishSensitive = true
  if (r.reserveM != null || r.managementM != null) {
    for (const key of ['reserveM', 'managementM'] as const) {
      const v = r[key]
      if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1000)
        throw Error('Supply both RRZ and RMZ in metres, each from 0 to 1,000.')
      result[key] = v
    }
  }
  if (Object.keys(result).length) return result
}

export interface ReachEvidence {
  streamAssessment?: StreamAssessment
  reachHydrology?: ReachHydrology
  streamReach?: StreamReach
  geometry: { coordinates: unknown }
}

function recognized(value?: string) {
  const code = value
    ?.trim()
    .toUpperCase()
    .replace(/^S1[ -]?([AB])$/, 'S1-$1')
  return code && /^(S[1-6]|S1-[AB]|NCD|NVC)$/.test(code) ? code : undefined
}

export function reachClass(
  f: ReachEvidence,
  reading = screenStream({ assessment: f.streamAssessment, reach: f.reachHydrology }),
) {
  const a = f.streamAssessment
  const status = streamStatus(a, f.geometry.coordinates)
  const source = recognized(a?.importedClass)
  const reviewed = status === 'reviewed' ? a?.reviewedClass : undefined
  const code = reviewed ?? source ?? reading.candidate
  const basis = reviewed ? 'reviewed' : source ? 'source' : code ? 'provisional' : 'unclassified'
  const group = !code
    ? 'unknown'
    : code === 'NCD' || code === 'NVC'
      ? 'drainage'
      : /^S[56]$/.test(code)
        ? 'S5–S6'
        : 'S1–S4'
  const standard = code && code in RIPARIAN_WIDTHS ? RIPARIAN_WIDTHS[code as keyof typeof RIPARIAN_WIDTHS] : undefined
  const r = f.streamReach
  const supplied =
    r?.reserveM != null && r.managementM != null ? { reserveM: r.reserveM, managementM: r.managementM } : undefined
  const plan =
    source && code === source && (source.startsWith('S') || (supplied?.reserveM === 0 && supplied.managementM === 0))
      ? supplied
      : undefined
  const flags: string[] = []
  if (r?.verificationRequired) flags.push('Verify source or trace')
  if (status === 'needs-review') flags.push('Review expired')
  if (a?.importedClass && !source) flags.push('Unrecognized source class')
  if (reviewed && source && reviewed !== source) flags.push('Review differs from source')
  if (source && reading.candidate && source !== reading.candidate) flags.push('Check class against evidence')
  if (
    group === 'S5–S6' &&
    (reading.communityWatershed === 'inside' || reading.fish === 'present' || reading.fish === 'presumed')
  )
    flags.push('Check fish or watershed status')
  if (group === 'S1–S4' && reading.communityWatershed === 'outside' && reading.fish === 'absent-assessed')
    flags.push('Check fish or watershed status')
  if (supplied && !plan) flags.push('Source widths withheld')
  if (plan && standard && (plan.reserveM !== standard.reserveM || plan.managementM !== standard.managementM))
    flags.push('Plan widths differ from s. 47')
  if (code === 'S1' && !plan) flags.push('Resolve S1-A or S1-B')
  return {
    code,
    group,
    basis,
    flags,
    channelWidthM: reading.widthM,
    channelWidthSource: reading.source,
    fish: reading.fish,
    communityWatershed: reading.communityWatershed,
    candidate: reading.candidate,
    widths: plan ?? standard,
    widthBasis: plan ? 'plan' : standard ? 's. 47' : null,
  } as const
}
