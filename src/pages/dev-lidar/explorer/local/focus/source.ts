import { NAZKO, type Cloud } from '../../cloud'
import { NO_FILTERS } from '../../sceneData'
import type { SceneController } from '../../useScene'
import { HOME, viewHash } from '../../viewState'
import type { LocalSurvey } from '../../surveyFile'
import type { PotreeFiles, PotreeOptions, PotreeFocus } from '../potree/header'
import type { NazkoFocus } from './nazko'

type PotreeSession = { files: PotreeFiles; options: PotreeOptions; matches: (candidate: Cloud) => boolean }
export type FocusSource = { kind: 'potree'; session: PotreeSession } | { kind: 'nazko'; tiles: readonly Blob[] }
export type FocusWidth = PotreeFocus['width']

// Item identity, rather than a label, binds a file selection to its overview.
// A worker response, export or serialized scene never carries the file handles.
const sessions = new WeakMap<Cloud, PotreeSession>()
export function registerPotree(cloud: Cloud, files: PotreeFiles, options: PotreeOptions) {
  if (!cloud.local?.potree || options.focus) return
  // The lazy dialog may be newer than the importing component after hot reload.
  // Validate against the registry which bound the overview, including replacement of the same cloud.
  const session: PotreeSession = { files, options, matches: (candidate) => sessions.get(candidate) === session }
  sessions.set(cloud, session)
}

function isNazkoOverview(cloud: Cloud) {
  return cloud.id === NAZKO && cloud.size === 100 && !cloud.detailTile
}

export function focusSource(cloud: Cloud, survey?: LocalSurvey): FocusSource | null {
  if (isNazkoOverview(cloud) && survey?.tiles?.length === 25) return { kind: 'nazko', tiles: survey.tiles }
  const session = sessions.get(cloud)
  return session ? { kind: 'potree', session } : null
}

export function focusRequest(source: FocusSource, cloud: Cloud, index: number, width: FocusWidth) {
  if (!Number.isInteger(index) || index < 0 || index >= cloud.ids.length)
    throw Error('Choose a return in the overview first.')
  const x = cloud.origin[0] + (cloud.xy?.[2 * index] ?? cloud.positions[index * 3])
  const y = cloud.origin[1] + (cloud.xy?.[2 * index + 1] ?? cloud.positions[index * 3 + 1])
  const point = { x, y, width, id: cloud.ids[index] }
  if (source.kind === 'nazko') {
    if (!isNazkoOverview(cloud)) throw Error('Open the Nazko overview first.')
    return { ...point, origin: cloud.origin, tiles: source.tiles } satisfies NazkoFocus
  }
  const local = cloud.local
  if (!local?.potree || !source.session.matches(cloud)) throw Error('Reopen the matching Potree files.')
  const focus: PotreeFocus = {
    ...point,
    originZ: local.originZ,
    rgbBits: local.rgbBits,
    rgbDivisor: local.potreeRgbDivisor,
  }
  return { files: source.session.files, options: { ...source.session.options, focus } }
}

/** Carry orientation, style and the chosen point to the new coordinate frame.
 * Plot masks, clipping, old zoom and display filters stay in the unchanged overview.
 */
export function detailView(parent: Pick<SceneController, 's' | 'camera'>, cloud: Cloud, id: number) {
  const { s, camera } = parent
  const index = cloud.ids.indexOf(id)
  return viewHash(
    cloud,
    {
      ...s,
      mode: 'points',
      filters: NO_FILTERS,
      fit: false,
      scale: null,
      minimum: 1,
      sheet: null,
      hidePoints: false,
      ghost: false,
      budget: 750000,
    },
    { ...HOME, azimuth: camera.azimuth, elevation: camera.elevation },
    index >= 0 ? index : null,
  )
}
