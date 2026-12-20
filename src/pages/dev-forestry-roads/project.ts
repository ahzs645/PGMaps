import { readStreamReach } from '../../lib/watershed/reachClass'
import { readReachHydrology } from '../../lib/watershed/streamScreen'
import { parseHarvestPlanning } from './harvestPlanning'
/** Versioned, bounded project and interchange formats; no network or DOM access. */
import { parseRoadLegal } from './legal/roadLegalRecord'
import {
  formatStationLabel,
  hasStationing,
  labelStation,
  parseRoadStationing,
  stationingSummary,
  withStationing,
} from './roadStationing'
import { LOCAL_PLANE_EPSG } from '@/lib/geo/projectedCrs'
import { parseStreamAssessment } from './streamClass'
import { parseConstraintPolicy } from './constraints'
import { parseCrossingCostItems, parseCrossingRecords } from './crossingPlanProject'
import { parseProvincialStreamData, parseProvincialStreamSource } from './provincialStreamData'
import { streamPlanningReportSection, constraintPlanningReportSection } from './streamReports'
import { crossingReportHtml } from './crossingPlan'
import { calculatedAlignment, hasCompleteCoverage } from './analysisResult'
import { invalidInputMessages, invalidInputNotice, refuseInvalidResults } from './inputErrors'
import { distance, positionAt } from './engine'
import { parseEngineering } from './engineeringProject'
import { parseRateEvidence } from './costEvidence/rateAdoption'
import { costAssumptionRowsHtml, projectBudgetReportHtml } from './costReportHtml'
import { parseRateBuildUps } from './costEvidence/rateBuildUps'
import { parseProjectCostLocation } from './costPlaces/projectLocation'
import { parseTransportPlan } from './transportPlan'
import { parseCostSchedule } from './costSchedule'
import { parseCostScenarios } from './costScenarios'
import { surfacingSupplyCost } from './gravel'
import { sectionStations } from './designExports'
import { createEngineeringDesign, materialPlanMissing, type EngineeringCosts } from './engineeringTypes'
import { flagNotes, groupNamedWarnings } from './reportWarnings'
import { resolvedCableLine } from './cableGeometry'
import { parseRigging, parseSagModel } from './cableMechanics'
import { parseSupportLayout } from './cableLayout/settings'
import { parseFieldProfile } from './dline/fieldProfile'
import { parseRiggingSets } from './dline/riggingSets'
import { curvatureCorrectionText } from './curvedVolume'
import { parseSightSettings } from './sightDistance'
import { parseRoadEvidence } from './existingRoadEvidence'
import { parseHarvestEvidence, parseHarvestHistoryYear } from '@/lib/forestry/bcHarvest'
import { parseAccessHistoryState } from './accessHistory'
import { legacyAccessInvestigation } from './investigationWorkspace'
import { parseRouteSearchOptions } from './routing'
import { parseNetworkPlanning } from './roads/planning'
import { parseTotalCostPlanning } from './fullCostPlanning'
import { parseFullCostRecord } from './fullCostRecord'
import { fullCostExportEvidence, fullCostReportSection } from './fullCostExports'
import { validateCurveCriteria, validateCurveSettings } from './roadCriteria'
import { validateTemplate } from './templates'
import { MAX_DITCH_DEPTH_M, MAX_DITCH_WIDTH_M, parseSectionStructures } from './sectionStructures'
import { analyzeSweptPath, validateVehicleCheck } from './sweptPath'
import { parseDesignVehicle, parseVehicleLibrary } from './vehicleLibrary'
import { parseRoadReportSettings } from './reportSettings'
import {
  omittedSectionsNotice,
  reportIncludes,
  reportSectionOrder,
  type ReportOrderId,
  type ReportSectionId,
  type ReportSectionsUnavailable,
} from './reportContents'
import { parseVerticalAlternativeFields, snapshotActiveVerticalAlternative } from './verticalAlternatives'
import {
  DRAINAGE_ALGORITHM_VERSION,
  parseDrainageProjectState,
  drainageReportHtml,
  drainageInputFingerprint,
} from './drainageEvidence'
import { parseGroundDrainage } from './groundDrainage'
import { parseTerrainPreparation, parseTerrainBackgrounds } from './terrainPreparation'
import { parseTerrainReferenceSurfaces, pointCloudImportSummary } from './terrain'
import { parseSectionComponents, parseSectionLayers } from './sectionAssembly'
import { parseRockCut } from './rockExcavation'
import { parseSurveyBooks } from './surveyInterchange'
import { localRasterResolution } from '@/lib/forestry/terrain/localRaster'
import { DEFAULT_ROAD_SETTINGS, DEFAULT_TEMPLATE, exportGrid, roadProjection, validateRoadRaster } from './terrain'
import {
  balancePointsReportHtml,
  clearingReportHtml,
  endHaulReportHtml,
  quantityScheduleReportHtml,
  recordChangesReportHtml,
  slopeStakeReportHtml,
  type BuilderReportContext,
} from './builderReportHtml'
import type {
  Alignment,
  CableLine,
  ContextFeature,
  Coordinate,
  MappedRoadOrigin,
  RoadAnalysis,
  RoadProject,
  RoadSettings,
  RoadStation,
  RoadTemplate,
  TerrainMetadata,
  CurveDesign,
  CurveLookupTable,
  CurveSettings,
  VehicleCheck,
  VerticalControl,
  VerticalStandards,
  WidthOverride,
} from './types'
import { parseMapNotes } from './mapNotes'
import { BATTER_SOURCE_KEYS, parseBatterSource } from './groundBatters'
import { parseRoadEngSource } from './roadEngImport'
import { parseRoadEngTerrainSource } from './roadEngTerrain'
import { parseOwnDemRef } from './ownDem'
import { parseGroundChoice } from './groundLayers'
import { parseRoadEngDLineRecord } from './roadEngDLines'
import { parseReferenceFeatures, referenceGeoJson } from './referenceFeatures'
import { parsePdfSource, sourceAttributes } from './sourceMetadata'
import { CUTBLOCK_BUFFER_PATTERNS, keepCutblockBuffers, MAX_CUTBLOCK_BUFFER_M } from './cutblockBuffers'
import { keepReferenceStyles, parseReferenceStyles } from './referenceStyles'
import { parsePlanDisplay, planDisplayIsEmpty } from './planDisplay'
import { gradeRule, gradeRuleText, parseDesignStandards } from './designStandards'
import { emptyFieldText } from '@/lib/mapSheet/emptyFields'
import { issueStamp, parseProjectIssue, PLANNING_CAVEAT } from './projectIssue'
import { parseFieldReview } from './fieldReview'
import { parseHaulSettings } from './haulReview'
import { projectReadiness, readinessReportHtml, vehicleFit, type VehicleFit } from './readiness'
import { buildCrossingRegister, crossingRegisterReportHtml, registerExportCrossings } from './crossingRegister'
import { designerCrossingProperties } from '@/lib/forestry/designerCrossings'
import { buildCulvertSchedule, culvertScheduleReportHtml } from './culverts/culvertSchedule'
import { culvertChannels } from './culverts/culvertChannels'
import { vehiclePreset } from './jobStandards'
import { foundRoadSearchRows, parseFoundRoadSearchSettings } from './foundRoadSearch'
import { terrainResolution } from './tinGround'

const MAX_ALIGNMENTS = 20
const MAX_POINTS = 2000
const MAX_CONTEXT_VERTICES = 50_000
function object(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error(`${label} must be an object.`)
  return value as Record<string, unknown>
}
function text(value: unknown, label: string, max = 200): string {
  if (typeof value !== 'string' || !value.trim() || value.length > max)
    throw Error(`${label} must contain 1–${max} characters.`)
  return value.trim()
}
function number(value: unknown, label: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max)
    throw Error(`${label} must be between ${min} and ${max}.`)
  return value
}
function list(value: unknown, label: string, max: number, min = 0): unknown[] {
  if (!Array.isArray(value) || value.length > max || value.length < min)
    throw Error(`${label} must contain ${min}–${max} entries.`)
  return value
}
function id(value: unknown, label: string) {
  const result = text(value, label, 100)
  if (!/^[a-zA-Z0-9_.:-]+$/.test(result)) throw Error(`${label} contains unsupported characters.`)
  return result
}
function coordinate(value: unknown, label: string): Coordinate {
  const p = list(value, label, 3, 2)
  // GeoJSON heights, when present, are not ground observations or vertical design controls.
  if (p.length === 3) number(p[2], `${label} elevation`, -12000, 12000)
  const longitude = number(p[0], `${label} longitude`, -180, 180)
  const latitude = number(p[1], `${label} latitude`, -85, 85)
  if (Math.abs(latitude) >= 85) throw Error(`${label} latitude must be strictly between -85 and 85 degrees.`)
  return [longitude, latitude]
}
function unique(items: Array<{ id: string }>, label: string) {
  if (new Set(items.map((p) => p.id)).size !== items.length) throw Error(`${label} must have unique IDs.`)
}
/** Centreline ground a design file recorded: at most 10,000 [chainage, elevation] pairs, in order. */
/** A road's kept RoadEng design parts: refused, never repaired, when malformed; its fallback section is a section. */
function parseKeptRoadEngSource(raw: unknown): NonNullable<Alignment['roadEngSource']> {
  const source = parseRoadEngSource(raw)
  if (!source) throw Error('The kept RoadEng design parts are not valid.')
  return source.fallback ? { ...source, fallback: parseTemplate(source.fallback) } : source
}
function parseFileGround(raw: unknown): NonNullable<Alignment['fileGround']> {
  const r = object(raw, 'Design-file ground')
  const points = list(r.points, 'Design-file ground points', 10_000, 2).map((pair) => {
    if (!Array.isArray(pair) || pair.length !== 2 || !pair.every((n) => typeof n === 'number' && Number.isFinite(n)))
      throw Error('Design-file ground points must be [chainage, elevation] pairs.')
    return [pair[0], pair[1]] as [number, number]
  })
  if (points.some((p, k) => k > 0 && p[0] < points[k - 1][0]))
    throw Error('Design-file ground points must run along the road.')
  return { source: text(r.source, 'Design-file ground source', 200), points }
}

function parseFsrConnection(raw: unknown): NonNullable<Alignment['fsrConnection']> {
  const r = object(raw, 'FSR connection record')
  if (r.endpoint !== 'start' && r.endpoint !== 'end') throw Error('Invalid FSR connection origin endpoint.')
  if (typeof r.preference !== 'string' || !['nearest', 'lowest-cost', 'chosen'].includes(r.preference))
    throw Error('Invalid FSR connection preference.')
  return {
    targetFeatureId: id(r.targetFeatureId, 'FSR target ID'),
    targetName: text(r.targetName, 'FSR target name'),
    targetCoordinate: coordinate(r.targetCoordinate, 'FSR junction'),
    originCoordinate: coordinate(r.originCoordinate, 'FSR origin'),
    originAlignmentId: id(r.originAlignmentId, 'FSR origin alignment'),
    endpoint: r.endpoint,
    preference: r.preference as NonNullable<Alignment['fsrConnection']>['preference'],
    networkScope: text(r.networkScope, 'FSR network scope', 2000),
    straightLineDistanceM: number(r.straightLineDistanceM, 'FSR straight-line distance', 0, 100000),
    routeLengthM: number(r.routeLengthM, 'FSR generated route length', 0, 100000),
    searchCost: number(r.searchCost, 'FSR search cost', 0, 1e15),
  }
}
function parseRouteSearch(raw: unknown): NonNullable<Alignment['routeSearch']> {
  const r = object(raw, 'Route search record')
  if (r.kind !== 'terrain-cost') throw Error('Invalid route search record.')
  const of = number(r.of, 'Route search count', 1, 5)
  return {
    kind: r.kind,
    rank: number(r.rank, 'Route search rank', 1, of),
    of,
    searchScore: number(r.searchScore, 'Route search score', 0, 1e15),
    lengthM: number(r.lengthM, 'Searched route length', 0, 100000),
    crossings: number(r.crossings, 'Searched route crossings', 0, 100000),
    name: text(r.name, 'Route search name'),
    pointsKey: text(r.pointsKey, 'Route search fingerprint', 100),
    ...(r.templateKey === undefined
      ? {}
      : { templateKey: text(r.templateKey, 'Route search template fingerprint', 100) }),
  }
}
function parseTemplate(raw: unknown): RoadTemplate {
  const r = object(raw, 'Road template')
  const result: RoadTemplate = {
    leftWidth: number(r.leftWidth, 'Left width', 0.1, 50),
    rightWidth: number(r.rightWidth, 'Right width', 0.1, 50),
    crossfallPercent: number(r.crossfallPercent, 'Crossfall', 0, 20),
    cutSlope: number(r.cutSlope, 'Cut slope H:V', 0.1, 10),
    fillSlope: number(r.fillSlope, 'Fill slope H:V', 0.1, 10),
    ditchWidth: number(r.ditchWidth, 'Ditch width', 0, MAX_DITCH_WIDTH_M),
    ditchDepth: number(r.ditchDepth, 'Ditch depth', 0, MAX_DITCH_DEPTH_M),
    surfaceDepth: number(r.surfaceDepth, 'Surface depth', 0, 2),
  }
  const optional = [
    ['leftCrossfallPercent', -20, 20],
    ['rightCrossfallPercent', -20, 20],
    ['leftCutSlope', 0.1, 10],
    ['rightCutSlope', 0.1, 10],
    ['leftFillSlope', 0.1, 10],
    ['rightFillSlope', 0.1, 10],
    ['leftDitchWidth', 0, MAX_DITCH_WIDTH_M],
    ['rightDitchWidth', 0, MAX_DITCH_WIDTH_M],
    ['leftDitchDepth', 0, MAX_DITCH_DEPTH_M],
    ['rightDitchDepth', 0, MAX_DITCH_DEPTH_M],
    ['ditchBottomWidth', 0, MAX_DITCH_WIDTH_M],
    ['leftDitchBottomWidth', 0, MAX_DITCH_WIDTH_M],
    ['rightDitchBottomWidth', 0, MAX_DITCH_WIDTH_M],
    ['leftSurfaceDepth', 0, 2],
    ['rightSurfaceDepth', 0, 2],
  ] as const
  for (const [key, min, max] of optional) if (r[key] !== undefined) result[key] = number(r[key], key, min, max)
  if (r.components !== undefined) result.components = parseSectionComponents(r.components)
  if (r.layers !== undefined) result.layers = parseSectionLayers(r.layers)
  for (const key of ['rockCut', 'leftRockCut', 'rightRockCut'] as const)
    if (r[key] !== undefined) result[key] = parseRockCut(r[key], `Template ${key}`)
  for (const key of BATTER_SOURCE_KEYS)
    if (r[key] !== undefined) result[key] = parseBatterSource(r[key], `Template ${key}`)
  // Ditch inslopes, benches, walls, barriers and sub-cuts (`sectionStructures.ts`).
  Object.assign(result, parseSectionStructures(r))
  // The rules that relate one value to another (a ditch bottom no wider than its top) are the
  // engine's. A file is held to them too, so it never opens as a road that cannot be calculated.
  validateTemplate(result)
  return result
}
function parseSettings(raw: unknown): RoadSettings {
  const r = object(raw, 'Settings')
  return {
    stationInterval: number(r.stationInterval, 'Station interval', 2, 100),
    crossSectionHalfWidth: number(r.crossSectionHalfWidth, 'Section half-width', 5, 100),
    maxGradePercent: number(r.maxGradePercent, 'Grade threshold', 0.1, 100),
    minRadius: number(r.minRadius, 'Radius threshold', 0, 10000),
    cutRate: number(r.cutRate, 'Cut unit cost', 0, 10000),
    fillRate: number(r.fillRate, 'Fill unit cost', 0, 10000),
    surfacingRate: number(r.surfacingRate, 'Surfacing unit cost', 0, 10000),
    clearingRate: number(r.clearingRate, 'Clearing unit cost', 0, 10000),
    shrinkFactor: number(r.shrinkFactor, 'Reusable cut factor', 0.1, 2),
    ...(r.curvatureCorrection === undefined || r.curvatureCorrection === 'report'
      ? {}
      : r.curvatureCorrection === 'apply'
        ? { curvatureCorrection: 'apply' as const }
        : (() => {
            throw Error('Curvature correction must be report or apply.')
          })()),
  }
}
function parseOverride(raw: unknown): WidthOverride {
  const r = object(raw, 'Widening'),
    start = number(r.start, 'Widening start', 0, 100000),
    end = number(r.end, 'Widening end', 0, 100000)
  if (
    end <= start ||
    typeof r.kind !== 'string' ||
    !['landing', 'turnout'].includes(r.kind) ||
    typeof r.side !== 'string' ||
    !['left', 'right', 'both'].includes(r.side)
  )
    throw Error('Widening needs an ordered station range, a landing/turnout kind and left/right/both side.')
  const entryTaperM = r.entryTaperM === undefined ? undefined : number(r.entryTaperM, 'Entry taper', 0, end - start)
  const exitTaperM = r.exitTaperM === undefined ? undefined : number(r.exitTaperM, 'Exit taper', 0, end - start)
  const taper = number(r.taper, 'Widening taper', 0, 1000)
  if (
    (entryTaperM !== undefined || exitTaperM !== undefined) &&
    (entryTaperM ?? Math.min(taper, (end - start) / 2)) + (exitTaperM ?? Math.min(taper, (end - start) / 2)) >
      end - start + 1e-7
  )
    throw Error('Entry and exit tapers must fit inside the widening range.')
  return {
    id: id(r.id, 'Widening ID'),
    name: text(r.name, 'Widening name'),
    kind: r.kind as WidthOverride['kind'],
    side: r.side as WidthOverride['side'],
    start,
    end,
    taper,
    ...(entryTaperM === undefined ? {} : { entryTaperM }),
    ...(exitTaperM === undefined ? {} : { exitTaperM }),
    extraWidth: number(r.extraWidth, 'Extra width', 0, 50),
  }
}
const optionalNumber = (value: unknown, label: string, min: number, max: number) =>
  value === null || value === undefined ? null : number(value, label, min, max)
