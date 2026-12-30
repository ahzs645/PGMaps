import { onCow, onEd, placeFilmCamera, type FilmedFrom } from './filmCamera'
import { approachShot, approachView } from './approach'
import { createRepairPoses } from './repairPoses'
import { remainingKit } from './vehicle/cargo'
import { createCameos } from './cameos'
import { sceneSky, winchStation } from '../core/film'
import { truck } from './truck'
import { winchEye } from './landmarkNature'
import { michaelStyle, kneelAtCamp, onBonnet } from './rider'
import type { DrylandBank } from '@/lib/trees/dryland'
import type { Habitat } from '../core/habitat'
import * as T from 'three'
import { chooseEngine, type EnginePreference } from '@/lib/engines/chooseEngine'
import { MESH_ENGINES } from '@/lib/engines/meshPlayback'
import { smoothAngle } from '@pgmaps/geo-toolkit/eye-level'
import { stakeOrder } from '../core/fieldwork'
import { afterRack, jobStep, position, type Run } from '../core/drive'
import { center, ground } from '../core/trail'
import { garageAction } from './garage'
import { epilogueGarage } from './station'
import { clamp, epilogue, mix, replayAt, station, type Location } from '../core/route'
import { FIRST_STOP, TEAM_END, type Sky } from '../core/trip'
import type { Elevations } from '../relief'
import { disposeScene, group } from './shapes'
import { landscape, type Stage } from './land'
import { campSetup } from './camp'
import { repairMower, inspectWheel, mower, placeMower, updateMechanics } from './vehicle'
import { weather, snowing } from './weather'
import { landmarks, sightline } from './landmarks'
import { lightMaterials } from './economy'
import { detailWindow, softwareGraphics } from './detail'
import { rideEngine } from './engine'

export const views = ['Chase', 'Driver', 'Drone', 'Side'] as const
import type { Camera } from '../state/trip'
export type { Camera } from '../state/trip'
export type RenderSettings = { habitat: Habitat; camera: Camera; orbit: number; pitch: number; reduceMotion: boolean }
export type RenderState = {
  run: Run
  replay: number | null
  settings: RenderSettings
  /** Look through the film's matched camera in place of the chosen view. */
  filmed?: FilmedFrom | null
}
export type RendererStatus = { name: string; reason: string | null; failure?: boolean }

// Reuse a dry shoulder for the outtake without assigning it a location.
const sceneAt = (t: number) => approachShot(replayAt(t >= epilogue.outtake ? 1004.5 : t), t)

// Bounce, field of view and dust follow the animated track even while
// the map holds its last known position. Never count a cut as travel.
export function replaySpeed(t: number, loc: Location = sceneAt(t)) {
  const sample = 1 / 60
  const previous = sceneAt(t - sample)
  if (previous.index !== loc.index) return 0
  const travelled = Math.abs(winchStation(loc, t, 0) - winchStation(previous, t - sample, 0))
  return travelled >= 1 ? 0 : clamp(travelled / sample, 0, 10)
}

