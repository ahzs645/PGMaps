/**
 * The first-person view drawn by an engine (`docs/engine-live-scenes.md`): the shared engine host's session, given the
 * campus's buildings, paving and mown lawns as meshes, its woods as ground and its trees as trees. The only place that knows
 * both the campus and the engines.
 */
import type { EnginePlan } from '@/lib/engines/chooseEngine'
import { conditionsEnvironment, type ResolvedLight } from '@/lib/engines/conditions'
import { drawnTrees } from '@/lib/engines/drawnTrees'
import { DRAW_WAIT_MS, LIVE_FRAMES, SCENE_MESHES, startEngineSession, type LiveMesh } from '@/lib/engines/engineSession'
import { buildLiveScene, meshToPackage, toPackage, type LiveCamera, type LocalFrame } from '@/lib/engines/liveScene'
import { GROUND_PERIOD } from '../groundTextures'
import { groundPicture } from './groundPictures'
import { frameLamps, lampsBurn } from './lamps'
import { placeOf } from './outdoors'
import { inSeason } from '../outsideGroups'
import type { Solid } from './solid'
import { campusTrees, drawnAs } from './trees'
import type { Looking } from './walker'
import type { World } from './world'

/** The woods' floor, as `coverAt` of a live scene counts it: open grass. */
const SPARSE = 1

/** What is on the screen as the engine counts light. */
const linear = Float32Array.from({ length: 256 }, (_, i) => {
  const v = i / 255
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
})

/** A part for the engine, which draws one side of a face: each has both, or a thin rail would be half gone. */
function mesh({ id, ground, positions, normals, colours, indices, surface }: Solid, frame: LocalFrame): LiveMesh {
  const picture = ground && groundPicture(ground)
  if (ground)
    return meshToPackage(frame, {
      id,
      positions,
      normals,
      colors: Float32Array.from(colours, (v) => linear[v]),
      indices: upward(positions, indices),
      roughness: 0.95,
      ...(picture && {
        picture: {
          width: picture.width,
          height: picture.height,
          metres: GROUND_PERIOD,
          data: new Uint8Array(picture.data.buffer, picture.data.byteOffset, picture.data.byteLength),
        },
      }),
    })
  const count = positions.length / 3
  const twice = <T extends Float32Array>(list: T, sign = 1) => {
    const out = new Float32Array(2 * list.length)
    out.set(list)
    for (let i = 0; i < list.length; i++) out[list.length + i] = sign * list[i]
    return out
  }
  const faces = new Uint32Array(2 * indices.length)
  faces.set(indices)
  for (let i = 0; i < indices.length; i += 3) {
    faces[indices.length + i] = indices[i] + count
    faces[indices.length + i + 1] = indices[i + 2] + count
    faces[indices.length + i + 2] = indices[i + 1] + count
  }
  return meshToPackage(frame, {
    id,
    positions: twice(positions),
    normals: twice(normals, -1),
    colors: twice(Float32Array.from(colours, (v) => linear[v])),
    indices: faces,
    roughness: 0.85,
    ...(surface && { patterns: { places: twice(surface.values), table: surface.table } }),
  })
}
/** The ground's faces, each turned so that it is seen from over it. */
function upward(p: Float32Array, indices: Uint32Array) {
  const out = indices.slice()
  for (let i = 0; i < out.length; i += 3) {
    const [a, b, c] = [3 * out[i], 3 * out[i + 1], 3 * out[i + 2]]
    const up = (p[b + 2] - p[a + 2]) * (p[c] - p[a]) - (p[b] - p[a]) * (p[c + 2] - p[a + 2])
    if (up < 0) [out[i + 1], out[i + 2]] = [out[i + 2], out[i + 1]]
  }
  return out
}

export function createEngineStage(
  plan: Extract<EnginePlan, { engine: string }>,
  box: HTMLElement,
  { parts, trees, posts, lamps }: World,
  tell: { drawn: () => void; failed: (reason: string) => void },
) {
  if (!posts) throw Error('The ground for the engine was not made.')
  const { middle, half, heights, bare } = posts
  const month = new Date().getMonth() + 1
  const frame: LocalFrame = { axes: ['east', 'up', 'south'], origin: [middle[0], 0, middle[1]] }
  const [lng, lat] = placeOf(...middle)
  const origin = { lng, lat }
  const session = startEngineSession(plan.url, box, {
    label: plan.label,
    needs: [LIVE_FRAMES, SCENE_MESHES],
    drawWaitMs: 2 * DRAW_WAIT_MS,
    answerWaitMs: 8000,
  })
  session.hello.catch(() => {})
  session.onReady(tell.drawn)
  session.onFailure(tell.failed)
  const camera = ({ eye, bearing, pitch }: Looking, fov?: number): LiveCamera => ({
    position: toPackage(frame, eye),
    bearingDegrees: bearing,
    pitchDegrees: pitch,
    verticalFovDegrees: fov ?? (box.clientWidth < box.clientHeight ? 78 : 62),
  })
  const side = 2 * half + 1
  const groundAt = (east: number, north: number) => {
    const [column, row] = [Math.round(east) + half, Math.round(north) + half]
    return column < 0 || row < 0 || column >= side || row >= side ? NaN : heights[row * side + column]
  }
  let begun = false
  let burning = 0
  return {
    size() {},
    light(light: ResolvedLight) {
      burning = lampsBurn(light.elevationDegrees)
      session.setEnvironment({
        ...conditionsEnvironment(light, { place: origin, renderer: plan.engine }),
        // The engine's own sky light is already blue. Tinted with the page's as well, everything in shade came out navy.
        skyColour: [1, 1, 1],
      })
    },
    /** `fov` is the lens, degrees from top to bottom, for a view that has one of its own. */
    draw(looking: Looking, fov?: number) {
      if (!begun) {
        begun = true
        session.setScene(
          buildLiveScene({
            origin,
            shape: { near: { half, spacing: 1 } },
            groundAt,
            coverAt: () => SPARSE,
            bareGround: Array.from({ length: bare.length / 4 }, (_, i) => {
              const [w, s, e, n] = bare.subarray(4 * i)
              return [[w, s], [e, s], [e, n], [w, n]] // prettier-ignore
            }),
            trees: drawnTrees(campusTrees(trees, origin, middle), (_, i) => drawnAs(trees, i)),
            treeSource: 'measured',
            camera: camera(looking, fov),
          }),
          parts
            .filter(({ ground, months }) => ground !== 'woods' && (!months || inSeason(months, month)))
            .map((part) => mesh(part, frame)),
        )
      }
      session.frame({
        camera: camera(looking, fov),
        near: 0.1,
        ...(burning && { lamps: frameLamps(lamps, looking, burning, (at) => toPackage(frame, at)) }),
      })
    },
    dispose: () => session.dispose(),
  }
}
