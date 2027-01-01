/**
 * A live view with static geometry, animated parts and a camera per frame.
 * A renderer must support both messages. The session validates its hello.
 */
import { rendererInfo } from './catalogue'
import type { LiveEngineId } from './chooseEngine'
import { LIVE_FRAMES, SCENE_MESHES } from './engineSession'

export const MESH_ENGINES: readonly LiveEngineId[] = ['smartimposter']
export const MESH_REQUIREMENTS: readonly string[] = [LIVE_FRAMES, SCENE_MESHES]
export const MESH_OPTIONS = MESH_ENGINES.map((id) => ({ id, label: rendererInfo(id).label }))
export const OWN_RENDERER = rendererInfo('pgmaps').label