function parseVerticalStandards(raw: unknown): VerticalStandards {
  const r = object(raw, 'Vertical standards')
  const gradeRanges = list(r.gradeRanges, 'Grade ranges', 100).map((rawRange) => {
    const g = object(rawRange, 'Grade range')
    const range = {
      id: id(g.id, 'Grade range ID'),
      start: optionalNumber(g.start, 'Grade range start', 0, 100000),
      end: optionalNumber(g.end, 'Grade range end', 0, 100000),
      minGradePercent: optionalNumber(g.minGradePercent, 'Minimum grade', -100, 100),
      maxGradePercent: optionalNumber(g.maxGradePercent, 'Maximum grade', -100, 100),
    }
    if (range.start !== null && range.end !== null && range.end <= range.start)
      throw Error('Grade range stations must increase.')
    if (
      range.minGradePercent !== null &&
      range.maxGradePercent !== null &&
      range.maxGradePercent < range.minGradePercent
    )
      throw Error('A grade range maximum cannot be below its minimum.')
    return range
  })
  unique(gradeRanges, 'Grade ranges')
  return {
    gradeRanges,
    minSagK: optionalNumber(r.minSagK, 'Minimum sag K', 0, 1000),
    minCrestK: optionalNumber(r.minCrestK, 'Minimum crest K', 0, 1000),
    minCurveLengthM: optionalNumber(r.minCurveLengthM, 'Minimum vertical curve length', 0, 10000),
    minTangentLengthM: optionalNumber(r.minTangentLengthM, 'Minimum tangent length', 0, 10000),
    ...(r.curvatureRanges === undefined
      ? {}
      : {
          curvatureRanges: (() => {
            const ranges = list(r.curvatureRanges, 'Curvature ranges', 100).map((rawRange) => {
              const c = object(rawRange, 'Curvature range')
              const start = optionalNumber(c.start, 'Curvature range start', 0, 100000)
              const end = optionalNumber(c.end, 'Curvature range end', 0, 100000)
              if (start !== null && end !== null && end <= start) throw Error('Curvature range stations must increase.')
              if (c.linear !== undefined && typeof c.linear !== 'boolean')
                throw Error('Linear curvature constraint must be a boolean.')
              return {
                id: id(c.id, 'Curvature range ID'),
                start,
                end,
                minSagK: optionalNumber(c.minSagK, 'Range minimum sag K', 0, 1000),
                minCrestK: optionalNumber(c.minCrestK, 'Range minimum crest K', 0, 1000),
                ...(c.linear === undefined ? {} : { linear: c.linear as boolean }),
              }
            })
            unique(ranges, 'Curvature ranges')
            return ranges
          })(),
        }),
  }
}
function parseVerticalControl(raw: unknown): VerticalControl {
  const c = object(raw, 'Vertical control point')
  const control = {
    id: id(c.id, 'Control point ID'),
    chainage: number(c.chainage, 'Control station', 0, 100000),
    elevation: optionalNumber(c.elevation, 'Control elevation', -12000, 12000),
    toleranceAboveM: number(c.toleranceAboveM, 'Tolerance above', 0, 1000),
    toleranceBelowM: number(c.toleranceBelowM, 'Tolerance below', 0, 1000),
    gradePercent: optionalNumber(c.gradePercent, 'Control grade', -100, 100),
    gradeTolerancePercent: number(c.gradeTolerancePercent, 'Grade tolerance', 0, 100),
  }
  if (control.elevation === null && control.gradePercent === null)
    throw Error('A vertical control point needs an elevation, a grade or both.')
  // Older files carry neither field, and read exactly as before.
  if (c.bound === undefined && c.crossing === undefined) return control
  if (c.bound !== undefined && c.bound !== 'minimum') throw Error('A vertical control bound must be minimum.')
  if (c.bound === 'minimum' && control.elevation === null)
    throw Error('A minimum elevation control needs its elevation.')
  const crossing =
    c.crossing === undefined
      ? undefined
      : (() => {
          const x = object(c.crossing, 'Control crossing')
          return { id: text(x.id, 'Control crossing ID'), name: text(x.name, 'Control crossing name') }
        })()
  return {
    ...control,
    ...(c.bound === 'minimum' ? { bound: 'minimum' as const } : {}),
    ...(crossing ? { crossing } : {}),
  }
}
function parseVehicleCheck(raw: unknown): VehicleCheck {
  const r = object(raw, 'Vehicle check')
  const result: VehicleCheck = {
    direction: r.direction === 'up' || r.direction === 'down' || r.direction === 'both' ? r.direction : 'both',
    clearanceM: number(r.clearanceM, 'Wheel clearance', 0, 5),
    vehicle: parseDesignVehicle(r.vehicle),
  }
  validateVehicleCheck(result)
  return result
}
function parseCurveDesign(raw: unknown): CurveDesign {
  const r = object(raw, 'Curve design')
  const result: CurveDesign = {
    designSpeedKmh: number(r.designSpeedKmh, 'Design speed', 1, 150),
    maxSuperelevationPercent: number(r.maxSuperelevationPercent, 'Maximum superelevation', 0, 20),
    sideFrictionFactor: number(r.sideFrictionFactor, 'Side friction factor', 0, 1),
    runoffLengthM: number(r.runoffLengthM, 'Runoff length', 0, 1000),
    wideningVehicleLengthM: optionalNumber(r.wideningVehicleLengthM, 'Widening vehicle length', 0, 50),
    ...(r.criteriaName === undefined
      ? {}
      : {
          criteriaName:
            typeof r.criteriaName === 'string' && r.criteriaName.length <= 200
              ? r.criteriaName
              : text(r.criteriaName, 'Criteria name'),
        }),
    ...(r.criteriaSource === undefined
      ? {}
      : {
          criteriaSource:
            typeof r.criteriaSource === 'string' && r.criteriaSource.length <= 2000
              ? r.criteriaSource
              : text(r.criteriaSource, 'Criteria source', 2000),
        }),
    ...(r.insideWideningM === undefined
      ? {}
      : { insideWideningM: number(r.insideWideningM, 'Inside widening', 0, 50) }),
    ...(r.outsideWideningM === undefined
      ? {}
      : { outsideWideningM: number(r.outsideWideningM, 'Outside widening', 0, 50) }),
    ...(r.wideningTable === undefined
      ? {}
      : {
          wideningTable: list(r.wideningTable, 'Widening table', 400).map((rawRow) => {
            const row = object(rawRow, 'Widening row')
            return {
              radiusM: number(row.radiusM, 'Widening radius', 0.001, 10000),
              deflectionDegrees: number(row.deflectionDegrees, 'Widening deflection', 0, 180),
              insideM: number(row.insideM, 'Inside widening', 0, 50),
              outsideM: number(row.outsideM, 'Outside widening', 0, 50),
            }
          }),
        }),
    ...(r.superelevationMode === 'table' ||
    r.superelevationMode === 'formula' ||
    r.superelevationMode === 'sideFriction'
      ? { superelevationMode: r.superelevationMode }
      : {}),
    ...(r.superelevationTable === undefined
      ? {}
      : { superelevationTable: parseCurveLookupTable(r.superelevationTable, 'Superelevation table') }),
    ...(r.runoffTable === undefined ? {} : { runoffTable: parseCurveLookupTable(r.runoffTable, 'Runoff table') }),
    ...(r.sideFrictionTable === undefined
      ? {}
      : (() => {
          const t = object(r.sideFrictionTable, 'Side friction table')
          return {
            sideFrictionTable: {
              speedsKmh: list(t.speedsKmh, 'Side friction speeds', 100, 1).map((v) =>
                number(v, 'Side friction speed', 0.001, 300),
              ),
              values: list(t.values, 'Side friction values', 100, 1).map((v) =>
                v === null ? null : number(v, 'Side friction', 0, 2),
              ),
            },
          }
        })()),
    ...(r.transitionFraction === undefined
      ? {}
      : { transitionFraction: number(r.transitionFraction, 'Runoff share outside the curve', 0, 1) }),
    ...(r.tangentRunout === true ? { tangentRunout: true } : {}),
  }
  validateCurveCriteria(result)
  return result
}
function parseCurveLookupTable(raw: unknown, label: string): CurveLookupTable {
  const t = object(raw, label)
  const speedsKmh = list(t.speedsKmh, `${label} speeds`, 100, 1).map((v) => number(v, `${label} speed`, 0.001, 300))
  const table: CurveLookupTable = {
    ...(t.description === undefined
      ? {}
      : {
          description: list(t.description, `${label} description`, 100).map((d) => {
            if (typeof d !== 'string' || d.length > 500)
              throw Error(`${label} description lines hold up to 500 characters.`)
            return d
          }),
        }),
    speedsKmh,
    rows: list(t.rows, `${label} rows`, 2000, 1).map((rawRow) => {
      const row = object(rawRow, `${label} row`)
      return {
        radiusM: number(row.radiusM, `${label} radius`, 0.001, 100_000),
        values: list(row.values, `${label} values`, 100, 1).map((v) =>
          v === null ? null : number(v, `${label} value`, 0, 10_000),
        ),
      }
    }),
  }
  return table
}
function parseCurveSettings(raw: unknown): CurveSettings | undefined {
  const r = object(raw, 'Curve settings')
  const keys = [
    'designSpeedKmh',
    'maxSuperelevationPercent',
    'superelevationPercent',
    'runoffInM',
    'runoffOutM',
    'transitionFraction',
    'maxSideFriction',
    'tableRadiusScale',
    'insideWideningM',
    'outsideWideningM',
  ] as const
  const settings: CurveSettings = {}
  for (const key of keys)
    if (r[key] !== undefined && r[key] !== null) settings[key] = number(r[key], `Curve ${key}`, 0, 10_000)
  if (r.useMinimumRadius !== undefined && r.useMinimumRadius !== null) {
    if (typeof r.useMinimumRadius !== 'boolean') throw Error("A curve's Use Minimum Radius is on or off.")
    if (r.useMinimumRadius) settings.useMinimumRadius = true
  }
  validateCurveSettings(settings)
  return Object.keys(settings).length ? settings : undefined
}
function parseMappedRoad(raw: unknown): MappedRoadOrigin {
  const r = object(raw, 'Mapped road origin')
  if (r.source !== 'bc-ften' && r.source !== 'user' && r.source !== 'scenario')
    throw Error('A mapped road source must be bc-ften, user or scenario.')
  const strings = (value: unknown, label: string, min: number) =>
    list(value, label, 500, min).map((entry) => text(entry, label, 200))
  return {
    source: r.source,
    roadName: text(r.roadName, 'Mapped road name'),
    contextIds: strings(r.contextIds, 'Mapped road parts', 1),
    sourceIds: strings(r.sourceIds, 'Mapped road source IDs', 0),
    ...(r.forestFileId === undefined ? {} : { forestFileId: text(r.forestFileId, 'Mapped road forest file', 40) }),
    ...(r.roadSectionId === undefined ? {} : { roadSectionId: text(r.roadSectionId, 'Mapped road section', 40) }),
    sourceVertexCount: Math.round(number(r.sourceVertexCount, 'Mapped road source vertices', 2, MAX_CONTEXT_VERTICES)),
    thinningToleranceM: number(r.thinningToleranceM, 'Mapped road thinning tolerance', 0, 1000),
    joinGapsM: list(r.joinGapsM, 'Mapped road joins', 500).map((gap) => number(gap, 'Mapped road join gap', 0, 100000)),
    partsLeftOut: Math.round(number(r.partsLeftOut, 'Mapped road parts left out', 0, 500)),
  }
}
/** A road's legal review read tolerantly: a case that does not read is left out (`parseRoadLegal`). */
const legalOf = (raw: unknown) => {
  const legal = parseRoadLegal(raw)
  return legal ? { legal } : {}
}

