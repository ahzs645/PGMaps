// Shapes of the BCER Data Viewer's static JSON export (ahzs645/BCER,
// packages/shared/src/index.ts). Kept field for field so a new export reads here unchanged.

export type BcerGasUnit = 'km3' | 'mcf' | 'kmcf'
export type BcerLiquidUnit = 'm3' | 'bbl'
export type BcerOrientationFilter = 'all' | 'horizontal' | 'vertical'
export type BcerSort = 'high3YrProd' | 'high5YrProd' | 'highestWa' | 'lowestWa'

export interface BcerSourceMeta {
  authorName?: string
  authorEmail?: string
  sourceAgency?: string
  sourceWebsite?: string
  dataCurrentTo?: string
  importTimestamp?: string
  aboutParagraphs?: string[]
}

export interface BcerWell {
  waNum: number
  wellName: string | null
  operator: string | null
  operatorId: number | null
  operatorAbbr: string | null
  uwiList: string[] | null
  areaCode: number | null
  areaDesc: string | null
  formCode: number | null
  formDesc: string | null
  spudMon: number | null
  rigRelMon: number | null
  firstProdMon: number | null
  orientation: string | null
  surfLat: number | null
  surfLon: number | null
  gasProd3Yr: number
  gasProd5Yr: number
}

export interface BcerProductionPoint {
  periodLabel: string
  periodIndex: number
  gasVolumeKm3: number | null
  gasVolumeMcf: number | null
  gasVolumeKmcf: number | null
  avgDailyKm3: number | null
  avgDailyMcf: number | null
  avgDailyKmcf: number | null
}

export interface BcerFiscalYearPoint {
  fiscalYear: string
  gasKm3: number | null
  gasMcf: number | null
  gasKmcf: number | null
  oilM3: number | null
  oilBbl: number | null
  condensateM3: number | null
  condensateBbl: number | null
  avgDailyKm3: number | null
  avgDailyMcf: number | null
  avgDailyKmcf: number | null
}

export interface BcerCalendarYearPoint {
  calendarYear: string
  gasKm3: number | null
  gasMcf: number | null
  gasKmcf: number | null
  avgDailyKm3: number | null
  avgDailyMcf: number | null
  avgDailyKmcf: number | null
}

export interface BcerGasAnalysis {
  sampleDate: number | null
  sampleOrder: number | null
  h2Fractn: number | null
  heliumFractn: number | null
  co2Fractn: number | null
  h2sFractn: number | null
  n2Fractn: number | null
  c1Fractn: number | null
  c2Fractn: number | null
  c3Fractn: number | null
  ic4Fractn: number | null
  nc4Fractn: number | null
  ic5Fractn: number | null
  nc5Fractn: number | null
  c6Fractn: number | null
  c7Fractn: number | null
  c8Fractn: number | null
  c9Fractn: number | null
  c10Fractn: number | null
  c6ToC10Fractn: number | null
  c5MlMol: number | null
  molclrWtOfC7: number | null
  molclrWtOfGas: number | null
}

export interface BcerActivityLocation {
  uwi: string | null
  uwiOrder: number | null
  areaCode: number | null
  areaDesc: string | null
  formCode: number | null
  formDesc: string | null
}

export interface BcerOverview extends BcerWell {
  grid: string | null
  firstProdPeriod: number | null
  totalMDepth: number | null
  maxTvDepth: number | null
  wellClassification: string | null
}

/** A source sheet's row, keyed by its column names. */
export type BcerRecord = Record<string, number | string | null>

export interface BcerWellDetail {
  overview: BcerOverview
  activityLocations: BcerActivityLocation[]
  productionSeries: BcerProductionPoint[]
  calendarYearSeries: BcerCalendarYearPoint[]
  fiscalYearSeries: BcerFiscalYearPoint[]
  fracSummary: BcerRecord[]
  fracDescriptions: BcerRecord[]
  gasAnalysis: BcerGasAnalysis[]
  recentGasAnalysis: BcerGasAnalysis[]
  directionalSurvey: BcerRecord[]
  drillingEvents: BcerRecord[]
  casings: BcerRecord[]
  payZones: BcerRecord[]
  abandonment: BcerRecord[]
}

export interface BcerDashboard {
  totalWells: number
  totalHorizontal: number
  totalVertical: number
  dataCurrentTo: string
  topAreas: Array<{ areaCode: number | null; areaDesc: string; count: number }>
  topFormations: Array<{ formCode: number | null; formDesc: string; count: number }>
  orientationBreakdown: Array<{ orientation: string; count: number }>
  recentWells: BcerWell[]
  productionLeaders: BcerWell[]
}

export interface BcerLabelledValue {
  label: string
  value: number
}

export interface BcerAggregateProduction {
  wellCount: number
  earliestFirstProd: number | null
  latestFirstProd: number | null
  monthlyProduction: BcerLabelledValue[]
  monthlyAvgDaily: BcerLabelledValue[]
  calendarYearProduction: BcerLabelledValue[]
  fiscalYearProduction: BcerLabelledValue[]
}

export interface BcerExplorerWell {
  operatorId: number | null
  operator: string | null
  areaDesc: string | null
  formDesc: string | null
  orientation: string | null
  /** Gas in 000 m³ per fiscal year, aligned with `fiscalYears`. */
  production: Array<number | null>
}

export interface BcerProductionExplorer {
  /** Fiscal year ends, e.g. 2012 for April 2011 – March 2012. */
  fiscalYears: number[]
  wells: BcerExplorerWell[]
}

export interface BcerOperatorSummary {
  operator: string
  operatorId: number
  operatorAbbr: string | null
  wellCount: number
  horizontalCount: number
  verticalCount: number
  totalGas3Yr: number
  totalGas5Yr: number
  topArea: string | null
  topFormation: string | null
}

export interface BcerOperatorIndex {
  totalOperators: number
  topByWellCount: BcerOperatorSummary[]
  topByProduction: BcerOperatorSummary[]
}

export interface BcerBreakdown {
  desc: string
  count: number
}

export interface BcerOperatorDetail {
  summary: BcerOperatorSummary
  wells: BcerWell[]
  areaBreakdown: Array<{ areaDesc: string; count: number }>
  formationBreakdown: Array<{ formDesc: string; count: number }>
  orientationBreakdown: Array<{ orientation: string; count: number }>
}

export type BcerDimensionKind = 'area' | 'formation'

export interface BcerDimensionIndex {
  kind: BcerDimensionKind
  items: Array<{ code: number; desc: string; wellCount: number; totalGas3Yr: number }>
}

export interface BcerDimensionDetail {
  kind: BcerDimensionKind
  summary: {
    code: number
    desc: string
    wellCount: number
    horizontalCount: number
    verticalCount: number
    totalGas3Yr: number
    totalGas5Yr: number
    operatorCount: number
    topOperator: string | null
    /** Top formation for an area, or top area for a formation. */
    topCross: string | null
  }
  wells: BcerWell[]
  operatorBreakdown: Array<{ operator: string; operatorId: number; count: number; totalGas3Yr: number }>
  crossBreakdown: BcerBreakdown[]
  orientationBreakdown: Array<{ orientation: string; count: number }>
  fiscalYearProduction: BcerLabelledValue[]
}
