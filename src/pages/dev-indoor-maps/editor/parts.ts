import { useMemo } from 'react'
import { useAtom, useAtomSet, useAtomValue } from '@effect/atom-react'
import { useRead } from '@/lib/state/web/hooks'
import type { OfficePlace } from '../offices'
import { logoProblems } from '../logoDraft'
import { useChoosePath } from '../PathEditor'
import { editorMapAtom } from '../state/editorView'
import { accessAtom, accessPlacesAtom, accessPlacesIdle, accessPreviewAtom, accessToolAtom } from '../state/access'
import { logoNamesAtom } from '../state/logoPictures'
import { logoOpenAtom, logosAtom } from '../state/logos'
import { pathPreviewAtom, pathsAtom, pathToolAtom } from '../state/paths'
import { organizationPreviewAtom } from '../state/review'
import { placePreviewAtom, placesAtom } from '../state/places'
import { placeToolAtom } from '../state/placeTool'
import { planPreviewAtom, planPreviewIdle } from '../state/plan'
import { campusAtom } from '../state/web'
import { usePlanActions } from '../usePlanActions'
import { useChooseAccess } from '../useTapAccess'
import type { CampusMark } from '../campusMarks'
import type { DisplayStorey } from '../mapFloors'
import type { XY } from '../walking'
import { accessChecks, accessSelection, searchAccess } from './accessPart'
import { campusChecks, searchCampusParts, type CampusContext } from './campusPart'
import { officeChecks, searchOffices } from './officePart'
import { pathChecks, pathSelection, searchPaths } from './pathPart'
import { placeChecks, placeSelection, searchPlaces } from './placePart'
import { logoChecks, searchLogos } from './logoPart'
import { planChecks, planSelection, searchPlan } from './planPart'
import type { Selection, StepPart } from './registry'
import type { EditorStep } from './steps'

/** What the steps' parts may ask of the page and the workspace. */
export type PartContext = {
  /** The step that is open. */
  step: EditorStep
  campus: CampusContext['campus']
  /** Goes to a step. With `reveal: false` a closed panel stays closed, so a list beside the map stays too. */
  goTo: (step: EditorStep, options?: { reveal: boolean }) => void
  /** Chooses a room in Offices and shows it. */
  onPlace: (place: OfficePlace) => void
  onOffice: (id: string) => void
  onPerson: (slug: string) => void
  /** Shows one of the places to find. */
  onMark: (mark: CampusMark) => void
  /** Shows a place on a floor, in the drawing's own metres. */
  onLook: (storey: DisplayStorey, at: XY) => void
  /** The room chosen in Offices or Try a walk. */
  chosen?: Selection
}

/** The registration of every step: one line each. A new step adds its own part here. */
export function useEditorParts(context: PartContext): StepPart[] {
  const paths = usePathPart(context)
  const offices = useOfficePart(context)
  const places = usePlacePart(context)
  const access = useAccessPart(context)
  const plan = usePlanPart(context)
  const logos = useLogoPart(context)
  const campus = campusPart(context)
  return [...paths, ...offices, ...places, ...access, ...plan, ...logos, campus]
}

function usePathPart({ goTo }: PartContext): StepPart[] {
  const { data: desk } = useRead(pathsAtom)
  const { data: preview } = useRead(pathPreviewAtom)
  const tool = useAtomValue(pathToolAtom)
  const act = useAtomSet(pathsAtom)
  const map = useAtomValue(editorMapAtom)
  const choose = useChoosePath()
  if (!desk || !preview) return []
  const context = {
    desk,
    preview,
    nameOf: (id: string) => desk.edits.paths[id]?.name ?? preview.network.nameOf(id),
    tool,
    act,
    choose,
    goTo,
    fit: (places: readonly XY[]) => map?.fit(places),
  }
  return [
    {
      steps: ['paths', 'doors'],
      search: (query) => searchPaths(context, query),
      checks: pathChecks(context),
      selection: pathSelection(context),
    },
  ]
}