function parseAlignment(raw: unknown): Alignment {
  const r = object(raw, 'Alignment'),
    key = id(r.id, 'Alignment ID')
  const points = list(r.points, 'Horizontal points', MAX_POINTS, 2).map((rawPoint, i) => {
    const p = object(rawPoint, 'Horizontal point')
    return {
      id: id(p.id, 'Point ID'),
      coordinate: coordinate(p.coordinate, `Point ${i + 1}`),
      radiusM: number(p.radiusM, 'Horizontal radius', 0, 10000),
      ...(p.spiralM === undefined || p.spiralM === null || p.spiralM === 0
        ? {}
        : { spiralM: number(p.spiralM, 'Spiral length', 0, 2000) }),
      ...(() => {
        const curve = p.curve === undefined || p.curve === null ? undefined : parseCurveSettings(p.curve)
        return curve ? { curve } : {}
      })(),
    }
  })
  unique(points, 'Horizontal points')
  let length = 0
  for (let i = 1; i < points.length; i++) {
    const d = distance(points[i - 1].coordinate, points[i].coordinate)
    if (d < 0.001) throw Error('An alignment cannot contain consecutive duplicate horizontal points.')
    length += d
  }
  if (length > 100000) throw Error('Split alignments longer than 100 km into separate projects.')
  const vertical = list(r.vertical, 'Vertical controls', 500).map((rawPoint) => {
    const p = object(rawPoint, 'Vertical control')
    return {
      id: id(p.id, 'Vertical control ID'),
      chainage: number(p.chainage, 'Vertical station', 0, 100000),
      elevation: number(p.elevation, 'Design elevation', -12000, 12000),
      curveLength: number(p.curveLength, 'Vertical curve length', 0, 10000),
    }
  })
  unique(vertical, 'Vertical controls')
  if (vertical.some((p, i) => i > 0 && p.chainage - vertical[i - 1].chainage < 0.001))
    throw Error('Vertical control stations must increase by at least 1 mm.')
  const overrides = list(r.overrides, 'Widenings', 200).map(parseOverride)
  unique(overrides, 'Widenings')
  const color = text(r.color, 'Alignment colour', 9)
  if (!/^#[a-fA-F0-9]{6}$/.test(color)) throw Error('Alignment colours must use #RRGGBB.')
  const result: Alignment = {
    id: key,
    name: text(r.name, 'Alignment name'),
    color,
    points,
    vertical,
    template: parseTemplate(r.template),
    overrides,
    ...(r.engineering === undefined ? {} : { engineering: parseEngineering(r.engineering, parseTemplate) }),
    ...(r.crossingRecords === undefined ? {} : { crossingRecords: parseCrossingRecords(r.crossingRecords) }),
    ...(r.verticalStandards === undefined ? {} : { verticalStandards: parseVerticalStandards(r.verticalStandards) }),
    ...(r.curveDesign === undefined ? {} : { curveDesign: parseCurveDesign(r.curveDesign) }),
    ...(r.vehicleCheck === undefined ? {} : { vehicleCheck: parseVehicleCheck(r.vehicleCheck) }),
    ...(r.sightDistance === undefined ? {} : { sightDistance: parseSightSettings(r.sightDistance) }),
    ...(r.fsrConnection === undefined ? {} : { fsrConnection: parseFsrConnection(r.fsrConnection) }),
    ...(r.routeSearch === undefined ? {} : { routeSearch: parseRouteSearch(r.routeSearch) }),
    ...(r.searchSettings === undefined ? {} : { searchSettings: parseFoundRoadSearchSettings(r.searchSettings) }),
    ...(r.fileGround === undefined ? {} : { fileGround: parseFileGround(r.fileGround) }),
    ...(r.stationing === undefined ? {} : { stationing: parseRoadStationing(r.stationing) }),
    ...(r.legal === undefined ? {} : legalOf(r.legal)),
    ...(r.roadEngSource === undefined ? {} : { roadEngSource: parseKeptRoadEngSource(r.roadEngSource) }),
    ...(r.fullCostRecord === undefined ? {} : { fullCostRecord: parseFullCostRecord(r.fullCostRecord) }),
    ...(r.networkEntryRoadId === undefined
      ? {}
      : { networkEntryRoadId: text(r.networkEntryRoadId, 'Connector road attachment') }),
    ...(r.mappedRoad === undefined ? {} : { mappedRoad: parseMappedRoad(r.mappedRoad) }),
    ...(r.verticalControls === undefined
      ? {}
      : {
          verticalControls: (() => {
            const controls = list(r.verticalControls, 'Vertical control points', 200).map(parseVerticalControl)
            unique(controls, 'Vertical control points')
            return controls
          })(),
        }),
  }
  Object.assign(
    result,
    parseVerticalAlternativeFields(r, (child) => {
      const parsed = parseAlignment({
        ...r,
        ...child,
        engineering: child.engineering,
        verticalStandards: child.verticalStandards,
        verticalControls: child.verticalControls,
        verticalAlternatives: undefined,
        activeVerticalAlternativeId: undefined,
        verticalAlternativeCostMode: undefined,
        fullCostRecord: child.fullCostRecord,
      })
      return {
        vertical: parsed.vertical,
        verticalStandards: parsed.verticalStandards,
        verticalControls: parsed.verticalControls,
        engineering: parsed.engineering,
        fullCostRecord: parsed.fullCostRecord,
      }
    }),
  )
  return snapshotActiveVerticalAlternative(result)
}
function parseTerrain(raw: unknown): TerrainMetadata {
  const r = object(raw, 'Terrain')
  if (typeof r.kind !== 'string' || !['demo', 'geotiff', 'regional'].includes(r.kind))
    throw Error('Unknown terrain source kind.')
  const result: TerrainMetadata = {
    kind: r.kind as TerrainMetadata['kind'],
    name: text(r.name, 'Terrain name'),
    resolutionM: number(r.resolutionM, 'Terrain resolution', 0.01, 5000),
    verticalReference: text(r.verticalReference, 'Vertical reference', 300),
  }
  if (r.preparation !== undefined) result.preparation = parseTerrainPreparation(r.preparation)
  if (r.backgrounds !== undefined) result.backgrounds = parseTerrainBackgrounds(r.backgrounds)
  if (r.referenceSurfaces !== undefined)
    result.referenceSurfaces = parseTerrainReferenceSurfaces(r.referenceSurfaces, result.verticalReference)
  if (r.epsg !== undefined) {
    const epsg = number(r.epsg, 'EPSG code', 1, 100000)
    if (!Number.isInteger(epsg)) throw Error('EPSG code must be an integer.')
    roadProjection(epsg)
    result.epsg = epsg
  }
  if (r.localPlane !== undefined || result.epsg === LOCAL_PLANE_EPSG) {
    const l = object(r.localPlane, 'Local plane')
    if (result.epsg !== LOCAL_PLANE_EPSG)
      throw Error('Only terrain on the local plane records where the plane came from.')
    const offset = l.offsetM
    if (
      !Array.isArray(offset) ||
      offset.length !== 2 ||
      !offset.every((n) => typeof n === 'number' && Number.isFinite(n))
    )
      throw Error('The local plane offset must be two numbers, metres.')
    result.localPlane = {
      offsetM: [offset[0], offset[1]],
      unitM: number(l.unitM, 'Local plane unit', 0.001, 10),
      source: text(l.source, 'Local plane source', 200),
    }
  }
  if (r.sha256 !== undefined) {
    const hash = text(r.sha256, 'Terrain checksum', 64)
    if (!/^[a-f0-9]{64}$/.test(hash)) throw Error('Terrain checksum must be a SHA-256 digest.')
    result.sha256 = hash
  }
  if (r.sourceUrl !== undefined) {
    const url = new URL(text(r.sourceUrl, 'Terrain URL', 2000))
    if (url.protocol !== 'https:' || url.username || url.password)
      throw Error('Terrain provenance URLs must use HTTPS without credentials.')
    result.sourceUrl = url.href
  }
  if (r.bounds !== undefined) {
    const b = r.bounds
    if (
      result.kind !== 'regional' ||
      !Array.isArray(b) ||
      b.length !== 4 ||
      !b.every((n) => typeof n === 'number' && Number.isFinite(n)) ||
      b[0] >= b[2] ||
      b[1] >= b[3] ||
      b[0] < -180 ||
      b[2] > 180 ||
      b[1] < -85 ||
      b[3] > 85
    )
      throw Error('Regional terrain bounds must be [west, south, east, north] in degrees.')
    result.bounds = [b[0], b[1], b[2], b[3]]
  }
  if (r.raster !== undefined) {
    result.raster = validateRoadRaster(r.raster)
    if (
      result.kind !== 'geotiff' ||
      result.epsg !== result.raster.epsg ||
      result.sha256 !== result.raster.sha256 ||
      result.verticalReference !== result.raster.verticalReference
    )
      throw Error('Embedded raster metadata disagrees with the project terrain.')
    const latitude = roadProjection(result.raster.epsg).inverse(result.raster.origin)[1]
    const resolution = localRasterResolution(result.raster, latitude)
    if (!Number.isFinite(resolution) || Math.abs(resolution - result.resolutionM) > 1e-6 * Math.max(1, resolution))
      throw Error('Terrain resolution does not agree with the embedded native raster cells.')
  }
  if (r.roadEngSource !== undefined) result.roadEngSource = parseRoadEngTerrainSource(r.roadEngSource)
  if (r.ownDem !== undefined) {
    if (!result.raster) throw Error('Only an embedded terrain grid records the file it was read from.')
    const ref = parseOwnDemRef(r.ownDem)
    if (ref.epsg !== result.raster.epsg) throw Error('The own DEM record names another CRS than its terrain.')
    result.ownDem = ref
  }
  if (r.fill !== undefined) {
    const f = object(r.fill, 'Terrain fill')
    if (!result.raster) throw Error('Only an embedded terrain grid records a filling source.')
    result.fill = {
      name: text(f.name, 'Terrain fill source', 200),
      resolutionM: number(f.resolutionM, 'Terrain fill resolution', 0.01, 5000),
      sharePercent: number(f.sharePercent, 'Terrain fill share', 0, 100),
    }
  }
  if (r.relief !== undefined) {
    const f = object(r.relief, 'Terrain relief')
    if (!result.raster) throw Error('Only an embedded terrain grid records a hillshade refinement.')
    result.relief = {
      name: text(f.name, 'Terrain relief source', 200),
      sharePercent: number(f.sharePercent, 'Terrain relief share', 0, 100),
      medianChangeM: number(f.medianChangeM, 'Terrain relief median change', 0, 1000),
      p99ChangeM: number(f.p99ChangeM, 'Terrain relief largest change', 0, 1000),
    }
  }
  if (result.kind === 'geotiff' && !result.raster && (!result.sourceUrl || !result.sha256))
    throw Error('A GeoTIFF terrain needs embedded cells or a source URL and checksum.')
  return result
}
function parseContext(raw: unknown): ContextFeature {
  const r = object(raw, 'Context feature'),
    g = object(r.geometry, 'Context geometry')
  const referenceVerticalDatum =
    r.referenceVerticalDatum === undefined
      ? undefined
      : text(r.referenceVerticalDatum, 'Reference feature vertical datum', 300)
  const vertex = (rawPoint: unknown, label: string): number[] => {
    const xy = coordinate(rawPoint, label)
    return referenceVerticalDatum && Array.isArray(rawPoint) && rawPoint.length === 3
      ? [...xy, rawPoint[2] as number]
      : xy
  }
  if (typeof r.kind !== 'string' || !['stream', 'avoid', 'existing-road', 'harvest'].includes(r.kind))
    throw Error('Context kind must be stream, avoid, existing-road or harvest.')
  let geometry: ContextFeature['geometry']
  if (g.type === 'LineString')
    geometry = {
      type: 'LineString',
      coordinates: list(g.coordinates, 'Context line', 10000, 2).map((p) => vertex(p, 'Context vertex')),
    }
  else if (g.type === 'Polygon') {
    const rings = list(g.coordinates, 'Polygon rings', 100, 1).map((ring) =>
      list(ring, 'Polygon vertices', 10000, 4).map((p) => vertex(p, 'Polygon vertex')),
    )
    if (rings.some((ring) => ring[0][0] !== ring[ring.length - 1][0] || ring[0][1] !== ring[ring.length - 1][1]))
      throw Error('Context polygon rings must be closed.')
    geometry = { type: 'Polygon', coordinates: rings }
  } else throw Error('Context must contain LineStrings or Polygons.')
  if ((r.kind === 'stream' || r.kind === 'existing-road') && geometry.type !== 'LineString')
    throw Error('Streams and existing roads need line geometry.')
  return {
    id: id(r.id, 'Context ID'),
    name: text(r.name, 'Context name'),
    kind: r.kind as ContextFeature['kind'],
    geometry,
    ...(r.kind === 'harvest' && r.layerSource !== undefined
      ? { layerSource: text(r.layerSource, 'Cutblock layer source', 200) }
      : {}),
    ...(r.attributes === undefined ? {} : { attributes: sourceAttributes(r.attributes) }),
    ...(r.pdfSource === undefined ? {} : { pdfSource: parsePdfSource(r.pdfSource) }),
    ...(referenceVerticalDatum === undefined ? {} : { referenceVerticalDatum }),
    ...(r.kind === 'existing-road' && r.roadEvidence !== undefined
      ? { roadEvidence: parseRoadEvidence(r.roadEvidence) }
      : {}),
    ...(r.kind === 'harvest' && r.harvestEvidence !== undefined
      ? { harvestEvidence: parseHarvestEvidence(r.harvestEvidence) }
      : {}),
    ...(r.kind === 'avoid' && r.routeCostPerM !== undefined && r.routeCostPerM !== null
      ? { routeCostPerM: number(r.routeCostPerM, 'Zone route cost', 0, 1e6) }
      : {}),
    ...(r.kind === 'avoid' && r.constraint !== undefined ? { constraint: parseConstraintPolicy(r.constraint) } : {}),
    ...(r.kind === 'stream' && r.riparianPolicy !== undefined
      ? { riparianPolicy: parseConstraintPolicy(r.riparianPolicy) }
      : {}),
    ...(r.kind === 'stream' && r.crossingCost !== undefined
      ? { crossingCost: number(r.crossingCost, 'Stream crossing cost', 0, 1e9) }
      : {}),
    ...(r.kind === 'stream' && r.streamReach !== undefined ? { streamReach: readStreamReach(r.streamReach) } : {}),
    ...(r.kind === 'stream' && r.reachHydrology !== undefined
      ? { reachHydrology: readReachHydrology(r.reachHydrology) }
      : {}),
    ...(r.kind === 'stream' && r.crossingGroup !== undefined
      ? { crossingGroup: text(r.crossingGroup, 'Stream crossing group', 100) }
      : {}),
    ...(r.kind === 'stream' && r.streamAssessment !== undefined
      ? { streamAssessment: parseStreamAssessment(r.streamAssessment) }
      : {}),
    ...(r.kind === 'stream' && r.streamSource !== undefined
      ? { streamSource: parseProvincialStreamSource(r.streamSource) }
      : {}),
  }
}
function validateContextBudget(context: ContextFeature[]) {
  const count = context.reduce(
    (sum, f) =>
      sum +
      (f.geometry.type === 'LineString'
        ? f.geometry.coordinates.length
        : f.geometry.coordinates.reduce((n, ring) => n + ring.length, 0)),
    0,
  )
  if (count > MAX_CONTEXT_VERTICES) throw Error('Crop context to at most 50,000 vertices per project.')
  unique(context, 'Context features')
}
function parseCable(raw: unknown): CableLine {
  const r = object(raw, 'D-line')
  const result: CableLine = {
    id: id(r.id, 'D-line ID'),
    name: text(r.name, 'D-line name'),
    start: coordinate(r.start, 'D-line start'),
    end: coordinate(r.end, 'D-line end'),
    startHeight: number(r.startHeight, 'Yarder height', 0, 100),
    endHeight: number(r.endHeight, 'Tailhold height', 0, 100),
    deflectionPercent: number(r.deflectionPercent, 'Deflection', 0, 30),
    ...(r.startOffsetM === undefined ? {} : { startOffsetM: number(r.startOffsetM, 'D-line start offset', -200, 200) }),
    ...(r.endOffsetM === undefined ? {} : { endOffsetM: number(r.endOffsetM, 'D-line end offset', -200, 200) }),
    ...(r.yarderAt === undefined
      ? {}
      : {
          yarderAt: (() => {
            if (r.yarderAt !== 'start' && r.yarderAt !== 'end')
              throw Error('D-line yarder position must be start or end.')
            return r.yarderAt
          })(),
        }),
    ...(r.sagModel === undefined ? {} : { sagModel: parseSagModel(r.sagModel, r.rigging !== undefined) }),
    ...(r.rigging === undefined ? {} : { rigging: parseRigging(r.rigging) }),
    ...(r.supportLayout === undefined ? {} : { supportLayout: parseSupportLayout(r.supportLayout) }),
    ...(r.fieldProfile === undefined ? {} : { fieldProfile: parseFieldProfile(r.fieldProfile) }),
    ...(r.roadEng === undefined ? {} : { roadEng: parseRoadEngDLineRecord(r.roadEng) }),
    ...(r.roadEngSystemId === undefined
      ? {}
      : { roadEngSystemId: text(r.roadEngSystemId, 'RoadEng logging system', 50) }),
  }
  resolvedCableLine(result)
  return result
}
export function parseProject(raw: unknown): RoadProject {
  if (typeof raw === 'string') {
    if (raw.length > 120_000_000) throw Error('The project file exceeds 120 MB.')
    try {
      raw = JSON.parse(raw)
    } catch {
      throw Error('The project file is not valid JSON.')
    }
  }
  const r = object(raw, 'Project')
  if (r.schema !== 'pgmaps-road-project-v1') throw Error('Use a pgmaps-road-project-v1 project file.')
  const scenario = r.scenario === undefined ? undefined : object(r.scenario, 'Scenario evidence')
  const rateEvidence = parseRateEvidence(r.rateEvidence)
  const costLocation = parseProjectCostLocation(r.costLocation)
  const costSchedule = parseCostSchedule(r.costSchedule)
  const rateBuildUps = parseRateBuildUps(r.rateBuildUps)
  const costScenarios = parseCostScenarios(r.costScenarios)
  const alignments = list(r.alignments, 'Alignments', MAX_ALIGNMENTS, 1).map(parseAlignment)
  unique(alignments, 'Alignments')
  if (alignments.reduce((sum, a) => sum + a.points.length, 0) > MAX_POINTS)
    throw Error('A project supports at most 2,000 horizontal control points.')
  const activeAlignmentId = id(r.activeAlignmentId, 'Active alignment')
  if (!alignments.some((a) => a.id === activeAlignmentId)) throw Error('The active alignment is missing.')
  if (r.workspaceMode !== undefined && r.workspaceMode !== 'design' && r.workspaceMode !== 'access-investigation')
    throw Error('Workspace mode must be design or access-investigation.')
  const investigation = r.investigation === undefined ? undefined : object(r.investigation, 'Access investigation')
  const investigationMetadata = investigation
    ? {
        openingId: text(investigation.openingId, 'Investigation opening ID', 30),
        draftAlignmentId: id(investigation.draftAlignmentId, 'Investigation draft'),
      }
    : undefined
  if (investigationMetadata && !/^\d+$/.test(investigationMetadata.openingId))
    throw Error('Investigation opening ID must contain digits only.')
  if (investigationMetadata && !alignments.some((alignment) => alignment.id === investigationMetadata.draftAlignmentId))
    throw Error('The investigation design placeholder is missing.')
  if (r.workspaceMode === 'access-investigation' && !investigationMetadata)
    throw Error('An access investigation needs its opening ID and internal draft reference.')
  if (
    r.workspaceMode === 'access-investigation' &&
    (alignments.length !== 1 || activeAlignmentId !== investigationMetadata?.draftAlignmentId)
  )
    throw Error('Start design before adding road alignments to an access investigation.')
  const designPlaceholderId =
    r.designPlaceholderId === undefined ? undefined : id(r.designPlaceholderId, 'Design placeholder')
  if (designPlaceholderId !== undefined) {
    if (r.workspaceMode !== 'design') throw Error('Only a started design keeps a hidden design placeholder.')
    if (alignments.length !== 1 || alignments[0].id !== designPlaceholderId)
      throw Error('A hidden design placeholder is the only road until the first road is added.')
  }
  const context = list(r.context, 'Context features', 500).map(parseContext)
  validateContextBudget(context)
  const reference = r.reference === undefined ? undefined : parseReferenceFeatures(r.reference)
  const cutblockBuffers =
    r.cutblockBuffers === undefined
      ? []
      : keepCutblockBuffers(
          list(r.cutblockBuffers, 'Cutblock buffers', 500).map((entry) => {
            const setting = object(entry, 'Cutblock buffer')
            const layer = text(setting.layer, 'Cutblock layer', 200)
            if (setting.source !== undefined && setting.metres !== undefined)
              throw Error('Choose an imported buffer or a buffer distance.')
            const color = setting.color === undefined ? undefined : text(setting.color, 'Cutblock buffer colour', 7)
            if (color && !/^#[0-9a-f]{6}$/i.test(color)) throw Error('Cutblock buffer colour must use #RRGGBB.')
            const pattern = CUTBLOCK_BUFFER_PATTERNS.find((pattern) => pattern === setting.pattern)
            if (setting.pattern !== undefined && !pattern) throw Error('Unknown cutblock buffer pattern.')
            const style = { ...(color ? { color } : {}), ...(pattern ? { pattern } : {}) }
            return setting.source === undefined
              ? {
                  layer,
                  ...style,
                  metres: number(setting.metres, 'Cutblock buffer distance', 1, MAX_CUTBLOCK_BUFFER_M),
                }
              : { layer, ...style, source: text(setting.source, 'Buffer layer', 200) }
          }),
          context,
          reference ?? [],
        )
  if (new Set(cutblockBuffers.map(({ layer }) => layer)).size !== cutblockBuffers.length)
    throw Error('A cutblock layer can have one buffer.')
  const referenceStyles =
    r.referenceStyles === undefined ? [] : keepReferenceStyles(parseReferenceStyles(r.referenceStyles), reference ?? [])
  const streamObservations =
    r.streamObservations === undefined
      ? undefined
      : list(r.streamObservations, 'Stream survey points', 500).map((value) => {
          const item = object(value, 'Stream survey point')
          return {
            id: id(item.id, 'Stream site ID'),
            coordinate: coordinate(item.coordinate, 'Stream site location'),
            date: text(item.date, 'Survey date', 32),
            channelWidthM: number(item.channelWidthM, 'Survey channel width', 0.001, 100000),
          }
        })
  if (streamObservations) unique(streamObservations, 'Stream survey points')
  const cables = list(r.cables, 'D-lines', 100).map(parseCable)
  unique(cables, 'D-lines')
  const profiles =
    r.profiles === undefined
      ? undefined
      : list(r.profiles, 'Terrain profiles', 20).map((rawProfile) => {
          const p = object(rawProfile, 'Terrain profile')
          const points = list(p.points, 'Terrain profile points', MAX_POINTS, 2).map((point) =>
            coordinate(point, 'Terrain profile point'),
          )
          let length = 0
          for (let i = 1; i < points.length; i++) {
            const segment = distance(points[i - 1], points[i])
            if (segment < 0.001) throw Error('A terrain profile cannot contain consecutive duplicate points.')
            length += segment
          }
          if (length > 100000) throw Error('Split terrain profiles longer than 100 km.')
          return { id: id(p.id, 'Terrain profile ID'), name: text(p.name, 'Terrain profile name'), points }
        })
  if (profiles) {
    unique(profiles, 'Terrain profiles')
    if (profiles.reduce((count, p) => count + p.points.length, 0) > MAX_POINTS)
      throw Error('Terrain profiles support at most 2,000 vertices per project.')
  }
  const project: RoadProject = {
    schema: 'pgmaps-road-project-v1',
    name: text(r.name, 'Project name'),
    ...(r.workspaceMode === undefined ? {} : { workspaceMode: r.workspaceMode }),
    ...(investigationMetadata ? { investigation: investigationMetadata } : {}),
    ...(designPlaceholderId ? { designPlaceholderId } : {}),
    ...(r.harvestHistoryYear === undefined
      ? {}
      : { harvestHistoryYear: parseHarvestHistoryYear(r.harvestHistoryYear) }),
    ...(r.accessHistory === undefined ? {} : { accessHistory: parseAccessHistoryState(r.accessHistory, context) }),
    ...(scenario
      ? {
          scenario: {
            id: text(scenario.id, 'Scenario ID', 100),
            contextWarnings: list(scenario.contextWarnings, 'Scenario context warnings', 10).map((warning) =>
              text(warning, 'Scenario context warning', 2000),
            ),
            terrainCoveragePercent: number(scenario.terrainCoveragePercent, 'Scenario terrain coverage', 0, 100),
          },
        }
      : {}),
    activeAlignmentId,
    alignments,
    terrain: parseTerrain(r.terrain),
    ...(r.ground === undefined ? {} : { ground: parseGroundChoice(r.ground) }),
    settings: parseSettings(r.settings),
    ...(rateEvidence === undefined ? {} : { rateEvidence }),
    ...(costLocation === undefined ? {} : { costLocation }),
    ...(costSchedule === undefined ? {} : { costSchedule }),
    ...(rateBuildUps === undefined ? {} : { rateBuildUps }),
    ...(costScenarios === undefined ? {} : { costScenarios }),
    ...(r.sharedCrossingCosts === undefined
      ? {}
      : { sharedCrossingCosts: parseCrossingCostItems(r.sharedCrossingCosts) }),
    ...(r.routeSearch !== undefined ? { routeSearch: parseRouteSearchOptions(r.routeSearch) } : {}),
    ...(r.transportPlan === undefined ? {} : { transportPlan: parseTransportPlan(r.transportPlan) }),
    ...(r.haulDestination === undefined ? {} : { haulDestination: parseHaulSettings(r.haulDestination) }),
    ...(r.networkPlanning === undefined ? {} : { networkPlanning: parseNetworkPlanning(r.networkPlanning) }),
    ...(r.harvestPlanning === undefined ? {} : { harvestPlanning: parseHarvestPlanning(r.harvestPlanning) }),
    ...(r.totalCostPlanning !== undefined ? { totalCostPlanning: parseTotalCostPlanning(r.totalCostPlanning) } : {}),
    ...(r.standards === undefined ? {} : { standards: parseDesignStandards(r.standards) }),
    ...(r.issue === undefined ? {} : { issue: parseProjectIssue(r.issue) }),
    ...(r.vehicleLibrary === undefined ? {} : { vehicleLibrary: parseVehicleLibrary(r.vehicleLibrary) }),
    ...(r.reportSettings === undefined ? {} : { reportSettings: parseRoadReportSettings(r.reportSettings) }),
    ...(() => {
      if (r.planDisplay === undefined) return {}
      const planDisplay = parsePlanDisplay(
        r.planDisplay,
        alignments.map((a) => a.id),
      )
      return planDisplayIsEmpty(planDisplay) ? {} : { planDisplay }
    })(),
    ...(r.drainage === undefined ? {} : { drainage: parseDrainageProjectState(r.drainage) }),
    ...(r.groundDrainage === undefined ? {} : { groundDrainage: parseGroundDrainage(r.groundDrainage) }),
    ...(r.surveyBooks === undefined ? {} : { surveyBooks: parseSurveyBooks(r.surveyBooks) }),
    ...(r.fieldReview === undefined ? {} : { fieldReview: parseFieldReview(r.fieldReview) }),
    ...(r.notes === undefined ? {} : { notes: parseMapNotes(r.notes) }),
    ...(reference === undefined ? {} : { reference }),
    ...(cutblockBuffers.length ? { cutblockBuffers } : {}),
    ...(referenceStyles.length ? { referenceStyles } : {}),
    ...(r.provincialStreamData === undefined
      ? {}
      : { provincialStreamData: parseProvincialStreamData(r.provincialStreamData) }),
    context,
    ...(streamObservations ? { streamObservations } : {}),
    cables,
    ...(r.riggingSets === undefined ? {} : { riggingSets: parseRiggingSets(r.riggingSets) }),
    ...(profiles ? { profiles } : {}),
  }
  const migrated = legacyAccessInvestigation(project)
  return migrated ? { ...project, workspaceMode: 'access-investigation', investigation: migrated } : project
}
export function serializeProject(project: RoadProject): string {
  return JSON.stringify(parseProject(project), null, project.terrain.raster ? 0 : 2) + '\n'
}

/** A portable PGMaps library contains definitions only, never road geometry. */
export function serializeRoadLibrary(alignment: Alignment): string {
  const design = alignment.engineering ?? createEngineeringDesign()
  const validated = parseEngineering(design, parseTemplate)
  return (
    JSON.stringify(
      { schema: 'pgmaps-road-library-v1', templates: validated.templates, materials: validated.materials },
      null,
      2,
    ) + '\n'
  )
}
export function importRoadLibrary(
  alignment: Alignment,
  raw: unknown,
  mode: 'merge' | 'replace',
  options: { retainedMaterialIds?: readonly string[] } = {},
): Alignment {
  if (!['merge', 'replace'].includes(mode)) throw Error('Choose merge or replace library import.')
  if (typeof raw === 'string') {
    if (raw.length > 2000000) throw Error('Template libraries must be at most 2 MB.')
    try {
      raw = JSON.parse(raw)
    } catch {
      throw Error('The template library is not valid JSON.')
    }
  }
  const r = object(raw, 'Road library')
  if (r.schema !== 'pgmaps-road-library-v1') throw Error('Use a pgmaps-road-library-v1 JSON library.')
  // A library must be self-contained: a missing material must not accidentally bind to a
  // same-named material in the receiving road. parseEngineering validates library references.
  const imported = parseEngineering(
    { ...createEngineeringDesign(), templates: r.templates, materials: r.materials },
    parseTemplate,
  )
  const saved = snapshotActiveVerticalAlternative(alignment)
  const existing = saved.engineering ?? createEngineeringDesign()
  type Design = typeof existing
  const references = (template: RoadTemplate, label: string) =>
    [...(template.components ?? []), ...(template.layers ?? [])]
      .filter((component) => component.materialId !== undefined)
      .map((component) => ({ id: component.materialId!, label: `${label} ${component.name}` }))
  const definitions = (material: Design['materials'][number]) =>
    JSON.stringify([
      material.id,
      material.name,
      material.color,
      material.cutRate,
      material.reusableFraction,
      material.compactionFactor,
      material.purpose ?? 'earthwork',
      material.cutSlope ?? null,
      material.fillSlope ?? null,
      material.quality ?? null,
      // Rock values join the definition only when set, so libraries written before them still match.
      ...(material.rock ? [true] : []),
      ...(material.shallowCutRate !== undefined ? [`shallow:${material.shallowCutRate}`] : []),
      ...(material.overbreakRate !== undefined ? [`overbreak:${material.overbreakRate}`] : []),
      ...(material.fillRate !== undefined ? [`embankment:${material.fillRate}`] : []),
    ])
  if (mode === 'replace') {
    // Only template assignment/horizon ranges are explicitly cleared by this import mode.
    // Other work is retained, so refusing an incompatible definition replacement is essential.
    const retained = [
      ...references(saved.template, 'Current road section'),
      ...[...new Set(options.retainedMaterialIds ?? [])]
        .filter((id) => existing.materials.some((material) => material.id === id))
        .map((id) => ({ id, label: 'Reviewed project source quote' })),
      ...(existing.sitePreparation ?? []).flatMap((row) => [
        { id: row.materialId, label: `Site preparation ${row.id}` },
        ...(row.removeToMaterialId ? [{ id: row.removeToMaterialId, label: `Site preparation ${row.id}` }] : []),
      ]),
      ...(existing.fillRequirements ?? [])
        .filter((row) => row.materialId !== undefined)
        .map((row) => ({ id: row.materialId!, label: `Fill requirement ${row.id}` })),
      ...existing.sites
        .filter((row) => row.materialId !== undefined)
        .map((row) => ({ id: row.materialId!, label: `Haul site ${row.name}` })),
      ...(existing.haul.sidecastRanges ?? []).flatMap((row) =>
        (row.materialIds ?? []).map((id) => ({ id, label: `Sidecast ${row.id}` })),
      ),
    ]
    for (const reference of retained) {
      const before = existing.materials.find((material) => material.id === reference.id)
      const after = imported.materials.find((material) => material.id === reference.id)
      if (!before || !after || definitions(before) !== definitions(after))
        throw Error(
          `${reference.label} still uses material ${reference.id}. Merge the library, or explicitly reassign/remove this reference before replacing definitions. No project inputs were changed.`,
        )
    }
    const baseDemandIds = new Set([
      'subgrade',
      'surfacing',
      ...(saved.template.components ?? []).map((row) => row.id),
      ...(saved.template.layers ?? []).map((row) => row.id),
    ])
    for (const requirement of existing.fillRequirements ?? [])
      if (!baseDemandIds.has(requirement.layer))
        throw Error(
          `Fill requirement ${requirement.id} targets named-template layer ${requirement.layer}. Replacement clears template assignments; merge the library or explicitly reassign/remove this requirement first. No project inputs were changed.`,
        )
    const engineering = parseEngineering(
      { ...existing, templates: imported.templates, materials: imported.materials, assignments: [], strata: [] },
      parseTemplate,
    )
    return snapshotActiveVerticalAlternative({ ...saved, engineering })
  }
  const ids = new Set([...existing.templates, ...existing.materials].map((entry) => entry.id))
  let nextId = 1
  const uniqueId = (original: string) => {
    let value = original
    while (ids.has(value)) value = `library-${nextId++}`
    ids.add(value)
    return value
  }
  // Build maps before copying templates: references belong to the imported material namespace,
  // even when its IDs collide with an existing definition or a generated template ID.
  const templateIds = new Map(imported.templates.map((entry) => [entry.id, uniqueId(entry.id)]))
  const materialIds = new Map(imported.materials.map((entry) => [entry.id, uniqueId(entry.id)]))
  const remapTemplate = (template: RoadTemplate): RoadTemplate => ({
    ...template,
    ...(template.components
      ? {
          components: template.components.map((component) => ({
            ...component,
            ...(component.materialId ? { materialId: materialIds.get(component.materialId)! } : {}),
          })),
        }
      : {}),
    ...(template.layers
      ? {
          layers: template.layers.map((layer) => ({
            ...layer,
            ...(layer.materialId ? { materialId: materialIds.get(layer.materialId)! } : {}),
          })),
        }
      : {}),
  })
  const engineering = parseEngineering(
    {
      ...existing,
      templates: [
        ...existing.templates,
        ...imported.templates.map((entry) => ({
          ...entry,
          id: templateIds.get(entry.id)!,
          template: remapTemplate(entry.template),
        })),
      ],
      materials: [
        ...existing.materials,
        ...imported.materials.map((entry) => ({ ...entry, id: materialIds.get(entry.id)! })),
      ],
    },
    parseTemplate,
  )
  return snapshotActiveVerticalAlternative({ ...saved, engineering })
}

function features(
  raw: unknown,
): Array<{ id?: unknown; geometry: Record<string, unknown>; properties: Record<string, unknown> }> {
  if (typeof raw === 'string') {
    if (raw.length > 20_000_000) throw Error('Crop GeoJSON imports to at most 20 MB.')
    try {
      raw = JSON.parse(raw)
    } catch {
      throw Error('The GeoJSON is not valid JSON.')
    }
  }
  const root = object(raw, 'GeoJSON')
  if (root.crs !== undefined) {
    const crs = object(root.crs, 'GeoJSON CRS'),
      properties = object(crs.properties, 'CRS properties')
    if (
      crs.type !== 'name' ||
      typeof properties.name !== 'string' ||
      !['urn:ogc:def:crs:OGC:1.3:CRS84', 'urn:ogc:def:crs:EPSG::4326', 'EPSG:4326'].includes(properties.name)
    )
      throw Error('Reproject GeoJSON to WGS84 longitude/latitude (EPSG:4326) first.')
  }
  const values = root.type === 'FeatureCollection' ? list(root.features, 'GeoJSON features', 500, 1) : [root]
  return values.map((rawFeature) => {
    const f = object(rawFeature, 'GeoJSON feature')
    if (f.crs !== undefined && f !== root)
      throw Error('Per-feature CRS declarations are not supported. Reproject all features to WGS84.')
    if (f.type === 'Feature')
      return {
        id: f.id,
        geometry: (() => {
          const geometry = object(f.geometry, 'GeoJSON geometry')
          if (geometry.crs !== undefined)
            throw Error('Geometry-level CRS declarations are not supported. Reproject all features to WGS84.')
          return geometry
        })(),
        properties: f.properties == null ? {} : object(f.properties, 'Feature properties'),
      }
    return { geometry: f, properties: {} }
  })
}
export function importAlignmentGeoJson(raw: unknown): Alignment[] {
  const result: Alignment[] = []
  const nonRoadKinds = new Set([
    'stream',
    'avoid',
    'existing-road',
    'harvest',
    'crossing-review',
    'geometric-dline',
    'terrain-profile',
    'culvert',
    'borrow-site',
    'waste-site',
  ])
  for (const feature of features(raw)) {
    const g = feature.geometry
    // Project exports include context, terrain transects, D-lines and review points.
    // Only their explicitly identified road alignments should become editable roads.
    if (feature.properties.kind != null && typeof feature.properties.kind !== 'string')
      throw Error('GeoJSON feature kind must be a string.')
    if (typeof feature.properties.kind === 'string' && nonRoadKinds.has(feature.properties.kind)) continue
    const parts =
      g.type === 'LineString'
        ? [g.coordinates]
        : g.type === 'MultiLineString'
          ? list(g.coordinates, 'Line parts', MAX_ALIGNMENTS, 1)
          : null
    if (!parts) continue
    for (const [partIndex, part] of parts.entries()) {
      const key = `import-${result.length + 1}`,
        coords = list(part, 'Alignment coordinates', MAX_POINTS, 2).map((p) => coordinate(p, 'Alignment vertex')),
        baseName =
          typeof feature.properties.name === 'string'
            ? feature.properties.name
            : `Imported alignment ${result.length + 1}`
      result.push(
        parseAlignment({
          id: key,
          name: parts.length > 1 ? `${baseName} (part ${partIndex + 1})` : baseName,
          color: '#d97706',
          points: coords.map((p, i) => ({ id: `${key}-p${i}`, coordinate: p, radiusM: 0 })),
          vertical: [],
          template: { ...DEFAULT_TEMPLATE },
          overrides: [],
        }),
      )
    }
  }
  if (!result.length)
    throw Error(
      'No road alignments found. Import LineString or MultiLineString features; context and terrain transects are skipped.',
    )
  if (result.length > MAX_ALIGNMENTS || result.reduce((n, a) => n + a.points.length, 0) > MAX_POINTS)
    throw Error('Import at most 20 alignments and 2,000 vertices at a time. Split larger networks first.')
  return result
}
export function importContextGeoJson(raw: unknown): ContextFeature[] {
  const result: ContextFeature[] = []
  for (const f of features(raw)) {
    const g = f.geometry,
      isLine = g.type === 'LineString' || g.type === 'MultiLineString'
    const parts =
      g.type === 'MultiLineString' || g.type === 'MultiPolygon'
        ? list(g.coordinates, 'Geometry parts', 500, 1)
        : [g.coordinates]
    if (typeof g.type !== 'string' || !['LineString', 'MultiLineString', 'Polygon', 'MultiPolygon'].includes(g.type))
      throw Error('Context imports require line or polygon geometry.')
    for (const [partIndex, part] of parts.entries())
      result.push(
        parseContext({
          id:
            f.properties.kind === 'harvest' && typeof f.id === 'string'
              ? `${f.id}${parts.length > 1 ? `-part-${partIndex + 1}` : ''}`
              : `context-${result.length + 1}`,
          name:
            typeof f.properties.name === 'string'
              ? f.properties.name
              : `Imported ${isLine ? 'stream' : 'review area'} ${result.length + 1}`,
          kind: f.properties.kind ?? (isLine ? 'stream' : 'avoid'),
          roadEvidence: f.properties.roadEvidence,
          harvestEvidence: f.properties.harvestEvidence,
          attributes: f.properties.sourceAttributes,
          pdfSource: f.properties.pdfSource,
          routeCostPerM: f.properties.routeCostPerM,
          constraint: f.properties.constraint,
          riparianPolicy: f.properties.riparianPolicy,
          crossingCost: f.properties.crossingCost,
          streamReach:
            isLine && (f.properties.kind ?? 'stream') === 'stream'
              ? readStreamReach(f.properties.streamReach ?? f.properties)
              : undefined,
          reachHydrology: readReachHydrology(f.properties.reachHydrology ?? f.properties),
          crossingGroup: f.properties.crossingGroup,
          streamSource: f.properties.streamSource,
          // An explicit riparian class or the Sarita stream class. Never infer one from a generic class.
          streamAssessment:
            f.properties.streamAssessment ??
            (typeof f.properties.riparianClass === 'string'
              ? { importedClass: f.properties.riparianClass }
              : typeof f.properties.Stream_Cla === 'string'
                ? { importedClass: f.properties.Stream_Cla }
                : undefined),
          referenceVerticalDatum: f.properties.referenceVerticalDatum,
          geometry: { type: isLine ? 'LineString' : 'Polygon', coordinates: part },
        }),
      )
  }
  if (result.length > 500) throw Error('Import at most 500 context features.')
  validateContextBudget(result)
  return result
}

/**
 * The project as GeoJSON. `drainageCurrent` says which roads' stored drainage check still matches
 * the road: only those list their modelled crossings in the register points.
 */
export function projectGeoJson(
  project: RoadProject,
  analyses: Map<string, RoadAnalysis>,
  options: { drainageCurrent?: (alignmentId: string) => boolean } = {},
): GeoJSON.FeatureCollection {
  refuseInvalidResults('GeoJSON', ...project.alignments.map((alignment) => analyses.get(alignment.id)))
  const output: GeoJSON.Feature[] = []
  for (const a of project.alignments) {
    const analysis = analyses.get(a.id)
    const savedCost = fullCostExportEvidence(a, project)
    if (analysis && !analysis.stations.length)
      throw Error(
        `No calculated geometry is available for ${a.name}. Resolve its model errors before exporting results.`,
      )
    output.push({
      type: 'Feature',
      id: a.id,
      properties: {
        kind: 'alignment',
        name: a.name,
        alignment_id: a.id,
        schema: project.schema,
        terrain: project.terrain.name,
        terrain_resolution_m: project.terrain.resolutionM,
        vertical_reference: project.terrain.verticalReference,
        terrain_sha256: project.terrain.sha256 ?? null,
        length_m: analysis?.length ?? null,
        coverage_percent: analysis?.coveragePercent ?? null,
        cut_m3: analysis?.cutVolumeM3 ?? null,
        fill_m3: analysis?.fillVolumeM3 ?? null,
        status:
          analysis && hasCompleteCoverage(analysis) && analysis.engineering?.complete !== false
            ? 'preliminary-complete'
            : 'partial-or-not-calculated',
        horizontal_controls: a.points,
        vertical_controls: a.vertical,
        template: a.template,
        widening: a.overrides,
        engineering: a.engineering ?? null,
        ...(analysis?.streamScreen ? { watershed_screen: { ...analysis.streamScreen, preliminary: true } } : {}),
        covered_construction_estimate_cad: analysis?.estimatedCost ?? null,
        ...(savedCost
          ? {
              complete_access_cost_cad: savedCost.totalCost,
              complete_access_cost_as_of: savedCost.asOf,
              complete_access_cost_status: savedCost.inputStatus,
              complete_access_cost: savedCost,
            }
          : {}),
      },
      geometry: {
        type: 'LineString',
        coordinates:
          analysis && analysis.centerline.length >= 2 ? analysis.centerline : a.points.map((p) => p.coordinate),
      },
    })
    // Stream crossings carry the crossing register's row (`designerCrossings.ts`), which the block
    // planner reads; modelled-only rows are points of their own at their station on the road.
    const register = analysis
      ? buildCrossingRegister({
          alignment: a,
          analysis,
          context: project.context,
          drainage: {
            record: project.drainage?.records.find((record) => record.alignmentId === a.id),
            stale: !options.drainageCurrent?.(a.id),
          },
        })
      : undefined
    const registerRows = register && analysis ? registerExportCrossings(a, analysis, register, project.context) : []
    for (const crossing of analysis?.crossings ?? []) {
      const row = registerRows.find((r) => r.id === `mapped:${crossing.id}`)
      output.push({
        type: 'Feature',
        id: `${a.id}-${crossing.id}`,
        geometry: { type: 'Point', coordinates: crossing.coordinate },
        properties: {
          kind: 'crossing-review',
          alignment_id: a.id,
          name: crossing.name,
          context_kind: crossing.kind,
          chainage_m: crossing.chainage,
          note: 'Geometric intersection only; structure type and capacity are not designed.',
          ...(row ? designerCrossingProperties(row) : {}),
        },
      })
    }
    for (const row of registerRows.filter((r) => r.source === 'modelled'))
      output.push({
        type: 'Feature',
        id: `${a.id}-${row.id}`,
        geometry: { type: 'Point', coordinates: row.point },
        properties: {
          kind: 'crossing-review',
          name: row.stream,
          context_kind: 'modelled-flow',
          note: 'A flow line the drainage check modelled over the terrain; no mapped stream within the match distance.',
          ...designerCrossingProperties(row),
        },
      })
    for (const c of analysis?.engineering?.culverts ?? [])
      output.push({
        type: 'Feature',
        id: `${a.id}-${c.id}`,
        geometry: { type: 'LineString', coordinates: [c.start, c.end] },
        properties: {
          kind: 'culvert',
          alignment_id: a.id,
          name: c.name,
          chainage_m: c.chainage,
          grade_percent: c.gradePercent,
          cover_m: c.coverM,
          required_length_m: c.requiredLengthM,
          installed_cost_cad: c.installedCost,
          complete: c.complete,
          warnings: c.warnings,
          vertical_reference: project.terrain.verticalReference,
        },
      })
    for (const site of a.engineering?.sites ?? []) {
      if (site.chainage > (analysis?.length ?? 0)) continue
      output.push({
        type: 'Feature',
        id: `${a.id}-${site.id}`,
        geometry: { type: 'Point', coordinates: positionAt(a, site.chainage).coordinate },
        properties: {
          kind: `${site.kind}-site`,
          alignment_id: a.id,
          name: site.name,
          chainage_m: site.chainage,
          access_distance_m: site.accessDistanceM,
          capacity_m3: site.capacityM3,
          enabled: site.enabled !== false,
          source_notes: site.sourceNotes ?? '',
          volume_basis: site.kind === 'borrow' ? 'compacted' : 'bank',
          note: 'Road access station; the off-road pit footprint has not been surveyed.',
        },
      })
    }
  }
  for (const { coordinate, ...site } of project.streamObservations ?? [])
    output.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: coordinate },
      properties: { ...site, kind: 'stream-survey' },
    })
  for (const f of project.context)
    output.push({
      type: 'Feature',
      id: f.id,
      properties: {
        kind: f.kind,
        name: f.name,
        ...(f.roadEvidence ? { roadEvidence: f.roadEvidence } : {}),
        ...(f.harvestEvidence ? { harvestEvidence: f.harvestEvidence } : {}),
        ...(f.attributes ? { sourceAttributes: f.attributes } : {}),
        ...(f.pdfSource ? { pdfSource: f.pdfSource } : {}),
        ...(f.routeCostPerM !== undefined ? { routeCostPerM: f.routeCostPerM } : {}),
        ...(f.constraint !== undefined ? { constraint: f.constraint } : {}),
        ...(f.riparianPolicy !== undefined ? { riparianPolicy: f.riparianPolicy } : {}),
        ...(f.crossingCost !== undefined ? { crossingCost: f.crossingCost } : {}),
        ...(f.streamReach !== undefined ? { streamReach: f.streamReach } : {}),
        ...(f.reachHydrology !== undefined ? { reachHydrology: f.reachHydrology } : {}),
        ...(f.crossingGroup !== undefined ? { crossingGroup: f.crossingGroup } : {}),
        ...(f.streamAssessment !== undefined ? { streamAssessment: f.streamAssessment } : {}),
        ...(f.streamSource !== undefined ? { streamSource: f.streamSource } : {}),
        ...(f.referenceVerticalDatum !== undefined ? { referenceVerticalDatum: f.referenceVerticalDatum } : {}),
      },
      geometry: f.geometry,
    })
  // Reference features carry `kind: 'reference'`, so the export imports back as what it was.
  output.push(...referenceGeoJson(project.reference ?? []).features)
  for (const c of project.cables) {
    const physical = resolvedCableLine(c)
    output.push({
      type: 'Feature',
      id: c.id,
      geometry: { type: 'LineString', coordinates: [physical.start, physical.end] },
      properties: {
        kind: 'geometric-dline',
        name: c.name,
        yarder_height_m: c.startHeight,
        tailhold_height_m: c.endHeight,
        assumed_deflection_percent: c.deflectionPercent,
        start_offset_m: c.startOffsetM ?? 0,
        end_offset_m: c.endOffsetM ?? 0,
        yarder_at: c.yarderAt ?? 'start',
        original_start: c.start,
        original_end: c.end,
        note: 'Geometric clearance screen; no tension, load or anchor-capacity solution.',
      },
    })
  }
  for (const profile of project.profiles ?? [])
    output.push({
      type: 'Feature',
      id: profile.id,
      geometry: { type: 'LineString', coordinates: profile.points },
      properties: {
        kind: 'terrain-profile',
        name: profile.name,
        terrain: project.terrain.name,
        terrain_resolution_m: project.terrain.resolutionM,
        vertical_reference: project.terrain.verticalReference,
        note: 'Ground transect only; not a road alignment or a designed grade.',
      },
    })
  return { type: 'FeatureCollection', features: output }
}
function csvValue(value: string | number | null | undefined): string {
  if (value === null || value === undefined || (typeof value === 'number' && !Number.isFinite(value))) return ''
  if (typeof value === 'number') return String(value)
  const guarded = /^[\s]*[=+\-@\t\r]/.test(value) ? `'${value}` : value
  return `"${guarded.replace(/"/g, '""')}"`
}
export function stationsCsv(analysis: RoadAnalysis, metadata: TerrainMetadata): string {
  if (!analysis.stations.length)
    throw Error('The road analysis is unavailable. Resolve the model errors before exporting results.')
  refuseInvalidResults('Station CSV', analysis)
  // A road with a start station or equations also names each station (`roadStationing.ts`).
  const named = hasStationing(analysis.stationing)
  const header = [
    'station_m',
    ...(named ? ['station'] : []),
    'longitude',
    'latitude',
    'ground_elevation_m',
    'design_elevation_m',
    'design_grade_pct',
    'ground_grade_pct',
    'horizontal_radius_m',
    'left_width_m',
    'right_width_m',
    'cut_area_m2',
    'fill_area_m2',
    // The column names say when the volumes are corrected for plan curvature.
    analysis.curvatureCorrection?.applied ? 'interval_cut_volume_curvature_corrected_m3' : 'interval_cut_volume_m3',
    analysis.curvatureCorrection?.applied ? 'interval_fill_volume_curvature_corrected_m3' : 'interval_fill_volume_m3',
    'mass_balance_m3',
    'interval_surfacing_volume_m3',
    'interval_stripping_bank_m3',
    'interval_borrow_compacted_m3',
    'interval_waste_bank_m3',
    'complete',
    'flags',
    'terrain',
    'terrain_resolution_m',
    'vertical_reference',
    'terrain_sha256',
  ]
  const rows = analysis.stations.map((s, i) =>
    [
      s.chainage,
      ...(named ? [formatStationLabel(s.chainage, analysis.stationing, 3)] : []),
      ...s.coordinate,
      s.groundElevation,
      s.designElevation,
      s.gradePercent,
      s.groundGradePercent,
      s.curveRadiusM,
      s.leftWidth,
      s.rightWidth,
      s.cutAreaM2,
      s.fillAreaM2,
      s.cutVolumeM3,
      s.fillVolumeM3,
      s.massM3,
      s.surfaceVolumeM3,
      // Blank without ground materials, and borrow and waste blank until haul is allocated.
      analysis.engineering?.stations[i]?.strippingCutVolumeM3,
      analysis.engineering?.stations[i]?.borrowVolumeM3,
      analysis.engineering?.stations[i]?.wasteVolumeM3,
      s.complete ? 'yes' : 'no',
      s.flags.join('; '),
      metadata.name,
      metadata.resolutionM,
      metadata.verticalReference,
      metadata.sha256 ?? '',
    ]
      .map(csvValue)
      .join(','),
  )
  return header.join(',') + '\r\n' + rows.join('\r\n') + '\r\n'
}
export function engineeringCsv(analysis: RoadAnalysis, metadata: TerrainMetadata): string {
  if (!analysis.stations.length)
    throw Error('Engineering quantities are unavailable. Resolve the model errors before exporting results.')
  refuseInvalidResults('Engineering CSV', analysis)
  const header = [
    'record_type',
    'id',
    'name',
    'from_station_m',
    'to_station_m',
    'bank_m3',
    'compacted_m3',
    'haul_distance_m',
    'quantity',
    'unit',
    'cost_cad',
    'status',
    'terrain',
    'terrain_resolution_m',
    'vertical_reference',
    'terrain_sha256',
  ]
  const rows: (string | number | null | undefined)[][] = []
  const engineering = analysis.engineering
  const status =
    hasCompleteCoverage(analysis) && engineering?.complete !== false
      ? 'preliminary-covered'
      : 'partial-covered-subtotal'
  for (const material of engineering?.materials ?? [])
    rows.push([
      'material',
      material.materialId,
      material.name,
      null,
      null,
      material.bankCutM3,
      material.usableCompactedM3,
      null,
      material.unusableBankM3,
      'unusable bank m3',
      material.excavationCost,
      status,
    ])
  for (const culvert of engineering?.culverts ?? [])
    rows.push([
      'culvert',
      culvert.id,
      culvert.name,
      culvert.chainage,
      culvert.chainage,
      null,
      null,
      null,
      culvert.barrelLengthM ?? culvert.profile.at(-1)?.distanceM,
      culvert.barrelLengthM === null ? 'provisional horizontal barrel m' : 'inclined barrel m',
      culvert.installedCost,
      culvert.warnings.join('; ') || (culvert.complete ? 'geometry-covered' : 'incomplete'),
    ])
  for (const movement of engineering?.movements ?? [])
    rows.push([
      'haul',
      movement.id,
      movement.kind,
      movement.fromChainage,
      movement.toChainage,
      movement.bankVolumeM3,
      movement.compactedVolumeM3,
      movement.distanceM,
      movement.transportedVolumeM3,
      `${movement.volumeBasis} m3`,
      movement.haulCost,
      movement.category,
      movement.demandKey,
      movement.demandLayer,
      movement.disposalMethod,
      movement.externalUnresolved ? 'yes' : '',
    ])
  for (const [key, value] of Object.entries(engineering?.costs ?? { total: analysis.estimatedCost }))
    rows.push(['cost', key, key, null, null, null, null, null, null, 'CAD', value, status])
  return (
    [...header, 'demand_key', 'demand_layer', 'disposal_method', 'external_unresolved'].join(',') +
    '\r\n' +
    rows
      .map((row) =>
        [
          ...row.slice(0, 12),
          metadata.name,
          metadata.resolutionM,
          metadata.verticalReference,
          metadata.sha256,
          row[12],
          row[13],
          row[14],
          row[15],
        ]
          .map(csvValue)
          .join(','),
      )
      .join('\r\n') +
    '\r\n'
  )
}
export function terrainProfileCsv(analysis: RoadAnalysis, metadata: TerrainMetadata): string {
  if (!analysis.stations.length)
    throw Error('The terrain profile is unavailable. Resolve the model errors before exporting results.')
  const header = [
    'station_m',
    'longitude',
    'latitude',
    'ground_elevation_m',
    'ground_grade_percent',
    'interval_length_m',
    'terrain',
    'terrain_resolution_m',
    'vertical_reference',
    'terrain_sha256',
  ]
  return (
    header.join(',') +
    '\r\n' +
    analysis.stations
      .map((station, index) =>
        [
          station.chainage,
          ...station.coordinate,
          station.groundElevation,
          station.groundGradePercent,
          index ? station.chainage - analysis.stations[index - 1].chainage : 0,
          metadata.name,
          metadata.resolutionM,
          metadata.verticalReference,
          metadata.sha256,
        ]
          .map(csvValue)
          .join(','),
      )
      .join('\r\n') +
    '\r\n'
  )
}
const html = (value: unknown) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  )
const fmt = (value: number | null | undefined, digits = 1) =>
  value == null || !Number.isFinite(value) ? '—' : value.toLocaleString('en-CA', { maximumFractionDigits: digits })
