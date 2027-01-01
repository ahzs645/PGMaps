import { validRoadLine } from '@/lib/forestry/planRoad'
import { runExistingBasis } from './existingBasis'
import type { RunFigures } from './runFigures'
import { createEmptyScene, createId, plannedBlockTarget, type ForestryScene } from './scene'
import { findSceneLandform } from './sceneInput'
import { withoutIds, type SiteContents } from './siteTransition'
import { hashKey } from '@/lib/geo/shapeSignature'
import type { AnalysisResult } from './types'

type Proposal = Parameters<typeof plannedBlockTarget>[0] & {
  road?: { name: string; project: string; geometry: GeoJSON.LineString }
  viewpoint?: { name: string; lng: number; lat: number }
}

/** Preview the copy without allocating ids, changing the active site or replacing a reviewer's road. */
export function reviewPlanVisit(scene: ForestryScene, block: Proposal) {
  const sample = scene.targets.some(
    (target) => target.source.startsWith('Sample scenario') || target.source.startsWith('Illustrative driving demo'),
  )
  const existing = scene.targets.find(
    (target) =>
      target.role === 'block' &&
      target.name === block.name &&
      target.source === `Block planning · ${block.schedule} · ${block.shape}` &&
      target.plannedHarvestYear === block.year &&
      target.geometry.type === block.geometry.type &&
      JSON.stringify(target.geometry.coordinates) === JSON.stringify(block.geometry.coordinates),
  )
  const { road } = block
  const { viewpoint } = scene
  const sameRoad =
    !!road &&
    viewpoint.mode === 'corridor' &&
    JSON.stringify(viewpoint.coordinates) === JSON.stringify(road.geometry.coordinates)
  const fresh =
    sample ||
    (!!road &&
      ((!!viewpoint.coordinates.length && !sameRoad) ||
        (!existing && scene.targets.some((target) => target.role === 'block'))))
  const present = !fresh && !!existing && (!road || sameRoad)
  const action = present
    ? 'Use current site'
    : road
      ? fresh
        ? 'Start site with block and road'
        : existing
          ? 'Add road to scene'
          : 'Add block and road'
      : fresh
        ? 'Start site with block'
        : 'Add to scene'
  const detail = road
    ? `“${road.name}” from ${road.project} · viewing corridor. ${
        present
          ? 'This site already includes the same block and road.'
          : fresh
            ? 'Start a separate site with editable copies. The current site has other features.'
            : existing
              ? 'Add an editable road to the block already here.'
              : 'Use editable copies in this site.'
      }`
    : present
      ? 'This site already includes the scheduled block.'
      : fresh
        ? 'Start a separate site without the example road, blocks or landform.'
        : 'Add to the current site. For a separate assessment, choose New site below first.'
  // A road is the view to assess when there is one. Never move a viewpoint the reviewer has set.
  const seat = !present && !road && (fresh || !viewpoint.coordinates.length) ? block.viewpoint : undefined
  return {
    action,
    detail: seat ? `${detail} Looks from ${seat.name}, the provincial viewpoint that sees most of it.` : detail,
    fresh,
    present,
    existing,
    sameRoad,
    seat,
  }
}

/** `apart` starts a site of its own for the block, whatever the open one holds. */
export function applyPlanVisit(open: ForestryScene, block: Proposal, apart = false) {
  const scene = apart ? createEmptyScene() : open
  const review = reviewPlanVisit(scene, block)
  const { existing, sameRoad, present, seat } = review
  const fresh = review.fresh || apart
  const { road } = block
  if (road && !validRoadLine(road.geometry))
    throw Error('This centreline cannot be used. Keep a geographic route in Road design and try again.')
  if (present && existing) return { scene, target: existing, fresh }
  const base = fresh ? createEmptyScene() : scene
  const reuse = !fresh && existing
  const target = reuse || plannedBlockTarget(block, base.targets)
  const next: ForestryScene = {
    ...base,
    // Preserve an existing assessment date. It may describe a different point in the recovery cycle.
    assessmentYear: base.targets.length || base.viewpoint.coordinates.length ? base.assessmentYear : block.year,
    targets: reuse ? base.targets : [...base.targets, target],
    viewpoint:
      road && (fresh || !sameRoad)
        ? {
            id: createId('road'),
            name: road.name,
            mode: 'corridor',
            coordinates: road.geometry.coordinates.map(([lng, lat]) => [lng, lat] as [number, number]),
          }
        : seat
          ? { id: createId('viewpoint'), name: seat.name, mode: 'spot', coordinates: [[seat.lng, seat.lat]] }
          : base.viewpoint,
  }
  return { scene: next, target, fresh }
}

const STARTED = 'pgmaps-forestry-plan-site'
const mark = (scene: ForestryScene) => hashKey(withoutIds(scene))
/** Remember a site as the plan started it, to tell later whether anyone has worked on it. */
export function rememberPlanSite(scene: ForestryScene) {
  try {
    localStorage.setItem(STARTED, mark(scene))
  } catch {
    // It then counts as someone's work, and is kept.
  }
}
/** A site the plan started and nobody has changed. The plan can make it again, so it need not be kept. */
export function untouchedPlanSite(site: SiteContents) {
  if (site.views || site.attachments || site.ownPhotos || site.workspaceRecords) return false
  try {
    return localStorage.getItem(STARTED) === mark(site.scene)
  } catch {
    return false
  }
}

/** Use only the current run (the page withholds stale results) at its own assessment station. */
export function visualPlanSummary(
  scene: ForestryScene,
  block: Proposal,
  result: AnalysisResult | null,
  figures: RunFigures,
) {
  if (
    !result ||
    figures.state !== 'ready' ||
    !figures.perspective ||
    result.inputSnapshot?.assessmentYear !== block.year ||
    scene.assessmentYear !== block.year ||
    scene.targets.filter((target) => target.role === 'block').length !== 1 ||
    !reviewPlanVisit(scene, block).present
  )
    return null
  const landform = findSceneLandform(scene)
  const basis = runExistingBasis(result)
  const station = result.stations[result.assessmentStationIndex]
  const pct = figures.perspective.cumulativePercent
  if (
    !landform ||
    !basis ||
    !(basis.sourceConfirmed || basis.assumed) ||
    !station ||
    !Number.isFinite(station.distanceAlongMeters) ||
    !Number.isFinite(pct)
  )
    return null
  const where =
    scene.viewpoint.mode === 'corridor'
      ? `${scene.viewpoint.name} at ${Math.round(station.distanceAlongMeters)} m`
      : scene.viewpoint.name
  return `${block.year} · ${landform.name} · ${where} · ${pct.toFixed(2)}% cumulative perspective alteration · ${basis.label}`
}
