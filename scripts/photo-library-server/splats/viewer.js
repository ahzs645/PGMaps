/* global document, window, fetch, URL, devicePixelRatio, innerWidth, innerHeight */
/** Shows one splat (`splat.json`), starting where its first photo was taken (`cameras.json`). z is up, in metres. */
import { SparkRenderer, SplatMesh } from '@sparkjsdev/spark'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'

const status = document.querySelector('p')
const nav = document.querySelector('nav')
const renderer = new THREE.WebGLRenderer({ antialias: false })
renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
document.body.prepend(renderer.domElement)
const scene = new THREE.Scene()
scene.add(new SparkRenderer({ renderer }))
const camera = new THREE.PerspectiveCamera(60, 1, 0.05, 2000)
camera.up.set(0, 0, 1)
const controls = new OrbitControls(camera, renderer.domElement)
controls.zoomToCursor = true

let shots = []
let now = 0
function size() {
  const shot = shots[now]
  camera.aspect = innerWidth / innerHeight
  // The whole photo's view fits, whichever way round the window is.
  if (shot)
    camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan((0.5 / shot.focal) * Math.max(1, shot.wide / camera.aspect)))
  camera.updateProjectionMatrix()
  renderer.setSize(innerWidth, innerHeight)
}
function show(index) {
  now = (index + shots.length) % shots.length
  const { name, at, ahead } = shots[now]
  camera.position.fromArray(at)
  controls.target.fromArray(at).addScaledVector(new THREE.Vector3(...ahead), 8)
  controls.update()
  nav.querySelector('output').textContent = `${name.replace(/\.[^.]*$/, '')} (${now + 1} of ${shots.length})`
  size()
}
const get = async (file) => {
  const answer = await fetch(file)
  if (!answer.ok) throw Error(`${file}: ${answer.status}`)
  return answer.json()
}
try {
  const { title, file } = await get('./splat.json')
  document.title = title
  shots = await get('./cameras.json')
  const splat = new SplatMesh({ url: new URL(file, window.location.href).href })
  scene.add(splat)
  await splat.initialized
  status.hidden = true
  if (shots.length) {
    nav.hidden = false
    show(0)
  }
} catch (error) {
  status.textContent = `The splat did not load. ${error.message}`
}
nav.addEventListener('click', ({ target }) => {
  const by = Number(target.dataset?.by)
  if (by) show(now + by)
})
window.addEventListener('resize', size)
size()
renderer.setAnimationLoop(() => {
  controls.update()
  renderer.render(scene, camera)
})