function reportProfile(analysis: RoadAnalysis) {
  const hasDesign = analysis.stations.some((s) => s.designElevation !== null)
  const elevations = analysis.stations
    .flatMap((s) => [s.groundElevation, s.designElevation])
    .filter((n): n is number => n !== null && Number.isFinite(n))
  if (!elevations.length || !analysis.length) return '<p>No supported profile samples.</p>'
  const low = Math.min(...elevations) - 2,
    high = Math.max(...elevations) + 2,
    height = Math.max(1, high - low)
  const x = (s: number) => 55 + (s / analysis.length) * 875,
    y = (z: number) => 220 - ((z - low) / height) * 180
  const path = (key: 'groundElevation' | 'designElevation') => {
    let pen = false
    return analysis.stations
      .map((s) => {
        const z = s[key]
        if (z === null || !Number.isFinite(z)) {
          pen = false
          return ''
        }
        const command = pen ? 'L' : 'M'
        pen = true
        return `${command}${x(s.chainage).toFixed(2)},${y(z).toFixed(2)}`
      })
      .join(' ')
  }
  return `<svg viewBox="0 0 960 270" role="img" aria-label="${hasDesign ? 'Ground and design' : 'Ground'} longitudinal elevation profile"><rect width="960" height="270" fill="#f8fafc"/><path d="M55 30V220H930" fill="none" stroke="#94a3b8"/><path d="${path('groundElevation')}" fill="none" stroke="#64748b" stroke-width="2"/><path d="${path('designElevation')}" fill="none" stroke="#c2410c" stroke-width="3"/><g font-size="12" fill="#334155"><text x="6" y="45">${fmt(high)} m</text><text x="6" y="218">${fmt(low)} m</text><text x="55" y="242">0 m</text><text x="850" y="242">${fmt(analysis.length)} m</text><text x="60" y="20">Ground (grey)${hasDesign ? ' · design (orange)' : ''} · chainage in horizontal metres</text></g></svg>`
}
/** The cross-section chapter: one small plot per reporting station, two to a row when printed. */
/** Walls, barriers and sub-cuts drawn on a printed section, as the section chart draws them. */
function structureOutlines(station: RoadStation, x: (o: number) => number, y: (z: number) => number): string {
  const colours: Record<string, string> = {
    'cut-wall': '#64748b',
    'fill-wall': '#475569',
    barrier: '#dc2626',
    'sub-cut': '#7c3aed',
    'wall-backfill': '#a16207',
  }
  return (station.structures ?? [])
    .filter((s) => s.outline.every(([o, z]) => Number.isFinite(o) && Number.isFinite(z)))
    .map(
      (s) =>
        `<polygon points="${s.outline.map(([o, z]) => `${x(o).toFixed(1)},${y(z).toFixed(1)}`).join(' ')}" fill="${colours[s.kind]}" fill-opacity="${s.kind === 'sub-cut' ? 0.25 : 0.6}" stroke="${colours[s.kind]}"><title>${html(s.name)}</title></polygon>`,
    )
    .join('')
}
function reportSections(analysis: RoadAnalysis, intervalM = 20, limit = 240): string {
  const stations = sectionStations(analysis, intervalM).slice(0, limit)
  if (!stations.length) return ''
  const plot = (station: RoadStation) => {
    const samples = station.section
    const values = samples
      .flatMap((p) => [p.ground, p.preparedGround, p.design, p.blastLevel])
      .filter((v): v is number => v != null && Number.isFinite(v))
    if (!values.length) return ''
    const low = Math.min(...values) - 1,
      high = Math.max(...values) + 1
    const half = Math.max(...samples.map((p) => Math.abs(p.offset)), 1)
    const x = (o: number) => 30 + ((o + half) / (2 * half)) * 410,
      y = (z: number) => 150 - ((z - low) / Math.max(1, high - low)) * 130
    const line = (key: 'ground' | 'preparedGround' | 'design' | 'rockTop' | 'blastLevel') => {
      let pen = false
      return samples
        .map((p) => {
          const z = p[key]
          // The top of rock can lie far below the road; it is drawn only inside the frame.
          if (z == null || !Number.isFinite(z) || (key === 'rockTop' && (z < low || z > high))) {
            pen = false
            return ''
          }
          const command = pen ? 'L' : 'M'
          pen = true
          return `${command}${x(p.offset).toFixed(1)},${y(z).toFixed(1)}`
        })
        .join(' ')
    }
    return `<figure class="section"><svg viewBox="0 0 450 175" role="img" aria-label="Cross-section at ${fmt(station.chainage)} m, looking up-station"><rect width="450" height="175" fill="#f8fafc"/><path d="M${x(0)} 15V150" stroke="#e11d48" stroke-dasharray="3 3"/><path d="${line('ground')}" fill="none" stroke="#64748b" stroke-width="1.6"/><path d="${line('preparedGround')}" fill="none" stroke="#8b5cf6" stroke-dasharray="4 3" stroke-width="1.6"/><path d="${line('design')}" fill="none" stroke="#c2410c" stroke-width="2.2"/><path d="${line('rockTop')}" fill="none" stroke="#57534e" stroke-dasharray="2 3" stroke-width="1.4"/><path d="${line('blastLevel')}" fill="none" stroke="#be123c" stroke-dasharray="6 2 1 2" stroke-width="1.2"/>${structureOutlines(station, x, y)}<g font-size="11" fill="#334155"><text x="${x(0)}" y="12" text-anchor="middle">${html(stationLabel(station.chainage))}</text><text x="4" y="24">${fmt(high)}</text><text x="4" y="150">${fmt(low)}</text><text x="30" y="168">L −${fmt(half, 0)} m</text><text x="440" y="168" text-anchor="end">R +${fmt(half, 0)} m</text><text x="225" y="168" text-anchor="middle">cut ${fmt(station.cutAreaM2)} m² · fill ${fmt(station.fillAreaM2)} m²</text></g></svg></figure>`
  }
  return `<h2 class="chapter">Cross-sections · every ${fmt(intervalM, 0)} m</h2><p class="muted">Looking up-station: the road's left is on the left at negative offsets. Original ground grey, prepared ground dashed violet where entered, design orange.${stations.length === limit ? ` First ${limit} sections shown.` : ''}</p><div class="sections">${stations.map(plot).join('')}</div>`
}
const stationLabel = (chainage: number) => labelStation(chainage)
/** Rock quantities, once a ground material is marked rock (`rockExcavation.ts`). */
function reportRock(e: NonNullable<RoadAnalysis['engineering']>): string {
  if (!e.rock) return ''
  const r = e.rock
  const rows = e.materials
    .filter((m) => m.rock)
    .map(
      (m) =>
        `<tr><td>${html(m.name)}</td><td>${fmt(m.bankCutM3)}</td><td>${fmt(m.rock!.shallowBankM3)}</td><td>${fmt(m.rock!.overbreakBankM3)}</td><td>${fmt(m.rock!.swellCompactedM3)}</td><td>${fmt(m.excavationCost, 2)}</td></tr>`,
    )
    .join('')
  return `<h2>Rock excavation</h2><p>Rock is the ground horizons whose material is marked rock; their top is the top of rock. Rock cut above the subgrade ${fmt(r.cutM3)} bank m³, of which shallow ${fmt(r.shallowM3)} m³ over ${fmt(r.shallowAreaM2)} m²; overbreak blasted below the subgrade to the blasting level ${fmt(r.deepM3)} m³, refilled in place, leaving a swell of ${fmt(r.swellM3)} compacted m³ in the mass balance. Common excavation ${fmt(r.commonM3)} m³ (earthwork materials that are neither rock nor stripping; unclassified excavation is not counted). Rock depths are entered, not inferred from the terrain, and ground is never extended past its samples.</p><table><thead><tr><th>Rock material</th><th>Rock cut bank m³</th><th>Shallow bank m³</th><th>Overbreak bank m³</th><th>Swell compacted m³</th><th>Excavation CAD</th></tr></thead><tbody>${rows}</tbody></table>`
}
/** The cost breakdown's rows in print order, with the names a reader uses rather than the field keys. */
const COST_ITEMS: readonly (readonly [keyof EngineeringCosts, string])[] = [
  ['cut', 'Excavation'],
  ['stripping', 'Stripping'],
  ['fill', 'Fill placement'],
  ['surfacing', 'Surfacing'],
  ['clearing', 'Clearing'],
  ['sitePreparation', 'Site preparation'],
  ['structures', 'Culverts and structures'],
  ['haul', 'Haul'],
  ['borrow', 'Borrow'],
  ['waste', 'Waste disposal'],
  ['mobilization', 'Mobilization'],
  ['subtotal', 'Subtotal'],
  ['contingency', 'Contingency'],
  ['total', 'Total'],
]
/** Whole dollars: the cost table printed `$183,103.6` beside `$376,755.62`, and cents claim a precision these rates do not have. */
const money = (value: number) => (Number.isFinite(value) ? `$${Math.round(value).toLocaleString('en-CA')}` : '—')
/** Walls, barriers and sub-cuts along the road (`sectionStructures.ts`): length and volume each. */
function reportStructures(analysis: RoadAnalysis): string {
  if (!analysis.structures?.length) return ''
  const kinds: Record<string, string> = {
    'cut-wall': 'Cut wall',
    'fill-wall': 'Fill wall',
    barrier: 'Barrier',
    'sub-cut': 'Sub-cut',
    'wall-backfill': 'Wall backfill',
  }
  const rows = analysis.structures
    .map(
      (q) =>
        `<tr><td>${html(q.name)}</td><td>${html(kinds[q.kind])}</td><td>${q.side}</td><td>${fmt(q.lengthM)}</td><td>${q.kind === 'barrier' ? '—' : fmt(q.volumeM3)}</td></tr>`,
    )
    .join('')
  return `<h2>Walls, barriers and sub-cuts</h2><p>Wall volumes are the wall bodies; sub-cut volumes are the ground dug below the subgrade and refilled, already in the cut and fill. Lengths and volumes are by average end areas over complete sections. No structural or barrier-performance check is made.</p><table><thead><tr><th>Name</th><th>Kind</th><th>Side</th><th>Length m</th><th>Volume m³</th></tr></thead><tbody>${rows}</tbody></table>`
}
function reportEngineering(analysis: RoadAnalysis): string {
  const e = analysis.engineering
  if (!e) return ''
  const lengthKm = (analysis.stations.at(-1)?.chainage ?? 0) / 1000
  const costRows = COST_ITEMS.filter(([key]) => key === 'total' || key === 'subtotal' || e.costs[key] !== 0)
    .map(([key, label]) => {
      const cell = (value: string) =>
        key === 'total' || key === 'subtotal' ? `<th>${value}</th>` : `<td>${value}</td>`
      return `<tr>${cell(label)}${cell(money(e.costs[key]))}</tr>`
    })
    .join('')
  const perKm =
    lengthKm > 0
      ? `<tr><td>Per kilometre (${fmt(lengthKm, 3)} km)</td><td>${money(e.costs.total / lengthKm)}</td></tr>`
      : ''
  const culvertFlags = flagNotes(e.culverts.map((c) => c.warnings))
  const omitted = COST_ITEMS.filter(([key]) => key !== 'total' && key !== 'subtotal' && e.costs[key] === 0).map(
    ([, label]) => label.toLowerCase(),
  )
  return `<h2>Engineering cost breakdown</h2><table><thead><tr><th>Item</th><th>CAD</th></tr></thead><tbody>${costRows}${perKm}</tbody></table>${omitted.length ? `<p>Items at $0 are left out: ${html(omitted.join(', '))}.</p>` : ''}<h2>Material quantities</h2><p>Ground horizons are entered assumptions or measurements. They are not inferred from the terrain model. Excavated stripping horizons classify cut. Explicit site-preparation ranges remove ground before section construction and add replacement fill; preparation quantities are reported separately and are never reusable fill.</p><table><thead><tr><th>Material</th><th>Bank cut m³</th><th>Usable compacted m³</th><th>Unusable bank m³</th><th>Excavation CAD</th></tr></thead><tbody>${e.materials.map((m) => `<tr><td>${html(m.name)}</td><td>${fmt(m.bankCutM3)}</td><td>${fmt(m.usableCompactedM3)}</td><td>${fmt(m.unusableBankM3)}</td><td>${fmt(m.excavationCost, 2)}</td></tr>`).join('')}</tbody></table>${reportRock(e)}<h2>Culvert geometry</h2>${e.culverts.length ? `<table><thead><tr><th>Name</th><th>Station m</th><th>Grade %</th><th>Minimum cover m</th><th>Required horizontal span m</th><th>Inclined barrel m</th><th>Notes</th></tr></thead><tbody>${e.culverts.map((c, i) => `<tr><td>${html(c.name)}</td><td>${fmt(c.chainage)}</td><td>${fmt(c.gradePercent, 2)}</td><td>${fmt(c.coverM, 2)}</td><td>${fmt(c.requiredLengthM)}</td><td>${fmt(c.barrelLengthM)}</td><td>${html(culvertFlags.cells[i])}</td></tr>`).join('')}</tbody></table>${culvertFlags.notes.length ? `<ol>${culvertFlags.notes.map((note) => `<li>${html(note)}</li>`).join('')}</ol>` : ''}` : '<p>No culvert inventory supplied.</p>'}<h2>Haul scenario</h2><p>${!e.haul.enabled ? 'Haul allocation disabled.' : e.haul.optimizationStatus === 'optimal' ? 'Bounded economic material-flow allocation solved to optimality for the entered model.' : e.haul.optimizationStatus === 'infeasible' ? 'Entered material requirements, construction directions or disposal/supply capacities are infeasible.' : e.haul.optimizationStatus === 'unsolved' ? 'The material allocation could not be calculated; no movement, borrow, waste or haul cost is included.' : 'Deterministic chainage-order source allocation along the whole road enabled.'} ${materialPlanMissing(e.haul) ? 'No material plan was adopted, so no borrow, waste or haul quantity is stated; these are not zero.' : `Borrow: ${fmt(e.haul.borrowCompactedM3)} compacted m³; waste: ${fmt(e.haul.wasteBankM3)} bank m³; cut/fill and borrow haul: ${fmt(e.haul.haulM3Km)} compacted m³·km; waste haul: ${fmt(e.haul.wasteHaulM3Km)} bank m³·km. Unallocated borrow: ${fmt(e.haul.unallocatedBorrowM3)} compacted m³; unallocated waste: ${fmt(e.haul.unallocatedWasteM3)} bank m³.`} Haul distances follow road chainage plus site access. Economic optimality applies only to the entered, bounded material-flow model; it does not establish a global road design optimum.</p>${
    e.warnings.length
      ? `<ul>${groupNamedWarnings(e.warnings)
          .map((w) => `<li>${html(w)}</li>`)
          .join('')}</ul>`
      : ''
  }`
}
export function terrainProfileReportHtml(name: string, analysis: RoadAnalysis, metadata: TerrainMetadata): string {
  if (!analysis.stations.length)
    throw Error('The terrain profile is unavailable. Resolve the model errors before exporting results.')
  const known = analysis.stations.filter((s) => s.groundElevation !== null)
  let ascent = 0,
    descent = 0,
    covered = 0
  for (let i = 1; i < analysis.stations.length; i++) {
    const a = analysis.stations[i - 1],
      b = analysis.stations[i]
    if (a.groundElevation === null || b.groundElevation === null) continue
    const delta = b.groundElevation - a.groundElevation
    ascent += Math.max(0, delta)
    descent += Math.max(0, -delta)
    covered += b.chainage - a.chainage
  }
  const rows = analysis.stations
    .map(
      (s, i) =>
        `<tr><td>${fmt(s.chainage)}</td><td>${fmt(s.groundElevation, 2)}</td><td>${fmt(s.groundGradePercent, 2)}</td><td>${fmt(i ? s.chainage - analysis.stations[i - 1].chainage : 0)}</td></tr>`,
    )
    .join('')
  const groundOnly = { ...analysis, stations: analysis.stations.map((s) => ({ ...s, designElevation: null })) }
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>${html(name)} · Terrain profile</title><style>body{font:14px/1.5 Inter,Arial,sans-serif;max-width:1000px;margin:32px auto;padding:0 20px;color:#0b2b4a}table{width:100%;border-collapse:collapse;font-size:11px}th,td{padding:6px;border-bottom:1px solid #ddd;text-align:right}svg{width:100%}h2{font-size:19px}thead{display:table-header-group}tr{break-inside:avoid}@media print{body{margin:0}}</style></head><body><p style="color:#307795">DDC Access · Resource road planning</p><h1>${html(name)}</h1><p>Ground-only stream / slope transect</p><p>Length ${fmt(analysis.length)} m · supported intervals ${fmt(covered)} m (${fmt(analysis.length ? (100 * covered) / analysis.length : 0)}%) · ground range ${known.length ? `${fmt(Math.min(...known.map((s) => s.groundElevation!)))}–${fmt(Math.max(...known.map((s) => s.groundElevation!)))} m` : 'unknown'} · sampled ascent ${fmt(ascent)} m · sampled descent ${fmt(descent)} m</p><p>${html(metadata.name)} · ${html(terrainSpacingText(metadata, ' source spacing'))} · ${html(metadata.verticalReference)} · SHA-256 ${html(metadata.sha256 ?? 'not applicable')}</p>${reportProfile(groundOnly)}<p>No road formation, cut/fill or construction costs are assigned. Missing terrain remains a gap. Ground grades describe sampled intervals; source resolution and sampling determine which terrain features can be resolved.</p><h2>Profile stations</h2><table><thead><tr><th>Station m</th><th>Ground m</th><th>Ground grade %</th><th>Interval m</th></tr></thead><tbody>${rows}</tbody></table></body></html>`
}
/**
 * The readiness review a road's report prints, on the same drainage and vehicle terms. The report
 * package's summary page lists the same rows, so the two never disagree.
 */
export function reportReview(
  project: RoadProject,
  analysis: RoadAnalysis,
  options: { drainageHasLiveRun?: boolean; vehicle?: VehicleFit | null } = {},
) {
  const entered = project.alignments.find((a) => a.id === project.activeAlignmentId),
    active = entered && calculatedAlignment(entered, analysis),
    metadata = project.terrain
  const savedDrainage = project.drainage?.records.find((record) => record.alignmentId === active?.id)
  const drainageFingerprint =
    savedDrainage && active && project.drainage
      ? drainageInputFingerprint({
          alignment: active,
          roadSettings: project.settings,
          terrain: metadata,
          settings: project.drainage.settings,
          pourPoint: project.drainage.pourPoint,
          watershedMinAreaHa: project.drainage.watershedMinAreaHa,
        })
      : ''
  // The same rule the drainage section prints its "out of date" line on.
  const drainageStale =
    !!savedDrainage &&
    (savedDrainage.fingerprint !== drainageFingerprint ||
      savedDrainage.algorithmVersion !== DRAINAGE_ALGORITHM_VERSION ||
      (!savedDrainage.terrain.immutable && !options.drainageHasLiveRun))
  let vehicle = options.vehicle
  if (vehicle === undefined && active?.vehicleCheck)
    try {
      vehicle = vehicleFit(analyzeSweptPath(active, active.vehicleCheck))
    } catch {
      vehicle = null
    }
  const review = active ? projectReadiness(project, active, analysis, { drainageStale, vehicle }) : null
  return { savedDrainage, drainageFingerprint, drainageStale, review }
}
/**
 * The sections this road gives nothing to print, each with the reason the contents list shows on its
 * row. The report reads the same answers (`projectReportHtml`), so the list and the print agree; a
 * section not named here may still come out short, but never because of these conditions. No rendering.
 */
export function reportSectionsUnavailable(project: RoadProject, analysis: RoadAnalysis): ReportSectionsUnavailable {
  const entered = project.alignments.find((a) => a.id === project.activeAlignmentId)
  const active = entered && calculatedAlignment(entered, analysis)
  const out: ReportSectionsUnavailable = {}
  if (!active) {
    const reason = 'No road is calculated'
    for (const id of [
      'review',
      'crossing-register',
      'quantity-schedule',
      'balance-points',
      'end-haul',
      'record-changes',
      'clearing',
      'slope-stakes',
    ] as const)
      out[id] = reason
  }
  if (!active?.fullCostRecord) out['full-cost'] = 'No complete-access comparison is saved for this road'
  if (!project.context.some((f) => f.kind === 'stream' || f.kind === 'avoid'))
    out.constraints = 'No streams or avoid areas are on the map'
  if (!project.drainage?.records.some((record) => record.alignmentId === active?.id))
    out.drainage = 'No drainage review is saved for this road'
  if (!active?.engineering?.surfacingSupply) out.aggregate = 'No aggregate source is entered'
  const baselineId = project.reportSettings?.recordBaselineId
  if (active && !(baselineId && baselineId !== active.id && project.alignments.some((a) => a.id === baselineId)))
    out['record-changes'] = project.alignments.some((a) => a.id !== active.id && a.id !== project.designPlaceholderId)
      ? 'Choose the issued design below'
      : 'Keep the issued design as a copy of the road (Duplicate road) to compare with'
  if (!analysis.warnings.length) out['model-flags'] = 'The model raised no flags'
  return out
}

export function projectReportHtml(...args: Parameters<typeof projectReportHtmlInChainage>): string {
  // Stations are named by the road's own start station and equations (`roadStationing.ts`).
  return withStationing(args[1].stationing, () => projectReportHtmlInChainage(...args))
}

function projectReportHtmlInChainage(
  project: RoadProject,
  analysis: RoadAnalysis,
  options: {
    drainageHasLiveRun?: boolean
    /** The swept-path result on screen. Omitted, the report runs the road's own vehicle check. */
    vehicle?: VehicleFit | null
    /** The day of printing, used when the issue stamp has no date of its own. */
    today?: Date
    /**
     * Printed in place of the left-out sections line when this report is one part of a report
     * package, saying where the other sections are (`packageReportNotice`).
     */
    packageNotice?: string
    /** Every road's calculated results, for the record of changes against the issued design's road. */
    analyses?: ReadonlyMap<string, RoadAnalysis>
  } = {},
): string {
  if (!analysis.stations.length)
    throw Error('The road analysis is unavailable. Resolve the model errors before exporting results.')
  // The report prints the inputs the results were calculated from, and stamps what they leave out.
  const entered = project.alignments.find((a) => a.id === project.activeAlignmentId),
    active = entered && calculatedAlignment(entered, analysis),
    metadata = project.terrain
  const invalid = analysis.invalidInput
  const invalidStamp = invalid
    ? `<p class="invalid" data-invalid-input><strong>${
        invalid.leftOut === 'all'
          ? 'Not current: this report leaves out the latest section and engineering edits'
          : `Not current: this report leaves out ${invalidInputMessages(invalid).length === 1 ? 'an invalid input' : `${invalidInputMessages(invalid).length} invalid inputs`}`
      }</strong><br>${html(invalidInputNotice(invalid))} Every quantity, cost and check below is calculated without ${
        invalid.leftOut === 'all' || invalidInputMessages(invalid).length > 1 ? 'them' : 'it'
      }. Correct the input and print the report again before relying on it.</p>`
    : ''
  const { savedDrainage, drainageFingerprint, drainageStale, review } = reportReview(project, analysis, options)
  const drainageReport = savedDrainage
    ? drainageReportHtml(savedDrainage, drainageFingerprint, { hasLiveRun: options.drainageHasLiveRun })
    : ''
  // One row per culvert: construction cost, appraisal treatment and design checks, kept apart.
  const culvertSchedule = active
    ? culvertScheduleReportHtml(
        buildCulvertSchedule({
          alignment: active,
          analysis,
          place: project.costLocation?.place,
          drainage: { record: savedDrainage, stale: drainageStale },
          channels: culvertChannels({
            culverts: active.engineering?.culverts ?? [],
            crossings: analysis.crossings,
            context: project.context,
          }),
        }),
      )
    : ''
  const stamp = issueStamp(project.issue, options.today)
  // Sections the user left out of this print (Save & export → Report → Contents); the rest always print.
  const show = reportIncludes(project.reportSettings?.omittedSections)
  const omittedNotice =
    options.packageNotice ??
    omittedSectionsNotice(project.reportSettings?.omittedSections, project.reportSettings?.sectionOrder)
  const standardsText = `${gradeRuleText(gradeRule(project.settings, project.standards))} grade; minimum radius ${fmt(project.settings.minRadius)} m${
    project.standards
      ? `${project.standards.designVehicle ? `; design vehicle ${html(vehiclePreset(project.standards.designVehicle)?.label ?? project.standards.designVehicle)}` : ''}${project.standards.designSpeedKmh === null ? '' : `; design speed ${fmt(project.standards.designSpeedKmh, 0)} km/h`}${project.standards.runningSurfaceWidthM === null ? '' : `; running surface ${fmt(project.standards.runningSurfaceWidthM, 2)} m`}${project.standards.maxClearingWidthM === null ? '' : `; clearing limit ${fmt(project.standards.maxClearingWidthM)} m`}${project.standards.maxCrossDrainSpacingM === null ? '' : `; drain spacing ${fmt(project.standards.maxCrossDrainSpacingM, 0)} m`}${project.standards.ditchErosionHazard ? `; ditch soil erosion hazard ${project.standards.ditchErosionHazard}` : ''}. ${project.standards.confirmedOn ? `Confirmed ${html(project.standards.confirmedOn)}` : 'Not confirmed: starting values'}${project.standards.source ? `; source: ${html(project.standards.source)}` : ''}`
      : '. Not confirmed: starting values'
  }`
  const supply = active?.engineering?.surfacingSupply
  const supplied = surfacingSupplyCost(
    Math.max(0, analysis.surfaceVolumeM3 - (analysis.engineering?.materialLayerVolumeM3 ?? 0)),
    project.settings.surfacingRate,
    supply,
  )
  const aggregate = supply
    ? `<h2>Surfacing aggregate source</h2><p>${html(supply.name)} · ${supply.enabled ? 'enabled' : 'disabled'}. Delivered $${fmt(supplied.rate, 2)}/compacted m³ = acquisition ${fmt(supply.acquisitionRate, 2)} + processing ${fmt(supply.processingRate, 2)} + loading ${fmt(supply.loadingRate, 2)} + ${fmt(supply.haulDistanceKm, 2)} km × ${fmt(supply.haulRate, 2)} $/m³·km + placement ${fmt(supply.placementRate, 2)}. Source supplies ${fmt(supplied.suppliedM3)} compacted m³; ${fmt(supplied.fallbackM3)} m³ uses the base surfacing rate. Notes: ${html(supply.sourceNotes || 'No supporting evidence supplied')}. The entered one-way haul is not a calculated network path.</p>`
    : ''
  // What a point-cloud import read and built, kept on the terrain: how the ground under the road was made.
  const pointCloudRows = (pointCloudImportSummary(metadata) ?? [])
    .map((row) => `<dt>Point cloud · ${html(row.label)}</dt><dd>${html(row.value)}</dd>`)
    .join('')
  // The settings Find the best route found this road with, when it did (`foundRoadSearch.ts`).
  const foundSearch = (active ? foundRoadSearchRows(active) : [])
    .map((row) => `<dt>${html(row.label)}</dt><dd>${html(row.value)}</dd>`)
    .join('')
  // A road with a start station or equations prints station names beside the distance along it.
  const named = hasStationing(analysis.stationing)
  const nameCell = (chainage: number) => (named ? `<td>${html(stationLabel(chainage))}</td>` : '')
  const nameHead = named ? '<th>Station</th><th>Chainage m</th>' : '<th>Station m</th>'
  const stationingText = named ? `<p>${html(stationingSummary(analysis.stationing!, analysis.length))}</p>` : ''
  // The builder's tables (`builderReportHtml.ts`): the same rows as the Stations and Quantities panes.
  const builder: BuilderReportContext | null = active
    ? {
        project,
        alignment: active,
        analysis,
        toGrid: (() => {
          try {
            return active.points.length ? exportGrid(metadata, active.points[0].coordinate).toGrid : null
          } catch {
            return null
          }
        })(),
        station: (chainage) => stationLabel(chainage),
      }
    : null
  const baselineId = project.reportSettings?.recordBaselineId
  const baseline =
    baselineId && baselineId !== active?.id ? project.alignments.find((a) => a.id === baselineId) : undefined
  const baselineAnalysis = baseline ? options.analyses?.get(baseline.id) : undefined
  const recordReport =
    active && baseline
      ? recordChangesReportHtml(
          baselineAnalysis?.stations.length ? { alignment: baseline, analysis: baselineAnalysis } : null,
          { alignment: active, analysis },
          (chainage) => stationLabel(chainage),
          baseline.name,
        )
      : ''
  const rows = analysis.stations
    .map(
      (s) =>
        `<tr>${nameCell(s.chainage)}<td>${fmt(s.chainage)}</td><td>${fmt(s.groundElevation, 2)}</td><td>${fmt(s.designElevation, 2)}</td><td>${fmt(s.gradePercent, 2)}</td><td>${fmt(s.cutAreaM2, 2)}</td><td>${fmt(s.fillAreaM2, 2)}</td><td>${fmt(s.massM3)}</td><td>${html(s.flags.join('; ') || (s.complete ? 'Complete' : 'Partial'))}</td></tr>`,
    )
    .join('')
  // The report body, one builder a part, joined in the stored order (`reportContents.ts`). A section
  // the user left out, or one this road gives nothing to print (`reportSectionsUnavailable`), is empty.
  const unavailable = reportSectionsUnavailable(project, analysis)
  const printed = (id: ReportSectionId) => show(id) && !unavailable[id]
  const parts: Record<ReportOrderId, () => string> = {
    review: () => (review && printed('review') ? readinessReportHtml(review.rows) : ''),
    'full-cost': () => (printed('full-cost') ? fullCostReportSection(active, project) : ''),
    'crossing-register': () =>
      review && printed('crossing-register') ? crossingRegisterReportHtml(review.register) : '',
    streams: () => (printed('streams') ? streamPlanningReportSection(project, analysis) : ''),
    constraints: () => (printed('constraints') ? constraintPlanningReportSection(project, analysis) : ''),
    'crossing-estimates': () => (printed('crossing-estimates') ? crossingReportHtml(project, analysis) : ''),
    drainage: () => (printed('drainage') ? drainageReport : ''),
    aggregate: () => (printed('aggregate') ? aggregate : ''),
    profile: () => (printed('profile') ? `<h2>Longitudinal profile</h2>${reportProfile(analysis)}` : ''),
    engineering: () => (printed('engineering') ? reportEngineering(analysis) + culvertSchedule : ''),
    'quantity-schedule': () => (builder && printed('quantity-schedule') ? quantityScheduleReportHtml(builder) : ''),
    'balance-points': () => (builder && printed('balance-points') ? balancePointsReportHtml(builder) : ''),
    'end-haul': () => (builder && printed('end-haul') ? endHaulReportHtml(builder) : ''),
    'record-changes': () => (builder && printed('record-changes') ? recordReport : ''),
    sections: () => (printed('sections') ? reportSections(analysis) + reportStructures(analysis) : ''),
    limitations: () =>
      `<h2>Quantity basis and limitations</h2><p>Cut/fill areas are integrated from sampled cross-sections; interval volumes use average end areas. ${html(curvatureCorrectionText(analysis.curvatureCorrection, analysis.cutVolumeM3, analysis.fillVolumeM3))} No-data or unclosed daylight sections leave an interval incomplete: its quantities are unknown and excluded, and the mass balance carries the known earthwork across it. Mass balance applies entered material reuse and compaction factors, or the default reusable-cut factor for unclassified ground. Base engineering costs use the entered rates, structures, haul scenario, mobilization and contingency where supplied. Review whether zero base rates represent free work or omitted allowances. The separate complete-access comparison distinguishes unknown prices from explicitly entered zero quotes. Geotechnical treatments are not modeled. Ground is held separate from designed road elevation.</p><p>This is a preliminary planning record. It does not establish construction suitability, slope stability, drainage capacity, fish passage, permits or cable operating safety. D-lines screen assumed geometry, or with rope and load one static skyline span, without anchor, guyline or equipment analysis. Crossing intersections require review. Entered culverts provide geometry and cover checks, not a hydraulic or fish-passage design.</p>`,
    'model-flags': () =>
      analysis.warnings.length && printed('model-flags')
        ? `<h2>Model flags</h2><ul>${groupNamedWarnings(analysis.warnings)
            .map((w) => `<li>${html(w)}</li>`)
            .join('')}</ul>`
        : '',
    'crossing-review': () =>
      printed('crossing-review')
        ? `<h2>Crossing review</h2>${analysis.crossings.length ? `<table><thead><tr>${nameHead}<th>Name</th><th>Kind</th></tr></thead><tbody>${analysis.crossings.map((c) => `<tr>${nameCell(c.chainage)}<td>${fmt(c.chainage)}</td><td>${html(c.name)}</td><td>${html(c.kind)}</td></tr>`).join('')}</tbody></table>` : '<p>No intersections with the supplied context were found. This does not establish the absence of streams or constraints.</p>'}`
        : '',
    'station-schedule': () =>
      printed('station-schedule')
        ? `<h2>Station schedule</h2>${stationingText}<table><thead><tr>${nameHead}<th>Ground m</th><th>Design m</th><th>Grade %</th><th>Cut m²</th><th>Fill m²</th><th>Mass m³</th><th>Review flags</th></tr></thead><tbody>${rows}</tbody></table>`
        : '',
    clearing: () => (builder && printed('clearing') ? clearingReportHtml(builder) : ''),
    'slope-stakes': () => (builder && printed('slope-stakes') ? slopeStakeReportHtml(builder) : ''),
  }
  const body = reportSectionOrder(project.reportSettings?.sectionOrder)
    .map((id) => parts[id]())
    .join('')
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:;"><title>${html(project.name)} · Road planning report</title><style>body{font:14px/1.5 Inter,Arial,sans-serif;color:#0b2b4a;max-width:1100px;margin:36px auto;padding:0 24px}h1{font-size:28px;line-height:1.2}h2{font-size:19px;margin-top:28px;border-bottom:1px solid #d1d5db;padding-bottom:6px}.eyebrow{font-size:11px;letter-spacing:2px;color:#307795}.status{padding:12px 16px;background:#fff7ed;border-left:4px solid #d97706}.metrics{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin:20px 0}.metric{padding:12px;background:#f7f6f3}.metric strong{display:block;font-size:23px}.muted{color:#4b4f56}table{width:100%;border-collapse:collapse;font-size:11px}th,td{text-align:right;padding:6px;border-bottom:1px solid #d9dcdf}th{background:#eaf0f6}td:last-child{text-align:left}tr{break-inside:avoid}svg{width:100%;max-height:310px}.sections{display:grid;grid-template-columns:repeat(2,1fr);gap:10px}.section{margin:0;break-inside:avoid}.section svg{max-height:none}dl{display:grid;grid-template-columns:170px 1fr;gap:5px}.issue{border:1px solid #d1d5db;padding:10px 14px}.invalid{padding:14px 16px;border:3px solid #b91c1c;background:#fef2f2;color:#7f1d1d;font-size:15px}dd{margin:0;overflow-wrap:anywhere}@media print{body{margin:0;max-width:none;font-size:10pt}.chapter{break-before:page}.metrics{grid-template-columns:repeat(4,1fr)}h2{break-after:avoid}thead{display:table-header-group}a{color:inherit}}</style></head><body><div class="eyebrow">DDC Access · Resource road planning</div><h1>${html(project.name)}</h1><p>${html(active?.name ?? 'Selected alignment')}</p>${invalidStamp}<dl class="issue"><dt>Revision</dt><dd>${html(stamp.revision || emptyFieldText(project.reportSettings, 'Not recorded'))}</dd><dt>Date of issue</dt><dd>${html(stamp.date)}${stamp.dateDefaulted ? ' (day of printing)' : ''}</dd><dt>Prepared by</dt><dd>${html([stamp.preparedBy, stamp.organisation].filter(Boolean).join(', ') || emptyFieldText(project.reportSettings, 'Not recorded'))}</dd>${stamp.note ? `<dt>Issue note</dt><dd>${html(stamp.note)}</dd>` : ''}<dt>Terrain source</dt><dd>${html(metadata.name)} · ${html(terrainSpacingText(metadata, ''))} · ${html(metadata.verticalReference)}</dd><dt>Status</dt><dd>${html(PLANNING_CAVEAT)}</dd></dl><p class="status"><strong>${hasCompleteCoverage(analysis) ? 'Preliminary model · complete sampled earthworks coverage' : 'Partial model · totals cover supported intervals only'}</strong><br>${fmt(analysis.coveragePercent)}% coverage (${fmt(analysis.completeLength)} of ${fmt(analysis.length)} m). ${metadata.kind === 'demo' ? 'Synthetic training terrain: all quantities and locations are illustrative.' : metadata.kind === 'regional' ? 'Coarse regional terrain: corridor screening only; resolution is inadequate for construction quantities.' : 'Source terrain supports preliminary geometry; accuracy is not independently surveyed.'}</p>${omittedNotice ? `<p class="status" data-omitted-sections>${html(omittedNotice)}</p>` : ''}<div class="metrics"><div class="metric">Length<strong>${fmt(analysis.length)} m</strong></div><div class="metric">Cut<strong>${fmt(analysis.cutVolumeM3)} m³</strong></div><div class="metric">Fill<strong>${fmt(analysis.fillVolumeM3)} m³</strong></div><div class="metric">Covered construction estimate<strong>$${fmt(analysis.estimatedCost, 0)}</strong></div></div><h2>Terrain and assumptions</h2><dl><dt>Source</dt><dd>${html(metadata.name)}</dd>${terrainResolutionRowHtml(metadata)}<dt>Horizontal CRS</dt><dd>${metadata.epsg ? `EPSG:${metadata.epsg}` : 'Geographic alignment; source CRS unspecified'}</dd><dt>Vertical reference</dt><dd>${html(metadata.verticalReference)}</dd><dt>Source URL</dt><dd>${html(metadata.sourceUrl ?? 'Local or synthetic source')}</dd><dt>SHA-256</dt><dd>${html(metadata.sha256 ?? 'Not applicable')}</dd>${pointCloudRows}<dt>Sampling interval</dt><dd>${fmt(project.settings.stationInterval)} m requested; exact event stations and computation limits can alter spacing</dd><dt>Design standards</dt><dd>${standardsText} (project inputs, not a certified road standard)</dd><dt>Cost assumptions</dt><dd>Cut $${fmt(project.settings.cutRate)}/m³; fill $${fmt(project.settings.fillRate)}/m³; surfacing $${fmt(project.settings.surfacingRate)}/m³; clearing $${fmt(project.settings.clearingRate)}/m²; reusable cut factor ${fmt(project.settings.shrinkFactor, 2)}</dd>${costAssumptionRowsHtml(project)}${foundSearch}</dl>${projectBudgetReportHtml(project, analysis)}${body}<p class="muted">Project schema: ${project.schema}. Export the project JSON for editable geometry and the CSV for numeric station values. Geographic export coordinates are WGS84 longitude/latitude; design elevations retain the recorded terrain vertical reference.</p></body></html>`
}

export { DEFAULT_ROAD_SETTINGS, DEFAULT_TEMPLATE }

/**
 * The terrain's resolution as a report states it: a RoadEng TIN by its median point spacing (its
 * facets are the ground; the grid is only drawn), else its grid cell.
 */
function terrainSpacingText(metadata: TerrainMetadata, gridSuffix: string): string {
  const r = terrainResolution(metadata)
  return r.kind === 'tin' ? `TIN, ${fmt(r.spacingM, 2)} m median point spacing` : `${fmt(r.spacingM, 2)} m${gridSuffix}`
}
function terrainResolutionRowHtml(metadata: TerrainMetadata): string {
  const r = terrainResolution(metadata)
  return r.kind === 'tin'
    ? `<dt>Terrain resolution</dt><dd>RoadEng TIN of ${fmt(r.vertices, 0)} points, ${fmt(r.spacingM, 2)} m median point spacing: sections, the profile, quantities, drainage and the plan read its facets; a ${fmt(metadata.resolutionM, 2)} m grid over its box is kept to write it back. Resolution is not vertical accuracy</dd>`
    : `<dt>Native/display spacing</dt><dd>${fmt(metadata.resolutionM, 2)} m; source grid resolution, not vertical accuracy</dd>`
}
