import { stageFrame } from '../core/route'
import * as T from 'three'
import { type EnginePlan } from '@/lib/engines/chooseEngine'
import { conditionsEnvironment, type ResolvedLight } from '@/lib/engines/conditions'
import {
  buildLiveScene,
  cameraFromEyeTarget,
  frameMatrix,
  meshToPackage,
  toPackage,
  transformToPackage,
  type LiveTrees,
  type LocalFrame,
} from '@/lib/engines/liveScene'
import { startEngineSession, type LiveMesh, DRAW_WAIT_MS } from '@/lib/engines/engineSession'
import { MESH_REQUIREMENTS } from '@/lib/engines/meshPlayback'
import { ground } from '../core/trail'
import type { Stage } from './land'

type Plan = Extract<EnginePlan, { engine: string }>
type Mesh = T.Mesh<T.BufferGeometry, T.Material>

/** The same solids as the chase camera sees, in the shared live scene frame.
 * Only the transforms of the moving parts change while driving. */
function packageMesh(obj: Mesh, frame: LocalFrame, moving: boolean, index: number) {
  const { attributes, index: indices } = obj.geometry
  const { position, normal, color } = attributes
  const opaque = obj.userData.solid as import('@/lib/trees/dryland').DrylandShape | undefined
  const body: LiveMesh = {
    id: 'mesh-' + index,
    positions: opaque?.positions ?? (position.array as Float32Array),
    normals: opaque?.normals ?? (normal.array as Float32Array),
    colors: opaque?.colors ?? (color.array as Float32Array),
    indices: opaque
      ? Uint32Array.from(opaque.indices)
      : indices
        ? Uint32Array.from(indices.array)
        : Uint32Array.from({ length: position.count }, (_, i) => i),
    roughness: obj.material instanceof T.MeshStandardMaterial ? obj.material.roughness : 0.88,
    ...(moving && { moving: true as const }),
    ...(obj.material instanceof T.MeshBasicMaterial && { unlit: true as const }),
  }
  if (obj instanceof T.InstancedMesh)
    body.instances = obj.userData.packaged ?? obj.userData.all ?? (obj.instanceMatrix.array as Float32Array)
  else if (!moving) body.instances = Float32Array.from(obj.matrixWorld.elements)
  return meshToPackage(frame, body)
}

function showing(obj: T.Object3D | null) {
  while (obj) {
    if (!obj.visible) return false
    obj = obj.parent
  }
  return true
}

export function rideEngine(plan: Plan, box: HTMLElement, drawn: () => void, fail: (why: string) => void) {
  const session = startEngineSession(plan.url, box, {
    label: plan.label,
    needs: MESH_REQUIREMENTS,
    drawWaitMs: DRAW_WAIT_MS,
    answerWaitMs: 9000,
  })
  if (session.failed) {
    const reason = session.failed
    session.dispose()
    throw Error(reason)
  }
  session.onFailure(fail)
  session.canvas.style.visibility = 'hidden'
  session.onReady(() => {
    session.canvas.style.visibility = 'visible'
    drawn()
  })
  const moving: Mesh[] = []
  let frame: LocalFrame = { axes: ['east', 'up', 'south'], origin: [0, 0, 0] }
  let matrix = frameMatrix(frame)
  const point = (v: T.Vector3) => toPackage(frame, v.toArray())
  const beam = new T.Vector3()
  let last: Stage | undefined
  let lastTrees: LiveTrees | undefined
  let lastVisible: boolean | undefined
  let lighting: ResolvedLight | undefined
  return {
    render(
      stage: Stage,
      land: T.Group,
      actors: T.Group,
      eye: T.Vector3,
      focus: T.Vector3,
      fov: number,
      light: ResolvedLight,
      trees?: LiveTrees,
      canopyEV = 0,
      lamp?: T.SpotLight,
    ) {
      const origin = { lng: stage.mid.lng, lat: stage.mid.lat }
      // The garage cuts away from the road without changing stage. Static
      // meshes and stems have no per-frame transform to hide or restore them.
      const outside = land.visible
      const changed = last !== stage || lastTrees !== trees || lastVisible !== outside
      if (changed) {
        frame = stageFrame(stage)
        matrix = frameMatrix(frame)
      }
      if (light !== lighting || changed) {
        // Ground and near-canopy light are already in the mesh colours.
        // The live renderer's ground gain would also brighten the actors.
        session.setEnvironment(
          conditionsEnvironment(light, {
            place: origin,
            renderer: plan.engine,
            forestLight: { canopyEV, groundEV: 0, floor: null },
          }),
        )
        lighting = light
      }
      const camera = cameraFromEyeTarget(point(eye), point(focus), fov)
      if (changed) {
        last = stage
        lastTrees = trees
        lastVisible = outside
        const meshes: LiveMesh[] = []
        moving.length = 0
        for (const container of outside ? [land, actors] : [actors]) {
          container.updateMatrixWorld(true)
          container.traverse((obj) => {
            if (!(obj instanceof T.Mesh) || !obj.geometry.attributes.color || obj.userData.webOnly) return
            const active =
              container === actors ||
              obj.parent?.name === 'Trail part' ||
              obj.name === 'Reno skyline' ||
              !!obj.userData.ranges ||
              !!obj.userData.strip
            meshes.push(packageMesh(obj, frame, active, meshes.length))
            if (active) moving.push(obj)
          })
        }
        const half = Math.ceil((stage.size / 2 + 96) / 16) * 16
        const y = (east: number, north: number) => {
          // Carry the terrain grid through the inverse horizontal turn.
          const z = matrix[8] * east + matrix[9] * north - stage.size / 2
          return ground(stage.land, matrix[0] * east + matrix[1] * north, -z) - 7
        }
        session.setScene(
          buildLiveScene({
            origin,
            shape: { near: { spacing: 2, half } },
            // The detailed track and its verges are themselves coloured meshes.
            // A sunken terrain grid prevents the generated ground poking through.
            groundAt: outside ? y : () => -7,
            coverAt: () => 4,
            trees: outside && trees ? trees : [],
            treeSource: 'generated',
            bareGround: [
              [
                [-half, -half],
                [half, -half],
                [half, half],
                [-half, half],
              ],
            ],
            camera,
          }),
          meshes,
        )
      }
      const transforms = new Float32Array(moving.length * 16)
      for (let i = 0; i < moving.length; i++) {
        const obj = moving[i]
        if (showing(obj)) transformToPackage(matrix, obj.matrixWorld.elements, transforms, i * 16)
      }
      // The lamp belongs to the mower, even from a side or overhead view.
      let lamps: Float32Array | undefined
      if (lamp?.visible) {
        const source = point(lamp.position)
        const target = point(lamp.target.position)
        beam.set(target[0] - source[0], target[1] - source[1], target[2] - source[2]).normalize()
        lamps = Float32Array.of(
          ...source,
          ...beam.toArray(),
          ...lamp.color.toArray(),
          1,
          lamp.distance,
          T.MathUtils.radToDeg(lamp.angle),
        )
      }
      session.frame({ camera, transforms, near: 0.066, lamps })
    },
    dispose: () => session.dispose(),
  }
}