function useOfficePart({ goTo, onOffice, onPerson, onPlace, chosen }: PartContext): StepPart[] {
  const { data } = useRead(organizationPreviewAtom)
  return useMemo(() => {
    if (!data) return []
    const context = { offices: data.offices, wrong: data.wrong, goTo, onOffice, onPerson, onPlace }
    return [
      {
        steps: ['offices', 'walk'],
        search: (query: string) => searchOffices(context, query),
        checks: officeChecks(context),
        selection: chosen,
      },
    ]
  }, [data, goTo, onOffice, onPerson, onPlace, chosen])
}

function usePlacePart({ step, goTo, onMark }: PartContext): StepPart[] {
  const { data: desk } = useRead(placesAtom)
  const { data: preview } = useRead(placePreviewAtom)
  const { data: campus } = useRead(campusAtom)
  const [tool, setTool] = useAtom(placeToolAtom)
  const act = useAtomSet(placesAtom)
  if (!desk || !campus) return []
  const context = {
    marks: desk.marks,
    problems: preview?.problems ?? [],
    modelRooms: campus.modelRooms,
    chosen: step === 'places' && !tool.tap ? tool.id : undefined,
    act,
    choose: (mark?: CampusMark) => {
      act('settle')
      setTool((now) => ({ ...now, id: mark?.id, adding: undefined, tap: undefined, missed: undefined }))
    },
    onShow: onMark,
    goTo,
  }
  return [
    {
      steps: ['places'],
      search: (query) => searchPlaces(context, query),
      checks: placeChecks(context),
      selection: placeSelection(context),
    },
  ]
}

function useAccessPart({ step, goTo }: PartContext): StepPart[] {
  const { data: desk } = useRead(accessAtom)
  const { data: preview } = useRead(accessPreviewAtom)
  // The walking network is only read for the step that needs it.
  const { data: places } = useRead(step === 'access' ? accessPlacesAtom : accessPlacesIdle)
  const tool = useAtomValue(accessToolAtom)
  const act = useAtomSet(accessAtom)
  const choose = useChooseAccess()
  if (!desk || !preview) return []
  const context = {
    rules: desk.rules,
    problems: preview.problems,
    places,
    tool,
    act,
    choose,
    goTo,
    now: () => new Date(),
  }
  return [
    {
      steps: ['access'],
      search: (query) => searchAccess(context, query),
      checks: accessChecks(context),
      selection: accessSelection(context),
    },
  ]
}

function usePlanPart({ goTo }: PartContext): StepPart[] {
  const { desk, tool, act, choose } = usePlanActions()
  const { data: preview } = useRead(desk ? planPreviewAtom : planPreviewIdle)
  if (!desk) return []
  const context = {
    plan: desk.plan,
    problems: preview?.problems ?? [],
    chosen: tool.draw || tool.tap ? {} : tool,
    act,
    choose,
    goTo,
  }
  return [
    {
      steps: ['plan'],
      search: (query) => searchPlan(context, query),
      checks: planChecks(context),
      selection: planSelection(context),
    },
  ]
}

function useLogoPart({ goTo }: PartContext): StepPart[] {
  const { data: desk } = useRead(logosAtom)
  const { data: offices } = useRead(organizationPreviewAtom)
  const { data: places } = useRead(placesAtom)
  const names = useAtomValue(logoNamesAtom)
  const open = useAtomSet(logoOpenAtom)
  if (!desk || !offices || !places) return []
  const used = new Set([...offices.offices.groups, ...places.marks].flatMap(({ logo }) => logo ?? []))
  const context = { names, problems: logoProblems(desk.draft), used, open, goTo }
  return [{ steps: ['logos'], search: (query) => searchLogos(context, query), checks: logoChecks(context) }]
}

function campusPart(context: CampusContext): StepPart {
  return {
    steps: [],
    search: (query) => searchCampusParts(context, query),
    checks: campusChecks(context),
  }
}