function dustCloud(parent: T.Scene) {
  const particles = new Float32Array(96 * 3)
  const geom = new T.BufferGeometry()
  geom.setAttribute('position', new T.BufferAttribute(particles, 3))
  const mat = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { opacity: { value: 0 } },
    vertexShader: `
      void main(){
        vec4 p=modelViewMatrix*vec4(position,1.);
        gl_PointSize=clamp(260./max(.1,-p.z),1.,145.);
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader: `
      uniform float opacity;
      void main(){
        float a=max(0.,1.-2.*length(gl_PointCoord-.5));
        gl_FragColor=vec4(.86,.64,.37,a*a*opacity);
        #include <colorspace_fragment>
      }`,
  })
  const mesh = new T.Points(geom, mat)
  mesh.frustumCulled = false
  parent.add(mesh)
  return {
    update(x: number, y: number, s: number, speed: number, time: number) {
      mesh.visible = speed > 0.62
      if (!mesh.visible) return
      mat.uniforms.opacity.value = 0.21 * clamp(speed / 6)
      for (let n = 0; n < 96; n++) {
        const i = n * 3,
          a = (time * 0.957 + n * 0.37213) % 1
        particles[i] = x + (0.38 + 0.38 * a) * (n % 2 ? 1 : -1) + a * Math.cos(n * 3.71 + time)
        particles[i + 1] = y + 0.18 + a * (0.95 + 0.611 * Math.cos(n * 5.19))
        particles[i + 2] = -s + 0.81 + speed * a * 0.771
      }
      geom.attributes.position.needsUpdate = true
    },
  }
}

export function createView(
  box: HTMLElement,
  relief: Elevations | null,
  bank: DrylandBank | null,
  preference: EnginePreference,
  notify: (status: RendererStatus) => void,
) {
  const scene = new T.Scene()
  const camera = new T.PerspectiveCamera(49, 1, 0.04, 5300)
  const actors = group(scene, 'Vehicles')
  const road = group(scene, 'Road')
  const bay = epilogueGarage(actors)
  const red = mower(actors, false)
  const ed = mower(actors, true)
  const kit = remainingKit(red)
  const poseRepairs = createRepairPoses(red, ed)
  const rental = truck(actors, 'rental')
  const pickup = truck(actors, 'pickup')
  const cameos = createCameos()
  actors.add(cameos.root)
  const camp = campSetup(actors, red.root)
  const cable = new T.Mesh(
    new T.CylinderGeometry(0.022, 0.022, 1, 8),
    new T.MeshStandardMaterial({ color: 0xe8b46e, roughness: 0.76 }),
  )
  const colors = new Float32Array(cable.geometry.attributes.position.count * 3)
  for (let i = 0; i < colors.length; i += 3) colors.set([0.78, 0.45, 0.08], i)
  cable.geometry.setAttribute('color', new T.BufferAttribute(colors, 3))
  actors.add(cable)
  const dust = dustCloud(scene)
  const sun = weather(scene)
  let stage: Stage | undefined
  let trees: ReturnType<typeof landscape>
  let lastHabitat: Habitat | undefined
  let pickups: ReturnType<typeof landmarks> = []
  let skyline: T.Object3D | undefined
  let ranges: T.Object3D | undefined
  let strip: T.Object3D[] = []
  let renderer: T.WebGLRenderer | undefined
  let engine: ReturnType<typeof rideEngine> | undefined
  const contacts = { red: new T.Vector4(), ed: new T.Vector4() }
  let visible: ReturnType<typeof detailWindow> | undefined
  let lite: ReturnType<typeof lightMaterials> | undefined
  let economy = false
  let drawing = false
  let pendingRedraw = false
  let disposed = false
  let width = 0,
    height = 0
  let sky: Sky | undefined
  let light: ReturnType<typeof sun.apply>
  let lastS = 0
  let lastCamera = ''
  let direction = 0
  let lastTime = -1
  let driveTime = 0
  let wasFilm = false
  const focus = new T.Vector3(),
    eye = new T.Vector3(),
    target = new T.Vector3()
  const plan = chooseEngine({
    engines: MESH_ENGINES,
    preference,
    device: {
      webGpu: 'gpu' in navigator,
      secureContext: window.isSecureContext,
      coarsePointer: matchMedia('(pointer: coarse)').matches,
    },
    env: import.meta.env,
  })
  let moving = false
  function resize() {
    const w = box.clientWidth,
      h = box.clientHeight
    if (!w || !h || (w === width && h === height)) return
    width = w
    height = h
    camera.aspect = w / h
    camera.updateProjectionMatrix()
    if (renderer) {
      renderer.setPixelRatio(
        Math.min(devicePixelRatio || 1, 1.7, Math.sqrt((economy ? (moving ? 277000 : 1044000) : 2250000) / (w * h))),
      )
      renderer.setSize(w, h, false)
    }
  }
  function releaseRenderer() {
    if (!renderer) return
    renderer.domElement.removeEventListener('webglcontextlost', lost)
    renderer.domElement.remove()
    renderer.dispose()
    renderer.forceContextLoss()
    renderer = undefined
  }
  function own(why: string | null, waiting = false) {
    if (disposed) return
    if (!waiting) {
      engine?.dispose()
      engine = undefined
    }
    drawing = false
    try {
      if (!renderer) {
        economy = softwareGraphics()
        renderer = new T.WebGLRenderer({ antialias: !economy, alpha: false, powerPreference: 'high-performance' })
        if (economy) {
          if (!lite) {
            lite = lightMaterials(scene, contacts)
            lite.apply(actors)
          }
          // A worker can fail after the road we first drew has been disposed.
          if (stage) lite.apply(road)
        }
        renderer.shadowMap.enabled = !economy
        renderer.shadowMap.type = T.PCFShadowMap
        renderer.domElement.setAttribute('aria-hidden', 'true')
        renderer.domElement.addEventListener('webglcontextlost', lost)
        box.prepend(renderer.domElement)
        pendingRedraw = true
        width = 0
        resize()
      }
      notify({ name: 'PGMaps', reason: why })
    } catch {
      if (waiting) return
      notify({
        name: 'Route only',
        reason: 'WebGL 2 is unavailable. Open the route map to keep following the trip.',
        failure: true,
      })
    }
  }
  function lost() {
    if (!disposed)
      notify({ name: 'WebGL', reason: 'The graphics context was lost. Retry the renderer in settings.', failure: true })
  }
  if (plan.engine) {
    try {
      notify({ name: plan.label, reason: 'Preparing the 3D scene…' })
      engine = rideEngine(
        plan,
        box,
        () => {
          if (disposed || !engine) return
          drawing = true
          releaseRenderer()
          notify({ name: plan.label, reason: null })
        },
        own,
      )
      own('Preparing ' + plan.label + '…', true)
    } catch (error) {
      own(error instanceof Error ? error.message : 'The graphics worker could not start.')
    }
  } else own(plan.reason)

  const up = new T.Vector3(0, 1, 0)
  const anchor = new T.Vector3(),
    lead = new T.Vector3(),
    flameAt = new T.Vector3()
  function update({ run: r, replay, settings, filmed }: RenderState, now: number, playing = false) {
    if (disposed || !box.clientWidth) return
    const outtake = replay !== null && replay >= epilogue.outtake
    const loc = replay === null ? position(r) : sceneAt(replay)
    const angleCut = settings.camera === 'Chase' ? approachView(replay) : undefined
    const { s, index, stop } = loc
    const { land } = loc.stage
    const isFilm = replay !== null
    const changed = stage !== loc.stage || settings.habitat !== lastHabitat
    const jump = changed || Math.abs(s - lastS) > 6 || (wasFilm && !isFilm)
    const dt = lastTime < 0 ? 0 : clamp((now - lastTime) / 1000, 0, 0.1)
    const speed = isFilm ? replaySpeed(replay, loc) : r.speed
    // A linked video can repeat a timestamp over several browser frames.
    // Keep the software renderer at one resolution until playback pauses.
    const inMotion = speed > 1 && (!isFilm || playing)
    if (economy && inMotion !== moving) {
      moving = inMotion
      width = 0
    }
    resize()
    lastTime = now
    lastS = s
    wasFilm = isFilm
    if (!isFilm && !settings.reduceMotion) driveTime += dt
    const time = isFilm ? (settings.reduceMotion ? 0 : replay) : driveTime
    if (changed) {
      disposeScene(road)
      stage = loc.stage
      lastHabitat = settings.habitat
      trees = landscape(road, stage, relief, contacts, bank, settings.habitat)
      red.surface.height = ed.surface.height = road.getObjectByName('Dirt and tyre tracks')?.userData.height
      pickups = landmarks(road, stage, bank, settings.habitat)
      skyline = road.getObjectByName('Reno skyline')
      ranges = road.getObjectByName('Mountain skylines')
      strip =
        land === 'vegas'
          ? road.children.filter((obj) => obj.name === 'strip' || obj.name === 'sign' || obj.userData.strip)
          : []
      for (const item of strip) item.userData.strip = true
      visible = detailWindow(road)
      if (!drawing) lite?.apply(road)
    }
    if (skyline) skyline.visible = stop.id === 'reno'
    ranges?.userData.show(loc)
    for (const item of strip) item.visible = stop.id !== 'overlook' && stop.id !== 'highway'
    const meal = !isFilm && r.task && jobStep(r)?.choices.some((c) => c.benefit === 'food')
    const breakfast = meal && (stop.id === 'glow' || stop.id === 'playa')
    const weatherNow = breakfast ? 'morning' : sceneSky(loc, replay)
    if (changed || sky !== weatherNow) {
      sky = weatherNow
      light = sun.apply(sky, loc.stage)
    }
    const hauling = isFilm && ((replay >= 294 && replay < 305) || (replay >= 324 && replay < 325))
    const rentalHere = isFilm
      ? (replay >= 289 && replay < 305) || (replay >= 324 && replay < 330)
      : stop.id === 'minden' || stop.id === 'rejoin'
    const gift = stop.id === 'pickup' && (isFilm ? replay >= 2111 && replay < 2122 : r.task || loc.fraction > 0.76)
    const both = index <= TEAM_END && !hauling && (!isFilm || replay >= 56)
    const steering = isFilm ? 0 : r.steering
    const winching = stop.id === 'winch' && (isFilm ? replay >= 2085 && replay < 2097 : r.task)
    const pulling = winching && (isFilm ? replay >= 2086 && replay < 2096 : r.step > 0)
    const rs = winchStation(loc, replay, r.pull)
    const x = center(land, rs) + (isFilm ? 0 : r.lateral)
    const stopCam = !isFilm && r.task ? jobStep(r)?.camera : undefined
    const packed =
      isFilm &&
      ((stop.id === 'canyon' && replay >= 261) ||
        (stop.id === 'basin' && replay >= 999.6) ||
        // From the map at 24:16 the tent is packed and he sets off.
        (stop.id === 'rice' && replay >= 1455) ||
        // Day 4 opens on the bare gravel, with the tent already away.
        (stop.id === 'epoxy' && replay >= 1736))
    const inCamp = stop.kind === 'camp' && (isFilm ? loc.fraction >= 0.96 && !packed : r.task)
    const discarded = isFilm ? replay >= 1993 && replay < 2009 : r.packed && index === afterRack && r.distance < 21
    const visibleRack = isFilm ? replay < 1993 || outtake : !r.packed
    const stopped = isFilm ? loc.fraction > 0.98 : r.task
    const grime =
      land === 'mud'
        ? stop.id === 'mud'
          ? loc.fraction
          : stop.id === 'spam'
            ? 1
            : 0
        : land === 'summit'
          ? 1
          : land === 'creek'
            ? 1 - clamp(s / Math.max(1, loc.stage.size * 0.64))
            : 0
    const gear = isFilm
      ? replay < 125
        ? 'N'
        : land === 'summit' || land === 'mud' || land === 'pass'
          ? 'L'
          : 'D'
      : r.gear
    const ignition = isFilm ? replay >= 120 : r.on
    const jumper = both && stop.id === 'jump' && stopped
    const tow = isFilm
      ? (replay >= 202 && replay < 218) || (replay >= 284 && replay < 289) || (replay >= 1273 && replay < 1302)
      : r.towing && !jumper
    const intro = index === FIRST_STOP || (!isFilm && r.index === FIRST_STOP + 1 && r.distance < 4)
    const first = (settings.camera === 'Driver' && !inCamp && !hauling) || angleCut === 'wheel' || angleCut === 'escort'
    for (const { item, p } of pickups) {
      // Pickups belong to the playable route. They are not film evidence.
      item.visible = !isFilm && r.index <= p.index && s < p.s + 1.8 && !r.kit.includes(p.item)
      if (item.visible) {
        const beacon = item.children[1]
        beacon.rotation.y = settings.reduceMotion ? 0 : time * 1.25
        beacon.position.y = settings.reduceMotion ? 0 : Math.sin(time * 3) * 0.057
        beacon.updateMatrixWorld()
      }
    }
    const bounce = settings.reduceMotion
      ? 0
      : Math.sin(time * 21) * Math.min(0.018, speed * 0.002) + (isFilm ? 0 : r.impact * 0.085)
    placeMower(red, land, rs, x, steering, bounce, michaelStyle(index, replay), first)
    const salute = !first && isFilm && replay >= 2266.9 && replay < 2268.88
    if (salute) onBonnet(red.parts, settings.reduceMotion ? 2268 : replay)
    if (isFilm && replay >= 84 && replay < 115 && !first) {
      red.parts[0].shell.visible = false
      red.parts[0].hair.visible = true
    }
    if (isFilm && replay >= 2100 && red.camera) red.camera.visible = false
    red.root.visible = !hauling
    pickup.visible = gift
    rental.visible = rentalHere
    if (rentalHere || gift) {
      const vehicle = gift ? pickup : rental
      const vs = hauling ? rs : s + 3.7
      const vx = center(land, vs) + (hauling ? 0 : 2.3)
      const yaw = -Math.atan((center(land, vs + 2) - center(land, vs - 2)) / 4) + (gift ? Math.PI : 0)
      const under = (dx: number, dz: number) =>
        ground(land, vx + Math.cos(yaw) * dx + Math.sin(yaw) * dz, vs + Math.sin(yaw) * dx - Math.cos(yaw) * dz)
      const front = under(0, -1.82),
        rear = under(0, 1.82)
      vehicle.position.set(vx, (front + rear) * 0.5, -vs)
      vehicle.rotation.set(
        Math.atan((front - rear) / 3.64),
        yaw,
        Math.atan((under(0.89, 0) - under(-0.89, 0)) / 1.78),
        'YXZ',
      )
    }
    const garage = isFilm && replay >= epilogue.garage && !outtake && stop.id === 'vegas'
    const service =
      outtake ||
      (garage && replay >= 2422 && replay < 2436) ||
      (stopped && (stop.id === 'fuse' || stop.id === 'fuel')) ||
      (isFilm && replay >= 2152 && replay < 2176)
    updateMechanics(red, {
      gear,
      ignition: ignition && !service && !inCamp && (!garage || replay >= epilogue.test),
      service,
      grime,
      detached: discarded,
    })
    red.bin.visible = visibleRack
    kit.update(index, replay, visibleRack, inCamp)
    const sag = isFilm
      ? (replay >= 360 && replay < 373) || (replay >= 1595 && replay < 1614) || (replay >= 1925 && replay < 1993)
      : (stop.id === 'mud' || stop.id === 'bolt' || stop.id === 'rack') && loc.fraction > 0.9 && r.step === 0
    red.bin.rotation.x = sag ? 0.29 : 0
    const cameo = cameos.update(loc, replay)
    const repairPose =
      stopped && !garage && !first ? repairMower(red, stop.id, settings.reduceMotion ? 0 : time, replay) : undefined
    const repair = cameo === 'linus' ? undefined : repairPose
    const y = red.root.position.y
    const fixEd =
      both &&
      !tow &&
      (jumper ||
        (['wheel', 'gearbox', 'steering', 'battery', 'belt', 'chain', 'storm'].includes(stop.id) &&
          (isFilm
            ? loc.fraction > 0.955 &&
              (stop.id !== 'steering' ||
                replay < 948 ||
                (replay >= 952 && replay < 959) ||
                (replay >= 964 && replay < 970))
            : r.task)))
    const sep = outtake
      ? -5.62
      : fixEd
        ? 2.76
        : tow
          ? -4.9
          : inCamp
            ? 6.6
            : intro
              ? 6.7
              : 9.2 + Math.sin(time * 0.44) * 0.94
    const es = s + sep
    // Ed takes the red mower in the outtake. The two mowers share
    // local steering and seat coordinates, including the wrist targets.
    const seat = outtake ? red.root : ed.root
    if (ed.parts[0].rider.parent !== seat) seat.add(ed.parts[0].rider)
    ed.root.visible = both
    if (both) {
      placeMower(
        ed,
        land,
        es,
        center(land, es) + (tow && !fixEd ? 0.1 : -1.08),
        Math.sin(es * 0.076) * 0.157,
        0,
        0,
        false,
      )
      if (outtake) {
        red.parts[0].rider.visible = false
        ed.parts[0].shell.visible = false
        ed.parts[0].torso.visible = !first
        red.lid.rotation.x = -1.394
      }
      if (jumper) {
        ed.root.rotation.y += Math.PI
        ed.root.rotation.x *= -1
        ed.root.rotation.z *= -1
      }
      const repair =
        stopped && (stop.id === 'battery' || stop.id === 'jump' || (isFilm && replay >= 952 && replay < 959))
      const broken = stop.id === 'wheel' && fixEd && (isFilm || r.step === 0)
      updateMechanics(ed, {
        gear,
        ignition: !outtake && !repair && !tow && !inCamp,
        service: repair,
        grime,
        detached: false,
        broken,
      })
      if (broken)
        inspectWheel(
          red,
          ed,
          settings.reduceMotion ? 0 : time,
          isFilm ? clamp((replay - 272) / 1.7) : Number(r.kit.includes('wheel')),
        )
    }
    contacts.red.set(hauling ? 1e4 : x, -rs, Math.cos(red.root.rotation.y), Math.sin(red.root.rotation.y))
    contacts.ed.set(both ? ed.root.position.x : 1e4, -es, Math.cos(ed.root.rotation.y), Math.sin(ed.root.rotation.y))
    cable.visible = (both && tow && !fixEd) || pulling || jumper
    if (cable.visible) {
      // Ed faces the red mower at the improvised jump. The front winches
      // are connected there. On a tow the line runs back from the hitch.
      if (pulling || jumper) anchor.set(0.024, 0.34, -1.108)
      else anchor.set(0, 0.343, 0.937)
      anchor.applyQuaternion(red.root.quaternion).add(red.root.position)
      if (pulling) lead.set(...winchEye(land, station[index]))
      else lead.set(0.024, 0.34, -1.108).applyQuaternion(ed.root.quaternion).add(ed.root.position)
      cable.position.lerpVectors(anchor, lead, 0.5)
      cable.scale.y = anchor.distanceTo(lead)
      cable.quaternion.setFromUnitVectors(up, lead.sub(anchor).normalize())
    }
    camp.camp.visible = inCamp
    if (inCamp) {
      const cx = center(land, s) - 3.61
      camp.camp.position.set(cx, ground(land, cx, s) - 0.015, -s)
      camp.green.visible = both
      camp.orange.visible = isFilm || r.pitched
      const pegs = isFilm ? camp.replayPegs(stop.id, replay) : r.pegs
      const clock = settings.reduceMotion ? 0 : time
      kneelAtCamp(red.parts, camp.camp, pegs, clock)
      const lit = isFilm
        ? (stop.id === 'frozen' && replay < 650) || (stop.id === 'spam' && replay < 396)
        : r.fire || stop.id === 'spam'
      camp.update(
        stop.id,
        pegs,
        stakeOrder(index),
        lit,
        clock,
        isFilm ? replay : undefined,
        isFilm ||
          meal === true ||
          (!['glow', 'playa'].includes(stop.id) && jobStep(r)?.choices.some((c) => c.benefit === 'rest') === true),
      )
    }
    const targetHeading = red.root.rotation.y
    direction =
      isFilm || jump
        ? targetHeading
        : (smoothAngle((direction * 180) / Math.PI, (targetHeading * 180) / Math.PI, clamp(dt * 6)) * Math.PI) / 180
    const portrait = width / height < 0.94
    let fov = portrait ? 63 : 48
    bay.visible = garage
    road.visible = !garage
    const driveway = garage ? garageAction(red, bay, replay, settings.reduceMotion, portrait) : null
    // The same two stops in Drive, while there is something to diagnose.
    const diagnose = !isFilm && r.task && r.step === 0 && both
    const bench = diagnose && stop.id === 'battery' ? 199 : diagnose && stop.id === 'jump' ? 224 : null
    const work = poseRepairs(replay ?? bench, settings, portrait)
    const chase = settings.camera === 'Chase'
    const detail = chase ? (repair ?? stopCam) : undefined
    let radius = portrait ? 5.55 : 4.67
    let elevation = portrait ? 2.13 : 1.97
    let look = 1.39
    let offset = 0
    let angle = direction + 0.103
    let slide = 0
    const sight =
      stop.feature &&
      chase &&
      !inCamp &&
      !intro &&
      (!detail || detail === 'wide') &&
      ((r.finished && !isFilm) || stopCam || (isFilm && loc.fraction > 0.93))
    if (chase && intro) {
      angle = direction + (portrait ? 0.56 : 0.76)
      radius = portrait ? 5.21 : 4.68
      elevation = 1.425
      look = 0.922
    }
    if (detail === 'hood') {
      angle = direction + 2.48
      radius = 3.53
      elevation = 1.51
      look = 0.77
    }
    if (detail === 'ground') {
      angle = direction + 1.75
      radius = 3.57
      elevation = 0.92
      look = 0.614
    }
    if (detail === 'rear') {
      angle = direction - 0.76
      radius = 3.89
      elevation = 1.58
      look = 0.83
    }
    if (settings.camera === 'Side') {
      angle = direction + 1.81
      radius = 4.43
      elevation = 1.34
      look = 0.846
    }
    if (detail === 'wide') {
      angle = direction - 0.63
      radius = 6.1
      elevation = 2.765
    }
    if (tow && chase && !inCamp && !detail) {
      radius = portrait ? 10.58 : 8.76
      elevation = 2.83
      angle = direction + (portrait || (!isFilm && stop.id === 'jump') ? -0.15 : 0.65)
      look = 0.83
    }
    if (fixEd && chase) {
      radius = portrait ? 5.6 : 4.28
      angle = 1.57
      elevation = 1.29
      look = 0.852
    }
    if (sight) {
      const [ahead, side] = sightline(stop)
      const high = stop.feature === 'clown' || stop.feature === 'motel' || stop.feature === 'sign' || stop.id === 'rio'
      const big = stop.id === 'sphere' || stop.id === 'luxor'
      angle = -Math.atan2(side, ahead) + (portrait && big ? 0.11 : 0.22)
      radius = portrait ? 7.46 : high || big ? 6.21 : 5.68
      elevation = high || big ? 2.04 : 1.93
      look = high ? 2.176 : big ? 2.49 : 1.64
      slide = portrait ? 0.56 : 1.04
      if (cameo === 'linus') {
        angle = -0.29
        radius = portrait ? 4.45 : 5.2
        elevation = 1.92
        look = portrait ? 1.04 : 0.91
        slide = portrait ? 0 : 0.24
      }
      if (stop.id === 'water') {
        angle = -0.453
        elevation = 3.89
        look = 1.23
        slide = 1.3
      }
      if (stop.id === 'overlook' || stop.id === 'reno') {
        angle = stop.id === 'reno' ? 1.1 : 0.22
        look = 1.07
        elevation = 1.47
      }
    }
    if (inCamp) {
      radius = portrait ? Math.max(10.2, (6.4 * height) / width) : stop.id === 'playa' ? 6.8 : 5.9
      elevation = portrait ? 2.61 : 2.45
      angle = portrait ? 0.47 : 0.22
      offset = portrait ? -2.29 : stop.id === 'playa' ? -2.12 : -1.72
      look = portrait ? 0.28 : 0.66
      if (stop.id === 'walker') {
        elevation = 3.78
        angle = 0.35
        look = 1.33
      }
      if (stop.id === 'frozen' && !portrait) {
        elevation = 2.35
        look = 1.4
      }
      if (stop.id === 'glow') {
        elevation = 1.74
        angle = -0.09
        look = 1.08
      }
    }
    if (chase && (gift || rentalHere)) {
      angle = direction + (hauling ? 2.5 : gift ? 0.91 : 1)
      radius = hauling ? 9.4 : 8.4
      elevation = hauling ? 2.15 : 2.6
      look = hauling ? 1.42 : 1
      offset = hauling ? 0 : 1
      slide = 0
    }
    if (chase && salute) {
      angle = direction + Math.PI + 0.493
      radius = portrait ? 5.85 : 4.7
      elevation = 0.25
      look = 1.16
      slide = 0
    }
    if (chase && driveway) {
      angle = driveway.angle
      radius = driveway.radius
      elevation = driveway.elevation
      look = driveway.look
      slide = driveway.slide
    }
    if (chase && outtake) {
      const push = settings.reduceMotion ? 0 : clamp((replay - 2462) / 3.35)
      angle = direction + 2.52 + push * 0.29
      radius = (portrait ? 4.97 : 3.56) - push * (portrait ? 2.94 : 2.43)
      elevation = 1.978 - 0.215 * push
      look = 1.09 + 0.51 * push
      slide = 0.31 * (1 - push)
    }
    if (repair === 'hood' && chase) {
      angle = direction + (stop.id === 'fuse' ? 1.69 : -1.69)
      radius = 2.54
      elevation = 2.95
      look = 0.844
    }
    if (repair === 'rear' && chase) {
      angle = direction - 0.33
      radius = 3.68
      elevation = 1.54
      look = 0.58
    }
    if (repair === 'ground' && chase) {
      angle = direction + (stop.id === 'second' ? 2.21 : 2.4)
      radius = 2.76
      elevation = 1.44
      look = 0.552
    }
    if ((detail || inCamp || sight || fixEd || gift || rentalHere) && portrait && !garage) {
      if (!inCamp) {
        radius *= 1.24
        look -= 0.49
        elevation += 0.42
      }
    }
    if (angleCut === 'ridge') {
      angle = direction + 1.48
      radius = portrait ? 7.36 : 9.1
      elevation = 1.64
      look = 1.82
      slide = 0
    }
    if (winching && chase) {
      // Look up the ruts on a tall screen. From the side the mower and the
      // shrub it pulls on both fall outside a phone's narrow view.
      radius = portrait ? 8.9 : 9.35
      elevation = portrait ? 4.1 : 3.59
      angle = portrait ? 0.3 : 1.36
      look = portrait ? -0.62 : 0.64
      offset = portrait ? 0.93 : 0.61
    }
    if (settings.camera === 'Drone') {
      radius = 9.13
      elevation = 12.4
      angle = direction - 0.32
      look = 0.734
      slide = 0
    }
    if (first) {
      fov = angleCut === 'escort' ? (portrait ? 71 : 56) : portrait ? 83 : 78
      const turn = targetHeading + settings.orbit - (angleCut === 'escort' ? 0.082 : 0)
      eye.set(0, 1.52, 0.331).applyQuaternion(red.root.quaternion).add(red.root.position)
      target.set(
        eye.x - Math.sin(turn) * 7,
        eye.y - (angleCut === 'escort' ? 0.61 : 1.57) + settings.pitch * 6.5 + Math.sin(red.root.rotation.x) * 6.72,
        eye.z - Math.cos(turn) * 7,
      )
    } else {
      angle += settings.orbit
      const turn = clamp(settings.pitch, -0.52, 1.14)
      const radiusNow = radius * Math.cos(turn)
      const ex = x + offset + Math.sin(angle) * radiusNow
      const ez = -s + Math.cos(angle) * radiusNow
      const wide = width / height > 2.02
      const floor = ground(land, ex, -ez)
      eye.set(ex, Math.max(floor + 0.39, y + elevation + radius * Math.sin(turn) + 0.21 * bounce), ez)
      target.set(x + offset, y + look + (portrait ? 0.04 : wide ? -0.083 : 0), -s)
      target.x += slide * Math.cos(angle)
      target.z -= slide * Math.sin(angle)
      if (repair === 'hood' && chase) target.z -= 0.38
      if (repair === 'rear' && chase) {
        target.x -= 0.4
        target.z += 0.74
      }
      if (repair === 'ground' && chase) {
        target.x += 0.5
        if (stop.id === 'second') target.z += 0.45
      }
      if (cameo === 'linus' && chase) target.z -= 1.63
      else if ((gift || (rentalHere && !hauling)) && chase) target.z -= 2.26
      else if (winching && chase) target.z -= portrait ? 2.55 : 3.56
      else if (fixEd && chase) {
        target.z -= 1.53
        target.x -= 0.57
      } else if (tow && chase && !detail) {
        target.z += 1.82
        target.x += center(land, s - 1.82) - center(land, s)
      } else if (chase && outtake) {
        target.z += 0.193
        target.y += 0.105
      } else if (chase && !detail && !intro && !inCamp && !sight && !garage) {
        target.z -= 1.168
        target.x += center(land, s + 1.168) - center(land, s)
        target.y += Math.sin(red.root.rotation.x) * 1.24
      }
      if (work && chase) {
        eye.copy(work.eye)
        target.copy(work.target)
      }
    }
    const camKey =
      settings.camera +
      (angleCut ?? '') +
      String(detail) +
      String(inCamp) +
      (sight ? stop.id : '') +
      String(tow) +
      String(fixEd) +
      (driveway?.shot ?? '') +
      String(outtake) +
      (cameo ?? '') +
      (work?.shot ?? '') +
      String(salute)
    const immed = isFilm || jump || lastCamera !== camKey || settings.reduceMotion || first
    lastCamera = camKey
    if (!settings.reduceMotion) fov += speed * 0.32
    if (immed) {
      camera.position.copy(eye)
      focus.copy(target)
      camera.fov = fov
    } else {
      camera.position.lerp(eye, 1 - Math.exp(-dt * 9.3))
      focus.lerp(target, 1 - Math.exp(-dt * 11))
      camera.fov = mix(camera.fov, fov, clamp(dt * 8))
    }
    camera.updateProjectionMatrix()
    camera.lookAt(focus)
    if (filmed && replay !== null) {
      const cow = onCow(replay) ? road.getObjectByName('cow')?.position : undefined
      const subject = cow ?? (onEd(replay) && ed.root.visible ? ed.root.position : red.root.position)
      placeFilmCamera(camera, filmed, loc.stage, subject, inCamp || !!cow)
      camera.getWorldDirection(focus).multiplyScalar(5).add(camera.position)
    }
    actors.updateMatrixWorld(true)
    sun.update(
      camera,
      x,
      y,
      s,
      targetHeading,
      inCamp && camp.flames.visible ? camp.flames.getWorldPosition(flameAt) : null,
      time,
      isFilm ? null : dt,
    )
    dust.update(x, y, s, snowing(sky) || sky === 'rain' || settings.reduceMotion ? 0 : speed, time)
    if (engine) {
      try {
        engine.render(
          loc.stage,
          road,
          actors,
          camera.position,
          focus,
          camera.fov,
          light,
          trees,
          settings.habitat.canopyEV,
          sun.lamp,
        )
      } catch (error) {
        own(error instanceof Error ? error.message : 'The scene could not be drawn.')
      }
    }
    if (!drawing && renderer) {
      visible?.(camera, economy)
      lite?.update()
      renderer.render(scene, camera)
      pendingRedraw = false
    }
  }
  return {
    update,
    resize,
    get idleMs() {
      return pendingRedraw ? 0 : drawing ? 240 : snowing(sky) || sky === 'rain' ? 210 : economy ? Infinity : 500
    },
    dispose() {
      disposed = true
      engine?.dispose()
      lite?.dispose()
      disposeScene(scene)
      releaseRenderer()
    },
  }
}
